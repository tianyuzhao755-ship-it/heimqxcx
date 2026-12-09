/**
 * 关系成功预测器
 *
 * 输入：双方 profile、assessment、mood、历史 feedback
 * 输出：关系长期成功概率等预测字段（0-1）
 *
 * 不参与配对、不调用 match engine、不修改 score。
 */

const db = require('../db');
const aiService = require('../ai-service');
const assessmentModel = require('../assessment');
const moodSemantic = require('../tuesday-mood-semantic');
const { buildMemberContext } = require('../member-ai-profile');
const { buildMemberBundle } = require('../member-ai-match-reason');
const predictorPrompt = require('../ai-prompt/relationship-success-predictor');
const evidenceWeights = require('./tuesday-ai-evidence-weights');
const structuredSummary = require('./tuesday-ai-structured-summary');

const MAX_PARSE_RETRY = 2;
const HISTORY_LIMIT = 12;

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
    completedAt: enriched.completedAt || enriched.answeredAt || null,
    meiqiuType: enriched.meiqiuType?.name || enriched.meiqiuType?.code || null,
    reliability: enriched.reliability || null,
    dimensions: enriched.dimensions || null,
    rawDimensions: enriched.rawDimensions || null,
    reportSummary: enriched.report?.summaryForMatchmaker
      || enriched.analysis?.loveStyle
      || enriched.report?.summary
      || null,
    conflictStyle: member.values?.conflictStyle || '',
    loveLanguage: member.values?.loveLanguage || '',
  };
}

function buildProfileSnapshot(member, aiProfile) {
  const ctx = buildMemberContext(member);
  const bundle = buildMemberBundle(member, aiProfile || null);
  return {
    memberId: member.memberId,
    profile: ctx.profile,
    values: ctx.values,
    partnerRequirements: ctx.partnerRequirements,
    personalityBehavior: {
      personalityTags: ctx.values?.personalityTags || [],
      personalityDesc: ctx.values?.personalityDesc || '',
      hobbies: ctx.values?.hobbies || '',
      conflictStyle: ctx.values?.conflictStyle || '',
      loveLanguage: ctx.values?.loveLanguage || '',
      moneyStyle: ctx.values?.moneyStyle || '',
      loveExperience: ctx.values?.loveExperience || '',
      sincerityStyle: ctx.values?.sincerityStyle || '',
      communicationPace: ctx.values?.communicationPace || '',
      idealRelationship: ctx.values?.idealRelationship || '',
    },
    aiProfile: bundle.aiProfile,
    assessment: enrichAssessmentSnapshot(member),
  };
}

function summarizeMemberFeedback(tuesdayRows = [], dateRows = []) {
  const tuesday = tuesdayRows.slice(0, HISTORY_LIMIT);
  const dates = dateRows.slice(0, HISTORY_LIMIT);

  const withOverall = tuesday.filter((r) => r.overallScore != null);
  const accepts = tuesday.filter((r) => r.decision === 'accept').length;
  const rejects = tuesday.filter((r) => r.decision === 'reject').length;
  const avgOverall = withOverall.length
    ? Math.round(withOverall.reduce((s, r) => s + r.overallScore, 0) / withOverall.length)
    : null;

  const dateScores = dates.filter((d) => d.satisfaction != null);
  const avgDateSat = dateScores.length
    ? Math.round(dateScores.reduce((s, d) => s + d.satisfaction, 0) / dateScores.length)
    : null;

  const recentConcerns = tuesday
    .map((r) => r.concernPoints)
    .filter(Boolean)
    .slice(0, 3);

  return {
    tuesdayCount: tuesday.length,
    acceptCount: accepts,
    rejectCount: rejects,
    avgOverallScore: avgOverall,
    continueInterestCount: tuesday.filter((r) => r.continueInterest).length,
    recentConcernSamples: recentConcerns,
    dateFeedbackCount: dates.length,
    avgDateSatisfaction: avgDateSat,
  };
}

async function loadHistoricalFeedback(memberId, limit = HISTORY_LIMIT) {
  const id = String(memberId || '').trim();
  if (!id) return { tuesday: [], dates: [], summary: summarizeMemberFeedback([], []) };

  const feedbackLoop = require('./tuesday-ai-feedback-loop');
  const [tuesday, dates, memories, priorLearning] = await Promise.all([
    db.listTuesdayMatchFeedbacksForMember(id, limit),
    db.listMemberDateFeedbackBundle(id, limit),
    feedbackLoop.loadMemberAiOutcomeMemories(id, 10),
    feedbackLoop.loadPriorLearningForMember(id, null, 4),
  ]);

  const base = {
    tuesday,
    dates,
    summary: summarizeMemberFeedback(tuesday, dates),
  };

  return feedbackLoop.enrichHistoricalFeedback(base, { memories, priorLearning });
}

function moodThemeOverlap(moodA, moodB) {
  const a = moodSemantic.extractMoodVector(moodA || '');
  const b = moodSemantic.extractMoodVector(moodB || '');
  const shared = (a.themes || []).filter((t) => (b.themes || []).includes(t));
  const sentimentGap = Math.abs((a.sentiment || 0) - (b.sentiment || 0));
  const overlapScore = Math.min(100, shared.length * 22 + Math.max(0, 40 - sentimentGap * 80));
  return {
    sharedThemes: shared.slice(0, 5),
    overlapScore: Math.round(overlapScore),
    sentimentA: a.sentiment || 0,
    sentimentB: b.sentiment || 0,
  };
}

function communicationFitFromAssessment(memberA, memberB) {
  const da = memberA?.assessment?.dimensions || memberA?.assessment?.rawDimensions;
  const dbDims = memberB?.assessment?.dimensions || memberB?.assessment?.rawDimensions;
  if (!da || !dbDims) return { score: 50, source: 'insufficient_assessment' };

  const compat = assessmentModel.dimensionSimilarity(da, dbDims);
  const breakdown = assessmentModel.buildDimensionBreakdown?.(da, dbDims);
  let commBoost = 0;
  if (Array.isArray(breakdown)) {
    const commRow = breakdown.find((d) => /沟通|靠近|外向|表达/.test(d.label || ''));
    if (commRow?.fit === '相近') commBoost = 8;
    else if (commRow?.fit === '需关注' || commRow?.fit === '差异大') commBoost = -10;
  }

  return {
    score: Math.max(0, Math.min(100, (compat.score || 50) + commBoost)),
    tier: compat.tier || '',
    reasons: (compat.reasons || []).slice(0, 3),
    warnings: (compat.warnings || []).slice(0, 3),
    source: 'assessment_dimension_similarity',
  };
}

function stabilityFromHistory(summaryA, summaryB) {
  const samples = (summaryA.tuesdayCount || 0) + (summaryB.tuesdayCount || 0)
    + (summaryA.dateFeedbackCount || 0) + (summaryB.dateFeedbackCount || 0);
  if (!samples) return { score: 45, confidence: '低', note: '无历史反馈' };

  const acceptTotal = (summaryA.acceptCount || 0) + (summaryB.acceptCount || 0);
  const rejectTotal = (summaryA.rejectCount || 0) + (summaryB.rejectCount || 0);
  const decisions = acceptTotal + rejectTotal;
  const acceptRate = decisions ? acceptTotal / decisions : 0.5;

  const scores = [summaryA.avgOverallScore, summaryB.avgOverallScore, summaryA.avgDateSatisfaction, summaryB.avgDateSatisfaction]
    .filter((v) => v != null);
  const avgHist = scores.length
    ? scores.reduce((s, n) => s + n, 0) / scores.length
    : 3;

  const histNorm = Math.min(100, (avgHist / 5) * 100);
  const raw = acceptRate * 45 + histNorm * 0.4 + Math.min(20, samples * 2);
  return {
    score: Math.max(0, Math.min(100, Math.round(raw))),
    confidence: samples >= 4 ? '中' : '低',
    acceptRate: Math.round(acceptRate * 100),
    sampleCount: samples,
    source: 'historical_feedback',
  };
}

function predictRuleBased(context) {
  const weekFbA = context.weekFeedbackA || null;
  const weekFbB = context.weekFeedbackB || null;
  const weekEvidence = evidenceWeights.buildWeekFeedbackEvidence(weekFbA, weekFbB);
  const evidenceProb = evidenceWeights.inferSuccessProbabilityFromEvidence({
    weekFeedbackA: weekFbA,
    weekFeedbackB: weekFbB,
  });

  const stabA = stabilityFromHistory(
    context.historicalFeedback?.memberA?.summary || {},
    context.historicalFeedback?.memberB?.summary || {}
  );

  const mood = moodThemeOverlap(context.moodA, context.moodB);
  const comm = communicationFitFromAssessment(context.memberA, context.memberB);

  let successPct;
  if (evidenceProb != null) {
    successPct = Math.round(evidenceProb * 100);
    if (weekEvidence.anyRejected) successPct = Math.min(successPct, 42);
    if (weekEvidence.bothAccepted) successPct = Math.max(successPct, 55);
  } else {
    const stabilityPct = stabA.score;
    const communicationFitPct = Math.round(comm.score * 0.35 + mood.overlapScore * 0.15);
    successPct = Math.round(stabilityPct * 0.55 + communicationFitPct * 0.25 + 20);
  }

  const stabilityPct = stabA.score;
  const communicationFitPct = evidenceProb != null
    ? Math.round(successPct * 0.9)
    : Math.round(comm.score * 0.35 + mood.overlapScore * 0.15);
  const sampleCount = stabA.sampleCount || 0
    + (weekEvidence.hasFeedback ? weekEvidence.decisions.length : 0);

  const warningCount = (comm.warnings || []).length;
  const emotionalRiskPct = Math.min(100, 25 + warningCount * 8
    + (weekEvidence.anyRejected ? 28 : 0)
    + (sampleCount ? 0 : 20)
    + Math.abs((mood.sentimentA || 0) - (mood.sentimentB || 0)) * 20);
  const longTermPct = Math.round(successPct * 0.55 + stabilityPct * 0.45);

  const keyStrengths = evidenceWeights.extractKeyMatchPoints({
    weekFeedbackA: weekFbA,
    weekFeedbackB: weekFbB,
    moodA: context.moodA,
    moodB: context.moodB,
  });

  const keyRisks = evidenceWeights.extractKeyRiskPoints({
    weekFeedbackA: weekFbA,
    weekFeedbackB: weekFbB,
    moodA: context.moodA,
    moodB: context.moodB,
  });

  const successProbability = clamp01(successPct);
  const shouldGoSlow = successProbability < 0.55 || clamp01(emotionalRiskPct) > 0.6
    || weekEvidence.anyRejected;

  const pairPatterns = require('./tuesday-ai-pattern-codes').inferPatternsFromPairContext({
    weekFeedbackA: weekFbA,
    weekFeedbackB: weekFbB,
    moodA: context.moodA,
    moodB: context.moodB,
  });

  const summaryOutcome = weekEvidence.bothAccepted
    ? 'success'
    : weekEvidence.anyRejected
      ? 'failure'
      : (successProbability >= 0.55 ? 'success' : successProbability < 0.45 ? 'failure' : 'pending');

  return {
    success_probability: successProbability,
    relationship_stability: clamp01(stabilityPct),
    communication_fit: clamp01(communicationFitPct),
    emotional_risk: clamp01(emotionalRiskPct),
    long_term_potential: clamp01(longTermPct),
    key_strengths: keyStrengths.length ? keyStrengths : ['暂无真实互动反馈，不宜用测评/profile 推断相处结果'],
    key_risks: keyRisks.length ? keyRisks : ['缺少反馈与互动信号，需线下验证'],
    why_this_relationship_will_work_or_fail: structuredSummary.buildMatchSummaryFromContext({
      outcome: summaryOutcome,
      weekEvidence,
      failure_type: pairPatterns.failure_type,
      hidden_signals: pairPatterns.hidden_signals,
      successTypes: weekEvidence.bothAccepted ? ['mutual_consent_accept_continue'] : [],
      coreReason: weekEvidence.hasFeedback
        ? undefined
        : `历史反馈样本 ${sampleCount} 条，本周互动证据不足`,
      behaviorEvidence: weekEvidence.interactionSignals?.slice(0, 2).join('、'),
    }),
    communication_advice: boundedString(
      shouldGoSlow
        ? '建议慢热推进：先以轻松话题建立安全感，避免过快进入高压承诺或密集派对。'
        : '可保持自然真诚节奏，围绕共同兴趣与价值观展开交流，适度增加见面频率。',
      120
    ),
    should_go_slow: shouldGoSlow,
    method: 'rule_heuristic',
    evidence_priority: weekEvidence.hasFeedback ? 'tuesday_match_feedback' : 'historical_feedback_or_insufficient',
    signals: {
      weekFeedback: weekEvidence,
      communication: comm,
      mood,
      stability: stabA,
    },
  };
}

function normalizePrediction(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('预测结果为空或格式无效');
  }

  const successProbability = clamp01(raw.success_probability);
  const relationshipStability = clamp01(
    raw.relationship_stability ?? raw.stability ?? raw.stability_score
  );
  const communicationFit = clamp01(raw.communication_fit);
  const emotionalRisk = clamp01(raw.emotional_risk);
  const longTermPotential = clamp01(
    raw.long_term_potential
    ?? (successProbability * 0.55 + relationshipStability * 0.45)
  );

  return {
    success_probability: successProbability,
    relationship_stability: relationshipStability,
    communication_fit: communicationFit,
    emotional_risk: emotionalRisk,
    long_term_potential: longTermPotential,
    key_strengths: cleanStringList(raw.key_strengths),
    key_risks: cleanStringList(raw.key_risks),
    why_this_relationship_will_work_or_fail: structuredSummary.ensureStructuredSummary(
      raw.why_this_relationship_will_work_or_fail || raw.rationale,
      {
        outcome: successProbability >= 0.55 ? 'success' : successProbability < 0.45 ? 'failure' : 'pending',
        failure_type: raw.failure_type,
        hidden_signals: raw.hidden_signals,
      }
    ),
    communication_advice: boundedString(raw.communication_advice || raw.suggested_interaction_style, 160),
    should_go_slow: raw.should_go_slow !== false
      && (raw.should_go_slow === true || successProbability < 0.55 || emotionalRisk > 0.6),
    method: 'ai_llm',
  };
}

function buildPredictorContext({
  memberA,
  memberB,
  aiProfileA,
  aiProfileB,
  moodA,
  moodB,
  historicalFeedback,
  weekKey,
}) {
  const snapA = buildProfileSnapshot(memberA, aiProfileA);
  const snapB = buildProfileSnapshot(memberB, aiProfileB);

  return {
    analysisContext: {
      weekKey: weekKey ? String(weekKey).slice(0, 10) : null,
      note: '仅评估关系长期成功概率，不得影响或改写系统匹配结果，不得评价系统匹配分数',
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
    historicalFeedback: historicalFeedback || {},
  };
}

/**
 * @param {object} input
 * @param {object} input.memberA
 * @param {object} input.memberB
 * @param {object} [input.aiProfileA]
 * @param {object} [input.aiProfileB]
 * @param {string} [input.moodA]
 * @param {string} [input.moodB]
 * @param {object} [input.historicalFeedback]
 * @param {string} [input.weekKey]
 * @param {boolean} [input.preferAi]
 */
async function predictRelationshipSuccess(input = {}) {
  const memberA = input.memberA;
  const memberB = input.memberB;
  if (!memberA?.memberId || !memberB?.memberId) {
    return { error: '请提供 memberA 与 memberB' };
  }

  let historicalFeedback = input.historicalFeedback;
  if (!historicalFeedback?.memberA || !historicalFeedback?.memberB) {
    const [histA, histB] = await Promise.all([
      loadHistoricalFeedback(memberA.memberId),
      loadHistoricalFeedback(memberB.memberId),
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

  const context = buildPredictorContext({
    memberA,
    memberB,
    aiProfileA,
    aiProfileB,
    moodA: input.moodA,
    moodB: input.moodB,
    historicalFeedback,
    weekKey: input.weekKey,
  });

  const preferAi = input.preferAi !== false;
  if (preferAi && aiService.isConfigured()) {
    let lastError = null;
    for (let attempt = 1; attempt <= MAX_PARSE_RETRY; attempt += 1) {
      try {
        const result = await aiService.chatJson({
          scene: 'relationship-success-predictor',
          system: predictorPrompt.SYSTEM_PROMPT,
          user: predictorPrompt.buildUserPrompt(context),
          temperature: 0.2,
          metadata: {
            memberA: memberA.memberId,
            memberB: memberB.memberId,
            weekKey: input.weekKey || '',
            attempt,
          },
        });

        if (!result.ok) {
          throw new Error(result.error?.message || result.message || 'AI 调用失败');
        }

        const normalized = normalizePrediction(result.data?.json);
        return {
          ok: true,
          memberA: memberA.memberId,
          memberB: memberB.memberId,
          weekKey: input.weekKey || null,
          prediction: normalized,
          meta: result.meta,
          usage: result.usage,
        };
      } catch (err) {
        lastError = err;
        console.warn(
          `[relationship-success-predictor] AI failed attempt=${attempt}:`,
          err.message
        );
      }
    }
    console.warn('[relationship-success-predictor] fallback to rule:', lastError?.message);
  }

  const rule = predictRuleBased({
    memberA,
    memberB,
    moodA: input.moodA,
    moodB: input.moodB,
    historicalFeedback,
  });

  return {
    ok: true,
    memberA: memberA.memberId,
    memberB: memberB.memberId,
    weekKey: input.weekKey || null,
    prediction: rule,
    meta: { provider: 'rule_heuristic', model: 'local' },
  };
}

/**
 * 按会员 ID 加载资料并预测
 */
async function loadAndPredict(memberAId, memberBId, opts = {}) {
  const ids = normalizePairIds(memberAId, memberBId);
  if (!ids) return { error: '请提供两位会员 ID' };

  const wk = opts.weekKey ? String(opts.weekKey).slice(0, 10) : null;
  const [memberA, memberB, enrollA, enrollB] = await Promise.all([
    db.findMemberById(ids[0]),
    db.findMemberById(ids[1]),
    wk ? db.getTuesdayMatchEnrollment(ids[0], wk) : null,
    wk ? db.getTuesdayMatchEnrollment(ids[1], wk) : null,
  ]);

  if (!memberA || !memberB) return { error: '会员不存在' };

  return predictRelationshipSuccess({
    memberA,
    memberB,
    moodA: opts.moodA ?? enrollA?.weekly_mood ?? '',
    moodB: opts.moodB ?? enrollB?.weekly_mood ?? '',
    weekKey: wk,
    preferAi: opts.preferAi,
    historicalFeedback: opts.historicalFeedback,
    aiProfileA: opts.aiProfileA,
    aiProfileB: opts.aiProfileB,
  });
}

module.exports = {
  clamp01,
  loadHistoricalFeedback,
  buildPredictorContext,
  predictRuleBased,
  normalizePrediction,
  predictRelationshipSuccess,
  loadAndPredict,
};
