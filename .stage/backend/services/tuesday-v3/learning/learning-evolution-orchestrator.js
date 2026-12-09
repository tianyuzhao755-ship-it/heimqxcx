/**
 * Learning Evolution Orchestrator — AI 持续学习引擎主入口
 * 仅作用于 Tuesday Match V3，与红娘后台隔离
 */

const db = require('../../../db');
const profileUpdater = require('../../../tuesday-ai/learning-profile-updater');
const tuesdayAppearance = require('../../../tuesday-appearance-match');
const confidenceEngine = require('./confidence-engine');
const gapDetector = require('./gap-detector');
const questionGenerator = require('./dynamic-question-generator');
const behaviorPattern = require('./behavior-pattern');
const observedPreference = require('./observed-preference');
const learningWeight = require('./learning-weight');
const { DIMENSION_LABELS } = require('./profile-layers');

const pendingQuestionSets = new Map();

function cacheQuestionSet(memberId, set) {
  pendingQuestionSets.set(String(memberId), {
    ...set,
    cachedAt: Date.now(),
  });
}

function getCachedQuestionSet(memberId) {
  const cached = pendingQuestionSets.get(String(memberId));
  if (!cached) return null;
  if (Date.now() - cached.cachedAt > 30 * 60 * 1000) {
    pendingQuestionSets.delete(String(memberId));
    return null;
  }
  return cached;
}

async function saveLearningVersion(memberId, snapshot, reason) {
  const id = String(memberId || '').trim();
  const versions = await db.listTuesdayV3LearningVersions(id, 1);
  const nextVersion = (versions[0]?.version || 0) + 1;
  await db.insertTuesdayV3LearningVersion(id, {
    version: nextVersion,
    snapshotJson: snapshot,
    changeReason: reason,
  });
  return nextVersion;
}

/**
 * 报名前：Gap Detection + Dynamic Questions
 */
async function preparePreEnrollQuestions(memberId, opts = {}) {
  const id = String(memberId || '').trim();
  const weekKey = String(opts.weekKey || '').slice(0, 16);

  await confidenceEngine.initializeConfidence(id, opts);
  const gaps = await gapDetector.detectGaps(id, { weekKey });

  if (!gaps.needsQuestions) {
    return {
      ok: true,
      needQuestions: false,
      reason: gaps.reason,
      overallConfidence: gaps.overallConfidence,
      gapAnalysis: gaps,
    };
  }

  const questionSet = questionGenerator.generateQuestions(gaps);
  cacheQuestionSet(id, questionSet);

  const labels = (gaps.lowestDimensions || []).map((d) => d.label).join('、');

  return {
    ok: false,
    needQuestions: true,
    needMicroQuestions: true,
    engine: 'learning_evolution_v1',
    overallConfidence: gaps.overallConfidence,
    gapAnalysis: gaps,
    microQuestionSet: {
      questions: questionSet.questions,
      meta: questionSet.meta,
    },
    dynamicQuestionSet: questionSet,
    message: `系统推测您的画像在「${labels}」方面信息不足，补答最多 ${questionSet.questions.length} 道偏好题可让本周匹配更精准（可选，跳过本周不再提示）`,
    microGateHint: `AI 检测到画像缺口：${labels}。回答 ${questionSet.questions.length} 道题可帮助匹配更精准（可选）`,
  };
}

/**
 * 提交动态补题答案
 */
async function submitDynamicAnswers(memberId, answers, opts = {}) {
  const id = String(memberId || '').trim();
  const weekKey = String(opts.weekKey || '').slice(0, 16);
  const cached = getCachedQuestionSet(id);

  const validated = questionGenerator.validateAnswers(
    cached?.questionMeta,
    answers
  );
  if (validated.error) return { error: validated.error };

  for (const ans of validated.answers) {
    await db.insertTuesdayV3QuestionHistory(id, {
      weekKey,
      questionId: ans.questionId,
      dimension: ans.dimension,
      questionText: ans.questionText,
      answerValue: ans.value,
      answerLabel: ans.label,
      triggerReason: 'gap_detection',
      skipped: false,
    });

    await confidenceEngine.bumpDimensionConfidence(id, ans.dimension, 8, 'question_answer');
    await applyAnswerToLearningProfile(id, ans);
  }

  const conf = await confidenceEngine.getProfileConfidence(id);
  await learningWeight.computeLearningMetrics(id);

  await saveLearningVersion(id, {
    type: 'question_answer',
    answers: validated.answers,
    confidence: conf,
  }, 'dynamic_question_answer');

  pendingQuestionSets.delete(id);

  return {
    ok: true,
    applied: validated.answers,
    overallConfidence: conf?.overallConfidence,
    needQuestions: conf ? !conf.questionsStopped && conf.overallConfidence < 70 : false,
  };
}

async function applyAnswerToLearningProfile(memberId, ans) {
  const microLike = [{
    questionId: ans.questionId,
    dimension: mapDimensionToLegacy(ans.dimension),
    optionId: ans.optionId,
    value: ans.value,
    label: ans.label,
  }].filter((a) => a.dimension);

  if (microLike.length) {
    await profileUpdater.applyMicroAnswers(memberId, microLike);
  }

  if (ans.dimension === 'appearance' && ans.value !== 'flexible') {
    const row = await db.getUserLearningProfile(memberId);
    const profile = profileUpdater.mergeProfile(row?.profileJson);
    profile.meta = profile.meta || {};
    profile.meta.appearancePrefHint = ans.value;
    await db.upsertUserLearningProfile(memberId, { profileJson: profile });
  }

  const row = await db.getUserLearningProfile(memberId);
  const profile = profileUpdater.mergeProfile(row?.profileJson);
  if (!profile.meta.evolutionDimensions) profile.meta.evolutionDimensions = {};
  profile.meta.evolutionDimensions[ans.dimension] = {
    value: ans.value,
    label: ans.label,
    at: new Date().toISOString(),
  };
  profile.meta.source = 'learning_evolution_v1';
  await db.upsertUserLearningProfile(memberId, { profileJson: profile });
}

function mapDimensionToLegacy(dim) {
  const map = {
    communication: 'communication',
    emotion: 'emotional',
    pace: 'pace',
    values: 'attraction',
  };
  return map[dim] || null;
}

/**
 * 用户跳过补题
 */
async function skipQuestions(memberId, weekKey) {
  const id = String(memberId || '').trim();
  await confidenceEngine.markSkippedWeek(id, weekKey);
  pendingQuestionSets.delete(id);
  return { ok: true, skipped: true, weekKey };
}

/**
 * 反馈后学习闭环
 */
async function onFeedback(event = {}) {
  const memberId = String(event.memberId || '').trim();
  const partnerId = String(event.partnerId || '').trim();
  const weekKey = String(event.weekKey || '').slice(0, 16);
  const feedback = event.feedback || {};

  if (!memberId) return { ok: false, error: 'missing_member' };

  let partnerAppearanceType = '';
  if (partnerId) {
    const partner = await db.findMemberById(partnerId).catch(() => null);
    if (partner) {
      partnerAppearanceType = tuesdayAppearance.resolveCandidateAppearanceType(partner);
    }
  }

  const [behaviorResult, observedResult] = await Promise.all([
    behaviorPattern.learnFromFeedback(memberId, feedback, {
      partnerId,
      weekKey,
      partnerAppearanceType,
    }),
    observedPreference.refreshObservedPreference(memberId),
  ]);

  await confidenceEngine.applyConfidenceEvent(memberId, {
    type: feedback.continue_interest === false ? 'date_fail' : 'feedback',
    dimensions: ['emotion', 'pace', 'communication'],
  });

  const metrics = await learningWeight.computeLearningMetrics(memberId);

  const version = await saveLearningVersion(memberId, {
    type: 'feedback',
    behaviorResult,
    observedResult,
    metrics,
  }, 'date_feedback');

  const gaps = await gapDetector.detectGaps(memberId, { weekKey });
  let postFeedbackQuestions = null;
  if (gaps.needsQuestions) {
    const questionSet = questionGenerator.generateQuestions(gaps);
    cacheQuestionSet(memberId, questionSet);
    postFeedbackQuestions = {
      needMicroQuestions: true,
      microQuestionSet: { questions: questionSet.questions, meta: questionSet.meta },
      message: '回答 1-3 道简短偏好题，下周匹配会更懂您',
    };
  }

  return {
    ok: true,
    memberId,
    weekKey,
    behaviorResult,
    observedResult,
    metrics,
    version,
    microQuestions: postFeedbackQuestions,
  };
}

async function onConsent(event = {}) {
  const memberId = String(event.memberId || '').trim();
  if (!memberId) return { ok: false };
  await behaviorPattern.learnFromConsent(
    memberId,
    event.decision,
    event.partnerId,
    event.weekKey
  );
  await observedPreference.refreshObservedPreference(memberId);
  return { ok: true, memberId };
}

async function onEnroll(memberId, weekKey) {
  const id = String(memberId || '').trim();
  await confidenceEngine.applyConfidenceEvent(id, { type: 'enroll' });
  await confidenceEngine.initializeConfidence(id);
  return { ok: true, memberId: id };
}

/**
 * 加载成员完整学习上下文（供 AI Match Score 使用）
 */
async function loadLearningContext(memberId) {
  const id = String(memberId || '').trim();
  const [
    confidence,
    observed,
    patterns,
    learningMetrics,
    questionHistory,
  ] = await Promise.all([
    confidenceEngine.getProfileConfidence(id),
    observedPreference.getObservedPreference(id),
    db.listTuesdayV3BehaviorPatterns(id, null, 30).catch(() => []),
    learningWeight.getLearningWeight(id),
    db.listTuesdayV3QuestionHistory(id, 5).catch(() => []),
  ]);

  if (!observed) {
    await observedPreference.refreshObservedPreference(id);
  }

  const refreshedObserved = await observedPreference.getObservedPreference(id);

  return {
    confidence,
    observedPreference: refreshedObserved,
    behaviorPatterns: patterns,
    learningMetrics: learningMetrics.metrics,
    learningWeight: learningMetrics.learningWeight,
    recentQuestions: questionHistory,
  };
}

/**
 * 获取成员学习 Dashboard 数据
 */
async function getMemberLearningSummary(memberId) {
  const id = String(memberId || '').trim();
  const member = await db.findMemberById(id);
  const ctx = await loadLearningContext(id);
  const behavior = await behaviorPattern.getBehaviorSummary(id);
  const versions = await db.listTuesdayV3LearningVersions(id, 10);
  const questions = await db.listTuesdayV3QuestionHistory(id, 15);

  const layer1 = {
    personality: member?.assessment?.meiqiuType || member?.assessment?.dimensions?.personality,
    attachment: member?.assessment?.dimensions?.attachment,
    values: member?.values,
    aiProfile: await db.getUserAiProfile(id).catch(() => null),
  };

  const learningRow = await db.getUserLearningProfile(id);
  const layer2 = {
    preferenceWeights: learningRow?.profileJson?.preference_weights,
    rejectSignals: learningRow?.profileJson?.reject_signals,
    successSignals: learningRow?.profileJson?.success_signals,
    evolutionDimensions: learningRow?.profileJson?.meta?.evolutionDimensions,
  };

  return {
    memberId: id,
    memberName: member?.profile?.name || id,
    layers: {
      static: layer1,
      dynamic: layer2,
      behavior: behavior,
      confidence: ctx.confidence,
    },
    observedVsDeclared: {
      declared: ctx.observedPreference?.declared || {},
      observed: ctx.observedPreference?.observed || {},
      declaredWeight: ctx.observedPreference?.declaredWeight,
      observedWeight: ctx.observedPreference?.observedWeight,
      divergenceNotes: ctx.observedPreference?.divergenceNotes || [],
    },
    learningMetrics: ctx.learningMetrics,
    learningTimeline: versions.map((v) => ({
      version: v.version,
      reason: v.change_reason || v.changeReason,
      at: v.created_at || v.createdAt,
      snapshot: v.snapshot_json || v.snapshotJson,
    })),
    recentQuestions: questions,
    recentLearning: versions.slice(0, 3).map((v) => ({
      version: v.version,
      reason: v.change_reason || v.changeReason,
      at: v.created_at || v.createdAt,
    })),
  };
}

module.exports = {
  preparePreEnrollQuestions,
  submitDynamicAnswers,
  skipQuestions,
  onFeedback,
  onConsent,
  onEnroll,
  loadLearningContext,
  getMemberLearningSummary,
  saveLearningVersion,
};
