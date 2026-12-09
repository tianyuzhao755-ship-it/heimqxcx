#!/usr/bin/env node
/**
 * 反馈后重跑配对对比 — 验证学习是否影响 AI 决策
 *
 * 用法：
 *   node backend/scripts/run-tuesday-v3-feedback-rerun.js --week=2099-01-07
 *   node backend/scripts/run-tuesday-v3-feedback-rerun.js --member=MQ... --inject-feedback
 */

const db = require('../db');
const decisionEngine = require('../services/tuesday-v3/ai-decision-engine-v3');
const tuesdayMatchEngine = require('../tuesday-match-engine');
const poolBuilder = require('../services/tuesday-v3/pool-builder-v3');
const learningEngine = require('../services/tuesday-v3/learning-engine-v3');

const DEFAULT_WEEK = '2099-01-07';

function parseArgs() {
  const args = process.argv.slice(2);
  return {
    weekKey: args.find((a) => a.startsWith('--week='))?.split('=')[1]
      || args[args.indexOf('--week') + 1]
      || DEFAULT_WEEK,
    memberId: args.find((a) => a.startsWith('--member='))?.split('=')[1] || null,
    injectFeedback: args.includes('--inject-feedback'),
  };
}

function partnerMap(pairs) {
  const m = new Map();
  for (const p of pairs || []) {
    m.set(p.memberAId, p.memberBId);
    m.set(p.memberBId, p.memberAId);
  }
  return m;
}

function compare(before, after, label) {
  const bm = partnerMap(before);
  const am = partnerMap(after);
  let same = 0;
  let total = 0;
  for (const [id, partner] of bm) {
    total += 1;
    if (am.get(id) === partner) same += 1;
  }
  console.log(`\n[compare] ${label}: 配对一致 ${same}/${total} (${total ? Math.round(same / total * 100) : 0}%)`);
  for (const [id, partner] of bm) {
    const afterPartner = am.get(id);
    if (afterPartner !== partner) {
      console.log(`  变化: ${id}: ${partner} → ${afterPartner || '未配对'}`);
    }
  }
}

async function main() {
  const opts = parseArgs();
  const weekKey = opts.weekKey;

  process.env.TUESDAY_AI_DECISION_ENABLED = 'true';
  process.env.TUESDAY_V3_SHADOW_MODE = 'false';
  process.env.TUESDAY_V3_CANARY_PERCENT = '100';

  await db.waitForDb();

  const poolCtx = await poolBuilder.buildEligiblePool(weekKey, { force: true });
  const ruleBefore = tuesdayMatchEngine.runTuesdayMatching(
    poolCtx.pool, poolCtx.moodMap, poolCtx.moodAnalysisMap, poolCtx.blockedPairs
  );
  const aiBefore = await decisionEngine.decide(poolCtx);

  console.log('[rerun] === 学习前 ===');
  console.log(`Rule: ${ruleBefore.pairs.length} 对, AI: ${aiBefore.pairs.length} 对`);

  if (opts.injectFeedback) {
    const targetId = opts.memberId || poolCtx.pool[0]?.memberId;
    const row = await db.findTuesdayMatchResultForMember(targetId, weekKey);
    const partnerId = row
      ? (row.member_a_id === targetId ? row.member_b_id : row.member_a_id)
      : aiBefore.pairs[0]?.memberBId;

    console.log(`[rerun] 注入反馈 member=${targetId} partner=${partnerId}`);
    await learningEngine.onDateFeedback({
      memberId: targetId,
      partnerId,
      weekKey,
      feedback: {
        decision: 'accept',
        continue_interest: true,
        overall_score: 5,
        interested_points: '沟通非常顺畅，价值观高度一致，希望下次推荐相似类型',
        concern_points: '无',
      },
      resultRow: row,
    });
  }

  const poolCtx2 = await poolBuilder.buildEligiblePool(weekKey, { force: true });
  const aiAfter = await decisionEngine.decide(poolCtx2);
  const ruleAfter = tuesdayMatchEngine.runTuesdayMatching(
    poolCtx2.pool, poolCtx2.moodMap, poolCtx2.moodAnalysisMap, poolCtx2.blockedPairs
  );

  console.log('[rerun] === 学习后 ===');
  console.log(`Rule: ${ruleAfter.pairs.length} 对, AI: ${aiAfter.pairs.length} 对`);
  console.log(`AI confidence: ${aiBefore.confidence} → ${aiAfter.confidence}`);

  compare(aiBefore.pairs, aiAfter.pairs, 'AI 配对（学习前 vs 后）');
  compare(ruleBefore.pairs, aiAfter.pairs, 'Rule vs AI（学习后）');

  const mem = await db.listActiveUserMemory(opts.memberId || poolCtx.pool[0]?.memberId, 10, 'tuesday');
  console.log(`\n[rerun] tuesday memories: ${mem.length}`);

  await db.pool.end();
}

main().catch((e) => {
  console.error('[rerun] failed:', e.message || e);
  process.exit(1);
});
