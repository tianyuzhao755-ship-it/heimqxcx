/**
 * AI 配对求解器 V3 — 基于 AI Score 的全局 1v1 分配
 */

const flags = require('./feature-flags-v3');
const { pairKey } = require('./rule-candidate-generator');
const { scorePairFull } = require('../../seed-match-calibration');

function normalizePairIds(a, b) {
  if (a.profile?.gender === '男' || b.profile?.gender === '女') {
    return { memberAId: a.memberId, memberBId: b.memberId };
  }
  return { memberAId: b.memberId, memberBId: a.memberId };
}

function buildScoredEdges(pool, scoredPairs) {
  const memberById = new Map(pool.map((m) => [m.memberId, m]));
  const edges = [];

  for (const sp of scoredPairs) {
    const viewer = memberById.get(sp.viewerId);
    const candidate = memberById.get(sp.candidateId);
    if (!viewer || !candidate) continue;
    edges.push({
      ...sp,
      viewer,
      candidate,
    });
  }
  return edges;
}

function collectMutualTop1(edges, used, minScore) {
  const topByViewer = new Map();
  for (const e of edges) {
    const list = topByViewer.get(e.viewerId) || [];
    list.push(e);
    topByViewer.set(e.viewerId, list);
  }
  for (const [id, list] of topByViewer) {
    list.sort((a, b) => b.aiScore - a.aiScore);
    topByViewer.set(id, list);
  }

  const pairs = [];
  const seen = new Set();
  for (const e of edges) {
    const pk = pairKey(e.viewerId, e.candidateId);
    if (seen.has(pk)) continue;
    const topForViewer = topByViewer.get(e.viewerId)?.[0];
    const topForCandidate = topByViewer.get(e.candidateId)?.[0];
    if (!topForViewer || topForCandidate?.candidateId !== e.viewerId) continue;
    if (topForViewer.candidateId !== e.candidateId) continue;
    if (e.aiScore < minScore) continue;
    if (used.has(e.viewerId) || used.has(e.candidateId)) continue;

    seen.add(pk);
    used.add(e.viewerId);
    used.add(e.candidateId);
    const { memberAId, memberBId } = normalizePairIds(e.viewer, e.candidate);
    pairs.push({
      memberAId,
      memberBId,
      aiScore: e.aiScore,
      ruleScore: e.ruleScore,
      confidence: e.confidence,
      breakdown: e.breakdown,
      matchKind: 'ai-mutual-top1',
      forward: e.forward,
      reverse: e.reverse,
      pairKey: pk,
    });
  }
  return pairs;
}

function greedyAssign(edges, used, minScore) {
  const sorted = [...edges].sort((a, b) => b.aiScore - a.aiScore || b.ruleScore - a.ruleScore);
  const pairs = [];
  const seenPair = new Set();

  for (const e of sorted) {
    if (used.has(e.viewerId) || used.has(e.candidateId)) continue;
    if (e.aiScore < minScore) continue;
    const pk = pairKey(e.viewerId, e.candidateId);
    if (seenPair.has(pk)) continue;
    seenPair.add(pk);
    used.add(e.viewerId);
    used.add(e.candidateId);
    const { memberAId, memberBId } = normalizePairIds(e.viewer, e.candidate);
    pairs.push({
      memberAId,
      memberBId,
      aiScore: e.aiScore,
      ruleScore: e.ruleScore,
      confidence: e.confidence,
      breakdown: e.breakdown,
      matchKind: 'ai-score-greedy',
      forward: e.forward,
      reverse: e.reverse,
      pairKey: pk,
    });
  }
  return pairs;
}

function buildPairReasons(pair) {
  const reasons = [];
  reasons.push(
    pair.matchKind === 'ai-mutual-top1'
      ? 'AI 智能匹配：双向最优互选'
      : 'AI 智能匹配：综合学习分最优配对'
  );
  reasons.push(`AI 契合 ${pair.aiScore} 分（规则基础 ${pair.ruleScore} 分）`);
  if (pair.breakdown?.coldStart) {
    reasons.push('反馈越多，下周匹配越懂您');
  }
  return reasons;
}

function filterByMarriageCompat(edges, minMarriageScore) {
  if (!minMarriageScore || minMarriageScore <= 0) return edges;
  return edges.filter((e) => {
    try {
      return scorePairFull(e.viewer, e.candidate).finalScore >= minMarriageScore;
    } catch {
      return true;
    }
  });
}

function solvePairing(pool, scoredPairs) {
  const minScore = flags.getMinAiPairScore();
  const minMarriage = flags.getMinMarriageCompatScore();
  let edges = buildScoredEdges(pool, scoredPairs);
  if (minMarriage > 0) {
    edges = filterByMarriageCompat(edges, minMarriage);
  }
  const used = new Set();
  const mutual = collectMutualTop1(edges, used, minScore);
  const greedy = greedyAssign(edges, used, minScore);
  const rawPairs = [...mutual, ...greedy];

  const pairs = rawPairs.map((p) => ({
    ...p,
    score: p.aiScore,
    reasons: buildPairReasons(p),
    breakdown: {
      ab: p.forward,
      ba: p.reverse,
      combined: p.aiScore,
      rule_combined: p.ruleScore,
      v3: p.breakdown,
    },
  }));

  const matchedIds = new Set();
  pairs.forEach((p) => {
    matchedIds.add(p.memberAId);
    matchedIds.add(p.memberBId);
  });

  return {
    pairs,
    unmatched: pool.filter((m) => !matchedIds.has(m.memberId)).map((m) => m.memberId),
    stats: {
      mutualTop1: mutual.length,
      scoreGreedy: greedy.length,
      matched: pairs.length,
      minAiScore: minScore,
      minMarriageCompat: minMarriage,
    },
  };
}

module.exports = {
  solvePairing,
  buildPairReasons,
};
