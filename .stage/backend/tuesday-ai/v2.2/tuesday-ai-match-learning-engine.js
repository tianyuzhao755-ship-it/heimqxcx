/**
 * V2.2 Match Learning Intelligence Engine
 *
 * 事后学习层：分析成功/失败原因、提取模式、写入 ai_match_learning_results。
 * 不 import tuesday-match-engine；不修改 score / 配对结果。
 */

const db = require('../../db');
const matchIntelligence = require('../tuesday-ai-match-intelligence');
const mismatchDetector = require('../ai-mismatch-detector');
const qualityAnalyzer = require('../match-quality-analyzer');
const successPredictor = require('../relationship-success-predictor');
const successScorer = require('./tuesday-ai-match-success-scorer');
const patternExtractor = require('./tuesday-ai-match-pattern-extractor');
const insightBuilder = require('./tuesday-ai-match-insight-builder');
const pairCache = require('../cache/tuesday-ai-pair-cache');

const LEARNING_VERSION = 'v2.2';

function isFlagEnabled(envKey, defaultEnabled = true) {
  const raw = process.env[envKey];
  if (raw == null || raw === '') return defaultEnabled;
  const flag = String(raw).trim().toLowerCase();
  return flag !== 'false' && flag !== '0';
}

function isLearningV22Enabled() {
  return isFlagEnabled('TUESDAY_AI_LEARNING_V22_ENABLED', true);
}

function buildPairKey(memberAId, memberBId, weekKey) {
  return db.buildTuesdayAiMatchPairKey(memberAId, memberBId, weekKey);
}

function mapFeedbackSimple(row) {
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
    accepted: row.decision === 'accept',
    rejected: row.decision === 'reject',
    overallScore: row.overall_score,
    continueInterest: row.continue_interest,
    interestedPoints: row.interested_points || '',
    concernPoints: row.concern_points || '',
    rejectReasonCodes: rejectReasons.map((r) => String(r || '').trim()).filter(Boolean),
  };
}

/**
 * 单对事后学习分析（纯函数）
 */
function analyzePairLearning(pairContext = {}) {
  const ctx = matchIntelligence.normalizePairContext(pairContext);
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
    historicalFeedback,
  } = ctx;

  const publishedScore = Number(resultRow.score) || 0;
  const pair_key = buildPairKey(resultRow.member_a_id, resultRow.member_b_id, weekKey);

  const prediction = successPredictor.predictRuleBased({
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
    moodA,
    moodB,
    historicalFeedback,
    weekFeedbackA,
    weekFeedbackB,
  });

  const quality = qualityAnalyzer.analyzeMatchQualityRuleBased({
    resultRow,
    memberA,
    memberB,
    prediction,
    risk: ruleRisk,
    weekFeedbackA,
    weekFeedbackB,
    moodA,
    moodB,
    historicalFeedback,
  });

  const successScore = successScorer.scorePairSuccess({
    weekFeedbackA,
    weekFeedbackB,
    publishedScore,
    quality,
  });

  const patterns = patternExtractor.extractPairPatterns({
    weekFeedbackA,
    weekFeedbackB,
    moodA,
    moodB,
    publishedScore,
    quality,
    risk: ruleRisk,
    historicalFeedback,
  });

  const behavior_bias_insights = insightBuilder.buildBehaviorBiasInsights({
    weekFeedbackA,
    weekFeedbackB,
    hidden_signals: patterns.hidden_signals,
    failure_type: patterns.failure_type,
    success_label: successScore.success_label,
  });

  const system_insights = insightBuilder.buildSystemInsights({
    publishedScore,
    quality,
    risk: ruleRisk,
    failure_type: patterns.failure_type,
    hidden_signals: patterns.hidden_signals,
    success_label: successScore.success_label,
  });

  const summary = insightBuilder.buildLearningSummary({
    success_label: successScore.success_label,
    failure_type: patterns.failure_type,
    hidden_signals: patterns.hidden_signals,
    success_pattern: patterns.success_pattern,
    weekFeedbackA,
    weekFeedbackB,
    quality,
  });

  const learning_priority = insightBuilder.computeLearningPriority({
    success_label: successScore.success_label,
    confidence: successScore.confidence,
    failure_type: patterns.failure_type,
    hidden_signals: patterns.hidden_signals,
    publishedScore,
    quality,
  });

  return {
    ok: true,
    pair_key,
    week_key: weekKey,
    member_a: resultRow.member_a_id,
    member_b: resultRow.member_b_id,
    published_score: publishedScore,
    success_label: successScore.success_label,
    failure_type: patterns.failure_type,
    hidden_signals: patterns.hidden_signals,
    behavior_bias_insights,
    success_pattern: patterns.success_pattern,
    system_insights,
    summary,
    confidence: successScore.confidence,
    learning_priority,
    learning_signals: patterns.learning_signals,
    meta: {
      learningVersion: LEARNING_VERSION,
      method: 'rule_heuristic',
      displayOnly: true,
      scoreReadOnly: true,
      llmInvoked: false,
    },
  };
}

async function enrichPairContextFromDb(pairRow, enrichment = {}) {
  const weekKey = String(enrichment.weekKey || pairRow.week_key || '').slice(0, 10);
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

  let memberA = getMember(pairRow.member_a_id);
  let memberB = getMember(pairRow.member_b_id);
  if (!memberA) memberA = await db.findMemberById(pairRow.member_a_id);
  if (!memberB) memberB = await db.findMemberById(pairRow.member_b_id);
  if (!memberA || !memberB) return null;

  const [fbA, fbB, histA, histB] = await Promise.all([
    db.getTuesdayMatchFeedback(pairRow.member_a_id, weekKey),
    db.getTuesdayMatchFeedback(pairRow.member_b_id, weekKey),
    successPredictor.loadHistoricalFeedback(pairRow.member_a_id),
    successPredictor.loadHistoricalFeedback(pairRow.member_b_id),
  ]);

  return {
    pair: pairRow,
    weekKey,
    memberA,
    memberB,
    moodA: getMood(pairRow.member_a_id),
    moodB: getMood(pairRow.member_b_id),
    weekFeedbackA: mapFeedbackSimple(fbA),
    weekFeedbackB: mapFeedbackSimple(fbB),
    historicalFeedback: {
      memberA: histA,
      memberB: histB,
    },
  };
}

/**
 * 单对反馈后学习重算并写库
 */
async function runLearningForPair(input = {}) {
  const weekKey = String(input.weekKey || input.resultRow?.week_key || '').slice(0, 10);
  const resultRow = input.resultRow || null;
  if (!weekKey || !resultRow?.member_a_id || !resultRow?.member_b_id) {
    return { skipped: true, reason: 'missing_pair_context' };
  }
  if (!isLearningV22Enabled()) {
    return { skipped: true, reason: 'learning_v22_disabled', weekKey };
  }

  const pairKey = buildPairKey(resultRow.member_a_id, resultRow.member_b_id, weekKey);
  const hashCtx = await pairCache.buildPairHashContext(resultRow, weekKey, {
    membersById: input.membersById,
    moodMap: input.moodMap,
    moodAnalysisMap: input.moodAnalysisMap,
  });

  const [cachedPair, existingLearning] = await Promise.all([
    db.getTuesdayAiPairCache(weekKey, pairKey),
    db.getAiMatchLearningResult(weekKey, pairKey),
  ]);

  if (pairCache.shouldSkipLearningRecalc(cachedPair, hashCtx, existingLearning, {
    force: input.force === true,
    recalcTrigger: input.recalcTrigger || 'feedback',
  })) {
    return {
      skipped: true,
      reason: 'feedback_hash_unchanged',
      weekKey,
      pairKey,
      feedbackHash: hashCtx.feedbackHash,
    };
  }

  const pairContext = await enrichPairContextFromDb(resultRow, {
    weekKey,
    membersById: input.membersById,
    moodMap: input.moodMap,
  });
  if (!pairContext) {
    return { ok: false, error: 'member_not_found', weekKey };
  }

  const item = analyzePairLearning(pairContext);
  if (!item.ok) {
    return { ok: false, error: item.error, weekKey };
  }

  item.meta = {
    ...(item.meta || {}),
    learningVersion: LEARNING_VERSION,
    feedbackHash: hashCtx.feedbackHash,
    intelligenceHash: hashCtx.intelligenceHash,
    learningHash: hashCtx.learningHash,
    recalcTrigger: input.recalcTrigger || 'feedback',
  };

  await db.upsertAiMatchLearningResult(weekKey, item.pair_key, item);

  try {
    await pairCache.savePairCache({
      weekKey,
      pairKey: item.pair_key,
      intelligenceHash: hashCtx.intelligenceHash,
      learningHash: hashCtx.learningHash,
      feedbackHash: hashCtx.feedbackHash,
      aiConsumerLayer: null,
    });
    await pairCache.rebuildAndSaveConsumerLayer(item.pair_key, weekKey, {
      hashContext: hashCtx,
      resultRow,
    });
  } catch (cacheErr) {
    console.warn('[learning-v2.2] pair cache update failed:', cacheErr.message);
  }

  return {
    ok: true,
    weekKey,
    pairKey: item.pair_key,
    success_label: item.success_label,
    meta: {
      learningVersion: LEARNING_VERSION,
      persistedTable: 'ai_match_learning_results',
      llmInvoked: false,
      trigger: input.recalcTrigger || 'feedback',
      feedbackHash: hashCtx.feedbackHash,
    },
  };
}

function recalculatePairLearningOnFeedbackAsync(input = {}) {
  setImmediate(() => {
    runLearningForPair(input).catch((err) => {
      console.warn('[learning-v2.2] feedback recalc failed:', err.message);
    });
  });
}

/**
 * 批量学习写库
 */
async function runLearningBatch(weekKey, ctx = {}) {
  const wk = String(weekKey || '').trim().slice(0, 10);
  if (!wk) return { skipped: true, reason: 'missing_week_key' };
  if (!isLearningV22Enabled()) {
    return { skipped: true, reason: 'learning_v22_disabled', weekKey: wk };
  }

  const results = Array.isArray(ctx.results) && ctx.results.length
    ? ctx.results
    : await db.listTuesdayMatchResults(wk);

  if (!results.length) {
    return { skipped: true, reason: 'no_results', weekKey: wk };
  }

  const saved = [];
  const failed = [];

  for (const row of results) {
    try {
      const pairKey = buildPairKey(row.member_a_id, row.member_b_id, wk);
      const hashCtx = await pairCache.buildPairHashContext(row, wk, { ...ctx, weekKey: wk });
      const [cachedPair, existingLearning] = await Promise.all([
        db.getTuesdayAiPairCache(wk, pairKey),
        db.getAiMatchLearningResult(wk, pairKey),
      ]);

      if (pairCache.shouldSkipLearningRecalc(cachedPair, hashCtx, existingLearning, {
        recalcTrigger: ctx.recalcTrigger || 'batch',
      })) {
        saved.push(pairKey);
        continue;
      }

      const pairContext = await enrichPairContextFromDb(row, { ...ctx, weekKey: wk });
      if (!pairContext) {
        failed.push({ pair_key: pairKey, error: 'member_not_found' });
        continue;
      }
      const item = analyzePairLearning(pairContext);
      if (!item.ok) {
        failed.push({ pair_key: item.pair_key, error: item.error });
        continue;
      }
      item.meta = {
        ...(item.meta || {}),
        learningVersion: LEARNING_VERSION,
        feedbackHash: hashCtx.feedbackHash,
        intelligenceHash: hashCtx.intelligenceHash,
        learningHash: hashCtx.learningHash,
        recalcTrigger: ctx.recalcTrigger || 'batch',
      };
      await db.upsertAiMatchLearningResult(wk, item.pair_key, item);
      await pairCache.savePairCache({
        weekKey: wk,
        pairKey: item.pair_key,
        intelligenceHash: hashCtx.intelligenceHash,
        learningHash: hashCtx.learningHash,
        feedbackHash: hashCtx.feedbackHash,
      });
      saved.push(item.pair_key);
    } catch (err) {
      failed.push({
        pair_key: buildPairKey(row.member_a_id, row.member_b_id, wk),
        error: err.message,
      });
    }
  }

  console.info(
    `[learning-v2.2] week=${wk} pairs=${results.length} saved=${saved.length} failed=${failed.length}`
  );

  return {
    ok: failed.length === 0,
    weekKey: wk,
    count: results.length,
    saved: saved.length,
    failed: failed.length,
    pairKeys: saved,
    errors: failed.slice(0, 10),
    meta: {
      learningVersion: LEARNING_VERSION,
      persistedTable: 'ai_match_learning_results',
      llmInvoked: false,
      method: 'rule_heuristic',
    },
  };
}

module.exports = {
  LEARNING_VERSION,
  isLearningV22Enabled,
  buildPairKey,
  analyzePairLearning,
  runLearningForPair,
  recalculatePairLearningOnFeedbackAsync,
  runLearningBatch,
};
