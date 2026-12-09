/**
 * 颜值分数（0–100）
 *
 * 优先级（由高到低）：
 * 1. FACE_RANK_URL — 本地 face_rank CNN 侧车（约 35–76）
 * 2. 云端颜值 API — 百度 face.beauty / 腾讯云 DetectFaceAttributes Beauty（0–100，推荐）
 * 3. 本地启发式 — 清晰度/对称/构图等，校准后常见 35–72
 */
const { verifyPortraitPhotoLocal, analyzePortraitImage } = require('./photo-verify-local');
const faceRankClient = require('./face-rank-client');
const { getConfig } = require('./face-verify-api');
const { detectBeautyBaidu } = require('./face-verify-baidu');
const { detectBeautyTencent } = require('./face-verify-tencent');

const DISPLAY_MAX = 76;
const DISPLAY_FLOOR = 0;

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

function lumaAt(pixels, width, x, y) {
  const i = (y * width + x) * 4;
  return 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
}

/** Laplacian 方差：面部区域清晰度 */
function faceSharpnessScore(small) {
  const { data, width, height } = small;
  const y0 = 0;
  const y1 = Math.floor(height * 0.62);
  const x0 = Math.floor(width * 0.18);
  const x1 = Math.floor(width * 0.82);
  let sum = 0;
  let sumSq = 0;
  let n = 0;
  for (let y = Math.max(1, y0); y < Math.min(height - 1, y1); y += 1) {
    for (let x = Math.max(1, x0); x < Math.min(width - 1, x1); x += 1) {
      const c = lumaAt(data, width, x, y);
      const lap = 4 * c
        - lumaAt(data, width, x, y - 1)
        - lumaAt(data, width, x, y + 1)
        - lumaAt(data, width, x - 1, y)
        - lumaAt(data, width, x + 1, y);
      sum += lap;
      sumSq += lap * lap;
      n += 1;
    }
  }
  if (!n) return 0;
  const mean = sum / n;
  const variance = sumSq / n - mean * mean;
  return clamp(variance / 420, 0, 1);
}

/** 上半脸左右对称度 */
function faceSymmetryScore(small) {
  const { data, width, height } = small;
  const y1 = Math.floor(height * 0.58);
  const cx = Math.floor(width / 2);
  let diff = 0;
  let n = 0;
  for (let y = 2; y < y1; y += 1) {
    for (let dx = 2; dx < cx - 2; dx += 1) {
      const xl = (y * width + (cx - dx)) * 4;
      const xr = (y * width + (cx + dx)) * 4;
      diff += Math.abs(data[xl] - data[xr])
        + Math.abs(data[xl + 1] - data[xr + 1])
        + Math.abs(data[xl + 2] - data[xr + 2]);
      n += 1;
    }
  }
  const avg = diff / (n || 1);
  return clamp(1 - avg / 72, 0, 1);
}

/** 面部居中与占比 */
function faceCompositionScore(analysis) {
  const { stats, upperSkin, faceZoneSkin, aspect } = analysis;
  const upper = stats.upperCenter?.skinRatio || 0;
  const center = stats.center?.skinRatio || 0;
  const zone = Math.max(upperSkin, faceZoneSkin, upper, center);
  let score = clamp(zone * 2.8, 0, 1);
  if (aspect >= 0.55 && aspect <= 1.35) score += 0.12;
  if (analysis.informativeRegions >= 4) score += 0.08;
  return clamp(score, 0, 1);
}

function lightingQualityScore(analysis) {
  const full = analysis.stats?.full || {};
  const luma = Number(full.meanLuma) || 128;
  const std = Number(full.lumaStd) || 0;
  const vivid = Number(full.vividRatio) || 0;
  let score = 1 - Math.abs(luma - 128) / 128;
  score = clamp(score, 0, 1);
  if (std >= 14 && std <= 52) score += 0.15;
  else if (std < 10) score -= 0.2;
  if (vivid > 0.72) score -= 0.15;
  if (vivid < 0.08 && luma < 90) score -= 0.1;
  return clamp(score, 0, 1);
}

function skinEvennessScore(analysis) {
  const spread = Number(analysis.skinSpread) || 0;
  const upper = Number(analysis.upperSkin) || 0;
  const detail = Number(analysis.bestDetail) || 0;
  let score = clamp(upper * 1.6, 0, 0.55);
  score += clamp(spread * 2.2, 0, 0.25);
  score += clamp(detail / 80, 0, 0.2);
  return clamp(score, 0, 1);
}

function resolutionScore(width, height) {
  const mp = (width * height) / 1e6;
  if (mp >= 1.2) return 1;
  if (mp >= 0.5) return 0.75;
  if (mp >= 0.25) return 0.5;
  return 0.3;
}

/**
 * 将 0–1 综合质量映射为展示分：居中 50 分，上限 76，避免普遍高分
 */
function calibrateDisplayScore(quality, portraitOk) {
  if (!portraitOk) {
    return Math.round(clamp(18 + quality * 22, 12, 38));
  }
  const sig = 1 / (1 + Math.exp(-5.2 * (quality - 0.52)));
  const score = 36 + sig * 40;
  return Math.round(clamp(score, 35, DISPLAY_MAX));
}

function computeBeautyMetrics(analysis, verify) {
  const sharp = faceSharpnessScore(analysis.small);
  const sym = faceSymmetryScore(analysis.small);
  const comp = faceCompositionScore(analysis);
  const light = lightingQualityScore(analysis);
  const skin = skinEvennessScore(analysis);
  const res = resolutionScore(analysis.width, analysis.height);
  const edge = clamp((analysis.graphic?.edgeRatio || 0) * 4.5, 0, 1);

  const quality = (
    sharp * 0.22
    + sym * 0.18
    + comp * 0.24
    + light * 0.16
    + skin * 0.14
    + res * 0.04
    + edge * 0.02
  );

  return {
    sharp,
    sym,
    comp,
    light,
    skin,
    res,
    edge,
    quality,
    portraitScore: verify.score,
    portraitOk: !!verify.ok,
  };
}

async function computeLocalAppearanceFromBuffer(buffer, mimeType) {
  const [verify, analysis] = await Promise.all([
    verifyPortraitPhotoLocal(buffer, mimeType),
    analyzePortraitImage(buffer, mimeType),
  ]);

  if (!analysis) {
    return {
      score: 0,
      portraitOk: false,
      portraitScore: 0,
      provider: 'local',
      details: { reason: 'decode_failed' },
    };
  }

  const metrics = computeBeautyMetrics(analysis, verify);
  let score = calibrateDisplayScore(metrics.quality, verify.ok);

  if (!verify.ok) {
    score = Math.min(score, 38);
    if (metrics.quality < 0.25) score = Math.min(score, 28);
  }

  if (verify.ok && metrics.sharp < 0.12) score = Math.min(score, 58);
  if (verify.ok && metrics.sym < 0.35) score = Math.min(score, 62);

  score = clamp(Math.round(score), DISPLAY_FLOOR, DISPLAY_MAX);

  return {
    score,
    portraitOk: !!verify.ok,
    portraitScore: Number(verify.score) || 0,
    provider: 'local',
    details: { ...metrics, mode: 'local-calibrated' },
  };
}

function cloudAppearanceEnabled() {
  return String(process.env.APPEARANCE_SCORE_USE_CLOUD || 'true').trim().toLowerCase() !== 'false';
}

function resolveCloudProvider(cfg) {
  const explicit = String(process.env.APPEARANCE_SCORE_PROVIDER || '').trim().toLowerCase();
  if (explicit === 'baidu' || explicit === 'tencent') return explicit;
  if (explicit === 'none' || explicit === 'local') return null;
  if (cfg.provider === 'baidu' && cfg.baidu.apiKey && cfg.baidu.secretKey) return 'baidu';
  if (cfg.provider === 'tencent' && cfg.tencent.secretId && cfg.tencent.secretKey) return 'tencent';
  if (cfg.baidu.apiKey && cfg.baidu.secretKey) return 'baidu';
  if (cfg.tencent.secretId && cfg.tencent.secretKey) return 'tencent';
  return null;
}

async function computeCloudAppearanceFromBuffer(buffer, mimeType) {
  if (!cloudAppearanceEnabled()) return null;

  const cfg = getConfig();
  const provider = resolveCloudProvider(cfg);
  if (!provider) return null;

  const opts = {
    timeoutMs: Math.max(3000, parseInt(process.env.APPEARANCE_SCORE_TIMEOUT_MS || process.env.FACE_VERIFY_TIMEOUT_MS || '15000', 10) || 15000),
    ...(provider === 'baidu' ? cfg.baidu : cfg.tencent),
  };

  const result = provider === 'baidu'
    ? await detectBeautyBaidu(buffer, opts)
    : await detectBeautyTencent(buffer, opts);

  if (!result?.ok || !(parseInt(result.score, 10) > 0)) return null;

  const verify = await verifyPortraitPhotoLocal(buffer, mimeType);
  const score = Math.round(Math.min(100, Math.max(0, Number(result.score))));

  return {
    score,
    portraitOk: !!verify.ok,
    portraitScore: Number(verify.score) || 0,
    provider: provider === 'baidu' ? 'baidu_beauty' : 'tencent_beauty',
    details: {
      mode: 'cloud-beauty',
      cloudProvider: provider,
      cloudReason: result.reason,
      ...(result.details || {}),
    },
  };
}

async function computeAppearanceScore(buffer, mimeType) {
  if (faceRankClient.isEnabled()) {
    const fr = await faceRankClient.scoreWithFaceRank(buffer, mimeType);
    if (fr) {
      const verify = await verifyPortraitPhotoLocal(buffer, mimeType);
      return {
        score: fr.display,
        portraitOk: !!verify.ok,
        portraitScore: Number(verify.score) || 0,
        provider: 'face_rank',
        details: {
          mode: 'face_rank-local',
          faceRankRaw: fr.raw,
          faceRankUrl: process.env.FACE_RANK_URL,
        },
      };
    }
  }

  const cloud = await computeCloudAppearanceFromBuffer(buffer, mimeType);
  if (cloud) return cloud;

  return computeLocalAppearanceFromBuffer(buffer, mimeType);
}

/** @deprecated 保留兼容旧测试 */
function computeLocalAppearanceScore(verify) {
  const d = verify.details || {};
  const q = (
    clamp((d.upperSkin || 0) * 2, 0, 1) * 0.4
    + clamp((d.bestDetail || 0) / 60, 0, 1) * 0.35
    + clamp((d.graphic?.edgeRatio || 0) * 3, 0, 1) * 0.25
  );
  return calibrateDisplayScore(q, verify.ok);
}

module.exports = {
  computeAppearanceScore,
  computeLocalAppearanceScore,
  calibrateDisplayScore,
};
