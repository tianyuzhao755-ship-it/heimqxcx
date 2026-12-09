#!/usr/bin/env node
/**
 * Tuesday Match V3 冒烟测试
 *   node backend/scripts/run-tuesday-v3-smoke.js
 *   node backend/scripts/run-tuesday-v3-smoke.js --canary=10
 */

const { spawnSync } = require('child_process');
const path = require('path');
const db = require('../db');
const tuesdayMatchEntry = require('../services/tuesday-match-entry');

const TEST_WEEK = '2099-01-07';

async function main() {
  const full = process.argv.includes('--full');
  const canaryArg = process.argv.find((a) => a.startsWith('--canary='))?.split('=')[1];
  const weekKey = process.argv.find((a) => a.startsWith('--week='))?.split('=')[1] || TEST_WEEK;

  process.env.TUESDAY_AI_DECISION_ENABLED = 'true';
  if (full) {
    process.env.TUESDAY_V3_SHADOW_MODE = 'false';
    process.env.TUESDAY_V3_CANARY_PERCENT = '100';
  } else if (canaryArg != null) {
    process.env.TUESDAY_V3_SHADOW_MODE = 'false';
    process.env.TUESDAY_V3_CANARY_PERCENT = String(canaryArg);
  } else {
    process.env.TUESDAY_V3_SHADOW_MODE = 'true';
    process.env.TUESDAY_V3_CANARY_PERCENT = '0';
  }

  const modeLabel = full ? 'FULL' : canaryArg != null ? `CANARY_${canaryArg}%` : 'SHADOW';

  console.log('[v3-smoke] 等待数据库…');
  await db.waitForDb();
  await db.initSchema();

  let enrolled = (await db.query(
    'SELECT COUNT(*)::int AS n FROM tuesday_match_enrollments WHERE week_key = $1',
    [weekKey]
  )).rows[0]?.n || 0;

  if (enrolled < 2) {
    console.log('[v3-smoke] 报名不足，运行 seed-tuesday-match-10…');
    const seedPath = path.join(__dirname, '..', 'seed-tuesday-match-10.js');
    const seed = spawnSync(process.execPath, [seedPath, '--week', weekKey, '--no-match'], {
      cwd: path.join(__dirname, '..'),
      stdio: 'inherit',
      env: process.env,
    });
    if (seed.status !== 0) {
      throw new Error('seed 失败');
    }
    enrolled = (await db.query(
      'SELECT COUNT(*)::int AS n FROM tuesday_match_enrollments WHERE week_key = $1',
      [weekKey]
    )).rows[0]?.n || 0;
  }

  console.log(`[v3-smoke] weekKey=${weekKey} 报名=${enrolled} 模式=${modeLabel}`);

  await db.clearTuesdayMatchResults(weekKey);
  await db.clearTuesdayMatchDecisionV3(weekKey);

  const result = await tuesdayMatchEntry.runTuesdayWeeklyMatch(weekKey, {
    force: true,
    awaitPostMatchAi: full,
  });
  console.log('\n[v3-smoke] === 匹配结果 ===');
  console.log(JSON.stringify({
    ok: result.ok,
    orchestrator: result.orchestrator,
    algorithm: result.algorithm,
    matched: result.matched,
    message: result.message,
    confidence: result.confidence,
    stats: result.stats,
  }, null, 2));

  if (result.matched > 0) {
    console.log('\n[v3-smoke] 等待异步 AI/学习层 (8s)…');
    await new Promise((r) => setTimeout(r, 8000));
  } else if (result.aiShadowScheduled) {
    console.log('\n[v3-smoke] 等待 Shadow V3 异步 (6s)…');
    await new Promise((r) => setTimeout(r, 6000));
  }

  const ruleRows = await db.listTuesdayMatchResults(weekKey);
  const v3Rows = await db.listTuesdayMatchDecisionV3(weekKey);
  const metrics = await db.getAiMatchEvaluationMetrics(weekKey);

  console.log('\n[v3-smoke] === 落库 ===');
  console.log(`tuesday_match_results: ${ruleRows.length} 行`);
  ruleRows.forEach((r) => {
    console.log(`  Rule生产: ${r.member_a_id} ↔ ${r.member_b_id} score=${r.score}`);
  });

  console.log(`tuesday_match_decision_v3: ${v3Rows.length} 行`);
  v3Rows.forEach((r) => {
    console.log(`  V3决策: ${r.member_a_id} ↔ ${r.member_b_id} rule=${r.rule_score} ai=${r.ai_score} auth=${r.is_authoritative}`);
  });

  if (metrics) {
    console.log('\n[v3-smoke] === 评估 ===');
    console.log(`一致率: ${metrics.agreement_rate != null ? `${Math.round(metrics.agreement_rate * 100)}%` : 'n/a'}`);
    console.log(JSON.stringify(metrics.metrics_json, null, 2));
  }

  const status = await tuesdayMatchEntry.getStatus(weekKey);
  console.log('\n[v3-smoke] === V3 Status ===');
  console.log(JSON.stringify(status, null, 2));

  await db.pool.end();
  console.log('\n[v3-smoke] ✅ 完成');
}

main().catch((err) => {
  console.error('[v3-smoke] ❌', err.message || err);
  process.exit(1);
});
