const fs = require('fs');
const path = require('path');

const DEFAULT_WEIGHTS = require('./weights.json');

function envBool(name, defaultValue = true) {
  const raw = process.env[name];
  if (raw == null || raw === '') return defaultValue;
  const v = String(raw).trim().toLowerCase();
  return v === 'true' || v === '1' || v === 'yes';
}

function isEnabled() {
  return envBool('BEAUTY_ENGINE_V2_ENABLED', true);
}

function getVersion() {
  return String(process.env.BEAUTY_ENGINE_VERSION || DEFAULT_WEIGHTS.version || 'beauty-engine-v2.0.0');
}

function getVisionProvider() {
  return String(process.env.BEAUTY_VISION_PROVIDER || 'local').trim().toLowerCase();
}

function getVisionSidecarUrl() {
  return String(process.env.BEAUTY_VISION_URL || process.env.FACE_RANK_URL || '').replace(/\/$/, '');
}

function normalizeWeights(raw, keys) {
  const merged = { ...raw };
  const picked = {};
  let sum = 0;
  for (const key of keys) {
    const n = Number(merged[key]);
    if (!Number.isFinite(n) || n < 0) continue;
    picked[key] = n;
    sum += n;
  }
  if (sum <= 0) return { ...raw };
  const out = {};
  for (const key of keys) {
    out[key] = (picked[key] || 0) / sum;
  }
  return out;
}

let cached = null;

function loadConfig() {
  if (cached) return cached;
  let base = { ...DEFAULT_WEIGHTS };
  const jsonPath = process.env.BEAUTY_ENGINE_WEIGHTS_PATH
    || path.join(__dirname, 'weights.json');
  try {
    if (fs.existsSync(jsonPath)) {
      base = { ...base, ...JSON.parse(fs.readFileSync(jsonPath, 'utf8')) };
    }
  } catch (_) {}

  const envJson = String(process.env.BEAUTY_ENGINE_WEIGHTS_JSON || '').trim();
  if (envJson) {
    try {
      base = { ...base, ...JSON.parse(envJson) };
    } catch (_) {}
  }

  base.beautyFusion = normalizeWeights(
    base.beautyFusion || DEFAULT_WEIGHTS.beautyFusion,
    Object.keys(DEFAULT_WEIGHTS.beautyFusion)
  );
  base.photoQualitySub = normalizeWeights(
    base.photoQualitySub || DEFAULT_WEIGHTS.photoQualitySub,
    Object.keys(DEFAULT_WEIGHTS.photoQualitySub)
  );
  cached = base;
  return cached;
}

function reloadConfig() {
  cached = null;
  return loadConfig();
}

module.exports = {
  isEnabled,
  getVersion,
  getVisionProvider,
  getVisionSidecarUrl,
  loadConfig,
  reloadConfig,
  DEFAULT_WEIGHTS,
};
