/**
 * 从 user_memory + 历史 learning 构建 UserLearningProfile（纯规则，无 LLM）
 * 供 learning-bias-ranker 做展示层 tie-break 排序。
 */

const db = require('../db');
const feedbackLoop = require('./tuesday-ai-feedback-loop');

const FEATURE_KEYS = ['communication', 'emotionalSync', 'values', 'responsiveness', 'initiative'];

/** pattern / signal code → 特征维度权重增量 */
const SIGNAL_FEATURE_DELTAS = {
  mutual_consent_accept_continue: { emotionalSync: 0.35, communication: 0.2 },
  repeat_accept_cross_match_history: { emotionalSync: 0.25, responsiveness: 0.15 },
  repeat_continue_interest_history: { emotionalSync: 0.3, values: 0.15 },
  true_positive_quality_alignment: { values: 0.25, emotionalSync: 0.2 },
  hidden_potential_low_score_positive_feedback: { responsiveness: 0.2, initiative: 0.15 },

  communication_speed_mismatch_async_vs_fast: { communication: -0.35, responsiveness: -0.25 },
  attraction_gap_low_visual_preference_match: { initiative: -0.2, responsiveness: -0.15 },
  appearance_expectation_reality_gap: { initiative: -0.15 },
  preference_declared_vs_accepted_behavior: { values: -0.25, responsiveness: -0.1 },
  consent_reject_observed: { emotionalSync: -0.2, communication: -0.15 },
  consent_reject_attraction_gap: { initiative: -0.25 },
  consent_reject_reality_gap: { values: -0.2, emotionalSync: -0.15 },
  not_attracted: { initiative: -0.2 },
  value_mismatch: { values: -0.3 },
  communication_mismatch: { communication: -0.3 },
  slow_response_pattern: { responsiveness: -0.25 },
  low_initiative_pattern: { initiative: -0.25 },
};

const MEMORY_TEXT_FEATURE_HINTS = [
  { re: /沟通|聊天|表达|话题/, feature: 'communication', sign: 1 },
  { re: /价值观|三观|真诚|底线/, feature: 'values', sign: 1 },
  { re: /情绪|共情|稳定|安全感/, feature: 'emotionalSync', sign: 1 },
  { re: /回复|冷淡|拖延|秒回/, feature: 'responsiveness', sign: 1 },
  { re: /主动|被动|推进|犹豫/, feature: 'initiative', sign: 1 },
  { re: /外貌|眼缘|形象|颜值/, feature: 'initiative', sign: -1 },
  { re: /拒绝|不愿|不合适|顾虑/, feature: 'emotionalSync', sign: -1 },
];

function emptyProfile() {
  return {
    preference_weights: {},
    reject_signals: {},
    success_signals: {},
    meta: {
      source: 'empty',
      memoryCount: 0,
      priorLearningCount: 0,
    },
  };
}

function bump(map, key, delta = 1) {
  if (!key) return;
  map[key] = (map[key] || 0) + delta;
}

function applyFeatureDeltas(weights, deltas, scale = 1) {
  if (!deltas) return;
  for (const [feature, delta] of Object.entries(deltas)) {
    if (!FEATURE_KEYS.includes(feature)) continue;
    weights[feature] = (weights[feature] || 0) + delta * scale;
  }
}

function normalizeWeights(weights) {
  const out = {};
  let maxAbs = 0;
  for (const key of FEATURE_KEYS) {
    const v = weights[key] || 0;
    maxAbs = Math.max(maxAbs, Math.abs(v));
  }
  if (maxAbs <= 0) return out;
  for (const key of FEATURE_KEYS) {
    const v = weights[key] || 0;
    if (Math.abs(v) < 0.01) continue;
    out[key] = Math.round((v / maxAbs) * 100) / 100;
  }
  return out;
}

function ingestSignalCodes(profile, codes, kind) {
  const list = Array.isArray(codes) ? codes : [];
  for (const raw of list) {
    const code = String(raw || '').trim();
    if (!code) continue;
    if (kind === 'success') bump(profile.success_signals, code, 1);
    else bump(profile.reject_signals, code, 1);

    const deltas = SIGNAL_FEATURE_DELTAS[code];
    if (deltas) {
      applyFeatureDeltas(
        profile.preference_weights,
        deltas,
        kind === 'success' ? 1 : 1.2
      );
    }
  }
}

function ingestMemoryText(profile, text) {
  const raw = String(text || '');
  if (!raw) return;
  for (const hint of MEMORY_TEXT_FEATURE_HINTS) {
    if (!hint.re.test(raw)) continue;
    const cur = profile.preference_weights[hint.feature] || 0;
    profile.preference_weights[hint.feature] = cur + 0.08 * hint.sign;
  }
}

/**
 * @param {string} memberId
 * @param {string} [currentWeekKey]
 * @returns {Promise<import('./learning-bias-ranker').UserLearningProfile>}
 */
async function buildUserLearningProfile(memberId, currentWeekKey = '') {
  const id = String(memberId || '').trim();
  if (!id) return emptyProfile();

  const preferenceVector = require('./preference-vector-service');
  const convergence = require('./preference-convergence-engine');

  if (preferenceVector.isEnabled()) {
    try {
      const pv = await preferenceVector.getPreferenceVector(id);
      const vector = pv.user_preference_vector;
      if (vector && vector.last_updated) {
        const weights = convergence.vectorToBiasWeights(vector);
        return {
          preference_weights: weights,
          reject_signals: {},
          success_signals: {},
          meta: {
            source: 'user_preference_vector',
            confidence: vector.confidence,
            volatility: vector.volatility,
            consistency_streak: pv.convergence_meta?.consistency_streak || 0,
            last_updated: vector.last_updated,
          },
        };
      }
    } catch (err) {
      console.warn('[learning-bias-profile] preference vector read failed:', err.message);
    }
  }

  const profileUpdater = require('./learning-profile-updater');
  const storedProfile = await profileUpdater.getLearningProfileForBias(id);

  const [memories, priorLearning, feedbacks] = await Promise.all([
    feedbackLoop.loadMemberAiOutcomeMemories(id, 16),
    feedbackLoop.loadPriorLearningForMember(id, currentWeekKey, 8),
    db.listTuesdayMatchFeedbacksForMember(id, 16),
  ]);

  const profile = emptyProfile();
  profile.meta = {
    source: 'memory_and_learning',
    memoryCount: memories.length,
    priorLearningCount: priorLearning.length,
    feedbackCount: feedbacks.length,
  };

  for (const m of memories) {
    ingestMemoryText(profile, m.content);
    const tags = m.raw?.tags || m.raw?.patternCodes || [];
    ingestSignalCodes(profile, tags, 'success');
  }

  for (const row of priorLearning) {
    ingestSignalCodes(profile, row.success_pattern, 'success');
    ingestSignalCodes(profile, row.failure_type, 'reject');
    ingestSignalCodes(profile, row.hidden_signals, 'reject');
    if (row.success_label === 'true') {
      bump(profile.success_signals, 'prior_learning_true_positive', 1);
      applyFeatureDeltas(profile.preference_weights, {
        emotionalSync: 0.15,
        values: 0.1,
      });
    } else if (row.success_label === 'false') {
      bump(profile.reject_signals, 'prior_learning_false_positive', 1);
      applyFeatureDeltas(profile.preference_weights, {
        emotionalSync: -0.12,
        values: -0.1,
      });
    }
  }

  for (const fb of feedbacks) {
    const decision = fb.decision || fb.decision_status;
    if (decision === 'accept' && fb.continue_interest) {
      bump(profile.success_signals, 'feedback_continue_interest', 1);
      applyFeatureDeltas(profile.preference_weights, {
        emotionalSync: 0.2,
        communication: 0.1,
      });
    }
    if (decision === 'reject') {
      bump(profile.reject_signals, 'feedback_reject', 1);
      const reasons = fb.reject_reasons || fb.reject_reasons_json || [];
      for (const r of reasons) {
        bump(profile.reject_signals, String(r), 1);
      }
    }
    if (fb.concern_points) ingestMemoryText(profile, fb.concern_points);
    if (fb.interested_points) ingestMemoryText(profile, fb.interested_points);
  }

  profile.preference_weights = normalizeWeights(profile.preference_weights);

  if (!Object.keys(profile.preference_weights).length
    && !Object.keys(profile.reject_signals).length
    && !Object.keys(profile.success_signals).length) {
    profile.meta.source = 'cold_start_defaults';
    profile.preference_weights = {
      communication: 0.25,
      emotionalSync: 0.25,
      values: 0.25,
      responsiveness: 0.15,
      initiative: 0.1,
    };
  }

  if (storedProfile?.preference_weights && typeof storedProfile.preference_weights === 'object') {
    for (const [key, val] of Object.entries(storedProfile.preference_weights)) {
      if (!FEATURE_KEYS.includes(key)) continue;
      profile.preference_weights[key] = (profile.preference_weights[key] || 0) + Number(val) * 0.5;
    }
    profile.meta.microProfileMerged = true;
    profile.meta.microConfidence = storedProfile.confidence;
  }

  if (storedProfile?.attraction_pattern) {
    const ap = storedProfile.attraction_pattern;
    if (ap.prefers_active_partner >= 0.7) bump(profile.preference_weights, 'initiative', 0.08);
    if (ap.prefers_stable_partner >= 0.7) bump(profile.preference_weights, 'emotionalSync', 0.08);
    if (ap.prefers_rational_partner >= 0.7) bump(profile.preference_weights, 'values', 0.08);
  }

  profile.preference_weights = normalizeWeights(profile.preference_weights);

  return profile;
}

module.exports = {
  FEATURE_KEYS,
  SIGNAL_FEATURE_DELTAS,
  buildUserLearningProfile,
};
