/**
 * Learning Weight — 动态调整 Learning 在匹配评分中的权重
 */

const db = require('../../../db');

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

async function computeLearningMetrics(memberId) {
  const id = String(memberId || '').trim();
  const [
    patterns,
    questionHistory,
    feedbacks,
    memories,
    existingVector,
  ] = await Promise.all([
    db.listTuesdayV3BehaviorPatterns(id, null, 50).catch(() => []),
    db.listTuesdayV3QuestionHistory(id, 10).catch(() => []),
    db.listTuesdayMatchFeedbacksForMember(id, 20).catch(() => []),
    db.listActiveUserMemory(id, 25, 'tuesday').catch(() => []),
    db.getTuesdayV3LearningVector(id).catch(() => null),
  ]);

  const learningSignalCount = patterns.length + questionHistory.length + feedbacks.length + memories.length;

  const patternWeights = patterns.reduce((s, p) => s + (Number(p.weight) || 1), 0);
  const learningStrength = clamp(patternWeights / Math.max(patterns.length, 1) / 3, 0, 1);

  const answeredQuestions = questionHistory.filter((q) => !q.skipped).length;
  const learningQuality = clamp(
    (answeredQuestions * 0.15 + feedbacks.length * 0.1 + patterns.length * 0.05),
    0,
    1
  );

  let feedbackReliability = 0.3;
  if (feedbacks.length >= 3) feedbackReliability += 0.25;
  if (feedbacks.length >= 5) feedbackReliability += 0.15;
  const withScore = feedbacks.filter((f) => f.overallScore != null || f.overall_score != null);
  if (withScore.length >= 2) feedbackReliability += 0.2;
  feedbackReliability = clamp(feedbackReliability, 0, 1);

  let behaviorConsistency = 0.5;
  if (feedbacks.length >= 2) {
    const continues = feedbacks.slice(0, 5).map((f) => !!f.continueInterest);
    const flips = continues.filter((c, i) => i > 0 && c !== continues[i - 1]).length;
    behaviorConsistency = clamp(1 - flips * 0.15, 0.3, 1);
  }

  const confidenceRow = await db.getTuesdayV3ProfileConfidence(id).catch(() => null);
  const confidenceScore = confidenceRow
    ? (Number(confidenceRow.overall_confidence) || 50) / 100
    : 0.5;

  const learningWeight = clamp(
    0.12
    + learningSignalCount * 0.015
    + learningStrength * 0.08
    + learningQuality * 0.06
    + feedbackReliability * 0.05
    + behaviorConsistency * 0.04
    + confidenceScore * 0.05,
    0.12,
    0.35
  );

  const vectorJson = {
    signal_sources: {
      patterns: patterns.length,
      questions: questionHistory.length,
      feedbacks: feedbacks.length,
      memories: memories.length,
    },
    top_positive: patterns
      .filter((p) => (p.pattern_kind || p.patternKind) === 'positive')
      .slice(0, 5)
      .map((p) => p.trait_label || p.traitLabel),
    top_negative: patterns
      .filter((p) => (p.pattern_kind || p.patternKind) === 'negative')
      .slice(0, 5)
      .map((p) => p.trait_label || p.traitLabel),
  };

  await db.upsertTuesdayV3LearningVector(id, {
    vectorJson,
    learningSignalCount,
    learningStrength,
    learningQuality,
    feedbackReliability,
    behaviorConsistency,
    confidenceScore,
    learningWeight,
  });

  return {
    memberId: id,
    learningSignalCount,
    learningStrength,
    learningQuality,
    feedbackReliability,
    behaviorConsistency,
    confidenceScore,
    learningWeight,
    vectorJson,
  };
}

async function getLearningWeight(memberId) {
  const id = String(memberId || '').trim();
  const row = await db.getTuesdayV3LearningVector(id);
  if (row) {
    return {
      learningWeight: row.learning_weight ?? row.learningWeight ?? 0.2,
      metrics: row,
    };
  }
  const computed = await computeLearningMetrics(id);
  return {
    learningWeight: computed.learningWeight,
    metrics: computed,
  };
}

module.exports = {
  computeLearningMetrics,
  getLearningWeight,
};
