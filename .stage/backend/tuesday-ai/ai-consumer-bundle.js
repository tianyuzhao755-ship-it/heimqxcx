/**
 * 统一 AI 输出入口
 *
 * 聚合只读缓存：
 * - ai_match_intelligence_results
 * - ai_match_learning_results
 * - ai_match_pair_reason（legacy，intelligence 内嵌 ai_reason 优先）
 *
 * 禁止 LLM / 运行时 AI 计算。
 */

const db = require('../db');
const aiOutputSchema = require('./tuesday-ai-output-schema');
const consumerV2 = require('./tuesday-ai-consumer-layer-v2');
const insightBuilder = require('./v2.2/tuesday-ai-match-insight-builder');

const DISPLAY_NOTE = '基于系统缓存聚合，不影响匹配结果';

function parsePairKeyMembers(pairKey) {
  const parts = String(pairKey || '').split('|');
  if (parts.length < 2) return { member_a_id: null, member_b_id: null };
  return { member_a_id: parts[0], member_b_id: parts[1] };
}

function buildReasonInterpretation(reasonRow) {
  if (!reasonRow) return null;

  const parsed = reasonRow.rawJson && typeof reasonRow.rawJson === 'object'
    ? reasonRow.rawJson
    : null;

  if (reasonRow.status !== 'success') {
    return {
      status: reasonRow.status || 'pending',
      pending: reasonRow.status === 'pending',
      failed: reasonRow.status === 'failed',
      errorMessage: reasonRow.errorMessage || '',
      generatedAt: reasonRow.generatedAt || null,
    };
  }

  const legacy = {
    key_match_points: parsed?.key_match_points ?? parsed?.common_strengths ?? reasonRow.advantages,
    key_risk_points: parsed?.key_risk_points ?? parsed?.potential_risks ?? reasonRow.risks,
    recommendation_strategy: parsed?.recommendation_strategy ?? {
      reason: parsed?.relationship_strategy ?? reasonRow.summary,
    },
    communication_advice: parsed?.communication_advice ?? (reasonRow.suggestions || [])[0],
    first_chat_suggestion: parsed?.first_chat_suggestion ?? (reasonRow.suggestions || [])[1],
    first_meeting_suggestion: parsed?.first_meeting_suggestion
      ?? parsed?.first_date_suggestion
      ?? (reasonRow.suggestions || [])[2],
    confidence: parsed?.confidence ?? parsed?.confidence_score ?? reasonRow.matchScore,
  };

  return {
    status: 'success',
    ...aiOutputSchema.normalizeCanonicalAiOutput(legacy),
    generatedAt: reasonRow.generatedAt || null,
  };
}

function buildCachedAiInsights(jsonResult) {
  const canonical = aiOutputSchema.normalizeCanonicalAiOutput(jsonResult || {});
  const j = jsonResult && typeof jsonResult === 'object' ? jsonResult : {};

  return {
    displayOnly: true,
    note: DISPLAY_NOTE,
    source: 'cache',
    ...canonical,
    relationship_risk: j.relationship_risk || null,
    risk_prediction: j.risk_prediction || null,
    match_quality: j.match_quality || null,
    system_learning: j.system_learning || null,
    learning_signals: aiOutputSchema.normalizeLearningSignals(j.learning_signals),
    real_preference: j.real_preference || j.real_preferences || null,
  };
}

function resolveReasonFromBundle(intelligenceRow, memberAId, memberBId, weekKey) {
  const jsonResult = intelligenceRow?.jsonResult || intelligenceRow?.json_result || null;
  const embedded = jsonResult?.ai_reason;

  if (embedded && typeof embedded === 'object') {
    if (embedded.status === 'success') {
      return { interpretation: embedded, source: 'ai_match_intelligence_results.ai_reason', legacyRow: null };
    }
    return {
      interpretation: {
        status: embedded.status || 'pending',
        pending: embedded.status === 'pending',
        failed: embedded.status === 'failed',
        errorMessage: embedded.errorMessage || '',
        generatedAt: embedded.generatedAt || null,
      },
      source: 'ai_match_intelligence_results.ai_reason',
      legacyRow: null,
    };
  }

  return { interpretation: null, source: null, legacyRow: null, pendingLegacy: true };
}

/**
 * 单对 AI 缓存聚合（member 视角 A/B 均可）
 */
async function loadPairAiBundle(memberAId, memberBId, weekKey) {
  const wk = String(weekKey || '').trim().slice(0, 10);
  const a = String(memberAId || '').trim();
  const b = String(memberBId || '').trim();
  if (!a || !b || !wk) {
    return { ok: false, error: 'missing_pair_context' };
  }

  const pairKey = db.buildTuesdayAiMatchPairKey(a, b, wk);

  const [intelligence, learning, legacyReason] = await Promise.all([
    db.getAiMatchIntelligenceResult(wk, pairKey),
    db.getAiMatchLearningResultForPair(a, b, wk),
    db.getTuesdayAiMatchPairReason(a, b, wk),
  ]);

  const jsonResult = intelligence?.jsonResult || null;
  const hasIntelligence = !!(jsonResult && typeof jsonResult === 'object' && Object.keys(jsonResult).length);

  let reasonInterp = null;
  let reasonSource = null;

  const embeddedReason = resolveReasonFromBundle(intelligence, a, b, wk);
  if (embeddedReason.interpretation) {
    reasonInterp = embeddedReason.interpretation;
    reasonSource = embeddedReason.source;
  } else if (legacyReason && (legacyReason.status === 'success' || legacyReason.status === 'pending')) {
    reasonInterp = buildReasonInterpretation(legacyReason);
    reasonSource = 'ai_match_pair_reason_legacy';
  }

  const sources = [];
  if (hasIntelligence) sources.push('ai_match_intelligence_results');
  if (learning) sources.push('ai_match_learning_results');
  if (reasonSource) sources.push(reasonSource);

  const learningInsight = learning
    ? insightBuilder.buildMemberLearningInsight(learning)
    : null;

  return {
    ok: true,
    weekKey: wk,
    pairKey,
    memberAId: a,
    memberBId: b,
    sources,
    ready: sources.length > 0,
    intelligence: hasIntelligence
      ? { row: intelligence, jsonResult, insights: buildCachedAiInsights(jsonResult) }
      : null,
    learning: learning
      ? { row: learning, jsonResult: learning.jsonResult || learning.json_result || {}, insight: learningInsight }
      : null,
    reason: reasonInterp
      ? { interpretation: reasonInterp, source: reasonSource, legacyRow: legacyReason }
      : null,
    meta: {
      readOnly: true,
      llmInvoked: false,
      method: 'sql_json_parse',
    },
  };
}

/**
 * 会员 result API 兼容输出（insights / reason / consumer_layer）
 */
function buildMemberBundleOutputs(bundle, ctx = {}) {
  const jsonResult = bundle?.intelligence?.jsonResult || null;
  const reasonInterp = bundle?.reason?.interpretation?.status === 'success'
    ? bundle.reason.interpretation
    : null;

  const ai_consumer_layer = consumerV2.composeAiConsumerLayerV2({
    pairKey: bundle?.pairKey,
    weekKey: bundle?.weekKey,
    memberId: ctx.result?.memberId,
    jsonResult,
    reasonInterp,
    learningRow: bundle?.learning?.row || null,
    learningInsight: bundle?.learning?.insight || null,
    resultRow: ctx.resultRow,
    loopContext: ctx.loopContext,
    matchReasons: ctx.result?.match?.reasons,
    matchScore: ctx.result?.match?.score,
  });

  return {
    ai_consumer_layer,
    ai_consumer_bundle: {
      sources: bundle?.sources || ai_consumer_layer.sources || [],
      ready: bundle?.ready || ai_consumer_layer.ready || false,
      weekKey: bundle?.weekKey || null,
      pairKey: bundle?.pairKey || null,
      consumerVersion: 'v2',
    },
  };
}

/**
 * 管理端：按周批量加载 bundle（intelligence 为主，learning 合并）
 */
async function loadWeekAiBundles(weekKey) {
  const wk = String(weekKey || '').trim().slice(0, 10);
  if (!wk) return [];

  const [intelligenceRows, learningRows] = await Promise.all([
    db.listAiMatchIntelligenceResultsByWeek(wk),
    db.listAiMatchLearningResultsByWeek(wk),
  ]);

  const learningMap = new Map(
    learningRows.map((row) => [row.pairKey || row.pair_key, row])
  );

  return intelligenceRows.map((intel) => {
    const pairKey = intel.pairKey || intel.pair_key;
    const jsonResult = intel.jsonResult || intel.json_result || {};
    const members = parsePairKeyMembers(pairKey);
    const learning = learningMap.get(pairKey) || null;

    const sources = ['ai_match_intelligence_results'];
    if (learning) sources.push('ai_match_learning_results');

    let reasonSource = null;
    if (jsonResult?.ai_reason) {
      reasonSource = 'ai_match_intelligence_results.ai_reason';
      sources.push(reasonSource);
    }

    return {
      weekKey: wk,
      pairKey,
      memberAId: jsonResult.member_a || jsonResult.member_a_id || members.member_a_id,
      memberBId: jsonResult.member_b || jsonResult.member_b_id || members.member_b_id,
      sources: [...new Set(sources)],
      intelligence: { row: intel, jsonResult },
      learning: learning
        ? {
          row: learning,
          jsonResult: learning.jsonResult || learning.json_result || {},
          insight: insightBuilder.buildMemberLearningInsight(learning),
        }
        : null,
      reason: jsonResult?.ai_reason ? { interpretation: jsonResult.ai_reason, source: reasonSource } : null,
      updatedAt: intel.updatedAt || intel.updated_at || null,
    };
  });
}

module.exports = {
  DISPLAY_NOTE,
  buildReasonInterpretation,
  buildCachedAiInsights,
  loadPairAiBundle,
  buildMemberBundleOutputs,
  loadWeekAiBundles,
  parsePairKeyMembers,
};
