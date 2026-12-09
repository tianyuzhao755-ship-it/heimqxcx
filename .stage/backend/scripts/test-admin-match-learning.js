/**
 * 管理端学习偏置重排烟测（无 DB）
 * node backend/scripts/test-admin-match-learning.js
 */

const adminMatchLearning = require('../services/admin-match-learning-service');
const preferenceVectorService = require('../tuesday-ai/preference-vector-service');

const origGet = preferenceVectorService.getPreferenceVector;
preferenceVectorService.getPreferenceVector = async () => ({
  user_preference_vector: {
    communication: 0.8,
    emotional_sync: 0.7,
    initiative: 0.5,
    stability: 0.6,
    attraction_pattern: 0.55,
    confidence: 0.75,
    volatility: 0.12,
    last_updated: new Date().toISOString(),
  },
});

const suggestions = [
  {
    score: 72,
    growthBoost: 0,
    member: { memberId: 'A', profile: { name: '甲' } },
    breakdown: {
      weighted: { personality: 70, softTags: 65, values: 80, assessment: 75, partnerSatisfaction: 60, interests: 55, lifestyle: 70, hard: 90 },
      precisionScore: 68,
    },
    dimensionCompat: { score: 72 },
  },
  {
    score: 72,
    growthBoost: 0,
    member: { memberId: 'B', profile: { name: '乙' } },
    breakdown: {
      weighted: { personality: 50, softTags: 55, values: 70, assessment: 60, partnerSatisfaction: 55, interests: 50, lifestyle: 65, hard: 85 },
      precisionScore: 62,
    },
    dimensionCompat: { score: 65 },
  },
  {
    score: 68,
    member: { memberId: 'C', profile: { name: '丙' } },
    breakdown: {
      weighted: { personality: 85, softTags: 80, values: 75, assessment: 78, partnerSatisfaction: 70, interests: 65, lifestyle: 72, hard: 88 },
      precisionScore: 75,
    },
    dimensionCompat: { score: 78 },
  },
];

(async () => {
  const result = await adminMatchLearning.applyLearningBiasToSuggestions('seeker-1', suggestions);
  const ids = result.suggestions.map((s) => s.member.memberId);
  const hasRanks = result.suggestions.every((s) => s.displayRank != null && s.engineRank != null);
  const scoresUnchanged = result.suggestions.every((s, i) => {
    const orig = suggestions.find((x) => x.member.memberId === s.member.memberId);
    return orig && orig.score === s.score;
  });

  console.log('[admin-match-learning] order:', ids.join(' → '));
  console.log('[admin-match-learning] rankingMeta:', JSON.stringify(result.rankingMeta));
  console.log('[admin-match-learning] ranks:', result.suggestions.map((s) => ({
    id: s.member.memberId,
    score: s.score,
    engineRank: s.engineRank,
    displayRank: s.displayRank,
    rankDelta: s.rankDelta,
    learningBias: s.learningBias,
  })));

  if (!hasRanks) throw new Error('missing displayRank/engineRank');
  if (!scoresUnchanged) throw new Error('scores changed');
  if (result.rankingMeta?.layer !== 'admin_match_learning_bias') throw new Error('unexpected layer');

  console.log('[admin-match-learning] OK');
})().catch((e) => {
  console.error(e);
  process.exit(1);
}).finally(() => {
  preferenceVectorService.getPreferenceVector = origGet;
});
