/**
 * 周二 AI 智能分析 — 唯一写库入口
 *
 * 所有 AI 结构化结果只写入 ai_match_intelligence_results。
 * 不修改 tuesday_match_results，不写入 ai_match_pair_reason。
 */

const db = require('../db');
const aiOutputSchema = require('../tuesday-ai/tuesday-ai-output-schema');
const matchIntelligence = require('../tuesday-ai/tuesday-ai-match-intelligence');
const reasonGenerator = require('../tuesday-ai/tuesday-ai-reason-generator');
const successPredictor = require('../tuesday-ai/relationship-success-predictor');
const relationshipRiskPredictor = require('../tuesday-ai/relationship-risk-predictor');
const mismatchDetector = require('../tuesday-ai/ai-mismatch-detector');
const rankingAssistant = require('../tuesday-ai/ai-candidate-ranking-assistant');
const matchQualityAnalyzer = require('../tuesday-ai/match-quality-analyzer');
const matchSystemOptimizer = require('../tuesday-ai/match-system-optimizer');
const matchSystemWeekOptimizer = require('../tuesday-ai/match-system-week-optimizer');
const realPreferenceAnalyzer = require('../tuesday-ai/real-preference-analyzer');
const pairCache = require('../tuesday-ai/cache/tuesday-ai-pair-cache');

function isFlagEnabled(envKey, defaultEnabled = true) {
  const raw = process.env[envKey];
  if (raw == null || raw === '') return defaultEnabled;
  const flag = String(raw).trim().toLowerCase();
  return flag !== 'false' && flag !== '0';
}

function isTuesdayAiReasonEnabled() {
  return isFlagEnabled('TUESDAY_AI_REASON_ENABLED', true);
}

function isTuesdayAiPostMatchEnabled() {
  return isFlagEnabled('TUESDAY_AI_POST_MATCH_ENABLED', false);
}

function isTuesdayAiRankingEnabled() {
  return isFlagEnabled('TUESDAY_AI_RANKING_ENABLED', false);
}

function isTuesdayAiWeekOptimizationEnabled() {
  return isFlagEnabled('TUESDAY_AI_WEEK_OPTIMIZATION_ENABLED', false);
}

function isTuesdayAiRealPreferenceEnabled() {
  return isFlagEnabled('TUESDAY_AI_REAL_PREFERENCE_ENABLED', false);
}

function isTuesdayAiMismatchEnabled() {
  return isFlagEnabled('TUESDAY_AI_MISMATCH_ENABLED', true);
}

function pairKeyForRow(row, weekKey) {
  return db.buildTuesdayAiMatchPairKey(row.member_a_id, row.member_b_id, weekKey);
}

/** 缓存键：week_key + pair_key */
function buildIntelligenceCacheKey(weekKey, pairKey) {
  const wk = String(weekKey || '').trim().slice(0, 10);
  const pk = String(pairKey || '').trim();
  return `${wk}|${pk}`;
}

function getIntelligenceVersion(existing) {
  const json = existing?.jsonResult;
  if (!json || typeof json !== 'object') return 0;
  const v = json.meta?.intelligenceVersion ?? json.intelligence_version;
  const n = parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? n : (Object.keys(json).length ? 1 : 0);
}

function hasValidIntelligenceCache(existing) {
  if (!existing?.pairKey) return false;
  const json = existing.jsonResult;
  if (!json || typeof json !== 'object') return false;
  if (!Object.keys(json).length) return false;
  if (json.ok === false) return false;
  const canonical = aiOutputSchema.normalizeCanonicalAiOutput(json);
  const hasSignal = canonical.success_probability > 0
    || canonical.key_match_points.length > 0
    || canonical.first_chat_suggestion
    || canonical.recommendation_strategy?.reason
    || json.ai_reason?.status === 'success';
  return hasSignal;
}

/**
 * 默认命中缓存则跳过；admin 强制 / hash 变化才重算
 */
function shouldRecalculatePair(existing, opts = {}, hashCtx = null, cachedPair = null) {
  if (opts.force === true) return true;
  if (opts.recalcTrigger === 'admin') return true;

  const hashes = hashCtx ? {
    intelligenceHash: hashCtx.intelligenceHash,
    feedbackHash: hashCtx.feedbackHash,
    learningHash: hashCtx.learningHash,
  } : null;

  if (hashes && pairCache.shouldSkipIntelligenceRecalc(cachedPair, hashes, existing, opts)) {
    return false;
  }

  if (!hasValidIntelligenceCache(existing)) return true;

  if (hashes) {
    if (opts.recalcTrigger === 'feedback') {
      return cachedPair?.feedbackHash !== hashes.feedbackHash;
    }
    return cachedPair?.intelligenceHash !== hashes.intelligenceHash;
  }

  return opts.recalcTrigger === 'feedback';
}

async function loadIntelligenceCacheMap(weekKey) {
  const rows = await db.listAiMatchIntelligenceResultsByWeek(weekKey);
  const map = new Map();
  for (const row of rows) {
    if (row?.pairKey) map.set(row.pairKey, row);
  }
  return map;
}

async function ensureBatchEnrichment(ctx, rowsToProcess) {
  if (ctx.membersById && Object.keys(ctx.membersById).length) return ctx;
  const membersById = { ...(ctx.membersById || {}) };
  const ids = [...new Set(rowsToProcess.flatMap((r) => [r.member_a_id, r.member_b_id]))];
  for (const id of ids) {
    if (membersById[id]) continue;
    const m = await db.findMemberById(id);
    if (m) membersById[id] = m;
  }
  return { ...ctx, membersById };
}

function attachCacheMeta(item, weekKey, pairKey, opts = {}) {
  const previousVersion = opts.previousVersion ?? 0;
  const isRecalc = opts.recalcTrigger === 'feedback'
    || opts.recalcTrigger === 'admin'
    || opts.force === true;

  let intelligenceVersion = 1;
  if (previousVersion > 0) {
    intelligenceVersion = isRecalc ? previousVersion + 1 : previousVersion;
  }

  return {
    ...item,
    meta: {
      ...(item.meta || {}),
      cacheKey: buildIntelligenceCacheKey(weekKey, pairKey),
      intelligenceVersion,
      lastRecalcTrigger: opts.recalcTrigger || (opts.force ? 'admin' : 'batch'),
      lastRecalcAt: new Date().toISOString(),
    },
  };
}

async function persistIntelligenceItem(weekKey, item, persistOpts = {}) {
  if (!item?.ok || !item.pair_key) return false;
  const withMeta = attachCacheMeta(item, weekKey, item.pair_key, persistOpts);
  if (persistOpts.intelligenceHash) {
    withMeta.meta = {
      ...(withMeta.meta || {}),
      intelligenceHash: persistOpts.intelligenceHash,
      feedbackHash: persistOpts.feedbackHash || '',
    };
  }
  const normalized = aiOutputSchema.applyCanonicalToIntelligenceItem(withMeta);
  await db.upsertAiMatchIntelligenceResult(weekKey, normalized.pair_key, normalized);

  if (persistOpts.hashContext) {
    try {
      await pairCache.rebuildAndSaveConsumerLayer(normalized.pair_key, weekKey, {
        hashContext: persistOpts.hashContext,
        intelligenceHash: persistOpts.intelligenceHash,
        feedbackHash: persistOpts.feedbackHash,
        learningHash: persistOpts.hashContext.learningHash,
      });
    } catch (cacheErr) {
      console.warn('[tuesday-ai-intelligence-orchestrator] pair cache rebuild failed:', cacheErr.message);
    }
  }

  return true;
}

function buildAiReasonField(reasonOutcome) {
  if (reasonOutcome?.interpretation) {
    return {
      status: 'success',
      ...reasonOutcome.interpretation,
      generatedAt: new Date().toISOString(),
    };
  }
  if (reasonOutcome?.cached && reasonOutcome.interpretation) {
    return {
      status: 'success',
      ...reasonOutcome.interpretation,
      generatedAt: reasonOutcome.interpretation.generatedAt || null,
    };
  }
  if (reasonOutcome?.error) {
    return {
      status: 'failed',
      pending: false,
      failed: true,
      errorMessage: reasonOutcome.error,
      generatedAt: new Date().toISOString(),
    };
  }
  return null;
}

function extractPairMismatchSlice(mismatch, row, weekKey) {
  if (!mismatch || mismatch.error) return null;
  const pk = pairKeyForRow(row, weekKey);
  const risk = (mismatch.risk_assessments || []).find(
    (r) => r.pair_key === pk
      || (r.member_a === row.member_a_id && r.member_b === row.member_b_id)
      || (r.member_a === row.member_b_id && r.member_b === row.member_a_id)
  );
  const flagged = (mismatch.high_score_low_fit_pairs || []).find(
    (p) => p.pair_key === pk
      || (p.member_a === row.member_a_id && p.member_b === row.member_b_id)
      || (p.member_a === row.member_b_id && p.member_b === row.member_a_id)
  );
  const warnings = (mismatch.warnings || []).filter(
    (w) => !w.pair_key
      || w.pair_key === pk
      || w.member_id === row.member_a_id
      || w.member_id === row.member_b_id
  );
  if (!risk && !flagged && !warnings.length) return null;
  return { risk_assessment: risk || null, flagged_pair: flagged || null, warnings };
}

function mergePostMatchIntoItem(item, modules = {}) {
  const next = { ...item };
  const pred = modules.prediction?.prediction;
  if (pred) {
    next.relationship_prediction = { ...(next.relationship_prediction || {}), ...pred };
    if (pred.success_probability != null) next.success_probability = pred.success_probability;
  }
  if (modules.risk?.risk) {
    next.risk_prediction = { ...(next.risk_prediction || {}), ...modules.risk.risk };
  }
  if (modules.quality?.analysis) next.match_quality = modules.quality.analysis;
  if (modules.learning?.learning) next.system_learning = modules.learning.learning;
  return next;
}

async function enrichPairItem(baseItem, ctx) {
  let item = { ...baseItem };
  const {
    row,
    weekKey,
    mismatch,
    reasonEnabled,
    postMatchModules,
    forceReason,
    isRetry,
  } = ctx;

  if (isTuesdayAiPostMatchEnabled() && postMatchModules) {
    item = mergePostMatchIntoItem(item, postMatchModules);
  }

  const mismatchSlice = extractPairMismatchSlice(mismatch, row, weekKey);
  if (mismatchSlice) item.mismatch_analysis = mismatchSlice;

  if (reasonEnabled) {
    const reasonOutcome = await reasonGenerator.generateTuesdayAiReason(
      row.member_a_id,
      row.member_b_id,
      weekKey,
      {
        resultRow: row,
        force: !!forceReason,
        isRetry: !!isRetry,
        persist: false,
      }
    );
    const aiReason = buildAiReasonField(reasonOutcome);
    if (aiReason) item.ai_reason = aiReason;
  }

  item.meta = {
    ...(item.meta || {}),
    persistedBy: 'tuesday-ai-intelligence-orchestrator',
    persistedAt: new Date().toISOString(),
    postMatchEnriched: isTuesdayAiPostMatchEnabled() && !!postMatchModules,
    reasonGenerated: !!reasonEnabled,
    rankingEnabled: isTuesdayAiRankingEnabled(),
    weekOptimizationEnabled: isTuesdayAiWeekOptimizationEnabled(),
    realPreferenceEnabled: isTuesdayAiRealPreferenceEnabled(),
  };

  return aiOutputSchema.stripIntelligenceProductionBlobs(item);
}

/**
 * 跑批后唯一 AI 写库入口：计算 + 合并 + upsert ai_match_intelligence_results
 * @param {object} ctx
 * @param {string} ctx.weekKey
 * @param {object[]} ctx.results insertTuesdayMatchResult 行
 * @param {boolean} [ctx.force] 管理端强制重算
 * @param {string} [ctx.recalcTrigger] 'batch' | 'feedback' | 'admin'
 */
async function generateBatch(ctx = {}) {
  const weekKey = String(ctx.weekKey || '').trim().slice(0, 10);
  const results = Array.isArray(ctx.results) ? ctx.results.filter(Boolean) : [];
  if (!weekKey || !results.length) {
    return { skipped: true, reason: 'empty_batch', weekKey, total: 0 };
  }

  const cacheMap = await loadIntelligenceCacheMap(weekKey);
  const pairCacheMap = await pairCache.loadPairCacheMapForWeek(weekKey);
  const enrichedForHash = await ensureBatchEnrichment(ctx, results);
  const rowsToProcess = [];
  const cacheHits = [];
  const hashContextByPair = new Map();

  for (const row of results) {
    const pk = pairKeyForRow(row, weekKey);
    const cacheKey = buildIntelligenceCacheKey(weekKey, pk);
    const existing = cacheMap.get(pk);
    const cachedPair = pairCacheMap.get(pk);
    const hashCtx = await pairCache.buildPairHashContext(row, weekKey, enrichedForHash);
    hashContextByPair.set(pk, hashCtx);

    if (shouldRecalculatePair(existing, ctx, hashCtx, cachedPair)) {
      rowsToProcess.push(row);
    } else {
      cacheHits.push({
        pairKey: pk,
        cacheKey,
        intelligenceVersion: getIntelligenceVersion(existing),
        intelligenceHash: hashCtx.intelligenceHash,
      });
    }
  }

  if (!rowsToProcess.length) {
    console.info(
      `[tuesday-ai-intelligence-orchestrator] batch week=${weekKey} `
      + `pairs=${results.length} cached=${cacheHits.length} llm=skipped`
    );
    return {
      ok: true,
      weekKey,
      count: results.length,
      saved: 0,
      failed: 0,
      cached: cacheHits.length,
      cacheHits,
      skipped: true,
      reason: 'all_cached',
      meta: {
        persistedTable: 'ai_match_intelligence_results',
        llmSkipped: true,
      },
    };
  }

  const enrichedCtx = await ensureBatchEnrichment(ctx, rowsToProcess);
  const preferAi = enrichedCtx.preferAi !== false;
  const enrichment = {
    membersById: enrichedCtx.membersById,
    moodMap: enrichedCtx.moodMap,
    weekKey,
    preferAi,
  };

  const useBatchLlm = matchIntelligence.shouldUseBatchLlm() && preferAi;
  const llmAsync = useBatchLlm && isFlagEnabled('TUESDAY_AI_BATCH_LLM_ASYNC', true);

  const baseBatch = llmAsync
    ? matchIntelligence.generateBatch(rowsToProcess, enrichment)
    : (useBatchLlm
      ? await matchIntelligence.generateBatchAsync(rowsToProcess, enrichment)
      : matchIntelligence.generateBatch(rowsToProcess, enrichment));

  const itemsByPairKey = new Map();
  for (const item of baseBatch.items || []) {
    if (item?.pair_key) itemsByPairKey.set(item.pair_key, item);
  }

  const postMatchEnabled = isTuesdayAiPostMatchEnabled();
  const rankingEnabled = isTuesdayAiRankingEnabled();
  const weekOptEnabled = isTuesdayAiWeekOptimizationEnabled();
  const realPrefEnabled = isTuesdayAiRealPreferenceEnabled();
  const reasonEnabled = isTuesdayAiReasonEnabled();
  const memberIdsToProcess = new Set(
    rowsToProcess.flatMap((r) => [r.member_a_id, r.member_b_id])
  );

  let mismatch = null;
  if (isTuesdayAiMismatchEnabled()) {
    try {
      mismatch = await mismatchDetector.loadAndDetect(weekKey, {
        tuesdayMatchResults: rowsToProcess,
        preferAi: false,
      });
    } catch (err) {
      mismatch = { error: err.message };
      console.warn('[tuesday-ai-intelligence-orchestrator] mismatch failed:', err.message);
    }
  }

  let weekOptimization = null;
  const rankingsByMember = {};
  const preferencesByMember = {};
  const postMatchByPair = new Map();

  if (postMatchEnabled) {
    const userProfiles = {};
    if (Array.isArray(enrichedCtx.pool)) {
      enrichedCtx.pool.forEach((m) => {
        if (m?.memberId) userProfiles[m.memberId] = m;
      });
    } else if (enrichedCtx.membersById) {
      Object.assign(userProfiles, enrichedCtx.membersById);
    }

    for (const row of rowsToProcess) {
      const pk = pairKeyForRow(row, weekKey);
      try {
        const [prediction, risk, quality, learning] = await Promise.all([
          successPredictor.loadAndPredict(row.member_a_id, row.member_b_id, {
            weekKey,
            publishedScore: row.score,
            preferAi,
          }),
          relationshipRiskPredictor.loadAndPredict(
            row.member_a_id,
            row.member_b_id,
            weekKey,
            { resultRow: row, preferAi }
          ),
          matchQualityAnalyzer.loadAndAnalyzeQuality(
            row.member_a_id,
            row.member_b_id,
            weekKey,
            { resultRow: row, preferAi }
          ),
          matchSystemOptimizer.loadAndAnalyzePattern(
            row.member_a_id,
            row.member_b_id,
            weekKey,
            { resultRow: row, preferAi }
          ),
        ]);
        postMatchByPair.set(pk, { prediction, risk, quality, learning });
      } catch (err) {
        console.warn(
          `[tuesday-ai-intelligence-orchestrator] post-match pair=${pk} failed:`,
          err.message
        );
      }
    }
  }

  if (realPrefEnabled) {
    for (const memberId of memberIdsToProcess) {
      try {
        const pref = await realPreferenceAnalyzer.loadAndAnalyze(memberId, {
          weekKey,
          preferAi,
        });
        preferencesByMember[memberId] = pref?.preference || pref || null;
      } catch (err) {
        console.warn(
          `[tuesday-ai-intelligence-orchestrator] preference failed member=${memberId}:`,
          err.message
        );
      }
    }
  }

  if (rankingEnabled) {
    const userProfiles = {};
    if (Array.isArray(enrichedCtx.pool)) {
      enrichedCtx.pool.forEach((m) => {
        if (m?.memberId) userProfiles[m.memberId] = m;
      });
    } else if (enrichedCtx.membersById) {
      Object.assign(userProfiles, enrichedCtx.membersById);
    }
    const moodMap = enrichedCtx.moodMap instanceof Map ? enrichedCtx.moodMap : null;
    const moodAnalysisMap = enrichedCtx.moodAnalysisMap instanceof Map
      ? enrichedCtx.moodAnalysisMap
      : null;

    for (const memberId of memberIdsToProcess) {
      try {
        const ranking = await rankingAssistant.loadAndAssist(memberId, weekKey, {
          preferAi,
          moodMap: moodMap || undefined,
          moodAnalysisMap: moodAnalysisMap || undefined,
          userProfiles,
          viewer: userProfiles[memberId],
        });
        rankingsByMember[memberId] = ranking?.ok ? {
          reasoning: ranking.reasoning || null,
          best_match: ranking.best_match || null,
          alternative_best_match: ranking.alternative_best_match || null,
          risk_notes: ranking.risk_notes || null,
        } : null;
      } catch (err) {
        console.warn(
          `[tuesday-ai-intelligence-orchestrator] ranking failed member=${memberId}:`,
          err.message
        );
      }
    }
  }

  if (weekOptEnabled && postMatchEnabled) {
    const learningSignals = [];
    const qualityAnalyses = [];
    const realPreferences = Object.entries(preferencesByMember).map(([memberId, outcome]) => ({
      memberId,
      outcome,
    }));

    for (const row of rowsToProcess) {
      const pk = pairKeyForRow(row, weekKey);
      const modules = postMatchByPair.get(pk);
      if (modules?.quality) {
        qualityAnalyses.push({
          memberA: row.member_a_id,
          memberB: row.member_b_id,
          outcome: modules.quality,
        });
      }
      if (modules?.learning) {
        learningSignals.push({
          memberA: row.member_a_id,
          memberB: row.member_b_id,
          outcome: modules.learning,
        });
      }
    }

    try {
      weekOptimization = await matchSystemWeekOptimizer.loadAndAnalyzeWeek(weekKey, {
        results: rowsToProcess,
        mismatch,
        learningSignals,
        qualityAnalyses,
        realPreferences,
        preferAi,
      });
    } catch (err) {
      weekOptimization = { error: err.message };
      console.warn('[tuesday-ai-intelligence-orchestrator] week optimization failed:', err.message);
    }
  }

  if (weekOptEnabled && weekOptimization?.ok) {
    console.info('[tuesday-ai-intelligence-orchestrator] week_optimization computed but not persisted (production strip)');
  }
  if (rankingEnabled && Object.keys(rankingsByMember).length) {
    console.info('[tuesday-ai-intelligence-orchestrator] ranking_hints computed but not persisted (production strip)');
  }

  let saved = 0;
  let enrichFailed = 0;
  const persistOpts = {
    force: ctx.force === true,
    recalcTrigger: ctx.recalcTrigger || null,
  };

  for (const row of rowsToProcess) {
    const pk = pairKeyForRow(row, weekKey);
    const existing = cacheMap.get(pk);
    const pairPersistOpts = {
      ...persistOpts,
      previousVersion: getIntelligenceVersion(existing),
    };

    let baseItem = itemsByPairKey.get(pk);
    if (!baseItem) {
      const contexts = matchIntelligence.buildPairContextsFromResults([row], enrichment);
      const pairContext = contexts[0];
      if (!pairContext) {
        enrichFailed += 1;
        continue;
      }
      baseItem = (useBatchLlm && !llmAsync)
        ? await matchIntelligence.generateMatchIntelligenceAsync(pairContext)
        : matchIntelligence.generateMatchIntelligence(pairContext);
    }

    try {
      const enriched = await enrichPairItem(baseItem, {
        row,
        weekKey,
        mismatch,
        reasonEnabled,
        postMatchModules: postMatchByPair.get(pk) || null,
        forceReason: ctx.force === true
          || ctx.recalcTrigger === 'admin'
          || ctx.recalcTrigger === 'feedback',
        isRetry: !!ctx.isRetry,
      });
      if (await persistIntelligenceItem(weekKey, enriched, {
        ...pairPersistOpts,
        intelligenceHash: hashContextByPair.get(pk)?.intelligenceHash,
        feedbackHash: hashContextByPair.get(pk)?.feedbackHash,
        hashContext: hashContextByPair.get(pk),
      })) saved += 1;
    } catch (err) {
      enrichFailed += 1;
      console.warn(
        `[tuesday-ai-intelligence-orchestrator] enrich/save failed pair=${pk}:`,
        err.message
      );
    }
  }

  const llmNote = useBatchLlm
    ? (llmAsync ? ' llm=async_scheduled' : ` llm=${baseBatch.batch_summary?.llm_enriched ?? 0}`)
    : ' llm=off';

  console.info(
    `[tuesday-ai-intelligence-orchestrator] batch week=${weekKey} `
    + `pairs=${results.length} processed=${rowsToProcess.length} cached=${cacheHits.length} `
    + `saved=${saved} failed=${enrichFailed}${llmNote}`
  );

  const batchResult = {
    ok: enrichFailed === 0,
    weekKey,
    count: results.length,
    processed: rowsToProcess.length,
    cached: cacheHits.length,
    cacheHits,
    saved,
    failed: enrichFailed,
    batch_summary: baseBatch.batch_summary,
    meta: {
      useBatchLlm,
      llmAsync,
      postMatchEnabled,
      rankingEnabled,
      weekOptEnabled,
      realPrefEnabled,
      reasonEnabled,
      mismatchEnabled: isTuesdayAiMismatchEnabled(),
      persistedTable: 'ai_match_intelligence_results',
      recalcTrigger: ctx.recalcTrigger || null,
    },
  };

  if (llmAsync && rowsToProcess.length) {
    setImmediate(() => {
      runLlmEnhancementPass({
        weekKey,
        rowsToProcess,
        enrichment,
        ctx,
        hashContextByPair,
        cacheMap,
        mismatch,
        reasonEnabled,
        postMatchByPair,
        postMatchEnabled,
      }).catch((err) => {
        console.warn('[tuesday-ai-intelligence-orchestrator] async llm enhance failed:', err.message);
      });
    });
  }

  return batchResult;
}

async function runLlmEnhancementPass(opts) {
  const {
    weekKey,
    rowsToProcess,
    enrichment,
    ctx,
    hashContextByPair,
    cacheMap,
    mismatch,
    reasonEnabled,
    postMatchByPair,
  } = opts;

  const llmBatch = await matchIntelligence.generateBatchAsync(rowsToProcess, enrichment);
  const itemsByPairKey = new Map();
  for (const item of llmBatch.items || []) {
    if (item?.pair_key) itemsByPairKey.set(item.pair_key, item);
  }

  let saved = 0;
  let enrichFailed = 0;
  const persistOpts = {
    force: true,
    recalcTrigger: 'llm_async',
  };

  for (const row of rowsToProcess) {
    const pk = pairKeyForRow(row, weekKey);
    const baseItem = itemsByPairKey.get(pk);
    if (!baseItem) {
      enrichFailed += 1;
      continue;
    }
    try {
      const enriched = await enrichPairItem(baseItem, {
        row,
        weekKey,
        mismatch,
        reasonEnabled,
        postMatchModules: postMatchByPair.get(pk) || null,
        forceReason: true,
        isRetry: false,
      });
      if (await persistIntelligenceItem(weekKey, enriched, {
        ...persistOpts,
        previousVersion: getIntelligenceVersion(cacheMap.get(pk)),
        intelligenceHash: hashContextByPair.get(pk)?.intelligenceHash,
        feedbackHash: hashContextByPair.get(pk)?.feedbackHash,
        hashContext: hashContextByPair.get(pk),
      })) saved += 1;
    } catch (err) {
      enrichFailed += 1;
      console.warn(
        `[tuesday-ai-intelligence-orchestrator] async llm enrich/save failed pair=${pk}:`,
        err.message
      );
    }
  }

  console.info(
    `[tuesday-ai-intelligence-orchestrator] async llm week=${weekKey} `
    + `saved=${saved} failed=${enrichFailed} llm=${llmBatch.batch_summary?.llm_enriched ?? 0}`
  );

  return { saved, failed: enrichFailed };
}

/**
 * 管理端：仅重生成 ai_reason 并合并写回 intelligence 表
 */
async function regeneratePairAiReason(weekKey, memberAId, memberBId, opts = {}) {
  const wk = String(weekKey || '').trim().slice(0, 10);
  const a = String(memberAId || '').trim();
  const b = String(memberBId || '').trim();
  if (!a || !b || !wk) return { error: '请提供 weekKey、memberA 与 memberB' };

  const resultRow = await db.findTuesdayMatchResultForMember(a, wk);
  if (!resultRow) return { error: '未找到该周匹配结果' };
  const partnerId = resultRow.member_a_id === a ? resultRow.member_b_id : resultRow.member_a_id;
  if (partnerId !== b) return { error: 'memberA/memberB 与当周配对不一致' };

  const pk = db.buildTuesdayAiMatchPairKey(a, b, wk);
  const existing = await db.getAiMatchIntelligenceResult(wk, pk);
  const base = existing?.jsonResult && typeof existing.jsonResult === 'object'
    ? { ...existing.jsonResult }
    : {
      ok: true,
      pair_key: pk,
      week_key: wk,
      member_a: resultRow.member_a_id,
      member_b: resultRow.member_b_id,
      published_score: resultRow.score,
    };

  const reasonOutcome = await reasonGenerator.generateTuesdayAiReason(a, b, wk, {
    resultRow,
    force: opts.force !== false,
    isRetry: !!opts.isRetry || !!opts.retry,
    persist: false,
  });

  if (reasonOutcome.error && !reasonOutcome.interpretation) {
    return reasonOutcome;
  }

  const aiReason = buildAiReasonField(reasonOutcome);
  const merged = aiOutputSchema.applyCanonicalToIntelligenceItem(
    attachCacheMeta(
      { ...base, ai_reason: aiReason },
      wk,
      pk,
      {
        previousVersion: getIntelligenceVersion(existing),
        recalcTrigger: 'admin',
        force: opts.force !== false,
      }
    )
  );

  const saved = await db.upsertAiMatchIntelligenceResult(wk, pk, merged);

  return {
    ok: true,
    weekKey: wk,
    pairKey: pk,
    cacheKey: buildIntelligenceCacheKey(wk, pk),
    intelligenceVersion: merged.meta?.intelligenceVersion,
    ai_reason: aiReason,
    interpretation: reasonOutcome.interpretation || null,
    generated: !!reasonOutcome.generated,
    intelligence: saved,
  };
}

/**
 * 管理端：整对 intelligence 强制重算（含 LLM）
 */
async function regeneratePairIntelligence(weekKey, memberAId, memberBId, opts = {}) {
  const wk = String(weekKey || '').trim().slice(0, 10);
  const a = String(memberAId || '').trim();
  const b = String(memberBId || '').trim();
  if (!a || !b || !wk) return { error: '请提供 weekKey、memberA 与 memberB' };

  const resultRow = await db.findTuesdayMatchResultForMember(a, wk);
  if (!resultRow) return { error: '未找到该周匹配结果' };
  const partnerId = resultRow.member_a_id === a ? resultRow.member_b_id : resultRow.member_a_id;
  if (partnerId !== b) return { error: 'memberA/memberB 与当周配对不一致' };

  return generateBatch({
    weekKey: wk,
    results: [resultRow],
    force: opts.force !== false,
    recalcTrigger: 'admin',
    isRetry: !!opts.isRetry || !!opts.retry,
    preferAi: true,
  });
}

/**
 * 反馈提交后：版本升级重算（仅此路径允许覆盖已有缓存）
 */
async function recalculatePairOnFeedback(input = {}) {
  const weekKey = String(input.weekKey || '').slice(0, 10);
  const resultRow = input.resultRow;
  if (!weekKey || !resultRow?.member_a_id || !resultRow?.member_b_id) {
    return { skipped: true, reason: 'missing_context' };
  }

  return generateBatch({
    weekKey,
    results: [resultRow],
    recalcTrigger: 'feedback',
    preferAi: true,
  });
}

function recalculatePairOnFeedbackAsync(input = {}) {
  setImmediate(() => {
    recalculatePairOnFeedback(input).catch((err) => {
      console.warn('[tuesday-ai-intelligence-orchestrator] feedback recalc failed:', err.message);
    });
  });
}

module.exports = {
  isTuesdayAiReasonEnabled,
  isTuesdayAiPostMatchEnabled,
  isTuesdayAiRankingEnabled,
  isTuesdayAiWeekOptimizationEnabled,
  isTuesdayAiRealPreferenceEnabled,
  isTuesdayAiMismatchEnabled,
  buildIntelligenceCacheKey,
  shouldRecalculatePair,
  hasValidIntelligenceCache,
  generateBatch,
  regeneratePairAiReason,
  regeneratePairIntelligence,
  recalculatePairOnFeedback,
  recalculatePairOnFeedbackAsync,
};
