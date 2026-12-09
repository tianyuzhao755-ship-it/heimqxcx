/**
 * 匹配质量分析器
 *
 * 评估已发生配对的结果质量（非配对决策）
 * 输入：测评、资料、心情、score、见面反馈、接受/拒绝
 * 输出：match_quality_score、true/false positive、hidden potential 等
 *
 * 不修改匹配结果、不影响 score。
 */

const db = require('../db');
const aiService = require('../ai-service');
const assessmentModel = require('../assessment');
const { buildMemberContext } = require('../member-ai-profile');
const { buildMemberBundle } = require('../member-ai-match-reason');
const predictor = require('./relationship-success-predictor');
const mismatchDetector = require('./ai-mismatch-detector');
const qualityPrompt = require('../ai-prompt/match-quality-analyzer');
const patternCodes = require('./tuesday-ai-pattern-codes');
const structuredSummary = require('./tuesday-ai-structured-summary');

const MAX_PARSE_RETRY = 2;
const HISTORY_LIMIT = 12;

const HIGH_SCORE = 68;
const LOW_SCORE = 58;
const CONFLICT_TYPES = ['mood_vs_behavior', 'score_vs_rejection', 'preference_vs_reality'];

function clampPct(n) {
  const x = parseInt(n, 10);
  if (!Number.isFinite(x)) return 0;
  return Math.max(0, Math.min(100, x));
}

function clamp01(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return 0;
  if (x > 1) return Math.max(0, Math.min(1, x / 100));
  return Math.max(0, Math.min(1, x));
}

function boundedString(value, max = 300) {
  const s = String(value || '').trim();
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

function cleanStringList(value, maxItems = 6, maxLen = 80) {
  const arr = Array.isArray(value) ? value : (value ? [value] : []);
  return arr
    .map((x) => String(x || '').trim())
    .filter(Boolean)
    .map((x) => (x.length > maxLen ? `${x.slice(0, maxLen)}…` : x))
    .slice(0, maxItems);
}

function normalizePairIds(memberAId, memberBId) {
  const a = String(memberAId || '').trim();
  const b = String(memberBId || '').trim();
  if (!a || !b) return null;
  return a <= b ? [a, b] : [b, a];
}

function enrichAssessmentSnapshot(member) {
  if (!member?.assessment) return null;
  let enriched = member.assessment;
  try {
    enriched = assessmentModel.enrichAssessment(member.assessment, { member }) || member.assessment;
  } catch (_) {
    enriched = member.assessment;
  }
  return {
    meiqiuType: enriched.meiqiuType?.name || enriched.meiqiuType?.code || null,
    reliability: enriched.reliability || null,
    dimensions: enriched.dimensions || null,
    reportSummary: enriched.report?.summaryForMatchmaker
      || enriched.analysis?.loveStyle
      || enriched.report?.summary
      || null,
  };
}

function buildMemberSnapshot(member, aiProfile) {
  const ctx = buildMemberContext(member);
  const bundle = buildMemberBundle(member, aiProfile || null);
  return {
    memberId: member.memberId,
    profile: ctx.profile,
    values: ctx.values,
    match: ctx.partnerRequirements,
    assessment: enrichAssessmentSnapshot(member),
    aiProfile: bundle.aiProfile,
  };
}

function mapFeedbackRow(row) {
  if (!row) return null;
  return {
    memberId: row.member_id,
    partnerId: row.partner_id,
    decision: row.decision,
    accepted: row.decision === 'accept',
    rejected: row.decision === 'reject',
    overallScore: row.overall_score,
    continueInterest: row.continue_interest,
    scoreAppearance: row.score_appearance,
    scoreCommunication: row.score_communication,
    scoreValues: row.score_values,
    interestedPoints: row.interested_points || '',
    concernPoints: row.concern_points || '',
    rejectReasons: row.reject_reasons || [],
    updatedAt: row.updated_at?.toISOString?.() || row.updated_at,
  };
}

function summarizeBehaviorPattern(summary = {}, label = '该用户') {
  const samples = (summary.tuesdayCount || 0) + (summary.dateFeedbackCount || 0);
  if (!samples) return `${label}暂无足够历史反馈，行为模式待观察`;

  const parts = [];
  const decisions = (summary.acceptCount || 0) + (summary.rejectCount || 0);
  if (decisions) {
    const acceptRate = Math.round(((summary.acceptCount || 0) / decisions) * 100);
    parts.push(`历史意向接受率约 ${acceptRate}%`);
  }
  if (summary.avgOverallScore != null) parts.push(`见面评分均分 ${summary.avgOverallScore}/5`);
  if (summary.avgDateSatisfaction != null) parts.push(`派对满意度均分 ${summary.avgDateSatisfaction}/5`);
  if (summary.recentConcernSamples?.length) {
    parts.push(`近期顾虑：${summary.recentConcernSamples[0].slice(0, 40)}`);
  }
  return boundedString(parts.join('；') || `${label}反馈样本 ${samples} 条`, 120);
}

function buildSignalConflicts({
  publishedScore,
  weekFeedbackA,
  weekFeedbackB,
  moodA,
  moodB,
  risk,
  assessmentWarnings,
}) {
  const conflicts = [];
  const rejectFb = [weekFeedbackA, weekFeedbackB].find((fb) => fb?.rejected);

  if (publishedScore >= HIGH_SCORE && rejectFb) {
    conflicts.push({
      type: 'score_vs_rejection',
      description: boundedString(
        `系统 score ${publishedScore} 偏高，但 ${rejectFb.memberId} 已拒绝，存在高分错配信号`,
        140
      ),
    });
  }

  const positiveMood = /开心|期待|不错|放松|积极|好/.test(`${moodA} ${moodB}`);
  if (positiveMood && rejectFb) {
    conflicts.push({
      type: 'mood_vs_behavior',
      description: boundedString(
        '本周心情偏积极，但实际反馈为拒绝或顾虑，情绪表达与行为不一致',
        140
      ),
    });
  }

  const prefMiss = (assessmentWarnings || []).some((w) => /偏好|择偶|期待|不符/.test(String(w)));
  const concern = [weekFeedbackA, weekFeedbackB].find((fb) => fb?.concernPoints);
  if (prefMiss || concern) {
    conflicts.push({
      type: 'preference_vs_reality',
      description: boundedString(
        concern?.concernPoints
          || assessmentWarnings?.[0]
          || '择偶期待与现实感受存在落差',
        140
      ),
    });
  }

  if (risk?.high_score_low_fit && !conflicts.some((c) => c.type === 'score_vs_rejection')) {
    conflicts.push({
      type: 'score_vs_rejection',
      description: boundedString(risk.reason || '规则分与 AI 契合度背离', 140),
    });
  }

  return conflicts.slice(0, 4);
}

function analyzeMatchQualityRuleBased(context) {
  const {
    resultRow,
    memberA,
    memberB,
    prediction,
    risk,
    weekFeedbackA,
    weekFeedbackB,
    moodA,
    moodB,
    historicalFeedback,
  } = context;

  const publishedScore = clampPct(resultRow?.score);
  const aiFitScore = clampPct(risk?.ai_fit_score ?? risk?.components?.predictor ?? 50);
  const successLikelihood = clamp01(prediction?.success_probability ?? 0.5);
  const scoreGap = publishedScore - aiFitScore;

  const highScoreLowFit = risk?.high_score_low_fit
    ?? (publishedScore >= HIGH_SCORE && (aiFitScore <= 52 || scoreGap >= 18));
  const hiddenPotential = risk?.low_score_high_potential
    ?? (publishedScore < LOW_SCORE && aiFitScore >= 62);

  const rejectFb = [weekFeedbackA, weekFeedbackB].find((fb) => fb?.rejected);
  const acceptBoth = weekFeedbackA?.accepted && weekFeedbackB?.accepted;
  const anyPositiveFb = [weekFeedbackA, weekFeedbackB].some(
    (fb) => fb?.accepted || (fb?.overallScore != null && fb.overallScore >= 4)
  );

  const isFalsePositive = highScoreLowFit || (!!rejectFb && publishedScore >= HIGH_SCORE);
  const isHiddenPotential = hiddenPotential && !rejectFb;
  const isTruePositive = publishedScore >= HIGH_SCORE
    && aiFitScore >= 58
    && !isFalsePositive
    && (acceptBoth || anyPositiveFb || (!weekFeedbackA && !weekFeedbackB && successLikelihood >= 0.55));

  let matchQualityScore = clampPct(
    aiFitScore * 0.35
    + successLikelihood * 100 * 0.30
    + (acceptBoth ? 20 : anyPositiveFb ? 12 : 0)
    + (rejectFb ? -18 : 0)
    + (hiddenPotential ? 5 : 0)
  );

  if (isFalsePositive) matchQualityScore = Math.min(matchQualityScore, 52);
  if (isTruePositive) matchQualityScore = Math.max(matchQualityScore, 68);

  const assessmentWarnings = [
    ...(prediction?.signals?.communication?.warnings || []),
    ...(risk?.signals || []),
  ];

  const signalConflicts = buildSignalConflicts({
    publishedScore,
    weekFeedbackA,
    weekFeedbackB,
    moodA,
    moodB,
    risk,
    assessmentWarnings,
  });

  const pairPatterns = patternCodes.inferPatternsFromPairContext({
    weekFeedbackA,
    weekFeedbackB,
    publishedScore,
    moodA,
    moodB,
    quality: {
      is_false_positive_match: isFalsePositive,
      is_hidden_potential_match: isHiddenPotential,
      signal_conflicts: signalConflicts,
    },
    risk,
    historicalFeedback,
  });

  const keyFailureFactors = pairPatterns.failure_type.length
    ? pairPatterns.failure_type
    : (isFalsePositive ? ['engine_overestimated_match_outcome'] : []);

  const keySuccessFactors = cleanStringList([
    acceptBoth ? 'mutual_consent_accept_continue' : null,
    isTruePositive ? 'true_positive_quality_alignment' : null,
    isHiddenPotential ? 'hidden_potential_low_score_positive_feedback' : null,
  ]);

  const summaryOutcome = acceptBoth || isTruePositive
    ? 'success'
    : (rejectFb || isFalsePositive)
      ? 'failure'
      : 'pending';

  const why = structuredSummary.buildMatchSummaryFromContext({
    outcome: summaryOutcome,
    isTruePositive,
    isFalsePositive,
    rejectFb: !!rejectFb,
    weekEvidence: {
      bothAccepted: acceptBoth,
      anyRejected: !!rejectFb,
      hasFeedback: !!(weekFeedbackA || weekFeedbackB),
      interactionSignals: [
        acceptBoth ? '双方均表达继续了解意愿' : null,
        rejectFb ? '出现明确拒绝表态' : null,
        anyPositiveFb ? '互动评分或感兴趣点偏正向' : null,
      ].filter(Boolean),
    },
    failure_type: keyFailureFactors,
    hidden_signals: pairPatterns.hidden_signals,
    successTypes: keySuccessFactors,
    mechanismGap: isFalsePositive
      ? '规则评分偏高而真实互动反馈偏弱'
      : isHiddenPotential
        ? '规则评分偏低而真实互动反馈偏强'
        : isTruePositive
          ? '规则对照与反馈信号基本一致'
          : '规则推断与线下互动结果尚待验证',
  });

  const histA = historicalFeedback?.memberA?.summary || {};
  const histB = historicalFeedback?.memberB?.summary || {};

  return {
    match_quality_score: matchQualityScore,
    success_likelihood: successLikelihood,
    is_true_positive_match: isTruePositive,
    is_false_positive_match: isFalsePositive,
    is_hidden_potential_match: isHiddenPotential,
    why_this_match_worked_or_failed: boundedString(why, 240),
    key_success_factors: keySuccessFactors.length
      ? keySuccessFactors
      : ['insufficient_interaction_signal_data'],
    key_failure_factors: keyFailureFactors.length
      ? keyFailureFactors
      : (isFalsePositive ? ['engine_overestimated_match_outcome'] : []),
    failure_type: pairPatterns.failure_type,
    hidden_signals: pairPatterns.hidden_signals,
    signal_conflicts: signalConflicts,
    user1_behavior_pattern: summarizeBehaviorPattern(histA, '用户1'),
    user2_behavior_pattern: summarizeBehaviorPattern(histB, '用户2'),
    relationship_dynamic_insight: boundedString(
      isFalsePositive
        ? '表面分数吸引力强，但双向节奏或价值观信号未同步，宜降低预期、慢热验证'
        : isHiddenPotential
          ? '分数低估了相处潜力，若双方愿意放慢节奏，可能发现超预期契合'
          : isTruePositive
            ? '分数、测评与反馈方向较一致，具备继续推进的基础'
            : '当前信号混杂，建议关注沟通安全感与现实条件对齐',
      180
    ),
    should_system_recommend_similar_pairs_in_future: isTruePositive && !rejectFb,
    method: 'rule_heuristic',
  };
}

function normalizeQualityAnalysis(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('质量分析结果为空或格式无效');
  }

  const conflicts = Array.isArray(raw.signal_conflicts) ? raw.signal_conflicts : [];
  const isTrue = !!raw.is_true_positive_match;
  const isFalse = !!raw.is_false_positive_match;
  const isHidden = !!raw.is_hidden_potential_match;

  return {
    match_quality_score: clampPct(raw.match_quality_score),
    success_likelihood: clamp01(raw.success_likelihood),
    is_true_positive_match: isTrue,
    is_false_positive_match: isFalse && !isTrue,
    is_hidden_potential_match: isHidden && !isTrue,
    why_this_match_worked_or_failed: structuredSummary.ensureStructuredSummary(
      raw.why_this_match_worked_or_failed,
      {
        outcome: isTrue ? 'success' : isFalse ? 'failure' : 'pending',
        isTruePositive: isTrue,
        isFalsePositive: isFalse,
        failure_type: raw.key_failure_factors || raw.failure_type,
        hidden_signals: raw.hidden_signals,
      }
    ),
    key_success_factors: cleanStringList(raw.key_success_factors),
    key_failure_factors: patternCodes.normalizeFailureTypes(raw.key_failure_factors || raw.failure_type),
    failure_type: patternCodes.normalizeFailureTypes(raw.failure_type || raw.key_failure_factors),
    hidden_signals: patternCodes.normalizeHiddenSignals(raw.hidden_signals),
    signal_conflicts: conflicts
      .filter((c) => c && CONFLICT_TYPES.includes(c.type))
      .map((c) => ({
        type: c.type,
        description: boundedString(c.description, 160),
      }))
      .slice(0, 4),
    user1_behavior_pattern: boundedString(raw.user1_behavior_pattern, 140),
    user2_behavior_pattern: boundedString(raw.user2_behavior_pattern, 140),
    relationship_dynamic_insight: boundedString(raw.relationship_dynamic_insight, 200),
    should_system_recommend_similar_pairs_in_future: !!raw.should_system_recommend_similar_pairs_in_future,
    method: 'ai_llm',
  };
}

function buildQualityContext({
  resultRow,
  memberA,
  memberB,
  aiProfileA,
  aiProfileB,
  moodA,
  moodB,
  weekFeedbackA,
  weekFeedbackB,
  historicalFeedback,
}) {
  const snapA = buildMemberSnapshot(memberA, aiProfileA);
  const snapB = buildMemberSnapshot(memberB, aiProfileB);

  return {
    matchContext: {
      weekKey: String(resultRow?.week_key || '').slice(0, 10),
      publishedScore: clampPct(resultRow?.score),
      memberA: resultRow?.member_a_id,
      memberB: resultRow?.member_b_id,
      note: 'score 为已公布匹配结果，只读对照，不得修改或影响',
    },
    memberA: snapA,
    memberB: snapB,
    assessmentSummary: {
      memberA: snapA?.assessment || null,
      memberB: snapB?.assessment || null,
    },
    weeklyMood: {
      memberA: boundedString(moodA, 120),
      memberB: boundedString(moodB, 120),
    },
    meetingFeedback: {
      memberA: weekFeedbackA,
      memberB: weekFeedbackB,
      mutualAccept: !!(weekFeedbackA?.accepted && weekFeedbackB?.accepted),
      anyReject: !!(weekFeedbackA?.rejected || weekFeedbackB?.rejected),
    },
    historicalFeedback: historicalFeedback || {},
  };
}

/**
 * @param {object} input
 */
async function analyzeMatchQuality(input = {}) {
  const resultRow = input.resultRow || input.tuesdayMatchResult;
  const memberA = input.memberA;
  const memberB = input.memberB;
  if (!resultRow?.member_a_id || !resultRow?.member_b_id) {
    return { error: '请提供匹配结果行' };
  }
  if (!memberA || !memberB) return { error: '请提供双方会员资料' };

  const weekKey = String(input.weekKey || resultRow.week_key || '').slice(0, 10);

  let historicalFeedback = input.historicalFeedback;
  if (!historicalFeedback?.memberA || !historicalFeedback?.memberB) {
    const [histA, histB] = await Promise.all([
      predictor.loadHistoricalFeedback(memberA.memberId, HISTORY_LIMIT),
      predictor.loadHistoricalFeedback(memberB.memberId, HISTORY_LIMIT),
    ]);
    historicalFeedback = { memberA: histA, memberB: histB };
  }

  let aiProfileA = input.aiProfileA;
  let aiProfileB = input.aiProfileB;
  if (!aiProfileA || !aiProfileB) {
    const [profA, profB] = await Promise.all([
      aiProfileA ? Promise.resolve(aiProfileA) : db.getUserAiProfile(memberA.memberId),
      aiProfileB ? Promise.resolve(aiProfileB) : db.getUserAiProfile(memberB.memberId),
    ]);
    aiProfileA = profA;
    aiProfileB = profB;
  }

  const weekFeedbackA = mapFeedbackRow(input.weekFeedbackA);
  const weekFeedbackB = mapFeedbackRow(input.weekFeedbackB);
  const moodA = input.moodA || '';
  const moodB = input.moodB || '';

  const [predictionOutcome, riskOutcome] = await Promise.all([
    input.prediction || predictor.predictRelationshipSuccess({
      memberA,
      memberB,
      moodA,
      moodB,
      weekKey,
      publishedScore: resultRow.score,
      historicalFeedback,
      aiProfileA,
      aiProfileB,
      preferAi: input.preferAi,
    }),
    input.risk || mismatchDetector.analyzeRelationshipRisk({
      resultRow,
      memberA,
      memberB,
      moodA,
      moodB,
      weekFeedbackA: input.weekFeedbackA,
      weekFeedbackB: input.weekFeedbackB,
      historicalFeedback,
      aiProfileA,
      aiProfileB,
      preferAi: input.preferAi,
    }),
  ]);

  const ruleAnalysis = analyzeMatchQualityRuleBased({
    resultRow,
    memberA,
    memberB,
    prediction: predictionOutcome?.prediction,
    risk: riskOutcome?.risk,
    weekFeedbackA,
    weekFeedbackB,
    moodA,
    moodB,
    historicalFeedback,
  });

  const preferAi = input.preferAi !== false;
  if (!preferAi || !aiService.isConfigured()) {
    return {
      ok: true,
      weekKey,
      memberA: memberA.memberId,
      memberB: memberB.memberId,
      analysis: ruleAnalysis,
      meta: { method: 'rule_heuristic' },
    };
  }

  const context = buildQualityContext({
    resultRow,
    memberA,
    memberB,
    aiProfileA,
    aiProfileB,
    moodA,
    moodB,
    weekFeedbackA,
    weekFeedbackB,
    historicalFeedback,
  });

  let lastError = null;
  for (let attempt = 1; attempt <= MAX_PARSE_RETRY; attempt += 1) {
    try {
      const result = await aiService.chatJson({
        scene: 'match-quality-analyzer',
        system: qualityPrompt.SYSTEM_PROMPT,
        user: qualityPrompt.buildUserPrompt(context),
        temperature: 0.15,
        metadata: {
          memberA: memberA.memberId,
          memberB: memberB.memberId,
          weekKey,
          attempt,
        },
      });

      if (!result.ok) {
        throw new Error(result.error?.message || result.message || 'AI 调用失败');
      }

      const normalized = normalizeQualityAnalysis(result.data?.json);
      return {
        ok: true,
        weekKey,
        memberA: memberA.memberId,
        memberB: memberB.memberId,
        analysis: normalized,
        meta: { method: 'ai_llm', aiMeta: result.meta },
        ruleFallback: ruleAnalysis,
      };
    } catch (err) {
      lastError = err;
      console.warn(`[match-quality-analyzer] AI failed attempt=${attempt}:`, err.message);
    }
  }

  return {
    ok: true,
    weekKey,
    memberA: memberA.memberId,
    memberB: memberB.memberId,
    analysis: ruleAnalysis,
    meta: { method: 'rule_heuristic', aiError: lastError?.message || 'AI 调用失败' },
  };
}

async function loadAndAnalyzeQuality(memberAId, memberBId, weekKey, opts = {}) {
  const ids = normalizePairIds(memberAId, memberBId);
  if (!ids) return { error: '请提供两位会员 ID' };
  const wk = String(weekKey || '').trim().slice(0, 10);
  if (!wk) return { error: '请提供 weekKey' };

  const [memberA, memberB, enrollA, enrollB] = await Promise.all([
    db.findMemberById(ids[0]),
    db.findMemberById(ids[1]),
    db.getTuesdayMatchEnrollment(ids[0], wk),
    db.getTuesdayMatchEnrollment(ids[1], wk),
  ]);
  if (!memberA || !memberB) return { error: '会员不存在' };

  let resultRow = opts.resultRow;
  if (!resultRow) {
    const rows = await db.listTuesdayMatchResults(wk);
    resultRow = rows.find(
      (r) => (r.member_a_id === ids[0] && r.member_b_id === ids[1])
        || (r.member_a_id === ids[1] && r.member_b_id === ids[0])
    );
  }
  if (!resultRow) return { error: `未找到 ${wk} 周的匹配结果` };

  const [fbA, fbB] = await Promise.all([
    db.getTuesdayMatchFeedback(ids[0], wk),
    db.getTuesdayMatchFeedback(ids[1], wk),
  ]);

  return analyzeMatchQuality({
    resultRow,
    memberA,
    memberB,
    weekKey: wk,
    moodA: opts.moodA ?? enrollA?.weekly_mood ?? '',
    moodB: opts.moodB ?? enrollB?.weekly_mood ?? '',
    weekFeedbackA: fbA,
    weekFeedbackB: fbB,
    preferAi: opts.preferAi,
    historicalFeedback: opts.historicalFeedback,
    aiProfileA: opts.aiProfileA,
    aiProfileB: opts.aiProfileB,
  });
}

module.exports = {
  HIGH_SCORE,
  LOW_SCORE,
  buildQualityContext,
  analyzeMatchQualityRuleBased,
  normalizeQualityAnalysis,
  analyzeMatchQuality,
  loadAndAnalyzeQuality,
};
