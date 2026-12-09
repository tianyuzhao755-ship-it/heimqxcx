#!/usr/bin/env node
/**
 * 验证 pair cache + GET cacheHit（部署后执行）
 * docker compose exec -T backend node scripts/verify-pair-cache.js
 */

const db = require('../db');
const insights = require('../tuesday-ai/tuesday-ai-result-insights');

const WEEK_KEY = process.env.VERIFY_WEEK_KEY || '2099-01-07';

async function main() {
  await db.waitForDb();

  const cacheRows = await db.query(
    `SELECT week_key, pair_key, cache_version,
            intelligence_hash, learning_hash, feedback_hash,
            (ai_consumer_layer->>'ready') AS layer_ready,
            updated_at
     FROM tuesday_ai_pair_cache
     WHERE week_key = $1
     ORDER BY updated_at DESC`,
    [WEEK_KEY]
  );

  const counts = await db.query(
    `SELECT
       (SELECT COUNT(*)::int FROM tuesday_ai_pair_cache WHERE week_key = $1) AS pair_cache,
       (SELECT COUNT(*)::int FROM ai_match_intelligence_results WHERE week_key = $1) AS intelligence,
       (SELECT COUNT(*)::int FROM ai_match_learning_results WHERE week_key = $1) AS learning,
       (SELECT COUNT(*)::int FROM tuesday_match_results WHERE week_key = $1) AS results`,
    [WEEK_KEY]
  );

  const memberRow = await db.query(
    `SELECT member_id, profile->>'phone' AS phone, profile->>'name' AS name
     FROM members
     WHERE profile->>'name' = '王泽宁'
     LIMIT 1`
  );

  const member = memberRow.rows[0];
  if (!member?.phone) {
    console.log(JSON.stringify({
      ok: false,
      error: 'seed_member_not_found',
      counts: counts.rows[0],
      pairCacheRows: cacheRows.rows.length,
    }, null, 2));
    await db.pool.end();
    process.exit(1);
  }

  const result1 = await insights.mergeAiInsightsIntoResult({
    ok: true,
    status: 'matched',
    weekKey: WEEK_KEY,
    memberId: member.member_id,
    match: {
      partnerId: null,
      score: 84,
      reasons: [],
      name: '林语棠',
    },
  });

  const resultRow = await db.findTuesdayMatchResultForMember(member.member_id, WEEK_KEY);
  const partnerId = resultRow
    ? (resultRow.member_a_id === member.member_id ? resultRow.member_b_id : resultRow.member_a_id)
    : null;

  const base = {
    ok: true,
    status: 'matched',
    weekKey: WEEK_KEY,
    memberId: member.member_id,
    match: {
      partnerId,
      score: resultRow?.score || 84,
      reasons: resultRow?.reasons || [],
      name: '林语棠',
    },
  };

  const first = await insights.mergeAiInsightsIntoResult(base);
  const second = await insights.mergeAiInsightsIntoResult(base);

  console.log(JSON.stringify({
    ok: true,
    weekKey: WEEK_KEY,
    counts: counts.rows[0],
    pairCacheSample: cacheRows.rows.slice(0, 3),
    member: { name: member.name, phone: member.phone, memberId: member.member_id },
    getResult: {
      firstCacheHit: first.ai_meta?.cacheHit,
      secondCacheHit: second.ai_meta?.cacheHit,
      consumerReady: second.ai_consumer_layer?.ready,
      hasExplainLayer: !!second.ai_consumer_layer?.explain_layer?.why_score_is_this,
      sources: second.ai_consumer_layer?.sources,
    },
  }, null, 2));

  await db.pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
