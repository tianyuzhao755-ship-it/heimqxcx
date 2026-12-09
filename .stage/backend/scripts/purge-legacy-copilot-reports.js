#!/usr/bin/env node
const db = require('../db');
const copilot = require('../services/match-decision-copilot');

const wipeAll = process.argv.includes('--all');

(async () => {
  await db.waitForDb();
  const r = wipeAll
    ? await db.query('DELETE FROM match_decision_report')
    : await db.query(
      'DELETE FROM match_decision_report WHERE report_version IS DISTINCT FROM $1',
      [copilot.REPORT_VERSION]
    );
  console.log(JSON.stringify({
    purged: r.rowCount,
    keepVersion: copilot.REPORT_VERSION,
    wipeAll,
  }));
  await db.pool.end();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
