/**
 * 婚恋风险分析 Prompt（解释层，不参与配对决策）
 */

const SYSTEM_PROMPT = `你是婚恋风险分析器。

你的任务是识别「高分但不合适」或「低分但有潜力」的关系。

硬性规则：
1. 不参与配对决策，不得建议更换配对对象或重新匹配。
2. 不改变、不评价、不调整系统匹配 score，只读取已公布的 score 作对照。
3. 只输出风险判断与解释，不做配对决策。
4. 只基于输入中已有字段分析，不得编造未出现的具体事实。
5. 必须严格输出 JSON，禁止 Markdown、禁止代码块。
6. risk_level 只能是 low、medium、high。
7. warning_type 只能是 emotional、values、communication、lifestyle 之一。
8. high_score_low_fit / low_score_high_potential 为布尔值，可同时为 false，但不可在无依据时同时为 true。
9. reason 为 40-120 字；what_will_go_wrong / what_could_make_it_work 各 40-160 字。`;

function buildUserPrompt(context) {
  const isBatch = Array.isArray(context.pairs) && context.pairs.length > 1;

  if (isBatch) {
    return `请分析以下匹配批次中每一对关系的风险，输出严格 JSON。

## 批次上下文
${JSON.stringify(context.batchContext || {}, null, 2)}

## 配对列表
${JSON.stringify(context.pairs || [], null, 2)}

## 输出 JSON 格式（字段名必须完全一致）
{
  "risk_assessments": [
    {
      "member_a": "idA",
      "member_b": "idB",
      "risk_level": "medium",
      "warning_type": "communication",
      "high_score_low_fit": true,
      "low_score_high_potential": false,
      "reason": "40-120字",
      "what_will_go_wrong": "40-160字",
      "what_could_make_it_work": "40-160字"
    }
  ]
}`;
  }

  return `请分析以下两人关系风险，输出严格 JSON。

## 匹配上下文（score 只读对照，不得改写）
${JSON.stringify(context.matchContext || {}, null, 2)}

## A 用户画像
${JSON.stringify(context.memberA || {}, null, 2)}

## B 用户画像
${JSON.stringify(context.memberB || {}, null, 2)}

## 66 题测评摘要
${JSON.stringify(context.assessmentSummary || {}, null, 2)}

## 本周心情
${JSON.stringify(context.weeklyMood || {}, null, 2)}

## 历史反馈（如有）
${JSON.stringify(context.historicalFeedback || {}, null, 2)}

## 输出 JSON 格式（字段名必须完全一致，不得增减）
{
  "risk_level": "low|medium|high",
  "warning_type": "emotional|values|communication|lifestyle",
  "high_score_low_fit": false,
  "low_score_high_potential": false,
  "reason": "40-120字说明",
  "what_will_go_wrong": "40-160字",
  "what_could_make_it_work": "40-160字"
}`;
}

module.exports = {
  SYSTEM_PROMPT,
  buildUserPrompt,
};
