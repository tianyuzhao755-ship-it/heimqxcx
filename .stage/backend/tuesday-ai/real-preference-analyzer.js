/**
 * 真实择偶偏好分析器
 *
 * 从行为识别真实偏好，对比声明偏好
 * 不建议具体配谁、不改变系统匹配
 */

const db = require('../db');
const aiService = require('../ai-service');
const assessmentModel = require('../assessment');
const { buildMemberContext } = require('../member-ai-profile');
const predictor = require('./relationship-success-predictor');
const preferencePrompt = require('../ai-prompt/real-preference-analyzer');

const MAX_PARSE_RETRY = 2;
const HISTORY_LIMIT = 24;

const VECTOR_KEYS = [
  'communication',
  'appearance',
  'emotional_stability',
  'life_stage',
  'values_alignment',
];

const REJECT_DIMENSION_MAP = {
  appearance_mismatch: 'appearance',
  reality_gap: 'life_stage',
  personality: 'communication',
  values_gap: 'values_alignment',
  communication: 'communication',
  not_attracted: 'appearance',
};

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

function cleanStringList(value, maxItems = 6, maxLen = 100) {
  const arr = Array.isArray(value) ? value : (value ? [value] : []);
  return arr
    .map((x) => String(x || '').trim())
    .filter(Boolean)
    .map((x) => (x.length > maxLen ? `${x.slice(0, maxLen)}…` : x))
    .slice(0, maxItems);
}

function buildDeclaredPreference(member) {
  const ctx = buildMemberContext(member);
  const prefs = ctx.partnerRequirements?.partnerPrefs || {};
  return {
    seekingType: ctx.partnerRequirements?.seekingType || '',
    marriagePlan: ctx.partnerRequirements?.marriagePlan || '',
    wantChildren: ctx.partnerRequirements?.wantChildren || '',
    ageRange: [prefs.ageMin, prefs.ageMax].filter((v) => v != null),
    heightRange: [prefs.heightMin, prefs.heightMax].filter((v) => v != null),
    educationMin: prefs.educationMin || '',
    incomeMin: prefs.incomeMin || '',
    cityPreference: prefs.cityPreference || prefs.preferredCities || '',
    personalityPrefs: prefs.personalityPrefs || [],
    occupationPrefs: prefs.occupationPrefs || [],
    appearanceTypePrefs: prefs.appearanceTypePrefs || [],
    niceToHave: prefs.niceToHave || [],
    assessmentMeiqiuType: ctx.assessment?.meiqiuType?.name
      || member.assessment?.meiqiuType?.name
      || null,
    source: 'profile_and_questionnaire',
  };
}

function mapConsentRow(row) {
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
    weekKey: row.week_key,
    partnerId: row.partner_id,
    decision: row.decision,
    accepted: row.decision === 'accept',
    rejected: row.decision === 'reject',
    overallScore: row.overall_score,
    continueInterest: row.continue_interest,
    scoreAppearance: row.score_appearance,
    scoreCommunication: row.score_communication,
    scoreValues: row.score_values,
    concernPoints: row.concern_points || '',
    interestedPoints: row.interested_points || '',
    rejectReasons,
    updatedAt: row.updated_at?.toISOString?.() || row.updated_at,
  };
}

function mapMatchRow(row, memberId) {
  const partnerId = row.member_a_id === memberId ? row.member_b_id : row.member_a_id;
  return {
    weekKey: row.week_key,
    partnerId,
    engineScore: row.score,
    reasons: (() => {
      try {
        return Array.isArray(row.reasons) ? row.reasons : JSON.parse(row.reasons || '[]');
      } catch {
        return [];
      }
    })(),
  };
}

async function loadBehaviorHistory(memberId, limit = HISTORY_LIMIT) {
  const id = String(memberId || '').trim();
  if (!id) {
    return {
      matchHistory: [],
      consentHistory: [],
      dateFeedback: [],
      summary: { matchCount: 0, consentCount: 0, dateCount: 0 },
    };
  }

  const [matchRows, consentRows, dateBundle] = await Promise.all([
    db.listTuesdayMatchResultsForMember(id),
    db.listTuesdayMatchFeedbacksForMember(id, limit),
    predictor.loadHistoricalFeedback(id, limit),
  ]);

  const matchHistory = matchRows.slice(0, limit).map((r) => mapMatchRow(r, id));
  const consentHistory = consentRows.map(mapConsentRow).filter(Boolean);
  const dateFeedback = (dateBundle.dates || []).slice(0, limit);

  return {
    matchHistory,
    consentHistory,
    dateFeedback,
    summary: {
      matchCount: matchHistory.length,
      consentCount: consentHistory.length,
      dateCount: dateFeedback.length,
      acceptCount: consentHistory.filter((c) => c.accepted).length,
      rejectCount: consentHistory.filter((c) => c.rejected).length,
    },
  };
}

function avg(nums) {
  const arr = nums.filter((n) => n != null && Number.isFinite(n));
  if (!arr.length) return null;
  return arr.reduce((s, n) => s + n, 0) / arr.length;
}

function buildObservedPreference(history) {
  const { consentHistory = [], dateFeedback = [], matchHistory = [] } = history;

  const accepted = consentHistory.filter((c) => c.accepted);
  const rejected = consentHistory.filter((c) => c.rejected);

  const rejectReasonCounts = {};
  rejected.forEach((r) => {
    (r.rejectReasons || []).forEach((reason) => {
      rejectReasonCounts[reason] = (rejectReasonCounts[reason] || 0) + 1;
    });
  });

  const topRejectReasons = Object.entries(rejectReasonCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([reason, count]) => ({ reason, count }));

  const avgAcceptedScore = avg(accepted.map((a) => a.overallScore));
  const avgAcceptedEngine = avg(
    accepted.map((a) => matchHistory.find((m) => m.weekKey === a.weekKey)?.engineScore)
  );

  return {
    acceptCount: accepted.length,
    rejectCount: rejected.length,
    topRejectReasons,
    avgAcceptedOverallScore: avgAcceptedScore,
    avgAcceptedEngineScore: avgAcceptedEngine,
    avgAppearanceWhenRated: avg(consentHistory.map((c) => c.scoreAppearance)),
    avgCommunicationWhenRated: avg(consentHistory.map((c) => c.scoreCommunication)),
    avgValuesWhenRated: avg(consentHistory.map((c) => c.scoreValues)),
    continueInterestRate: consentHistory.length
      ? accepted.filter((a) => a.continueInterest).length / Math.max(1, accepted.length)
      : null,
    avgDateSatisfaction: avg(dateFeedback.map((d) => d.satisfaction)),
    recentConcerns: consentHistory
      .map((c) => c.concernPoints)
      .filter(Boolean)
      .slice(0, 3),
    source: 'behavior_history',
  };
}

function buildRealPreferenceVector(observed, declared) {
  const commScores = observed.avgCommunicationWhenRated;
  const appearScores = observed.avgAppearanceWhenRated;
  const valuesScores = observed.avgValuesWhenRated;

  const communication = clamp01(
    commScores != null ? commScores / 5 : 0.5
      + (observed.continueInterestRate != null ? observed.continueInterestRate * 0.15 : 0)
  );

  const appearance = clamp01(
    appearScores != null ? appearScores / 5 : 0.45
  );

  const emotionalStability = clamp01(
    (observed.continueInterestRate ?? 0.5) * 0.6
    + (observed.avgDateSatisfaction != null ? observed.avgDateSatisfaction / 5 * 0.4 : 0.2)
  );

  const lifeStage = clamp01(
    observed.rejectCount && observed.topRejectReasons.some((r) => r.reason === 'reality_gap')
      ? 0.65
      : 0.5
  );

  const valuesAlignment = clamp01(
    valuesScores != null ? valuesScores / 5 : 0.5
  );

  const vector = {
    communication,
    appearance,
    emotional_stability: emotionalStability,
    life_stage: lifeStage,
    values_alignment: valuesAlignment,
  };

  observed.topRejectReasons.forEach(({ reason, count }) => {
    const dim = REJECT_DIMENSION_MAP[reason];
    if (!dim || vector[dim] == null) return;
    vector[dim] = clamp01(vector[dim] - Math.min(0.25, count * 0.08));
  });

  if (observed.acceptCount >= 2 && observed.avgAcceptedEngineScore != null) {
    vector.values_alignment = clamp01(
      vector.values_alignment * 0.7 + (observed.avgAcceptedEngineScore / 100) * 0.3
    );
  }

  return vector;
}

function buildPreferenceConflicts(declared, observed, vector) {
  const conflicts = [];

  if ((declared.appearanceTypePrefs || []).length && vector.appearance < 0.45) {
    conflicts.push({
      dimension: 'appearance',
      conflict: '声明重视外貌类型，但行为评分与拒绝记录显示外貌权重实际偏低或波动大',
    });
  }

  if ((declared.personalityPrefs || []).length && vector.communication < 0.5) {
    conflicts.push({
      dimension: 'communication',
      conflict: '声明性格偏好明确，但见面沟通评分与拒绝原因显示相处节奏不匹配',
    });
  }

  if (observed.topRejectReasons.some((r) => r.reason === 'values_gap')
    && (declared.niceToHave || []).length) {
    conflicts.push({
      dimension: 'values_alignment',
      conflict: '填写偏好较理想化，但行为中多次因价值观差异拒绝',
    });
  }

  if (observed.rejectCount > observed.acceptCount && (observed.avgAcceptedEngineScore || 0) > 70) {
    conflicts.push({
      dimension: 'life_stage',
      conflict: '对高分匹配仍频繁拒绝，声明条件与真实接受行为存在落差',
    });
  }

  return conflicts.slice(0, 4);
}

function buildStableUnstablePatterns(history, observed) {
  const stable = [];
  const unstable = [];

  if (observed.acceptCount >= 2 && observed.continueInterestRate >= 0.5) {
    stable.push('接受后多数愿意继续了解，偏好较稳定');
  }
  if (observed.avgCommunicationWhenRated >= 4) {
    stable.push('对沟通顺畅的对象评分持续偏高');
  }
  if (observed.avgValuesWhenRated >= 4) {
    stable.push('价值观契合对象获得更高见面评分');
  }

  if (observed.rejectCount >= 2) {
    unstable.push(`历史拒绝 ${observed.rejectCount} 次，需关注重复模式`);
  }
  if (observed.topRejectReasons.length) {
    unstable.push(`高频拒绝原因：${observed.topRejectReasons.map((r) => r.reason).join('、')}`);
  }
  const highScoreReject = history.consentHistory.filter((c) => {
    const match = history.matchHistory.find((m) => m.weekKey === c.weekKey);
    return c.rejected && match && match.engineScore >= 68;
  });
  if (highScoreReject.length) {
    unstable.push(`曾对 ${highScoreReject.length} 次高分匹配仍拒绝`);
  }

  if (!stable.length) stable.push('行为样本不足，稳定模式待积累');
  if (!unstable.length && observed.rejectCount) unstable.push('拒绝样本较少，波动待观察');

  return {
    stable_patterns: stable.slice(0, 5),
    unstable_patterns: unstable.slice(0, 5),
  };
}

function buildNextMatchArchetype(vector, conflicts, declared) {
  const traits = [];
  if (vector.communication >= 0.6) traits.push('沟通节奏同频');
  if (vector.values_alignment >= 0.65) traits.push('价值观一致');
  if (vector.emotional_stability >= 0.6) traits.push('情绪稳定、可预期相处');
  if (vector.life_stage >= 0.55) traits.push('人生阶段与现实条件匹配');
  if (vector.appearance >= 0.55) traits.push('外在气质符合长期审美');

  const conflictHint = conflicts[0]?.dimension
    ? `需减少「${conflicts[0].dimension}」维度言行落差`
    : '';

  return boundedString(
    traits.length
      ? `下一阶段的理想对象画像（类型描述）：${traits.join('、')}；`
        + `${conflictHint || '优先验证双向相处感受而非仅看条件分'}`
      : `建议优先寻找与声明偏好（${(declared.personalityPrefs || []).slice(0, 2).join('、') || '三观同频'}）一致、且沟通安全感强的对象类型`,
    220
  );
}

function computeRepeatBadMatchRisk(history, observed) {
  const highScoreRejects = history.consentHistory.filter((c) => {
    const m = history.matchHistory.find((row) => row.weekKey === c.weekKey);
    return c.rejected && m && m.engineScore >= 68;
  }).length;

  const samples = observed.acceptCount + observed.rejectCount;
  if (!samples) return 0.35;

  let risk = observed.rejectCount / samples * 0.5;
  risk += highScoreRejects * 0.12;
  if (observed.topRejectReasons.length >= 2) risk += 0.1;

  return clamp01(risk);
}

function analyzeRealPreferenceRuleBased({
  member,
  history,
  declared,
  observed,
  weeklyMood,
  aiProfile,
}) {
  const vector = buildRealPreferenceVector(observed, declared);
  const conflicts = buildPreferenceConflicts(declared, observed, vector);
  const patterns = buildStableUnstablePatterns(history, observed);

  return {
    declared_preference: declared,
    observed_preference: observed,
    real_preference_vector: vector,
    preference_conflicts: conflicts,
    stable_patterns: patterns.stable_patterns,
    unstable_patterns: patterns.unstable_patterns,
    who_user_should_match_with_next: buildNextMatchArchetype(vector, conflicts, declared),
    risk_of_repeating_bad_match_pattern: computeRepeatBadMatchRisk(history, observed),
    weekly_mood_context: boundedString(weeklyMood, 120),
    ai_profile_learning_notes: boundedString(aiProfile?.learningNotes, 160),
    method: 'rule_heuristic',
  };
}

function normalizeRealPreference(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('偏好分析结果为空或格式无效');
  }

  const vectorRaw = raw.real_preference_vector || raw.realPreferenceVector || {};
  const real_preference_vector = {};
  VECTOR_KEYS.forEach((k) => {
    real_preference_vector[k] = clamp01(vectorRaw[k]);
  });

  const conflicts = (Array.isArray(raw.preference_conflicts) ? raw.preference_conflicts : [])
    .map((c) => ({
      dimension: boundedString(c.dimension || c.dim, 40),
      conflict: boundedString(c.conflict || c.description, 160),
    }))
    .filter((c) => c.dimension)
    .slice(0, 4);

  const whoNext = boundedString(raw.who_user_should_match_with_next, 240);
  if (/^1\d{10}$/.test(whoNext) || /\b(member|用户)[-_]?\w+/i.test(whoNext)) {
    throw new Error('who_user_should_match_with_next 不得包含具体个人标识');
  }

  return {
    declared_preference: raw.declared_preference || raw.declaredPreference || {},
    observed_preference: raw.observed_preference || raw.observedPreference || {},
    real_preference_vector,
    preference_conflicts: conflicts,
    stable_patterns: cleanStringList(raw.stable_patterns || raw.stablePatterns),
    unstable_patterns: cleanStringList(raw.unstable_patterns || raw.unstablePatterns),
    who_user_should_match_with_next: whoNext,
    risk_of_repeating_bad_match_pattern: clamp01(raw.risk_of_repeating_bad_match_pattern),
    method: 'ai_llm',
  };
}

function enrichAssessment(member) {
  if (!member?.assessment) return null;
  try {
    return assessmentModel.enrichAssessment(member.assessment, { member }) || member.assessment;
  } catch {
    return member.assessment;
  }
}

function buildAnalyzerContext({
  member,
  history,
  declared,
  observed,
  weeklyMood,
  aiProfile,
}) {
  const assessment = enrichAssessment(member);
  return {
    memberSummary: {
      memberId: member.memberId,
      gender: member.profile?.gender,
      city: member.profile?.city,
      age: member.profile?.age,
    },
    declaredPreference: declared,
    matchHistory: history.matchHistory,
    consentHistory: history.consentHistory,
    dateFeedback: history.dateFeedback,
    assessmentSummary: assessment ? {
      meiqiuType: assessment.meiqiuType?.name || null,
      dimensions: assessment.dimensions || null,
      reliability: assessment.reliability || null,
    } : null,
    weeklyMood: boundedString(weeklyMood, 200),
    aiProfileReference: aiProfile ? {
      realPreferences: aiProfile.realPreferences || [],
      idealVsReal: aiProfile.idealVsReal || [],
      preferenceConfidence: aiProfile.preferenceConfidence || '',
      learningNotes: aiProfile.learningNotes || '',
    } : null,
    observedSummary: observed,
  };
}

/**
 * @param {object} input
 * @param {string} input.memberId
 * @param {object} [input.member]
 * @param {string} [input.weeklyMood]
 * @param {object} [input.behaviorHistory]
 * @param {boolean} [input.preferAi]
 */
async function analyzeRealPreference(input = {}) {
  const memberId = String(input.memberId || input.member?.memberId || '').trim();
  if (!memberId) return { error: '请提供 memberId' };

  const member = input.member || await db.findMemberById(memberId);
  if (!member) return { error: '会员不存在' };

  const history = input.behaviorHistory || await loadBehaviorHistory(memberId);
  const declared = buildDeclaredPreference(member);
  const observed = buildObservedPreference(history);

  let weeklyMood = input.weeklyMood || '';
  if (!weeklyMood && input.weekKey) {
    const enroll = await db.getTuesdayMatchEnrollment(memberId, input.weekKey);
    weeklyMood = enroll?.weekly_mood || '';
  }

  const aiProfile = input.aiProfile || await db.getUserAiProfile(memberId);

  const ruleResult = analyzeRealPreferenceRuleBased({
    member,
    history,
    declared,
    observed,
    weeklyMood,
    aiProfile,
  });

  const preferAi = input.preferAi !== false;
  if (!preferAi || !aiService.isConfigured()) {
    return {
      ok: true,
      memberId,
      preference: ruleResult,
      meta: {
        method: 'rule_heuristic',
        sampleCount: history.summary,
      },
    };
  }

  const context = buildAnalyzerContext({
    member,
    history,
    declared,
    observed,
    weeklyMood,
    aiProfile,
  });

  let lastError = null;
  for (let attempt = 1; attempt <= MAX_PARSE_RETRY; attempt += 1) {
    try {
      const result = await aiService.chatJson({
        scene: 'real-preference-analyzer',
        system: preferencePrompt.SYSTEM_PROMPT,
        user: preferencePrompt.buildUserPrompt(context),
        temperature: 0.2,
        metadata: { memberId, attempt },
      });

      if (!result.ok) {
        throw new Error(result.error?.message || result.message || 'AI 调用失败');
      }

      const normalized = normalizeRealPreference(result.data?.json);
      normalized.declared_preference = normalized.declared_preference && Object.keys(normalized.declared_preference).length
        ? normalized.declared_preference
        : declared;
      normalized.observed_preference = normalized.observed_preference && Object.keys(normalized.observed_preference).length
        ? normalized.observed_preference
        : observed;

      return {
        ok: true,
        memberId,
        preference: normalized,
        meta: { method: 'ai_llm', aiMeta: result.meta, sampleCount: history.summary },
        ruleFallback: ruleResult,
      };
    } catch (err) {
      lastError = err;
      console.warn(`[real-preference-analyzer] AI failed attempt=${attempt}:`, err.message);
    }
  }

  return {
    ok: true,
    memberId,
    preference: ruleResult,
    meta: { method: 'rule_heuristic', aiError: lastError?.message, sampleCount: history.summary },
  };
}

async function loadAndAnalyze(memberId, opts = {}) {
  const id = String(memberId || '').trim();
  if (!id) return { error: '请提供 memberId' };

  const member = opts.member || await db.findMemberById(id);
  if (!member) return { error: '会员不存在' };

  let weeklyMood = opts.weeklyMood;
  if (weeklyMood == null && opts.weekKey) {
    const enroll = await db.getTuesdayMatchEnrollment(id, opts.weekKey);
    weeklyMood = enroll?.weekly_mood || '';
  }

  return analyzeRealPreference({
    memberId: id,
    member,
    weekKey: opts.weekKey,
    weeklyMood,
    behaviorHistory: opts.behaviorHistory,
    preferAi: opts.preferAi,
    aiProfile: opts.aiProfile,
  });
}

module.exports = {
  VECTOR_KEYS,
  buildDeclaredPreference,
  loadBehaviorHistory,
  buildObservedPreference,
  buildRealPreferenceVector,
  analyzeRealPreferenceRuleBased,
  normalizeRealPreference,
  analyzeRealPreference,
  loadAndAnalyze,
};
