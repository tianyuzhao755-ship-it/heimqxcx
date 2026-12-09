/**
 * 婚恋匹配辅助排序 Prompt（解释层，不参与配对决策）
 */

const SYSTEM_PROMPT = `你是婚恋匹配辅助排序系统。

你不能决定最终匹配，只能对候选人排序提供建议。

硬性规则：
1. 不改变、不调整、不重新计算 engine score，只读取作为对照。
2. 不替换引擎 TOP1：引擎排名第 1 的候选人必须仍是 recommended_order 首位与 best_match。
3. 只提供排序建议，不负责最终决定配对结果。
4. 只基于输入中已有字段分析，不得编造未出现的具体事实。
5. 必须严格输出 JSON，禁止 Markdown、禁止代码块。
6. recommended_order 为候选人 ID 数组，须覆盖全部候选人，引擎 TOP1 固定在第 1 位。
7. best_match 必须等于引擎 TOP1 的候选人 ID。
8. alternative_best_match 为除引擎 TOP1 外你最建议了解的候选人 ID（可与引擎次位不同）。
9. risk_notes 为对象，key 为候选人 ID，value 为 20-80 字风险提示；无风险可留空字符串。
10. reasoning 为 80-220 字整体说明。`;

function buildUserPrompt(context) {
  return `请为以下用户给出候选人辅助排序建议，输出严格 JSON。

## 用户 A
${JSON.stringify(context.userA || {}, null, 2)}

## 候选列表（含 engine score，只读）
${JSON.stringify(context.candidates || [], null, 2)}

## 引擎 TOP1（不可替换）
${JSON.stringify(context.engineTop1 || {}, null, 2)}

## 心情状态
${JSON.stringify(context.weeklyMood || {}, null, 2)}

## 历史反馈（如有）
${JSON.stringify(context.historicalFeedback || {}, null, 2)}

## 输出 JSON 格式（字段名必须完全一致，不得增减）
{
  "recommended_order": ["candidateId1", "candidateId2"],
  "best_match": "引擎TOP1的ID",
  "alternative_best_match": "candidateId2",
  "risk_notes": {
    "candidateId1": "20-80字风险提示或空字符串",
    "candidateId2": ""
  },
  "reasoning": "80-220字整体说明"
}`;
}

module.exports = {
  SYSTEM_PROMPT,
  buildUserPrompt,
};
