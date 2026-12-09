#!/usr/bin/env node
/**
 * 验证重复 suggestMatches 不会重复调用 DeepSeek（已有缓存时）
 */
const db = require('../db');
const decisionAi = require('../services/match-decision-ai-service');

const orig = decisionAi.generateDecisionReport.bind(decisionAi);
let calls = 0;
decisionAi.generateDecisionReport = async (...args) => {
  calls += 1;
  return orig(...args);
};

async function main() {
  await db.waitForDb();
  const memberManage = require('../member-manage');
  const name = process.argv[2] || '沈佳音';
  const { rows } = await db.query(
    `SELECT member_id FROM members WHERE profile->>'name' = $1 LIMIT 1`,
    [name]
  );
  if (!rows[0]) throw new Error(`member not found: ${name}`);
  const id = rows[0].member_id;

  calls = 0;
  const t0 = Date.now();
  const r1 = await memberManage.suggestMatches(id, 12);
  const first = {
    calls,
    ms: Date.now() - t0,
    count: r1.suggestions?.length,
    top3Ai: (r1.suggestions || []).slice(0, 3).map((s) => s.decisionReport?.status),
    rank4Status: r1.suggestions?.[3]?.decisionReport?.status,
  };

  calls = 0;
  const t1 = Date.now();
  const r2 = await memberManage.suggestMatches(id, 12);
  const second = { calls, ms: Date.now() - t1, count: r2.suggestions?.length };

  console.log('[cache-test] aiEnabled:', decisionAi.isEnabled());
  console.log('[cache-test] first run:', first);
  console.log('[cache-test] second run (expect calls=0):', second);

  if (decisionAi.isEnabled() && second.calls > 0) {
    console.error('[cache-test] FAIL: second run still invoked DeepSeek');
    process.exit(1);
  }
  console.log('[cache-test] OK');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
