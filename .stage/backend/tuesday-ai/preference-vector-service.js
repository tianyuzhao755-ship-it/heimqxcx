/**
 * User Preference Vector — 三路信号收敛 + 持久化
 * 写入 user_learning_profile.profile_json.user_preference_vector
 */

const db = require('../db');
const normalizer = require('./preference-signal-normalizer');
const convergence = require('./preference-convergence-engine');
const profileUpdater = require('./learning-profile-updater');

function isEnabled() {
  const raw = process.env.TUESDAY_PREFERENCE_VECTOR_ENABLED;
  if (raw == null || raw === '') return true;
  return String(raw).trim().toLowerCase() !== 'false' && String(raw).trim() !== '0';
}

async function loadProfileBundle(memberId) {
  const row = await db.getUserLearningProfile(memberId);
  const profileJson = profileUpdater.mergeProfile(row?.profileJson);
  const vector = profileJson.user_preference_vector
    || convergence.defaultPreferenceVector();
  const meta = profileJson.convergence_meta || {};
  return { row, profileJson, vector, meta };
}

async function persistVector(memberId, profileJson, vector, meta) {
  const nextProfile = {
    ...profileJson,
    user_preference_vector: vector,
    convergence_meta: meta,
    confidence: vector.confidence,
  };

  const saved = await db.upsertUserLearningProfile(memberId, {
    profileJson: nextProfile,
    completenessScore: rowCompletenessScore(vector),
    confidenceLevel: vector.confidence >= 0.7 ? 'high' : vector.confidence >= 0.45 ? 'medium' : 'low',
    microAnswerCount: nextProfile.answer_history?.length || 0,
  });

  return saved;
}

function rowCompletenessScore(vector) {
  const conf = vector?.confidence ?? 0.35;
  const vol = vector?.volatility ?? 0.25;
  return Math.round(Math.max(0, Math.min(1, conf * 0.75 + (1 - vol) * 0.25)) * 1000) / 1000;
}

/**
 * 统一收敛入口
 * @param {string} memberId
 * @param {object} input
 * @param {'micro'|'behavior'|'feedback'|'batch'} input.kind
 */
async function ingestAndConverge(memberId, input = {}) {
  if (!isEnabled()) return { skipped: true, reason: 'disabled' };

  const id = String(memberId || '').trim();
  if (!id) return { error: 'missing_member_id' };

  const { profileJson, vector, meta } = await loadProfileBundle(id);

  let normalized;
  if (input.kind === 'micro') {
    normalized = normalizer.normalizeSignals({ micro: input.answers || input.micro });
  } else if (input.kind === 'behavior') {
    normalized = normalizer.normalizeSignals({
      behavior: {
        payload: input.payload || input,
        eventType: input.eventType || 'tuesday_behavior',
      },
    });
  } else if (input.kind === 'feedback') {
    normalized = normalizer.normalizeSignals({ feedback: input.entry || input });
  } else if (input.kind === 'batch') {
    normalized = normalizer.normalizeSignals({
      micro: input.micro,
      behavior: input.behavior,
      feedback: input.feedback,
    });
  } else {
    return { error: 'invalid_kind' };
  }

  const result = convergence.updatePreferenceVector(vector, normalized, meta);
  if (result.skipped) return result;

  const saved = await persistVector(id, profileJson, result.vector, result.meta);

  return {
    ok: true,
    memberId: id,
    user_preference_vector: result.vector,
    conflicts: result.conflicts,
    consistency_streak: result.consistency_streak,
    sources: normalized.sources,
    profile: saved.profileJson,
  };
}

async function getPreferenceVector(memberId) {
  const { vector, meta, profileJson } = await loadProfileBundle(memberId);
  return {
    user_preference_vector: vector,
    convergence_meta: meta,
    bias_weights: convergence.vectorToBiasWeights(vector),
    profile_confidence: profileJson.confidence,
  };
}

function ingestAndConvergeAsync(memberId, input) {
  if (!isEnabled()) return;
  setImmediate(() => {
    ingestAndConverge(memberId, input).catch((err) => {
      console.warn('[preference-vector] converge failed:', err.message);
    });
  });
}

module.exports = {
  isEnabled,
  ingestAndConverge,
  ingestAndConvergeAsync,
  getPreferenceVector,
  vectorToBiasWeights: convergence.vectorToBiasWeights,
};
