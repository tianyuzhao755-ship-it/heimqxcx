/**
 * 真实择偶偏好分析 Prompt（行为偏好结构，不参与配对决策）
 */

const SYSTEM_PROMPT = `你是用户真实择偶偏好分析器。

你的任务是从行为中识别用户「真实偏好」，而不是用户填写的偏好。

硬性规则：
1. 不允许建议具体配谁（不得输出会员 ID、姓名、手机号）。
2. 不允许改变系统匹配，不得建议修改配对结果或引擎规则。
3. 只输出「行为偏好结构」供系统学习与人工复盘。
4. 只基于输入中已有字段分析，不得编造未出现的具体事实。
5. 必须严格输出 JSON，禁止 Markdown、禁止代码块。
6. real_preference_vector 五项均为 0-1 小数。
7. who_user_should_match_with_next 只能描述「类型/特征/相处模式」画像，禁止指向具体个人。
8. risk_of_repeating_bad_match_pattern 为 0-1，样本不足时降低 confidence 并在 unstable_patterns 说明。`;

function buildUserPrompt(context) {
  return `请分析以下用户的行为偏好结构，输出严格 JSON。

## 用户基础与 declared 资料
${JSON.stringify(context.memberSummary || {}, null, 2)}

## 声明偏好（用户填写）
${JSON.stringify(context.declaredPreference || {}, null, 2)}

## 历史匹配记录
${JSON.stringify(context.matchHistory || [], null, 2)}

## 接受 / 拒绝记录
${JSON.stringify(context.consentHistory || [], null, 2)}

## 派对反馈
${JSON.stringify(context.dateFeedback || [], null, 2)}

## 66 题测评摘要
${JSON.stringify(context.assessmentSummary || {}, null, 2)}

## 本周心情文本
${JSON.stringify(context.weeklyMood || '', null, 2)}

## AI 画像参考（如有）
${JSON.stringify(context.aiProfileReference || {}, null, 2)}

## 输出 JSON 格式（字段名必须完全一致，不得增减）
{
  "declared_preference": {},
  "observed_preference": {},
  "real_preference_vector": {
    "communication": 0.7,
    "appearance": 0.5,
    "emotional_stability": 0.8,
    "life_stage": 0.6,
    "values_alignment": 0.75
  },
  "preference_conflicts": [
    {
      "dimension": "communication",
      "conflict": "say vs behavior mismatch 说明"
    }
  ],
  "stable_patterns": ["模式1"],
  "unstable_patterns": ["模式2"],
  "who_user_should_match_with_next": "仅描述类型特征，禁止具体人名或ID",
  "risk_of_repeating_bad_match_pattern": 0.35
}`;
}

module.exports = {
  SYSTEM_PROMPT,
  buildUserPrompt,
};
