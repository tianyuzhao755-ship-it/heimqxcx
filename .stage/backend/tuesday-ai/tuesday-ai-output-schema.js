/**
 * 周二 AI 输出统一 Schema（全项目读写一致）
 *
 * 顶层 canonical 字段（ai_match_intelligence_results.json_result / ai_layer）：
 * - success_probability (0-1)
 * - conversation_fit_score / emotional_sync_score / long_term_potential_score (0-100)
 * - key_risk_points / key_match_points
 * - recommendation_strategy { type, reason }
 * - communication_advice / first_chat_suggestion / first_meeting_suggestion
 * - should_go_slow / confidence (0-100)
 * - learning_signals { strong_positive_signals, strong_negative_signals, ... }
 */

const AI_OUTPUT_SCHEMA_VERSION = 'v1';
const structuredSummary = require('./tuesday-ai-structured-summary');

const EMPTY_LEARNING_SIGNALS = Object.freeze({
  strong_positive_signals: [],
  strong_negative_signals: [],
  repeat_failure_pattern: [],
  repeat_success_pattern: [],
  signal_strength_rank: [],
  failure_type: [],
  hidden_signals: [],
});

const STRATEGY_TYPES = new Set([
  'go_slow',
  'steady_connect',
  'observe_first',
  'rules_baseline',
]);

const LEGACY_TOP_LEVEL_FIELDS = [
  'suggested_interaction_style',
  'chat_suggestion',
  'chat_suggestion_v2',
  'meeting_suggestion',
  'risk_flags_old',
  'risk_points',
  'warning_flags',
  'key_strengths',
  'key_risks',
];

function clamp01(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return null;
  if (x > 1) return Math.max(0, Math.min(1, x / 100));
  return Math.max(0, Math.min(1, x));
}

function toScore100(n) {
  const unit = clamp01(n);
  if (unit == null) return null;
  return Math.round(unit * 100);
}

function cleanStringList(value, maxItems = 6, maxLen = 120) {
  const arr = Array.isArray(value) ? value : (value ? [value] : []);
  return arr
    .map((x) => String(x || '').trim())
    .filter(Boolean)
    .map((x) => (x.length > maxLen ? `${x.slice(0, maxLen)}…` : x))
    .slice(0, maxItems);
}

function pickString(...candidates) {
  for (const value of candidates) {
    const text = String(value || '').trim();
    if (text) return text;
  }
  return '';
}

function deriveStrategyType({ shouldGoSlow, successProbability }) {
  if (shouldGoSlow) return 'go_slow';
  if (successProbability != null && successProbability >= 0.72) return 'steady_connect';
  if (successProbability != null && successProbability < 0.5) return 'observe_first';
  return 'rules_baseline';
}

function normalizeRecommendationStrategy(raw = {}, opts = {}) {
  const summaryContext = opts.summaryContext || {};
  const existing = raw.recommendation_strategy;
  if (existing?.type && existing?.reason) {
    return {
      type: STRATEGY_TYPES.has(existing.type) ? existing.type : 'rules_baseline',
      reason: structuredSummary.ensureStructuredSummary(existing.reason, summaryContext),
    };
  }

  const successProbability = clamp01(
    opts.successProbability ?? raw.success_probability
  );
  const shouldGoSlow = raw.should_go_slow === true
    || (successProbability != null && successProbability < 0.55 && raw.should_go_slow !== false);

  const reason = pickString(
    existing?.reason,
    raw.relationship_strategy,
    raw.why_this_relationship_will_work_or_fail,
    raw.reason_summary
  );

  const outcome = summaryContext.outcome
    || (successProbability >= 0.55 ? 'success' : successProbability < 0.45 ? 'failure' : 'pending');

  return {
    type: deriveStrategyType({ shouldGoSlow, successProbability }),
    reason: structuredSummary.ensureStructuredSummary(reason, {
      ...summaryContext,
      outcome,
      coreReason: reason ? undefined : '互动反馈样本不足，尚无法判定相处结果',
    }),
  };
}

function normalizeLearningSignals(raw) {
  const patternCodes = require('./tuesday-ai-pattern-codes');
  const j = raw && typeof raw === 'object' ? raw : {};
  return {
    strong_positive_signals: cleanStringList(j.strong_positive_signals, 8),
    strong_negative_signals: cleanStringList(j.strong_negative_signals, 8),
    repeat_failure_pattern: patternCodes.normalizeFailureTypes(
      j.repeat_failure_pattern?.length ? j.repeat_failure_pattern : j.failure_type
    ),
    repeat_success_pattern: cleanStringList(j.repeat_success_pattern, 6),
    signal_strength_rank: cleanStringList(j.signal_strength_rank, 10, 80),
    failure_type: patternCodes.normalizeFailureTypes(j.failure_type),
    hidden_signals: patternCodes.normalizeHiddenSignals(
      j.hidden_signals?.length ? j.hidden_signals : j.hidden_incompatibility_signals
    ),
  };
}

/**
 * 从任意存储形态（含 legacy）归一化为 canonical 顶层字段
 */
function normalizeCanonicalAiOutput(raw = {}, opts = {}) {
  const j = raw && typeof raw === 'object' ? raw : {};
  const rel = j.relationship_prediction || j.relationshipPrediction || {};
  const llm = j.llm_prediction || j.llmPrediction || {};
  const risk = j.risk_prediction || j.riskPrediction || {};
  const aiReason = j.ai_reason?.status === 'success' ? j.ai_reason : null;

  const success_probability = clamp01(
    j.success_probability
    ?? llm.success_probability
    ?? rel.success_probability
    ?? opts.ruleScore
  ) ?? 0;

  const conversation_fit_score = toScore100(
    j.conversation_fit_score
    ?? rel.communication_fit
    ?? llm.conversation_fit
  ) ?? 0;

  const emotional_sync_score = toScore100(
    j.emotional_sync_score
    ?? llm.emotional_sync
    ?? (rel.emotional_risk != null ? 1 - Number(rel.emotional_risk) : null)
  ) ?? 0;

  const long_term_potential_score = toScore100(
    j.long_term_potential_score
    ?? rel.long_term_potential
  ) ?? 0;

  const key_risk_points = cleanStringList(
    j.key_risk_points
    ?? j.risk_points
    ?? risk.risk_points
    ?? risk.early_warning_signs
    ?? rel.key_risks
    ?? aiReason?.key_risk_points
    ?? aiReason?.potential_risks,
    6
  );

  const key_match_points = cleanStringList(
    j.key_match_points
    ?? rel.key_strengths
    ?? aiReason?.key_match_points
    ?? aiReason?.common_strengths,
    6
  );

  const should_go_slow = j.should_go_slow === true
    || rel.should_go_slow === true
    || aiReason?.should_go_slow === true
    || (success_probability < 0.55 && j.should_go_slow !== false);

  const recommendation_strategy = normalizeRecommendationStrategy(
    { ...j, ...aiReason, should_go_slow },
    {
      successProbability: success_probability,
      summaryContext: {
        outcome: success_probability >= 0.55 ? 'success' : success_probability < 0.45 ? 'failure' : 'pending',
        failure_type: j.learning_signals?.failure_type,
        hidden_signals: j.learning_signals?.hidden_signals,
      },
    }
  );

  const communication_advice = pickString(
    j.communication_advice,
    aiReason?.communication_advice,
    rel.suggested_interaction_style,
    j.chat_suggestion,
    llm.chat_suggestion
  );

  const first_chat_suggestion = pickString(
    j.first_chat_suggestion,
    aiReason?.first_chat_suggestion,
    j.chat_suggestion,
    llm.chat_suggestion,
    communication_advice
  );

  const first_meeting_suggestion = pickString(
    j.first_meeting_suggestion,
    aiReason?.first_meeting_suggestion,
    aiReason?.first_date_suggestion,
    j.meeting_suggestion,
    llm.meeting_suggestion,
    risk.recommendation_for_interaction_strategy
  );

  const confidence = toScore100(
    j.confidence
    ?? aiReason?.confidence
    ?? aiReason?.confidence_score
    ?? success_probability
  ) ?? 0;

  return {
    schema_version: AI_OUTPUT_SCHEMA_VERSION,
    success_probability,
    conversation_fit_score,
    emotional_sync_score,
    long_term_potential_score,
    key_risk_points,
    key_match_points,
    recommendation_strategy,
    communication_advice,
    first_chat_suggestion,
    first_meeting_suggestion,
    should_go_slow,
    confidence,
  };
}

function stripLegacyTopLevelFields(target) {
  const next = { ...target };
  for (const key of LEGACY_TOP_LEVEL_FIELDS) {
    delete next[key];
  }
  return next;
}

const STRIP_INTELLIGENCE_BLOB_FIELDS = [
  'post_match',
  'week_optimization',
  'real_preferences',
  'llm_prediction',
  'ranking_hints',
  'score_breakdown',
  'score_breakdown_snapshot',
  'match_quality',
  'system_learning',
  'risk_prediction',
  'relationship_risk',
  'displayOnly',
  'note',
  'real_preference',
];

function stripIntelligenceProductionBlobs(target) {
  const next = stripLegacyTopLevelFields({ ...target });
  for (const key of STRIP_INTELLIGENCE_BLOB_FIELDS) {
    delete next[key];
  }
  if (next.ranking_hints && typeof next.ranking_hints === 'object') {
    delete next.ranking_hints;
  }
  return next;
}

/**
 * LLM intelligence 预测归一化（tuesday-match-intelligence scene）
 */
function normalizeLlmPrediction(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const partial = normalizeCanonicalAiOutput({
    success_probability: raw.success_probability ?? raw.successProbability,
    conversation_fit_score: raw.conversation_fit_score ?? raw.conversationFitScore,
    emotional_sync_score: raw.emotional_sync_score ?? raw.emotionalSyncScore,
    long_term_potential_score: raw.long_term_potential_score ?? raw.longTermPotentialScore,
    key_risk_points: raw.key_risk_points ?? raw.risk_points ?? raw.riskPoints,
    key_match_points: raw.key_match_points ?? raw.key_match_points,
    recommendation_strategy: raw.recommendation_strategy,
    communication_advice: raw.communication_advice,
    first_chat_suggestion: raw.first_chat_suggestion ?? raw.chat_suggestion ?? raw.chatSuggestion,
    first_meeting_suggestion: raw.first_meeting_suggestion
      ?? raw.meeting_suggestion
      ?? raw.meetingSuggestion,
    should_go_slow: raw.should_go_slow,
    confidence: raw.confidence ?? raw.confidence_score,
    // legacy aliases
    conversation_fit: raw.conversation_fit ?? raw.conversationFit,
    emotional_sync: raw.emotional_sync ?? raw.emotionalSync,
    risk_points: raw.risk_points ?? raw.riskPoints,
    chat_suggestion: raw.chat_suggestion ?? raw.chatSuggestion,
    meeting_suggestion: raw.meeting_suggestion ?? raw.meetingSuggestion,
  });

  const hasSignal = partial.success_probability > 0
    || partial.key_risk_points.length
    || partial.key_match_points.length
    || partial.first_chat_suggestion
    || partial.first_meeting_suggestion;

  if (!hasSignal && partial.confidence === 0) return null;

  return {
    ...partial,
    learning_signals: normalizeLearningSignals(raw.learning_signals),
    method: 'ai_llm',
  };
}

/**
 * LLM reason 输出归一化（tuesday-match-reason scene）→ 嵌入 ai_reason
 */
function normalizeAiReasonOutput(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('AI 返回为空或格式无效');
  }

  const canonical = normalizeCanonicalAiOutput({
    key_match_points: raw.key_match_points ?? raw.common_strengths,
    key_risk_points: raw.key_risk_points ?? raw.potential_risks,
    recommendation_strategy: raw.recommendation_strategy ?? {
      type: raw.strategy_type,
      reason: raw.relationship_strategy ?? raw.reason_summary,
    },
    communication_advice: raw.communication_advice,
    first_chat_suggestion: raw.first_chat_suggestion,
    first_meeting_suggestion: raw.first_meeting_suggestion ?? raw.first_date_suggestion,
    should_go_slow: raw.should_go_slow,
    confidence: raw.confidence ?? raw.confidence_score,
    reason_summary: raw.reason_summary,
    relationship_strategy: raw.relationship_strategy,
  });

  if (!canonical.recommendation_strategy.reason && !canonical.first_chat_suggestion) {
    throw new Error('AI 返回缺少 recommendation_strategy.reason 或 first_chat_suggestion');
  }

  return {
    status: 'success',
    ...canonical,
    generatedAt: new Date().toISOString(),
  };
}

/**
 * 写入 intelligence 表前：合并 canonical 顶层并剥离 legacy 字段
 */
function applyCanonicalToIntelligenceItem(item = {}, opts = {}) {
  if (!item?.ok) return item;

  const canonical = normalizeCanonicalAiOutput(item, {
    ruleScore: null,
  });

  if (item.ai_reason?.status === 'success') {
    const reasonCanonical = normalizeCanonicalAiOutput(item.ai_reason);
    canonical.key_match_points = canonical.key_match_points.length
      ? canonical.key_match_points
      : reasonCanonical.key_match_points;
    canonical.key_risk_points = canonical.key_risk_points.length
      ? canonical.key_risk_points
      : reasonCanonical.key_risk_points;
    canonical.communication_advice = canonical.communication_advice
      || reasonCanonical.communication_advice;
    canonical.first_chat_suggestion = canonical.first_chat_suggestion
      || reasonCanonical.first_chat_suggestion;
    canonical.first_meeting_suggestion = canonical.first_meeting_suggestion
      || reasonCanonical.first_meeting_suggestion;
    canonical.confidence = canonical.confidence || reasonCanonical.confidence;
    if (!canonical.recommendation_strategy.reason) {
      canonical.recommendation_strategy = reasonCanonical.recommendation_strategy;
    }
  }

  const merged = stripLegacyTopLevelFields({
    ...item,
    ...canonical,
    learning_signals: normalizeLearningSignals(
      item.learning_signals
      ?? item.llm_prediction?.learning_signals
      ?? EMPTY_LEARNING_SIGNALS
    ),
    ai_reason: item.ai_reason?.status === 'success'
      ? { status: 'success', ...normalizeCanonicalAiOutput(item.ai_reason), generatedAt: item.ai_reason.generatedAt }
      : item.ai_reason,
    meta: {
      ...(item.meta || {}),
      schemaVersion: AI_OUTPUT_SCHEMA_VERSION,
      ...(opts.meta || {}),
    },
  });

  return stripIntelligenceProductionBlobs(merged);
}

module.exports = {
  AI_OUTPUT_SCHEMA_VERSION,
  EMPTY_LEARNING_SIGNALS,
  LEGACY_TOP_LEVEL_FIELDS,
  normalizeLearningSignals,
  normalizeCanonicalAiOutput,
  normalizeLlmPrediction,
  normalizeAiReasonOutput,
  applyCanonicalToIntelligenceItem,
  stripLegacyTopLevelFields,
  stripIntelligenceProductionBlobs,
  deriveStrategyType,
  normalizeRecommendationStrategy,
};
