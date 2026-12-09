require('../load-env');
const db = require('../db');
const fb = require('../tuesday-match-feedback');

(async () => {
  await db.waitForDb();
  await db.query(`
    ALTER TABLE tuesday_match_results
    ADD COLUMN IF NOT EXISTS seq_no INTEGER
  `);
  await db.query(`
    ALTER TABLE tuesday_match_results
    ADD COLUMN IF NOT EXISTS ai_fit_reasons JSONB NOT NULL DEFAULT '{}'::jsonb
  `);
  const n = await db.assignTuesdayMatchSeqNos('2026-07-17');
  console.log('assigned', n);
  const rows = await db.listTuesdayMatchResults('2026-07-17');
  for (const r of rows) {
    console.log(r.id, 'seq', r.seq_no, r.ai_fit_reasons?.reasonsA, r.ai_fit_reasons?.reasonsB);
  }
  const first = rows[0];
  const ctx = await fb.buildMatchRevealContext(first.member_a_id, '2026-07-17', first, null);
  console.log(JSON.stringify({
    meetNo: ctx.match.meetNo,
    seqNo: ctx.match.seqNo,
    reasons: ctx.match.reasons,
    recommendReason: ctx.match.recommendReason,
    revealMeetNo: ctx.reveal.meetNo,
  }, null, 2));
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
