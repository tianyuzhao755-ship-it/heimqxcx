/**
 * Tuesday 报名 — Learning Evolution 门禁（V3 专用）
 * 与 legacy micro-question 流程并行，由 feature flag 切换
 */

const flags = require('./feature-flags-v3');
const evolution = require('./learning/learning-evolution-orchestrator');
const completenessService = require('../../tuesday-ai/profile-completeness-service');
const db = require('../../db');

async function runPreEnrollEvolutionCheck(member, opts = {}) {
  const memberId = member?.memberId;
  if (!memberId) return { ok: false, error: 'member_not_found' };

  const weekKey = String(opts.weekKey || '').slice(0, 16);

  if (opts.skipMicroQuestions || opts.skipQuestions) {
    if (opts.skipQuestions) {
      await evolution.skipQuestions(memberId, weekKey);
    }
    return { ok: true, skipped: true, reason: 'user_skip' };
  }

  if (Array.isArray(opts.microAnswers) && opts.microAnswers.length) {
    const submitted = await evolution.submitDynamicAnswers(memberId, opts.microAnswers, { weekKey });
    if (submitted.error) return { ok: false, error: submitted.error };
  }

  const preview = await evolution.preparePreEnrollQuestions(memberId, { member, weekKey });

  if (preview.needQuestions && !(Array.isArray(opts.microAnswers) && opts.microAnswers.length)) {
    return {
      ok: false,
      needMicroQuestions: true,
      needQuestions: true,
      engine: 'learning_evolution_v1',
      profileCompleteness: {
        score: (preview.overallConfidence || 50) / 100,
        confidenceLevel: preview.overallConfidence >= 70 ? 'high' : preview.overallConfidence >= 50 ? 'medium' : 'low',
        missingDimensions: (preview.gapAnalysis?.lowestDimensions || []).map((d) => d.dimension),
      },
      microQuestionSet: preview.microQuestionSet,
      dynamicQuestionSet: preview.dynamicQuestionSet,
      gapAnalysis: preview.gapAnalysis,
      microGateHint: preview.microGateHint,
      message: preview.message,
    };
  }

  await evolution.onEnroll(memberId, weekKey);

  const completeness = await completenessService.calculateProfileCompleteness(memberId, { member, weekKey });
  const learningRow = await db.getUserLearningProfile(memberId);

  await db.upsertUserLearningProfile(memberId, {
    profileJson: learningRow?.profileJson || {},
    completenessScore: completeness.score,
    confidenceLevel: preview.overallConfidence >= 70 ? 'high' : preview.overallConfidence >= 50 ? 'medium' : 'low',
    microAnswerCount: learningRow?.profileJson?.answer_history?.length || 0,
  });

  return {
    ok: true,
    engine: 'learning_evolution_v1',
    overallConfidence: preview.overallConfidence,
    profileCompleteness: completeness,
    microQuestionsSatisfied: true,
  };
}

async function getEvolutionQuestionPreview(memberId, opts = {}) {
  const member = opts.member || await db.findMemberById(memberId);
  if (!member) return { error: '会员不存在' };

  const preview = await evolution.preparePreEnrollQuestions(memberId, {
    member,
    weekKey: opts.weekKey,
  });

  return {
    ok: true,
    engine: 'learning_evolution_v1',
    needMicroQuestions: preview.needQuestions,
    needQuestions: preview.needQuestions,
    overallConfidence: preview.overallConfidence,
    gapAnalysis: preview.gapAnalysis,
    microQuestionSet: preview.microQuestionSet,
    dynamicQuestionSet: preview.dynamicQuestionSet,
    microGateHint: preview.microGateHint,
    message: preview.message || preview.microGateHint,
  };
}

async function submitEvolutionAnswers(memberId, answers, opts = {}) {
  const result = await evolution.submitDynamicAnswers(memberId, answers, opts);
  if (result.error) return { error: result.error };

  const preview = await getEvolutionQuestionPreview(memberId, opts);
  return {
    ok: true,
    applied: result.applied,
    overallConfidence: result.overallConfidence,
    needMicroQuestions: preview.needMicroQuestions,
    needQuestions: preview.needQuestions,
    microGateHint: preview.microGateHint,
    gapAnalysis: preview.gapAnalysis,
  };
}

function isEvolutionEnabled() {
  return flags.isLearningEvolutionEnabled();
}

module.exports = {
  isEvolutionEnabled,
  runPreEnrollEvolutionCheck,
  getEvolutionQuestionPreview,
  submitEvolutionAnswers,
};
