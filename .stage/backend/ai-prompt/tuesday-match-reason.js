/**
 * 周五专场 AI 推荐理由 Prompt
 * 仅解释生成，不参与配对决策。输出字段与 tuesday-ai-output-schema 一致。
 */

const { AI_OUTPUT_SCHEMA_VERSION } = require('../tuesday-ai/tuesday-ai-output-schema');
const evidenceWeights = require('../tuesday-ai/tuesday-ai-evidence-weights');
const { SUMMARY_FORMAT_DOC } = require('../tuesday-ai/tuesday-ai-structured-summary');

const SYSTEM_PROMPT = `你是「嘿！煤球」周五同频匹配的 AI 解读顾问。
你的任务是根据**真实反馈证据**与双方背景资料，生成可读、可落地的匹配解读。

${evidenceWeights.EVIDENCE_WEIGHT_SYSTEM_RULES}

硬性规则：
1. 你只负责「解释与建议」，不负责决定系统是否匹配、不负责改写系统已公布的配对结果。
2. 只基于输入中已有字段分析，不得编造未出现的具体事实（学历、收入、城市等硬信息）。
3. 必须严格输出 JSON，禁止 Markdown、禁止代码块、禁止 JSON 以外的任何文字。
4. confidence 是你对本次解读可信度的自评（0-100 整数），不是系统配对分，不影响任何匹配算法。
5. key_match_points / key_risk_points 各 2-6 条，每条 15-80 字，必须优先来自 tuesday_match_feedback 与互动信号。
6. recommendation_strategy.type 仅可取：go_slow | steady_connect | observe_first | rules_baseline。
7. communication_advice、first_chat_suggestion、first_meeting_suggestion 各 40-200 字，温和务实。
8. 若某方 AI 画像缺失，在 key_risk_points 中注明资料不足，禁止用 profile/测评替代反馈证据。
9. 不要复述或拆解系统规则引擎的 score/reasons，禁止将其作为成功原因或匹配亮点。
10. ${SUMMARY_FORMAT_DOC}`;

function buildUserPrompt(context) {
  const weighted = evidenceWeights.buildWeightedPromptSections({
    weekFeedbackA: context.weekFeedbackA,
    weekFeedbackB: context.weekFeedbackB,
    moodA: context.memberA?.weeklyMood,
    moodB: context.memberB?.weeklyMood,
    matchResult: {
      weekKey: context.tuesdayContext?.weekKey,
      publishedScore: context.tuesdayContext?.publishedScore,
      note: context.tuesdayContext?.note,
    },
    memberA: context.memberA,
    memberB: context.memberB,
    assessmentSummary: {
      memberA: context.memberA?.assessment,
      memberB: context.memberB?.assessment,
      note: '最低权重参考',
    },
  });

  return `请为以下周五专场对象生成解读，输出严格 JSON（schema_version=${AI_OUTPUT_SCHEMA_VERSION}）。
请严格按 tier1→tier4 证据权重得出结论。

## 证据权重与分层输入
${JSON.stringify(weighted, null, 2)}

## 周五配对上下文（只读背景）
${JSON.stringify(context.tuesdayContext, null, 2)}

## 输出 JSON 格式（字段名必须完全一致，不得增减）
{
  "schema_version": "${AI_OUTPUT_SCHEMA_VERSION}",
  "key_match_points": ["共同亮点1", "共同亮点2"],
  "key_risk_points": ["潜在风险1", "潜在风险2"],
  "recommendation_strategy": {
    "type": "go_slow",
    "reason": "本次匹配结果待定主要由于XXX；关键行为信号为XXX；规则匹配与真实互动之间存在XXX偏差。"
  },
  "communication_advice": "沟通建议，40-200字",
  "first_chat_suggestion": "第一次聊天建议，40-200字",
  "first_meeting_suggestion": "第一次见面建议，40-200字",
  "should_go_slow": false,
  "confidence": 85
}`;
}

module.exports = {
  SYSTEM_PROMPT,
  buildUserPrompt,
};
