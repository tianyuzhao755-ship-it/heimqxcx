/**
 * Learning Engine V3 — 反馈 → Memory / Vector / Pattern / Portrait Delta
 * + Learning Evolution Engine（Profile Confidence Driven Learning）
 */

const db = require('../../db');
const memoryWriter = require('./memory-writer-v3');
const portraitSync = require('./portrait-sync-v3');
const preferenceVector = require('../../tuesday-ai/preference-vector-service');
const profileUpdater = require('../../tuesday-ai/learning-profile-updater');
const microEngine = require('../../tuesday-ai/micro-question-injection-engine');
const feedbackLoop = require('../../tuesday-ai/tuesday-ai-feedback-loop');
const outcomeTracker = require('../../tuesday-ai/tuesday-ai-outcome-tracker');
const learningEngine = require('../../tuesday-ai/v2.2/tuesday-ai-match-learning-engine');
const flags = require('./feature-flags-v3');
const evolution = require('./learning/learning-evolution-orchestrator');

function extractPatternCodes(feedback) {
  const patterns = [];
  const score = Number(feedback.overall_score ?? feedback.overallScore) || 0;
  if (score >= 4) patterns.push({ type: 'success', code: 'high_satisfaction' });
  if (score <= 2) patterns.push({ type: 'failure', code: 'low_satisfaction' });
  if (feedback.continue_interest === false || feedback.continueInterest === false) {
    patterns.push({ type: 'failure', code: 'no_continue' });
  }
  if (feedback.concern_points || feedback.concernPoints) {
    patterns.push({ type: 'failure', code: 'has_concerns' });
  }
  if (feedback.interested_points || feedback.interestedPoints) {
    patterns.push({ type: 'success', code: 'has_interests' });
  }
  return patterns;
}

async function persistPatterns(memberId, weekKey, partnerId, feedback) {
  const codes = extractPatternCodes(feedback);
  for (const p of codes) {
    await db.upsertTuesdayV3Pattern({
      memberId,
      patternType: p.type,
      patternCode: p.code,
      patternJson: { partnerId, weekKey, feedbackSummary: p.code },
      weight: p.type === 'success' ? 1.2 : 1,
      sourceWeekKey: weekKey,
    });
  }
}

/**
 * 反馈后可选 1-3 道补题（Learning Evolution 或 legacy micro-questions）
 */
async function buildPostFeedbackMicroQuestions(memberId, weekKey) {
  if (flags.isLearningEvolutionEnabled()) {
    const gapDetector = require('./learning/gap-detector');
    const questionGenerator = require('./learning/dynamic-question-generator');
    const gapResult = await gapDetector.detectGaps(memberId, { weekKey });
    if (!gapResult.needsQuestions) return null;
    const set = questionGenerator.generateQuestions(gapResult);
    if (!set?.questions?.length) return null;
    return {
      needMicroQuestions: true,
      engine: 'learning_evolution_v1',
      microQuestionSet: set,
      message: '回答 1-3 道简短偏好题，下周匹配会更懂您',
    };
  }

  const row = await db.getUserLearningProfile(memberId);
  const profile = profileUpdater.mergeProfile(row?.profileJson);
  const missing = profile.meta?.answeredDimensions?.length
    ? []
    : ['communication', 'emotional', 'values'];
  const set = microEngine.generateMicroQuestions({
    missingDimensions: missing.length ? missing : ['communication'],
    answeredDimensions: profile.meta?.answeredDimensions || [],
    limit: 3,
  });
  if (!set?.questions?.length) return null;
  return {
    needMicroQuestions: true,
    microQuestionSet: set,
    message: '回答 1-3 道简短偏好题，下周匹配会更懂您',
  };
}

/**
 * @param {object} event
 * @param {string} event.memberId
 * @param {string} event.partnerId
 * @param {string} event.weekKey
 * @param {object} event.feedback
 * @param {object} [event.resultRow]
 */
async function onDateFeedback(event = {}) {
  const memberId = String(event.memberId || '').trim();
  const partnerId = String(event.partnerId || '').trim();
  const weekKey = String(event.weekKey || '').slice(0, 16);
  const feedback = event.feedback || {};

  if (!memberId || !weekKey) return { ok: false, error: 'missing_context' };

  const memories = memoryWriter.buildFeedbackMemories(feedback, partnerId);
  await memoryWriter.appendMemories(memberId, memories);
  await persistPatterns(memberId, weekKey, partnerId, feedback);
  await portraitSync.applyFeedbackDelta(memberId, feedback);

  await preferenceVector.ingestAndConverge(memberId, {
    kind: 'feedback',
    feedback,
    weekKey,
    partnerId,
  }).catch((err) => {
    console.warn('[learning-v3] preference vector failed:', err.message);
  });

  if (event.resultRow) {
    await outcomeTracker.trackAIOutcome({
      memberId,
      partnerId,
      weekKey,
      feedback,
      resultRow: event.resultRow,
    }).catch(() => {});
  }

  feedbackLoop.triggerFeedbackLoopAsync({
    memberId,
    partnerId,
    weekKey,
    feedback,
    recalcTrigger: 'feedback_v3',
  });

  let evolutionResult = null;
  if (flags.isLearningEvolutionEnabled()) {
    evolutionResult = await evolution.onFeedback({
      memberId,
      partnerId,
      weekKey,
      feedback,
    }).catch((err) => {
      console.warn('[learning-v3] evolution feedback failed:', err.message);
      return null;
    });
  }

  const microQuestions = evolutionResult?.microQuestions
    || await buildPostFeedbackMicroQuestions(memberId, weekKey);

  return {
    ok: true,
    memberId,
    weekKey,
    memoriesWritten: memories.length,
    evolutionResult,
    microQuestions,
  };
}

async function onConsentDecision(event = {}) {
  const { memberId, partnerId, weekKey, decision } = event;
  if (!memberId) return { ok: false };
  if (decision === 'reject') {
    await memoryWriter.appendMemories(memberId, [{
      memoryType: 'tuesday_reject',
      content: '意向阶段拒绝匹配',
      evidence: `consent_reject:${partnerId || ''}`,
      confidence: '高',
    }]);
  }
  if (flags.isLearningEvolutionEnabled()) {
    await evolution.onConsent(event).catch(() => {});
  }
  return { ok: true, memberId, weekKey };
}

async function runPostMatchLearningBatch(weekKey, ctx = {}) {
  return learningEngine.runLearningBatch(weekKey, ctx);
}

module.exports = {
  onDateFeedback,
  onConsentDecision,
  runPostMatchLearningBatch,
  buildPostFeedbackMicroQuestions,
};
