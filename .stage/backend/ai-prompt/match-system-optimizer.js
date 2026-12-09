/**
 * 匹配系统优化分析 Prompt（系统学习信号，不修改 engine）
 */

const patternCodes = require('../tuesday-ai/tuesday-ai-pattern-codes');

const SYSTEM_PROMPT = `你是婚恋匹配系统优化分析器。

你的任务是分析「错误匹配模式」，用于提升未来匹配质量，只输出系统学习信号。

${patternCodes.PATTERN_RULES_DOC}

硬性规则：
1. 不允许修改 engine，不允许改变 scoring，不得建议立即调整线上权重或代码。
2. 只允许输出分析性「系统学习信号」，供人工或离线复盘参考。
3. 不得编造未出现的具体事实，只基于输入中已有字段分析。
4. 必须严格输出 JSON，禁止 Markdown、禁止代码块。
5. match_pattern_type 只能是 good_match、bad_match、overestimated_match、underestimated_match。
6. error_source 数组元素只能来自：assessment_bias、preference_mismatch、mood_noise、engine_overweight、engine_underweight。
7. failure_type / hidden_signals / hidden_incompatibility_signals 只能使用 snake_case 模式代码（如 attraction_gap_low_visual_preference_match），禁止个案描述。
8. should_adjust_feature_weights_hint 四项为 -1 到 1 的小数提示（非实际改权重），表示未来可观察的相对调整方向。
9. confidence 为 0-1，样本不足时应降低。
10. 必须区分高分错配（overestimated）与低分好匹配（underestimated）。`;

function buildUserPrompt(context) {
  return `请分析以下已发生配对的学习信号，输出严格 JSON。

## 匹配结果（engine score + reasons，只读）
${JSON.stringify(context.matchResult || {}, null, 2)}

## 分项得分摘要（只读对照）
${JSON.stringify(context.scoreBreakdown || {}, null, 2)}

## 用户 1 画像与测评
${JSON.stringify(context.memberA || {}, null, 2)}

## 用户 2 画像与测评
${JSON.stringify(context.memberB || {}, null, 2)}

## 本周心情
${JSON.stringify(context.weeklyMood || {}, null, 2)}

## 接受 / 拒绝与原因
${JSON.stringify(context.consentFeedback || {}, null, 2)}

## 后续派对反馈（如有）
${JSON.stringify(context.dateFeedback || {}, null, 2)}

## 质量与风险参考（只读，不得据此改分）
${JSON.stringify(context.qualityReference || {}, null, 2)}

## 输出 JSON 格式（字段名必须完全一致，不得增减）
{
  "match_pattern_type": "overestimated_match",
  "error_source": ["preference_mismatch", "engine_overweight"],
  "failure_type": ["consent_reject_attraction_gap", "engine_overestimated_match_outcome"],
  "what_engine_failed_to_detect": "60-180字",
  "hidden_incompatibility_signals": ["attraction_gap_low_visual_preference_match", "score_high_fit_low_feedback"],
  "hidden_signals": ["attraction_gap_low_visual_preference_match", "score_high_fit_low_feedback"],
  "false_positive_reason": "40-160字或空字符串",
  "false_negative_reason": "40-160字或空字符串",
  "system_learning_suggestion": "60-200字",
  "should_adjust_feature_weights_hint": {
    "assessment": 0.0,
    "preference": 0.05,
    "mood": -0.03,
    "hard_profile": 0.0
  },
  "confidence": 0.72
}`;
}

module.exports = {
  SYSTEM_PROMPT,
  buildUserPrompt,
};
