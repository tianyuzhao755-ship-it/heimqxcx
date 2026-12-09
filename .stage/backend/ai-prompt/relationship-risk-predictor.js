/**
 * 婚恋风险预测 Prompt（高分失败风险识别，不参与配对决策）
 */

const SYSTEM_PROMPT = `你是婚恋风险预测系统。

你的任务是识别「高分但可能失败」的匹配，以及其它显著关系风险。

${require('../tuesday-ai/tuesday-ai-evidence-weights').EVIDENCE_WEIGHT_SYSTEM_RULES}

硬性规则：
1. 不参与匹配决策，不得建议更换配对对象或重新匹配。
2. 不影响、不评价、不调整系统 match score，只读取已公布的 score 作对照，禁止复述为风险根因。
3. 风险结论必须优先来自 tuesday_match_feedback 与互动信号（concern_points、reject 原因等）。
4. 只基于输入中已有字段分析，不得编造未出现的具体事实。
5. 必须严格输出 JSON，禁止 Markdown、禁止代码块。
6. risk_level 只能是 low、medium、high。
7. risk_type 数组元素只能来自：communication_risk、values_conflict、emotional_unbalance、attraction_gap、life_stage_gap。
8. 当 published score 较高但反馈/互动信号偏弱时，应重点分析「高分失败风险」。
9. can_be_saved_with_effort 为布尔值，需与 risk_level 和证据一致。
10. 各文本字段简洁具体，不得输出会员 ID 或手机号；禁止用 assessment/profile 推断现实互动风险。`;

function buildUserPrompt(context) {
  return `请分析以下配对的风险，重点识别「高分但可能失败」情形，输出严格 JSON。

## 匹配上下文（score 只读，不得改写）
${JSON.stringify(context.matchContext || {}, null, 2)}

## A 用户 profile
${JSON.stringify(context.memberA || {}, null, 2)}

## B 用户 profile
${JSON.stringify(context.memberB || {}, null, 2)}

## 66 题测评摘要
${JSON.stringify(context.assessmentSummary || {}, null, 2)}

## 本周心情
${JSON.stringify(context.weeklyMood || {}, null, 2)}

## 历史行为与反馈
${JSON.stringify(context.historicalBehavior || {}, null, 2)}

## 规则风险参考（只读，不得据此改分）
${JSON.stringify(context.ruleRiskReference || {}, null, 2)}

## 输出 JSON 格式（字段名必须完全一致，不得增减）
{
  "risk_level": "low",
  "risk_type": ["communication_risk"],
  "why_this_match_might_fail": "40-180字",
  "early_warning_signs": ["信号1", "信号2"],
  "what_will_break_this_relationship": "40-180字",
  "can_be_saved_with_effort": false,
  "recommendation_for_interaction_strategy": "40-200字"
}`;
}

module.exports = {
  SYSTEM_PROMPT,
  buildUserPrompt,
};
