/**
 * Match Decision Report — 持久化与批量附加
 */

const db = require('../db');
const copilot = require('./match-decision-copilot');
const evidenceBuilder = require('./match-evidence-bundle');
const caseRetriever = require('./match-case-retriever');
const matchReasonLlm = require('./match-reason-llm');
const decisionAi = require('./match-decision-ai-service');
const contextBuilder = require('./match-decision-context-builder');
const recommendPrompt = require('../ai-prompt/match-decision-recommend-reason');

const REQUIRED_RECOMMEND_PROMPT_VERSION = recommendPrompt.PROMPT_VERSION;

let caseSeedPromise = null;

async function ensureCaseLibrarySeeded(scorePairFn) {
  if (process.env.MATCH_COPILOT_SEED_CASES === 'false') return { skipped: true };
  if (caseSeedPromise) return caseSeedPromise;
  caseSeedPromise = (async () => {
    try {
      return await caseRetriever.seedFromHistoricalDates({ limit: 120, scorePairFn });
    } catch (err) {
      console.warn('[copilot] case seed failed:', err.message);
      return { seeded: 0, error: err.message };
    }
  })();
  return caseSeedPromise;
}

async function getCachedReport(seekerId, candidateId, inputHash) {
  const row = await db.getMatchDecisionReportByHash(
    seekerId,
    candidateId,
    copilot.REPORT_VERSION,
    inputHash
  );
  if (!row) return null;
  return formatApiReport(row);
}

function formatApiReport(row) {
  const rj = row.reportJson || {};
  return {
    status: row.status || rj.status || 'ready',
    reportId: row.id,
    generatedAt: row.updatedAt || row.createdAt,
    inputHash: row.inputHash,
    ...rj,
    explainability: {
      ...(rj.explainability || {}),
      ruleScoreLocked: true,
      pairingUnchanged: true,
    },
  };
}

async function saveReport(seekerId, candidateId, payload, ranks = {}) {
  const row = await db.upsertMatchDecisionReport({
    seekerId,
    candidateId,
    reportVersion: copilot.REPORT_VERSION,
    inputHash: payload.inputHash,
    ruleScore: payload.ruleScore,
    engineRank: ranks.engineRank,
    displayRank: ranks.displayRank,
    reportJson: payload.reportJson,
    evidenceBundle: payload.evidenceBundle,
    modelMeta: payload.modelMeta,
    status: 'ready',
  });
  return formatApiReport(row);
}

function getReportPromptVersion(report) {
  return String(
    report?.decisionAiReport?.consultant_report?._meta?.version
    || report?.decisionAiReport?._meta?.promptVersion
    || report?.consultant_report?._meta?.version
    || report?.modelMeta?.promptVersion
    || ''
  ).trim();
}

function hasHongniangRecommendFormat(report) {
  const c = report?.decisionAiReport?.consultant_report || report?.consultant_report;
  if (!c) return false;
  if (c._meta?.format === 'recommendation') return true;
  if (c.first_meet_forecast?.content) return true;
  const coach = c.coach_advice || {};
  return !!(coach.how_to_introduce || coach.opening_line || (coach.emphasize || []).length)
    && !!(c.core_reason || []).length;
}

function isStaleReasonCache(report) {
  if (!report || report.status !== 'ready') return false;
  if (decisionAi.isEnabled()) {
    const promptVersion = getReportPromptVersion(report);
    if (promptVersion !== REQUIRED_RECOMMEND_PROMPT_VERSION) return true;
    if (!hasHongniangRecommendFormat(report)) return true;
    const c = report.decisionAiReport?.consultant_report || report.consultant_report;
    const summary = c?.admin_summary || c?.recommend_reason || report.matchAdvice?.narrative;
    return !summary || String(summary).length < 20;
  }
  if (!matchReasonLlm.isEnabled()) return false;
  return !report.matchAdvice?.llmGenerated;
}

function buildScoredStub(s) {
  return {
    score: s.score,
    breakdown: s.breakdown,
    matchSuggestion: s.matchSuggestion,
    marriageAnalysis: s.marriageAnalysis,
    hardPass: s.hardPass,
    reasons: s.reasons,
  };
}

async function resolveInputHash(seeker, candidate, scored, ctxCache = {}) {
  if (!decisionAi.isEnabled()) {
    return evidenceBuilder.buildInputHash(seeker, candidate, scored);
  }
  const { versions } = await contextBuilder.buildVersionFingerprint(seeker, candidate, scored, ctxCache);
  return contextBuilder.buildContextCacheHash(seeker, candidate, scored, versions);
}

async function buildReportForPair(seeker, candidate, scored, ranks = {}, extra = {}) {
  const ctxCache = {
    seekerCtx: extra.seekerCtx,
    candidateCtx: extra.candidateCtx,
  };
  const inputHash = extra.inputHash || await resolveInputHash(seeker, candidate, scored, ctxCache);

  if (!extra.skipCacheCheck) {
    const cached = await getCachedReport(seeker.memberId, candidate.memberId, inputHash);
    if (cached && !isStaleReasonCache(cached)) return cached;
  }

  let prefetchedContext = extra.prefetchedContext || null;
  if (decisionAi.isEnabled() && !prefetchedContext) {
    prefetchedContext = await contextBuilder.buildPairContext(seeker, candidate, scored, {
      ...ctxCache,
      evidenceBundle: extra.evidenceBundle,
    });
  }

  const payload = await copilot.generateDecisionReport(seeker, candidate, scored, {
    ...ranks,
    ...extra,
    prefetchedContext,
  });
  if (payload.status === 'disabled') return { status: 'disabled' };

  return saveReport(seeker.memberId, candidate.memberId, payload, ranks);
}

async function fetchReportForPair(seekerId, candidateId, { scorePairFn, ranks, profileCompleteness } = {}) {
  if (!copilot.isEnabled()) return { status: 'disabled' };
  const members = require('../members');
  const seeker = await members.findMember(seekerId);
  const candidate = await members.findMember(candidateId);
  if (!seeker || !candidate) return { error: '会员不存在' };
  if (scorePairFn) await ensureCaseLibrarySeeded(scorePairFn);
  const scored = scorePairFn(seeker, candidate);
  const decisionReport = await buildReportForPair(seeker, candidate, scored, ranks || {}, {
    profileCompleteness,
  });
  return { ok: true, score: scored.score, decisionReport };
}

function cacheKey(candidateId, inputHash) {
  return `${candidateId}:${inputHash}`;
}

async function batchGetCachedReports(seekerId, pairs) {
  const rows = await db.getMatchDecisionReportsForPairs(
    seekerId,
    copilot.REPORT_VERSION,
    pairs
  );
  const out = new Map();
  for (const [key, row] of rows) {
    out.set(key, formatApiReport(row));
  }
  return out;
}

async function runWithConcurrency(items, limit, fn) {
  const n = Math.max(1, limit);
  const results = new Array(items.length);
  let cursor = 0;

  async function worker() {
    while (cursor < items.length) {
      const i = cursor++;
      results[i] = await fn(items[i], i);
    }
  }

  await Promise.all(Array.from({ length: Math.min(n, items.length) }, () => worker()));
  return results;
}

async function attachDecisionReports(seeker, suggestions, opts = {}) {
  if (!copilot.isEnabled() || !seeker || !Array.isArray(suggestions)) {
    return suggestions.map((s) => ({ ...s, decisionReport: { status: 'disabled' } }));
  }

  const topN = Math.max(1, Math.min(6, parseInt(opts.topN, 10) || 3));
  const skipAiGenerate = opts.skipAiGenerate === true;

  if (opts.scorePairFn) {
    await ensureCaseLibrarySeeded(opts.scorePairFn);
  }

  const members = require('../members');
  const candidateMap = new Map();
  const candidateCtxMap = new Map();
  let seekerCtx = null;

  if (decisionAi.isEnabled()) {
    seekerCtx = await contextBuilder.loadMemberContext(seeker.memberId);
  }

  const prepared = [];
  for (let idx = 0; idx < suggestions.length; idx++) {
    const s = suggestions[idx];
    const candidateId = s.member?.memberId;
    if (!candidateId) {
      prepared.push({ idx, s, skip: true, reason: 'skipped' });
      continue;
    }

    let candidate = candidateMap.get(candidateId);
    if (!candidate) {
      candidate = await members.findMember(candidateId);
      if (candidate) candidateMap.set(candidateId, candidate);
    }
    if (!candidate) {
      prepared.push({ idx, s, skip: true, reason: 'failed', error: '候选会员不存在' });
      continue;
    }

    const scored = buildScoredStub(s);
    let candidateCtx = candidateCtxMap.get(candidateId);
    if (decisionAi.isEnabled() && !candidateCtx) {
      candidateCtx = await contextBuilder.loadMemberContext(candidateId);
      candidateCtxMap.set(candidateId, candidateCtx);
    }

    const inputHash = await resolveInputHash(seeker, candidate, scored, { seekerCtx, candidateCtx });
    prepared.push({
      idx,
      s,
      candidate,
      scored,
      inputHash,
      candidateCtx,
      aiEligible: idx < topN && !skipAiGenerate,
    });
  }

  // TopN 候选人上下文并行预加载（加速后续 buildPairContext）
  if (decisionAi.isEnabled() && !skipAiGenerate) {
    const topIds = prepared
      .filter((p) => !p.skip && p.aiEligible)
      .map((p) => p.candidate.memberId);
    await Promise.all(topIds.map(async (cid) => {
      if (candidateCtxMap.has(cid)) return;
      const ctx = await contextBuilder.loadMemberContext(cid);
      candidateCtxMap.set(cid, ctx);
    }));
  }

  const cachePairs = prepared
    .filter((p) => !p.skip)
    .map((p) => ({ candidateId: p.candidate.memberId, inputHash: p.inputHash }));
  const cacheMap = cachePairs.length
    ? await batchGetCachedReports(seeker.memberId, cachePairs)
    : new Map();

  const results = new Array(suggestions.length);
  const misses = [];

  for (const p of prepared) {
    if (p.skip) {
      results[p.idx] = {
        ...p.s,
        decisionReport: p.reason === 'failed'
          ? { status: 'failed', error: p.error }
          : { status: p.reason },
      };
      continue;
    }

    const cached = cacheMap.get(cacheKey(p.candidate.memberId, p.inputHash));
    if (cached && !opts.forceRegenerate && !isStaleReasonCache(cached)) {
      results[p.idx] = { ...p.s, decisionReport: cached };
    } else if (p.aiEligible) {
      misses.push(p);
    } else {
      results[p.idx] = {
        ...p.s,
        decisionReport: cached || {
          status: 'pending',
          async: true,
          message: '报告排队生成中',
        },
      };
    }
  }

  // TopN 未命中缓存：先并行构建上下文，再并行调 AI（glm-4-flash 三路同时）
  const prefetchedByIdx = new Map();
  await Promise.all(misses.map(async (p) => {
    if (!decisionAi.isEnabled()) return;
    const built = await contextBuilder.buildPairContext(seeker, p.candidate, p.scored, {
      seekerCtx,
      candidateCtx: p.candidateCtx || candidateCtxMap.get(p.candidate.memberId),
    });
    prefetchedByIdx.set(p.idx, built);
  }));

  await Promise.all(misses.map(async (p) => {
    try {
      const prefetchedContext = prefetchedByIdx.get(p.idx)
        || (decisionAi.isEnabled()
          ? await contextBuilder.buildPairContext(seeker, p.candidate, p.scored, {
            seekerCtx,
            candidateCtx: p.candidateCtx || candidateCtxMap.get(p.candidate.memberId),
          })
          : null);

      const decisionReport = await buildReportForPair(
        seeker,
        p.candidate,
        p.scored,
        {
          engineRank: p.s.engineRank,
          displayRank: p.s.displayRank,
        },
        {
          profileCompleteness: opts.profileCompleteness,
          seekerCtx,
          candidateCtx: p.candidateCtx || candidateCtxMap.get(p.candidate.memberId),
          inputHash: p.inputHash,
          prefetchedContext,
          skipCacheCheck: true,
          fastTop3: true,
        }
      );
      results[p.idx] = { ...p.s, decisionReport };
    } catch (err) {
      results[p.idx] = {
        ...p.s,
        decisionReport: { status: 'failed', error: err.message || '生成失败' },
      };
    }
  }));

  return attachPairFeedbackHistory(seeker.memberId, results);
}

async function attachPairFeedbackHistory(seekerId, suggestions) {
  if (!seekerId || !Array.isArray(suggestions) || !suggestions.length) return suggestions;
  return Promise.all(suggestions.map(async (s) => {
    const dr = s.decisionReport;
    const candidateId = s.member?.memberId;
    if (!candidateId || !dr || ['disabled', 'failed', 'skipped'].includes(dr.status)) return s;
    try {
      const pairFeedbackHistory = await db.listMatchmakerFeedbackForPair(seekerId, candidateId, 8);
      if (!pairFeedbackHistory.length) return s;
      return {
        ...s,
        decisionReport: { ...dr, pairFeedbackHistory },
      };
    } catch {
      return s;
    }
  }));
}

function buildCopilotBrief(seeker, suggestions, extra = {}) {
  const tops = (suggestions || []).slice(0, 3);
  const avg = tops.length
    ? Math.round(tops.reduce((a, s) => a + (s.score || 0), 0) / tops.length)
    : 0;
  const gaps = extra.profileCompleteness?.missingFields
    || extra.adminInsights?.partnerPrefGaps?.slice(0, 3)
    || [];

  return {
    strategySummary: tops.length
      ? `库内 ${suggestions.length} 人达线，Top3 均分 ${avg}，优先推进 playbook 为「安排见面」的候选`
      : '暂无达线候选，建议补全择偶条件或引导测评',
    timingWindow: '资料达线即可联系；活跃会员建议 3 日内推进',
    globalDataGaps: Array.isArray(gaps) ? gaps.slice(0, 3) : [],
    confidence: extra.profileCompleteness?.score ?? extra.preferenceVector?.user_preference_vector?.confidence ?? null,
  };
}

async function recordFeedback(entry, pairContext = {}) {
  const row = await db.insertMatchmakerDecisionFeedback(entry);
  if (entry.decision === 'helpful' || entry.decision === 'not_helpful') {
    try {
      const promptAb = require('./match-prompt-ab');
      await promptAb.recordPromptFeedback(entry.decision, pairContext.modelMeta || {});
    } catch (err) {
      console.warn('[copilot] prompt stat failed:', err.message);
    }
  }
  if (pairContext.seeker && pairContext.candidate && pairContext.scored) {
    try {
      await caseRetriever.ingestFromFeedback(
        entry,
        pairContext.seeker,
        pairContext.candidate,
        pairContext.scored
      );
    } catch (err) {
      console.warn('[copilot] case ingest failed:', err.message);
    }
  }
  return row;
}

module.exports = {
  attachDecisionReports,
  buildReportForPair,
  fetchReportForPair,
  buildCopilotBrief,
  recordFeedback,
  getCachedReport,
  ensureCaseLibrarySeeded,
};
