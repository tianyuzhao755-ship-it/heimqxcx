const { clamp100, scale01, weightedSum } = require('../lib/math');
const config = require('../config');

function analyzePhotoQuality(raw, landmarks) {
  const sharp = scale01(raw.faceSharpness, 80, 520);
  const lighting = scale01(raw.lumaStd, 14, 48) * 0.6
    + (1 - Math.abs(raw.meanLuma - 128) / 128) * 0.4;
  const exposure = 1 - Math.min(1, Math.abs(raw.meanLuma - 125) / 110);
  const contrast = scale01(raw.lumaStd, 12, 55);
  const faceSize = scale01(raw.faceAreaRatio, 0.10, 0.38);
  const frontal = scale01(raw.frontalScore, 40, 88);
  const resolution = raw.megapixels >= 1.2 ? 1 : raw.megapixels >= 0.5 ? 0.8 : raw.megapixels >= 0.25 ? 0.55 : 0.3;
  const composition = scale01(raw.faceProminence ?? raw.faceAreaRatio, 0.15, 0.42);
  const backgroundClean = 1 - scale01(raw.backgroundClutter ?? raw.nonSkinRatio ?? 0, 0.45, 0.72);

  const sub = {
    sharpness: clamp100(sharp * 100),
    lighting: clamp100(lighting * 100),
    exposure: clamp100(exposure * 100),
    contrast: clamp100(contrast * 100),
    faceSize: clamp100(faceSize * 100),
    frontal: clamp100(frontal * 100),
    resolution: clamp100(resolution * 100),
    composition: clamp100(composition * 100),
    backgroundClean: clamp100(backgroundClean * 100),
    blur: clamp100((1 - sharp) * 100),
    whiteBalance: clamp100((1 - Math.min(1, raw.yellowRatio * 1.4)) * 100),
    multiFace: raw.multipleFaces ? 0 : 100,
    occlusion: raw.occlusion ? 35 : 92,
    sunglasses: raw.sunglasses ? 25 : 95,
    heavyFilter: raw.heavyFilter ? 30 : (raw.beautyFilterSuspect ? 48 : 90),
    overBeauty: raw.overBeauty ? 40 : (raw.beautyFilterSuspect ? 52 : 88),
    lowPixel: raw.lowResolution ? 35 : 90,
    backlit: raw.backlit ? 38 : 88,
    profile: raw.profileAngle ? 45 : 90,
    indoorClutter: raw.indoorClutter ? 42 : 88,
  };

  const weights = config.loadConfig().photoQualitySub;
  let score = weightedSum({
    sharpness: sub.sharpness,
    lighting: sub.lighting,
    exposure: sub.exposure,
    contrast: sub.contrast,
    faceSize: sub.faceSize,
    frontal: sub.frontal,
    resolution: sub.resolution,
    composition: sub.composition,
    backgroundClean: sub.backgroundClean,
  }, weights);

  if (raw.indoorClutter) score -= 12;
  if ((raw.faceAreaRatio || 0) < 0.20) score -= 10;
  if (raw.beautyFilterSuspect) score -= 6;

  return { score: clamp100(score), sub };
}

module.exports = { analyzePhotoQuality };
