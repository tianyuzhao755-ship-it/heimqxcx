/**
 * AI Gap Detector — 分析 confidence 最低维度，决定需要补充什么
 */

const confidenceEngine = require('./confidence-engine');
const {
  DIMENSION_LABELS,
  CONFIDENCE_TRIGGER_THRESHOLD,
  MAX_DYNAMIC_QUESTIONS,
} = require('./profile-layers');

async function detectGaps(memberId, opts = {}) {
  const id = String(memberId || '').trim();
  const weekKey = String(opts.weekKey || '').slice(0, 16);
  const confidence = await confidenceEngine.getProfileConfidence(id);

  if (!confidence) {
    return {
      memberId: id,
      needsQuestions: false,
      reason: 'no_confidence',
      gaps: [],
      lowestDimensions: [],
    };
  }

  if (confidence.questionsStopped) {
    return {
      memberId: id,
      needsQuestions: false,
      reason: 'confidence_sufficient',
      overallConfidence: confidence.overallConfidence,
      gaps: [],
      lowestDimensions: [],
    };
  }

  if (confidence.overallConfidence >= CONFIDENCE_TRIGGER_THRESHOLD) {
    return {
      memberId: id,
      needsQuestions: false,
      reason: 'above_threshold',
      overallConfidence: confidence.overallConfidence,
      gaps: [],
      lowestDimensions: [],
    };
  }

  if (weekKey && confidence.skipWeekKey === weekKey) {
    return {
      memberId: id,
      needsQuestions: false,
      reason: 'skipped_this_week',
      overallConfidence: confidence.overallConfidence,
      gaps: [],
      lowestDimensions: [],
    };
  }

  const dims = confidence.dimensions || {};
  const ranked = Object.entries(dims)
    .map(([key, value]) => ({
      dimension: key,
      label: DIMENSION_LABELS[key] || key,
      confidence: Number(value) || 0,
    }))
    .sort((a, b) => a.confidence - b.confidence);

  const threshold = CONFIDENCE_TRIGGER_THRESHOLD;
  const gaps = ranked.filter((d) => d.confidence < threshold);
  const lowestDimensions = gaps.slice(0, MAX_DYNAMIC_QUESTIONS);

  return {
    memberId: id,
    needsQuestions: lowestDimensions.length > 0,
    reason: lowestDimensions.length ? 'low_confidence_gaps' : 'no_gaps',
    overallConfidence: confidence.overallConfidence,
    triggerThreshold: threshold,
    gaps,
    lowestDimensions,
    summary: lowestDimensions.length
      ? `需要补充：${lowestDimensions.map((d) => d.label).join('、')}`
      : '画像完整度良好',
  };
}

module.exports = {
  detectGaps,
};
