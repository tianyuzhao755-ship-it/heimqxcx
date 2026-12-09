#!/usr/bin/env node
const db = require('../db');
const mm = require('../member-manage');
const { SEED_MARKER } = require('../seed-match-demo-4groups');

(async () => {
  await db.waitForDb();
  const { rows } = await db.query(
    `SELECT member_id, profile->>'name' AS name, meta->>'demoGroup' AS g
     FROM members WHERE meta->>'seedBatch' = $1 ORDER BY g`,
    [SEED_MARKER]
  );
  const seekerRow = rows.find((r) => r.g === 'ANCHOR');
  if (!seekerRow) throw new Error('seeker not found');
  const seeker = await db.findMemberById(seekerRow.member_id);
  const out = [];
  for (const r of rows.filter((x) => x.g && x.g !== 'ANCHOR')) {
    const c = await db.findMemberById(r.member_id);
    const s = mm.scorePairRuleOnly(seeker, c);
    out.push({ group: r.g, name: r.name, score: s.score, hardPass: s.breakdown?.hardPass });
  }
  console.log(JSON.stringify(out, null, 2));
  await db.pool.end();
})().catch((e) => { console.error(e); process.exit(1); });
