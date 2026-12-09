#!/usr/bin/env node
/** Check duplicate names/ids in match suggestions */
const db = require('../db');
const memberManage = require('../member-manage');

(async () => {
  await db.waitForDb();
  const dupNames = await db.query(`
    SELECT profile->>'name' AS name, COUNT(*)::int AS n
    FROM members GROUP BY profile->>'name' HAVING COUNT(*) > 1
    ORDER BY n DESC LIMIT 10
  `);
  console.log('duplicate names in DB:', dupNames.rows);

  const { rows } = await db.query(
    `SELECT member_id FROM members WHERE profile->>'name' = $1 LIMIT 1`,
    [process.argv[2] || '沈佳音']
  );
  if (!rows[0]) {
    console.log('seeker not found');
    await db.pool.end();
    return;
  }
  const res = await memberManage.suggestMatches(rows[0].member_id, 12);
  const ids = (res.suggestions || []).map((s) => s.member?.memberId);
  const names = (res.suggestions || []).map((s) => s.member?.profile?.name);
  const idSet = new Set(ids);
  const nameSet = new Set(names);
  console.log('suggestion count:', ids.length);
  console.log('unique ids:', idSet.size);
  console.log('unique names:', nameSet.size);
  if (idSet.size !== ids.length) {
    const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
    console.log('DUPLICATE memberIds:', dup);
  }
  if (nameSet.size !== names.length) {
    const dupN = names.filter((n, i) => names.indexOf(n) !== i);
    console.log('DUPLICATE names:', dupN);
  }
  console.log('list:', names.map((n, i) => `${i + 1}.${n}(${ids[i]})`).join(', '));
  await db.pool.end();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
