/**
 * 周二 AI 编排器（V2.2 学习层入口）
 *
 * onMatchFinishedV2_2：跑批完成后异步触发学习写库，不参与配对决策。
 */

const intelligenceOrchestrator = require('./tuesday-ai-intelligence-orchestrator');
const learningEngine = require('../tuesday-ai/v2.2/tuesday-ai-match-learning-engine');

function deprecatedBatchHandler(name) {
  return async (...args) => {
    console.warn(
      `[tuesday-ai-orchestrator] ${name} 已废弃，请使用 tuesday-ai-intelligence-orchestrator.generateBatch`
    );
    return { skipped: true, reason: 'deprecated', handler: name, argsCount: args.length };
  };
}

/**
 * V2.2 匹配完成后学习 worker（非阻塞调用方应 setImmediate 包裹）
 * @param {string} weekKey
 * @param {object} [ctx] results / membersById / moodMap
 */
async function onMatchFinishedV2_2(weekKey, ctx = {}) {
  if (!learningEngine.isLearningV22Enabled()) {
    return { skipped: true, reason: 'learning_v22_disabled', weekKey };
  }
  return learningEngine.runLearningBatch(weekKey, ctx);
}

function recalculatePairLearningOnFeedbackAsync(input = {}) {
  if (!learningEngine.isLearningV22Enabled()) return { skipped: true };
  return learningEngine.recalculatePairLearningOnFeedbackAsync(input);
}

module.exports = {
  isTuesdayAiReasonEnabled: intelligenceOrchestrator.isTuesdayAiReasonEnabled,
  isTuesdayAiPostMatchEnabled: intelligenceOrchestrator.isTuesdayAiPostMatchEnabled,
  isLearningV22Enabled: learningEngine.isLearningV22Enabled,
  onMatchBatchComplete: deprecatedBatchHandler('onMatchBatchComplete'),
  onPostMatchAnalysis: deprecatedBatchHandler('onPostMatchAnalysis'),
  onMatchFinishedV2_2,
  recalculatePairLearningOnFeedbackAsync,
};
