/**
 * Growth AI 行为闭环 — 匹配信号
 *
 * 读取 user_ai_profile + user_memory，为规则匹配结果提供轻量排序加成。
 * 不修改 scorePair 分数，仅在 suggestMatches 排序阶段生效（可开关）。
 */

const db = require('./db');

function isGrowthMatchEnabled() {
  const flag = String(process.env.AI_GROWTH_MATCH_ENABLED ?? 'true').trim().toLowerCase();
  return flag !== 'false' && flag !== '0';
}

function normalizeText(value) {
  return String(value || '').toLowerCase().replace(/\s+/g, '');
}

function tokenSet(values) {
  const arr = Array.isArray(values) ? values : [values];
  return new Set(
    arr
      .map((x) => normalizeText(x))
      .filter((x) => x && x.length >= 2)
  );
}

/**
 * @param {string} memberId
 */
async function loadMemberGrowthContext(memberId) {
  try {
    const [profile, memories] = await Promise.all([
      db.getUserAiProfile(memberId),
      db.listActiveUserMemory(memberId, 40),
    ]);

  const realPrefs = profile?.status === 'success'
    ? (profile.realPreferences || [])
    : [];
  const personalityTags = profile?.status === 'success'
    ? (profile.personalityTags || [])
    : [];
  const idealVsReal = profile?.status === 'success'
    ? (profile.idealVsReal || []).filter((x) => x.judgment === '真实偏好')
    : [];

  const memoryTexts = memories.map((m) => m.content).filter(Boolean);
  const memoryKeywords = tokenSet(memoryTexts.join(' '));

  const verifiedDimensions = tokenSet([
    ...realPrefs,
    ...personalityTags,
    ...idealVsReal.map((x) => x.dimension),
    ...idealVsReal.map((x) => x.observed_behavior || x.observedBehavior),
  ]);

  return {
    memberId,
    hasProfile: profile?.status === 'success',
    preferenceConfidence: profile?.preferenceConfidence || '中',
    realPreferences: realPrefs,
    verifiedDimensions: [...verifiedDimensions],
    memoryKeywords: [...memoryKeywords],
    memorySnippets: memories.slice(0, 8).map((m) => ({
      type: m.memoryType,
      content: m.content,
      confidence: m.confidence,
    })),
    memoryCount: memories.length,
    profileVersion: profile?.version || 0,
  };
  } catch (err) {
    console.warn('[growth-signals] loadMemberGrowthContext failed:', err.message || err);
    return {
      memberId,
      hasProfile: false,
      preferenceConfidence: '中',
      realPreferences: [],
      verifiedDimensions: [],
      memoryKeywords: [],
      memorySnippets: [],
      memoryCount: 0,
      profileVersion: 0,
    };
  }
}

function candidateTraitSet(candidate) {
  const p = candidate.profile || {};
  const v = candidate.values || {};
  const traits = [
    p.city,
    p.education,
    p.occupation,
    p.industry,
    p.appearanceType,
    p.personalityTags,
    ...(v.personalityTags || []),
    v.personalityDesc,
    v.hobbies,
  ];
  return {
    raw: traits.filter(Boolean),
    normalized: tokenSet(traits),
  };
}

function textsOverlap(pref, trait) {
  if (!pref || !trait) return false;
  const norm = normalizeText(pref);
  return trait.includes(norm) || norm.includes(trait);
}

/**
 * 计算 Growth 排序加成及命中来源（0 ~ maxBoost），不改规则分
 */
function computePairGrowthBoostDetailed(seekerCtx, candidate) {
  const empty = { boost: 0, prefHits: [], memoryHits: [], overlapScore: 0 };
  if (!isGrowthMatchEnabled() || !seekerCtx) return empty;
  const maxBoost = Math.max(0, parseInt(process.env.AI_GROWTH_MATCH_MAX_BOOST || '6', 10) || 6);
  if (!seekerCtx.hasProfile && seekerCtx.memoryCount === 0) return empty;

  const { raw: traitRaw, normalized: traits } = candidateTraitSet(candidate);
  if (!traits.size) return empty;

  let overlap = 0;
  const prefHits = [];
  const memoryHits = [];

  for (const pref of seekerCtx.verifiedDimensions) {
    if (!pref) continue;
    for (const t of traits) {
      if (textsOverlap(pref, t)) {
        overlap += 1;
        const matchedTrait = traitRaw.find((x) => textsOverlap(pref, normalizeText(x))) || pref;
        prefHits.push({
          signal: pref,
          matchedTrait: String(matchedTrait).slice(0, 40),
          source: 'growth_profile',
        });
        break;
      }
    }
  }

  for (const kw of seekerCtx.memoryKeywords) {
    if (kw.length < 3) continue;
    for (const t of traits) {
      if (textsOverlap(kw, t)) {
        overlap += 0.5;
        const snippet = (seekerCtx.memorySnippets || []).find((m) =>
          normalizeText(m.content).includes(kw) || kw.includes(normalizeText(m.content).slice(0, 20))
        );
        memoryHits.push({
          keyword: kw,
          matchedTrait: traitRaw.find((x) => textsOverlap(kw, normalizeText(x))) || t,
          memoryType: snippet?.type || 'memory',
          memoryContent: snippet?.content?.slice(0, 80) || '',
          source: 'user_memory',
        });
        break;
      }
    }
  }

  const confidenceMul = seekerCtx.preferenceConfidence === '高' ? 1
    : seekerCtx.preferenceConfidence === '中' ? 0.75
      : 0.5;

  const memoryMul = Math.min(1.5, 1 + seekerCtx.memoryCount * 0.02);
  const raw = Math.min(maxBoost, overlap * 0.8 * confidenceMul * memoryMul);
  const boost = Math.round(raw * 10) / 10;

  return {
    boost,
    overlapScore: Math.round(overlap * 10) / 10,
    prefHits: prefHits.slice(0, 5),
    memoryHits: memoryHits.slice(0, 5),
    confidence: seekerCtx.preferenceConfidence,
    memoryCount: seekerCtx.memoryCount,
  };
}

function computePairGrowthBoost(seekerCtx, candidate) {
  return computePairGrowthBoostDetailed(seekerCtx, candidate).boost;
}

function summarizeGrowthContext(seekerCtx) {
  if (!seekerCtx) return null;
  return {
    hasProfile: seekerCtx.hasProfile,
    profileVersion: seekerCtx.profileVersion,
    preferenceConfidence: seekerCtx.preferenceConfidence,
    memoryCount: seekerCtx.memoryCount,
    realPreferenceCount: (seekerCtx.realPreferences || []).length,
    recentMemories: (seekerCtx.memorySnippets || []).slice(0, 5),
  };
}

module.exports = {
  isGrowthMatchEnabled,
  loadMemberGrowthContext,
  computePairGrowthBoost,
  computePairGrowthBoostDetailed,
  summarizeGrowthContext,
};
