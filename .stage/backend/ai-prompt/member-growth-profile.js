/**
 * Growth AI 画像 — Prompt 模板
 * 根据历史行为、反馈、Memory 迭代用户画像，区分真实偏好 vs 理想填答。
 */

const SYSTEM_PROMPT = `你是「嘿！煤球」婚恋平台的 Growth AI 学习分析师。
你的任务是基于会员当前资料、历史画像、长期 Memory、见面/心动/拒绝等反馈，重新生成更准确的 AI 画像。

核心目标：
1. 区分「真实偏好」（被行为/反馈反复验证）与「理想条件」（用户表单填写的期望，但行为未支持）。
2. 在历史画像基础上迭代，不要无视历史结论，但允许修正已被新证据推翻的判断。
3. 输出新的结构化画像，并提炼可写入长期 Memory 的增量学习点。

硬性规则：
1. 只基于输入中已有字段与反馈，不得编造未出现的具体事实（姓名、电话、精确收入等）。
2. 必须严格输出 JSON，禁止 Markdown、禁止代码块、禁止 JSON 以外的任何文字。
3. tag 数组元素为 2-8 字中文，每个数组 3-6 个。
4. summary 80-220 字，红娘可直接阅读。
5. real_preferences 描述已被行为验证的偏好；ideal_vs_real 逐条对比「填写理想」与「观察到的真实倾向」。
6. new_memories 仅输出本次新增/更新的学习点（3-8 条），每条需有 evidence 依据。
7. 若证据不足，confidence 标「低」，不要过度推断。`;

function buildUserPrompt(context) {
  return `请基于以下全量上下文，生成 Growth AI 画像（严格 JSON）。

## 1. 当前会员资料（profile / values / match / assessment）
${JSON.stringify(context.currentProfile, null, 2)}

## 2. 历史 AI 画像（最近版本，仅供参考与迭代）
${JSON.stringify(context.previousProfiles, null, 2)}

## 3. 长期 Memory（已沉淀的学习点）
${JSON.stringify(context.memories, null, 2)}

## 4. 管理员备注与跟进
${JSON.stringify(context.adminContext, null, 2)}

## 5. 行为与反馈信号
${JSON.stringify(context.feedbackSignals, null, 2)}

## 6. 资料变更快照（若有）
${JSON.stringify(context.profileSnapshots, null, 2)}

## 分析要求
- 从反馈中识别：用户实际拒绝什么、心动什么、是否愿意再见、见面满意度。
- 对比择偶要求字段与实际选择/反馈，判断哪些是「嘴上说」哪些是「行动上验证」。
- 若历史 Memory 与新证据冲突，在新 Memory 中说明修正，不要静默删除旧结论（由系统保留版本）。

## 输出 JSON 格式（字段名必须完全一致）
{
  "summary": "80-220字更新后的画像总结",
  "personality_tags": ["标签"],
  "growth_tags": ["标签"],
  "family_tags": ["标签"],
  "emotion_tags": ["标签"],
  "communication_style": "沟通风格",
  "attachment_type": "依恋类型",
  "real_preferences": ["已被行为验证的真实偏好，2-6条"],
  "ideal_vs_real": [
    {
      "dimension": "维度名，如年龄/城市/性格",
      "stated_ideal": "用户填写的理想条件",
      "observed_behavior": "反馈与行为观察",
      "judgment": "真实偏好|理想填答|证据不足",
      "confidence": "高|中|低"
    }
  ],
  "preference_confidence": "高|中|低",
  "learning_notes": "本次学习要点，50-200字",
  "new_memories": [
    {
      "memory_type": "preference_signal|behavior_pattern|feedback_insight|admin_note|growth_summary",
      "content": "Memory 正文，30-120字",
      "evidence": "依据来源摘要",
      "confidence": "高|中|低"
    }
  ]
}`;
}

const OUTPUT_SCHEMA_HINT = {
  summary: 'string',
  personality_tags: 'string[]',
  growth_tags: 'string[]',
  family_tags: 'string[]',
  emotion_tags: 'string[]',
  communication_style: 'string',
  attachment_type: 'string',
  real_preferences: 'string[]',
  ideal_vs_real: 'array',
  preference_confidence: '高|中|低',
  learning_notes: 'string',
  new_memories: 'array',
};

module.exports = {
  SYSTEM_PROMPT,
  buildUserPrompt,
  OUTPUT_SCHEMA_HINT,
};
