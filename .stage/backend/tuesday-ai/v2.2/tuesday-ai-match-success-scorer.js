/**
 * V2.2 匹配成功标签打分（纯规则，不参与配对）
 */

const evidenceWeights = require('../tuesday-ai-evidence-weights');

const SUCCESS_LABELS = new Set(['true', 'false', 'partial_success']);

function clampPct(n) {
  const x = parseInt(n, 10);
  if (!Number.isFinite(x)) return 0;
  return Math.max(0, Math.min(100, x));
}

function normalizeSuccessLabel(raw) {
  const s = String(raw || '').trim().toLowerCase();
  return SUCCESS_LABELS.has(s) ? s : 'partial_success';
}

/**
 * @param {object} ctx
 * @returns {{ success_label: string, confidence: number, signals: object }}
 */
function scorePairSuccess(ctx = {}) {
  const {
    weekFeedbackA,
    weekFeedbackB,
    publishedScore,
    quality,
  } = ctx;

  const week = evidenceWeights.buildWeekFeedbackEvidence(weekFeedbackA, weekFeedbackB);
  const scores = [weekFeedbackA?.overallScore, weekFeedbackB?.overallScore]
    .filter((v) => v != null)
    .map((v) => Number(v));

  const avgScore = scores.length
    ? scores.reduce((a, b) => a + b, 0) / scores.length
    : null;

  let success_label = 'partial_success';
  let confidence = 32;

  if (week.bothAccepted) {
    success_label = avgScore != null && avgScore >= 4 ? 'true' : 'partial_success';
    confidence = avgScore != null ? clampPct(55 + avgScore * 8) : 58;
    if (quality?.is_true_positive_match) confidence = Math.max(confidence, 68);
  } else if (week.anyRejected) {
    success_label = 'false';
    confidence = 62;
    if (quality?.is_false_positive_match) confidence = Math.max(confidence, 72);
  } else if (week.hasFeedback) {
    const anyPositive = [weekFeedbackA, weekFeedbackB].some(
      (fb) => fb?.accepted || (fb?.overallScore != null && fb.overallScore >= 4)
    );
    success_label = anyPositive ? 'partial_success' : 'false';
    confidence = 45;
  } else if (publishedScore >= 68 && quality?.is_hidden_potential_match) {
    success_label = 'partial_success';
    confidence = 40;
  }

  if (!week.hasFeedback) {
    confidence = Math.min(confidence, 38);
  }

  return {
    success_label: normalizeSuccessLabel(success_label),
    confidence: clampPct(confidence),
    signals: {
      weekFeedback: week,
      avgOverallScore: avgScore != null ? Math.round(avgScore * 10) / 10 : null,
      publishedScore: publishedScore != null ? clampPct(publishedScore) : null,
    },
  };
}

module.exports = {
  SUCCESS_LABELS,
  normalizeSuccessLabel,
  scorePairSuccess,
};
