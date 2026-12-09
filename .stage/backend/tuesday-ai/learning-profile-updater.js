/**
 * Learning Profile Updater — 仅写入 user_learning_profile（禁止 touch score/match）
 */

const db = require('../db');

function defaultProfile() {
  return {
    communication_bias: {
      response_speed_expectation: 'medium',
      initiative_preference: 'medium',
    },
    emotional_state: {
      post_match_engagement: 'neutral',
      variance: 'medium',
    },
    attraction_pattern: {
      prefers_active_partner: 0.5,
      prefers_stable_partner: 0.5,
      prefers_rational_partner: 0.5,
    },
    relationship_pace: {
      preference: 'natural',
    },
    preference_weights: {},
    reject_signals: {},
    success_signals: {},
    uncertainty_flags: [],
    answer_history: [],
    confidence: 0.35,
    meta: {
      answeredDimensions: [],
      lastSessionAt: null,
      source: 'micro_questions',
    },
  };
}

function mergeProfile(existing) {
  const base = defaultProfile();
  if (!existing || typeof existing !== 'object') return base;
  return {
    ...base,
    ...existing,
    communication_bias: { ...base.communication_bias, ...(existing.communication_bias || {}) },
    emotional_state: { ...base.emotional_state, ...(existing.emotional_state || {}) },
    attraction_pattern: { ...base.attraction_pattern, ...(existing.attraction_pattern || {}) },
    relationship_pace: { ...base.relationship_pace, ...(existing.relationship_pace || {}) },
    meta: { ...base.meta, ...(existing.meta || {}) },
    answer_history: Array.isArray(existing.answer_history) ? [...existing.answer_history] : [],
    uncertainty_flags: Array.isArray(existing.uncertainty_flags) ? [...existing.uncertainty_flags] : [],
  };
}

function bumpWeight(map, key, delta) {
  map[key] = Math.max(-1, Math.min(1, (map[key] || 0) + delta));
}

function applyCommunicationAnswer(profile, value) {
  if (value === 'wait') {
    profile.communication_bias.response_speed_expectation = 'low';
    profile.communication_bias.initiative_preference = 'low';
    bumpWeight(profile.preference_weights, 'responsiveness', -0.08);
    bumpWeight(profile.preference_weights, 'initiative', -0.05);
  } else if (value === 'remind') {
    profile.communication_bias.response_speed_expectation = 'high';
    profile.communication_bias.initiative_preference = 'high';
    bumpWeight(profile.preference_weights, 'initiative', 0.12);
    bumpWeight(profile.preference_weights, 'communication', 0.08);
  } else if (value === 'cool_down') {
    profile.communication_bias.response_speed_expectation = 'high';
    profile.communication_bias.initiative_preference = 'medium';
    bumpWeight(profile.preference_weights, 'responsiveness', 0.1);
    profile.reject_signals.slow_response_pattern = (profile.reject_signals.slow_response_pattern || 0) + 1;
  }
}

function applyEmotionalAnswer(profile, value) {
  if (value === 'eager') {
    profile.emotional_state.post_match_engagement = 'high';
    profile.emotional_state.variance = 'low';
    bumpWeight(profile.preference_weights, 'emotionalSync', 0.12);
    profile.success_signals.post_match_eager = (profile.success_signals.post_match_eager || 0) + 1;
  } else if (value === 'neutral') {
    profile.emotional_state.post_match_engagement = 'medium';
    profile.emotional_state.variance = 'medium';
  } else if (value === 'fatigued') {
    profile.emotional_state.post_match_engagement = 'low';
    profile.emotional_state.variance = 'high';
    bumpWeight(profile.preference_weights, 'emotionalSync', -0.06);
    profile.uncertainty_flags = [...new Set([...(profile.uncertainty_flags || []), 'match_fatigue_signal'])];
  }
}

function applyAttractionAnswer(profile, value) {
  if (value === 'active') {
    profile.attraction_pattern.prefers_active_partner = 0.8;
    profile.attraction_pattern.prefers_stable_partner = 0.4;
    profile.attraction_pattern.prefers_rational_partner = 0.35;
    bumpWeight(profile.preference_weights, 'initiative', 0.15);
  } else if (value === 'stable') {
    profile.attraction_pattern.prefers_active_partner = 0.35;
    profile.attraction_pattern.prefers_stable_partner = 0.85;
    profile.attraction_pattern.prefers_rational_partner = 0.45;
    bumpWeight(profile.preference_weights, 'emotionalSync', 0.1);
    bumpWeight(profile.preference_weights, 'values', 0.08);
  } else if (value === 'rational') {
    profile.attraction_pattern.prefers_active_partner = 0.4;
    profile.attraction_pattern.prefers_stable_partner = 0.5;
    profile.attraction_pattern.prefers_rational_partner = 0.85;
    bumpWeight(profile.preference_weights, 'values', 0.12);
    bumpWeight(profile.preference_weights, 'communication', 0.06);
  }
}

function applyPaceAnswer(profile, value) {
  profile.relationship_pace.preference = value === 'fast' ? 'fast' : value === 'slow' ? 'slow' : 'natural';
  if (value === 'fast') bumpWeight(profile.preference_weights, 'initiative', 0.08);
  if (value === 'slow') bumpWeight(profile.preference_weights, 'responsiveness', 0.06);
}

function detectContradiction(profile, answer) {
  const history = profile.answer_history || [];
  const prev = history.filter((h) => h.dimension === answer.dimension).slice(-1)[0];
  if (!prev) return false;
  return prev.value !== answer.value;
}

function recalcConfidence(profile) {
  const historyLen = profile.answer_history?.length || 0;
  const dimCount = new Set((profile.answer_history || []).map((h) => h.dimension)).size;
  let conf = 0.35 + historyLen * 0.08 + dimCount * 0.06;
  if ((profile.uncertainty_flags || []).includes('contradiction_detected')) conf -= 0.1;
  if ((profile.uncertainty_flags || []).includes('match_fatigue_signal')) conf -= 0.05;
  profile.confidence = Math.max(0.2, Math.min(0.95, Math.round(conf * 100) / 100));
}

/**
 * @param {string} memberId
 * @param {object[]} normalizedAnswers from validateMicroAnswers
 */
async function applyMicroAnswers(memberId, normalizedAnswers = []) {
  const id = String(memberId || '').trim();
  if (!id) return { error: '缺少 memberId' };

  const row = await db.getUserLearningProfile(id);
  const profile = mergeProfile(row?.profileJson);

  for (const ans of normalizedAnswers) {
    if (detectContradiction(profile, ans)) {
      profile.uncertainty_flags = [...new Set([...(profile.uncertainty_flags || []), 'contradiction_detected'])];
    }

    switch (ans.dimension) {
      case 'communication':
        applyCommunicationAnswer(profile, ans.value);
        break;
      case 'emotional':
        applyEmotionalAnswer(profile, ans.value);
        break;
      case 'attraction':
        applyAttractionAnswer(profile, ans.value);
        break;
      case 'pace':
        applyPaceAnswer(profile, ans.value);
        break;
      default:
        break;
    }

    profile.answer_history.push({
      questionId: ans.questionId,
      dimension: ans.dimension,
      optionId: ans.optionId,
      value: ans.value,
      at: new Date().toISOString(),
    });

    if (!profile.meta.answeredDimensions.includes(ans.dimension)) {
      profile.meta.answeredDimensions.push(ans.dimension);
    }
  }

  profile.meta.lastSessionAt = new Date().toISOString();
  recalcConfidence(profile);

  const saved = await db.upsertUserLearningProfile(id, {
    profileJson: profile,
    confidenceLevel: profile.confidence >= 0.7 ? 'high' : profile.confidence >= 0.45 ? 'medium' : 'low',
    microAnswerCount: profile.answer_history.length,
  });

  try {
    const preferenceVector = require('./preference-vector-service');
    await preferenceVector.ingestAndConverge(id, {
      kind: 'micro',
      answers: normalizedAnswers,
    });
  } catch (err) {
    console.warn('[learning-profile-updater] preference converge skipped:', err.message);
  }

  const refreshed = await db.getUserLearningProfile(id);

  return {
    ok: true,
    memberId: id,
    profile: refreshed?.profileJson || saved.profileJson,
    confidence: (refreshed?.profileJson || saved.profileJson).confidence,
    answeredDimensions: (refreshed?.profileJson || saved.profileJson).meta?.answeredDimensions || [],
    user_preference_vector: refreshed?.profileJson?.user_preference_vector || null,
  };
}

/**
 * 供 learning-bias-profile 合并读取
 */
async function getLearningProfileForBias(memberId) {
  const row = await db.getUserLearningProfile(memberId);
  return row?.profileJson || null;
}

module.exports = {
  defaultProfile,
  applyMicroAnswers,
  getLearningProfileForBias,
  mergeProfile,
};
