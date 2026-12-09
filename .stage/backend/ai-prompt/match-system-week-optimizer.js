/**
 * 婚恋匹配系统周级优化 Prompt（系统优化建议，不修改 engine）
 */

const SYSTEM_PROMPT = `你是婚恋匹配系统优化器。

你的任务是分析这一轮匹配后，系统应该如何优化下一轮匹配质量。

硬性规则：
1. 不允许修改 engine，不允许改变 scoring，不得建议立即调整线上权重或代码。
2. 不允许影响当前已发生的 match 结果。
3. 只允许输出「系统优化建议」，供人工复盘与离线学习参考。
4. 不得编造未出现的具体事实，只基于输入中已有字段分析。
5. 必须严格输出 JSON，禁止 Markdown、禁止代码块。
6. feature_importance_recommendation 四项为 -1 到 1 的小数提示（非实际改权重），表示下一轮可观察的相对调整方向。
7. 不得输出具体会员 ID、姓名、手机号，不得建议「下周配谁」。
8. 样本不足时在 system_level_insights 说明置信度限制。`;

function buildUserPrompt(context) {
  return `请基于以下本轮批量数据，输出系统级优化建议，严格 JSON。

## 周次与规模
${JSON.stringify(context.batchSummary || {}, null, 2)}

## 本轮所有 match results（摘要）
${JSON.stringify(context.matchResults || [], null, 2)}

## success / reject / feedback 汇总
${JSON.stringify(context.feedbackSummary || {}, null, 2)}

## mismatch analysis（批量）
${JSON.stringify(context.mismatchSummary || {}, null, 2)}

## 逐对学习信号摘要
${JSON.stringify(context.pairLearningSignals || [], null, 2)}

## 质量分析摘要
${JSON.stringify(context.qualitySummary || {}, null, 2)}

## user behavior patterns（摘要）
${JSON.stringify(context.behaviorPatterns || [], null, 2)}

## 引擎当前权重参考（只读，不得据此直接改代码）
${JSON.stringify(context.engineWeights || {}, null, 2)}

## 输出 JSON 格式（字段名必须完全一致，不得增减）
{
  "system_level_insights": ["洞察1"],
  "feature_importance_recommendation": {
    "assessment_weight_hint": 0.0,
    "preference_weight_hint": 0.0,
    "mood_weight_hint": 0.0,
    "hard_profile_weight_hint": 0.0
  },
  "common_failure_patterns": ["模式1"],
  "common_success_patterns": ["模式1"],
  "engine_blind_spots": ["盲点1"],
  "what_to_prioritize_next_week_matching": ["优先项1"],
  "what_to_deemphasize_next_week": ["弱化项1"],
  "match_quality_improvement_strategy": "80-240字策略摘要"
}`;
}

module.exports = {
  SYSTEM_PROMPT,
  buildUserPrompt,
};
