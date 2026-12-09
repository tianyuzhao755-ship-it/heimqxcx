/**
 * Growth AI 自动重学 — 行为积累达阈值后异步触发画像迭代
 */

const db = require('./db');
const aiService = require('./ai-service');

const regenerating = new Set();

function isAutoGrowthEnabled() {
  const flag = String(process.env.AI_GROWTH_AUTO_ENABLED ?? 'true').trim().toLowerCase();
  return flag !== 'false' && flag !== '0';
}

function getAutoGrowthConfig() {
  return {
    enabled: isAutoGrowthEnabled(),
    eventThreshold: Math.max(1, parseInt(process.env.AI_GROWTH_AUTO_THRESHOLD_EVENTS || '5', 10) || 5),
    memoryThreshold: Math.max(1, parseInt(process.env.AI_GROWTH_AUTO_THRESHOLD_MEMORIES || '8', 10) || 8),
    minIntervalHours: Math.max(1, parseInt(process.env.AI_GROWTH_AUTO_MIN_INTERVAL_HOURS || '24', 10) || 24),
  };
}

/**
 * 检查是否应自动触发 Growth 重学，满足则异步执行
 * @param {string} memberId
 */
async function maybeAutoRegenerateGrowth(memberId) {
  const id = String(memberId || '').trim();
  if (!id || !isAutoGrowthEnabled() || !aiService.isConfigured()) return { skipped: true };

  if (regenerating.has(id)) return { skipped: true, reason: 'in_progress' };

  const profile = await db.getUserAiProfile(id);
  if (profile?.status === 'pending') return { skipped: true, reason: 'profile_pending' };

  const cfg = getAutoGrowthConfig();
  const sinceIso = profile?.generatedAt || profile?.createdAt || null;
  if (sinceIso) {
    const elapsed = Date.now() - new Date(sinceIso).getTime();
    if (elapsed < cfg.minIntervalHours * 3600000) {
      return { skipped: true, reason: 'min_interval' };
    }
  }

  const [eventCount, memoryCount] = await Promise.all([
    db.countMemberGrowthEventsSince(id, sinceIso, ['growth_profile_generated']),
    db.countUserMemorySince(id, sinceIso),
  ]);

  const shouldRun = eventCount >= cfg.eventThreshold || memoryCount >= cfg.memoryThreshold;
  if (!shouldRun) {
    return {
      skipped: true,
      reason: 'below_threshold',
      eventCount,
      memoryCount,
      thresholds: cfg,
    };
  }

  regenerating.add(id);
  setImmediate(() => {
    const growth = require('./member-ai-growth');
    growth.generateGrowthProfile(id, { auto: true })
      .then((result) => {
        if (result.ok) {
          console.info(
            `[ai-growth-auto] regenerated member=${id} v${result.version} events=${eventCount} memories=${memoryCount}`
          );
        } else {
          console.warn(`[ai-growth-auto] failed member=${id}:`, result.error);
        }
      })
      .catch((err) => {
        console.warn(`[ai-growth-auto] error member=${id}:`, err.message);
      })
      .finally(() => {
        regenerating.delete(id);
      });
  });

  return {
    scheduled: true,
    memberId: id,
    eventCount,
    memoryCount,
    thresholds: cfg,
  };
}

module.exports = {
  isAutoGrowthEnabled,
  getAutoGrowthConfig,
  maybeAutoRegenerateGrowth,
};
