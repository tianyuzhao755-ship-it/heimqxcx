/**
 * Pair 级 AI 缓存：hash 去重 + ai_consumer_layer 落库
 * 只读/写缓存，禁止 LLM。
 */

const crypto = require('crypto');
const db = require('../../db');
const cacheConfig = require('./tuesday-ai-cache-config');
const consumerV2 = require('../tuesday-ai-consumer-layer-v2');

function stableStringify(value) {
  if (value == null) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableStringify(v)).join(',')}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
}

function hashPayload(payload) {
  return crypto
    .createHash('sha256')
    .update(stableStringify(payload))
    .digest('hex')
    .slice(0, 32);
}

function feedbackFingerprint(row) {
  if (!row) return null;
  return {
    decision: row.decision || null,
    arrival_status: row.arrival_status || null,
    overall_score: row.overall_score ?? null,
    continue_interest: row.continue_interest ?? null,
    score_appearance: row.score_appearance ?? null,
    score_communication: row.score_communication ?? null,
    score_values: row.score_values ?? null,
    updated_at: row.updated_at || row.updatedAt || null,
  };
}

function buildFeedbackHash(feedbackA, feedbackB) {
  return hashPayload({
    v: cacheConfig.CACHE_VERSION,
    a: feedbackFingerprint(feedbackA),
    b: feedbackFingerprint(feedbackB),
  });
}

function assessmentSlice(member) {
  if (!member) return null;
  const assessment = member.assessment || member.meta?.assessment || {};
  return {
    version: member.meta?.assessmentUpdatedAt || member.meta?.updatedAt || '',
    type: member.meiqiuType || member.profile?.meiqiuType || '',
    answerCount: Array.isArray(assessment.answers) ? assessment.answers.length : 0,
  };
}

function preferencesSlice(member) {
  if (!member) return null;
  const profile = member.profile || {};
  const prefs = profile.partnerPreferences || profile.preferences || profile.partner_preferences || {};
  return {
    mustHave: String(prefs.mustHave || prefs.must_have || '').slice(0, 200),
    niceToHave: String(prefs.niceToHave || prefs.nice_to_have || '').slice(0, 200),
  };
}

function moodAnalysisSlice(analysis) {
  if (!analysis || typeof analysis !== 'object') return null;
  return {
    blocked: !!analysis.blocked,
    status: analysis.status || analysis.mood_status || '',
    effective: analysis.effective_mood_status || analysis.effectiveMoodStatus || '',
  };
}

function buildIntelligenceInputHash(ctx = {}) {
  const row = ctx.resultRow || {};
  const snapshot = row.score_breakdown_snapshot || ctx.scoreBreakdownSnapshot || null;
  return hashPayload({
    v: cacheConfig.CACHE_VERSION,
    score: row.score ?? null,
    score_breakdown_snapshot: snapshot,
    mood_a: ctx.moodA || ctx.enrollA?.weekly_mood || '',
    mood_b: ctx.moodB || ctx.enrollB?.weekly_mood || '',
    mood_status_a: ctx.enrollA?.mood_status || '',
    mood_status_b: ctx.enrollB?.mood_status || '',
    mood_analysis_a: moodAnalysisSlice(ctx.moodAnalysisA),
    mood_analysis_b: moodAnalysisSlice(ctx.moodAnalysisB),
    assessment_a: assessmentSlice(ctx.memberA),
    assessment_b: assessmentSlice(ctx.memberB),
    preferences_a: preferencesSlice(ctx.memberA),
    preferences_b: preferencesSlice(ctx.memberB),
  });
}

function buildLearningHash(feedbackHash, intelligenceHash) {
  return hashPayload({
    v: cacheConfig.CACHE_VERSION,
    feedback_hash: feedbackHash,
    intelligence_hash: intelligenceHash,
  });
}

async function buildPairHashContext(row, weekKey, enrichedCtx = {}) {
  const wk = String(weekKey || row?.week_key || '').slice(0, 10);
  const membersById = enrichedCtx.membersById || {};
  const moodMap = enrichedCtx.moodMap instanceof Map ? enrichedCtx.moodMap : new Map();
  const moodAnalysisMap = enrichedCtx.moodAnalysisMap instanceof Map
    ? enrichedCtx.moodAnalysisMap
    : new Map();

  const [memberA, memberB, enrollA, enrollB, feedbackA, feedbackB] = await Promise.all([
    membersById[row.member_a_id] || db.findMemberById(row.member_a_id),
    membersById[row.member_b_id] || db.findMemberById(row.member_b_id),
    db.getTuesdayMatchEnrollment(row.member_a_id, wk),
    db.getTuesdayMatchEnrollment(row.member_b_id, wk),
    db.getTuesdayMatchFeedback(row.member_a_id, wk),
    db.getTuesdayMatchFeedback(row.member_b_id, wk),
  ]);

  const ctx = {
    resultRow: row,
    weekKey: wk,
    memberA,
    memberB,
    enrollA,
    enrollB,
    moodA: enrollA?.weekly_mood || moodMap.get(row.member_a_id) || '',
    moodB: enrollB?.weekly_mood || moodMap.get(row.member_b_id) || '',
    moodAnalysisA: moodAnalysisMap.get(row.member_a_id) || null,
    moodAnalysisB: moodAnalysisMap.get(row.member_b_id) || null,
    feedbackA,
    feedbackB,
  };

  const intelligenceHash = buildIntelligenceInputHash(ctx);
  const feedbackHash = buildFeedbackHash(feedbackA, feedbackB);
  const learningHash = buildLearningHash(feedbackHash, intelligenceHash);

  return {
    ...ctx,
    intelligenceHash,
    feedbackHash,
    learningHash,
  };
}

async function loadPairCacheMapForWeek(weekKey) {
  const rows = await db.listTuesdayAiPairCacheByWeek(weekKey);
  const map = new Map();
  for (const row of rows) {
    if (row?.pairKey) map.set(row.pairKey, row);
  }
  return map;
}

function isConsumerCacheHit(cacheRow, hashes = {}, opts = {}) {
  if (!cacheConfig.isPairCacheEnabled()) return false;
  if (!cacheRow?.aiConsumerLayer || typeof cacheRow.aiConsumerLayer !== 'object') return false;
  if (!cacheConfig.isCacheVersionValid(cacheRow.cacheVersion)) return false;
  if (cacheConfig.isCacheExpired(cacheRow.updatedAt, cacheConfig.CACHE_TTL.consumer_layer)) {
    return false;
  }
  if (opts.forceRefresh) return false;

  if (hashes.intelligenceHash && cacheRow.intelligenceHash !== hashes.intelligenceHash) {
    return false;
  }
  if (hashes.feedbackHash && cacheRow.feedbackHash !== hashes.feedbackHash) {
    return false;
  }
  if (hashes.learningHash && cacheRow.learningHash && cacheRow.learningHash !== hashes.learningHash) {
    return false;
  }

  return true;
}

async function getCachedConsumerLayer(pairKey, weekKey, opts = {}) {
  if (!cacheConfig.isPairCacheEnabled()) {
    return { hit: false, reason: 'pair_cache_disabled' };
  }

  const wk = String(weekKey || '').slice(0, 10);
  const pk = String(pairKey || '').trim();
  if (!wk || !pk) return { hit: false, reason: 'missing_pair' };

  const cacheRow = await db.getTuesdayAiPairCache(wk, pk);
  if (!cacheRow) return { hit: false, reason: 'miss' };

  let hashes = opts.hashes || null;
  if (!hashes && opts.resultRow) {
    const ctx = await buildPairHashContext(opts.resultRow, wk, opts.enrichedCtx || {});
    hashes = {
      intelligenceHash: ctx.intelligenceHash,
      feedbackHash: ctx.feedbackHash,
      learningHash: ctx.learningHash,
    };
  }

  if (!isConsumerCacheHit(cacheRow, hashes || {}, opts)) {
    return { hit: false, reason: 'stale_or_hash_mismatch', cacheRow };
  }

  return {
    hit: true,
    ai_consumer_layer: cacheRow.aiConsumerLayer,
    cacheRow,
    sources: ['tuesday_ai_pair_cache'],
  };
}

async function savePairCache({
  weekKey,
  pairKey,
  intelligenceHash,
  learningHash,
  feedbackHash,
  aiConsumerLayer,
}) {
  if (!cacheConfig.isPairCacheEnabled()) return null;

  const wk = String(weekKey || '').slice(0, 10);
  const pk = String(pairKey || '').trim();
  if (!wk || !pk) return null;

  return db.upsertTuesdayAiPairCache({
    weekKey: wk,
    pairKey: pk,
    cacheVersion: cacheConfig.CACHE_VERSION,
    intelligenceHash: intelligenceHash || '',
    learningHash: learningHash || '',
    feedbackHash: feedbackHash || '',
    aiConsumerLayer: aiConsumerLayer || null,
  });
}

async function rebuildAndSaveConsumerLayer(pairKey, weekKey, opts = {}) {
  const wk = String(weekKey || '').slice(0, 10);
  const pk = String(pairKey || '').trim();
  if (!wk || !pk) return null;

  const hashCtx = opts.hashContext
    || (opts.resultRow ? await buildPairHashContext(opts.resultRow, wk, opts.enrichedCtx) : null);

  const ai_consumer_layer = await consumerV2.buildAiConsumerLayerV2(pk, wk, {
    memberId: opts.memberId,
    result: opts.result,
  });

  await savePairCache({
    weekKey: wk,
    pairKey: pk,
    intelligenceHash: hashCtx?.intelligenceHash || opts.intelligenceHash || '',
    learningHash: hashCtx?.learningHash || opts.learningHash || '',
    feedbackHash: hashCtx?.feedbackHash || opts.feedbackHash || '',
    aiConsumerLayer: ai_consumer_layer,
  });

  return ai_consumer_layer;
}

async function getCachedConsumerLayerForMember(memberId, partnerId, weekKey, opts = {}) {
  const pk = db.buildTuesdayAiMatchPairKey(memberId, partnerId, weekKey);
  let resultRow = opts.resultRow || null;
  if (!resultRow && memberId) {
    resultRow = await db.findTuesdayMatchResultForMember(memberId, weekKey);
  }
  return getCachedConsumerLayer(pk, weekKey, {
    ...opts,
    resultRow,
  });
}

function shouldSkipIntelligenceRecalc(cacheRow, hashes, existingIntelligence, opts = {}) {
  if (opts.force === true) return false;
  if (opts.recalcTrigger === 'admin') return false;

  const hasIntel = existingIntelligence && existingIntelligence.jsonResult
    && Object.keys(existingIntelligence.jsonResult).length > 0;

  if (!hasIntel) return false;

  if (opts.recalcTrigger === 'feedback') {
    if (cacheRow?.feedbackHash === hashes.feedbackHash) {
      return true;
    }
    return false;
  }

  if (cacheRow?.intelligenceHash === hashes.intelligenceHash) {
    return true;
  }

  return false;
}

function shouldSkipLearningRecalc(cacheRow, hashes, existingLearning, opts = {}) {
  if (opts.force === true) return false;
  if (opts.recalcTrigger === 'admin') return false;
  if (!existingLearning) return false;
  if (cacheRow?.learningHash === hashes.learningHash) {
    return true;
  }
  const storedFb = existingLearning.jsonResult?.meta?.feedback_hash
    || existingLearning.jsonResult?.meta?.feedbackHash;
  if (storedFb && storedFb === hashes.feedbackHash) {
    return true;
  }
  return false;
}

module.exports = {
  hashPayload,
  buildFeedbackHash,
  buildIntelligenceInputHash,
  buildLearningHash,
  buildPairHashContext,
  loadPairCacheMapForWeek,
  getCachedConsumerLayer,
  getCachedConsumerLayerForMember,
  savePairCache,
  rebuildAndSaveConsumerLayer,
  shouldSkipIntelligenceRecalc,
  shouldSkipLearningRecalc,
  isConsumerCacheHit,
};
