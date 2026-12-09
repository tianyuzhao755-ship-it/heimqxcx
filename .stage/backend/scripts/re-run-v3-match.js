#!/usr/bin/env node
/** docker exec meiqiu-backend node scripts/re-run-v3-match.js [weekKey] */
const db = require('../db');
const entry = require('../services/tuesday-match-entry');

const weekKey = process.argv[2] || '2099-01-07';

(async () => {
  await db.waitForDb();
  await db.clearTuesdayMatchResults(weekKey);
  await db.clearTuesdayMatchDecisionV3(weekKey);
  const r = await entry.runTuesdayWeeklyMatch(weekKey, {
    force: true,
    awaitPostMatchAi: true,
  });
  console.log(JSON.stringify({
    ok: r.ok,
    matched: r.matched,
    orchestrator: r.orchestrator,
    algorithm: r.algorithm,
    authoritative: r.authoritative,
  }));

  const { rows } = await db.query(
    'SELECT COUNT(*)::int AS n FROM ai_match_intelligence_results WHERE week_key = $1',
    [weekKey]
  );
  console.log('intelligence_rows', rows[0]?.n ?? 0);
  await db.pool.end();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
