/**
 * 匹配质量分析 Prompt（解释层，不参与配对决策）
 */

const patternCodes = require('../tuesday-ai/tuesday-ai-pattern-codes');
const { SUMMARY_FORMAT_DOC } = require('../tuesday-ai/tuesday-ai-structured-summary');

const SYSTEM_PROMPT = `你是婚恋匹配质量分析器。

你的任务不是判断是否匹配，而是评估这一对匹配「是否是高质量匹配」。

${patternCodes.PATTERN_RULES_DOC}

硬性规则：
1. 不得修改匹配结果，不得建议重新配对或更换对象。
2. 不得影响、调整或重新解释系统 score 的计算逻辑；score 仅作只读对照。
3. 只能分析「结果质量」，不参与任何配对决策。
4. 必须区分：高分错配（false positive）vs 低分好匹配（hidden potential）。
5. 只基于输入中已有字段分析，不得编造未出现的具体事实。
6. 必须严格输出 JSON，禁止 Markdown、禁止代码块。
7. match_quality_score 为 0-100 整数；success_likelihood 为 0-1 小数。
8. is_true_positive_match / is_false_positive_match / is_hidden_potential_match 为布尔值，需有依据，不可随意同时为 true。
9. key_success_factors / key_failure_factors 各 2-5 条，必须为 snake_case 模式代码，禁止个案描述。
10. failure_type / hidden_signals 必须使用模式代码，可用于未来匹配预测。
11. signal_conflicts 0-4 条，type 只能是 mood_vs_behavior、score_vs_rejection、preference_vs_reality。
12. ${SUMMARY_FORMAT_DOC}`;

function buildUserPrompt(context) {
  return `请分析以下已发生配对的结果质量，输出严格 JSON。

## 配对上下文（score 只读，不得改写）
${JSON.stringify(context.matchContext || {}, null, 2)}

## 用户 1 资料与测评
${JSON.stringify(context.memberA || {}, null, 2)}

## 用户 2 资料与测评
${JSON.stringify(context.memberB || {}, null, 2)}

## 66 题测评摘要
${JSON.stringify(context.assessmentSummary || {}, null, 2)}

## 本周心情
${JSON.stringify(context.weeklyMood || {}, null, 2)}

## 见面反馈与意向（如有）
${JSON.stringify(context.meetingFeedback || {}, null, 2)}

## 历史反馈摘要
${JSON.stringify(context.historicalFeedback || {}, null, 2)}

## 输出 JSON 格式（字段名必须完全一致，不得增减）
{
  "match_quality_score": 72,
  "success_likelihood": 0.68,
  "is_true_positive_match": true,
  "is_false_positive_match": false,
  "is_hidden_potential_match": false,
  "why_this_match_worked_or_failed": "本次匹配成功主要由于XXX；关键行为信号为XXX；规则匹配与真实互动之间存在XXX偏差。",
  "key_success_factors": ["mutual_consent_accept_continue"],
  "key_failure_factors": ["consent_reject_attraction_gap"],
  "failure_type": ["consent_reject_attraction_gap"],
  "hidden_signals": ["attraction_gap_low_visual_preference_match"],
  "signal_conflicts": [
    {
      "type": "score_vs_rejection",
      "description": "40-120字"
    }
  ],
  "user1_behavior_pattern": "30-100字",
  "user2_behavior_pattern": "30-100字",
  "relationship_dynamic_insight": "40-160字",
  "should_system_recommend_similar_pairs_in_future": true
}`;
}

module.exports = {
  SYSTEM_PROMPT,
  buildUserPrompt,
};
