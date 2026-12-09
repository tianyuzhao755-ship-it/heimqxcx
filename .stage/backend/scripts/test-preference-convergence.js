/**
 * preference convergence engine 烟测（无 DB）
 * node backend/scripts/test-preference-convergence.js
 */

const normalizer = require('../tuesday-ai/preference-signal-normalizer');
const convergence = require('../tuesday-ai/preference-convergence-engine');

let vector = convergence.defaultPreferenceVector();
let meta = {};

const batch1 = normalizer.normalizeSignals({
  micro: [
    { dimension: 'communication', value: 'remind' },
    { dimension: 'attraction', value: 'active' },
  ],
});
let r1 = convergence.updatePreferenceVector(vector, batch1, meta);
vector = r1.vector;
meta = r1.meta;
console.log('after micro', vector);

const batch2 = normalizer.normalizeSignals({
  behavior: {
    payload: { decision: 'accept', arrival: 'confirmed' },
    eventType: 'tuesday_consent',
  },
  feedback: {
    decision: 'accept',
    overallScore: 4,
    continueInterest: true,
    interestedPoints: '沟通顺畅，对方很主动',
  },
});
let r2 = convergence.updatePreferenceVector(vector, batch2, meta);
vector = r2.vector;
meta = r2.meta;
console.log('after behavior+feedback', vector);
console.log('conflicts', r2.conflicts);
console.log('streak', r2.consistency_streak);

const weights = convergence.vectorToBiasWeights(vector);
console.log('bias weights', weights);

if (vector.communication < 0.5) {
  console.error('FAIL: communication should rise after remind+accept');
  process.exit(1);
}

console.log('OK preference convergence smoke');
