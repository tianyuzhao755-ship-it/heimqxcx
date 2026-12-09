#!/usr/bin/env node
/** 清除决策报告 DB 缓存，强制用 copilot-v6 + Decision AI 重新生成 */
const db = require('../db');
const copilot = require('../services/match-decision-copilot');

(async () => {
  await db.waitForDb();
  const ver = copilot.REPORT_VERSION;
  const all = process.argv.includes('--all');
  const r = all
    ? await db.query('DELETE FROM match_decision_report')
    : await db.query(
      'DELETE FROM match_decision_report WHERE report_version IS DISTINCT FROM $1',
      [ver]
    );
  console.log(`[purge] deleted ${r.rowCount} reports${all ? ' (all)' : ` (keep ${ver})`}`);
  await db.pool.end();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
