/**
 * 周五专场匹配引擎（独立于 assessment-match / partner-matching 算法）
 *
 * 默认总分 100 = 硬性 35 + 测评 35 + 偏好 15 + 心情 15
 * 配对：双向 TOP1 优先，其余按综合分贪心补缺（默认门槛≥55）
 * 权重与门槛可由管理端自定义（member_config.tuesday_match_score_config）
 */
const assessmentModel = require('./assessment');
const { QUESTIONS } = assessmentModel;
const hardScoring = require('./tuesday-hard-scoring');
const moodSemantic = require('./tuesday-mood-semantic');
const semantic = require('./partner-semantic');
const tuesdayAppearance = require('./tuesday-appearance-match');

const DEFAULT_WEIGHTS = Object.freeze({ hard: 35, assessment: 35, preference: 15, mood: 15 });
const DEFAULT_MIN_PAIR_SCORE = 55;
/** @type {{ hard:number, assessment:number, preference:number, mood:number }} */
let activeWeights = { ...DEFAULT_WEIGHTS };
let activeMinPairScore = DEFAULT_MIN_PAIR_SCORE;

function getWeights() {
  return activeWeights;
}

function getMinPairScore() {
  return activeMinPairScore;
}

function resolveScoreConfig(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const parsePart = (v, fallback) => {
    const n = parseInt(v, 10);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(100, Math.max(0, n));
  };
  const weights = {
    hard: parsePart(src.hard, DEFAULT_WEIGHTS.hard),
    assessment: parsePart(src.assessment, DEFAULT_WEIGHTS.assessment),
    preference: parsePart(src.preference, DEFAULT_WEIGHTS.preference),
    mood: parsePart(src.mood, DEFAULT_WEIGHTS.mood),
  };
  let minPairScore = parsePart(src.minPairScore, DEFAULT_MIN_PAIR_SCORE);
  if (minPairScore < 1) minPairScore = 1;
  return { weights, minPairScore };
}

function withScoreConfig(scoreConfig, fn) {
  const resolved = resolveScoreConfig(scoreConfig);
  const prevW = activeWeights;
  const prevM = activeMinPairScore;
  activeWeights = resolved.weights;
  activeMinPairScore = resolved.minPairScore;
  try {
    return fn();
  } finally {
    activeWeights = prevW;
    activeMinPairScore = prevM;
  }
}

/** @deprecated 使用 getWeights()；保留兼容导出 */
const WEIGHTS = DEFAULT_WEIGHTS;
const MIN_PAIR_SCORE = DEFAULT_MIN_PAIR_SCORE;
const POOL_PREFILTER_THRESHOLD = parseInt(process.env.TUESDAY_MATCH_PREFILTER_THRESHOLD || '200', 10) || 200;
const PREFILTER_CANDIDATES_PER_VIEWER = parseInt(process.env.TUESDAY_MATCH_PREFILTER_TOP || '80', 10) || 80;

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

function likertNorm(val, reversed) {
  const n = (val - 1) / 4;
  return reversed ? 1 - n : n;
}

function encodeQuestionAnswer(q, ans) {
  if (ans == null || ans === '') return 0.5;
  if (q.type === 'likert') {
    const val = parseInt(ans, 10);
    if (val < 1 || val > 5) return 0.5;
    return likertNorm(val, !!q.reversed);
  }
  if (q.type === 'choice') {
    const idx = parseInt(ans, 10);
    const n = (q.options || []).length;
    if (n <= 1) return 0.5;
    if (Number.isNaN(idx) || idx < 0 || idx >= n) return 0.5;
    return idx / (n - 1);
  }
  return 0.5;
}

function answersToFeatureVector(member) {
  const answers = member.assessment?.answers || {};
  return QUESTIONS.map((q) => encodeQuestionAnswer(q, answers[q.id]));
}

function cosineSimilarity(vecA, vecB) {
  if (!vecA?.length || !vecB?.length) return 0;
  const n = Math.min(vecA.length, vecB.length);
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < n; i++) {
    const a = vecA[i] ?? 0.5;
    const b = vecB[i] ?? 0.5;
    dot += a * b;
    na += a * a;
    nb += b * b;
  }
  if (!na || !nb) return 0;
  return Math.round((dot / (Math.sqrt(na) * Math.sqrt(nb))) * 100);
}

function oppositeGender(a, b) {
  const ga = a.profile?.gender;
  const gb = b.profile?.gender;
  return (ga === '男' && gb === '女') || (ga === '女' && gb === '男');
}

function normalizeList(value) {
  if (Array.isArray(value)) return value.map((x) => String(x || '').trim()).filter(Boolean);
  return String(value || '')
    .split(/[,，、；;\n/|]+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

function scaleScore(score, from, to) {
  return clamp(Math.round((score / from) * to), 0, to);
}

/**
 * 单次匹配内的会员级缓存：测评维度 / 煤球类型在一对多打分中会被反复读取，
 * 若会员没有 rawDimensions，getAssessmentDimensions 会重新跑整份问卷评分，
 * 不缓存会放大成 O(n²) 次问卷计算。每次 runTuesdayMatching 开始时重置。
 */
let dimensionCache = new WeakMap();
let meiqiuTypeCache = new WeakMap();

function resetMatchCaches() {
  dimensionCache = new WeakMap();
  meiqiuTypeCache = new WeakMap();
  semantic.resetCandidateContextCache();
}

function getAssessmentDimensions(member) {
  if (!member || typeof member !== 'object') return null;
  const cached = dimensionCache.get(member);
  if (cached !== undefined) return cached;
  const assessment = member?.assessment || {};
  let result = null;
  if (assessment.rawDimensions && Object.keys(assessment.rawDimensions).length) {
    result = assessment.rawDimensions;
  } else {
    const direct = assessment.dimensions;
    if (direct && Object.keys(direct).length) {
      result = direct;
    } else {
      const answers = assessment.answers;
      if (answers && Object.keys(answers).length) {
        const scored = assessmentModel.scoreFromAnswers(answers);
        result = scored.rawDimensions || scored.dimensions;
      }
    }
  }
  dimensionCache.set(member, result);
  return result;
}

function getMeiqiuType(member) {
  return member?.assessment?.meiqiuType
    || member?.values?.meiqiuType
    || null;
}

function resolveTypeFromMember(member) {
  if (!member || typeof member !== 'object') return null;
  const cached = meiqiuTypeCache.get(member);
  if (cached !== undefined) return cached;
  const direct = getMeiqiuType(member);
  let result = direct;
  if (!(direct?.code || direct?.lookupCode)) {
    const dims = member?.assessment?.dimensions;
    if (dims && Object.keys(dims).length) {
      result = assessmentModel.deriveMeiqiuType(dims);
    }
  }
  meiqiuTypeCache.set(member, result);
  return result;
}

function formatMeiqiuTypeLine(memberA, memberB) {
  const typeA = resolveTypeFromMember(memberA);
  const typeB = resolveTypeFromMember(memberB);
  if (!typeA?.name && !typeB?.name) return null;
  const labelA = typeA?.name ? `${typeA.emoji || ''}${typeA.name}`.trim() : '—';
  const labelB = typeB?.name ? `${typeB.emoji || ''}${typeB.name}`.trim() : '—';
  const pair = assessmentModel.getMeiqiuPairDynamic(typeA, typeB);
  if (pair?.pairName) {
    return `煤球速配：${pair.pairName}（${pair.tierLabel}）· ${labelA} × ${labelB}`;
  }
  if (typeA?.id && typeA.id === typeB?.id) {
    return `煤球类型：双方同为 ${labelA}，相处底色接近`;
  }
  return `煤球类型：${labelA} × ${labelB}`;
}

/** 测评契合 → 35 分。优先使用八模块同频兼容度，缺失时回退到原始答题向量相似。 */
function scoreAssessmentFit(viewer, candidate) {
  const dimsA = getAssessmentDimensions(viewer);
  const dimsB = getAssessmentDimensions(candidate);
  if (dimsA && dimsB) {
    const compat = assessmentModel.dimensionSimilarity(dimsA, dimsB);
    const reasons = [...(compat.reasons || [])];
    if (compat.tier) reasons.unshift(`同频等级：${compat.tier}（${compat.score}%）`);
    const typeA = resolveTypeFromMember(viewer);
    const typeB = resolveTypeFromMember(candidate);
    const pair = typeA && typeB ? assessmentModel.getMeiqiuPairDynamic(typeA, typeB) : null;
    if (pair?.pairName) reasons.unshift(`煤球速配：${pair.pairName}（${pair.tierLabel}）`);
    let bonus = pair?.scoreBonus || 0;
    let score = compat.score;
    if (bonus) score = Math.min(100, score + bonus);
    return {
      score: scaleScore(score, 100, getWeights().assessment),
      percent: score,
      tier: compat.tier,
      reasons,
      warnings: compat.warnings || [],
      meiqiuPair: pair,
      mode: 'dimension',
    };
  }

  const sim = cosineSimilarity(
    answersToFeatureVector(viewer),
    answersToFeatureVector(candidate),
  );
  return {
    score: scaleScore(sim, 100, getWeights().assessment),
    percent: sim,
    reasons: [],
    warnings: [],
    mode: 'raw-vector',
  };
}

function scorePersonalityPrefs(personalityPrefs, ctx) {
  const prefs = normalizeList(personalityPrefs);
  if (!prefs.length) return { ratio: 100, hits: [] };
  const hits = [];
  for (const pref of prefs) {
    const hit = semantic.matchPersonalityPref(pref, ctx);
    if (hit.matched && hit.confidence >= 55) hits.push({ req: pref, ...hit });
  }
  return {
    ratio: Math.round((hits.length / prefs.length) * 100),
    hits,
  };
}

/** 择偶偏好 → 15 分：加分项 + 性格偏好 + 颜值气质（可选软加分） */
function scorePreferenceFit(viewer, candidate) {
  const pp = viewer.match?.partnerPrefs || {};
  const ctx = semantic.buildCandidateContext(candidate);
  const niceToHave = normalizeList(pp.niceToHave);
  const personalityPrefs = normalizeList(pp.personalityPrefs);
  const prefW = tuesdayAppearance.getPreferenceWeights();

  const nice = semantic.scoreNiceToHaveList(niceToHave, ctx);
  const personality = scorePersonalityPrefs(personalityPrefs, ctx);
  const appearance = tuesdayAppearance.scoreAppearancePreference(viewer, candidate);
  const beautyRef = tuesdayAppearance.scoreBeautyScoreReference(viewer, candidate);

  let score = 0;
  score += niceToHave.length ? (nice.ratio / 100) * prefW.nice : prefW.nice;
  score += personalityPrefs.length ? (personality.ratio / 100) * prefW.personality : prefW.personality;
  if (prefW.appearance > 0) {
    score += appearance.score;
  }
  if (beautyRef.enabled && beautyRef.max > 0) {
    score += beautyRef.score;
  }

  // 内部偏好子分按默认 15 分刻度校准，再缩放到当前配置权重
  score = scaleScore(
    clamp(Math.round(score), 0, DEFAULT_WEIGHTS.preference),
    DEFAULT_WEIGHTS.preference,
    getWeights().preference,
  );

  const reasons = [];
  if (niceToHave.length) reasons.push(`加分项 ${nice.hits.length}/${niceToHave.length}`);
  if (personalityPrefs.length) reasons.push(`性格偏好 ${personality.hits.length}/${personalityPrefs.length}`);
  if (appearance.enabled && appearance.prefs.length) {
    if (appearance.status === 'pass') {
      reasons.push(`颜值气质：${appearance.candidateType || '—'} 符合偏好`);
    } else if (appearance.status === 'miss') {
      reasons.push('颜值气质：与偏好不完全一致');
    } else if (appearance.status === 'unknown') {
      reasons.push('颜值气质：对方尚未自填');
    }
  }
  if (beautyRef.enabled && beautyRef.reason) {
    reasons.push(beautyRef.reason);
  }

  return {
    score,
    reasons,
    nice,
    personality,
    appearance,
    beautyRef,
  };
}

function scoreDirection(viewer, candidate, moodMap, moodAnalysisMap) {
  if (!oppositeGender(viewer, candidate)) return null;

  const hardResult = hardScoring.scoreHardProfileFlexible(viewer, candidate);
  const assessmentFit = scoreAssessmentFit(viewer, candidate);
  const preferenceFit = scorePreferenceFit(viewer, candidate);
  const moodA = moodMap.get(viewer.memberId);
  const moodB = moodMap.get(candidate.memberId);
  const analysisA = moodAnalysisMap.get(viewer.memberId);
  const analysisB = moodAnalysisMap.get(candidate.memberId);
  const moodRaw = moodSemantic.scoreMoodSemantic(moodA, moodB, analysisA, analysisB);
  const hard = scaleScore(hardResult.total, hardScoring.WEIGHTS_HARD, getWeights().hard);
  const assessment = assessmentFit.score;
  const preference = preferenceFit.score;
  const mood = scaleScore(moodRaw, moodSemantic.WEIGHTS_MOOD, getWeights().mood);
  const total = hard + assessment + preference + mood;

  return {
    total: clamp(total, 0, 100),
    hard,
    hardRaw: hardResult.total,
    assessment,
    personality: assessment,
    assessmentPercent: assessmentFit.percent,
    assessmentReasons: assessmentFit.reasons,
    assessmentWarnings: assessmentFit.warnings,
    preference,
    preferenceReasons: preferenceFit.reasons,
    appearanceMatch: preferenceFit.appearance,
    mood,
    moodRaw,
    hardBreakdown: hardResult.breakdown,
    moodNote: moodSemantic.buildMoodMatchNote(analysisA, analysisB, moodRaw),
  };
}

function buildRankings(pool, moodMap, moodAnalysisMap) {
  if (pool.length > POOL_PREFILTER_THRESHOLD) {
    return buildRankingsPrefiltered(pool, moodMap, moodAnalysisMap);
  }
  const rankings = new Map();
  for (const viewer of pool) {
    const rows = [];
    for (const other of pool) {
      if (viewer.memberId === other.memberId) continue;
      const scored = scoreDirection(viewer, other, moodMap, moodAnalysisMap);
      if (!scored) continue;
      rows.push({ id: other.memberId, ...scored });
    }
    rows.sort((a, b) => b.total - a.total || b.hard - a.hard || b.assessment - a.assessment || b.preference - a.preference || b.mood - a.mood);
    rankings.set(viewer.memberId, rows);
  }
  return rankings;
}

/** 大池预筛选：先用硬性资料分粗排，再对 Top-K 做全量评分，避免 O(n²) */
function buildRankingsPrefiltered(pool, moodMap, moodAnalysisMap) {
  const topK = Math.max(40, Math.min(PREFILTER_CANDIDATES_PER_VIEWER, pool.length));
  const byId = new Map(pool.map((m) => [m.memberId, m]));

  // 1) 每个会员按硬性分取 Top-K，收集无向候选边（去重）
  const pairMap = new Map();
  for (const viewer of pool) {
    const quickRows = [];
    for (const other of pool) {
      if (viewer.memberId === other.memberId) continue;
      if (!oppositeGender(viewer, other)) continue;
      const hardResult = hardScoring.scoreHardProfileFlexible(viewer, other);
      quickRows.push({ other, hardQuick: hardResult.total });
    }
    quickRows.sort((a, b) => b.hardQuick - a.hardQuick);
    for (const row of quickRows.slice(0, topK)) {
      const key = pairKey(viewer.memberId, row.other.memberId);
      if (!pairMap.has(key)) pairMap.set(key, [viewer, row.other]);
    }
  }

  // 2) 对每条候选边同时计算两个方向：只算单向会让「对方没把我放进 Top-K」的好配对丢失
  const rankings = new Map(pool.map((m) => [m.memberId, []]));
  for (const [a, b] of pairMap.values()) {
    const scoreAB = scoreDirection(a, b, moodMap, moodAnalysisMap);
    if (scoreAB) rankings.get(a.memberId).push({ id: b.memberId, ...scoreAB });
    const scoreBA = scoreDirection(b, a, moodMap, moodAnalysisMap);
    if (scoreBA) rankings.get(b.memberId).push({ id: a.memberId, ...scoreBA });
  }
  for (const rows of rankings.values()) {
    rows.sort((a, b) => b.total - a.total || b.hard - a.hard || b.assessment - a.assessment || b.preference - a.preference || b.mood - a.mood);
  }
  return rankings;
}

function pairCombinedScore(scoreAB, scoreBA) {
  if (!scoreAB || !scoreBA) return 0;
  return Math.round((scoreAB.total + scoreBA.total) / 2);
}

function pairKey(idA, idB) {
  return idA < idB ? `${idA}|${idB}` : `${idB}|${idA}`;
}

function normalizePairIds(a, b) {
  const maleId = a.profile?.gender === '男' ? a.memberId : b.memberId;
  const femaleId = a.profile?.gender === '女' ? a.memberId : b.memberId;
  return { memberAId: maleId, memberBId: femaleId };
}

function buildPairReasons(nameA, nameB, scoreAB, scoreBA, combined, matchKind, memberA = null, memberB = null) {
  const w = getWeights();
  const fmt = (from, to, s) => (
    `${from}→${to}：硬性 ${s.hard}/${w.hard} · 同频测评 ${s.assessment}/${w.assessment} · 偏好 ${s.preference}/${w.preference} · 心情 ${s.mood}/${w.mood} · 小计 ${s.total}`
  );
  const lines = [
    fmt(nameA, nameB, scoreAB),
    fmt(nameB, nameA, scoreBA),
  ];
  const meiqiuLine = memberA && memberB ? formatMeiqiuTypeLine(memberA, memberB) : null;
  if (meiqiuLine) lines.push(meiqiuLine);
  const prefReasons = [
    ...(scoreAB.preferenceReasons || []).map((r) => `${nameA}偏好：${r}`),
    ...(scoreBA.preferenceReasons || []).map((r) => `${nameB}偏好：${r}`),
  ];
  lines.push(...prefReasons.slice(0, 4));
  const assessmentReasons = [
    ...(scoreAB.assessmentReasons || []),
    ...(scoreBA.assessmentReasons || []),
  ];
  const warnings = [
    ...(scoreAB.assessmentWarnings || []),
    ...(scoreBA.assessmentWarnings || []),
  ];
  if (assessmentReasons.length) {
    lines.push(`同频亮点：${[...new Set(assessmentReasons)].slice(0, 4).join('；')}`);
  }
  if (warnings.length) lines.push(`需关注：${[...new Set(warnings)].slice(0, 2).join('；')}`);
  if (scoreAB.moodNote) lines.push(scoreAB.moodNote);
  const kindLabel = matchKind === 'mutual-top1'
    ? '双向 TOP1 优先'
    : '综合分贪心补缺';
  lines.push(`${kindLabel} · 综合 ${combined} 分（门槛≥${getMinPairScore()}）`);
  return lines;
}

function collectMutualTop1Candidates(eligiblePool, rankings, scoreLookup, blockedPairKeys = null) {
  const blocked = blockedPairKeys || new Set();
  const out = [];
  const seen = new Set();
  for (const a of eligiblePool) {
    const rankA = rankings.get(a.memberId) || [];
    if (!rankA.length) continue;
    const topB = rankA[0];
    if (blocked.has(pairKey(a.memberId, topB.id))) continue;
    const rankB = rankings.get(topB.id) || [];
    if (!rankB.length || rankB[0].id !== a.memberId) continue;

    const scoreAB = scoreLookup.get(`${a.memberId}:${topB.id}`);
    const scoreBA = scoreLookup.get(`${topB.id}:${a.memberId}`);
    const combined = pairCombinedScore(scoreAB, scoreBA);
    if (combined < getMinPairScore()) continue;

    const key = pairKey(a.memberId, topB.id);
    if (seen.has(key)) continue;
    seen.add(key);

    const b = eligiblePool.find((m) => m.memberId === topB.id);
    if (!b) continue;
    const { memberAId, memberBId } = normalizePairIds(a, b);
    out.push({
      key,
      memberAId,
      memberBId,
      score: combined,
      scoreAB,
      scoreBA,
      matchKind: 'mutual-top1',
    });
  }
  return out;
}

function collectScoreCandidates(eligiblePool, scoreLookup, blockedPairKeys = null) {
  const blocked = blockedPairKeys || new Set();
  const out = [];
  const seen = new Set();
  for (const a of eligiblePool) {
    for (const b of eligiblePool) {
      if (a.memberId === b.memberId || !oppositeGender(a, b)) continue;
      if (blocked.has(pairKey(a.memberId, b.memberId))) continue;
      const scoreAB = scoreLookup.get(`${a.memberId}:${b.memberId}`);
      const scoreBA = scoreLookup.get(`${b.memberId}:${a.memberId}`);
      if (!scoreAB || !scoreBA) continue;
      const combined = pairCombinedScore(scoreAB, scoreBA);
      if (combined < getMinPairScore()) continue;

      const key = pairKey(a.memberId, b.memberId);
      if (seen.has(key)) continue;
      seen.add(key);

      const { memberAId, memberBId } = normalizePairIds(a, b);
      out.push({
        key,
        memberAId,
        memberBId,
        score: combined,
        scoreAB,
        scoreBA,
        matchKind: 'score-greedy',
      });
    }
  }
  return out;
}

function greedyAssign(candidates, eligiblePool, used) {
  const pairs = [];
  for (const c of candidates) {
    if (used.has(c.memberAId) || used.has(c.memberBId)) continue;
    used.add(c.memberAId);
    used.add(c.memberBId);
    const ma = eligiblePool.find((m) => m.memberId === c.memberAId);
    const mb = eligiblePool.find((m) => m.memberId === c.memberBId);
    pairs.push({
      memberAId: c.memberAId,
      memberBId: c.memberBId,
      score: c.score,
      matchKind: c.matchKind,
      reasons: buildPairReasons(
        ma?.profile?.name || '男方',
        mb?.profile?.name || '女方',
        c.scoreAB,
        c.scoreBA,
        c.score,
        c.matchKind,
        ma,
        mb,
      ),
      breakdown: { ab: c.scoreAB, ba: c.scoreBA, combined: c.score },
    });
  }
  return pairs;
}

/**
 * @param {object[]} pool
 * @param {Map<string,string>} moodMap
 * @param {Map<string,object>} [moodAnalysisMap]
 * @param {Set|string[]|null} [blockedPairKeys]
 * @param {object} [scoreConfig] hard/assessment/preference/mood/minPairScore
 */
function runTuesdayMatching(pool, moodMap = new Map(), moodAnalysisMap = null, blockedPairKeys = null, scoreConfig = null) {
  return withScoreConfig(scoreConfig, () => {
    resetMatchCaches();
    const blocked = blockedPairKeys instanceof Set
      ? blockedPairKeys
      : new Set(Array.isArray(blockedPairKeys) ? blockedPairKeys : []);
    const men = pool.filter((m) => m.profile?.gender === '男');
    const women = pool.filter((m) => m.profile?.gender === '女');
    if (!men.length || !women.length) {
      return {
        pairs: [],
        message: '需男女均有报名且完成问卷',
        stats: { candidates: pool.length, mutualTop1: 0, scoreGreedy: 0, matched: 0, blocked: 0 },
        scoreConfig: {
          ...getWeights(),
          minPairScore: getMinPairScore(),
        },
      };
    }

    const analysisMap = moodAnalysisMap || new Map();
    for (const m of pool) {
      if (!analysisMap.has(m.memberId)) {
        analysisMap.set(m.memberId, moodSemantic.analyzeWeeklyMood(moodMap.get(m.memberId)));
      }
    }

    const eligiblePool = pool.filter((m) => !analysisMap.get(m.memberId)?.blocked);
    const blockedCount = pool.length - eligiblePool.length;

    const rankings = buildRankings(eligiblePool, moodMap, analysisMap);
    const scoreLookup = new Map();
    for (const viewer of eligiblePool) {
      for (const row of rankings.get(viewer.memberId) || []) {
        scoreLookup.set(`${viewer.memberId}:${row.id}`, row);
      }
    }

    const mutualCandidates = collectMutualTop1Candidates(eligiblePool, rankings, scoreLookup, blocked);
    const scoreCandidates = collectScoreCandidates(eligiblePool, scoreLookup, blocked);

    mutualCandidates.sort((a, b) => b.score - a.score);
    scoreCandidates.sort((a, b) => b.score - a.score);

    const used = new Set();
    const mutualPairs = greedyAssign(mutualCandidates, eligiblePool, used);
    const greedyPairs = greedyAssign(scoreCandidates, eligiblePool, used);
    const pairs = [...mutualPairs, ...greedyPairs];

    const mutualTop1Matched = mutualPairs.length;
    const scoreGreedyMatched = greedyPairs.length;
    const minPair = getMinPairScore();

    return {
      pairs,
      message: pairs.length
        ? `共 ${pairs.length} 对（双向 TOP1 ${mutualTop1Matched} 对，综合分补缺 ${scoreGreedyMatched} 对，门槛≥${minPair}）`
        : blockedCount
          ? `无合格配对（${blockedCount} 人因心情违规被禁止匹配）`
          : `无综合分≥${minPair} 的可配对组合`,
      stats: {
        candidates: pool.length,
        eligible: eligiblePool.length,
        blocked: blockedCount,
        ranked: [...rankings.values()].filter((r) => r.length).length,
        mutualTop1: mutualCandidates.length,
        mutualTop1Matched,
        scoreGreedy: scoreGreedyMatched,
        matched: pairs.length,
      },
      scoreConfig: {
        ...getWeights(),
        minPairScore: minPair,
      },
    };
  });
}

module.exports = {
  WEIGHTS,
  MIN_PAIR_SCORE,
  DEFAULT_WEIGHTS,
  DEFAULT_MIN_PAIR_SCORE,
  getWeights,
  getMinPairScore,
  resolveScoreConfig,
  hasHardBottomConflict: hardScoring.hasHardBottomConflict,
  analyzeWeeklyMood: moodSemantic.analyzeWeeklyMood,
  scoreDirection,
  scorePreferenceFit,
  runTuesdayMatching,
  tuesdayAppearance,
};
