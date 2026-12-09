#!/usr/bin/env node
/** docker compose exec backend node scripts/dump-match-suggestions.js [seekerName] */
const db = require('../db');
const memberManage = require('../member-manage');

const name = process.argv[2] || '沈佳音';

(async () => {
  await db.waitForDb();
  const { rows } = await db.query(
    `SELECT member_id, profile->>'name' AS name FROM members WHERE profile->>'name' = $1 LIMIT 1`,
    [name]
  );
  if (!rows[0]) {
    console.log(JSON.stringify({ error: 'member_not_found', name }, null, 2));
    await db.pool.end();
    process.exit(1);
  }
  const res = await memberManage.suggestMatches(rows[0].member_id, 8);
  if (res.error) {
    console.log(JSON.stringify(res, null, 2));
    await db.pool.end();
    process.exit(1);
  }
  const out = {
    seeker: res.target?.profile?.name,
    seekerId: res.target?.memberId,
    count: res.suggestions?.length,
    copilotBrief: res.copilotBrief,
    suggestions: (res.suggestions || []).map((s, i) => ({
      rank: i + 1,
      name: s.member?.profile?.name,
      score: s.score,
      displayRank: s.displayRank,
      drStatus: s.decisionReport?.status,
      decisionLabel: s.decisionReport?.decisionLabel,
      llmGenerated: s.decisionReport?.matchAdvice?.llmGenerated,
      narrative: s.decisionReport?.matchAdvice?.narrative,
      matchAdviceAction: s.decisionReport?.matchAdvice?.action,
      executiveBody: s.decisionReport?.executiveSummary?.body?.slice(0, 120),
      displayPackHighlight: s.displayPack?.highlight,
      why0: s.matchSuggestion?.whyRecommended?.[0],
      red0: s.matchSuggestion?.redFlags?.[0],
    })),
  };
  console.log(JSON.stringify(out, null, 2));
  await db.pool.end();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
