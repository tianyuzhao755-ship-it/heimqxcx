/**
 * 匹配系统优化分析器
 *
 * 分析错误匹配模式，输出系统学习信号
 * 不修改 engine、不改变 scoring
 */

const db = require('../db');
const aiService = require('../ai-service');
const assessmentModel = require('../assessment');
const tuesdayMatchEngine = require('../tuesday-match-engine');
const { buildMemberBundle } = require('../member-ai-match-reason');
const predictor = require('./relationship-success-predictor');
const matchQualityAnalyzer = require('./match-quality-analyzer');
const optimizerPrompt = require('../ai-prompt/match-system-optimizer');
const patternCodes = require('./tuesday-ai-pattern-codes');

const MAX_PARSE_RETRY = 2;
const HISTORY_LIMIT = 12;
const ENGINE_WEIGHTS = { hard_profile: 35, assessment: 35, preference: 15, mood: 15 };

const PATTERN_TYPES = ['good_match', 'bad_match', 'overestimated_match', 'underestimated_match'];
const ERROR_SOURCES = [
  'assessment_bias',
  'preference_mismatch',
  'mood_noise',
  'engine_overweight',
  'engine_underweight',
];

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

function clampHint(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return 0;
  return Math.max(-1, Math.min(1, Math.round(x * 100) / 100));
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

function parseReasons(raw) {
  if (Array.isArray(raw)) return raw.map((r) => String(r));
  try {
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed.map((r) => String(r)) : [];
  } catch {
    return [];
  }
}

function mapFeedbackRow(row) {
  if (!row) return null;
  const rejectReasons = (() => {
    if (Array.isArray(row.reject_reasons)) return row.reject_reasons;
    try {
      return JSON.parse(row.reject_reasons || '[]');
    } catch {
      return [];
    }
  })();
  return {
    memberId: row.member_id,
    partnerId: row.partner_id,
    decision: row.decision,
    accepted: row.decision === 'accept',
    rejected: row.decision === 'reject',
    rejectReasons: rejectReasons || [],
    overallScore: row.overall_score,
    continueInterest: row.continue_interest,
    concernPoints: row.concern_points || '',
    interestedPoints: row.interested_points || '',
    scoreAppearance: row.score_appearance,
    scoreCommunication: row.score_communication,
    scoreValues: row.score_values,
    updatedAt: row.updated_at?.toISOString?.() || row.updated_at,
  };
}

function buildMemberSnapshot(member, aiProfile) {
  const bundle = buildMemberBundle(member, aiProfile || null);
  return {
    memberId: member.memberId,
    profile: bundle.profile,
    values: bundle.values,
    match: bundle.partnerRequirements,
    assessment: bundle.assessment || null,
    aiProfile: bundle.aiProfile,
  };
}

function scoreDirectionBreakdown(memberA, memberB, moodA, moodB, moodAnalysisMap) {
  if (!memberA || !memberB) return null;
  const moodMap = new Map([
    [memberA.memberId, moodA || ''],
    [memberB.memberId, moodB || ''],
  ]);
  const analysisMap = moodAnalysisMap || new Map();
  if (!analysisMap.has(memberA.memberId) && moodA) {
    analysisMap.set(memberA.memberId, tuesdayMatchEngine.analyzeWeeklyMood(moodA));
  }
  if (!analysisMap.has(memberB.memberId) && moodB) {
    analysisMap.set(memberB.memberId, tuesdayMatchEngine.analyzeWeeklyMood(moodB));
  }

  const ab = tuesdayMatchEngine.scoreDirection(memberA, memberB, moodMap, analysisMap);
  const ba = tuesdayMatchEngine.scoreDirection(memberB, memberA, moodMap, analysisMap);
  if (!ab && !ba) return null;

  return {
    ab: ab ? {
      total: ab.total,
      hard: ab.hard,
      assessment: ab.assessment,
      preference: ab.preference,
      mood: ab.mood,
      assessmentWarnings: ab.assessmentWarnings || [],
      preferenceReasons: ab.preferenceReasons || [],
    } : null,
    ba: ba ? {
      total: ba.total,
      hard: ba.hard,
      assessment: ba.assessment,
      preference: ba.preference,
      mood: ba.mood,
      assessmentWarnings: ba.assessmentWarnings || [],
      preferenceReasons: ba.preferenceReasons || [],
    } : null,
    combined: ab && ba ? Math.round((ab.total + ba.total) / 2) : (ab?.total || ba?.total || null),
    engineWeights: ENGINE_WEIGHTS,
    note: '只读分项对照，非改权重依据',
  };
}

function inferPatternType({
  publishedScore,
  quality,
  rejectFb,
  acceptBoth,
  positiveDate,
}) {
  if (quality?.is_false_positive_match || (publishedScore >= 68 && rejectFb)) {
    return 'overestimated_match';
  }
  if (quality?.is_hidden_potential_match || (publishedScore < 58 && (acceptBoth || positiveDate))) {
    return 'underestimated_match';
  }
  if (quality?.is_true_positive_match || (acceptBoth && publishedScore >= 68)) {
    return 'good_match';
  }
  if (rejectFb || quality?.match_quality_score < 45) {
    return 'bad_match';
  }
  return publishedScore >= 68 ? 'overestimated_match' : 'bad_match';
}

function inferErrorSources({
  patternType,
  breakdown,
  weekFeedbackA,
  weekFeedbackB,
  moodA,
  moodB,
  rejectFb,
}) {
  const sources = new Set();
  const warnings = [
    ...(breakdown?.ab?.assessmentWarnings || []),
    ...(breakdown?.ba?.assessmentWarnings || []),
  ];
  const prefReasons = [
    ...(breakdown?.ab?.preferenceReasons || []),
    ...(breakdown?.ba?.preferenceReasons || []),
  ].join(' ');

  if (warnings.length) sources.add('assessment_bias');
  if (/未满足|不符|差距|偏低|红线/.test(prefReasons)
    || [weekFeedbackA, weekFeedbackB].some((fb) => /appearance_mismatch|values_gap|reality_gap/.test((fb?.rejectReasons || []).join(' ')))) {
    sources.add('preference_mismatch');
  }

  const positiveMood = /开心|期待|不错|放松|积极/.test(`${moodA} ${moodB}`);
  if (positiveMood && rejectFb) sources.add('mood_noise');

  if (patternType === 'overestimated_match') {
    if ((breakdown?.ab?.assessment || 0) + (breakdown?.ba?.assessment || 0) > 50) {
      sources.add('engine_overweight');
    }
    if ((breakdown?.ab?.preference || 0) + (breakdown?.ba?.preference || 0) < 12) {
      sources.add('engine_underweight');
    }
  }

  if (patternType === 'underestimated_match') {
    sources.add('engine_underweight');
    if ((breakdown?.ab?.mood || 0) + (breakdown?.ba?.mood || 0) < 10) {
      sources.add('mood_noise');
    }
  }

  if (!sources.size) sources.add('assessment_bias');
  return [...sources].filter((s) => ERROR_SOURCES.includes(s));
}

function buildWeightHints(patternType, errorSources) {
  const hints = {
    assessment: 0,
    preference: 0,
    mood: 0,
    hard_profile: 0,
  };

  if (patternType === 'overestimated_match') {
    if (errorSources.includes('assessment_bias') || errorSources.includes('engine_overweight')) {
      hints.assessment = -0.05;
    }
    if (errorSources.includes('preference_mismatch') || errorSources.includes('engine_underweight')) {
      hints.preference = 0.05;
    }
    if (errorSources.includes('mood_noise')) hints.mood = -0.03;
  }

  if (patternType === 'underestimated_match') {
    hints.assessment = 0.03;
    hints.preference = 0.04;
    if (errorSources.includes('mood_noise')) hints.mood = 0.03;
  }

  if (patternType === 'bad_match') {
    hints.preference = 0.04;
    hints.assessment = -0.02;
  }

  Object.keys(hints).forEach((k) => {
    hints[k] = clampHint(hints[k]);
  });
  return hints;
}

function analyzeMatchPatternRuleBased(context) {
  const {
    resultRow,
    breakdown,
    quality,
    weekFeedbackA,
    weekFeedbackB,
    dateFeedback,
    moodA,
    moodB,
  } = context;

  const publishedScore = clampPct(resultRow?.score);
  const reasons = parseReasons(resultRow?.reasons);
  const rejectFb = [weekFeedbackA, weekFeedbackB].find((fb) => fb?.rejected);
  const acceptBoth = weekFeedbackA?.accepted && weekFeedbackB?.accepted;
  const positiveDate = (dateFeedback || []).some((d) => d.satisfaction != null && d.satisfaction >= 4);

  const patternType = inferPatternType({
    publishedScore,
    quality,
    rejectFb,
    acceptBoth,
    positiveDate,
  });

  const errorSources = inferErrorSources({
    patternType,
    breakdown,
    weekFeedbackA,
    weekFeedbackB,
    moodA,
    moodB,
    rejectFb,
  });

  const pairPatterns = patternCodes.inferPatternsFromPairContext({
    weekFeedbackA,
    weekFeedbackB,
    publishedScore,
    moodA,
    moodB,
    quality,
    breakdown,
  });

  const falsePositiveReason = patternType === 'overestimated_match'
    ? boundedString(
      `engine_overestimated_match_outcome score=${publishedScore}`
      + `${rejectFb ? ' consent_reject_observed' : ' fit_signal_weak'}`,
      180
    )
    : '';

  const falseNegativeReason = patternType === 'underestimated_match'
    ? boundedString(
      `engine_underestimated_match_outcome score=${publishedScore}`,
      180
    )
    : '';

  const whatEngineMissed = patternType === 'overestimated_match'
    ? boundedString(
      `engine_overweight_assessment_vs_live_feedback error_source=${errorSources.join(',') || 'preference_mismatch'}`,
      200
    )
    : patternType === 'underestimated_match'
      ? boundedString('引擎低估了双向潜力与线下互动正向信号', 200)
      : patternType === 'good_match'
        ? boundedString('当前模式与结果较一致，未见显著漏检', 200)
        : boundedString('引擎对负面反馈与隐性不适配的提前识别不足', 200);

  const sampleCount = [weekFeedbackA, weekFeedbackB].filter(Boolean).length
    + (dateFeedback || []).length;
  const confidence = clamp01(
    sampleCount >= 2 ? 0.72 : sampleCount === 1 ? 0.55 : 0.38
  );

  return {
    match_pattern_type: patternType,
    error_source: errorSources,
    failure_type: pairPatterns.failure_type,
    what_engine_failed_to_detect: whatEngineMissed,
    hidden_incompatibility_signals: pairPatterns.hidden_signals.length
      ? pairPatterns.hidden_signals
      : ['insufficient_interaction_signal_data'],
    hidden_signals: pairPatterns.hidden_signals.length
      ? pairPatterns.hidden_signals
      : ['insufficient_interaction_signal_data'],
    false_positive_reason: falsePositiveReason,
    false_negative_reason: falseNegativeReason,
    system_learning_suggestion: boundedString(
      patternType === 'overestimated_match'
        ? `建议复盘：当 ${errorSources.join('、')} 同时出现时，降低对高 engine score 的乐观预期；`
          + `优先关注偏好与现实反馈偏差（reasons: ${reasons.slice(0, 1).join('') || '无'}）`
        : patternType === 'underestimated_match'
          ? '建议复盘：低分配对若出现正向反馈，可收集更多「低分高潜力」样本用于离线特征复盘'
          : patternType === 'good_match'
            ? '本配对可作为正样本归档，观察哪些分项与成功反馈一致'
            : '建议复盘：拒绝原因与 concern 字段应纳入未来学习特征',
      240
    ),
    should_adjust_feature_weights_hint: buildWeightHints(patternType, errorSources),
    confidence,
    method: 'rule_heuristic',
  };
}

function normalizeLearningSignal(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('学习信号为空或格式无效');
  }

  const pattern = PATTERN_TYPES.includes(raw.match_pattern_type)
    ? raw.match_pattern_type
    : 'bad_match';

  const errorSource = (Array.isArray(raw.error_source) ? raw.error_source : [])
    .filter((s) => ERROR_SOURCES.includes(s));

  const hintsRaw = raw.should_adjust_feature_weights_hint || raw.weightHints || {};
  const should_adjust_feature_weights_hint = {
    assessment: clampHint(hintsRaw.assessment),
    preference: clampHint(hintsRaw.preference),
    mood: clampHint(hintsRaw.mood),
    hard_profile: clampHint(hintsRaw.hard_profile ?? hintsRaw.hard),
  };

  return {
    match_pattern_type: pattern,
    error_source: errorSource.length ? errorSource : ['assessment_bias'],
    failure_type: patternCodes.normalizeFailureTypes(raw.failure_type),
    what_engine_failed_to_detect: boundedString(raw.what_engine_failed_to_detect, 240),
    hidden_incompatibility_signals: patternCodes.normalizeHiddenSignals(raw.hidden_incompatibility_signals),
    hidden_signals: patternCodes.normalizeHiddenSignals(raw.hidden_signals || raw.hidden_incompatibility_signals),
    false_positive_reason: boundedString(raw.false_positive_reason, 200),
    false_negative_reason: boundedString(raw.false_negative_reason, 200),
    system_learning_suggestion: boundedString(raw.system_learning_suggestion, 260),
    should_adjust_feature_weights_hint,
    confidence: clamp01(raw.confidence),
    method: 'ai_llm',
  };
}

function buildOptimizerContext({
  resultRow,
  memberA,
  memberB,
  aiProfileA,
  aiProfileB,
  moodA,
  moodB,
  weekFeedbackA,
  weekFeedbackB,
  dateFeedback,
  breakdown,
  quality,
}) {
  return {
    matchResult: {
      weekKey: String(resultRow?.week_key || '').slice(0, 10),
      memberA: resultRow?.member_a_id,
      memberB: resultRow?.member_b_id,
      engineScore: clampPct(resultRow?.score),
      reasons: parseReasons(resultRow?.reasons),
      note: '只读，不得修改 engine 或 score',
    },
    scoreBreakdown: breakdown,
    memberA: buildMemberSnapshot(memberA, aiProfileA),
    memberB: buildMemberSnapshot(memberB, aiProfileB),
    weeklyMood: {
      memberA: boundedString(moodA, 120),
      memberB: boundedString(moodB, 120),
    },
    consentFeedback: {
      memberA: weekFeedbackA,
      memberB: weekFeedbackB,
      mutualAccept: !!(weekFeedbackA?.accepted && weekFeedbackB?.accepted),
      anyReject: !!(weekFeedbackA?.rejected || weekFeedbackB?.rejected),
    },
    dateFeedback: dateFeedback || [],
    qualityReference: quality ? {
      match_quality_score: quality.match_quality_score,
      is_true_positive_match: quality.is_true_positive_match,
      is_false_positive_match: quality.is_false_positive_match,
      is_hidden_potential_match: quality.is_hidden_potential_match,
    } : null,
  };
}

async function loadDateFeedbackForPair(memberAId, memberBId, limit = 8) {
  const [histA, histB] = await Promise.all([
    predictor.loadHistoricalFeedback(memberAId, limit),
    predictor.loadHistoricalFeedback(memberBId, limit),
  ]);

  const partnerIds = new Set([memberAId, memberBId]);
  const dates = [...(histA.dates || []), ...(histB.dates || [])]
    .filter((d) => partnerIds.has(d.partnerId))
    .slice(0, limit);

  return dates.map((d) => ({
    memberId: d.partnerId === memberBId ? memberAId : memberBId,
    partnerId: d.partnerId,
    satisfaction: d.satisfaction,
    followUp: d.followUp || '',
    interviewNotes: d.interviewNotes || '',
    scheduledAt: d.scheduledAt,
  }));
}

/**
 * @param {object} input
 */
async function analyzeMatchPattern(input = {}) {
  const resultRow = input.resultRow || input.tuesdayMatchResult;
  const memberA = input.memberA;
  const memberB = input.memberB;
  if (!resultRow?.member_a_id || !resultRow?.member_b_id) {
    return { error: '请提供匹配结果行' };
  }
  if (!memberA || !memberB) return { error: '请提供双方会员资料' };

  const weekKey = String(input.weekKey || resultRow.week_key || '').slice(0, 10);
  const moodA = input.moodA || '';
  const moodB = input.moodB || '';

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
  const dateFeedback = input.dateFeedback
    || await loadDateFeedbackForPair(memberA.memberId, memberB.memberId);

  const breakdown = input.scoreBreakdown
    || scoreDirectionBreakdown(memberA, memberB, moodA, moodB, input.moodAnalysisMap);

  let quality = input.qualityAnalysis;
  if (!quality) {
    const qualityOutcome = await matchQualityAnalyzer.analyzeMatchQuality({
      resultRow,
      memberA,
      memberB,
      weekKey,
      moodA,
      moodB,
      weekFeedbackA: input.weekFeedbackA,
      weekFeedbackB: input.weekFeedbackB,
      aiProfileA,
      aiProfileB,
      preferAi: false,
    });
    quality = qualityOutcome?.analysis;
  }

  const ruleSignal = analyzeMatchPatternRuleBased({
    resultRow,
    breakdown,
    quality,
    weekFeedbackA,
    weekFeedbackB,
    dateFeedback,
    moodA,
    moodB,
  });

  const preferAi = input.preferAi !== false;
  if (!preferAi || !aiService.isConfigured()) {
    return {
      ok: true,
      weekKey,
      memberA: memberA.memberId,
      memberB: memberB.memberId,
      learning: ruleSignal,
      meta: { method: 'rule_heuristic' },
    };
  }

  const context = buildOptimizerContext({
    resultRow,
    memberA,
    memberB,
    aiProfileA,
    aiProfileB,
    moodA,
    moodB,
    weekFeedbackA,
    weekFeedbackB,
    dateFeedback,
    breakdown,
    quality,
  });

  let lastError = null;
  for (let attempt = 1; attempt <= MAX_PARSE_RETRY; attempt += 1) {
    try {
      const result = await aiService.chatJson({
        scene: 'match-system-optimizer',
        system: optimizerPrompt.SYSTEM_PROMPT,
        user: optimizerPrompt.buildUserPrompt(context),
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

      const normalized = normalizeLearningSignal(result.data?.json);
      return {
        ok: true,
        weekKey,
        memberA: memberA.memberId,
        memberB: memberB.memberId,
        learning: normalized,
        meta: { method: 'ai_llm', aiMeta: result.meta },
        ruleFallback: ruleSignal,
      };
    } catch (err) {
      lastError = err;
      console.warn(`[match-system-optimizer] AI failed attempt=${attempt}:`, err.message);
    }
  }

  return {
    ok: true,
    weekKey,
    memberA: memberA.memberId,
    memberB: memberB.memberId,
    learning: ruleSignal,
    meta: { method: 'rule_heuristic', aiError: lastError?.message || 'AI 调用失败' },
  };
}

async function loadAndAnalyzePattern(memberAId, memberBId, weekKey, opts = {}) {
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

  return analyzeMatchPattern({
    resultRow,
    memberA,
    memberB,
    weekKey: wk,
    moodA: opts.moodA ?? enrollA?.weekly_mood ?? '',
    moodB: opts.moodB ?? enrollB?.weekly_mood ?? '',
    weekFeedbackA: fbA,
    weekFeedbackB: fbB,
    preferAi: opts.preferAi,
    qualityAnalysis: opts.qualityAnalysis,
    aiProfileA: opts.aiProfileA,
    aiProfileB: opts.aiProfileB,
  });
}

module.exports = {
  ENGINE_WEIGHTS,
  PATTERN_TYPES,
  ERROR_SOURCES,
  parseReasons,
  scoreDirectionBreakdown,
  analyzeMatchPatternRuleBased,
  normalizeLearningSignal,
  analyzeMatchPattern,
  loadAndAnalyzePattern,
};
