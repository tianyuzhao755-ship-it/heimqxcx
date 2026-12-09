#!/usr/bin/env node
/**
 * 反馈后配对对比 — 验证 Learning 是否改变 V3 决策
 *
 * 用法：
 *   node backend/scripts/run-tuesday-v3-learning-compare.js
 *   node backend/scripts/run-tuesday-v3-learning-compare.js --week 2099-01-07
 */

const db = require('../db');
const decisionEngine = require('../services/tuesday-v3/ai-decision-engine-v3');
const learningEngine = require('../services/tuesday-v3/learning-engine-v3');
const memoryWriter = require('../services/tuesday-v3/memory-writer-v3');

const TEST_WEEK = '2099-01-07';

function pairMap(pairs) {
  const m = new Map();
  for (const p of pairs || []) {
    m.set(p.memberAId, { partner: p.memberBId, aiScore: p.aiScore ?? p.score, ruleScore: p.ruleScore });
    m.set(p.memberBId, { partner: p.memberAId, aiScore: p.aiScore ?? p.score, ruleScore: p.ruleScore });
  }
  return m;
}

function compareMaps(before, after, label) {
  let samePartner = 0;
  let scoreChanged = 0;
  let total = 0;
  const diffs = [];

  for (const [memberId, b] of before) {
    total += 1;
    const a = after.get(memberId);
    if (!a) {
      diffs.push({ memberId, change: 'removed', before: b, after: null });
      continue;
    }
    if (a.partner === b.partner) {
      samePartner += 1;
      if (a.aiScore !== b.aiScore) {
        scoreChanged += 1;
        diffs.push({
          memberId,
          change: 'score_only',
          partner: a.partner,
          aiBefore: b.aiScore,
          aiAfter: a.aiScore,
          delta: (a.aiScore || 0) - (b.aiScore || 0),
        });
      }
    } else {
      diffs.push({
        memberId,
        change: 'partner_changed',
        beforePartner: b.partner,
        afterPartner: a.partner,
        aiBefore: b.aiScore,
        aiAfter: a.aiScore,
      });
    }
  }

  console.log(`\n[learning-compare] === ${label} ===`);
  console.log(`会员数: ${total} | 配对对象不变: ${samePartner} | 仅分数变化: ${scoreChanged} | 配对改变: ${diffs.filter((d) => d.change === 'partner_changed').length}`);
  diffs.forEach((d) => console.log(' ', JSON.stringify(d)));

  return { samePartner, scoreChanged, partnerChanged: diffs.filter((d) => d.change === 'partner_changed').length, diffs };
}

async function main() {
  const weekKey = process.argv.find((a) => a.startsWith('--week='))?.split('=')[1]
    || (process.argv.includes('--week') ? process.argv[process.argv.indexOf('--week') + 1] : null)
    || TEST_WEEK;

  process.env.TUESDAY_AI_DECISION_ENABLED = 'true';
  process.env.TUESDAY_V3_SHADOW_MODE = 'false';
  process.env.TUESDAY_V3_CANARY_PERCENT = '100';

  await db.waitForDb();

  console.log('[learning-compare] weekKey=', weekKey);

  const baseline = await decisionEngine.runDecisionForWeek(weekKey, { force: true });
  if (!baseline.pairs?.length) {
    console.error('[learning-compare] 无配对结果，请先运行 seed / smoke');
    process.exit(1);
  }

  const beforeMap = pairMap(baseline.pairs);
  console.log('[learning-compare] 基线配对:');
  baseline.pairs.forEach((p) => {
    console.log(`  ${p.memberAId} ↔ ${p.memberBId} ai=${p.aiScore ?? p.score} rule=${p.ruleScore}`);
  });

  const targetMember = baseline.pairs[0].memberAId;
  const targetPartner = baseline.pairs[0].memberBId;
  const altPair = baseline.pairs.find((p) => p.memberAId === targetMember || p.memberBId === targetMember);
  const rejectPartner = altPair
    ? (altPair.memberAId === targetMember ? altPair.memberBId : altPair.memberAId)
    : targetPartner;

  console.log(`\n[learning-compare] 模拟反馈: member=${targetMember}`);
  console.log(`  强偏好沟通/价值观，拒绝 ${rejectPartner}`);

  await learningEngine.onDateFeedback({
    memberId: targetMember,
    partnerId: rejectPartner,
    weekKey,
    feedback: {
      decision: 'reject',
      continue_interest: false,
      overall_score: 2,
      interested_points: '希望对方更主动沟通',
      concern_points: '价值观差异大，沟通不顺畅',
    },
    resultRow: { score: baseline.pairs[0].ruleScore },
  });

  await memoryWriter.appendMemories(targetMember, [{
    memoryType: 'tuesday_reject',
    content: `明确拒绝与 ${rejectPartner} 再次匹配`,
    evidence: `pair_exclusion_feedback:${rejectPartner}`,
    confidence: '高',
  }]);

  const prefs = await db.getUserLearningProfile(targetMember);
  const profileJson = prefs?.profile_json || prefs?.profileJson || {};
  profileJson.reject_signals = profileJson.reject_signals || {};
  profileJson.reject_signals.communication_mismatch = 1;
  profileJson.reject_signals.value_mismatch = 1;
  profileJson.reject_signals.feedback_reject = 2;
  profileJson.preference_weights = profileJson.preference_weights || {};
  profileJson.preference_weights.communication = 0.35;
  profileJson.preference_weights.values = 0.3;
  await db.upsertUserLearningProfile(targetMember, {
    profileJson,
    completenessScore: 0.72,
    confidenceLevel: 'medium',
    microAnswerCount: 3,
  });

  const afterDecision = await decisionEngine.runDecisionForWeek(weekKey, { force: true });
  const afterMap = pairMap(afterDecision.pairs);

  const cmp = compareMaps(beforeMap, afterMap, '反馈后 vs 基线');

  console.log('\n[learning-compare] === 结论 ===');
  if (cmp.partnerChanged > 0) {
    console.log('✅ Learning 已影响配对对象（V3 决策发生变化）');
  } else if (cmp.scoreChanged > 0) {
    console.log('⚠️ Learning 仅影响分数，配对对象未变（小池子可能仍最优相同）');
  } else {
    console.log('❌ Learning 未产生可见变化 — 需加大权重或扩大测试池');
  }

  const memCount = (await db.listActiveUserMemory(targetMember, 20, 'tuesday')).length;
  console.log(`tuesday memory 条数: ${memCount}`);

  await db.pool.end();
}

main().catch((err) => {
  console.error('[learning-compare] 失败:', err);
  process.exit(1);
});
