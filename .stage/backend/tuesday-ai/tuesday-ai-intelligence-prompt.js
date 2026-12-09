/**
 * 周二匹配智能预测 Prompt（只做预测，不参与配对、不改 match result）
 */

const { AI_OUTPUT_SCHEMA_VERSION } = require('./tuesday-ai-output-schema');
const evidenceWeights = require('./tuesday-ai-evidence-weights');
const { SUMMARY_FORMAT_DOC } = require('./tuesday-ai-structured-summary');

const SYSTEM_PROMPT = `你是周二匹配智能预测分析器。

你的任务是基于已发生的匹配结果与**真实反馈证据**，输出关系相处预测与建议。

${evidenceWeights.EVIDENCE_WEIGHT_SYSTEM_RULES}

硬性规则：
1. 不允许编造数据：只基于输入中已有字段分析，不得虚构未出现的学历、收入、城市、见面经历等具体事实。
2. 不允许改变 match result：不得建议更换配对、重新匹配、调整系统 score 或 reasons。
3. 只做预测：输出成功概率、沟通/情绪契合度、风险点与相处建议，不参与任何配对决策。
4. 必须严格输出 JSON，禁止 Markdown、禁止代码块、禁止 JSON 以外的任何文字。
5. match result 中的 score 与 reasons 为系统已公布只读结果，仅供对照，不得改写、重算、复述为成功原因或匹配亮点。
6. success_probability 为 0-1 小数；conversation_fit_score / emotional_sync_score / long_term_potential_score / confidence 为 0-100 整数。
7. key_risk_points / key_match_points 各 2-6 条，每条 10-50 字，必须来自 tier1/tier2 反馈与互动信号；无反馈时注明样本不足。
8. recommendation_strategy.type 仅可取：go_slow | steady_connect | observe_first | rules_baseline。
9. communication_advice、first_chat_suggestion、first_meeting_suggestion 各 40-200 字，温和务实、可落地。
10. 历史反馈为空时，应降低 confidence 并在 key_risk_points 中注明「历史反馈样本不足」，禁止用测评/profile 填补。
11. learning_signals 五字段必填（可为空数组）；signal_strength_rank 按证据权重 tier1→tier4 排序。
12. 预测应保守务实，避免过度乐观。
13. ${SUMMARY_FORMAT_DOC}`;

/**
 * @param {object} context
 */
function buildUserPrompt(context) {
  const weighted = evidenceWeights.buildWeightedPromptSections({
    weekFeedbackA: context.feedbackHistory?.weekFeedbackA || context.weekFeedbackA,
    weekFeedbackB: context.feedbackHistory?.weekFeedbackB || context.weekFeedbackB,
    moodA: context.weeklyMood?.memberA,
    moodB: context.weeklyMood?.memberB,
    matchResult: context.matchResult,
    memberA: context.memberA,
    memberB: context.memberB,
    assessmentSummary: context.assessmentSummary,
    historicalFeedback: context.feedbackHistory?.historical || context.historicalFeedback,
  });

  return `请基于以下输入做关系预测，输出严格 JSON（schema_version=${AI_OUTPUT_SCHEMA_VERSION}）。
请严格按 tier1→tier4 证据权重得出结论。

## 证据权重与分层输入（按优先级排列）
${JSON.stringify(weighted, null, 2)}

## 输出 JSON 格式（字段名必须完全一致，不得增减）
{
  "schema_version": "${AI_OUTPUT_SCHEMA_VERSION}",
  "success_probability": 0.72,
  "conversation_fit_score": 75,
  "emotional_sync_score": 68,
  "long_term_potential_score": 70,
  "key_risk_points": ["风险点1", "风险点2"],
  "key_match_points": ["亮点1", "亮点2"],
  "recommendation_strategy": {
    "type": "steady_connect",
    "reason": "本次匹配成功主要由于XXX；关键行为信号为XXX；规则匹配与真实互动之间存在XXX偏差。"
  },
  "communication_advice": "40-200字沟通建议",
  "first_chat_suggestion": "40-200字第一次聊天建议",
  "first_meeting_suggestion": "40-200字第一次见面建议",
  "should_go_slow": false,
  "confidence": 72,
  "learning_signals": {
    "strong_positive_signals": ["强正向信号1"],
    "strong_negative_signals": ["强负向信号1"],
    "repeat_failure_pattern": ["consent_reject_attraction_gap"],
    "repeat_success_pattern": ["repeat_accept_cross_match_history"],
    "signal_strength_rank": ["tuesday_match_feedback:strong", "weekly_mood:weak", "profile_assessment:reference_only"],
    "failure_type": ["consent_reject_communication_gap"],
    "hidden_signals": ["communication_speed_mismatch_async_vs_fast", "attraction_gap_low_visual_preference_match"]
  }
}`;
}

/**
 * 组装标准 Prompt 上下文（供调用方传入 buildUserPrompt）
 */
function buildPromptContext({
  memberA,
  memberB,
  assessmentA,
  assessmentB,
  assessmentSummary,
  moodA,
  moodB,
  weeklyMood,
  matchResult,
  resultRow,
  feedbackHistory,
  historicalFeedback,
  weekFeedbackA,
  weekFeedbackB,
} = {}) {
  const row = matchResult || resultRow || {};
  return {
    memberA: memberA || null,
    memberB: memberB || null,
    weekFeedbackA: weekFeedbackA || feedbackHistory?.weekFeedbackA || null,
    weekFeedbackB: weekFeedbackB || feedbackHistory?.weekFeedbackB || null,
    assessmentSummary: assessmentSummary || {
      memberA: assessmentA || memberA?.assessment || null,
      memberB: assessmentB || memberB?.assessment || null,
      note: '最低权重参考，禁止推断现实互动',
    },
    weeklyMood: weeklyMood || {
      memberA: moodA ?? '',
      memberB: moodB ?? '',
      note: '弱信号，仅辅助',
    },
    matchResult: {
      weekKey: String(row.week_key || row.weekKey || '').slice(0, 10) || null,
      memberA: row.member_a_id || row.memberAId || memberA?.memberId || null,
      memberB: row.member_b_id || row.memberBId || memberB?.memberId || null,
      score: row.score != null ? row.score : null,
      reasons: Array.isArray(row.reasons)
        ? row.reasons
        : (row.reasons ? row.reasons : []),
      note: '只读对照，禁止复述 score/reasons 为成功原因',
    },
    feedbackHistory: feedbackHistory || historicalFeedback || {
      weekFeedbackA: weekFeedbackA || null,
      weekFeedbackB: weekFeedbackB || null,
      historical: historicalFeedback || null,
    },
  };
}

module.exports = {
  SYSTEM_PROMPT,
  buildUserPrompt,
  buildPromptContext,
};
