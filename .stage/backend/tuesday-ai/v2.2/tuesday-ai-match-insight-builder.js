/**
 * V2.2 学习洞察构建（事后解释，不参与配对）
 */

const structuredSummary = require('../tuesday-ai-structured-summary');
const { labelForPattern } = require('../tuesday-ai-structured-summary');

function cleanList(value, max = 6, maxLen = 120) {
  const arr = Array.isArray(value) ? value : (value ? [value] : []);
  return arr
    .map((x) => String(x || '').trim())
    .filter(Boolean)
    .map((x) => (x.length > maxLen ? `${x.slice(0, maxLen)}…` : x))
    .slice(0, max);
}

function buildBehaviorBiasInsights(ctx = {}) {
  const {
    weekFeedbackA,
    weekFeedbackB,
    hidden_signals = [],
    failure_type = [],
    success_label,
  } = ctx;

  const insights = [];
  const weekA = weekFeedbackA?.decision;
  const weekB = weekFeedbackB?.decision;

  if (weekA && weekB && weekA !== weekB) {
    insights.push('behavior_asymmetry_consent_mismatch');
  }
  if (hidden_signals.includes('preference_declared_vs_accepted_behavior')) {
    insights.push('declared_preference_vs_actual_accept_gap');
  }
  if (hidden_signals.includes('mood_positive_vs_reject_behavior')) {
    insights.push('positive_mood_expression_vs_reject_action');
  }
  if (failure_type.includes('engine_overestimated_match_outcome')) {
    insights.push('rule_score_overconfidence_vs_feedback');
  }
  if (failure_type.includes('engine_underestimated_match_outcome')) {
    insights.push('rule_score_underconfidence_vs_feedback');
  }
  if (success_label === 'true' && failure_type.length === 0) {
    insights.push('feedback_aligned_with_positive_outcome');
  }
  if (!weekFeedbackA && !weekFeedbackB) {
    insights.push('insufficient_post_match_behavior_sample');
  }

  return cleanList([...new Set(insights)], 8);
}

function buildSystemInsights(ctx = {}) {
  const {
    publishedScore,
    quality,
    risk,
    failure_type = [],
    hidden_signals = [],
    success_label,
  } = ctx;

  const insights = [];

  if (quality?.is_false_positive_match || failure_type.includes('engine_overestimated_match_outcome')) {
    insights.push('engine_high_score_low_real_fit');
  }
  if (quality?.is_hidden_potential_match || failure_type.includes('engine_underestimated_match_outcome')) {
    insights.push('engine_low_score_high_real_fit');
  }
  if (risk?.high_score_low_fit) {
    insights.push('rule_fit_signal_divergence');
  }
  if (publishedScore >= 68 && success_label === 'false') {
    insights.push('high_rule_score_failed_in_practice');
  }
  if (publishedScore < 58 && success_label === 'true') {
    insights.push('low_rule_score_succeeded_in_practice');
  }
  if (hidden_signals.includes('score_high_fit_low_feedback')) {
    insights.push('score_feedback_direction_mismatch');
  }
  if (quality?.is_true_positive_match) {
    insights.push('rule_and_feedback_direction_aligned');
  }
  if (!insights.length) {
    insights.push('await_more_interaction_feedback');
  }

  return cleanList(insights, 6);
}

function buildLearningSummary(ctx = {}) {
  const {
    success_label,
    failure_type = [],
    hidden_signals = [],
    success_pattern = [],
    weekFeedbackA,
    weekFeedbackB,
    quality,
  } = ctx;

  const outcome = success_label === 'true'
    ? 'success'
    : success_label === 'false'
      ? 'failure'
      : 'pending';

  const weekEvidence = {
    bothAccepted: weekFeedbackA?.accepted && weekFeedbackB?.accepted,
    anyRejected: weekFeedbackA?.rejected || weekFeedbackB?.rejected,
    hasFeedback: !!(weekFeedbackA || weekFeedbackB),
    interactionSignals: [
      weekFeedbackA?.accepted && weekFeedbackB?.accepted ? '双方均表达继续了解意愿' : null,
      weekFeedbackA?.rejected || weekFeedbackB?.rejected ? '出现明确拒绝表态' : null,
    ].filter(Boolean),
  };

  return structuredSummary.buildMatchSummaryFromContext({
    outcome,
    weekEvidence,
    failure_type,
    hidden_signals,
    successTypes: success_pattern,
    isTruePositive: quality?.is_true_positive_match,
    isFalsePositive: quality?.is_false_positive_match,
    rejectFb: weekEvidence.anyRejected,
    mechanismGap: quality?.is_false_positive_match
      ? '规则评分偏高而真实互动反馈偏弱'
      : quality?.is_hidden_potential_match
        ? '规则评分偏低而真实互动反馈偏强'
        : undefined,
  });
}

function computeLearningPriority(ctx = {}) {
  const {
    success_label,
    confidence = 0,
    failure_type = [],
    hidden_signals = [],
    publishedScore,
    quality,
  } = ctx;

  let priority = confidence;

  if (quality?.is_false_positive_match) priority += 22;
  if (quality?.is_hidden_potential_match) priority += 18;
  if (failure_type.includes('engine_overestimated_match_outcome')) priority += 15;
  if (hidden_signals.length >= 2) priority += 10;
  if (publishedScore >= 68 && success_label === 'false') priority += 20;
  if (publishedScore < 58 && success_label === 'true') priority += 16;
  if (success_label === 'partial_success') priority += 4;

  return Math.max(0, Math.min(100, Math.round(priority)));
}

function buildMemberLearningInsight(row = {}) {
  const j = row.jsonResult || row.json_result || row;
  const failure_type = cleanList(j.failure_type || []);
  const hidden_signals = cleanList(j.hidden_signals || []);
  const success_pattern = cleanList(j.success_pattern || []);

  return {
    success_label: j.success_label || 'partial_success',
    summary: j.summary || '',
    failure_type,
    hidden_signals,
    success_pattern,
    behavior_bias_insights: cleanList(j.behavior_bias_insights || []),
    pattern_tags: cleanList([...success_pattern, ...failure_type, ...hidden_signals], 12),
    confidence: j.confidence ?? 0,
    learning_priority: j.learning_priority ?? 0,
    displayNote: '学习层事后分析，不影响匹配结果',
  };
}

function patternLabel(code) {
  return labelForPattern(code) || String(code || '').replace(/_/g, ' ');
}

module.exports = {
  buildBehaviorBiasInsights,
  buildSystemInsights,
  buildLearningSummary,
  computeLearningPriority,
  buildMemberLearningInsight,
  patternLabel,
};
