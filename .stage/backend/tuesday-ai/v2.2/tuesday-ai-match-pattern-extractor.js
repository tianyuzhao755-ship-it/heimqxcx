/**
 * V2.2 关系模式提取（纯规则，可跨用户复用）
 */

const patternCodes = require('../tuesday-ai-pattern-codes');
const evidenceWeights = require('../tuesday-ai-evidence-weights');

function cleanCodeList(value, max = 8) {
  const arr = Array.isArray(value) ? value : (value ? [value] : []);
  return arr.map((x) => String(x || '').trim()).filter(Boolean).slice(0, max);
}

/**
 * @param {object} ctx
 * @returns {{ failure_type: string[], hidden_signals: string[], success_pattern: string[], learning_signals: object }}
 */
function extractPairPatterns(ctx = {}) {
  const {
    weekFeedbackA,
    weekFeedbackB,
    moodA,
    moodB,
    publishedScore,
    quality,
    risk,
    historicalFeedback,
  } = ctx;

  const pairPatterns = patternCodes.inferPatternsFromPairContext({
    weekFeedbackA,
    weekFeedbackB,
    publishedScore,
    moodA,
    moodB,
    quality,
    risk,
    historicalFeedback,
  });

  const learningSignals = evidenceWeights.buildLearningSignals({
    weekFeedbackA,
    weekFeedbackB,
    historicalFeedback,
    moodA,
    moodB,
    publishedScore,
    quality,
    risk,
  });

  const success_pattern = cleanCodeList([
    ...learningSignals.repeat_success_pattern,
    learningSignals.strong_positive_signals.includes('mutual_consent_accept_continue')
      ? 'mutual_consent_accept_continue'
      : null,
    quality?.is_true_positive_match ? 'true_positive_quality_alignment' : null,
    quality?.is_hidden_potential_match ? 'hidden_potential_low_score_positive_feedback' : null,
  ]);

  return {
    failure_type: patternCodes.normalizeFailureTypes(pairPatterns.failure_type),
    hidden_signals: patternCodes.normalizeHiddenSignals(pairPatterns.hidden_signals),
    success_pattern: cleanCodeList(success_pattern),
    learning_signals: learningSignals,
  };
}

module.exports = {
  extractPairPatterns,
};
