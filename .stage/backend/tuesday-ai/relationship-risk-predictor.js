/**
 * 婚恋风险预测系统
 *
 * 识别「高分但可能失败」的匹配
 * 不参与匹配决策、不影响 score
 */

const db = require('../db');
const aiService = require('../ai-service');
const assessmentModel = require('../assessment');
const { buildMemberBundle } = require('../member-ai-match-reason');
const predictor = require('./relationship-success-predictor');
const mismatchDetector = require('./ai-mismatch-detector');
const riskPrompt = require('../ai-prompt/relationship-risk-predictor');

const MAX_PARSE_RETRY = 2;
const HISTORY_LIMIT = 12;

const RISK_TYPES = [
  'communication_risk',
  'values_conflict',
  'emotional_unbalance',
  'attraction_gap',
  'life_stage_gap',
];

const {
  HIGH_SCORE_THRESHOLD,
  computeAiFitScore,
  analyzeRelationshipRiskRuleBased,
} = mismatchDetector;

function clampPct(n) {
  const x = parseInt(n, 10);
  if (!Number.isFinite(x)) return 0;
  return Math.max(0, Math.min(100, x));
}

function boundedString(value, max = 300) {
  const s = String(value || '').trim();
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

function cleanStringList(value, maxItems = 6, maxLen = 100) {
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

function enrichAssessment(member) {
  if (!member?.assessment) return null;
  try {
    return assessmentModel.enrichAssessment(member.assessment, { member }) || member.assessment;
  } catch {
    return member.assessment;
  }
}

function mapFeedbackRow(row) {
  if (!row) return null;
  let rejectReasons = [];
  try {
    rejectReasons = Array.isArray(row.reject_reasons)
      ? row.reject_reasons
      : JSON.parse(row.reject_reasons || '[]');
  } catch {
    rejectReasons = [];
  }
  return {
    memberId: row.member_id,
    partnerId: row.partner_id,
    decision: row.decision,
    overallScore: row.overall_score,
    continueInterest: row.continue_interest,
    scoreAppearance: row.score_appearance,
    scoreCommunication: row.score_communication,
    scoreValues: row.score_values,
    concernPoints: row.concern_points || '',
    rejectReasons,
    updatedAt: row.updated_at?.toISOString?.() || row.updated_at,
  };
}

function collectRejectReasonText(weekFeedbackA, weekFeedbackB) {
  return [weekFeedbackA, weekFeedbackB]
    .filter(Boolean)
    .flatMap((fb) => (Array.isArray(fb.rejectReasons) ? fb.rejectReasons : []))
    .map((r) => String(r || ''))
    .join(' ');
}

function inferRiskTypes({ fit, ruleRisk, weekFeedbackA, weekFeedbackB, memberA, memberB }) {
  const types = new Set();
  const signalText = (fit?.signals || []).join(' ');
  const rejectText = collectRejectReasonText(weekFeedbackA, weekFeedbackB);
  const combined = `${signalText} ${rejectText} ${ruleRisk?.warning_type || ''}`;

  if (/沟通|communication|节奏|表达|话术|personality/.test(combined)) {
    types.add('communication_risk');
  }
  if (/价值|三观|values|测评|维度|values_gap/.test(combined)) {
    types.add('values_conflict');
  }
  if (/依恋|情绪|心情|焦虑|回避|mood|情感|emotional|sentiment/.test(combined)) {
    types.add('emotional_unbalance');
  }
  if (/外貌|吸引|appearance|not_attracted|appearance_mismatch/.test(combined)) {
    types.add('attraction_gap');
  }
  if (/现实|婚育|年龄|城市|life_stage|reality_gap|婚|育|异地/.test(combined)) {
    types.add('life_stage_gap');
  }

  const prefsA = memberA?.partnerRequirements?.partnerPrefs || memberA?.match?.partnerPrefs || {};
  const prefsB = memberB?.partnerRequirements?.partnerPrefs || memberB?.match?.partnerPrefs || {};
  const profA = memberA?.profile || {};
  const profB = memberB?.profile || {};
  if (prefsA.ageMin && profB.age && (profB.age < prefsA.ageMin || profB.age > (prefsA.ageMax || 99))) {
    types.add('life_stage_gap');
  }
  if (prefsB.ageMin && profA.age && (profA.age < prefsB.ageMin || profA.age > (prefsB.ageMax || 99))) {
    types.add('life_stage_gap');
  }

  if (ruleRisk?.warning_type === 'communication') types.add('communication_risk');
  if (ruleRisk?.warning_type === 'values') types.add('values_conflict');
  if (ruleRisk?.warning_type === 'emotional') types.add('emotional_unbalance');
  if (ruleRisk?.warning_type === 'lifestyle') types.add('life_stage_gap');

  if (!types.size && ruleRisk?.high_score_low_fit) {
    types.add('values_conflict');
  }
  if (!types.size && ruleRisk?.risk_level === 'high') {
    types.add('communication_risk');
  }

  return [...types].filter((t) => RISK_TYPES.includes(t)).slice(0, 4);
}

function inferCanBeSaved({ riskLevel, ruleRisk, weekFeedbackA, weekFeedbackB }) {
  const rejectFb = [weekFeedbackA, weekFeedbackB].find((fb) => fb?.decision === 'reject');
  if (rejectFb && riskLevel === 'high') return false;
  if (ruleRisk?.high_score_low_fit && !rejectFb) return true;
  if (riskLevel === 'low') return true;
  if (riskLevel === 'medium') return true;
  return false;
}

function buildInteractionStrategy(riskTypes, riskLevel, ruleRisk) {
  if (riskLevel === 'low') {
    return '保持自然节奏相互了解，关注对方真实反馈而非仅看匹配分数';
  }

  const parts = [];
  if (ruleRisk?.high_score_low_fit) {
    parts.push('降低「高分=一定合适」的预期，用轻松场景验证真实相处感受');
  }
  if (riskTypes.includes('communication_risk')) {
    parts.push('放慢沟通节奏，多确认对方感受，避免单方面推进');
  }
  if (riskTypes.includes('values_conflict')) {
    parts.push('尽早围绕价值观与生活目标做坦诚交流，勿回避分歧');
  }
  if (riskTypes.includes('emotional_unbalance')) {
    parts.push('关注情绪安全感，避免在压力或低落心情下做重大关系判断');
  }
  if (riskTypes.includes('attraction_gap')) {
    parts.push('诚实评估吸引力与相处舒适度，勿因礼貌勉强继续');
  }
  if (riskTypes.includes('life_stage_gap')) {
    parts.push('优先核对婚育计划、城市与人生阶段是否可协商');
  }
  if (!parts.length) {
    parts.push('建议放慢节奏，以线下互动验证分数未能反映的相处细节');
  }
  return boundedString(parts.join('；'), 220);
}

function predictRelationshipRiskRuleBased(ctx) {
  const {
    resultRow,
    memberA,
    memberB,
    aiProfileA,
    aiProfileB,
    moodA,
    moodB,
    historicalFeedback,
    weekFeedbackA,
    weekFeedbackB,
  } = ctx;

  const publishedScore = clampPct(resultRow?.score);
  const ruleRisk = analyzeRelationshipRiskRuleBased({
    resultRow,
    memberA,
    memberB,
    aiProfileA,
    aiProfileB,
    moodA,
    moodB,
    historicalFeedback,
    weekFeedbackA,
    weekFeedbackB,
  });

  const fit = computeAiFitScore({
    memberA,
    memberB,
    aiProfileA,
    aiProfileB,
    moodA,
    moodB,
    historicalFeedback,
    weekFeedbackA,
    weekFeedbackB,
  });

  const riskTypes = inferRiskTypes({
    fit,
    ruleRisk,
    weekFeedbackA,
    weekFeedbackB,
    memberA,
    memberB,
  });

  const riskLevel = ruleRisk.risk_level;
  const highScoreFailureRisk = publishedScore >= HIGH_SCORE_THRESHOLD
    && (ruleRisk.high_score_low_fit || riskLevel !== 'low');

  const early_warning_signs = cleanStringList([
    ...fit.signals.slice(0, 4),
    ruleRisk.high_score_low_fit ? `引擎分 ${publishedScore} 与契合估算 ${fit.aiFitScore} 差距 ${ruleRisk.score_gap}` : null,
    [weekFeedbackA, weekFeedbackB].find((fb) => fb?.concernPoints)
      ? `顾虑：${boundedString([weekFeedbackA, weekFeedbackB].find((fb) => fb?.concernPoints)?.concernPoints, 60)}`
      : null,
    [weekFeedbackA, weekFeedbackB].find((fb) => fb?.decision === 'reject')
      ? '一方已表达拒绝意向'
      : null,
  ]);

  const whyFail = ruleRisk.high_score_low_fit
    ? boundedString(
      `匹配分 ${publishedScore} 较高，但画像/相处信号估算仅 ${fit.aiFitScore}，`
      + `存在「高分低契合」风险；${early_warning_signs[0] || '隐性不适配信号需警惕'}`,
      200
    )
    : boundedString(ruleRisk.what_will_go_wrong || ruleRisk.reason, 200);

  const whatBreak = boundedString(
    riskTypes.includes('communication_risk')
      ? '沟通节奏与表达方式差异累积，误解与挫败感可能快速消耗好感'
      : riskTypes.includes('values_conflict')
        ? '核心价值观或人生目标分歧在深入交往后放大，难以靠表面分数弥补'
        : riskTypes.includes('emotional_unbalance')
          ? '情绪需求不对等或依恋模式冲突，导致一方感到疲惫或不被理解'
          : riskTypes.includes('attraction_gap')
            ? '吸引力或第一印象落差，见面后难以维持继续了解的动机'
            : riskTypes.includes('life_stage_gap')
              ? '婚育、城市或人生阶段差距无法协调，关系推进受阻'
              : ruleRisk.what_will_go_wrong || '预期管理与真实相处体验落差将削弱关系动力',
    200
  );

  return {
    risk_level: riskLevel,
    risk_type: riskTypes.length ? riskTypes : ['communication_risk'],
    why_this_match_might_fail: whyFail,
    early_warning_signs: early_warning_signs.length
      ? early_warning_signs
      : ['暂无显著早期预警信号，建议关注首次互动真实感受'],
    what_will_break_this_relationship: whatBreak,
    can_be_saved_with_effort: inferCanBeSaved({
      riskLevel,
      ruleRisk,
      weekFeedbackA,
      weekFeedbackB,
    }),
    recommendation_for_interaction_strategy: buildInteractionStrategy(riskTypes, riskLevel, ruleRisk),
    _meta: {
      published_score: publishedScore,
      ai_fit_score: fit.aiFitScore,
      high_score_failure_risk: highScoreFailureRisk,
      high_score_low_fit: ruleRisk.high_score_low_fit,
      method: 'rule_heuristic',
    },
  };
}

function normalizeRiskPrediction(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('风险预测结果为空或格式无效');
  }

  const risk_type = (Array.isArray(raw.risk_type) ? raw.risk_type : [])
    .filter((t) => RISK_TYPES.includes(t))
    .slice(0, 5);

  return {
    risk_level: ['low', 'medium', 'high'].includes(raw.risk_level) ? raw.risk_level : 'medium',
    risk_type: risk_type.length ? risk_type : ['communication_risk'],
    why_this_match_might_fail: boundedString(
      raw.why_this_match_might_fail || raw.whyThisMatchMightFail,
      220
    ),
    early_warning_signs: cleanStringList(raw.early_warning_signs || raw.earlyWarningSigns),
    what_will_break_this_relationship: boundedString(
      raw.what_will_break_this_relationship || raw.whatWillBreakThisRelationship,
      220
    ),
    can_be_saved_with_effort: raw.can_be_saved_with_effort != null
      ? !!raw.can_be_saved_with_effort
      : !!raw.canBeSavedWithEffort,
    recommendation_for_interaction_strategy: boundedString(
      raw.recommendation_for_interaction_strategy || raw.recommendationForInteractionStrategy,
      240
    ),
    method: 'ai_llm',
  };
}

function buildPredictorContext(ctx, ruleRisk, fit) {
  const assessmentA = enrichAssessment(ctx.memberA);
  const assessmentB = enrichAssessment(ctx.memberB);
  const bundleA = buildMemberBundle(ctx.memberA, ctx.aiProfileA);
  const bundleB = buildMemberBundle(ctx.memberB, ctx.aiProfileB);

  return {
    matchContext: {
      weekKey: String(ctx.resultRow?.week_key || '').slice(0, 10),
      publishedScore: clampPct(ctx.resultRow?.score),
      aiFitScore: fit.aiFitScore,
      scoreGap: clampPct(ctx.resultRow?.score) - fit.aiFitScore,
      note: 'score 只读对照，不得改写；重点识别高分但可能失败',
    },
    memberA: bundleA,
    memberB: bundleB,
    assessmentSummary: {
      memberA: assessmentA ? {
        meiqiuType: assessmentA.meiqiuType?.name || null,
        dimensions: assessmentA.dimensions || null,
        reliability: assessmentA.reliability || null,
      } : null,
      memberB: assessmentB ? {
        meiqiuType: assessmentB.meiqiuType?.name || null,
        dimensions: assessmentB.dimensions || null,
        reliability: assessmentB.reliability || null,
      } : null,
    },
    weeklyMood: {
      memberA: boundedString(ctx.moodA, 120),
      memberB: boundedString(ctx.moodB, 120),
    },
    historicalBehavior: {
      memberA: ctx.historicalFeedback?.memberA?.summary || null,
      memberB: ctx.historicalFeedback?.memberB?.summary || null,
      weekFeedbackA: ctx.weekFeedbackA,
      weekFeedbackB: ctx.weekFeedbackB,
    },
    ruleRiskReference: {
      risk_level: ruleRisk.risk_level,
      high_score_low_fit: ruleRisk.high_score_low_fit,
      warning_type: ruleRisk.warning_type,
      signals: fit.signals?.slice(0, 6),
    },
  };
}

/**
 * @param {object} input
 */
async function predictRelationshipRisk(input = {}) {
  const resultRow = input.resultRow || input.tuesdayMatchResult;
  const memberA = input.memberA;
  const memberB = input.memberB;
  if (!resultRow?.member_a_id || !resultRow?.member_b_id) {
    return { error: '请提供匹配结果行' };
  }
  if (!memberA || !memberB) return { error: '请提供双方会员资料' };

  const weekKey = String(input.weekKey || resultRow.week_key || '').slice(0, 10);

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

  let historicalFeedback = input.historicalFeedback;
  if (!historicalFeedback?.memberA || !historicalFeedback?.memberB) {
    const [histA, histB] = await Promise.all([
      predictor.loadHistoricalFeedback(memberA.memberId, HISTORY_LIMIT),
      predictor.loadHistoricalFeedback(memberB.memberId, HISTORY_LIMIT),
    ]);
    historicalFeedback = { memberA: histA, memberB: histB };
  }

  const pairCtx = {
    resultRow,
    memberA,
    memberB,
    aiProfileA,
    aiProfileB,
    moodA: input.moodA || '',
    moodB: input.moodB || '',
    historicalFeedback,
    weekFeedbackA: mapFeedbackRow(input.weekFeedbackA),
    weekFeedbackB: mapFeedbackRow(input.weekFeedbackB),
  };

  const rulePrediction = predictRelationshipRiskRuleBased(pairCtx);
  const { _meta, ...riskOutput } = rulePrediction;

  const preferAi = input.preferAi !== false;
  if (!preferAi || !aiService.isConfigured()) {
    return {
      ok: true,
      weekKey,
      memberA: memberA.memberId,
      memberB: memberB.memberId,
      risk: riskOutput,
      meta: _meta,
    };
  }

  const fit = computeAiFitScore(pairCtx);
  const ruleRisk = analyzeRelationshipRiskRuleBased(pairCtx);
  const context = buildPredictorContext(pairCtx, ruleRisk, fit);

  let lastError = null;
  for (let attempt = 1; attempt <= MAX_PARSE_RETRY; attempt += 1) {
    try {
      const result = await aiService.chatJson({
        scene: 'relationship-risk-predictor',
        system: riskPrompt.SYSTEM_PROMPT,
        user: riskPrompt.buildUserPrompt(context),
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

      const normalized = normalizeRiskPrediction(result.data?.json);
      return {
        ok: true,
        weekKey,
        memberA: memberA.memberId,
        memberB: memberB.memberId,
        risk: normalized,
        meta: {
          ..._meta,
          method: 'ai_llm',
          aiMeta: result.meta,
        },
        ruleFallback: riskOutput,
      };
    } catch (err) {
      lastError = err;
      console.warn(`[relationship-risk-predictor] AI failed attempt=${attempt}:`, err.message);
    }
  }

  return {
    ok: true,
    weekKey,
    memberA: memberA.memberId,
    memberB: memberB.memberId,
    risk: riskOutput,
    meta: { ..._meta, aiError: lastError?.message },
  };
}

async function loadAndPredict(memberAId, memberBId, weekKey, opts = {}) {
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

  return predictRelationshipRisk({
    resultRow,
    memberA,
    memberB,
    weekKey: wk,
    moodA: opts.moodA ?? enrollA?.weekly_mood ?? '',
    moodB: opts.moodB ?? enrollB?.weekly_mood ?? '',
    weekFeedbackA: fbA,
    weekFeedbackB: fbB,
    preferAi: opts.preferAi,
    publishedScore: opts.publishedScore ?? resultRow.score,
    historicalFeedback: opts.historicalFeedback,
    aiProfileA: opts.aiProfileA,
    aiProfileB: opts.aiProfileB,
  });
}

module.exports = {
  RISK_TYPES,
  inferRiskTypes,
  predictRelationshipRiskRuleBased,
  normalizeRiskPrediction,
  predictRelationshipRisk,
  loadAndPredict,
};
