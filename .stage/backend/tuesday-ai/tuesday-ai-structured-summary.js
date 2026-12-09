/**
 * 结构化匹配总结：[核心原因] + [行为证据] + [匹配机制解释]
 *
 * 格式：
 * “本次匹配失败/成功主要由于XXX；关键行为信号为XXX；规则匹配与真实互动之间存在XXX偏差。”
 */

const PATTERN_LABELS = {
  consent_reject_attraction_gap: '吸引力与视觉偏好预期不一致',
  consent_reject_communication_gap: '沟通节奏与互动方式不匹配',
  consent_reject_values_gap: '价值观或生活目标存在分歧',
  consent_reject_personality_clash: '性格相处模式存在冲突',
  consent_reject_reality_gap: '线下见面感受与资料预期存在落差',
  consent_reject_after_high_score: '高规则分下仍出现明确拒绝表态',
  engine_overestimated_match_outcome: '规则引擎高估了真实相处契合度',
  engine_underestimated_match_outcome: '规则引擎低估了线下互动正向信号',
  mutual_consent_accept_continue: '双方均表达继续了解意愿',
  repeat_accept_cross_match_history: '历史多次接受匹配的行为模式较稳定',
  attraction_gap_low_visual_preference_match: '视觉偏好与吸引力信号不一致',
  communication_speed_mismatch_async_vs_fast: '沟通节奏一快一慢的不匹配',
  score_high_fit_low_feedback: '高分配对与弱/负向互动反馈背离',
  score_low_fit_high_feedback: '低分配对与正向互动反馈背离',
  mood_positive_vs_reject_behavior: '积极心情表达与拒绝行为不一致',
  preference_declared_vs_accepted_behavior: '声明偏好与实际接受行为不一致',
  insufficient_interaction_signal_data: '真实互动反馈样本不足',
};

const STRUCTURED_SUMMARY_RE = /本次匹配(?:失败|成功|结果待定)主要由于.+；关键行为信号为.+；规则匹配与真实互动之间存在.+偏差。/;

function boundedString(value, max = 280) {
  const s = String(value || '').trim();
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

function labelForPattern(code) {
  const key = String(code || '').trim();
  if (!key) return '';
  return PATTERN_LABELS[key] || key.replace(/_/g, ' ');
}

function labelsForPatterns(codes = [], fallback = '') {
  const arr = (Array.isArray(codes) ? codes : [codes])
    .map(labelForPattern)
    .filter(Boolean);
  if (arr.length) return arr.slice(0, 3).join('、');
  return fallback;
}

/**
 * @param {'success'|'failure'|'pending'} outcome
 */
function formatStructuredSummary(outcome, coreReason, behaviorEvidence, mechanismGap) {
  const verb = outcome === 'success' ? '成功' : outcome === 'failure' ? '失败' : '结果待定';
  const core = boundedString(coreReason || '互动反馈与相处信号尚未形成稳定结论', 90);
  const behavior = boundedString(behaviorEvidence || '真实互动反馈样本不足', 90);
  const mechanism = boundedString(mechanismGap || '待更多线下互动后验证', 90);
  return `本次匹配${verb}主要由于${core}；关键行为信号为${behavior}；规则匹配与真实互动之间存在${mechanism}偏差。`;
}

function isStructuredSummary(text) {
  return STRUCTURED_SUMMARY_RE.test(String(text || '').trim());
}

function inferOutcome({
  success,
  failure,
  weekEvidence,
  rejectFb,
  acceptBoth,
} = {}) {
  if (success === true) return 'success';
  if (failure === true) return 'failure';
  if (acceptBoth) return 'success';
  if (rejectFb || weekEvidence?.anyRejected) return 'failure';
  return 'pending';
}

/**
 * 从模式代码与反馈上下文生成结构化 summary
 */
function buildMatchSummaryFromContext(ctx = {}) {
  const week = ctx.weekEvidence || {};
  const failureTypes = ctx.failure_type || ctx.failureTypes || [];
  const hiddenSignals = ctx.hidden_signals || ctx.hiddenSignals || [];
  const successTypes = ctx.successTypes || [];

  const outcome = ctx.outcome
    || inferOutcome({
      success: ctx.isSuccess ?? ctx.isTruePositive,
      failure: ctx.isFailure ?? ctx.isFalsePositive ?? week.anyRejected,
      weekEvidence: week,
      rejectFb: ctx.rejectFb,
      acceptBoth: week.bothAccepted,
    });

  const coreReason = ctx.coreReason
    || labelsForPatterns(
      outcome === 'success' ? successTypes : failureTypes,
      outcome === 'success'
        ? '双方反馈与互动信号方向较一致'
        : outcome === 'failure'
          ? '真实反馈与继续交往意愿偏弱'
          : '反馈样本不足需继续观察'
    );

  const behaviorEvidence = ctx.behaviorEvidence
    || labelsForPatterns(
      hiddenSignals.length ? hiddenSignals : failureTypes,
      week.interactionSignals?.slice(0, 2).join('、')
        || labelsForPatterns(successTypes, 'tuesday_match_feedback 样本有限')
    );

  let mechanismGap = ctx.mechanismGap;
  if (!mechanismGap) {
    if (failureTypes.includes('engine_overestimated_match_outcome')
      || hiddenSignals.includes('score_high_fit_low_feedback')) {
      mechanismGap = '规则评分偏高而真实互动反馈偏弱';
    } else if (failureTypes.includes('engine_underestimated_match_outcome')
      || hiddenSignals.includes('score_low_fit_high_feedback')) {
      mechanismGap = '规则评分偏低而真实互动反馈偏强';
    } else if (hiddenSignals.includes('preference_declared_vs_accepted_behavior')) {
      mechanismGap = '声明偏好与实际接受行为不一致';
    } else if (week.hasFeedback) {
      mechanismGap = '规则对照与反馈信号基本一致';
    } else {
      mechanismGap = '规则推断与线下互动结果尚待验证';
    }
  }

  return formatStructuredSummary(outcome, coreReason, behaviorEvidence, mechanismGap);
}

function ensureStructuredSummary(text, ctx = {}) {
  const raw = String(text || '').trim();
  if (isStructuredSummary(raw)) return boundedString(raw, 280);
  return buildMatchSummaryFromContext(ctx);
}

const SUMMARY_FORMAT_DOC = `summary 类叙事字段（recommendation_strategy.reason、why_this_match_worked_or_failed、why_this_relationship_will_work_or_fail）必须采用结构：[核心原因] + [行为证据] + [匹配机制解释]。
固定句式：“本次匹配失败/成功/结果待定主要由于XXX；关键行为信号为XXX；规则匹配与真实互动之间存在XXX偏差。”
- 有明确正向反馈用「成功」；有拒绝/负向反馈用「失败」；样本不足用「结果待定」。
- XXX 须为可复用模式描述，禁止个案化（如「他觉得她不好看」）。`;

module.exports = {
  PATTERN_LABELS,
  STRUCTURED_SUMMARY_RE,
  SUMMARY_FORMAT_DOC,
  formatStructuredSummary,
  isStructuredSummary,
  buildMatchSummaryFromContext,
  ensureStructuredSummary,
  labelForPattern,
  labelsForPatterns,
};
