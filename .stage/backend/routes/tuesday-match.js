/**
 * 周二匹配 GET /result — 只读路由约束
 *
 * 实际 handler：date-drop-match.getResultByPhone → tuesday-ai-result-insights.mergeAiInsightsIntoResult
 *
 * 硬性规则：
 * - 禁止 callChatJson / enhanceScorePair / 任何 LLM import
 * - 禁止 request lifecycle 内 AI 生成
 * - 唯一 AI 出口：buildAiConsumerLayerV2() → ai_consumer_layer
 */

const resultInsights = require('../tuesday-ai/tuesday-ai-result-insights');

/**
 * 合并规则结果 + AI 消费层（DB read only）
 * @param {object} rulesResult buildMatchedStatusResponse 等规则层响应
 */
async function attachTuesdayMatchConsumerLayer(rulesResult) {
  return resultInsights.mergeAiInsightsIntoResult(rulesResult);
}

module.exports = {
  attachTuesdayMatchConsumerLayer,
  mergeAiInsightsIntoResult: resultInsights.mergeAiInsightsIntoResult,
};
