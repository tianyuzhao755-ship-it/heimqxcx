/**
 * AI 匹配结果 vs 真实反馈 学习追踪
 *
 * 只写 user_memory（success_label / failure_reason），不经过 behavior loop
 */

const db = require('../db');

function boundedString(value, max = 300) {
  return String(value || '').trim().slice(0, max);
}

function clampPct(n) {
  const x = parseInt(n, 10);
  if (!Number.isFinite(x)) return null;
  return Math.max(0, Math.min(100, x));
}

function extractAiSuccessProbability(jsonResult) {
  const j = jsonResult && typeof jsonResult === 'object' ? jsonResult : {};
  const rel = j.relationship_prediction || j.relationshipPrediction || {};
  const raw = j.success_probability ?? rel.success_probability;
  if (raw == null) return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return n <= 1 ? n : n / 100;
}

function normalizeFeedbackFields(feedback = {}, resultRow = {}) {
  const decision = feedback.decision === 'reject' ? 'reject' : 'accept';
  const continueInterest = feedback.continue_interest != null
    ? !!feedback.continue_interest
    : !!feedback.continueInterest;
  const overallScore = feedback.overall_score ?? feedback.overallScore ?? null;
  const ruleScore = clampPct(resultRow?.score ?? feedback.rule_score ?? feedback.ruleScore);
  const arrivalStatus = feedback.arrival_status ?? feedback.arrivalStatus ?? null;

  return {
    decision,
    continue_interest: continueInterest,
    overall_score: overallScore,
    score: ruleScore,
    concern_points: boundedString(feedback.concern_points || feedback.concernPoints, 200),
    interested_points: boundedString(feedback.interested_points || feedback.interestedPoints, 200),
    arrival_status: arrivalStatus,
  };
}

function classifyOutcome(fields) {
  const { continue_interest: continueInterest, overall_score: overallScore, arrival_status: arrivalStatus } = fields;
  if (overallScore != null) {
    if (overallScore >= 4 && continueInterest) return 'positive';
    if (overallScore <= 2 || !continueInterest) return 'negative';
    return 'mixed';
  }
  if (arrivalStatus === 'no_show') return 'negative';
  if (arrivalStatus === 'confirmed') return 'positive';
  if (fields.decision === 'reject') return 'negative';
  if (continueInterest) return 'positive';
  if (!continueInterest) return 'negative';
  return 'unknown';
}

function buildFailureReason(fields, aiSuccess, outcome) {
  const parts = [];
  if (fields.concern_points) parts.push(`顾虑：${fields.concern_points}`);
  if (!fields.continue_interest) parts.push('不愿继续了解');
  if (fields.overall_score != null && fields.overall_score <= 2) {
    parts.push(`整体感受评分偏低（${fields.overall_score}/5）`);
  }
  if (fields.score != null && fields.score >= 68 && aiSuccess != null && aiSuccess >= 0.6) {
    parts.push('规则高分且 AI 预测偏乐观，与实际负面反馈背离');
  }
  if (outcome === 'negative' && aiSuccess != null && aiSuccess >= 0.55) {
    parts.push('AI 成功概率偏高，未能预判见面落差');
  }
  if (!parts.length) return '见面反馈与 AI 预测方向不一致';
  return parts.join('；');
}

function deriveSuccessLabel(fields, aiSuccess, outcome) {
  if (fields.arrival_status === 'no_show') return 'arrival_no_show';
  if (fields.arrival_status === 'confirmed' && fields.overall_score == null) {
    return aiSuccess != null ? 'arrival_confirmed_pending_date_feedback' : 'arrival_confirmed';
  }
  if (aiSuccess == null) return 'insufficient_ai_data';

  const aiPositive = aiSuccess >= 0.6;
  const aiNegative = aiSuccess < 0.45;

  if (outcome === 'positive' && aiPositive) return 'ai_prediction_confirmed';
  if (outcome === 'positive' && aiNegative) return 'ai_underestimated';
  if (outcome === 'negative' && aiPositive) return 'ai_overestimated';
  if (outcome === 'negative' && aiNegative) return 'ai_risk_confirmed';
  if (outcome === 'mixed') return 'ai_partial_match';
  return 'outcome_unclear';
}

function buildMemoryContent(fields, successLabel, failureReason, aiSuccess) {
  const aiPct = aiSuccess != null ? `${Math.round(aiSuccess * 100)}%` : '—';
  const parts = [
    `AI结果学习：${successLabel}`,
    `意向 ${fields.decision}`,
    `规则分 ${fields.score ?? '—'}`,
    `AI成功概率 ${aiPct}`,
  ];
  if (fields.arrival_status) parts.push(`到场 ${fields.arrival_status}`);
  if (fields.overall_score != null) parts.push(`见面评分 ${fields.overall_score}/5`);
  parts.push(fields.continue_interest ? '愿继续了解' : '不愿继续了解');
  if (failureReason) parts.push(`原因：${failureReason}`);
  return boundedString(parts.join('；'), 480);
}

/**
 * @param {object} input
 * @param {string} input.memberId
 * @param {string} input.partnerId
 * @param {string} input.weekKey
 * @param {object} input.feedback 保存后的反馈行或 payload
 * @param {object} [input.resultRow] tuesday_match_results 行
 */
async function trackAIOutcome(input = {}) {
  const memberId = String(input.memberId || '').trim();
  const partnerId = String(input.partnerId || '').trim();
  const weekKey = String(input.weekKey || '').slice(0, 10);
  if (!memberId || !partnerId || !weekKey) {
    return { skipped: true, reason: 'missing_ids' };
  }

  const fields = normalizeFeedbackFields(input.feedback || {}, input.resultRow || {});
  const outcome = classifyOutcome(fields);

  let aiSuccess = null;
  try {
    const stored = await db.getAiMatchIntelligenceResultForPair(memberId, partnerId, weekKey);
    aiSuccess = extractAiSuccessProbability(stored?.jsonResult);
  } catch (err) {
    console.warn('[tuesday-ai-outcome-tracker] intelligence load failed:', err.message);
  }

  const success_label = deriveSuccessLabel(fields, aiSuccess, outcome);
  const failure_reason = (success_label === 'ai_overestimated' || success_label === 'ai_risk_confirmed')
    ? buildFailureReason(fields, aiSuccess, outcome)
    : (outcome === 'negative' ? buildFailureReason(fields, aiSuccess, outcome) : '');

  const profile = await db.getUserAiProfile(memberId);
  const profileVersion = profile?.version || 0;

  const memoryEntry = {
    memory_type: 'ai_outcome',
    content: buildMemoryContent(fields, success_label, failure_reason, aiSuccess),
    evidence: `ai_outcome:week:${weekKey}:pair:${partnerId}`,
    confidence: aiSuccess != null ? '高' : '中',
    success_label,
    failure_reason: boundedString(failure_reason, 400),
    decision: fields.decision,
    score: fields.score,
    continue_interest: fields.continue_interest,
    overall_score: fields.overall_score,
    ai_success_probability: aiSuccess,
    outcome_class: outcome,
    week_key: weekKey,
    partner_id: partnerId,
    arrival_status: fields.arrival_status || null,
  };

  const saved = await db.appendUserMemoryEntries(memberId, {
    profileVersion,
    requestId: `ai-outcome-${weekKey}-${Date.now()}`,
    entries: [memoryEntry],
  });

  console.info(
    `[tuesday-ai-outcome-tracker] member=${memberId} week=${weekKey} label=${success_label}`
  );

  return {
    ok: true,
    memberId,
    weekKey,
    success_label,
    failure_reason,
    memoriesAdded: saved.length,
  };
}

function trackAIOutcomeAsync(input = {}) {
  setImmediate(() => {
    trackAIOutcome(input).catch((err) => {
      console.warn('[tuesday-ai-outcome-tracker] track failed:', err.message);
    });
  });
}

module.exports = {
  extractAiSuccessProbability,
  normalizeFeedbackFields,
  deriveSuccessLabel,
  trackAIOutcome,
  trackAIOutcomeAsync,
};
