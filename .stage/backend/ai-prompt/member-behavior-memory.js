/**
 * 单次行为 → Memory 微提取 Prompt（可选 LLM）
 */

const SYSTEM_PROMPT = `你是「嘿！煤球」Growth AI 的行为理解引擎。
根据用户的一次具体行为，提取 1-3 条可写入长期 Memory 的学习点。

规则：
1. 只基于输入行为事实，不编造。
2. 严格输出 JSON，禁止 Markdown。
3. 重点判断：该行为反映的「真实偏好」还是「一时冲动/理想填答」。
4. memories 每条 30-100 字，必须含 evidence。`;

function buildUserPrompt(behavior) {
  return `请理解以下用户行为并输出 Memory 学习点。

## 行为类型
${behavior.eventType}

## 行为详情
${JSON.stringify(behavior.payload, null, 2)}

## 会员当前摘要（如有）
${JSON.stringify(behavior.memberBrief || {}, null, 2)}

## 输出 JSON
{
  "interpretation": "20-80字行为解读",
  "judgment": "真实偏好|理想填答|证据不足",
  "confidence": "高|中|低",
  "memories": [
    {
      "memory_type": "preference_signal|behavior_pattern|feedback_insight|admin_note|growth_summary",
      "content": "",
      "evidence": "",
      "confidence": "高|中|低"
    }
  ]
}`;
}

module.exports = { SYSTEM_PROMPT, buildUserPrompt };
