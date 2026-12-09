/**
 * AI Decision Engine V3 — Rule 候选 → AI Score → 最终配对
 */

const poolBuilder = require('./pool-builder-v3');
const ruleCandidates = require('./rule-candidate-generator');
const scoreEngine = require('./ai-match-score-v3');
const pairingSolver = require('./ai-pairing-solver-v3');
const flags = require('./feature-flags-v3');

async function decide(poolCtx) {
  const { matrix } = ruleCandidates.buildCandidateMatrix(poolCtx);
  const memberIds = poolCtx.pool.map((m) => m.memberId);

  const contextByMember = {};
  await Promise.all(memberIds.map(async (id) => {
    contextByMember[id] = await scoreEngine.loadMemberContext(id, poolCtx.weekKey);
  }));

  const scoredPairs = [];
  const seenDirected = new Set();

  for (const [viewerId, rows] of matrix) {
    for (const entry of rows) {
      const directedKey = `${entry.viewerId}:${entry.candidateId}`;
      if (seenDirected.has(directedKey)) continue;
      seenDirected.add(directedKey);

      const viewerCtx = contextByMember[entry.viewerId];
      const candidateCtx = contextByMember[entry.candidateId];
      const scored = scoreEngine.computeAiMatchScore(
        entry,
        viewerCtx,
        candidateCtx,
        poolCtx.moodAnalysisMap
      );
      scoredPairs.push(scored);
    }
  }

  const result = pairingSolver.solvePairing(poolCtx.pool, scoredPairs);
  const avgConfidence = result.pairs.length
    ? result.pairs.reduce((s, p) => s + (p.confidence || 0), 0) / result.pairs.length
    : 0;

  return {
    ...result,
    weekKey: poolCtx.weekKey,
    algorithm: 'tuesday-ai-v3',
    decisionVersion: flags.DECISION_VERSION,
    confidence: Math.round(avgConfidence * 100) / 100,
    message: result.pairs.length
      ? `AI V3 共 ${result.pairs.length} 对（双向 ${result.stats.mutualTop1}，贪心 ${result.stats.scoreGreedy}）`
      : 'AI V3 无合格配对',
    poolCtx,
  };
}

async function runDecisionForWeek(weekKey, opts = {}) {
  const poolCtx = await poolBuilder.buildEligiblePool(weekKey, opts);
  const men = poolCtx.pool.filter((m) => m.profile?.gender === '男');
  const women = poolCtx.pool.filter((m) => m.profile?.gender === '女');

  if (poolCtx.pool.length < 2) {
    return {
      ok: true,
      weekKey: poolCtx.weekKey,
      matched: 0,
      message: '报名人数不足',
      pairs: [],
    };
  }
  if (!men.length || !women.length) {
    return {
      ok: true,
      weekKey: poolCtx.weekKey,
      matched: 0,
      message: '需男女均有报名且完成问卷',
      pairs: [],
    };
  }

  const decision = await decide(poolCtx);
  return {
    ok: true,
    weekKey: poolCtx.weekKey,
    matched: decision.pairs.length,
    pairs: decision.pairs,
    message: decision.message,
    stats: decision.stats,
    algorithm: decision.algorithm,
    decisionVersion: decision.decisionVersion,
    confidence: decision.confidence,
    poolCtx,
  };
}

module.exports = {
  decide,
  runDecisionForWeek,
};
