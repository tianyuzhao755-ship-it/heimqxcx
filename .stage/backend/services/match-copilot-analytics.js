/**
 * Match Decision Copilot — 运营看板与校准分桶
 */

const db = require('../db');
const caseRetriever = require('./match-case-retriever');

const SUCCESS_OUTCOMES = new Set(['success', 'partial', 'second_date', 'relationship']);

function buildBucketSuccessRates(buckets) {
  const map = new Map();
  for (const b of buckets) {
    const key = `${b.city}|${b.ageBand}`;
    if (!map.has(key)) {
      map.set(key, { city: b.city, ageBand: b.ageBand, total: 0, success: 0 });
    }
    const row = map.get(key);
    row.total += b.count;
    if (SUCCESS_OUTCOMES.has(b.outcome)) row.success += b.count;
  }
  return [...map.values()]
    .map((r) => ({
      ...r,
      successRate: r.total ? Math.round((r.success / r.total) * 100) / 100 : null,
    }))
    .filter((r) => r.total >= 1)
    .sort((a, b) => b.total - a.total)
    .slice(0, 24);
}

async function getDashboard() {
  const [feedback, caseCount, buckets, promptStats, queueStats] = await Promise.all([
    db.getCopilotFeedbackAnalytics(),
    db.countMatchCaseLibrary().catch(() => 0),
    db.getMatchCaseCalibrationBuckets().catch(() => []),
    db.listCopilotPromptStats().catch(() => []),
    db.query(
      `SELECT status, COUNT(*)::int AS c FROM decision_queue GROUP BY status`
    ).then((r) => r.rows || []).catch(() => []),
  ]);

  const queueMap = Object.fromEntries(queueStats.map((r) => [r.status, r.c || 0]));
  const pendingJobs = (queueMap.pending || 0) + (queueMap.processing || 0);

  return {
    feedback,
    caseLibrary: {
      total: caseCount,
      buckets: buildBucketSuccessRates(buckets),
    },
    promptAb: {
      variants: promptStats,
      activeKey: selectBestPromptKey(promptStats),
    },
    queue: {
      pendingJobs,
      pending: queueMap.pending || 0,
      processing: queueMap.processing || 0,
      ready: queueMap.ready || 0,
      failed: queueMap.failed || 0,
    },
    generatedAt: new Date().toISOString(),
  };
}

function selectBestPromptKey(stats) {
  if (!stats?.length) return 'copilot-v2-default';
  const ranked = [...stats].sort((a, b) => {
    const ar = a.helpfulRate ?? 0;
    const br = b.helpfulRate ?? 0;
    if (br !== ar) return br - ar;
    return (b.helpfulCount + b.notHelpfulCount) - (a.helpfulCount + a.notHelpfulCount);
  });
  return ranked[0]?.promptKey || 'copilot-v2-default';
}

async function listCaseLibrary(opts = {}) {
  return db.listMatchCaseLibraryAdmin(opts);
}

async function backfillCaseLibrary(scorePairFn, limit = 200) {
  return caseRetriever.seedFromHistoricalDates({ limit, scorePairFn, skipEmptyGuard: true });
}

function lookupBucketRate(buckets, city, ageBand) {
  const c = String(city || '').trim();
  const a = String(ageBand || '').trim();
  const exact = buckets.find((b) => b.city === c && b.ageBand === a);
  if (exact?.successRate != null) return exact;
  const cityOnly = buckets.find((b) => b.city === c && b.total >= 2);
  if (cityOnly?.successRate != null) return cityOnly;
  return null;
}

module.exports = {
  getDashboard,
  listCaseLibrary,
  backfillCaseLibrary,
  buildBucketSuccessRates,
  lookupBucketRate,
  selectBestPromptKey,
};
