/**
 * 周二报名前 — Profile Completeness + Micro-Question / Learning Evolution 门禁
 * 不修改 rule engine；仅在报名前采集 learning profile。
 */

const completenessService = require('../tuesday-ai/profile-completeness-service');
const microEngine = require('../tuesday-ai/micro-question-injection-engine');
const profileUpdater = require('../tuesday-ai/learning-profile-updater');
const db = require('../db');
const enrollmentEvolution = require('./tuesday-v3/tuesday-enrollment-evolution.service');

const MICRO_DIMENSION_LABELS = {
  communication: '沟通相处',
  emotional: '情感反馈',
  attraction: '吸引偏好',
  pace: '关系节奏',
};

function buildMicroGateHint(questions = []) {
  const dims = [...new Set(questions.map((q) => q.dimension).filter(Boolean))];
  if (!dims.length) {
    return '系统推测您的匹配画像还可补充少量偏好信息，答题后匹配会更精准（可选，不影响报名）';
  }
  const labels = dims.map((d) => MICRO_DIMENSION_LABELS[d] || d).join('、');
  return `系统推测您的画像在「${labels}」方面信息不足，补答 ${questions.length} 道偏好题可让本周匹配更精准（可选，不影响报名）`;
}

async function buildMicroPreview(memberId, opts = {}) {
  const member = opts.member || await db.findMemberById(memberId);
  if (!member) return { error: '会员不存在' };

  const completeness = await completenessService.calculateProfileCompleteness(memberId, {
    member,
    weekKey: opts.weekKey,
  });
  const learningRow = await db.getUserLearningProfile(memberId);
  const answeredDims = learningRow?.profileJson?.meta?.answeredDimensions || [];
  const microGaps = completenessService.getMicroQuestionGaps(answeredDims);
  const microQuestionSet = microEngine.generateMicroQuestions({
    missingDimensions: microGaps,
    answeredDimensions: answeredDims,
  });
  const questions = microQuestionSet.questions || [];
  const missingMicroDimensions = questions.map((q) => ({
    key: completenessService.MICRO_DIM_TO_KEY[q.dimension] || q.dimension,
    dimension: q.dimension,
    label: MICRO_DIMENSION_LABELS[q.dimension] || q.dimension,
  }));

  return {
    ok: true,
    profileCompleteness: completeness,
    needMicroQuestions: questions.length > 0,
    microQuestionSet,
    missingMicroDimensions,
    microGateHint: buildMicroGateHint(questions),
    message: buildMicroGateHint(questions),
  };
}

function isEnabled() {
  const raw = process.env.TUESDAY_MICRO_QUESTIONS_ENABLED;
  if (raw == null || raw === '') return true;
  const flag = String(raw).trim().toLowerCase();
  return flag !== 'false' && flag !== '0';
}

/**
 * 报名前检查：不足则返回补题集；已提交 microAnswers 则先写入再复检
 */
async function runPreEnrollUncertaintyCheck(member, opts = {}) {
  if (enrollmentEvolution.isEvolutionEnabled()) {
    return enrollmentEvolution.runPreEnrollEvolutionCheck(member, opts);
  }

  if (!isEnabled() || opts.skipMicroQuestions) {
    return { ok: true, skipped: true, reason: 'micro_questions_disabled' };
  }

  const memberId = member?.memberId;
  if (!memberId) return { ok: false, error: 'member_not_found' };

  if (Array.isArray(opts.microAnswers) && opts.microAnswers.length) {
    const validated = microEngine.validateMicroAnswers(opts.microAnswers);
    if (validated.error) return { ok: false, error: validated.error };
    await profileUpdater.applyMicroAnswers(memberId, validated.answers);
  }

  const learningRow = await db.getUserLearningProfile(memberId);
  const completeness = await completenessService.calculateProfileCompleteness(memberId, {
    member,
    weekKey: opts.weekKey,
  });
  const answeredThisSession = Array.isArray(opts.microAnswers) && opts.microAnswers.length > 0;
  const preview = await buildMicroPreview(memberId, { member, weekKey: opts.weekKey });

  if (preview.needMicroQuestions && !answeredThisSession) {
    return {
      ok: false,
      needMicroQuestions: true,
      profileCompleteness: preview.profileCompleteness,
      microQuestionSet: preview.microQuestionSet,
      missingMicroDimensions: preview.missingMicroDimensions,
      microGateHint: preview.microGateHint,
      message: preview.message,
    };
  }

  await db.upsertUserLearningProfile(memberId, {
    profileJson: learningRow?.profileJson || profileUpdater.defaultProfile(),
    completenessScore: completeness.score,
    confidenceLevel: completeness.confidenceLevel,
    microAnswerCount: learningRow?.profileJson?.answer_history?.length || 0,
  });

  return {
    ok: true,
    profileCompleteness: completeness,
    microQuestionsSatisfied: true,
  };
}

/**
 * GET 预览补题（未报名）
 */
async function getMicroQuestionPreview(memberId, opts = {}) {
  if (enrollmentEvolution.isEvolutionEnabled()) {
    return enrollmentEvolution.getEvolutionQuestionPreview(memberId, opts);
  }
  return buildMicroPreview(memberId, opts);
}

/**
 * 单独提交补题（不写 enrollment）
 */
async function submitMicroAnswersOnly(memberId, answers) {
  if (enrollmentEvolution.isEvolutionEnabled()) {
    return enrollmentEvolution.submitEvolutionAnswers(memberId, answers);
  }

  const validated = microEngine.validateMicroAnswers(answers);
  if (validated.error) return { error: validated.error };
  const applied = await profileUpdater.applyMicroAnswers(memberId, validated.answers);
  const completeness = await completenessService.calculateProfileCompleteness(memberId);
  const answeredDims = applied.profile?.meta?.answeredDimensions || [];
  const preview = await buildMicroPreview(memberId, { member: await db.findMemberById(memberId) });
  await db.upsertUserLearningProfile(memberId, {
    profileJson: applied.profile,
    completenessScore: completeness.score,
    confidenceLevel: completeness.confidenceLevel,
    microAnswerCount: applied.profile.answer_history?.length || 0,
  });
  return {
    ok: true,
    applied,
    profileCompleteness: completeness,
    needMicroQuestions: preview.needMicroQuestions,
    missingMicroDimensions: preview.missingMicroDimensions,
    microGateHint: preview.microGateHint,
  };
}

module.exports = {
  isEnabled,
  runPreEnrollUncertaintyCheck,
  getMicroQuestionPreview,
  submitMicroAnswersOnly,
};
