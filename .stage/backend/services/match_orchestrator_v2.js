/**
 * Match Orchestrator v2 — 路由层
 *
 * 职责：决定使用 rule engine 还是 AI engine，不参与具体匹配逻辑。
 * 约束：不修改 runWeeklyMatching；AI 结果写入 v2 表；旧系统可回滚（TUESDAY_AI_MODE=off）。
 */

const db = require('../db');
const dateDropMatch = require('../date-drop-match');
const tuesdaySchedule = require('../tuesday-match-schedule');
const poolLoader = require('../tuesday-ai/learning-bias-ranking-service');
const aiMatchEngine = require('./ai_match_engine_v2');

const VALID_MODES = new Set(['off', 'shadow', 'canary', 'full']);

function getAiMode() {
  const raw = String(process.env.TUESDAY_AI_MODE || 'off').trim().toLowerCase();
  return VALID_MODES.has(raw) ? raw : 'off';
}

function isAiModeEnabled() {
  return getAiMode() !== 'off';
}

/**
 * 将 memberId 转为可模除的数值（支持 M001 等格式）
 */
function userIdNumeric(userId) {
  const s = String(userId || '');
  const digits = s.replace(/\D/g, '');
  if (digits) return parseInt(digits, 10) || 0;
  let h = 0;
  for (let i = 0; i < s.length; i += 1) {
    h = ((h << 5) - h) + s.charCodeAt(i);
    h |= 0;
  }
  return Math.abs(h);
}

/**
 * @param {object} context
 * @param {string|number} [context.userId]
 */
function selectMatchingEngine(context = {}) {
  const mode = getAiMode();

  if (mode === 'shadow') {
    return ['rule', 'ai'];
  }

  if (mode === 'canary') {
    const uid = userIdNumeric(context.userId);
    if (uid % 10 === 0) {
      return 'ai';
    }
    return 'rule';
  }

  if (mode === 'full') {
    return 'ai';
  }

  return 'rule';
}

function shouldUseAiResultsForMember(memberId) {
  const engine = selectMatchingEngine({ userId: memberId });
  if (engine === 'ai') return true;
  if (Array.isArray(engine) && engine.includes('ai') && getAiMode() === 'full') return true;
  return getAiMode() === 'full';
}

async function hasEffectiveMatchResults(weekKey) {
  const mode = getAiMode();
  if (mode === 'full') {
    return db.hasTuesdayMatchResultsV2(weekKey);
  }
  return db.hasTuesdayMatchResults(weekKey);
}

function partnerFromResultRow(row, memberId) {
  if (!row) return null;
  return row.member_a_id === memberId ? row.member_b_id : row.member_a_id;
}

function buildPartnerMapFromResults(results) {
  const map = new Map();
  for (const row of results || []) {
    map.set(row.member_a_id, { partnerId: row.member_b_id, score: row.score, row });
    map.set(row.member_b_id, { partnerId: row.member_a_id, score: row.score, row });
  }
  return map;
}

async function persistAiResults(weekKey, aiResult, { clearFirst = true, memberFilter = null } = {}) {
  const wk = String(weekKey || '').slice(0, 16);
  if (clearFirst) {
    await db.clearTuesdayMatchResultsV2(wk);
  }

  const inserted = [];
  for (const pair of aiResult.pairs || []) {
    const memberIds = [pair.memberAId, pair.memberBId];
    if (memberFilter && !memberIds.some((id) => memberFilter.has(id))) {
      continue;
    }

    const pk = aiMatchEngine.pairKey(pair.memberAId, pair.memberBId);
    const row = await db.insertTuesdayMatchResultV2({
      weekKey: wk,
      memberAId: pair.memberAId,
      memberBId: pair.memberBId,
      score: pair.score,
      reasons: pair.reasons,
      aiScoreMap: aiResult.ai_score_map?.[pk] || {},
      explanation: {
        perPair: aiResult.explanation?.perPair?.[pk] || {},
        summary: aiResult.explanation?.summary || '',
      },
      confidence: aiResult.confidence ?? 0,
      engineVersion: aiResult.engine_version || 'ai-match-v2',
    });
    if (row) inserted.push(row);
  }
  return inserted;
}

async function runAiEngineForWeek(weekKey, poolCtx, blockedPairs) {
  return aiMatchEngine.runAiMatching({
    users: poolCtx.pool,
    pool: poolCtx.pool,
    moodMap: poolCtx.moodMap,
    moodAnalysisMap: poolCtx.moodAnalysisMap,
    blockedPairs: blockedPairs || new Set(),
    weekKey,
  });
}

async function buildPoolContext(weekKey) {
  const poolCtx = await poolLoader.loadWeeklyPoolContext(weekKey);
  const historicalKeys = await db.listTuesdayMatchBlockedPairKeys(weekKey);
  return {
    ...poolCtx,
    blockedPairs: new Set(historicalKeys),
  };
}

function predictWinner(ruleEntry, aiEntry) {
  if (!ruleEntry?.partnerId && aiEntry?.partnerId) return 'ai';
  if (ruleEntry?.partnerId && !aiEntry?.partnerId) return 'rule';
  if (!ruleEntry?.partnerId && !aiEntry?.partnerId) return 'none';
  if (ruleEntry.partnerId === aiEntry.partnerId) return 'tie';
  const ruleScore = ruleEntry.score ?? 0;
  const aiScore = aiEntry.score ?? 0;
  if (aiScore > ruleScore + 3) return 'ai';
  if (ruleScore > aiScore + 3) return 'rule';
  return 'tie';
}

async function recordShadowComparison(weekKey, ruleResults, aiResult) {
  const wk = String(weekKey || '').slice(0, 16);
  const ruleMap = buildPartnerMapFromResults(ruleResults);
  const aiMap = buildPartnerMapFromResults(
    (aiResult.pairs || []).flatMap((p) => ([{
      member_a_id: p.memberAId,
      member_b_id: p.memberBId,
      score: p.aiScore ?? p.score,
    }]))
  );

  const allMemberIds = new Set([...ruleMap.keys(), ...aiMap.keys()]);
  let agreementCount = 0;
  let compared = 0;

  for (const memberId of allMemberIds) {
    const ruleEntry = ruleMap.get(memberId);
    const aiEntry = aiMap.get(memberId);
    if (!ruleEntry && !aiEntry) continue;

    compared += 1;
    const samePartner = ruleEntry?.partnerId && ruleEntry.partnerId === aiEntry?.partnerId;
    if (samePartner) agreementCount += 1;

    const diffScore = Math.abs((ruleEntry?.score ?? 0) - (aiEntry?.score ?? 0));
    await db.upsertAiMatchShadowComparisonLog({
      weekKey: wk,
      memberId,
      rulePartnerId: ruleEntry?.partnerId || null,
      aiPartnerId: aiEntry?.partnerId || null,
      ruleScore: ruleEntry?.score ?? null,
      aiScore: aiEntry?.score ?? null,
      diffScore,
      winnerPrediction: predictWinner(ruleEntry, aiEntry),
      comparisonJson: {
        samePartner,
        mode: getAiMode(),
      },
    });
  }

  const agreementRate = compared > 0 ? agreementCount / compared : null;
  await db.upsertAiMatchEvaluationMetrics({
    weekKey: wk,
    mode: getAiMode(),
    agreementRate,
    metricsJson: {
      compared,
      agreementCount,
      aiPairs: aiResult.pairs?.length ?? 0,
      rulePairs: ruleResults.length,
      confidence: aiResult.confidence ?? 0,
    },
  });

  return { agreementRate, compared, agreementCount };
}

async function computeFeedbackMetrics(weekKey) {
  const wk = String(weekKey || '').slice(0, 16);
  const ruleResults = await db.listTuesdayMatchResults(wk);
  const aiResults = await db.listTuesdayMatchResultsV2(wk);

  const ruleMap = buildPartnerMapFromResults(ruleResults);
  const aiMap = buildPartnerMapFromResults(aiResults);

  const memberIds = new Set([...ruleMap.keys(), ...aiMap.keys()]);
  let ruleAccept = 0;
  let ruleTotal = 0;
  let aiAccept = 0;
  let aiTotal = 0;
  let ruleSatSum = 0;
  let aiSatSum = 0;

  for (const memberId of memberIds) {
    const feedbacks = await db.listTuesdayMatchFeedbacksForMember(memberId, 5).catch(() => []);
    const weekFeedback = feedbacks.find((f) => f.weekKey === wk);
    if (!weekFeedback) continue;

    const accepted = weekFeedback.decision === 'accept' || weekFeedback.continueInterest === true;
    const sat = Number(weekFeedback.overallScore) || 0;

    if (ruleMap.has(memberId)) {
      ruleTotal += 1;
      if (accepted) ruleAccept += 1;
      ruleSatSum += sat;
    }
    if (aiMap.has(memberId)) {
      aiTotal += 1;
      if (accepted) aiAccept += 1;
      aiSatSum += sat;
    }
  }

  const ruleAcceptRate = ruleTotal > 0 ? ruleAccept / ruleTotal : null;
  const aiAcceptRate = aiTotal > 0 ? aiAccept / aiTotal : null;
  const ruleAvgSat = ruleTotal > 0 ? ruleSatSum / ruleTotal : null;
  const aiAvgSat = aiTotal > 0 ? aiSatSum / aiTotal : null;
  const satisfactionDelta = (ruleAvgSat != null && aiAvgSat != null)
    ? aiAvgSat - ruleAvgSat
    : null;

  const existing = await db.getAiMatchEvaluationMetrics(wk);
  await db.upsertAiMatchEvaluationMetrics({
    weekKey: wk,
    mode: getAiMode(),
    agreementRate: existing?.agreement_rate ?? null,
    aiAcceptRate,
    ruleAcceptRate,
    satisfactionDelta,
    metricsJson: {
      ...(existing?.metrics_json || {}),
      feedback: {
        ruleTotal,
        aiTotal,
        ruleAccept,
        aiAccept,
        ruleAvgSat,
        aiAvgSat,
      },
    },
  });
}

async function runShadowAiPipeline(weekKey, ruleResult) {
  const wk = String(weekKey || '').slice(0, 16);
  try {
    const poolCtx = await buildPoolContext(wk);
    const aiResult = await runAiEngineForWeek(wk, poolCtx, poolCtx.blockedPairs);
    await persistAiResults(wk, aiResult, { clearFirst: true });

    const ruleResults = await db.listTuesdayMatchResults(wk);
    const comparison = await recordShadowComparison(wk, ruleResults, aiResult);
    console.log(
      `[match-orchestrator-v2] shadow week=${wk} agreement=${comparison.agreementRate != null
        ? `${Math.round(comparison.agreementRate * 100)}%`
        : 'n/a'} compared=${comparison.compared}`
    );
    return { ok: true, aiResult, comparison };
  } catch (err) {
    console.warn('[match-orchestrator-v2] shadow AI pipeline failed:', err.message);
    return { ok: false, error: err.message };
  }
}

async function runCanaryAiPipeline(weekKey) {
  const wk = String(weekKey || '').slice(0, 16);
  try {
    const poolCtx = await buildPoolContext(wk);
    const aiResult = await runAiEngineForWeek(wk, poolCtx, poolCtx.blockedPairs);

    const canaryMembers = new Set(
      poolCtx.pool
        .filter((m) => selectMatchingEngine({ userId: m.memberId }) === 'ai')
        .map((m) => m.memberId)
    );

    await persistAiResults(wk, aiResult, { clearFirst: true, memberFilter: canaryMembers });

    const ruleResults = await db.listTuesdayMatchResults(wk);
    await recordShadowComparison(wk, ruleResults, aiResult);

    console.log(
      `[match-orchestrator-v2] canary week=${wk} canaryMembers=${canaryMembers.size} aiPairs=${aiResult.pairs?.length ?? 0}`
    );
    return { ok: true, canaryMembers: canaryMembers.size, aiResult };
  } catch (err) {
    console.warn('[match-orchestrator-v2] canary AI pipeline failed:', err.message);
    return { ok: false, error: err.message };
  }
}

async function runFullAiWeeklyMatching(weekKey, { force = false, now = new Date() } = {}) {
  const wk = weekKey || dateDropMatch.resolveComputeWeekKey(now) || dateDropMatch.resolveDefaultWeekKey(now);
  const phase = tuesdaySchedule.getWeekPhase(wk);

  if (!force && !phase.canRunMatch) {
    return {
      ok: false,
      error: `当前不在匹配计算时段（${phase.label}）。系统自动匹配：周一 23:00 – 周二 8:00（北京时间）；后台可随时手动开始匹配`,
      weekKey: wk,
      matched: 0,
      phase: phase.phase,
    };
  }

  if (await db.hasTuesdayMatchResultsV2(wk)) {
    return { ok: true, weekKey: wk, matched: 0, message: '本周 AI v2 匹配结果已存在', skipped: true };
  }

  await dateDropMatch.ensureAutoEnrollments(wk);
  const poolCtx = await buildPoolContext(wk);

  if (poolCtx.pool.length < 2) {
    return { ok: true, weekKey: wk, matched: 0, message: '报名人数不足，待凑齐后匹配' };
  }

  const men = poolCtx.pool.filter((m) => m.profile?.gender === '男');
  const women = poolCtx.pool.filter((m) => m.profile?.gender === '女');
  if (!men.length || !women.length) {
    return { ok: true, weekKey: wk, matched: 0, message: '需男女均有报名且完成问卷' };
  }

  const aiResult = await runAiEngineForWeek(wk, poolCtx, poolCtx.blockedPairs);
  await persistAiResults(wk, aiResult, { clearFirst: true });

  setImmediate(() => {
    recordShadowComparison(wk, [], aiResult).catch((err) => {
      console.warn('[match-orchestrator-v2] full mode metrics failed:', err.message);
    });
  });

  return {
    ok: true,
    weekKey: wk,
    matched: aiResult.pairs?.length ?? 0,
    pairs: aiResult.pairs?.length ?? 0,
    message: aiResult.message,
    stats: aiResult.stats,
    algorithm: 'ai-match-v2',
    orchestrator: 'full',
    confidence: aiResult.confidence,
    phase: phase.phase,
  };
}

/**
 * 统一入口：替代直接调用 runWeeklyMatching 的调度路径
 */
async function runWeeklyMatchingOrchestrated(weekKey, opts = {}) {
  const mode = getAiMode();

  if (mode === 'off') {
    return dateDropMatch.runWeeklyMatching(weekKey, opts);
  }

  if (mode === 'full') {
    return runFullAiWeeklyMatching(weekKey, opts);
  }

  const ruleResult = await dateDropMatch.runWeeklyMatching(weekKey, opts);
  if (!ruleResult?.ok) {
    return { ...ruleResult, orchestrator: mode };
  }

  if (mode === 'shadow') {
    setImmediate(() => {
      runShadowAiPipeline(weekKey || ruleResult.weekKey, ruleResult).catch((err) => {
        console.warn('[match-orchestrator-v2] shadow async failed:', err.message);
      });
    });
    return {
      ...ruleResult,
      orchestrator: 'shadow',
      aiShadowScheduled: true,
    };
  }

  if (mode === 'canary') {
    setImmediate(() => {
      runCanaryAiPipeline(weekKey || ruleResult.weekKey).catch((err) => {
        console.warn('[match-orchestrator-v2] canary async failed:', err.message);
      });
    });
    return {
      ...ruleResult,
      orchestrator: 'canary',
      aiCanaryScheduled: true,
    };
  }

  return ruleResult;
}

async function getOrchestratorStatus(weekKey) {
  const wk = String(weekKey || '').slice(0, 16);
  const mode = getAiMode();
  const [ruleCount, aiCount, metrics, comparisons] = await Promise.all([
    db.listTuesdayMatchResults(wk).then((r) => r.length).catch(() => 0),
    db.listTuesdayMatchResultsV2(wk).then((r) => r.length).catch(() => 0),
    db.getAiMatchEvaluationMetrics(wk).catch(() => null),
    db.listAiMatchShadowComparisonLogs(wk).catch(() => []),
  ]);

  return {
    mode,
    weekKey: wk,
    rulePairs: ruleCount,
    aiPairs: aiCount,
    metrics,
    comparisonSample: comparisons.slice(0, 5),
  };
}

module.exports = {
  getAiMode,
  isAiModeEnabled,
  userIdNumeric,
  selectMatchingEngine,
  shouldUseAiResultsForMember,
  hasEffectiveMatchResults,
  runWeeklyMatchingOrchestrated,
  runShadowAiPipeline,
  runCanaryAiPipeline,
  runFullAiWeeklyMatching,
  recordShadowComparison,
  computeFeedbackMetrics,
  getOrchestratorStatus,
  predictWinner,
};
