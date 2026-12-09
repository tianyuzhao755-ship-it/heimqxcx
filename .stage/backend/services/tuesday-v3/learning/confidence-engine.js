/**
 * Confidence Engine — 为每个画像维度维护 confidence
 * 补题 / 反馈 / 派对 / 报名 / Memory / 行为 均触发更新
 */

const db = require('../../../db');
const {
  DIMENSION_KEYS,
  defaultDimensions,
  clampConfidence,
  CONFIDENCE_TRIGGER_THRESHOLD,
  CONFIDENCE_STOP_THRESHOLD,
} = require('./profile-layers');

const CONFIDENCE_DELTA = {
  question_answer: 8,
  feedback: 5,
  date_success: 6,
  date_fail: 4,
  enroll: 2,
  memory: 3,
  behavior: 4,
  micro_legacy: 6,
};

function computeOverallConfidence(dimensions = {}) {
  const keys = DIMENSION_KEYS;
  if (!keys.length) return 50;
  const sum = keys.reduce((s, k) => s + clampConfidence(dimensions[k] ?? 50), 0);
  return clampConfidence(sum / keys.length);
}

function rowToConfidence(row) {
  if (!row) return null;
  return {
    memberId: row.member_id,
    dimensions: row.dimensions || {},
    overallConfidence: row.overall_confidence,
    triggerThreshold: row.trigger_threshold,
    questionsStopped: row.questions_stopped,
    skipWeekKey: row.skip_week_key || '',
    version: row.version,
    updatedAt: row.updated_at?.toISOString?.() || row.updated_at,
  };
}

async function getProfileConfidence(memberId) {
  const id = String(memberId || '').trim();
  if (!id) return null;
  const row = await db.getTuesdayV3ProfileConfidence(id);
  if (row) return rowToConfidence(row);
  return initializeConfidence(id);
}

async function initializeConfidence(memberId, opts = {}) {
  const id = String(memberId || '').trim();
  const member = opts.member || await db.findMemberById(id);
  const dims = { ...defaultDimensions() };

  if (member?.assessment?.answers) {
    const answered = Object.keys(member.assessment.answers).length;
    const boost = Math.min(25, Math.floor(answered / 3));
    for (const k of DIMENSION_KEYS) {
      dims[k] = clampConfidence(dims[k] + boost * 0.4);
    }
  }

  if (member?.assessment?.dimensions) {
    dims.values = clampConfidence(dims.values + 10);
    dims.emotion = clampConfidence(dims.emotion + 8);
  }

  const appearancePrefs = member?.match?.partnerPrefs?.appearanceTypePrefs;
  if (Array.isArray(appearancePrefs) && appearancePrefs.length) {
    dims.appearance = clampConfidence(dims.appearance + appearancePrefs.length * 6);
  }

  const aiProfile = await db.getUserAiProfile(id).catch(() => null);
  if (aiProfile?.preferenceConfidence) {
    const pc = Number(aiProfile.preferenceConfidence) || 0;
    if (pc > 0) {
      for (const k of DIMENSION_KEYS) {
        dims[k] = clampConfidence(dims[k] + pc * 0.15);
      }
    }
  }

  const overall = computeOverallConfidence(dims);
  const saved = await db.upsertTuesdayV3ProfileConfidence(id, {
    dimensions: dims,
    overallConfidence: overall,
    triggerThreshold: CONFIDENCE_TRIGGER_THRESHOLD,
    questionsStopped: overall >= CONFIDENCE_STOP_THRESHOLD,
    version: 1,
  });

  return rowToConfidence(saved);
}

async function bumpDimensionConfidence(memberId, dimension, delta, reason = '') {
  const id = String(memberId || '').trim();
  const dim = String(dimension || '').trim();
  if (!id || !dim) return null;

  let conf = await getProfileConfidence(id);
  if (!conf) conf = await initializeConfidence(id);

  const dims = { ...conf.dimensions };
  dims[dim] = clampConfidence((dims[dim] ?? 50) + delta);
  const overall = computeOverallConfidence(dims);
  const questionsStopped = overall >= CONFIDENCE_STOP_THRESHOLD;

  const saved = await db.upsertTuesdayV3ProfileConfidence(id, {
    dimensions: dims,
    overallConfidence: overall,
    questionsStopped,
    version: (conf.version || 1) + (reason ? 0 : 0),
  });

  return rowToConfidence(saved);
}

async function applyConfidenceEvent(memberId, event = {}) {
  const id = String(memberId || '').trim();
  if (!id) return null;

  let conf = await getProfileConfidence(id);
  if (!conf) conf = await initializeConfidence(id);

  const dims = { ...conf.dimensions };
  const type = String(event.type || '').trim();
  const delta = CONFIDENCE_DELTA[type] || 3;

  if (event.dimension && DIMENSION_KEYS.includes(event.dimension)) {
    dims[event.dimension] = clampConfidence((dims[event.dimension] ?? 50) + delta);
  } else if (Array.isArray(event.dimensions)) {
    for (const d of event.dimensions) {
      if (DIMENSION_KEYS.includes(d)) {
        dims[d] = clampConfidence((dims[d] ?? 50) + delta);
      }
    }
  } else if (type === 'feedback' || type === 'date_success' || type === 'date_fail') {
    for (const k of ['emotion', 'pace', 'communication']) {
      dims[k] = clampConfidence((dims[k] ?? 50) + delta * 0.5);
    }
  }

  const overall = computeOverallConfidence(dims);
  const questionsStopped = overall >= CONFIDENCE_STOP_THRESHOLD;

  const saved = await db.upsertTuesdayV3ProfileConfidence(id, {
    dimensions: dims,
    overallConfidence: overall,
    questionsStopped,
    skipWeekKey: event.clearSkip ? '' : undefined,
    clearSkipWeek: !!event.clearSkip,
  });

  return rowToConfidence(saved);
}

function shouldTriggerQuestions(confidence, weekKey) {
  if (!confidence) return false;
  if (confidence.questionsStopped) return false;
  if (confidence.overallConfidence >= CONFIDENCE_TRIGGER_THRESHOLD) return false;
  if (weekKey && confidence.skipWeekKey === weekKey) return false;
  return true;
}

async function markSkippedWeek(memberId, weekKey) {
  const id = String(memberId || '').trim();
  const wk = String(weekKey || '').slice(0, 16);
  const conf = await getProfileConfidence(id);
  if (!conf) return null;
  const saved = await db.upsertTuesdayV3ProfileConfidence(id, {
    dimensions: conf.dimensions,
    overallConfidence: conf.overallConfidence,
    questionsStopped: conf.questionsStopped,
    skipWeekKey: wk,
  });
  await db.insertTuesdayV3QuestionHistory(id, {
    weekKey: wk,
    questionId: '_skip',
    dimension: '_skip',
    questionText: '用户跳过补题',
    answerValue: 'skipped',
    answerLabel: '跳过',
    triggerReason: 'user_skip',
    skipped: true,
  });
  return rowToConfidence(saved);
}

module.exports = {
  getProfileConfidence,
  initializeConfidence,
  bumpDimensionConfidence,
  applyConfidenceEvent,
  shouldTriggerQuestions,
  markSkippedWeek,
  computeOverallConfidence,
  CONFIDENCE_DELTA,
};
