/**
 * 周二匹配 AI 统一消费层 V2 — Single Source of Truth
 *
 * 对外唯一入口：buildAiConsumerLayerV2(pairKey, weekKey, opts)
 * 禁止返回 raw json_result / post_match / llm_prediction / ranking_hints
 *
 * 固定输入：intelligence + learning + pair_reason + feedback + memory + score_breakdown_snapshot
 * 固定输出：ai_consumer_layer（UI-ready 扁平对象）
 */

const db = require('../db');
const aiOutputSchema = require('./tuesday-ai-output-schema');
const aiConsumerBundle = require('./ai-consumer-bundle');
const consumerV1 = require('./tuesday-ai-consumer-layer');
const feedbackLoop = require('./tuesday-ai-feedback-loop');
const evidenceWeights = require('./tuesday-ai-evidence-weights');
const scoreExplanation = require('../tuesday-score-explanation');
const insightBuilder = require('./v2.2/tuesday-ai-match-insight-builder');

const DISPLAY_NOTE = '基于系统缓存生成，不影响匹配结果';

function cleanStringList(value, max = 8, maxLen = 120) {
  const arr = Array.isArray(value) ? value : (value ? [value] : []);
  return arr
    .map((x) => String(x || '').trim())
    .filter(Boolean)
    .map((x) => (x.length > maxLen ? `${x.slice(0, maxLen)}…` : x))
    .slice(0, max);
}

function mergeUniqueStrings(...lists) {
  const seen = new Set();
  const out = [];
  for (const list of lists) {
    for (const item of cleanStringList(list, 20, 200)) {
      const key = item.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
  }
  return out.slice(0, 10);
}

function toPct100(raw) {
  if (raw == null) return 0;
  const n = Number(raw);
  if (!Number.isFinite(n)) return 0;
  if (n <= 1) return Math.round(n * 100);
  return Math.round(Math.max(0, Math.min(100, n)));
}

function parsePairKey(pairKey) {
  const parts = String(pairKey || '').split('|');
  if (parts.length < 2) {
    return { memberAId: null, memberBId: null, weekKey: '' };
  }
  return {
    memberAId: parts[0],
    memberBId: parts[1],
    weekKey: parts[2] || '',
  };
}

function pickCanonical(jsonResult, reasonInterp, rulesLayer) {
  const fromIntel = jsonResult && Object.keys(jsonResult).length
    ? aiOutputSchema.normalizeCanonicalAiOutput(jsonResult)
    : null;
  const fromReason = reasonInterp?.status === 'success'
    ? aiOutputSchema.normalizeCanonicalAiOutput(reasonInterp)
    : null;
  const rules = rulesLayer || aiOutputSchema.normalizeCanonicalAiOutput(
    evidenceWeights.buildNeutralEvidenceFallback()
  );

  const layer = fromIntel || fromReason || rules;
  return {
    success_probability: layer.success_probability ?? rules.success_probability,
    conversation_fit_score: layer.conversation_fit_score ?? rules.conversation_fit_score,
    emotional_sync_score: layer.emotional_sync_score ?? rules.emotional_sync_score,
    long_term_potential_score: layer.long_term_potential_score ?? rules.long_term_potential_score,
    key_risk_points: layer.key_risk_points?.length ? layer.key_risk_points : rules.key_risk_points,
    key_match_points: layer.key_match_points?.length ? layer.key_match_points : rules.key_match_points,
    recommendation_strategy: layer.recommendation_strategy?.reason
      ? layer.recommendation_strategy
      : rules.recommendation_strategy,
    communication_advice: layer.communication_advice || rules.communication_advice,
    first_chat_suggestion: layer.first_chat_suggestion || rules.first_chat_suggestion,
    first_meeting_suggestion: layer.first_meeting_suggestion || rules.first_meeting_suggestion,
    should_go_slow: layer.should_go_slow ?? rules.should_go_slow,
    confidence: layer.confidence ?? rules.confidence,
  };
}

function buildRulesLayer(feedbackSelf, feedbackPartner, enrollSelf, enrollPartner) {
  return aiOutputSchema.normalizeCanonicalAiOutput(
    evidenceWeights.buildNeutralEvidenceFallback({
      weekFeedbackA: feedbackSelf ? evidenceWeights.normalizeFeedbackRow(feedbackSelf) : null,
      weekFeedbackB: feedbackPartner ? evidenceWeights.normalizeFeedbackRow(feedbackPartner) : null,
      moodA: enrollSelf?.weekly_mood || '',
      moodB: enrollPartner?.weekly_mood || '',
    })
  );
}

function extractMismatchWarnings(jsonResult) {
  const j = jsonResult && typeof jsonResult === 'object' ? jsonResult : {};
  const warnings = new Set();

  const mismatch = j.mismatch_analysis;
  if (mismatch?.flagged_pair) warnings.add('系统标记：互动契合需关注');
  if (Array.isArray(mismatch?.warnings)) {
    mismatch.warnings.forEach((w) => {
      const text = String(w?.message || w?.code || '').trim();
      if (text) warnings.add(text.slice(0, 120));
    });
  }

  const postRisk = j.post_match?.risk?.analysis || j.post_match?.risk;
  if (postRisk?.risk_level === 'high') warnings.add('相处风险偏高');
  cleanStringList(postRisk?.early_warning_signs || postRisk?.warning_flags, 4).forEach((x) => warnings.add(x));

  return [...warnings].slice(0, 6);
}

function extractKeyMatchPoints(canonical, jsonResult, reasonInterp) {
  const j = jsonResult && typeof jsonResult === 'object' ? jsonResult : {};
  const postPred = j.post_match?.prediction?.analysis || j.post_match?.prediction || {};
  const relPred = j.relationship_prediction || {};

  return mergeUniqueStrings(
    canonical.key_match_points,
    relPred.key_strengths,
    postPred.key_strengths,
    reasonInterp?.key_match_points,
    j.learning_signals?.strong_positive_signals,
  ).slice(0, 6);
}

function pickMatchReasonSummary(canonical, jsonResult, reasonInterp, learningRow, rulesFallbackText) {
  const j = jsonResult && typeof jsonResult === 'object' ? jsonResult : {};
  const lj = learningRow?.jsonResult || learningRow?.json_result || {};

  const candidates = [
    j.ai_reason?.recommendation_strategy?.reason,
    canonical.recommendation_strategy?.reason,
    reasonInterp?.recommendation_strategy?.reason,
    j.ai_reason?.reason_summary,
    reasonInterp?.reason_summary,
    j.post_match?.prediction?.why_this_relationship_will_work_or_fail,
    j.relationship_prediction?.why_this_relationship_will_work_or_fail,
    lj.summary,
    rulesFallbackText,
  ];

  for (const text of candidates) {
    const t = String(text || '').trim();
    if (t) return t.slice(0, 320);
  }
  return '系统基于资料契合度与测评同频生成匹配说明（仅供参考）';
}

function pickConversationAdvice(canonical, jsonResult, reasonInterp) {
  const j = jsonResult && typeof jsonResult === 'object' ? jsonResult : {};
  const candidates = [
    canonical.communication_advice,
    canonical.first_chat_suggestion,
    reasonInterp?.communication_advice,
    reasonInterp?.first_chat_suggestion,
    j.ai_reason?.communication_advice,
    j.ai_reason?.first_chat_suggestion,
    j.week_optimization?.summary,
  ];
  for (const text of candidates) {
    const t = String(text || '').trim();
    if (t) return t.slice(0, 280);
  }
  return '';
}

function buildLearningSummary(learningRow, learningInsight, loopContext, memories) {
  const parts = [];
  const lj = learningRow?.jsonResult || learningRow?.json_result || {};

  if (lj.summary) parts.push(String(lj.summary).slice(0, 200));
  else if (learningInsight?.summary) parts.push(String(learningInsight.summary).slice(0, 200));

  const loopText = loopContext?.nextWeekExplanation?.text;
  if (loopText) parts.push(loopText);

  if (memories?.length && !parts.length) {
    parts.push(String(memories[0].content || '').slice(0, 160));
  }

  return parts.filter(Boolean).join('。').slice(0, 320);
}

function buildBehaviorInsights(learningRow, jsonResult, memories) {
  const lj = learningRow?.jsonResult || learningRow?.json_result || {};
  const j = jsonResult && typeof jsonResult === 'object' ? jsonResult : {};

  const codes = [
    ...(lj.behavior_bias_insights || []),
    ...(lj.hidden_signals || []),
    ...(lj.failure_type || []),
    ...(lj.success_pattern || []),
    ...(j.learning_signals?.repeat_failure_pattern || []),
    ...(j.learning_signals?.repeat_success_pattern || []),
  ];

  const labeled = codes.map((c) => insightBuilder.patternLabel(c) || String(c).replace(/_/g, ' '));
  const memorySnippets = (memories || []).map((m) => String(m.content || '').slice(0, 80)).filter(Boolean);

  return mergeUniqueStrings(labeled, memorySnippets).slice(0, 8);
}

function detectUncertainty(canonical, riskFlags, successPct) {
  const highRisk = riskFlags.length >= 3 || canonical.should_go_slow;
  const highSuccess = successPct >= 70;
  const lowSuccess = successPct > 0 && successPct < 45;
  if (highSuccess && highRisk) return true;
  if (lowSuccess && canonical.key_match_points?.length >= 2) return true;
  return false;
}

/**
 * 从已加载数据源合成消费层（同步，供 admin 批处理）
 */
function composeAiConsumerLayerV2(sources = {}) {
  const {
    pairKey,
    weekKey,
    memberId,
    jsonResult,
    reasonInterp,
    learningRow,
    learningInsight,
    resultRow,
    feedbackSelf,
    feedbackPartner,
    enrollSelf,
    enrollPartner,
    loopContext,
    memories,
    matchReasons,
    matchScore,
  } = sources;

  const wk = String(weekKey || '').slice(0, 10);
  const parsed = parsePairKey(pairKey);
  const memberAId = sources.memberAId || parsed.memberAId;
  const memberBId = sources.memberBId || parsed.memberBId;

  const rulesLayer = buildRulesLayer(feedbackSelf, feedbackPartner, enrollSelf, enrollPartner);
  const canonical = pickCanonical(jsonResult, reasonInterp, rulesLayer);

  const resultCtx = {
    memberId,
    match: {
      reasons: matchReasons || resultRow?.reasons,
      score: matchScore ?? resultRow?.score,
    },
  };

  const snapshot = scoreExplanation.resolveScoreBreakdownSnapshot(
    resultRow,
    resultCtx.match?.reasons,
    resultCtx.match?.score,
  );

  const explainFromRules = scoreExplanation.buildScoreExplanation(snapshot, {
    loopContext,
    aiConsumerLayer: { next_week_explanation: loopContext?.nextWeekExplanation?.text || '' },
  });

  const risk_flags = consumerV1.buildRiskFlags(jsonResult, canonical);
  const mismatch_warnings = extractMismatchWarnings(jsonResult);
  const key_match_points = extractKeyMatchPoints(canonical, jsonResult, reasonInterp);

  const rulesFallbackText = explainFromRules.why_score_is_this || '';
  const match_reason_summary = pickMatchReasonSummary(
    canonical,
    jsonResult,
    reasonInterp,
    learningRow,
    rulesFallbackText,
  );

  const conversation_advice = pickConversationAdvice(canonical, jsonResult, reasonInterp);
  const learning_summary = buildLearningSummary(learningRow, learningInsight, loopContext, memories);
  let behavior_insights = buildBehaviorInsights(learningRow, jsonResult, memories);

  const prefVector = sources.preferenceVector?.user_preference_vector;
  if (prefVector?.last_updated) {
    const confPct = Math.round((prefVector.confidence || 0) * 100);
    const volPct = Math.round((prefVector.volatility || 0) * 100);
    behavior_insights = mergeUniqueStrings(
      behavior_insights,
      [
        `你的稳定偏好向量已更新（置信 ${confPct}%）`,
        volPct > 20 ? '近期偏好信号存在一定波动，建议结合真实相处再判断' : '偏好信号较稳定，解释与历史行为一致',
      ],
    ).slice(0, 8);
  }

  const successPct = toPct100(canonical.success_probability);
  const emotionalSync = toPct100(canonical.emotional_sync_score);
  const confidence = toPct100(canonical.confidence);

  const uncertain = detectUncertainty(canonical, risk_flags, successPct);
  const explain_layer = {
    why_score_is_this: uncertain
      ? `${explainFromRules.why_score_is_this || match_reason_summary}（信号存在分歧，建议结合相处感受判断）`
      : (explainFromRules.why_score_is_this || match_reason_summary),
    dominant_factors: explainFromRules.dominant_factors || [],
    weak_factors: mergeUniqueStrings(explainFromRules.weak_factors, mismatch_warnings).slice(0, 4),
  };

  const next_week_explanation = loopContext?.nextWeekExplanation?.available
    ? loopContext.nextWeekExplanation.text
    : '';

  const sourceList = [];
  if (jsonResult && Object.keys(jsonResult).length) sourceList.push('ai_match_intelligence_results');
  if (reasonInterp?.status === 'success') {
    sourceList.push(
      jsonResult?.ai_reason
        ? 'ai_match_intelligence_results.ai_reason'
        : 'ai_match_pair_reason',
    );
  }
  if (learningRow) sourceList.push('ai_match_learning_results');
  if (memories?.length) sourceList.push('user_memory');
  if (feedbackSelf || feedbackPartner) sourceList.push('tuesday_match_feedback');
  if (snapshot) sourceList.push(snapshot.source || 'score_breakdown_snapshot');
  if (!sourceList.some((s) => s.startsWith('ai_match_'))) {
    sourceList.push('rule_based_explanation');
  }

  const ready = sourceList.some((s) => s.startsWith('ai_match_') || s === 'user_memory')
    || explainFromRules.available;

  return {
    match_reason_summary,
    conversation_advice,
    risk_flags,
    mismatch_warnings,
    key_match_points,
    learning_summary,
    behavior_insights,
    relationship_prediction: {
      success_probability: successPct,
      emotional_sync: emotionalSync,
    },
    explain_layer,
    next_week_explanation,
    confidence,
    sources: [...new Set(sourceList)],
    ready,
    displayNote: DISPLAY_NOTE,
  };
}

/**
 * 单入口：按 pairKey + weekKey 加载全部来源并合成消费层
 * @param {string} pairKey
 * @param {string} weekKey
 * @param {object} [opts]
 * @param {string} [opts.memberId] 会员视角（feedback / memory / loop）
 * @param {object} [opts.result] GET /result 基础对象（可选，减少重复字段传递）
 */
async function buildAiConsumerLayerV2(pairKey, weekKey, opts = {}) {
  const parsed = parsePairKey(pairKey);
  const wk = String(weekKey || parsed.weekKey || '').slice(0, 10);
  const memberAId = parsed.memberAId;
  const memberBId = parsed.memberBId;
  const memberId = opts.memberId || memberAId;

  if (!memberAId || !memberBId || !wk) {
    return composeAiConsumerLayerV2({
      pairKey,
      weekKey: wk,
      memberId,
      matchReasons: opts.result?.match?.reasons,
      matchScore: opts.result?.match?.score,
    });
  }

  const pk = pairKey || db.buildTuesdayAiMatchPairKey(memberAId, memberBId, wk);

  const [
    intelligence,
    legacyReason,
    learning,
    resultRowA,
    feedbackA,
    feedbackB,
    enrollA,
    enrollB,
    loopContext,
    memories,
    preferenceVector,
  ] = await Promise.all([
    db.getAiMatchIntelligenceResult(wk, pk),
    db.getTuesdayAiMatchPairReason(memberAId, memberBId, wk),
    db.getAiMatchLearningResultForPair(memberAId, memberBId, wk),
    memberId ? db.findTuesdayMatchResultForMember(memberId, wk) : null,
    db.getTuesdayMatchFeedback(memberAId, wk),
    db.getTuesdayMatchFeedback(memberBId, wk),
    db.getTuesdayMatchEnrollment(memberAId, wk),
    db.getTuesdayMatchEnrollment(memberBId, wk),
    memberId ? feedbackLoop.loadMemberFeedbackLoopContext(memberId, wk) : null,
    memberId ? feedbackLoop.loadMemberAiOutcomeMemories(memberId) : [],
    memberId
      ? require('./preference-vector-service').getPreferenceVector(memberId).catch(() => null)
      : null,
  ]);

  const jsonResult = intelligence?.jsonResult || intelligence?.json_result || null;

  let reasonInterp = null;
  if (jsonResult?.ai_reason?.status === 'success') {
    reasonInterp = jsonResult.ai_reason;
  } else if (legacyReason?.status === 'success') {
    reasonInterp = aiConsumerBundle.buildReasonInterpretation(legacyReason);
  }

  const learningInsight = learning
    ? insightBuilder.buildMemberLearningInsight(learning)
    : null;

  const feedbackSelf = memberId === memberAId ? feedbackA : memberId === memberBId ? feedbackB : feedbackA;

  return composeAiConsumerLayerV2({
    pairKey: pk,
    weekKey: wk,
    memberId,
    memberAId,
    memberBId,
    jsonResult,
    reasonInterp,
    learningRow: learning,
    learningInsight,
    resultRow: resultRowA,
    feedbackSelf,
    feedbackPartner: memberId === memberAId ? feedbackB : feedbackA,
    enrollSelf: enrollA,
    enrollPartner: enrollB,
    loopContext,
    memories,
    preferenceVector,
    matchReasons: opts.result?.match?.reasons,
    matchScore: opts.result?.match?.score,
  });
}

module.exports = {
  DISPLAY_NOTE,
  parsePairKey,
  composeAiConsumerLayerV2,
  buildAiConsumerLayerV2,
};
