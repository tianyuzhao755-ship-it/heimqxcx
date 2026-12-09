const { Client } = require('pg');
const DB = process.env.DATABASE_URL || 'postgresql://root:1q2w3e4r@localhost:5432/meiqiu';

(async () => {
  const c = new Client({ connectionString: DB });
  await c.connect();
  const wk = process.argv[2] || '2026-12-11';
  const q = async (label, sql, params) => {
    const r = await c.query(sql, params);
    console.log(`\n=== ${label} ===`);
    console.log(JSON.stringify(r.rows, null, 1));
  };
  await q('enrollments', 'SELECT member_id, week_key::text FROM tuesday_match_enrollments WHERE week_key=$1', [wk]);
  await q('results', 'SELECT id, member_a_id, member_b_id, created_at FROM tuesday_match_results WHERE week_key=$1 ORDER BY id', [wk]);
  await q('feedback', 'SELECT member_id, partner_id, decision, reject_reasons, arrival_status, overall_score, created_at, updated_at FROM tuesday_match_feedback WHERE week_key=$1', [wk]);
  await c.end();
})().catch(e => { console.error(e.message); process.exit(1); });
