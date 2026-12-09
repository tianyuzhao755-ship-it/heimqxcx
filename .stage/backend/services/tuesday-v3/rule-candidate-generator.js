/**
 * Rule 候选生成器 — 硬约束 + scoreDirection，不产出最终配对
 */

const tuesdayMatchEngine = require('../../tuesday-match-engine');

const MIN_RULE_SCORE = tuesdayMatchEngine.MIN_PAIR_SCORE ?? 55;

function oppositeGender(a, b) {
  const ga = a?.profile?.gender;
  const gb = b?.profile?.gender;
  return (ga === '男' && gb === '女') || (ga === '女' && gb === '男');
}

function pairKey(aId, bId) {
  return aId < bId ? `${aId}:${bId}` : `${bId}:${aId}`;
}

function combinedScore(forward, reverse) {
  if (!forward || !reverse) return null;
  return Math.round((forward.total + reverse.total) / 2);
}

/**
 * @param {object} poolCtx buildEligiblePool 输出
 * @returns {{ matrix: Map<string, object[]>, pairLookup: Map<string, object> }}
 */
function buildCandidateMatrix(poolCtx) {
  const { pool, moodMap, moodAnalysisMap, blockedPairs } = poolCtx;
  const matrix = new Map();
  const pairLookup = new Map();

  for (const viewer of pool) {
    const rows = [];
    for (const other of pool) {
      if (viewer.memberId === other.memberId || !oppositeGender(viewer, other)) continue;
      const pk = pairKey(viewer.memberId, other.memberId);
      if (blockedPairs?.has(pk)) continue;

      const forward = tuesdayMatchEngine.scoreDirection(
        viewer, other, moodMap, moodAnalysisMap
      );
      const reverse = tuesdayMatchEngine.scoreDirection(
        other, viewer, moodMap, moodAnalysisMap
      );
      if (!forward || !reverse) continue;

      const ruleScore = combinedScore(forward, reverse);
      if (ruleScore == null || ruleScore < MIN_RULE_SCORE) continue;

      const entry = {
        viewerId: viewer.memberId,
        candidateId: other.memberId,
        pairKey: pk,
        ruleScore,
        forward,
        reverse,
        hardPass: true,
        breakdown: { ab: forward, ba: reverse, combined: ruleScore },
      };
      rows.push(entry);
      pairLookup.set(`${viewer.memberId}:${other.memberId}`, entry);
    }
    rows.sort((a, b) => b.ruleScore - a.ruleScore);
    matrix.set(viewer.memberId, rows);
  }

  return { matrix, pairLookup, minRuleScore: MIN_RULE_SCORE };
}

module.exports = {
  buildCandidateMatrix,
  pairKey,
  oppositeGender,
  MIN_RULE_SCORE,
};
