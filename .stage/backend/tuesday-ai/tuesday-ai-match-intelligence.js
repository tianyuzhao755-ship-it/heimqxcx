/**
 * 周二匹配智能分析（规则聚合 + 可选 LLM 增强）
 *
 * 输入：pair + memberA/B + assessment + mood + feedback
 * 输出：严格 JSON（各子模块已定义 schema 的只读组合）
 *
 * 约束：
 * - 不 import tuesday-match-engine
 * - 不修改任何 score
 * - 同步路径为纯函数；LLM 失败返回 null，不抛错
 */

const aiService = require('../ai-service');
const intelligencePrompt = require('./tuesday-ai-intelligence-prompt');
const aiOutputSchema = require('./tuesday-ai-output-schema');
const evidenceWeights = require('./tuesday-ai-evidence-weights');
const patternCodes = require('./tuesday-ai-pattern-codes');
const successPredictor = require('./relationship-success-predictor');
const mismatchDetector = require('./ai-mismatch-detector');
const riskPredictor = require('./relationship-risk-predictor');
const qualityAnalyzer = require('./match-quality-analyzer');

const HIGH_SCORE = mismatchDetector.HIGH_SCORE_THRESHOLD || 68;
const PATTERN_TYPES = ['good_match', 'bad_match', 'overestimated_match', 'underestimated_match'];
const ERROR_SOURCES = [
  'assessment_bias',
  'preference_mismatch',
  'mood_noise',
  'engine_overweight',
  'engine_underweight',
];

const DISPLAY_NOTE = '仅供参考，不影响系统匹配结果；score 为只读字段，不得改写';

function isFlagEnabled(envKey, defaultEnabled = true) {
  const raw = process.env[envKey];
  if (raw == null || raw === '') return defaultEnabled;
  const flag = String(raw).trim().toLowerCase();
  return flag !== 'false' && flag !== '0';
}

/** 跑批后异步 LLM 增强 intelligence 落库；默认开启，需 AI 已配置 */
function isTuesdayAiBatchLlmEnabled() {
  return isFlagEnabled('TUESDAY_AI_BATCH_LLM_ENABLED', true);
}

function shouldUseBatchLlm() {
  return isTuesdayAiBatchLlmEnabled() && aiService.isConfigured();
}
const MAX_LLM_RETRY = 2;

function clamp01(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return null;
  if (x > 1) return Math.max(0, Math.min(1, x / 100));
  return Math.max(0, Math.min(1, x));
}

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

function normalizePairIds(memberAId, memberBId) {
  const a = String(memberAId || '').trim();
  const b = String(memberBId || '').trim();
  if (!a || !b) return null;
  return a <= b ? [a, b] : [b, a];
}

function buildPairKey(memberAId, memberBId, weekKey) {
  const ids = normalizePairIds(memberAId, memberBId);
  if (!ids) return '';
  const wk = String(weekKey || '').slice(0, 10);
  return wk ? `${ids[0]}|${ids[1]}|${wk}` : `${ids[0]}|${ids[1]}`;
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
  let rejectReasons = [];
  if (Array.isArray(row.reject_reasons)) {
    rejectReasons = row.reject_reasons;
  } else if (Array.isArray(row.rejectReasons)) {
    rejectReasons = row.rejectReasons;
  } else {
    try {
      rejectReasons = JSON.parse(row.reject_reasons || '[]');
    } catch {
      rejectReasons = [];
    }
  }
  return {
    memberId: row.member_id || row.memberId,
    partnerId: row.partner_id || row.partnerId,
    decision: row.decision,
    accepted: row.decision === 'accept' || row.accepted === true,
    rejected: row.decision === 'reject' || row.rejected === true,
    overallScore: row.overall_score ?? row.overallScore,
    continueInterest: row.continue_interest ?? row.continueInterest,
    scoreAppearance: row.score_appearance ?? row.scoreAppearance,
    scoreCommunication: row.score_communication ?? row.scoreCommunication,
    scoreValues: row.score_values ?? row.scoreValues,
    interestedPoints: row.interested_points || row.interestedPoints || '',
    concernPoints: row.concern_points || row.concernPoints || '',
    rejectReasons,
    rejectReasonCodes: rejectReasons.map((r) => String(r || '').trim()).filter(Boolean),
    updatedAt: row.updated_at || row.updatedAt || null,
  };
}

/**
 * 规范化 pairContext 输入
 */
function normalizePairContext(pairContext = {}) {
  const pair = pairContext.pair
    || pairContext.resultRow
    || pairContext.tuesdayMatchResult
    || pairContext.matchResult
    || {};

  const memberA = pairContext.memberA || pairContext.membersA || pairContext.member_a;
  const memberB = pairContext.memberB || pairContext.membersB || pairContext.member_b;

  if (!memberA?.memberId && !memberA?.id) {
    return { error: '请提供 memberA（含 memberId）' };
  }
  if (!memberB?.memberId && !memberB?.id) {
    return { error: '请提供 memberB（含 memberId）' };
  }

  const memberAId = memberA.memberId || memberA.id;
  const memberBId = memberB.memberId || memberB.id;

  const weekKey = String(
    pairContext.weekKey
    || pair.week_key
    || pair.weekKey
    || ''
  ).slice(0, 10);

  const moodBundle = pairContext.mood || pairContext.weeklyMood || {};
  const moodA = pairContext.moodA
    ?? pairContext.weeklyMoodA
    ?? moodBundle.memberA
    ?? moodBundle.a
    ?? '';
  const moodB = pairContext.moodB
    ?? pairContext.weeklyMoodB
    ?? moodBundle.memberB
    ?? moodBundle.b
    ?? '';

  const feedbackBundle = pairContext.feedback || {};
  const weekFeedbackA = mapFeedbackRow(
    pairContext.weekFeedbackA
    || feedbackBundle.memberA
    || feedbackBundle.a
  );
  const weekFeedbackB = mapFeedbackRow(
    pairContext.weekFeedbackB
    || feedbackBundle.memberB
    || feedbackBundle.b
  );

  const resultRow = {
    week_key: weekKey || pair.week_key || pair.weekKey || '',
    member_a_id: pair.member_a_id || pair.memberAId || memberAId,
    member_b_id: pair.member_b_id || pair.memberBId || memberBId,
    score: pair.score != null ? pair.score : pairContext.publishedScore,
    reasons: pair.reasons ?? pairContext.reasons ?? [],
  };

  if (resultRow.score == null) {
    return { error: '请提供 pair.score（只读 published score）' };
  }

  const memberANormalized = {
    ...memberA,
    memberId: memberAId,
    assessment: pairContext.assessmentA
      || pairContext.assessment?.memberA
      || memberA.assessment,
  };
  const memberBNormalized = {
    ...memberB,
    memberId: memberBId,
    assessment: pairContext.assessmentB
      || pairContext.assessment?.memberB
      || memberB.assessment,
  };

  return {
    resultRow,
    memberA: memberANormalized,
    memberB: memberBNormalized,
    weekKey: resultRow.week_key,
    moodA,
    moodB,
    weekFeedbackA,
    weekFeedbackB,
    aiProfileA: pairContext.aiProfileA || pairContext.aiProfiles?.memberA || null,
    aiProfileB: pairContext.aiProfileB || pairContext.aiProfiles?.memberB || null,
    historicalFeedback: pairContext.historicalFeedback
      || pairContext.historicalBehavior
      || { memberA: { summary: {} }, memberB: { summary: {} } },
    dateFeedback: pairContext.dateFeedback || [],
  };
}

function stripPrediction(prediction) {
  if (!prediction) return null;
  const {
    method,
    signals,
    ...rest
  } = prediction;
  return rest;
}

function stripRiskPrediction(risk) {
  if (!risk) return null;
  const { _meta, method, ...rest } = risk;
  return rest;
}

function stripQuality(quality) {
  if (!quality) return null;
  const { method, ...rest } = quality;
  return rest;
}

function stripSystemLearning(learning) {
  if (!learning) return null;
  const { method, ...rest } = learning;
  return rest;
}

function buildRelationshipRiskView(ruleRisk) {
  if (!ruleRisk) return null;
  return {
    risk_level: ruleRisk.risk_level,
    warning_type: ruleRisk.warning_type,
    high_score_low_fit: ruleRisk.high_score_low_fit,
    low_score_high_potential: ruleRisk.low_score_high_potential,
    reason: ruleRisk.reason,
    what_will_go_wrong: ruleRisk.what_will_go_wrong,
    what_could_make_it_work: ruleRisk.what_could_make_it_work,
  };
}

function inferPatternType({ publishedScore, quality, rejectFb, acceptBoth, positiveDate }) {
  if (quality?.is_false_positive_match || (publishedScore >= HIGH_SCORE && rejectFb)) {
    return 'overestimated_match';
  }
  if (quality?.is_hidden_potential_match || (publishedScore < 58 && (acceptBoth || positiveDate))) {
    return 'underestimated_match';
  }
  if (quality?.is_true_positive_match || (acceptBoth && publishedScore >= HIGH_SCORE)) {
    return 'good_match';
  }
  if (rejectFb || (quality?.match_quality_score != null && quality.match_quality_score < 45)) {
    return 'bad_match';
  }
  return publishedScore >= HIGH_SCORE ? 'overestimated_match' : 'bad_match';
}

function inferErrorSources({
  patternType,
  weekFeedbackA,
  weekFeedbackB,
  moodA,
  moodB,
  rejectFb,
}) {
  const sources = new Set();
  const rejectText = [weekFeedbackA, weekFeedbackB]
    .filter(Boolean)
    .flatMap((fb) => fb.rejectReasons || [])
    .join(' ');

  if (/values_gap|personality|communication|测评|维度/.test(rejectText)) {
    sources.add('preference_mismatch');
  }
  if (/appearance_mismatch|reality_gap/.test(rejectText)) {
    sources.add('preference_mismatch');
  }

  const positiveMood = /开心|期待|不错|放松|积极/.test(`${moodA} ${moodB}`);
  if (positiveMood && rejectFb) sources.add('mood_noise');

  if (patternType === 'overestimated_match') {
    sources.add('engine_overweight');
    if (/values_gap|personality/.test(rejectText)) sources.add('engine_underweight');
  }
  if (patternType === 'underestimated_match') sources.add('engine_underweight');
  if (patternType === 'bad_match' && !sources.size) sources.add('assessment_bias');

  return [...sources].filter((s) => ERROR_SOURCES.includes(s));
}

function buildWeightHints(patternType, errorSources) {
  const hints = { assessment: 0, preference: 0, mood: 0, hard_profile: 0 };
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

function buildPairSystemLearning({
  resultRow,
  quality,
  weekFeedbackA,
  weekFeedbackB,
  dateFeedback,
  moodA,
  moodB,
}) {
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
  });

  const sampleCount = [weekFeedbackA, weekFeedbackB].filter(Boolean).length
    + (dateFeedback || []).length;

  return {
    match_pattern_type: PATTERN_TYPES.includes(patternType) ? patternType : 'bad_match',
    error_source: errorSources.length ? errorSources : (rejectFb ? ['preference_mismatch'] : ['insufficient_feedback']),
    failure_type: pairPatterns.failure_type,
    what_engine_failed_to_detect: boundedString(
      patternType === 'overestimated_match'
        ? `高分配对（${publishedScore}）未充分捕捉拒绝意向或隐性不适配信号`
        : patternType === 'underestimated_match'
          ? '低估了双向潜力与线下互动正向信号'
          : patternType === 'good_match'
            ? '当前模式与结果较一致，未见显著漏检'
            : '对负面反馈与相处节奏偏差的提前识别不足',
      220
    ),
    hidden_incompatibility_signals: pairPatterns.hidden_signals.length
      ? pairPatterns.hidden_signals
      : ['insufficient_interaction_signal_data'],
    hidden_signals: pairPatterns.hidden_signals.length
      ? pairPatterns.hidden_signals
      : ['insufficient_interaction_signal_data'],
    false_positive_reason: patternType === 'overestimated_match'
      ? boundedString(
        `引擎 score ${publishedScore} 偏高，${rejectFb ? '已有拒绝反馈' : '质量信号偏弱'}`,
        180
      )
      : '',
    false_negative_reason: patternType === 'underestimated_match'
      ? boundedString(`引擎 score ${publishedScore} 偏低，但反馈/潜力信号更优`, 180)
      : '',
    system_learning_suggestion: boundedString(
      patternType === 'overestimated_match'
        ? `复盘高分错配：关注 ${errorSources.join('、') || '反馈与互动信号'}；以拒绝原因与 concern 为准`
        : patternType === 'good_match'
          ? '本配对反馈与结果较一致，可作为正样本归档'
          : '建议将拒绝原因与 concern 纳入离线学习特征',
      240
    ),
    should_adjust_feature_weights_hint: buildWeightHints(patternType, errorSources),
    confidence: sampleCount >= 2 ? 0.72 : sampleCount === 1 ? 0.55 : 0.38,
    method: 'rule_heuristic',
  };
}

function buildWarningFlags({ ruleRisk, riskPrediction, quality }) {
  const flags = [];
  if (ruleRisk?.high_score_low_fit) flags.push('high_score_low_fit');
  if (ruleRisk?.low_score_high_potential) flags.push('low_score_high_potential');
  if (ruleRisk?.risk_level === 'high') flags.push('risk_high');
  else if (ruleRisk?.risk_level === 'medium') flags.push('risk_medium');
  if (riskPrediction?.risk_level === 'high') flags.push('risk_prediction_high');
  if (ruleRisk?.high_score_low_fit && clampPct(ruleRisk?.published_score) >= HIGH_SCORE) {
    flags.push('high_score_failure_risk');
  }
  if (quality?.is_false_positive_match) flags.push('false_positive_match');
  if (quality?.is_hidden_potential_match) flags.push('hidden_potential_match');
  return [...new Set(flags)].slice(0, 10);
}

function normalizeLlmPrediction(raw) {
  return aiOutputSchema.normalizeLlmPrediction(raw);
}

function buildLlmPromptContext(ctx) {
  return intelligencePrompt.buildPromptContext({
    memberA: ctx.memberA,
    memberB: ctx.memberB,
    moodA: ctx.moodA,
    moodB: ctx.moodB,
    resultRow: ctx.resultRow,
    historicalFeedback: ctx.historicalFeedback,
    feedbackHistory: {
      weekFeedbackA: ctx.weekFeedbackA,
      weekFeedbackB: ctx.weekFeedbackB,
      dateFeedback: ctx.dateFeedback,
    },
  });
}

/**
 * 可选 LLM 预测；失败返回 null，不抛错
 * @param {object} pairContext
 * @returns {Promise<object|null>}
 */
async function generateMatchIntelligenceLlm(pairContext = {}) {
  try {
    if (!aiService.isConfigured()) return null;
    if (pairContext.preferAi === false) return null;

    const ctx = normalizePairContext(pairContext);
    if (ctx.error) return null;

    const promptContext = buildLlmPromptContext(ctx);
    let lastError = null;

    for (let attempt = 1; attempt <= MAX_LLM_RETRY; attempt += 1) {
      try {
        const result = await aiService.chatJson({
          scene: 'tuesday-match-intelligence',
          system: intelligencePrompt.SYSTEM_PROMPT,
          user: intelligencePrompt.buildUserPrompt(promptContext),
          temperature: 0.2,
          metadata: {
            memberA: ctx.memberA?.memberId,
            memberB: ctx.memberB?.memberId,
            weekKey: ctx.weekKey,
            attempt,
          },
        });

        if (!result.ok) {
          throw new Error(result.error?.message || result.message || 'AI 调用失败');
        }

        const normalized = normalizeLlmPrediction(result.data?.json);
        if (normalized) return normalized;
        throw new Error('LLM 返回为空或格式无效');
      } catch (err) {
        lastError = err;
        console.warn(
          `[tuesday-ai-match-intelligence] LLM attempt=${attempt} failed:`,
          err.message
        );
      }
    }

    console.warn('[tuesday-ai-match-intelligence] LLM exhausted:', lastError?.message);
    return null;
  } catch (err) {
    console.warn('[tuesday-ai-match-intelligence] LLM failed:', err.message);
    return null;
  }
}

function mergeLlmPrediction(ruleOutput, llmPrediction) {
  if (!ruleOutput?.ok) return ruleOutput;
  if (!llmPrediction) return aiOutputSchema.applyCanonicalToIntelligenceItem(ruleOutput);

  const merged = {
    ...ruleOutput,
    ...llmPrediction,
    learning_signals: aiOutputSchema.normalizeLearningSignals(
      llmPrediction.learning_signals || ruleOutput.learning_signals
    ),
    llm_prediction: llmPrediction,
    meta: {
      ...ruleOutput.meta,
      llmEnriched: true,
      method: 'rule_heuristic+ai_llm',
    },
  };

  return aiOutputSchema.applyCanonicalToIntelligenceItem(merged);
}

/**
 * 规则 + 可选 LLM；LLM 失败时等同 generateMatchIntelligence
 */
async function generateMatchIntelligenceAsync(pairContext = {}) {
  const ruleOutput = generateMatchIntelligence(pairContext);
  if (!ruleOutput.ok) return ruleOutput;

  const llmPrediction = await generateMatchIntelligenceLlm(pairContext);
  return mergeLlmPrediction(ruleOutput, llmPrediction);
}

/**
 * 单对匹配智能分析（纯函数）
 * @param {object} pairContext
 * @returns {object}
 */
function generateMatchIntelligence(pairContext = {}) {
  const ctx = normalizePairContext(pairContext);
  if (ctx.error) {
    return { ok: false, error: ctx.error };
  }

  const {
    resultRow,
    memberA,
    memberB,
    weekKey,
    moodA,
    moodB,
    weekFeedbackA,
    weekFeedbackB,
    aiProfileA,
    aiProfileB,
    historicalFeedback,
    dateFeedback,
  } = ctx;

  const publishedScore = clampPct(resultRow.score);

  const predictionRaw = successPredictor.predictRuleBased({
    memberA,
    memberB,
    moodA,
    moodB,
    weekFeedbackA,
    weekFeedbackB,
    historicalFeedback,
  });

  const ruleRisk = mismatchDetector.analyzeRelationshipRiskRuleBased({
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

  const riskPredictionRaw = riskPredictor.predictRelationshipRiskRuleBased({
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

  const qualityRaw = qualityAnalyzer.analyzeMatchQualityRuleBased({
    resultRow,
    memberA,
    memberB,
    prediction: predictionRaw,
    risk: ruleRisk,
    weekFeedbackA,
    weekFeedbackB,
    moodA,
    moodB,
    historicalFeedback,
  });

  const systemLearningRaw = buildPairSystemLearning({
    resultRow,
    quality: qualityRaw,
    weekFeedbackA,
    weekFeedbackB,
    dateFeedback,
    moodA,
    moodB,
  });

  const relationship_prediction = stripPrediction(predictionRaw);
  const risk_prediction = stripRiskPrediction(riskPredictionRaw);
  const relationship_risk = buildRelationshipRiskView(ruleRisk);
  const match_quality = stripQuality(qualityRaw);
  const system_learning = stripSystemLearning(systemLearningRaw);

  const item = {
    ok: true,
    displayOnly: true,
    note: DISPLAY_NOTE,
    pair_key: buildPairKey(resultRow.member_a_id, resultRow.member_b_id, weekKey),
    week_key: weekKey,
    member_a: resultRow.member_a_id,
    member_b: resultRow.member_b_id,
    published_score: publishedScore,
    relationship_prediction,
    risk_prediction,
    relationship_risk,
    match_quality,
    system_learning,
    learning_signals: evidenceWeights.buildLearningSignals({
      weekFeedbackA,
      weekFeedbackB,
      historicalFeedback,
      moodA,
      moodB,
      publishedScore,
      quality: qualityRaw,
      risk: ruleRisk,
    }),
    meta: {
      method: 'rule_heuristic',
      scoreReadOnly: true,
      engineParticipation: false,
      evidenceWeightsApplied: true,
    },
  };

  return aiOutputSchema.applyCanonicalToIntelligenceItem(item);
}

/**
 * 从 insertTuesdayMatchResult 返回行构建 pairContext
 * @param {object[]} results
 * @param {object} [enrichment]
 * @param {Map|object} [enrichment.membersById]
 * @param {Map|object} [enrichment.moodMap]
 * @param {string} [enrichment.weekKey]
 */
function buildPairContextsFromResults(results = [], enrichment = {}) {
  const getMember = (id) => {
    const src = enrichment.membersById;
    if (!src) return null;
    if (src instanceof Map) return src.get(id) || null;
    return src[id] || null;
  };
  const getMood = (id) => {
    const src = enrichment.moodMap;
    if (!src) return '';
    if (src instanceof Map) return src.get(id) || '';
    return src[id] || '';
  };

  return (Array.isArray(results) ? results : [])
    .filter((row) => row?.member_a_id && row?.member_b_id && row.score != null)
    .map((row) => {
      const memberA = getMember(row.member_a_id);
      const memberB = getMember(row.member_b_id);
      if (!memberA || !memberB) return null;
      return {
        pair: row,
        weekKey: enrichment.weekKey || row.week_key,
        memberA,
        memberB,
        moodA: getMood(row.member_a_id),
        moodB: getMood(row.member_b_id),
      };
    })
    .filter(Boolean);
}

function isInsertedResultRow(row) {
  return !!(row?.member_a_id && row?.member_b_id && row.score != null && !row.memberA && !row.memberB);
}

/**
 * 批量生成匹配智能分析（纯函数）
 * @param {object[]} pairsOrResults pairContext 或 insertTuesdayMatchResult 行
 * @param {object} [enrichment] results 模式需传 membersById / moodMap
 * @returns {object}
 */
function generateBatch(pairsOrResults = [], enrichment = {}) {
  const raw = Array.isArray(pairsOrResults) ? pairsOrResults : [];
  const contexts = raw.length && isInsertedResultRow(raw[0])
    ? buildPairContextsFromResults(raw, enrichment)
    : raw;

  const items = contexts.map((pairContext, index) => ({
    index,
    ...generateMatchIntelligence(pairContext),
  }));

  const succeeded = items.filter((i) => i.ok).length;
  const failed = items.length - succeeded;
  const highRiskCount = items.filter(
    (i) => i.ok && (i.risk_prediction?.risk_level === 'high' || i.relationship_risk?.risk_level === 'high')
  ).length;
  const falsePositiveCount = items.filter(
    (i) => i.ok && i.match_quality?.is_false_positive_match
  ).length;

  return {
    ok: failed === 0,
    count: items.length,
    succeeded,
    failed,
    batch_summary: {
      high_risk_pairs: highRiskCount,
      false_positive_pairs: falsePositiveCount,
      avg_match_quality_score: (() => {
        const scores = items
          .filter((i) => i.ok && i.match_quality?.match_quality_score != null)
          .map((i) => i.match_quality.match_quality_score);
        if (!scores.length) return null;
        return Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
      })(),
    },
    items,
    meta: {
      method: 'rule_heuristic',
      displayOnly: true,
      scoreReadOnly: true,
    },
  };
}

/**
 * 批量 + 可选 LLM；单项 LLM 失败不影响整批与规则结果
 */
async function generateBatchAsync(pairsOrResults = [], enrichment = {}) {
  const raw = Array.isArray(pairsOrResults) ? pairsOrResults : [];
  const contexts = raw.length && isInsertedResultRow(raw[0])
    ? buildPairContextsFromResults(raw, enrichment)
    : raw;

  const items = [];
  for (let index = 0; index < contexts.length; index += 1) {
    const pairContext = {
      ...contexts[index],
      preferAi: enrichment.preferAi,
    };
    try {
      const item = await generateMatchIntelligenceAsync(pairContext);
      items.push({ index, ...item });
    } catch (err) {
      console.warn(
        `[tuesday-ai-match-intelligence] batch item=${index} failed:`,
        err.message
      );
      const fallback = generateMatchIntelligence(pairContext);
      items.push({ index, ...fallback, llm_prediction: null });
    }
  }

  const succeeded = items.filter((i) => i.ok).length;
  const failed = items.length - succeeded;
  const llmEnriched = items.filter((i) => i.ok && i.llm_prediction).length;

  return {
    ok: failed === 0,
    count: items.length,
    succeeded,
    failed,
    batch_summary: {
      llm_enriched: llmEnriched,
      high_risk_pairs: items.filter(
        (i) => i.ok && (i.risk_prediction?.risk_level === 'high' || i.relationship_risk?.risk_level === 'high')
      ).length,
      false_positive_pairs: items.filter(
        (i) => i.ok && i.match_quality?.is_false_positive_match
      ).length,
      avg_match_quality_score: (() => {
        const scores = items
          .filter((i) => i.ok && i.match_quality?.match_quality_score != null)
          .map((i) => i.match_quality.match_quality_score);
        if (!scores.length) return null;
        return Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
      })(),
    },
    items,
    meta: {
      method: 'rule_heuristic+optional_ai_llm',
      displayOnly: true,
      scoreReadOnly: true,
    },
  };
}

module.exports = {
  DISPLAY_NOTE,
  isTuesdayAiBatchLlmEnabled,
  shouldUseBatchLlm,
  normalizePairContext,
  buildPairContextsFromResults,
  normalizeLlmPrediction,
  generateMatchIntelligenceLlm,
  mergeLlmPrediction,
  generateMatchIntelligence,
  generateMatchIntelligenceAsync,
  generateBatch,
  generateBatchAsync,
};
