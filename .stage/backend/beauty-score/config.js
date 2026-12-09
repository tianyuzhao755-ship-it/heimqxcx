/**
 * AI 综合颜值评分 — 权重与开关（集中配置，便于调参）
 *
 * 环境变量：
 *   BEAUTY_SCORE_ENABLED          默认 true
 *   BEAUTY_SCORE_WEIGHTS_JSON     自定义权重 JSON，键名见 DEFAULT_WEIGHTS
 *   BEAUTY_SCORE_PROVIDER         视觉适配层标识（默认 beauty-score-v1）
 */

const DEFAULT_WEIGHTS = {
  facialHarmony: 0.15,
  symmetry: 0.12,
  facialProportion: 0.13,
  skinQuality: 0.14,
  expression: 0.10,
  friendliness: 0.10,
  hairstyle: 0.08,
  photoQuality: 0.18,
};

const DIMENSION_KEYS = Object.keys(DEFAULT_WEIGHTS);

function envBool(name, defaultValue = true) {
  const raw = process.env[name];
  if (raw == null || raw === '') return defaultValue;
  const v = String(raw).trim().toLowerCase();
  return v === 'true' || v === '1' || v === 'yes';
}

function isEnabled() {
  return envBool('BEAUTY_SCORE_ENABLED', true);
}

function getProvider() {
  return String(process.env.BEAUTY_SCORE_PROVIDER || 'beauty-score-v1').trim() || 'beauty-score-v1';
}

function normalizeWeights(raw) {
  const merged = { ...DEFAULT_WEIGHTS, ...(raw || {}) };
  const picked = {};
  let sum = 0;
  for (const key of DIMENSION_KEYS) {
    const n = Number(merged[key]);
    if (!Number.isFinite(n) || n < 0) continue;
    picked[key] = n;
    sum += n;
  }
  if (sum <= 0) return { ...DEFAULT_WEIGHTS };
  const out = {};
  for (const key of DIMENSION_KEYS) {
    out[key] = picked[key] / sum;
  }
  return out;
}

let cachedWeights = null;

function getWeights() {
  if (cachedWeights) return cachedWeights;
  const json = String(process.env.BEAUTY_SCORE_WEIGHTS_JSON || '').trim();
  if (json) {
    try {
      cachedWeights = normalizeWeights(JSON.parse(json));
      return cachedWeights;
    } catch (_) {
      cachedWeights = normalizeWeights();
      return cachedWeights;
    }
  }
  cachedWeights = normalizeWeights();
  return cachedWeights;
}

function reloadWeights() {
  cachedWeights = null;
  return getWeights();
}

module.exports = {
  DEFAULT_WEIGHTS,
  DIMENSION_KEYS,
  isEnabled,
  getProvider,
  getWeights,
  reloadWeights,
  normalizeWeights,
};
