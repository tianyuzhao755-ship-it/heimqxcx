/**
 * Tuesday Match Orchestrator V3
 *
 * 全自动周二匹配调度：
 * - Flag OFF → runWeeklyMatching（Legacy，可回滚）
 * - Flag ON + Shadow → Rule 写生产 + V3 双api对比
 * - Flag ON + Full/Canary → V3 AI 决策写 tuesday_match_results
 *
 * 不修改 runWeeklyMatching / suggestMatches / 红娘后台。
 */

const db = require('../../db');
const dateDropMatch = require('../../date-drop-match');
const tuesdaySchedule = require('../../tuesday-match-schedule');
const tuesdayMatchEngine = require('../../tuesday-match-engine');
const flags = require('./feature-flags-v3');
const decisionEngine = require('./ai-decision-engine-v3');
const resultWriter = require('./result-writer-v3');
const poolBuilder = require('./pool-builder-v3');

function resolveMetricsMode() {
  if (flags.isShadowMode()) return 'v3_shadow';
  const pct = flags.getCanaryPercent();
  if (pct >= 100) return 'v3_full';
  if (pct > 0) return `v3_canary_${pct}`;
  return 'v3_off';
}

function schedulePostMatchAi(weekKey, insertedResults, poolCtx, pairBreakdowns, opts = {}) {
  const run = () => {
    const intelligenceOrchestrator = require('../tuesday-ai-intelligence-orchestrator');
    return intelligenceOrchestrator.generateBatch({
      weekKey,
      results: insertedResults,
      membersById: poolCtx.membersById,
      moodMap: poolCtx.moodMap,
      moodAnalysisMap: poolCtx.moodAnalysisMap,
      pool: poolCtx.pool,
      pairBreakdowns,
      preferAi: true,
      force: opts.force === true,
    }).catch((err) => {
      console.warn('[tuesday-v3] intelligence batch failed:', err.message);
      return { failed: insertedResults.length, error: err.message };
    });
  };

  if (opts.awaitCompletion) {
    return run().then(() => {
      const tuesdayAiOrchestrator = require('../tuesday-ai-orchestrator');
      return tuesdayAiOrchestrator.onMatchFinishedV2_2(weekKey, {
        results: insertedResults,
        membersById: poolCtx.membersById,
        moodMap: poolCtx.moodMap,
        moodAnalysisMap: poolCtx.moodAnalysisMap,
        pool: poolCtx.pool,
      }).catch((err) => {
        console.warn('[tuesday-v3] learning v2.2 batch failed:', err.message);
      });
    });
  }

  setImmediate(() => { run(); });

  setImmediate(() => {
    const tuesdayAiOrchestrator = require('../tuesday-ai-orchestrator');
    tuesdayAiOrchestrator.onMatchFinishedV2_2(weekKey, {
      results: insertedResults,
      membersById: poolCtx.membersById,
      moodMap: poolCtx.moodMap,
      moodAnalysisMap: poolCtx.moodAnalysisMap,
      pool: poolCtx.pool,
    }).catch((err) => {
      console.warn('[tuesday-v3] learning v2.2 batch failed:', err.message);
    });
  });
}

function partnerMapFromPairs(pairs) {
  const map = new Map();
  for (const p of pairs || []) {
    const a = p.memberAId || p.member_a_id;
    const b = p.memberBId || p.member_b_id;
    if (!a || !b) continue;
    map.set(a, b);
    map.set(b, a);
  }
  return map;
}

async function recordPairAgreementMetrics(weekKey, mode, rulePairs, aiPairs, confidence) {
  const ruleMap = partnerMapFromPairs(rulePairs);
  let agree = 0;
  let total = 0;
  for (const p of aiPairs || []) {
    for (const mid of [p.memberAId, p.memberBId]) {
      if (!mid) continue;
      total += 1;
      const aiPartner = mid === p.memberAId ? p.memberBId : p.memberAId;
      if (ruleMap.get(mid) === aiPartner) agree += 1;
    }
  }
  await db.upsertAiMatchEvaluationMetrics({
    weekKey,
    mode,
    agreementRate: total > 0 ? agree / total : null,
    metricsJson: {
      rulePairs: rulePairs?.length ?? 0,
      aiPairs: aiPairs?.length ?? 0,
      confidence,
      canaryPercent: flags.getCanaryPercent(),
    },
  });
}

async function recordShadowMetrics(weekKey, ruleResult, v3Decision) {
  const wk = String(weekKey || '').slice(0, 16);
  const ruleRows = await db.listTuesdayMatchResults(wk);
  const rulePairs = ruleRows.map((r) => ({
    memberAId: r.member_a_id,
    memberBId: r.member_b_id,
  }));
  await recordPairAgreementMetrics(
    wk,
    'v3_shadow',
    rulePairs,
    v3Decision.pairs,
    v3Decision.confidence
  );
}

async function runV3DecisionPath(weekKey, opts = {}, { authoritative = true } = {}) {
  const decision = await decisionEngine.runDecisionForWeek(weekKey, opts);
  if (!decision.ok || !decision.pairs?.length) {
    return {
      ...decision,
      orchestrator: 'tuesday-ai-v3',
      authoritative,
    };
  }

  let rulePairs = [];
  if (decision.poolCtx?.pool?.length) {
    const scoreConfig = await dateDropMatch.getTuesdayMatchScoreConfig();
    const ruleEngineResult = tuesdayMatchEngine.runTuesdayMatching(
      decision.poolCtx.pool,
      decision.poolCtx.moodMap,
      decision.poolCtx.moodAnalysisMap,
      decision.poolCtx.blockedPairs,
      scoreConfig,
    );
    rulePairs = ruleEngineResult.pairs || [];
  }

  const { insertedResults, pairBreakdowns } = await resultWriter.persistDecision(
    decision,
    { authoritative }
  );

  if (authoritative && insertedResults.length) {
    await schedulePostMatchAi(decision.weekKey, insertedResults, decision.poolCtx, pairBreakdowns, {
      awaitCompletion: opts.awaitPostMatchAi === true,
      force: opts.force === true,
    });
    const mode = resolveMetricsMode();
    if (mode !== 'v3_shadow' && mode !== 'v3_off') {
      await recordPairAgreementMetrics(
        decision.weekKey,
        mode,
        rulePairs,
        decision.pairs,
        decision.confidence
      );
    }
  }

  return {
    ok: true,
    weekKey: decision.weekKey,
    matched: decision.pairs.length,
    pairs: decision.pairs.length,
    message: decision.message,
    stats: decision.stats,
    algorithm: 'tuesday-ai-v3',
    decisionVersion: decision.decisionVersion,
    confidence: decision.confidence,
    orchestrator: 'tuesday-ai-v3',
    authoritative,
  };
}

async function runCanaryPath(weekKey, opts = {}) {
  const poolCtx = await poolBuilder.buildEligiblePool(weekKey, opts);
  const men = poolCtx.pool.filter((m) => m.profile?.gender === '男');
  const women = poolCtx.pool.filter((m) => m.profile?.gender === '女');
  if (!men.length || !women.length) {
    return {
      ok: true,
      weekKey: poolCtx.weekKey,
      matched: 0,
      message: '需男女均有报名且完成问卷',
    };
  }

  const scoreConfig = await dateDropMatch.getTuesdayMatchScoreConfig();
  const ruleEngineResult = tuesdayMatchEngine.runTuesdayMatching(
    poolCtx.pool,
    poolCtx.moodMap,
    poolCtx.moodAnalysisMap,
    poolCtx.blockedPairs,
    scoreConfig,
  );
  const v3Decision = await decisionEngine.decide(poolCtx);

  const used = new Set();
  const mergedPairs = [];

  for (const p of v3Decision.pairs || []) {
    const canaryHit = flags.memberInCanary(p.memberAId) || flags.memberInCanary(p.memberBId);
    if (!canaryHit) continue;
    if (used.has(p.memberAId) || used.has(p.memberBId)) continue;
    used.add(p.memberAId);
    used.add(p.memberBId);
    mergedPairs.push({ ...p, decisionSource: 'ai_v3' });
  }

  for (const p of ruleEngineResult.pairs || []) {
    if (used.has(p.memberAId) || used.has(p.memberBId)) continue;
    used.add(p.memberAId);
    used.add(p.memberBId);
    mergedPairs.push({
      memberAId: p.memberAId,
      memberBId: p.memberBId,
      aiScore: p.score,
      ruleScore: p.score,
      score: p.score,
      confidence: 0.35,
      reasons: p.reasons,
      breakdown: p.breakdown,
      matchKind: p.matchKind,
      decisionSource: 'rule',
    });
  }

  const decision = {
    ...v3Decision,
    pairs: mergedPairs,
    weekKey: poolCtx.weekKey,
    message: `Canary ${flags.getCanaryPercent()}%：AI ${mergedPairs.filter((x) => x.decisionSource === 'ai_v3').length} 对 + Rule ${mergedPairs.filter((x) => x.decisionSource === 'rule').length} 对`,
    stats: {
      ...v3Decision.stats,
      matched: mergedPairs.length,
      canaryAi: mergedPairs.filter((x) => x.decisionSource === 'ai_v3').length,
      canaryRule: mergedPairs.filter((x) => x.decisionSource === 'rule').length,
    },
    poolCtx,
  };

  const { insertedResults, pairBreakdowns } = await resultWriter.persistDecision(
    decision,
    { authoritative: true }
  );

  if (insertedResults.length) {
    await schedulePostMatchAi(decision.weekKey, insertedResults, poolCtx, pairBreakdowns, {
      awaitCompletion: opts.awaitPostMatchAi === true,
      force: opts.force === true,
    });
    await recordPairAgreementMetrics(
      decision.weekKey,
      resolveMetricsMode(),
      ruleEngineResult.pairs,
      v3Decision.pairs,
      v3Decision.confidence
    );
  }

  return {
    ok: true,
    weekKey: decision.weekKey,
    matched: mergedPairs.length,
    pairs: mergedPairs.length,
    message: decision.message,
    stats: decision.stats,
    algorithm: 'tuesday-ai-v3-canary',
    decisionVersion: flags.DECISION_VERSION,
    confidence: v3Decision.confidence,
    orchestrator: 'v3_canary',
    authoritative: true,
  };
}

async function runShadowV3(weekKey, ruleResult) {
  try {
    const v3 = await decisionEngine.runDecisionForWeek(weekKey, { force: true });
    await resultWriter.persistDecision(v3, { authoritative: false });
    await recordShadowMetrics(weekKey, ruleResult, v3);
    console.log(`[tuesday-v3] shadow week=${weekKey} rule=${ruleResult?.matched} ai=${v3.pairs?.length}`);
  } catch (err) {
    console.warn('[tuesday-v3] shadow failed:', err.message);
  }
}

async function hasEffectiveMatchResults(weekKey) {
  return db.hasTuesdayMatchResults(weekKey);
}

/**
 * 统一周二匹配入口（替代 jobs/index 直接调 runWeeklyMatching）
 */
async function runTuesdayMatch(weekKey, opts = {}) {
  if (!flags.isTuesdayAiDecisionEnabled()) {
    return dateDropMatch.runWeeklyMatching(weekKey, opts);
  }

  const wk = weekKey || dateDropMatch.resolveComputeWeekKey(opts.now) || dateDropMatch.resolveDefaultWeekKey(opts.now);
  const phase = tuesdaySchedule.getWeekPhase(wk);
  if (!opts.force && !phase.canRunMatch) {
    return {
      ok: false,
      error: `当前不在匹配计算时段（${phase.label}）`,
      weekKey: wk,
      matched: 0,
      phase: phase.phase,
    };
  }

  // 管理端「开始匹配」(force)：必须按后台「评分权重与门槛」规则引擎落库。
  // V3 full/canary 自带 minAiScore / 婚姻兼容门槛，会忽略表单门槛，导致综合分≥55 仍落选。
  if (opts.force === true) {
    const ruleResult = await dateDropMatch.runWeeklyMatching(weekKey, opts);
    if (ruleResult?.ok) {
      setImmediate(() => runShadowV3(wk, ruleResult));
    }
    return {
      ...ruleResult,
      orchestrator: 'rule_admin_force',
      aiShadowScheduled: true,
    };
  }

  if (flags.isShadowMode()) {
    const ruleResult = await dateDropMatch.runWeeklyMatching(weekKey, opts);
    if (ruleResult?.ok) {
      setImmediate(() => runShadowV3(wk, ruleResult));
    }
    return { ...ruleResult, orchestrator: 'v3_shadow', aiShadowScheduled: true };
  }

  if (flags.isFullAiDecision()) {
    return runV3DecisionPath(weekKey, opts, { authoritative: true });
  }

  const canaryPct = flags.getCanaryPercent();
  if (canaryPct > 0 && canaryPct < 100) {
    return runCanaryPath(weekKey, opts);
  }

  return dateDropMatch.runWeeklyMatching(weekKey, opts);
}

async function getStatus(weekKey) {
  const wk = String(weekKey || '').slice(0, 16);
  const [ruleCount, v3Rows, metrics] = await Promise.all([
    db.listTuesdayMatchResults(wk).then((r) => r.length),
    db.listTuesdayMatchDecisionV3(wk).then((r) => r.length),
    db.getAiMatchEvaluationMetrics(wk),
  ]);
  return {
    enabled: flags.isTuesdayAiDecisionEnabled(),
    shadow: flags.isShadowMode(),
    canaryPercent: flags.getCanaryPercent(),
    full: flags.isFullAiDecision(),
    weekKey: wk,
    rulePairs: ruleCount,
    v3DecisionRows: v3Rows,
    metrics,
    decisionVersion: flags.DECISION_VERSION,
    learningEvolutionEnabled: flags.isLearningEvolutionEnabled(),
    appearanceMatchEnabled: require('../../tuesday-appearance-match').isAppearanceMatchEnabled(),
  };
}

module.exports = {
  runTuesdayMatch,
  runV3DecisionPath,
  runCanaryPath,
  hasEffectiveMatchResults,
  getStatus,
  resolveMetricsMode,
  flags,
};
