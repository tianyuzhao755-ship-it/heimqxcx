/**
 * learning-bias-ranker 单元烟测（无 DB）
 * node backend/scripts/test-learning-bias-ranker.js
 */

const biasRanker = require('../tuesday-ai/learning-bias-ranker');

const profile = {
  preference_weights: {
    communication: 0.4,
    emotionalSync: 0.35,
    values: 0.25,
  },
  reject_signals: { communication_mismatch: 2 },
  success_signals: { mutual_consent_accept_continue: 1 },
};

const candidates = [
  {
    memberId: 'A',
    score: 72,
    engineRank: 1,
    features: { communication: 0.8, emotionalSync: 0.7, values: 0.6, responsiveness: 0.5, initiative: 0.4 },
  },
  {
    memberId: 'B',
    score: 72,
    engineRank: 2,
    features: { communication: 0.4, emotionalSync: 0.5, values: 0.55, responsiveness: 0.45, initiative: 0.5 },
  },
  {
    memberId: 'C',
    score: 68,
    engineRank: 3,
    features: { communication: 0.9, emotionalSync: 0.8, values: 0.7, responsiveness: 0.6, initiative: 0.5 },
  },
];

const pinned = biasRanker.applyLearningBiasRank(candidates, profile, {
  pinnedMemberId: 'A',
  limit: 5,
});

const unpinned = biasRanker.applyLearningBiasRank(candidates, profile, { limit: 5 });

console.log('--- pinned A (engine rank 1) ---');
console.log(JSON.stringify(pinned.ranked, null, 2));
console.log('reorderedWithinBands:', pinned.meta.reorderedWithinBands);

console.log('\n--- no pin: same-score band should prefer higher communication ---');
console.log(JSON.stringify(unpinned.ranked, null, 2));

const topSameScore = unpinned.ranked.filter((r) => r.score === 72);
if (topSameScore[0]?.memberId !== 'A') {
  console.error('FAIL: expected A first in score=72 band without pin');
  process.exit(1);
}

if (pinned.ranked.find((r) => r.memberId === 'A')?.displayRank !== 1) {
  console.error('FAIL: pinned A must stay displayRank 1');
  process.exit(1);
}

console.log('\nOK learning-bias-ranker smoke tests passed');
