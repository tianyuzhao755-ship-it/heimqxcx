#!/usr/bin/env node
/** 配对结果质量 — docker exec meiqiu-backend node scripts/verify-match-quality.js */
const db = require('../db');
const { scorePairFull } = require('../seed-match-calibration');

const weekKey = process.argv[2] || '2099-01-07';

async function main() {
  await db.waitForDb();
  const rows = await db.listTuesdayMatchResults(weekKey);
  let highMatch = 0;
  let total = 0;
  let sumScore = 0;
  const details = [];
  for (const r of rows) {
    const a = await db.findMemberById(r.member_a_id);
    const b = await db.findMemberById(r.member_b_id);
    if (!a || !b) continue;
    const s = scorePairFull(a, b);
    total += 1;
    sumScore += s.finalScore;
    if (s.finalScore >= 70) highMatch += 1;
    details.push({
      names: `${a.profile?.name}/${b.profile?.name}`,
      final: s.finalScore,
      level: s.level,
      ruleScore: r.score,
      aiScore: r.ai_score,
    });
  }
  const v3 = await db.listTuesdayMatchDecisionV3(weekKey);
  console.log(JSON.stringify({
    weekKey,
    total,
    highMatch,
    avgFinal: total ? Math.round(sumScore / total) : 0,
    highRatePct: total ? Math.round((highMatch / total) * 100) : 0,
    v3Pairs: v3.length,
    details,
  }));
  await db.pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
