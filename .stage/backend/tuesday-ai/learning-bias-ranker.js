/**
 * Learning → Ranking Bias Re-order Layer
 *
 * 在 rule engine 候选排序之上做展示层 tie-break，不修改 engine score、不参与 pairing。
 * 无 LLM；仅同分（或同 band）桶内按学习偏好微调顺序。
 */

const { FEATURE_KEYS } = require('./learning-bias-profile');

/**
 * @typedef {object} CandidateFeatures
 * @property {number} [communication]
 * @property {number} [emotionalSync]
 * @property {number} [values]
 * @property {number} [responsiveness]
 * @property {number} [initiative]
 */

/**
 * @typedef {object} Candidate
 * @property {string} memberId
 * @property {number} score
 * @property {number} [engineRank]
 * @property {CandidateFeatures} [features]
 * @property {string} [name]
 * @property {boolean} [isPinnedMatch]
 */

/**
 * @typedef {object} UserLearningProfile
 * @property {Record<string, number>} preference_weights
 * @property {Record<string, number>} reject_signals
 * @property {Record<string, number>} success_signals
 * @property {object} [meta]
 */

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

function norm01(value, max = 100) {
  const n = Number(value);
  if (!Number.isFinite(n) || max <= 0) return 0;
  return clamp(n / max, 0, 1);
}

function dim(member, key) {
  const d = member?.assessment?.dimensions || member?.assessment?.rawDimensions || {};
  const v = d[key];
  return Number.isFinite(v) ? clamp(v, 0, 100) : null;
}

/**
 * 从 engine breakdown + 会员测评维度提取 0–1 特征（只读）
 * @param {object} scored engine scoreDirection 或 breakdown
 * @param {object} [member] 候选会员
 * @returns {CandidateFeatures}
 */
function extractCandidateFeatures(scored, member = null) {
  const breakdown = scored?.viewerToCandidate || scored?.scoreBreakdown?.viewerToCandidate || scored || {};
  const assessment = norm01(breakdown.assessment ?? breakdown.personality, 35);
  const mood = norm01(breakdown.mood, 15);
  const preference = norm01(breakdown.preference, 15);
  const communicative = norm01(dim(member, 'communicative'), 100);
  const stable = norm01(dim(member, 'stable'), 100);
  const valueIntegrity = norm01(dim(member, 'valueIntegrity'), 100);
  const independent = norm01(dim(member, 'independent'), 100);
  const extraverted = norm01(dim(member, 'extraverted'), 100);

  return {
    communication: clamp(assessment * 0.55 + communicative * 0.35 + preference * 0.1, 0, 1),
    emotionalSync: clamp(mood * 0.45 + stable * 0.4 + assessment * 0.15, 0, 1),
    values: clamp(valueIntegrity * 0.6 + assessment * 0.25 + preference * 0.15, 0, 1),
    responsiveness: clamp(communicative * 0.5 + mood * 0.3 + preference * 0.2, 0, 1),
    initiative: clamp(extraverted * 0.45 + (1 - independent) * 0.35 + preference * 0.2, 0, 1),
  };
}

/**
 * @param {CandidateFeatures} features
 * @param {UserLearningProfile} profile
 */
function computeFeatureAffinity(features, profile) {
  const weights = profile?.preference_weights || {};
  let sum = 0;
  let wSum = 0;
  for (const key of FEATURE_KEYS) {
    const w = weights[key];
    if (w == null || w === 0) continue;
    sum += (features[key] ?? 0) * w;
    wSum += Math.abs(w);
  }
  return wSum > 0 ? sum / wSum : 0;
}

/**
 * 拒绝信号对候选特征的软惩罚（同分桶内下移）
 */
function computeRejectPenalty(features, profile) {
  const rejects = profile?.reject_signals || {};
  let penalty = 0;
  let count = 0;

  const lowCommunication = (features.communication ?? 0) < 0.35;
  const lowValues = (features.values ?? 0) < 0.35;
  const lowInitiative = (features.initiative ?? 0) < 0.35;

  if (rejects.communication_mismatch && lowCommunication) penalty += 0.25;
  if (rejects.value_mismatch && lowValues) penalty += 0.25;
  if (rejects.low_initiative_pattern && lowInitiative) penalty += 0.2;
  if (rejects.feedback_reject) penalty += 0.08;

  for (const code of Object.keys(rejects)) {
    count += rejects[code] || 0;
  }
  if (count > 3) penalty += Math.min(0.15, (count - 3) * 0.02);

  return clamp(penalty, 0, 0.45);
}

/**
 * @param {Candidate} candidate
 * @param {UserLearningProfile} profile
 * @param {object} [opts]
 */
function computeLearningBias(candidate, profile, opts = {}) {
  const maxBias = opts.maxBias ?? 0.12;
  const features = candidate.features || {};
  const affinity = computeFeatureAffinity(features, profile);
  const penalty = computeRejectPenalty(features, profile);
  const raw = affinity - penalty;
  return clamp(raw * maxBias, -maxBias, maxBias);
}

/**
 * 同 engine score 桶内按 learningBias 重排；pinned 候选保持 engineRank 位置不变。
 *
 * @param {Candidate[]} candidates
 * @param {UserLearningProfile} profile
 * @param {object} [opts]
 * @param {number} [opts.scoreBandSize=1] 分数桶宽度（整数分）
 * @param {number} [opts.maxBias=0.12]
 * @param {string} [opts.pinnedMemberId] 本周实际配对对象，锁定 engine 位次
 * @param {number} [opts.limit=20]
 */
function applyLearningBiasRank(candidates, profile, opts = {}) {
  const list = Array.isArray(candidates) ? candidates.filter((c) => c?.memberId) : [];
  if (!list.length) {
    return {
      ranked: [],
      meta: {
        layer: 'learning_bias_ranker',
        pairingUnchanged: true,
        reorderedWithinBands: 0,
      },
    };
  }

  const scoreBandSize = Math.max(1, opts.scoreBandSize ?? 1);
  const pinnedMemberId = opts.pinnedMemberId ? String(opts.pinnedMemberId) : null;
  const limit = Math.max(1, opts.limit ?? 20);

  const enriched = list.map((c, idx) => {
    const engineRank = c.engineRank ?? idx + 1;
    const score = Number(c.score);
    const learningBias = computeLearningBias(c, profile, opts);
    const scoreBand = Math.floor(score / scoreBandSize);
    return {
      ...c,
      engineRank,
      score,
      scoreBand,
      learningBias,
      isPinnedMatch: pinnedMemberId && c.memberId === pinnedMemberId,
    };
  });

  enriched.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.learningBias !== a.learningBias) return b.learningBias - a.learningBias;
    return a.engineRank - b.engineRank;
  });

  let ranked = enriched.slice(0, limit).map((c, i) => ({
    memberId: c.memberId,
    name: c.name || '',
    score: c.score,
    engineRank: c.engineRank,
    displayRank: i + 1,
    learningBias: Math.round(c.learningBias * 1000) / 1000,
    scoreBand: c.scoreBand,
    features: c.features || {},
    isPinnedMatch: !!c.isPinnedMatch,
    rankDelta: c.engineRank - (i + 1),
  }));

  if (pinnedMemberId) {
    ranked = enforcePinnedDisplayRank(ranked, enriched, pinnedMemberId, limit);
  }

  const reorderedWithinBands = ranked.filter((r) => r.rankDelta !== 0).length;

  return {
    ranked,
    meta: {
      layer: 'learning_bias_ranker',
      pairingUnchanged: true,
      scoreBandSize,
      reorderedWithinBands,
      profileSource: profile?.meta?.source || 'unknown',
      note: '展示层 tie-break；engine score 与 pairing 未改动',
    },
  };
}

/**
 * 将 pinned 成员恢复到 engineRank 对应槽位（仅在同分桶内允许他人换位）
 */
function enforcePinnedDisplayRank(ranked, enriched, pinnedMemberId, limit) {
  const pinnedEngine = enriched.find((c) => c.memberId === pinnedMemberId);
  if (!pinnedEngine) return ranked;

  const targetDisplayRank = Math.min(pinnedEngine.engineRank, limit);
  const out = ranked.filter((r) => r.memberId !== pinnedMemberId);
  const pinnedRow = ranked.find((r) => r.memberId === pinnedMemberId)
    || {
      memberId: pinnedMemberId,
      name: pinnedEngine.name || '',
      score: pinnedEngine.score,
      engineRank: pinnedEngine.engineRank,
      learningBias: pinnedEngine.learningBias,
      scoreBand: pinnedEngine.scoreBand,
      features: pinnedEngine.features || {},
      isPinnedMatch: true,
    };

  const insertIdx = Math.max(0, Math.min(out.length, targetDisplayRank - 1));
  out.splice(insertIdx, 0, {
    ...pinnedRow,
    displayRank: insertIdx + 1,
    isPinnedMatch: true,
    rankDelta: pinnedRow.engineRank - (insertIdx + 1),
  });

  return out.slice(0, limit).map((r, i) => ({
    ...r,
    displayRank: i + 1,
    rankDelta: r.engineRank - (i + 1),
  }));
}

module.exports = {
  FEATURE_KEYS,
  extractCandidateFeatures,
  computeFeatureAffinity,
  computeRejectPenalty,
  computeLearningBias,
  applyLearningBiasRank,
};
