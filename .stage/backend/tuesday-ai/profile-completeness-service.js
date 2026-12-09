/**
 * Profile Completeness — 匹配前画像稳定度评估（0~1，无 LLM）
 * 不参与 rule engine / score / pairing。
 */

const db = require('../db');
const { QUESTIONS } = require('../assessment');
const members = require('../members');
const feedbackLoop = require('../tuesday-ai/tuesday-ai-feedback-loop');

const BASIC_PROFILE_KEYS = [
  'name', 'gender', 'birthYear', 'city', 'education', 'occupation',
  'workPace', 'careerLovePriority', 'nearTermFocus',
];

const BASIC_VALUE_KEYS = [
  'personalityTags', 'personalityDesc', 'feelsLovedDesc', 'feelsInsecureDesc', 'hobbies',
  'loveExperience', 'sincerityStyle', 'idealRelationship', 'communicationPace',
];

function clamp01(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return 0;
  return Math.max(0, Math.min(1, x));
}

function confidenceFromScore(score) {
  if (score >= 0.75) return 'high';
  if (score >= 0.5) return 'medium';
  return 'low';
}

function fieldFilled(v) {
  if (v == null || v === '') return false;
  if (Array.isArray(v) && !v.length) return false;
  return true;
}

function scoreBasicProfile(member) {
  const p = member?.profile || {};
  const values = member?.values || {};
  let points = 0;
  let max = 0;

  max += 0.35;
  const answers = member?.assessment?.answers || {};
  const answered = Object.keys(answers).length;
  const need = Math.ceil(QUESTIONS.length * 0.8);
  points += 0.35 * clamp01(answered / Math.max(need, 1));

  max += 0.25;
  if (members.normalizeProfileReviewStatus(member?.meta?.profileReviewStatus) === 'approved') {
    points += 0.25;
  }

  max += 0.4;
  let tagHits = 0;
  for (const key of BASIC_PROFILE_KEYS) {
    if (fieldFilled(p[key])) tagHits += 1;
  }
  for (const key of BASIC_VALUE_KEYS) {
    if (fieldFilled(values[key])) tagHits += 1;
  }
  const totalKeys = BASIC_PROFILE_KEYS.length + BASIC_VALUE_KEYS.length;
  points += 0.4 * clamp01(tagHits / totalKeys);

  return clamp01(points / max);
}

async function scoreBehaviorData(memberId) {
  const feedbacks = await db.listTuesdayMatchFeedbacksForMember(memberId, 20);
  let points = 0;

  if (feedbacks.length >= 1) points += 0.35;
  if (feedbacks.length >= 3) points += 0.15;

  const hasConsent = feedbacks.some((f) => f.decision === 'accept' || f.decision === 'reject');
  if (hasConsent) points += 0.2;

  const hasDateFeedback = feedbacks.some((f) => f.overallScore != null);
  if (hasDateFeedback) points += 0.2;

  const hasNoShow = feedbacks.some((f) => f.arrivalStatus === 'no_show' || f.arrival_status === 'no_show');
  if (hasNoShow) points += 0.1;

  return clamp01(points);
}

async function scorePreferenceStability(memberId, currentWeekKey, learningRow) {
  const profile = learningRow?.profileJson || {};
  let points = 0;

  if (profile.confidence >= 0.7) points += 0.35;
  else if (profile.confidence >= 0.45) points += 0.2;
  else if (profile.answer_history?.length >= 2) points += 0.15;

  const rejectCount = Object.keys(profile.reject_signals || {}).length;
  const successCount = Object.keys(profile.success_signals || {}).length;
  if (successCount >= 1) points += 0.2;
  if (rejectCount >= 1 && rejectCount <= 5) points += 0.15;

  const prior = await feedbackLoop.loadPriorLearningForMember(memberId, currentWeekKey, 6);
  if (prior.some((p) => (p.success_pattern || []).length)) points += 0.15;
  if (prior.some((p) => p.success_label === 'true')) points += 0.15;

  const uncertainty = profile.uncertainty_flags || [];
  if (!uncertainty.length) points += 0.1;

  return clamp01(points);
}

async function scoreRecentDrift(memberId) {
  const feedbacks = await db.listTuesdayMatchFeedbacksForMember(memberId, 6);
  const recent = feedbacks.slice(0, 3);
  if (recent.length < 2) return 0.65;

  const decisions = recent.map((f) => f.decision).filter(Boolean);
  const continues = recent.map((f) => !!f.continueInterest);
  const scores = recent.map((f) => f.overallScore).filter((s) => s != null);

  let driftPenalty = 0;
  const uniqueDecisions = new Set(decisions);
  if (uniqueDecisions.size > 1 && decisions.length >= 2) driftPenalty += 0.25;

  if (continues.length >= 2) {
    const flip = continues.some((c, i) => i > 0 && c !== continues[i - 1]);
    if (flip) driftPenalty += 0.2;
  }

  if (scores.length >= 2) {
    const spread = Math.max(...scores) - Math.min(...scores);
    if (spread >= 3) driftPenalty += 0.15;
  }

  const learning = await db.getUserLearningProfile(memberId);
  const flags = learning?.profileJson?.uncertainty_flags || [];
  if (flags.includes('contradiction_detected')) driftPenalty += 0.2;

  return clamp01(1 - driftPenalty);
}

/**
 * @param {string} memberId
 * @param {object} [opts]
 * @param {object} [opts.member]
 * @param {string} [opts.weekKey]
 * @returns {Promise<{ score: number, missingDimensions: string[], confidenceLevel: 'low'|'medium'|'high', breakdown: object }>}
 */
async function calculateProfileCompleteness(memberId, opts = {}) {
  const id = String(memberId || '').trim();
  const member = opts.member || await db.findMemberById(id);
  if (!member) {
    return {
      score: 0,
      missingDimensions: ['member_not_found'],
      confidenceLevel: 'low',
      breakdown: {},
    };
  }

  const learningRow = await db.getUserLearningProfile(id);
  const weekKey = opts.weekKey || '';

  const basic = scoreBasicProfile(member);
  const behavior = await scoreBehaviorData(id);
  const stability = await scorePreferenceStability(id, weekKey, learningRow);
  const drift = await scoreRecentDrift(id);

  const score = clamp01(basic * 0.4 + behavior * 0.3 + stability * 0.2 + drift * 0.1);
  const confidenceLevel = confidenceFromScore(score);

  const missingDimensions = [];
  if (basic < 0.7) missingDimensions.push('basic_profile');
  if (behavior < 0.5) missingDimensions.push('behavior_data');
  if (stability < 0.5) missingDimensions.push('preference_stability');
  if (drift < 0.6) missingDimensions.push('recent_drift');

  const answeredDims = learningRow?.profileJson?.meta?.answeredDimensions || [];
  if (!answeredDims.includes('communication')) missingDimensions.push('micro_communication');
  if (!answeredDims.includes('emotional')) missingDimensions.push('micro_emotional');
  if (!answeredDims.includes('attraction')) missingDimensions.push('micro_attraction');
  if (!answeredDims.includes('pace')) missingDimensions.push('micro_pace');

  return {
    score: Math.round(score * 1000) / 1000,
    missingDimensions: [...new Set(missingDimensions)],
    confidenceLevel,
    breakdown: {
      basic: Math.round(basic * 1000) / 1000,
      behavior: Math.round(behavior * 1000) / 1000,
      stability: Math.round(stability * 1000) / 1000,
      drift: Math.round(drift * 1000) / 1000,
    },
  };
}

const MICRO_DIM_KEYS = ['micro_communication', 'micro_emotional', 'micro_attraction', 'micro_pace'];

const MICRO_DIM_TO_KEY = {
  communication: 'micro_communication',
  emotional: 'micro_emotional',
  attraction: 'micro_attraction',
  pace: 'micro_pace',
};

/** 学习画像中尚未采集的微题维度（仅这 4 项可通过微题补齐） */
function getMicroQuestionGaps(answeredDimensions = []) {
  const answered = new Set(answeredDimensions || []);
  return MICRO_DIM_KEYS.filter((key) => {
    const dim = key.replace(/^micro_/, '');
    return !answered.has(dim);
  });
}

function shouldTriggerMicroQuestions(completeness, answeredDimensions = []) {
  if (!completeness) return false;
  return getMicroQuestionGaps(answeredDimensions).length > 0;
}

module.exports = {
  calculateProfileCompleteness,
  shouldTriggerMicroQuestions,
  getMicroQuestionGaps,
  MICRO_DIM_TO_KEY,
  confidenceFromScore,
};
