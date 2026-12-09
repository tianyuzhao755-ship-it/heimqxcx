/**
 * 管理端匹配建议 — 学习偏好偏置重排（不含周二匹配逻辑）
 *
 * 在 scorePair 规则分不变的前提下，用 user_preference_vector 做同分桶 tie-break。
 */

const biasRanker = require('../tuesday-ai/learning-bias-ranker');
const convergence = require('../tuesday-ai/preference-convergence-engine');
const preferenceVectorService = require('../tuesday-ai/preference-vector-service');
const completenessService = require('../tuesday-ai/profile-completeness-service');

function isEnabled() {
  const raw = process.env.ADMIN_MATCH_LEARNING_BIAS_ENABLED;
  if (raw == null || raw === '') return true;
  return String(raw).trim().toLowerCase() !== 'false' && String(raw).trim() !== '0';
}

function clamp01(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return 0.5;
  return Math.max(0, Math.min(1, x));
}

function normScore(v, max = 100) {
  return clamp01(Number(v) / max);
}

/**
 * 从会员库 scorePair breakdown 提取候选特征（0~1）
 */
function extractAdminCandidateFeatures(suggestion) {
  const bd = suggestion?.breakdown || {};
  const w = bd.weighted || {};
  const compat = suggestion?.dimensionCompat || {};
  const stability = clamp01(
    normScore(w.values, 100) * 0.45
    + normScore(w.lifestyle, 100) * 0.35
    + normScore(w.hard, 100) * 0.2
  );
  const attraction = clamp01(
    normScore(w.partnerSatisfaction, 100) * 0.5
    + normScore(w.hard, 100) * 0.3
    + normScore(bd.precisionScore, 100) * 0.2
  );
  return {
    communication: clamp01(
      normScore(w.personality, 100) * 0.45
      + normScore(w.softTags, 100) * 0.35
      + normScore(compat.score, 100) * 0.2
    ),
    emotionalSync: clamp01(
      normScore(w.assessment, 100) * 0.5
      + stability * 0.35
      + normScore(compat.score, 100) * 0.15
    ),
    values: normScore(w.values, 100),
    responsiveness: clamp01(
      normScore(w.partnerSatisfaction, 100) * 0.5
      + normScore(w.personality, 100) * 0.3
      + stability * 0.2
    ),
    initiative: clamp01(
      normScore(w.interests, 100) * 0.4
      + normScore(w.personality, 100) * 0.35
      + attraction * 0.25
    ),
  };
}

function buildBiasProfileFromVector(pv) {
  const vector = pv?.user_preference_vector;
  if (!vector) return null;
  return {
    preference_weights: convergence.vectorToBiasWeights(vector),
    reject_signals: {},
    success_signals: {},
    meta: {
      source: 'user_preference_vector',
      confidence: vector.confidence,
      volatility: vector.volatility,
    },
  };
}

/**
 * @param {string} memberId
 * @param {object[]} suggestions suggestMatches 评分后的列表（分数已固定）
 */
async function applyLearningBiasToSuggestions(memberId, suggestions = []) {
  const list = Array.isArray(suggestions) ? suggestions.filter(Boolean) : [];
  if (!isEnabled() || !list.length) {
    return {
      suggestions: list,
      rankingMeta: { skipped: true, reason: 'disabled_or_empty' },
      preferenceVector: null,
    };
  }

  const pv = await preferenceVectorService.getPreferenceVector(memberId).catch((err) => {
    console.warn('[admin-match-learning] preference vector failed:', err.message || err);
    return null;
  });
  const biasProfile = buildBiasProfileFromVector(pv);
  if (!biasProfile?.preference_weights || !Object.keys(biasProfile.preference_weights).length) {
    return {
      suggestions: list.map((s, i) => ({
        ...s,
        engineRank: i + 1,
        displayRank: i + 1,
        learningBias: 0,
        rankDelta: 0,
      })),
      rankingMeta: { skipped: true, reason: 'no_preference_vector' },
      preferenceVector: pv,
    };
  }

  const engineOrdered = [...list].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return (b.growthBoost || 0) - (a.growthBoost || 0);
  });

  const candidates = engineOrdered.map((s, idx) => ({
    memberId: s.member?.memberId,
    name: s.member?.profile?.name || '',
    score: s.score,
    engineRank: idx + 1,
    features: extractAdminCandidateFeatures(s),
  }));

  const bandSize = parseInt(process.env.ADMIN_MATCH_LEARNING_BIAS_SCORE_BAND || '2', 10) || 2;
  const ranked = biasRanker.applyLearningBiasRank(candidates, biasProfile, {
    limit: candidates.length,
    scoreBandSize: bandSize,
  });

  const rankMap = new Map((ranked.ranked || []).map((r) => [r.memberId, r]));
  const reordered = [...list]
    .sort((a, b) => {
      const ra = rankMap.get(a.member?.memberId)?.displayRank ?? 999;
      const rb = rankMap.get(b.member?.memberId)?.displayRank ?? 999;
      if (ra !== rb) return ra - rb;
      return (b.score - a.score) || ((b.growthBoost || 0) - (a.growthBoost || 0));
    })
    .map((s, i) => {
      const r = rankMap.get(s.member?.memberId);
      return {
        ...s,
        engineRank: r?.engineRank ?? i + 1,
        displayRank: i + 1,
        learningBias: r?.learningBias ?? 0,
        rankDelta: r?.rankDelta ?? 0,
      };
    });

  return {
    suggestions: reordered,
    rankingMeta: {
      ...ranked.meta,
      layer: 'admin_match_learning_bias',
      scoreBandSize: bandSize,
      reorderedCount: reordered.filter((s) => s.rankDelta !== 0).length,
      pairingUnchanged: true,
      note: '规则分不变；仅同分桶内按稳定偏好向量微调展示顺序',
    },
    preferenceVector: pv,
  };
}

async function buildAdminMatchLearningContext(memberId, member = null) {
  const [pv, completeness] = await Promise.all([
    preferenceVectorService.getPreferenceVector(memberId).catch((err) => {
      console.warn('[admin-match-learning] preference vector failed:', err.message || err);
      return null;
    }),
    completenessService.calculateProfileCompleteness(memberId, { member }).catch((err) => {
      console.warn('[admin-match-learning] completeness failed:', err.message || err);
      return null;
    }),
  ]);
  return {
    preferenceVector: pv,
    profileCompleteness: completeness,
    learningBiasEnabled: isEnabled(),
  };
}

module.exports = {
  isEnabled,
  extractAdminCandidateFeatures,
  applyLearningBiasToSuggestions,
  buildAdminMatchLearningContext,
};
