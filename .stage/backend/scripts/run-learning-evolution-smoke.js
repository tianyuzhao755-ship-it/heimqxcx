/**
 * Smoke test — AI Learning Evolution Engine (no DB required for unit parts)
 */
const gapDetector = require('../services/tuesday-v3/learning/gap-detector');
const questionGenerator = require('../services/tuesday-v3/learning/dynamic-question-generator');
const behaviorPattern = require('../services/tuesday-v3/learning/behavior-pattern');
const observedPreference = require('../services/tuesday-v3/learning/observed-preference');
const profileLayers = require('../services/tuesday-v3/learning/profile-layers');

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const gaps = {
  lowestDimensions: [
    { dimension: 'pace', confidence: 38, label: '恋爱节奏' },
    { dimension: 'emotion', confidence: 45, label: '情绪表达' },
  ],
  needsQuestions: true,
  summary: '需要补充：恋爱节奏、情绪表达',
};

const set = questionGenerator.generateQuestions(gaps);
assert(set.questions.length === 2, 'should generate 2 questions');
assert(set.questions[0].dimension === 'pace', 'first gap should be pace');

const traits = behaviorPattern.extractTraitsFromFeedback({
  overall_score: 5,
  continue_interest: true,
  interested_points: '幽默、表达欲强',
});
assert(traits.positive.includes('幽默'), 'should extract humor trait');

const weights = observedPreference.computeWeightShift(6, 2);
assert(weights.dominance === 'observed', 'observed should dominate after 6 signals');

assert(profileLayers.DIMENSION_KEYS.length === 9, '9 dimensions incl appearance');

console.log('[smoke] AI Learning Evolution Engine — all unit checks passed');
console.log('[smoke] sample question:', set.questions[0].text);
