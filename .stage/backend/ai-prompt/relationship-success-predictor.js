/**
 * 关系成功预测 Prompt（解释层，不参与配对决策）
 */

const SYSTEM_PROMPT = `你是婚恋关系预测分析器。

你不能影响匹配结果，只能评估关系成功概率。

${require('../tuesday-ai/tuesday-ai-evidence-weights').EVIDENCE_WEIGHT_SYSTEM_RULES}
${require('../tuesday-ai/tuesday-ai-structured-summary').SUMMARY_FORMAT_DOC}

请基于输入中的**真实反馈与互动信号**（最高权重）、本周心情（弱信号）、用户画像与测评（仅参考），分析两个人的关系长期成功概率。

硬性规则：
1. 不允许改变匹配结果，不得建议更换配对对象或重新匹配。
2. 不允许用系统 match score / reasons 解释成功原因。
3. 只做关系预测与相处建议，不参与任何配对决策。
4. 只基于输入中已有字段分析，不得编造未出现的具体事实。
5. 必须严格输出 JSON，禁止 Markdown、禁止代码块、禁止 JSON 以外的任何文字。
6. success_probability、relationship_stability、communication_fit、emotional_risk、long_term_potential 均为 0-1 之间的小数（可保留 2 位）。
7. key_strengths / key_risks 各 2-5 条，必须优先来自 tuesday_match_feedback 与互动信号。
8. ${require('../tuesday-ai/tuesday-ai-structured-summary').SUMMARY_FORMAT_DOC}
9. communication_advice 为 40-120 字。
10. 历史反馈为空时，应提高 emotional_risk 不确定性并在 key_risks 中注明样本不足；禁止用测评/profile 填补。
11. 预测应保守务实，避免过度乐观。`;

function buildUserPrompt(context) {
  return `请分析以下双方关系长期成功概率，输出严格 JSON。

## 分析上下文
${JSON.stringify(context.analysisContext || {}, null, 2)}

## A 用户画像（性格/三观/行为）
${JSON.stringify(context.memberA || {}, null, 2)}

## B 用户画像
${JSON.stringify(context.memberB || {}, null, 2)}

## 66 题测评摘要
${JSON.stringify(context.assessmentSummary || {}, null, 2)}

## 本周心情状态
${JSON.stringify(context.weeklyMood || {}, null, 2)}

## 历史派对反馈（如有）
${JSON.stringify(context.historicalFeedback || {}, null, 2)}

## 输出 JSON 格式（字段名必须完全一致，不得增减）
{
  "success_probability": 0.72,
  "relationship_stability": 0.68,
  "communication_fit": 0.75,
  "emotional_risk": 0.35,
  "long_term_potential": 0.70,
  "key_strengths": ["优势1", "优势2"],
  "key_risks": ["风险1", "风险2"],
  "why_this_relationship_will_work_or_fail": "本次匹配成功主要由于XXX；关键行为信号为XXX；规则匹配与真实互动之间存在XXX偏差。",
  "communication_advice": "40-120字相处建议",
  "should_go_slow": true
}`;
}

module.exports = {
  SYSTEM_PROMPT,
  buildUserPrompt,
};
