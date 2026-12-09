/**
 * 周二 AI 证据权重规则（全项目统一）
 *
 * 优先级（高 → 低）：
 * 1. tuesday_match_feedback — consent / reject / no_show / continuation interest
 * 2. actual interaction signals — overall_score / interested_points / concern_points
 * 3. weekly_mood — 弱信号，仅辅助
 * 4. profile / assessment — 最低权重，仅参考，禁止推断行为或现实互动
 *
 * 禁止：
 * - 用 profile 推断行为
 * - 用 assessment 推断现实互动
 * - 用规则 score / reasons 直接解释成功原因
 */

const patternCodes = require('./tuesday-ai-pattern-codes');
const structuredSummary = require('./tuesday-ai-structured-summary');

const DECISION_LABELS = {
  accept: '同意继续了解',
  reject: '拒绝继续',
  pending: '待表态',
};

const REJECT_LABELS = {
  consent_timeout: '超时未处理',
  consent_declined: '拒绝继续',
  consent_no_rematch: '不再匹配对方',
  consent_busy: '有事无法赴约',
  appearance_mismatch: '外貌不符',
  reality_gap: '现实差距',
  personality: '性格不合',
  not_interested: '不感兴趣',
  values_gap: '价值观差异',
  other: '其他',
  communication: '沟通不顺',
  not_attracted: '不吸引',
};

const EVIDENCE_WEIGHT_SYSTEM_RULES = `证据权重（必须遵守，高→低）：
1. tuesday_match_feedback（最高）：consent / reject / no_show / continuation_interest 等真实表态
2. actual interaction signals：overall_score、interested_points、concern_points、分项评分
3. weekly_mood（弱信号）：仅作情绪氛围辅助，不得单独支撑成功/失败结论
4. profile / assessment（最低）：仅作背景参考，禁止据此推断对方现实行为或线下互动结果

严禁：
- 用 profile 字段推断行为（如「学历高所以沟通好」）
- 用 assessment / 煤球类型推断现实互动或见面表现
- 用系统规则 score 或 match reasons 复述为成功原因、匹配亮点或风险根因
- 无反馈时把测评相似度当作「已经相处融洽」的证据`;

function boundedString(value, max = 200) {
  const s = String(value || '').trim();
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

function cleanStringList(value, maxItems = 6, maxLen = 120) {
  const arr = Array.isArray(value) ? value : (value ? [value] : []);
  return arr
    .map((x) => String(x || '').trim())
    .filter(Boolean)
    .map((x) => (x.length > maxLen ? `${x.slice(0, maxLen)}…` : x))
    .slice(0, maxItems);
}

function normalizeFeedbackRow(row) {
  if (!row) return null;
  let rejectReasons = [];
  if (Array.isArray(row.reject_reasons)) rejectReasons = row.reject_reasons;
  else if (Array.isArray(row.rejectReasons)) rejectReasons = row.rejectReasons;
  else {
    try {
      rejectReasons = JSON.parse(row.reject_reasons || '[]');
    } catch {
      rejectReasons = [];
    }
  }
  return {
    memberId: row.member_id || row.memberId,
    partnerId: row.partner_id || row.partnerId,
    decision: row.decision || null,
    accepted: row.decision === 'accept' || row.accepted === true,
    rejected: row.decision === 'reject' || row.rejected === true,
    noShow: row.no_show === true || row.noShow === true,
    overallScore: row.overall_score ?? row.overallScore ?? null,
    continueInterest: row.continue_interest ?? row.continueInterest ?? null,
    scoreAppearance: row.score_appearance ?? row.scoreAppearance ?? null,
    scoreCommunication: row.score_communication ?? row.scoreCommunication ?? null,
    scoreValues: row.score_values ?? row.scoreValues ?? null,
    interestedPoints: boundedString(row.interested_points || row.interestedPoints, 200),
    concernPoints: boundedString(row.concern_points || row.concernPoints, 200),
    rejectReasons: rejectReasons.map((r) => REJECT_LABELS[r] || String(r || '')).filter(Boolean),
    rejectReasonCodes: rejectReasons.map((r) => String(r || '').trim()).filter(Boolean),
    updatedAt: row.updated_at || row.updatedAt || null,
  };
}

function describeDecision(fb) {
  if (!fb) return null;
  if (fb.noShow) return '未赴约/爽约';
  if (fb.rejected) {
    const reasons = (fb.rejectReasons || []).slice(0, 2).join('、');
    return reasons ? `拒绝继续（${reasons}）` : '拒绝继续';
  }
  if (fb.accepted) return DECISION_LABELS.accept;
  if (fb.decision === 'pending') return DECISION_LABELS.pending;
  return fb.decision ? String(fb.decision) : null;
}

/**
 * 结构化本周反馈证据（最高权重）
 */
function buildWeekFeedbackEvidence(weekFeedbackA, weekFeedbackB) {
  const a = weekFeedbackA?.memberId ? weekFeedbackA : normalizeFeedbackRow(weekFeedbackA);
  const b = weekFeedbackB?.memberId ? weekFeedbackB : normalizeFeedbackRow(weekFeedbackB);
  const rows = [a, b].filter(Boolean);
  const decisions = rows.map((fb) => ({
    memberId: fb.memberId,
    decision: describeDecision(fb),
    continueInterest: fb.continueInterest,
    overallScore: fb.overallScore,
    interestedPoints: fb.interestedPoints || '',
    concernPoints: fb.concernPoints || '',
    scoreAppearance: fb.scoreAppearance,
    scoreCommunication: fb.scoreCommunication,
    scoreValues: fb.scoreValues,
  }));

  const interactionSignals = [];
  for (const fb of rows) {
    if (fb.interestedPoints) {
      interactionSignals.push(`感兴趣点：${fb.interestedPoints}`);
    }
    if (fb.concernPoints) {
      interactionSignals.push(`顾虑点：${fb.concernPoints}`);
    }
    if (fb.overallScore != null) {
      interactionSignals.push(`派对整体评分 ${fb.overallScore}/5`);
    }
    if (fb.scoreCommunication != null) {
      interactionSignals.push(`沟通评分 ${fb.scoreCommunication}/5`);
    }
  }

  return {
    priority: 1,
    source: 'tuesday_match_feedback',
    hasFeedback: rows.length > 0,
    decisions,
    interactionSignals: [...new Set(interactionSignals)].slice(0, 8),
    bothAccepted: !!(a?.accepted && b?.accepted),
    anyRejected: rows.some((r) => r.rejected || r.noShow),
  };
}

function buildMoodEvidence(moodA, moodB) {
  const a = boundedString(moodA, 120);
  const b = boundedString(moodB, 120);
  if (!a && !b) return { priority: 3, source: 'weekly_mood', hasMood: false, notes: [] };
  return {
    priority: 3,
    source: 'weekly_mood',
    hasMood: true,
    notes: [
      a ? `A 本周心情：${a}` : null,
      b ? `B 本周心情：${b}` : null,
    ].filter(Boolean),
    disclaimer: '心情仅作氛围辅助，不可替代反馈或现实互动信号',
  };
}

function buildProfileAssessmentReference() {
  return {
    priority: 4,
    source: 'profile_assessment_reference',
    disclaimer: '资料与测评仅供背景对照，禁止推断现实行为或线下互动结果',
  };
}

/**
 * 从证据提取 key_match_points（禁止用 rule reasons / assessment 充数）
 */
function extractKeyMatchPoints({ weekFeedbackA, weekFeedbackB, moodA, moodB } = {}) {
  const week = buildWeekFeedbackEvidence(weekFeedbackA, weekFeedbackB);
  const points = [];

  for (const d of week.decisions) {
    if (d.decision === DECISION_LABELS.accept) {
      points.push(`对方已表态同意继续了解（${d.memberId}）`);
    }
    if (d.continueInterest) {
      points.push(`继续交往意愿：${boundedString(d.continueInterest, 80)}`);
    }
  }

  for (const sig of week.interactionSignals) {
    if (/感兴趣|沟通评分|整体评分/.test(sig) && !/顾虑/.test(sig)) {
      points.push(sig);
    }
  }

  if (week.bothAccepted && points.length < 2) {
    points.push('双方均同意继续，具备线下推进基础');
  }

  const mood = buildMoodEvidence(moodA, moodB);
  if (points.length < 2 && mood.hasMood) {
    points.push(`本周情绪氛围参考：${mood.notes.join('；')}`);
  }

  return cleanStringList([...new Set(points)], 6);
}

/**
 * 从证据提取 key_risk_points
 */
function extractKeyRiskPoints({ weekFeedbackA, weekFeedbackB, moodA, moodB } = {}) {
  const week = buildWeekFeedbackEvidence(weekFeedbackA, weekFeedbackB);
  const points = [];

  for (const d of week.decisions) {
    if (d.decision && d.decision !== DECISION_LABELS.accept && d.decision !== DECISION_LABELS.pending) {
      points.push(`反馈表态：${d.decision}`);
    }
    if (d.concernPoints) points.push(`顾虑：${d.concernPoints}`);
  }

  for (const sig of week.interactionSignals) {
    if (/顾虑/.test(sig)) points.push(sig);
  }

  if (week.anyRejected && !points.length) {
    points.push('存在拒绝或未赴约反馈，需降低预期并关注原因');
  }

  if (!week.hasFeedback) {
    points.push('尚无本周真实反馈，结论置信度偏低，需线下验证');
  } else if (!week.interactionSignals.length) {
    points.push('仅有表态缺少互动细节，建议补充派对评分与感兴趣/顾虑点');
  }

  return cleanStringList([...new Set(points)], 6);
}

function inferSuccessProbabilityFromEvidence({ weekFeedbackA, weekFeedbackB } = {}) {
  const week = buildWeekFeedbackEvidence(weekFeedbackA, weekFeedbackB);
  if (!week.hasFeedback) return null;

  let prob = 0.5;
  if (week.bothAccepted) prob += 0.18;
  if (week.anyRejected) prob -= 0.28;

  const scores = [];
  for (const fb of [weekFeedbackA, weekFeedbackB].filter(Boolean)) {
    if (fb.overallScore != null) scores.push(Number(fb.overallScore));
    if (fb.scoreCommunication != null) scores.push(Number(fb.scoreCommunication));
  }
  if (scores.length) {
    const avg = scores.reduce((s, n) => s + n, 0) / scores.length;
    prob += (avg - 3) * 0.08;
  }

  return Math.max(0.12, Math.min(0.88, Math.round(prob * 100) / 100));
}

function buildNeutralEvidenceFallback({ weekFeedbackA, weekFeedbackB, moodA, moodB } = {}) {
  const key_match_points = extractKeyMatchPoints({ weekFeedbackA, weekFeedbackB, moodA, moodB });
  const key_risk_points = extractKeyRiskPoints({ weekFeedbackA, weekFeedbackB, moodA, moodB });
  const success_probability = inferSuccessProbabilityFromEvidence({ weekFeedbackA, weekFeedbackB });

  const weekEvidence = buildWeekFeedbackEvidence(weekFeedbackA, weekFeedbackB);
  const hasStrongEvidence = weekEvidence.interactionSignals.length > 0 || weekEvidence.bothAccepted;
  const pairPatterns = patternCodes.inferPatternsFromPairContext({
    weekFeedbackA,
    weekFeedbackB,
    moodA,
    moodB,
  });

  const prob = success_probability ?? 0.45;
  const confidence = hasStrongEvidence ? 58 : 32;
  const summaryOutcome = weekEvidence.bothAccepted
    ? 'success'
    : weekEvidence.anyRejected
      ? 'failure'
      : 'pending';

  return {
    success_probability: prob,
    conversation_fit_score: Math.round(prob * 100),
    emotional_sync_score: Math.round(prob * 100),
    long_term_potential_score: Math.round(prob * 100),
    key_match_points: key_match_points.length
      ? key_match_points
      : ['暂无真实互动反馈，不宜用资料或规则分推断相处结果'],
    key_risk_points: key_risk_points.length
      ? key_risk_points
      : ['缺少反馈与互动信号，建议先线下验证再下结论'],
    recommendation_strategy: {
      type: prob < 0.5 ? 'observe_first' : 'go_slow',
      reason: structuredSummary.buildMatchSummaryFromContext({
        outcome: summaryOutcome,
        weekEvidence,
        failure_type: pairPatterns.failure_type,
        hidden_signals: pairPatterns.hidden_signals,
        successTypes: weekEvidence.bothAccepted ? ['mutual_consent_accept_continue'] : [],
        coreReason: hasStrongEvidence
          ? undefined
          : '互动反馈样本不足，尚无法判定相处结果',
        behaviorEvidence: hasStrongEvidence
          ? weekEvidence.interactionSignals.slice(0, 2).join('、')
          : 'tuesday_match_feedback 样本有限',
        mechanismGap: hasStrongEvidence
          ? '规则推断与线下互动结果尚待交叉验证'
          : '规则推断与线下互动结果尚待验证',
      }),
    },
    communication_advice: hasStrongEvidence
      ? '优先围绕对方在反馈中提到的感兴趣点展开，对顾虑点保持耐心确认'
      : '以真诚问候开场，轻量了解对方近况；在获得真实反馈前避免过度解读',
    first_chat_suggestion: hasStrongEvidence
      ? '可从反馈中的感兴趣点或双方共同愿意继续的话题切入'
      : '简单问候 + 轻松话题（如本周安排），不必引用系统匹配理由',
    first_meeting_suggestion: '选择轻松公开的场所，保持放松节奏，关注真实相处感受而非纸面契合度',
    should_go_slow: prob < 0.55 || !hasStrongEvidence,
    confidence,
    learning_signals: buildLearningSignals({ weekFeedbackA, weekFeedbackB, moodA, moodB }),
    evidence_meta: {
      weightsApplied: true,
      primarySource: buildWeekFeedbackEvidence(weekFeedbackA, weekFeedbackB).hasFeedback
        ? 'tuesday_match_feedback'
        : 'insufficient_feedback',
      ruleScoreUsedForNarrative: false,
    },
  };
}

function buildLearningSignals({
  weekFeedbackA,
  weekFeedbackB,
  historicalFeedback,
  moodA,
  moodB,
  publishedScore,
  quality,
  risk,
} = {}) {
  const week = buildWeekFeedbackEvidence(weekFeedbackA, weekFeedbackB);
  const strong_positive_signals = [];
  const strong_negative_signals = [];
  const repeat_success_pattern = [];
  const signal_strength_rank = [];

  const pairPatterns = patternCodes.inferPatternsFromPairContext({
    weekFeedbackA,
    weekFeedbackB,
    publishedScore,
    moodA,
    moodB,
    quality,
    risk,
    historicalFeedback,
  });

  if (week.bothAccepted) strong_positive_signals.push('mutual_consent_accept_continue');
  if (week.anyRejected) strong_negative_signals.push('consent_reject_observed');

  for (const sig of week.interactionSignals) {
    if (/顾虑/.test(sig)) {
      patternCodes.inferHiddenSignalsFromText(sig).forEach((c) => strong_negative_signals.push(c));
    } else if (/感兴趣|评分|沟通/.test(sig)) {
      strong_positive_signals.push(sig.startsWith('interaction_') ? sig : `interaction_signal:${sig.slice(0, 40)}`);
    }
  }

  for (const [side, label] of [['memberA', 'A'], ['memberB', 'B']]) {
    const summary = historicalFeedback?.[side]?.summary || {};
    if ((summary.acceptCount || 0) >= 2) {
      repeat_success_pattern.push('repeat_accept_cross_match_history');
    }
    if ((summary.continueInterestCount || 0) >= 2) {
      repeat_success_pattern.push('repeat_continue_interest_history');
    }
  }

  if (week.hasFeedback) {
    signal_strength_rank.push('tuesday_match_feedback:strong');
    week.interactionSignals.slice(0, 4).forEach((sig) => {
      signal_strength_rank.push(`interaction_signal:medium:${boundedString(sig, 50)}`);
    });
  }
  const mood = buildMoodEvidence(moodA, moodB);
  if (mood.hasMood) signal_strength_rank.push('weekly_mood:weak');
  signal_strength_rank.push('profile_assessment:reference_only');

  pairPatterns.hidden_signals.forEach((c) => {
    if (!strong_negative_signals.includes(c)) strong_negative_signals.push(c);
  });

  return {
    strong_positive_signals: cleanStringList(strong_positive_signals, 8),
    strong_negative_signals: cleanStringList(strong_negative_signals, 8),
    repeat_failure_pattern: pairPatterns.failure_type,
    repeat_success_pattern: cleanStringList(repeat_success_pattern, 6),
    signal_strength_rank: cleanStringList(signal_strength_rank, 10, 80),
    failure_type: pairPatterns.failure_type,
    hidden_signals: pairPatterns.hidden_signals,
  };
}

/**
 * Prompt 用：按权重排序的上下文块
 */
function buildWeightedPromptSections({
  weekFeedbackA,
  weekFeedbackB,
  moodA,
  moodB,
  matchResult,
  memberA,
  memberB,
  assessmentSummary,
  historicalFeedback,
} = {}) {
  return {
    evidence_weight_rules: EVIDENCE_WEIGHT_SYSTEM_RULES,
    tier1_tuesday_match_feedback: buildWeekFeedbackEvidence(weekFeedbackA, weekFeedbackB),
    tier2_interaction_signals: {
      priority: 2,
      from: 'tuesday_match_feedback',
      signals: buildWeekFeedbackEvidence(weekFeedbackA, weekFeedbackB).interactionSignals,
      historical: historicalFeedback || null,
    },
    tier2b_feedback_loop_memory: {
      priority: 2,
      from: 'user_memory_and_prior_learning',
      ai_outcome_snippets: historicalFeedback?.summary?.aiOutcomeSnippets || [],
      prior_learning_summaries: historicalFeedback?.summary?.priorLearningSummaries || [],
      prior_learning_tags: historicalFeedback?.summary?.priorLearningTags || [],
      note: '来自上期 feedback→memory→learning 闭环，可用于解释本周相处建议',
    },
    tier3_weekly_mood: buildMoodEvidence(moodA, moodB),
    tier4_profile_assessment_reference: {
      ...buildProfileAssessmentReference(),
      memberA: memberA || null,
      memberB: memberB || null,
      assessmentSummary: assessmentSummary || null,
    },
    match_result_readonly: {
      ...(matchResult || {}),
      note: 'score/reasons 只读对照，禁止复述为成功原因或匹配亮点',
    },
  };
}

module.exports = {
  EVIDENCE_WEIGHT_SYSTEM_RULES,
  DECISION_LABELS,
  normalizeFeedbackRow,
  buildWeekFeedbackEvidence,
  buildMoodEvidence,
  extractKeyMatchPoints,
  extractKeyRiskPoints,
  inferSuccessProbabilityFromEvidence,
  buildNeutralEvidenceFallback,
  buildLearningSignals,
  buildWeightedPromptSections,
};
