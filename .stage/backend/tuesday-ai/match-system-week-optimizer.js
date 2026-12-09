/**
 * 婚恋匹配系统周级优化器
 *
 * 分析本轮匹配后系统应如何优化下一轮质量
 * 不修改 engine、不影响当前 match
 */

const db = require('../db');
const aiService = require('../ai-service');
const weekOptimizerPrompt = require('../ai-prompt/match-system-week-optimizer');
const pairOptimizer = require('./match-system-optimizer');
const patternCodes = require('./tuesday-ai-pattern-codes');

const MAX_PARSE_RETRY = 2;
const ENGINE_WEIGHTS = pairOptimizer.ENGINE_WEIGHTS;

function clampPct(n) {
  const x = parseInt(n, 10);
  if (!Number.isFinite(x)) return 0;
  return Math.max(0, Math.min(100, x));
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

function cleanStringList(value, maxItems = 8, maxLen = 120) {
  const arr = Array.isArray(value) ? value : (value ? [value] : []);
  return arr
    .map((x) => String(x || '').trim())
    .filter(Boolean)
    .map((x) => (x.length > maxLen ? `${x.slice(0, maxLen)}…` : x))
    .slice(0, maxItems);
}

function avg(nums) {
  const valid = nums.filter((n) => Number.isFinite(n));
  if (!valid.length) return null;
  return valid.reduce((a, b) => a + b, 0) / valid.length;
}

function summarizeMatchResults(results = []) {
  const scores = results.map((r) => clampPct(r.score));
  return {
    pairCount: results.length,
    avgEngineScore: avg(scores) != null ? Math.round(avg(scores)) : null,
    scoreDistribution: {
      high: scores.filter((s) => s >= 68).length,
      mid: scores.filter((s) => s >= 55 && s < 68).length,
      low: scores.filter((s) => s < 55).length,
    },
    pairs: results.slice(0, 24).map((r) => ({
      memberA: r.member_a_id,
      memberB: r.member_b_id,
      engineScore: clampPct(r.score),
      reasons: pairOptimizer.parseReasons(r.reasons).slice(0, 2),
    })),
  };
}

function summarizeFeedback(feedbacks = []) {
  const accepts = feedbacks.filter((f) => f.decision === 'accept');
  const rejects = feedbacks.filter((f) => f.decision === 'reject');
  const rejectReasonCounts = {};

  rejects.forEach((f) => {
    let reasons = [];
    try {
      reasons = Array.isArray(f.reject_reasons)
        ? f.reject_reasons
        : JSON.parse(f.reject_reasons || '[]');
    } catch {
      reasons = [];
    }
    reasons.forEach((r) => {
      const key = String(r || '').trim();
      if (key) rejectReasonCounts[key] = (rejectReasonCounts[key] || 0) + 1;
    });
  });

  const topRejectReasons = Object.entries(rejectReasonCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([reason, count]) => ({ reason, count }));

  const mutualAcceptPairs = new Set();
  const byPair = new Map();
  feedbacks.forEach((f) => {
    const pk = [f.member_id, f.partner_id].sort().join('|');
    if (!byPair.has(pk)) byPair.set(pk, []);
    byPair.get(pk).push(f);
  });
  byPair.forEach((rows, pk) => {
    if (rows.length >= 2 && rows.every((r) => r.decision === 'accept')) {
      mutualAcceptPairs.add(pk);
    }
  });

  return {
    feedbackCount: feedbacks.length,
    acceptCount: accepts.length,
    rejectCount: rejects.length,
    acceptRate: feedbacks.length ? Math.round((accepts.length / feedbacks.length) * 100) / 100 : null,
    mutualAcceptPairCount: mutualAcceptPairs.size,
    topRejectReasons,
    avgOverallScore: avg(feedbacks.map((f) => f.overall_score)),
    avgContinueInterest: avg(feedbacks.map((f) => f.continue_interest)),
  };
}

function summarizeMismatch(mismatch) {
  if (!mismatch || mismatch.error) {
    return { error: mismatch?.error || '无 mismatch 数据', flaggedCount: 0 };
  }
  return {
    flaggedCount: mismatch.high_score_low_fit_pairs?.length ?? 0,
    riskAssessmentCount: mismatch.risk_assessments?.length ?? 0,
    highRiskCount: (mismatch.risk_assessments || []).filter((r) => r.risk_level === 'high').length,
    highScoreLowFit: (mismatch.high_score_low_fit_pairs || []).slice(0, 8).map((p) => ({
      pairKey: p.pair_key,
      engineScore: p.engine_score,
      severity: p.severity,
      signals: (p.signals || []).slice(0, 2),
    })),
    warningCodes: [...new Set((mismatch.warnings || []).map((w) => w.code).filter(Boolean))].slice(0, 6),
  };
}

function summarizePairLearning(learningSignals = []) {
  const patternCounts = {};
  const errorCounts = {};
  const weightSums = { assessment: 0, preference: 0, mood: 0, hard_profile: 0 };
  let weightCount = 0;
  const missed = [];

  learningSignals.forEach(({ outcome }) => {
    const learning = outcome?.learning;
    if (!learning) return;
    const pt = learning.match_pattern_type || 'bad_match';
    patternCounts[pt] = (patternCounts[pt] || 0) + 1;

    (learning.error_source || []).forEach((e) => {
      errorCounts[e] = (errorCounts[e] || 0) + 1;
    });

    const hints = learning.should_adjust_feature_weights_hint || {};
    if (Object.keys(hints).length) {
      weightCount += 1;
      weightSums.assessment += hints.assessment || 0;
      weightSums.preference += hints.preference || 0;
      weightSums.mood += hints.mood || 0;
      weightSums.hard_profile += hints.hard_profile || 0;
    }

    if (learning.what_engine_failed_to_detect) {
      missed.push(learning.what_engine_failed_to_detect);
    }
  });

  const avgHints = weightCount
    ? {
      assessment: clampHint(weightSums.assessment / weightCount),
      preference: clampHint(weightSums.preference / weightCount),
      mood: clampHint(weightSums.mood / weightCount),
      hard_profile: clampHint(weightSums.hard_profile / weightCount),
    }
    : null;

  return {
    pairCount: learningSignals.length,
    patternCounts,
    errorCounts,
    avgWeightHints: avgHints,
    engineMissedSamples: missed.slice(0, 5),
    items: learningSignals.slice(0, 16).map(({ memberA, memberB, outcome }) => ({
      memberA,
      memberB,
      pattern: outcome?.learning?.match_pattern_type,
      errorSource: outcome?.learning?.error_source,
      confidence: outcome?.learning?.confidence,
    })),
  };
}

function summarizeQuality(qualityAnalyses = []) {
  const scores = [];
  let truePos = 0;
  let falsePos = 0;
  let hidden = 0;

  qualityAnalyses.forEach(({ outcome }) => {
    const a = outcome?.analysis;
    if (!a) return;
    if (a.match_quality_score != null) scores.push(a.match_quality_score);
    if (a.is_true_positive_match) truePos += 1;
    if (a.is_false_positive_match) falsePos += 1;
    if (a.is_hidden_potential_match) hidden += 1;
  });

  return {
    analyzedCount: qualityAnalyses.length,
    avgQualityScore: avg(scores) != null ? Math.round(avg(scores)) : null,
    truePositiveCount: truePos,
    falsePositiveCount: falsePos,
    hiddenPotentialCount: hidden,
  };
}

function summarizeBehaviorPatterns(realPreferences = []) {
  const conflictDims = {};
  const unstable = [];
  const stable = [];
  let highRepeatRisk = 0;

  realPreferences.forEach(({ outcome }) => {
    const pref = outcome?.preference;
    if (!pref) return;
    (pref.preference_conflicts || []).forEach((c) => {
      const dim = c.dimension || 'unknown';
      conflictDims[dim] = (conflictDims[dim] || 0) + 1;
    });
    unstable.push(...(pref.unstable_patterns || []));
    stable.push(...(pref.stable_patterns || []));
    if ((pref.risk_of_repeating_bad_match_pattern || 0) >= 0.6) highRepeatRisk += 1;
  });

  return {
    memberCount: realPreferences.length,
    topConflictDimensions: Object.entries(conflictDims)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([dimension, count]) => ({ dimension, count })),
    highRepeatRiskMemberCount: highRepeatRisk,
    stablePatternSamples: [...new Set(stable)].slice(0, 5),
    unstablePatternSamples: [...new Set(unstable)].slice(0, 5),
  };
}

function buildFeatureHints(learningSummary, feedbackSummary, mismatchSummary) {
  const base = learningSummary.avgWeightHints || {
    assessment: 0,
    preference: 0,
    mood: 0,
    hard_profile: 0,
  };

  const hints = { ...base };

  if ((feedbackSummary.rejectCount || 0) > (feedbackSummary.acceptCount || 0)) {
    hints.preference = clampHint(hints.preference + 0.03);
    hints.assessment = clampHint(hints.assessment - 0.02);
  }

  if ((mismatchSummary.flaggedCount || 0) >= 2) {
    hints.assessment = clampHint(hints.assessment - 0.04);
    hints.preference = clampHint(hints.preference + 0.04);
  }

  const topReject = feedbackSummary.topRejectReasons?.[0]?.reason || '';
  if (/values_gap|personality|communication/.test(topReject)) {
    hints.preference = clampHint(hints.preference + 0.03);
  }
  if (/appearance_mismatch|not_attracted/.test(topReject)) {
    hints.preference = clampHint(hints.preference + 0.02);
  }
  if (/reality_gap/.test(topReject)) {
    hints.hard_profile = clampHint(hints.hard_profile + 0.02);
  }

  return {
    assessment_weight_hint: hints.assessment,
    preference_weight_hint: hints.preference,
    mood_weight_hint: hints.mood,
    hard_profile_weight_hint: hints.hard_profile,
  };
}

function analyzeWeekOptimizationRuleBased(context) {
  const {
    weekKey,
    batchSummary,
    feedbackSummary,
    mismatchSummary,
    learningSummary,
    qualitySummary,
    behaviorSummary,
  } = context;

  const pairCount = batchSummary.pairCount || 0;
  const insights = [];

  if (pairCount) {
    insights.push(
      boundedString(
        `${weekKey} 周共 ${pairCount} 对匹配，平均引擎分 ${batchSummary.avgEngineScore ?? '—'}，`
        + `反馈接受率 ${feedbackSummary.acceptRate != null ? Math.round(feedbackSummary.acceptRate * 100) + '%' : '样本不足'}`,
        200
      )
    );
  }

  const overestimated = learningSummary.patternCounts?.overestimated_match || 0;
  const underestimated = learningSummary.patternCounts?.underestimated_match || 0;
  const bad = learningSummary.patternCounts?.bad_match || 0;
  const good = learningSummary.patternCounts?.good_match || 0;

  if (overestimated >= 2) {
    insights.push('本轮出现多起高分错配（overestimated），引擎乐观度可能偏高');
  }
  if (underestimated >= 1) {
    insights.push('存在低分高潜力样本，建议收集更多 underestimated 正反馈归档');
  }
  if ((mismatchSummary.flaggedCount || 0) >= 2) {
    insights.push(`mismatch 标记 ${mismatchSummary.flaggedCount} 对高分低契合，需复盘分项权重观察方向`);
  }

  const feature_importance_recommendation = buildFeatureHints(
    learningSummary,
    feedbackSummary,
    mismatchSummary
  );

  const common_failure_patterns = patternCodes.normalizeFailureTypes([
    overestimated >= 2 ? 'engine_overestimated_match_outcome' : null,
    bad >= 2 ? 'consent_reject_after_high_score' : null,
    feedbackSummary.topRejectReasons?.[0]
      ? patternCodes.mapRejectReasonCode(feedbackSummary.topRejectReasons[0].reason)?.failure_type?.[0]
      : null,
    (qualitySummary.falsePositiveCount || 0) >= 2 ? 'engine_overestimated_match_outcome' : null,
    (learningSummary.errorCounts?.preference_mismatch || 0) >= 2 ? 'preference_declared_outcome_rejected' : null,
  ].filter(Boolean));

  const common_success_patterns = cleanStringList([
    good >= 2 ? 'true_positive_quality_alignment' : null,
    (feedbackSummary.mutualAcceptPairCount || 0) >= 2 ? 'repeat_accept_cross_match_history' : null,
    (qualitySummary.truePositiveCount || 0) >= 2 ? 'mutual_consent_accept_continue' : null,
  ]);

  const engine_blind_spots = cleanStringList([
    ...learningSummary.engineMissedSamples,
    overestimated >= 1 ? '高分配对未提前识别拒绝意向与隐性不适配' : null,
    underestimated >= 1 ? '低分配对低估了线下互动正向信号' : null,
    (learningSummary.errorCounts?.mood_noise || 0) >= 2 ? '心情噪声干扰了分数与实际反馈的一致性' : null,
    (learningSummary.errorCounts?.preference_mismatch || 0) >= 2 ? '声明偏好与现实接受行为偏差未被充分加权' : null,
  ]);

  const prioritize = [];
  const deemphasize = [];

  if (feature_importance_recommendation.preference_weight_hint > 0.02) {
    prioritize.push('线下反馈与拒绝原因所反映的偏好/相处节奏信号');
  }
  if (feature_importance_recommendation.assessment_weight_hint < -0.02) {
    deemphasize.push('单纯依赖 66 题测评相似度推高高分');
  }
  if (feature_importance_recommendation.mood_weight_hint < -0.02) {
    deemphasize.push('本周心情对配对的过度放大');
  }
  if (feature_importance_recommendation.hard_profile_weight_hint > 0.02) {
    prioritize.push('现实条件与生活阶段一致性（年龄/婚育/城市等硬性差距）');
  }
  if ((mismatchSummary.flaggedCount || 0) >= 1) {
    prioritize.push('高分低契合预警对的复盘特征（concern、reject_reasons）');
  }
  if (!prioritize.length) prioritize.push('继续收集 accept/reject 与派对反馈，扩大学习样本');
  if (!deemphasize.length) deemphasize.push('暂无明确需弱化维度，保持现有引擎权重观察');

  const strategyParts = [];
  if (overestimated + bad > good) {
    strategyParts.push('本轮负向模式多于正向，建议下一轮优先用反馈信号校验高分候选');
  } else if (good > bad) {
    strategyParts.push('本轮正向样本可归档，对照分项得分总结可复制特征');
  }
  if (feature_importance_recommendation.preference_weight_hint > 0) {
    strategyParts.push('偏好与现实行为偏差是主要改进方向');
  }
  strategyParts.push('所有建议仅为离线复盘信号，不自动修改 engine');

  return {
    system_level_insights: insights.length ? insights : ['样本不足，建议积累更多本周反馈后再做系统级复盘'],
    feature_importance_recommendation,
    common_failure_patterns: common_failure_patterns.length
      ? common_failure_patterns
      : ['insufficient_interaction_signal_data'],
    common_success_patterns: common_success_patterns.length
      ? common_success_patterns
      : ['暂无显著共性成功模式'],
    engine_blind_spots: engine_blind_spots.length
      ? engine_blind_spots
      : ['暂未识别显著引擎盲点'],
    what_to_prioritize_next_week_matching: cleanStringList(prioritize, 6),
    what_to_deemphasize_next_week: cleanStringList(deemphasize, 6),
    match_quality_improvement_strategy: boundedString(strategyParts.join('；'), 260),
    method: 'rule_heuristic',
  };
}

function normalizeWeekOptimization(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('系统优化建议为空或格式无效');
  }

  const hintsRaw = raw.feature_importance_recommendation || raw.featureImportanceRecommendation || {};
  const feature_importance_recommendation = {
    assessment_weight_hint: clampHint(
      hintsRaw.assessment_weight_hint ?? hintsRaw.assessment
    ),
    preference_weight_hint: clampHint(
      hintsRaw.preference_weight_hint ?? hintsRaw.preference
    ),
    mood_weight_hint: clampHint(
      hintsRaw.mood_weight_hint ?? hintsRaw.mood
    ),
    hard_profile_weight_hint: clampHint(
      hintsRaw.hard_profile_weight_hint ?? hintsRaw.hard_profile ?? hintsRaw.hard
    ),
  };

  return {
    system_level_insights: cleanStringList(raw.system_level_insights || raw.systemLevelInsights, 8, 200),
    feature_importance_recommendation,
    common_failure_patterns: patternCodes.normalizeFailureTypes(raw.common_failure_patterns || raw.commonFailurePatterns),
    common_success_patterns: cleanStringList(raw.common_success_patterns || raw.commonSuccessPatterns),
    engine_blind_spots: cleanStringList(raw.engine_blind_spots || raw.engineBlindSpots),
    what_to_prioritize_next_week_matching: cleanStringList(
      raw.what_to_prioritize_next_week_matching || raw.whatToPrioritizeNextWeekMatching,
      8
    ),
    what_to_deemphasize_next_week: cleanStringList(
      raw.what_to_deemphasize_next_week || raw.whatToDeemphasizeNextWeek,
      8
    ),
    match_quality_improvement_strategy: boundedString(
      raw.match_quality_improvement_strategy || raw.matchQualityImprovementStrategy,
      280
    ),
    method: 'ai_llm',
  };
}

function buildWeekOptimizerContext(input) {
  const weekKey = String(input.weekKey || '').slice(0, 10);
  const results = input.results || [];
  const feedbacks = input.feedbacks || [];
  const mismatch = input.mismatch || null;
  const learningSignals = input.learningSignals || [];
  const qualityAnalyses = input.qualityAnalyses || [];
  const realPreferences = input.realPreferences || [];

  const batchSummary = summarizeMatchResults(results);
  const feedbackSummary = summarizeFeedback(feedbacks);
  const mismatchSummary = summarizeMismatch(mismatch);
  const learningSummary = summarizePairLearning(learningSignals);
  const qualitySummary = summarizeQuality(qualityAnalyses);
  const behaviorSummary = summarizeBehaviorPatterns(realPreferences);

  return {
    weekKey,
    batchSummary,
    matchResults: batchSummary.pairs,
    feedbackSummary,
    mismatchSummary,
    pairLearningSignals: learningSummary.items,
    qualitySummary,
    behaviorPatterns: [behaviorSummary],
    engineWeights: ENGINE_WEIGHTS,
    _internal: {
      batchSummary,
      feedbackSummary,
      mismatchSummary,
      learningSummary,
      qualitySummary,
      behaviorSummary,
    },
  };
}

/**
 * @param {object} input
 * @param {string} input.weekKey
 * @param {object[]} [input.results]
 * @param {object[]} [input.feedbacks]
 * @param {object} [input.mismatch]
 * @param {object[]} [input.learningSignals]
 * @param {object[]} [input.qualityAnalyses]
 * @param {object[]} [input.realPreferences]
 * @param {boolean} [input.preferAi]
 */
async function analyzeWeekOptimization(input = {}) {
  const weekKey = String(input.weekKey || '').trim().slice(0, 10);
  if (!weekKey) return { error: '请提供 weekKey' };

  let results = input.results;
  let feedbacks = input.feedbacks;
  if (!results) results = await db.listTuesdayMatchResults(weekKey);
  if (!feedbacks) feedbacks = await db.listTuesdayMatchFeedbacks(weekKey);

  if (!results.length) {
    return {
      ok: true,
      weekKey,
      optimization: {
        system_level_insights: [`${weekKey} 周暂无匹配结果`],
        feature_importance_recommendation: {
          assessment_weight_hint: 0,
          preference_weight_hint: 0,
          mood_weight_hint: 0,
          hard_profile_weight_hint: 0,
        },
        common_failure_patterns: [],
        common_success_patterns: [],
        engine_blind_spots: [],
        what_to_prioritize_next_week_matching: ['等待首轮匹配数据'],
        what_to_deemphasize_next_week: [],
        match_quality_improvement_strategy: '暂无数据，无法生成策略',
        method: 'empty_batch',
      },
      meta: { pairCount: 0, method: 'empty_batch' },
    };
  }

  const context = buildWeekOptimizerContext({
    weekKey,
    results,
    feedbacks,
    mismatch: input.mismatch,
    learningSignals: input.learningSignals,
    qualityAnalyses: input.qualityAnalyses,
    realPreferences: input.realPreferences,
  });

  const ruleResult = analyzeWeekOptimizationRuleBased({
    weekKey,
    ...context._internal,
  });

  const preferAi = input.preferAi !== false;
  if (!preferAi || !aiService.isConfigured()) {
    return {
      ok: true,
      weekKey,
      optimization: ruleResult,
      meta: {
        method: 'rule_heuristic',
        pairCount: results.length,
        feedbackCount: feedbacks.length,
      },
    };
  }

  let lastError = null;
  for (let attempt = 1; attempt <= MAX_PARSE_RETRY; attempt += 1) {
    try {
      const result = await aiService.chatJson({
        scene: 'match-system-week-optimizer',
        system: weekOptimizerPrompt.SYSTEM_PROMPT,
        user: weekOptimizerPrompt.buildUserPrompt(context),
        temperature: 0.15,
        metadata: { weekKey, attempt, pairCount: results.length },
      });

      if (!result.ok) {
        throw new Error(result.error?.message || result.message || 'AI 调用失败');
      }

      const normalized = normalizeWeekOptimization(result.data?.json);
      return {
        ok: true,
        weekKey,
        optimization: normalized,
        meta: { method: 'ai_llm', aiMeta: result.meta, pairCount: results.length },
        ruleFallback: ruleResult,
      };
    } catch (err) {
      lastError = err;
      console.warn(`[match-system-week-optimizer] AI failed attempt=${attempt}:`, err.message);
    }
  }

  return {
    ok: true,
    weekKey,
    optimization: ruleResult,
    meta: {
      method: 'rule_heuristic',
      aiError: lastError?.message,
      pairCount: results.length,
    },
  };
}

/**
 * 从 orchestrator 上下文加载并分析
 */
async function loadAndAnalyzeWeek(weekKey, opts = {}) {
  const wk = String(weekKey || '').trim().slice(0, 10);
  if (!wk) return { error: '请提供 weekKey' };

  return analyzeWeekOptimization({
    weekKey: wk,
    results: opts.results,
    feedbacks: opts.feedbacks,
    mismatch: opts.mismatch,
    learningSignals: opts.learningSignals,
    qualityAnalyses: opts.qualityAnalyses,
    realPreferences: opts.realPreferences,
    preferAi: opts.preferAi,
  });
}

module.exports = {
  ENGINE_WEIGHTS,
  summarizeMatchResults,
  summarizeFeedback,
  summarizeMismatch,
  summarizePairLearning,
  analyzeWeekOptimizationRuleBased,
  normalizeWeekOptimization,
  analyzeWeekOptimization,
  loadAndAnalyzeWeek,
};
