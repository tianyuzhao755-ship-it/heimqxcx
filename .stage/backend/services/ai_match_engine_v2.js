/**
 * AI Learning Matching Engine v2
 *
 * 独立配对引擎：基于 rule engine 分数 + 学习偏置 + 历史反馈做配对决策。
 * 不调用 runWeeklyMatching；不写入 tuesday_match_results。
 */

const db = require('../db');
const tuesdayMatchEngine = require('../tuesday-match-engine');
const rankingAssistant = require('../tuesday-ai/ai-candidate-ranking-assistant');
const profileBuilder = require('../tuesday-ai/learning-bias-profile');
const biasRanker = require('../tuesday-ai/learning-bias-ranker');

const ENGINE_VERSION = 'ai-match-v2';
const MIN_PAIR_SCORE = tuesdayMatchEngine.MIN_PAIR_SCORE ?? 55;
const AI_BIAS_MAX = 0.15;

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

function oppositeGender(a, b) {
  const ga = a?.profile?.gender;
  const gb = b?.profile?.gender;
  return (ga === '男' && gb === '女') || (ga === '女' && gb === '男');
}

function pairKey(aId, bId) {
  return aId < bId ? `${aId}:${bId}` : `${bId}:${aId}`;
}

function normalizePairIds(a, b) {
  if (a.profile?.gender === '男' || b.profile?.gender === '女') {
    return { memberAId: a.memberId, memberBId: b.memberId };
  }
  return { memberAId: b.memberId, memberBId: a.memberId };
}

function pairCombinedScore(scoreAB, scoreBA) {
  const ab = scoreAB?.total ?? scoreAB ?? 0;
  const ba = scoreBA?.total ?? scoreBA ?? 0;
  return Math.round((ab + ba) / 2);
}

function aiAdjustedScore(engineScore, learningBias) {
  const boost = clamp(learningBias * 100, -AI_BIAS_MAX * 100, AI_BIAS_MAX * 100);
  return clamp(Math.round(engineScore + boost), 0, 100);
}

function buildPairReasons(nameA, nameB, scoreAB, scoreBA, combined, matchKind) {
  const reasons = [];
  if (matchKind === 'mutual-top1') {
    reasons.push('AI 学习引擎：双向 TOP1 互选');
  } else {
    reasons.push('AI 学习引擎：综合分贪心补缺');
  }
  reasons.push(`综合契合 ${combined} 分（${nameA}→${nameB} ${scoreAB?.total ?? scoreAB}，${nameB}→${nameA} ${scoreBA?.total ?? scoreBA}）`);
  return reasons;
}

async function loadLearningContext(memberIds, weekKey) {
  const learningResults = new Map();
  const userMemory = new Map();
  const feedbackHistory = new Map();
  const profiles = new Map();

  const allLearningRows = await db.listAiMatchLearningResultsByWeek(weekKey).catch(() => []);

  await Promise.all(memberIds.map(async (id) => {
    const [memories, feedbacks, profile] = await Promise.all([
      db.listActiveUserMemory(id, 20).catch(() => []),
      db.listTuesdayMatchFeedbacksForMember(id, 20).catch(() => []),
      profileBuilder.buildUserLearningProfile(id, weekKey).catch(() => null),
    ]);
    userMemory.set(id, memories);
    feedbackHistory.set(id, feedbacks);
    profiles.set(id, profile);
    const memberLearning = (allLearningRows || []).filter((row) => {
      const pk = String(row.pair_key || '');
      return pk.includes(id);
    });
    learningResults.set(id, memberLearning);
  }));

  return { learningResults, userMemory, feedbackHistory, profiles };
}

function buildAiRankings(eligiblePool, moodMap, moodAnalysisMap, profiles) {
  const rankings = new Map();
  const aiScoreMap = {};

  for (const viewer of eligiblePool) {
    const oppositePool = eligiblePool.filter(
      (m) => m.memberId !== viewer.memberId && oppositeGender(viewer, m)
    );
    const engineList = rankingAssistant.buildEngineCandidateListForViewer(
      viewer,
      oppositePool,
      moodMap,
      moodAnalysisMap
    );

    const profile = profiles.get(viewer.memberId) || {
      preference_weights: {},
      reject_signals: {},
      success_signals: {},
    };
    const candidates = engineList.map((row, idx) => {
      const other = oppositePool.find((m) => m.memberId === row.candidateId);
      const forward = row.scoreBreakdown?.viewerToCandidate;
      return {
        memberId: row.candidateId,
        name: other?.profile?.name || '',
        score: row.combinedScore ?? row.engineScore ?? 0,
        engineRank: row.engineRank ?? idx + 1,
        features: biasRanker.extractCandidateFeatures(forward, other),
        isMutualTop1: !!row.isMutualTop1,
      };
    });

    const biased = biasRanker.applyLearningBiasRank(candidates, profile, {
      maxBias: AI_BIAS_MAX,
      limit: oppositePool.length,
    });

    const ranked = biased.ranked.map((c) => {
      const engineRow = engineList.find((r) => r.candidateId === c.memberId);
      const forward = engineRow?.scoreBreakdown?.viewerToCandidate;
      const reverse = engineRow?.scoreBreakdown?.candidateToViewer;
      const aiScore = aiAdjustedScore(c.score, c.learningBias ?? 0);
      const pk = pairKey(viewer.memberId, c.memberId);
      aiScoreMap[pk] = {
        engineScore: c.score,
        learningBias: c.learningBias ?? 0,
        aiScore,
        features: c.features,
      };
      return {
        id: c.memberId,
        engineScore: c.score,
        aiScore,
        learningBias: c.learningBias ?? 0,
        isMutualTop1: c.isMutualTop1,
        scoreAB: forward,
        scoreBA: reverse,
      };
    });

    ranked.sort((a, b) => b.aiScore - a.aiScore || b.engineScore - a.engineScore);
    rankings.set(viewer.memberId, ranked);
  }

  return { rankings, aiScoreMap };
}

function collectMutualTop1Candidates(eligiblePool, rankings, blocked) {
  const out = [];
  const seen = new Set();

  for (const a of eligiblePool) {
    const aRank = rankings.get(a.memberId) || [];
    const topB = aRank[0];
    if (!topB) continue;

    const topBRank = rankings.get(topB.id) || [];
    if (topBRank[0]?.id !== a.memberId) continue;
    if (blocked.has(pairKey(a.memberId, topB.id))) continue;

    const combined = pairCombinedScore(topB.scoreAB, topB.scoreBA);
    const aiCombined = Math.round((topB.aiScore + (topBRank[0]?.aiScore ?? topB.aiScore)) / 2);
    const effectiveScore = Math.max(combined, aiCombined);
    if (effectiveScore < MIN_PAIR_SCORE) continue;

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
      score: effectiveScore,
      scoreAB: topB.scoreAB,
      scoreBA: topB.scoreBA,
      aiScore: aiCombined,
      matchKind: 'mutual-top1',
    });
  }
  return out;
}

function collectScoreCandidates(eligiblePool, rankings, blocked) {
  const out = [];
  const seen = new Set();

  for (const a of eligiblePool) {
    for (const b of eligiblePool) {
      if (a.memberId === b.memberId || !oppositeGender(a, b)) continue;
      if (blocked.has(pairKey(a.memberId, b.memberId))) continue;

      const rowAB = (rankings.get(a.memberId) || []).find((r) => r.id === b.memberId);
      const rowBA = (rankings.get(b.memberId) || []).find((r) => r.id === a.memberId);
      if (!rowAB || !rowBA) continue;

      const combined = pairCombinedScore(rowAB.scoreAB, rowBA.scoreAB);
      const aiCombined = Math.round((rowAB.aiScore + rowBA.aiScore) / 2);
      const effectiveScore = Math.max(combined, aiCombined);
      if (effectiveScore < MIN_PAIR_SCORE) continue;

      const key = pairKey(a.memberId, b.memberId);
      if (seen.has(key)) continue;
      seen.add(key);

      const { memberAId, memberBId } = normalizePairIds(a, b);
      out.push({
        key,
        memberAId,
        memberBId,
        score: effectiveScore,
        scoreAB: rowAB.scoreAB,
        scoreBA: rowBA.scoreAB,
        aiScore: aiCombined,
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
      aiScore: c.aiScore ?? c.score,
      matchKind: c.matchKind,
      reasons: buildPairReasons(
        ma?.profile?.name || '男方',
        mb?.profile?.name || '女方',
        c.scoreAB,
        c.scoreBA,
        c.score,
        c.matchKind
      ),
      breakdown: { ab: c.scoreAB, ba: c.scoreBA, combined: c.score, aiCombined: c.aiScore },
    });
  }
  return pairs;
}

/**
 * @param {object} input
 * @param {object[]} input.users - 匹配池会员
 * @param {Map<string,string>} [input.moodMap]
 * @param {Map<string,object>} [input.moodAnalysisMap]
 * @param {Set<string>} [input.blockedPairs]
 * @param {string} [input.weekKey]
 * @param {Map} [input.aiMatchLearningResults]
 * @param {Map} [input.userMemory]
 * @param {Map} [input.feedbackHistory]
 */
async function runAiMatching(input = {}) {
  const pool = input.users || input.pool || [];
  const moodMap = input.moodMap || new Map();
  const moodAnalysisMap = input.moodAnalysisMap || new Map();
  const blocked = input.blockedPairs instanceof Set
    ? input.blockedPairs
    : new Set(Array.isArray(input.blockedPairs) ? input.blockedPairs : []);
  const weekKey = String(input.weekKey || '').slice(0, 16);

  const men = pool.filter((m) => m.profile?.gender === '男');
  const women = pool.filter((m) => m.profile?.gender === '女');
  if (!men.length || !women.length) {
    return {
      pairs: [],
      ai_score_map: {},
      explanation: { summary: '需男女均有报名且完成问卷' },
      confidence: 0,
      message: '需男女均有报名且完成问卷',
      stats: { matched: 0 },
      engine_version: ENGINE_VERSION,
    };
  }

  const analysisMap = moodAnalysisMap;
  for (const m of pool) {
    if (!analysisMap.has(m.memberId)) {
      analysisMap.set(m.memberId, tuesdayMatchEngine.analyzeWeeklyMood(moodMap.get(m.memberId)));
    }
  }

  const eligiblePool = pool.filter((m) => !analysisMap.get(m.memberId)?.blocked);
  const memberIds = eligiblePool.map((m) => m.memberId);

  const ctx = input.profiles
    ? {
      profiles: input.profiles,
      userMemory: input.userMemory || new Map(),
      feedbackHistory: input.feedbackHistory || new Map(),
    }
    : await loadLearningContext(memberIds, weekKey);

  const profiles = input.profiles || ctx.profiles;
  const { rankings, aiScoreMap } = buildAiRankings(
    eligiblePool,
    moodMap,
    analysisMap,
    profiles
  );

  const mutualCandidates = collectMutualTop1Candidates(eligiblePool, rankings, blocked);
  const scoreCandidates = collectScoreCandidates(eligiblePool, rankings, blocked);
  mutualCandidates.sort((a, b) => b.score - a.score);
  scoreCandidates.sort((a, b) => b.score - a.score);

  const used = new Set();
  const mutualPairs = greedyAssign(mutualCandidates, eligiblePool, used);
  const greedyPairs = greedyAssign(scoreCandidates, eligiblePool, used);
  const pairs = [...mutualPairs, ...greedyPairs];

  const avgConfidence = pairs.length
    ? pairs.reduce((sum, p) => {
      const pk = pairKey(p.memberAId, p.memberBId);
      const entry = aiScoreMap[pk];
      const bias = Math.abs(entry?.learningBias ?? 0);
      return sum + clamp(0.55 + bias * 2, 0, 1);
    }, 0) / pairs.length
    : 0;

  const explanation = {
    summary: pairs.length
      ? `AI v2 共 ${pairs.length} 对（双向 TOP1 ${mutualPairs.length}，贪心 ${greedyPairs.length}，门槛≥${MIN_PAIR_SCORE}）`
      : 'AI v2 无合格配对',
    perPair: pairs.reduce((acc, p) => {
      const pk = pairKey(p.memberAId, p.memberBId);
      acc[pk] = {
        matchKind: p.matchKind,
        score: p.score,
        aiScore: p.aiScore,
        reasons: p.reasons,
      };
      return acc;
    }, {}),
    learningInputs: {
      membersWithProfile: [...profiles.values()].filter((p) => p?.meta?.signalCount > 0).length,
      membersWithMemory: memberIds.filter((id) => (ctx.userMemory?.get(id) || []).length > 0).length,
      membersWithFeedback: memberIds.filter((id) => (ctx.feedbackHistory?.get(id) || []).length > 0).length,
    },
  };

  return {
    pairs,
    ai_score_map: aiScoreMap,
    explanation,
    confidence: Math.round(avgConfidence * 100) / 100,
    message: explanation.summary,
    stats: {
      candidates: pool.length,
      eligible: eligiblePool.length,
      mutualTop1: mutualPairs.length,
      scoreGreedy: greedyPairs.length,
      matched: pairs.length,
    },
    engine_version: ENGINE_VERSION,
  };
}

module.exports = {
  ENGINE_VERSION,
  runAiMatching,
  loadLearningContext,
  pairKey,
  aiAdjustedScore,
};
