#!/usr/bin/env node
/** 50 客户分层矩阵 — docker exec meiqiu-backend node scripts/verify-50-matrix.js */
const db = require('../db');
const { scorePairFull } = require('../seed-match-calibration');

const MEMBER_LIMIT = parseInt(process.env.MEMBER_LIMIT || '50', 10);
const perGender = Math.ceil(MEMBER_LIMIT / 2);

async function main() {
  await db.waitForDb();
  const { rows } = await db.query(`
    WITH ranked AS (
      SELECT member_id, profile->>'gender' AS gender,
             ROW_NUMBER() OVER (PARTITION BY profile->>'gender' ORDER BY registered_at DESC) AS rn
      FROM members
      WHERE assessment IS NOT NULL AND assessment->>'answers' IS NOT NULL
        AND profile->>'gender' IN ('男','女')
        AND profile->>'phone' ~ '^1[0-9]{10}$'
    )
    SELECT member_id, gender FROM ranked WHERE rn <= $1
  `, [perGender]);

  const map = new Map();
  for (const r of rows) {
    const m = await db.findMemberById(r.member_id);
    if (m) map.set(r.member_id, m);
  }
  const males = [...map.values()].filter((m) => m.profile?.gender === '男');
  const females = [...map.values()].filter((m) => m.profile?.gender === '女');
  const scores = [];
  for (const a of males) {
    for (const b of females) {
      const s = scorePairFull(a, b);
      scores.push({
        final: s.finalScore,
        level: s.level,
        a: a.profile?.name,
        b: b.profile?.name,
      });
    }
  }
  scores.sort((x, y) => y.final - x.final);
  const high = scores.filter((s) => s.final >= 75);
  const mid = scores.filter((s) => s.final >= 55 && s.final < 75);
  const low = scores.filter((s) => s.final < 55);
  console.log(JSON.stringify({
    cohort: map.size,
    males: males.length,
    females: females.length,
    pairs: scores.length,
    high: high.length,
    medium: mid.length,
    low: low.length,
    top5: scores.slice(0, 5),
    bottom3: scores.slice(-3),
  }));
  await db.pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
