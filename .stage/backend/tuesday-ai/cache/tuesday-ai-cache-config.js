/**
 * 周二匹配 AI 缓存配置（TTL + 版本）
 */

const CACHE_VERSION = 'v2.2.0';

const CACHE_TTL = {
  intelligence: 7 * 24 * 60 * 60 * 1000,
  learning: 7 * 24 * 60 * 60 * 1000,
  consumer_layer: 30 * 24 * 60 * 60 * 1000,
};

const FORCE_REFRESH_TRIGGERS = new Set([
  'admin',
  'admin_regenerate',
  'score_breakdown_change',
  'feedback_change',
]);

function isFlagEnabled(envKey, defaultEnabled = true) {
  const raw = process.env[envKey];
  if (raw == null || raw === '') return defaultEnabled;
  const flag = String(raw).trim().toLowerCase();
  return flag !== 'false' && flag !== '0';
}

function isPairCacheEnabled() {
  return isFlagEnabled('TUESDAY_AI_PAIR_CACHE_ENABLED', true);
}

function isCacheExpired(updatedAt, ttlMs) {
  if (!updatedAt || !ttlMs) return true;
  const ts = new Date(updatedAt).getTime();
  if (!Number.isFinite(ts)) return true;
  return Date.now() - ts > ttlMs;
}

function shouldForceRefresh(trigger) {
  const t = String(trigger || '').trim();
  return FORCE_REFRESH_TRIGGERS.has(t) || t === 'feedback';
}

function isCacheVersionValid(cacheVersion) {
  return String(cacheVersion || '') === CACHE_VERSION;
}

module.exports = {
  CACHE_VERSION,
  CACHE_TTL,
  FORCE_REFRESH_TRIGGERS,
  isPairCacheEnabled,
  isCacheExpired,
  shouldForceRefresh,
  isCacheVersionValid,
};
