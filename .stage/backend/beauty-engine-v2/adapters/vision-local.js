/**
 * 本地视觉特征提取 — 基于 OpenCV 经典指标（Laplacian 清晰度、直方图曝光等）
 * 通过 photo-verify-local 解码与人脸区域分析，不直接输出颜值分。
 */
const { analyzePortraitImage, verifyPortraitPhotoLocal } = require('../../photo-verify-local');
const { clamp100, scale01 } = require('../lib/math');

function lumaAt(pixels, width, x, y) {
  const i = (y * width + x) * 4;
  return 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
}

function laplacianVariance(small, y0r, y1r, x0r, x1r) {
  const { data, width, height } = small;
  const y0 = Math.floor(height * y0r);
  const y1 = Math.floor(height * y1r);
  const x0 = Math.floor(width * x0r);
  const x1 = Math.floor(width * x1r);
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
  return sumSq / n - mean * mean;
}

function symmetryDiff(small) {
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
  return diff / (n || 1);
}

async function extract(buffer, mimeType) {
  const [verify, analysis] = await Promise.all([
    verifyPortraitPhotoLocal(buffer, mimeType),
    analyzePortraitImage(buffer, mimeType),
  ]);

  if (!analysis) {
    return {
      ok: false,
      code: 'DECODE_FAILED',
      error: '无法解析图片',
      portraitOk: false,
      portraitScore: Number(verify?.score) || 0,
    };
  }

  const { small, stats, graphic, upperSkin, faceZoneSkin, width, height, aspect } = analysis;
  const full = stats.full || {};
  const upper = stats.upperCenter || {};
  const center = stats.center || {};

  const faceSharpness = laplacianVariance(small, 0, 0.62, 0.18, 0.82);
  const globalSharpness = laplacianVariance(small, 0, 1, 0, 1);
  const symDiff = symmetryDiff(small);
  const faceAreaRatio = Math.max(upperSkin, faceZoneSkin, upper.skinRatio || 0, center.skinRatio || 0);
  const mp = (width * height) / 1e6;

  const landmarks = {
    faceBox: {
      centerX: 0.5,
      centerY: 0.28 + faceAreaRatio * 0.15,
      widthRatio: Math.min(0.72, faceAreaRatio * 1.8),
      heightRatio: Math.min(0.55, faceAreaRatio * 2.2),
    },
    eyeLineY: 0.32,
    noseLineY: 0.46,
    mouthLineY: 0.56,
    symmetryDiff: symDiff,
  };

  const raw = {
    faceSharpness,
    globalSharpness,
    meanLuma: full.meanLuma || 128,
    lumaStd: full.lumaStd || 0,
    vividRatio: full.vividRatio || 0,
    edgeRatio: graphic.edgeRatio || 0,
    faceAreaRatio,
    aspect,
    megapixels: mp,
    upperSkin,
    faceZoneSkin,
    skinSpread: analysis.skinSpread || 0,
    informativeRegions: analysis.informativeRegions || 0,
    selfieLayout: !!analysis.selfieLayout,
    dominantColorRatio: graphic.dominantColorRatio || 0,
    yellowRatio: graphic.yellowRatio || 0,
    portraitOk: !!verify?.ok,
    portraitScore: Number(verify?.score) || 0,
    portraitReason: verify?.reason || '',
    multipleFaces: false,
    sunglasses: false,
    occlusion: faceAreaRatio < 0.06,
    heavyFilter: (graphic.dominantColorRatio > 0.62 && (graphic.edgeRatio || 0) < 0.06)
      || (full.vividRatio > 0.75),
    overBeauty: full.vividRatio > 0.68 && full.lumaStd < 16,
    lowResolution: mp < 0.25,
    backlit: full.meanLuma < 85 && full.lumaStd < 22,
    profileAngle: Math.abs(upper.skinRatio - (stats.leftPortrait?.skinRatio || 0)) > 0.12
      && Math.abs(upper.skinRatio - (stats.rightPortrait?.skinRatio || 0)) > 0.12,
  };

  raw.frontalScore = clamp100(
    (1 - scale01(symDiff, 8, 72)) * 45
    + scale01(faceAreaRatio, 0.08, 0.28) * 35
    + (raw.profileAngle ? 0 : 20)
  );

  const nonSkinRatio = stats.full?.nonSkinRatio || 0;
  const backgroundClutter = scale01(nonSkinRatio, 0.48, 0.72);
  const faceProminence = scale01(faceAreaRatio, 0.12, 0.42);
  const beautyFilterSuspect = (
    (full.vividRatio > 0.62 && full.lumaStd < 22)
    || (upperSkin > 0.22 && analysis.skinSpread < 0.055 && faceSharpness < 200)
    || raw.overBeauty
  );
  const indoorClutter = backgroundClutter > 0.45 && analysis.informativeRegions >= 5 && faceAreaRatio < 0.35;

  raw.symmetryDiff = symDiff;
  raw.nonSkinRatio = nonSkinRatio;
  raw.backgroundClutter = backgroundClutter;
  raw.faceProminence = faceProminence;
  raw.beautyFilterSuspect = beautyFilterSuspect;
  raw.skinSpread = analysis.skinSpread || 0;
  raw.indoorClutter = indoorClutter;
  raw.centerSkinRatio = center.skinRatio || 0;

  return {
    ok: !!verify?.ok,
    provider: 'opencv-local',
    analysis,
    landmarks,
    raw,
    portraitOk: raw.portraitOk,
    portraitScore: raw.portraitScore,
    portraitReason: raw.portraitReason,
    error: verify?.ok ? null : (verify?.reason || '未检测到清晰正脸'),
    code: verify?.ok ? null : 'NO_CLEAR_FACE',
  };
}

module.exports = { extract };
