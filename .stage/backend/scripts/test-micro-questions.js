/**
 * profile-completeness + micro-question 烟测
 * node backend/scripts/test-micro-questions.js
 */

const completeness = require('../tuesday-ai/profile-completeness-service');
const micro = require('../tuesday-ai/micro-question-injection-engine');
const updater = require('../tuesday-ai/learning-profile-updater');

const member = {
  memberId: 'TEST',
  profile: { name: '测试', gender: '男', city: '上海', education: '本科', personalityTags: ['温和'] },
  assessment: { answers: Object.fromEntries(Array.from({ length: 55 }, (_, i) => [`q${String(i + 1).padStart(2, '0')}`, 3])) },
  meta: { profileReviewStatus: 'approved' },
};

(async () => {
  const comp = await completeness.calculateProfileCompleteness('TEST', { member });
  console.log('completeness', comp);

  const set = micro.generateMicroQuestions({ missingDimensions: comp.missingDimensions });
  console.log('questions', set.questions.map((q) => q.questionId));

  const validated = micro.validateMicroAnswers(
    set.questions.slice(0, 2).map((q) => ({ questionId: q.questionId, optionId: 'B' }))
  );
  console.log('validated', validated.ok, validated.answers?.length);

  const merged = updater.mergeProfile(null);
  console.log('default profile keys', Object.keys(merged));

  console.log('OK micro-question smoke');
})();
