/**
 * Match Decision Copilot — Rank 4+ 后台报告队列
 */

const db = require('../db');
const reportService = require('./match-decision-report-service');

const MAX_CONCURRENCY = Math.max(1, parseInt(process.env.MATCH_COPILOT_QUEUE_CONCURRENCY, 10) || 2);
let processing = false;

async function enqueueFromSuggestions(seekerId, suggestions, topN = 3) {
  const sid = String(seekerId || '').trim();
  if (!sid || !Array.isArray(suggestions)) return { enqueued: 0 };
  let existing = [];
  try {
    existing = await db.listDecisionQueueBySeeker(sid, 80);
  } catch {
    existing = [];
  }
  const skip = new Set(
    existing.filter((i) => i.status === 'ready' || i.status === 'processing').map((i) => i.candidateId)
  );
  let enqueued = 0;
  for (let i = topN; i < suggestions.length; i += 1) {
    const s = suggestions[i];
    const candidateId = s.member?.memberId;
    if (!candidateId || skip.has(candidateId)) continue;
    await db.upsertDecisionQueueItem({
      seekerId: sid,
      candidateId,
      status: 'pending',
      engineRank: s.engineRank,
      displayRank: s.displayRank != null ? s.displayRank : i + 1,
      error: '',
    });
    enqueued += 1;
  }
  if (enqueued) scheduleProcess();
  return { enqueued };
}

function scheduleProcess() {
  if (processing) return;
  setImmediate(() => {
    processQueue().catch((err) => {
      console.warn('[copilot-queue] process failed:', err.message);
    });
  });
}

async function processQueue({ scorePairFn, limit, reclaimMinutes } = {}) {
  if (!scorePairFn) return { processed: 0, error: 'scorePairFn required' };
  if (processing) return { processed: 0, skipped: true };
  processing = true;
  let processed = 0;
  try {
    const jobs = await db.claimPendingDecisionQueue(limit || MAX_CONCURRENCY, reclaimMinutes);
    const members = require('../members');
    await Promise.all(jobs.map(async (job) => {
      try {
        const seeker = await members.findMember(job.seekerId);
        const candidate = await members.findMember(job.candidateId);
        if (!seeker || !candidate) {
          await db.upsertDecisionQueueItem({
            seekerId: job.seekerId,
            candidateId: job.candidateId,
            status: 'failed',
            error: '会员不存在',
          });
          return;
        }
        const scored = scorePairFn(seeker, candidate);
        await reportService.buildReportForPair(seeker, candidate, scored, {
          engineRank: job.engineRank,
          displayRank: job.displayRank,
        });
        await db.upsertDecisionQueueItem({
          seekerId: job.seekerId,
          candidateId: job.candidateId,
          status: 'ready',
          engineRank: job.engineRank,
          displayRank: job.displayRank,
          error: '',
        });
        processed += 1;
      } catch (err) {
        await db.upsertDecisionQueueItem({
          seekerId: job.seekerId,
          candidateId: job.candidateId,
          status: 'failed',
          error: err.message || '生成失败',
        });
      }
    }));
  } finally {
    processing = false;
  }
  const more = await db.claimPendingDecisionQueue(1);
  if (more.length) scheduleProcess();
  return { processed };
}

async function getQueueStatus(seekerId) {
  const items = await db.listDecisionQueueBySeeker(seekerId, 50);
  const ready = items.filter((i) => i.status === 'ready').map((i) => i.candidateId);
  const pending = items.filter((i) => i.status === 'pending' || i.status === 'processing');
  const failed = items.filter((i) => i.status === 'failed');
  return {
    seekerId,
    ready,
    pending: pending.map((i) => ({ candidateId: i.candidateId, status: i.status })),
    failed: failed.map((i) => ({ candidateId: i.candidateId, error: i.error })),
    total: items.length,
  };
}

module.exports = {
  enqueueFromSuggestions,
  processQueue,
  scheduleProcess,
  getQueueStatus,
};
