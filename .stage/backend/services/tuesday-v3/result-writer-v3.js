/**
 * V3 结果写入 — tuesday_match_results + decision_v3 审计
 */

const db = require('../../db');
const flags = require('./feature-flags-v3');

function buildV3ScoreSnapshot(pair) {
  const ab = pair.breakdown?.ab;
  const ba = pair.breakdown?.ba;
  const base = ab && ba ? {
    hard_score: Math.round(((ab.hard || 0) + (ba.hard || 0)) / 2),
    assessment_score: Math.round(((ab.assessment || 0) + (ba.assessment || 0)) / 2),
    preference_score: Math.round(((ab.preference || 0) + (ba.preference || 0)) / 2),
    mood_score: Math.round(((ab.mood || 0) + (ba.mood || 0)) / 2),
  } : {};

  return {
    ...base,
    total_score: pair.aiScore ?? pair.score,
    rule_score: pair.ruleScore,
    ai_score: pair.aiScore ?? pair.score,
    v3_breakdown: pair.breakdown?.v3 || pair.breakdown,
    decision_version: flags.DECISION_VERSION,
    source: 'tuesday_ai_v3',
    captured_at: new Date().toISOString(),
  };
}

async function persistDecision(decision, { authoritative = true } = {}) {
  const wk = String(decision.weekKey || '').slice(0, 16);
  if (authoritative) {
    await db.clearTuesdayMatchResults(wk);
  }
  await db.clearTuesdayMatchDecisionV3(wk);

  const insertedResults = [];
  const pairBreakdowns = {};

  for (const pair of decision.pairs || []) {
    const snapshot = buildV3ScoreSnapshot(pair);
    let row = null;
    if (authoritative) {
      row = await db.insertTuesdayMatchResult({
        weekKey: wk,
        memberAId: pair.memberAId,
        memberBId: pair.memberBId,
        score: pair.aiScore ?? pair.score,
        reasons: pair.reasons,
        scoreBreakdownSnapshot: snapshot,
      });
      if (row) insertedResults.push(row);
    }

    await db.insertTuesdayMatchDecisionV3({
      weekKey: wk,
      memberAId: pair.memberAId,
      memberBId: pair.memberBId,
      ruleScore: pair.ruleScore,
      aiScore: pair.aiScore ?? pair.score,
      confidence: pair.confidence ?? decision.confidence ?? 0,
      decisionVersion: decision.decisionVersion || flags.DECISION_VERSION,
      scoreBreakdown: snapshot,
      isAuthoritative: authoritative,
    });

    if (pair.breakdown) {
      const pk = db.buildTuesdayAiMatchPairKey(pair.memberAId, pair.memberBId, wk);
      pairBreakdowns[pk] = { ...pair.breakdown, score_breakdown_snapshot: snapshot };
    }
  }

  if (authoritative && insertedResults.length) {
    await db.assignTuesdayMatchSeqNos(wk);
    const withSeq = await db.listTuesdayMatchResults(wk);
    const seqById = new Map(withSeq.map((r) => [r.id, r.seq_no]));
    for (const row of insertedResults) {
      if (seqById.has(row.id)) row.seq_no = seqById.get(row.id);
    }
  }

  return { insertedResults, pairBreakdowns, weekKey: wk };
}

module.exports = {
  buildV3ScoreSnapshot,
  persistDecision,
};
