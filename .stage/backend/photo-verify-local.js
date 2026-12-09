const jpeg = require('jpeg-js');
const { PNG } = require('pngjs');

const MIN_WIDTH = 360;
const MIN_HEIGHT = 360;
const MIN_SKIN_RATIO = 0.088;
const MIN_FACE_ZONE_SKIN = 0.082;
const MIN_FULL_BODY_SKIN_RATIO = 0.038;
const MIN_LUMA_STDDEV = 12;
const PASS_SCORE = 72;
const MAX_FULL_SKIN_RATIO = 0.72;
const MIN_NON_SKIN_RATIO = 0.09;
const MIN_REGION_SKIN_SPREAD = 0.032;
const MIN_FACE_CONCENTRATION = 1.18;
const MAX_GREEN_DOMINANCE = 0.34;
const MAX_BLUE_DOMINANCE = 0.30;
const MAX_YELLOW_DOMINANCE = 0.52;
const MAX_FLAT_DOMINANT_COLOR = 0.72;
const MIN_PHOTO_EDGE_RATIO = 0.045;

function colorDominanceStats(pixels) {
  let green = 0;
  let blue = 0;
  let n = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];
    n += 1;
    if (g > r * 1.06 && g > b * 1.04 && g > 48) green += 1;
    if (b > r * 1.05 && b >= g * 0.92 && b > 52) blue += 1;
  }
  return { greenRatio: green / (n || 1), blueRatio: blue / (n || 1) };
}

function flatGraphicStats(pixels, width, height) {
  const buckets = new Map();
  let yellow = 0;
  let n = 0;
  let edges = 0;
  const step = 2;
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const i = (y * width + x) * 4;
      const r = pixels[i];
      const g = pixels[i + 1];
      const b = pixels[i + 2];
      n += 1;
      if (r > 175 && g > 145 && b < 130 && r > g * 0.95) yellow += 1;
      const key = `${r >> 4},${g >> 4},${b >> 4}`;
      buckets.set(key, (buckets.get(key) || 0) + 1);
      if (x + step < width) {
        const j = (y * width + x + step) * 4;
        const diff = Math.abs(r - pixels[j])
          + Math.abs(g - pixels[j + 1])
          + Math.abs(b - pixels[j + 2]);
        if (diff > 35) edges += 1;
      }
      if (y + step < height) {
        const j = ((y + step) * width + x) * 4;
        const diff = Math.abs(r - pixels[j])
          + Math.abs(g - pixels[j + 1])
          + Math.abs(b - pixels[j + 2]);
        if (diff > 35) edges += 1;
      }
    }
  }
  const sorted = [...buckets.values()].sort((a, b) => b - a);
  const dominantColorRatio = (sorted[0] || 0) / (n || 1);
  const top3ColorRatio = sorted.slice(0, 3).reduce((s, v) => s + v, 0) / (n || 1);
  return {
    yellowRatio: yellow / (n || 1),
    edgeRatio: edges / (Math.max(1, n * 2)),
    dominantColorRatio,
    top3ColorRatio,
    paletteBuckets: buckets.size,
  };
}

function looksLikeIllustration(graphic, stats, upperSkin) {
  if (graphic.yellowRatio > MAX_YELLOW_DOMINANCE && graphic.dominantColorRatio > 0.55) {
    return '照片更像插画、海报或 Logo，请上传本人真实生活照。';
  }
  if (graphic.dominantColorRatio > MAX_FLAT_DOMINANT_COLOR && graphic.edgeRatio < MIN_PHOTO_EDGE_RATIO) {
    return '照片背景过于单一，更像设计图或截图，请上传本人真实生活照。';
  }
  if (graphic.top3ColorRatio > 0.78
    && graphic.dominantColorRatio > 0.55
    && graphic.edgeRatio < 0.07
    && upperSkin < 0.16) {
    return '照片色彩过于扁平，更像卡通或设计图，请上传本人真实生活照。';
  }
  if (stats.full.vividRatio > 0.68
    && graphic.edgeRatio < 0.07
    && graphic.dominantColorRatio > 0.50
    && graphic.yellowRatio > 0.40) {
    return '未识别到真实人像照片，请上传本人正面、半身或全身生活照。';
  }
  return '';
}

function bestSkinRegion(stats) {
  const keys = ['upperCenter', 'center', 'leftPortrait', 'rightPortrait', 'lowerBody', 'full'];
  return keys.reduce(
    (best, key) => (stats[key].skinRatio > best.ratio ? { key, ratio: stats[key].skinRatio } : best),
    { key: 'full', ratio: 0 },
  );
}

function upperPortraitSkin(stats) {
  return Math.max(
    stats.upperCenter.skinRatio,
    stats.leftPortrait.skinRatio,
    stats.rightPortrait.skinRatio,
    stats.center.skinRatio * 0.92,
  );
}

function isSelfieLayout(stats) {
  return stats.upperCenter.skinRatio < MIN_FACE_ZONE_SKIN * 0.35
    && stats.lowerBody.skinRatio >= MIN_FACE_ZONE_SKIN
    && stats.lowerBody.skinRatio >= stats.upperCenter.skinRatio * 4;
}

function portraitFaceSkin(stats) {
  const upper = upperPortraitSkin(stats);
  if (isSelfieLayout(stats)) {
    return Math.max(upper, stats.lowerBody.skinRatio);
  }
  return upper;
}

function primaryFaceZoneSkin(stats) {
  if (isSelfieLayout(stats)) {
    return stats.lowerBody.skinRatio;
  }
  return Math.max(stats.upperCenter.skinRatio, stats.center.skinRatio * 0.85);
}

function isInvalidFacePeak(facePeak, stats, graphic) {
  if (facePeak.key === 'full') {
    return portraitFaceSkin(stats) < MIN_SKIN_RATIO || graphic.dominantColorRatio > 0.55;
  }
  if (facePeak.key === 'lowerBody') {
    if (isSelfieLayout(stats) && graphic.edgeRatio >= MIN_PHOTO_EDGE_RATIO) return false;
    if (portraitFaceSkin(stats) >= MIN_SKIN_RATIO && graphic.edgeRatio >= MIN_PHOTO_EDGE_RATIO) {
      return false;
    }
    return true;
  }
  return false;
}

function isSkinLike(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  // 米白纸张、证件底色 — 不是肤色
  if (y > 168 && delta < 38 && r > 155 && g > 145 && b > 125) return false;
  if (y > 185 && delta < 45) return false;
  return r > 82 && g > 32 && b > 18
    && r >= g * 0.92
    && r > b * 1.08
    && delta > 18
    && delta < 95
    && r < 248 && g < 242 && b < 235;
}

function looksLikeDocument(stats, graphic, informativeRegions, bestDetail, upperSkin) {
  if (stats.full.skinRatio > 0.48 && stats.full.lumaStd < 42 && stats.full.nonSkinRatio < 0.20) {
    return '照片更像证件、文档或扫描件，请上传本人真实生活照。';
  }
  if (stats.center.skinRatio > 0.62 && bestDetail < 42 && informativeRegions <= 1) {
    return '照片更像证件、文档或扫描件，请上传本人真实生活照。';
  }
  if (informativeRegions === 0 && stats.full.skinRatio > 0.30 && graphic.top3ColorRatio > 0.55) {
    return '照片缺少真人生活照的光影层次，更像证件、海报或扫描件，请换一张本人生活照。';
  }
  if (graphic.top3ColorRatio > 0.60 && stats.full.lumaStd < 45 && upperSkin > 0.50) {
    return '照片更像证件、文档或扫描件，请上传本人真实生活照。';
  }
  if (informativeRegions === 0 && graphic.top3ColorRatio > 0.55 && stats.full.lumaStd < 48 && stats.full.meanLuma > 115) {
    return '照片更像证件、文档或扫描件，请上传本人真实生活照。';
  }
  if (stats.full.vividRatio > 0.55 && stats.full.lumaStd < 40 && stats.full.meanLuma > 150 && upperSkin > 0.45) {
    return '照片更像扫描件或文档截图，请上传本人真实生活照。';
  }
  return '';
}

function lumaStats(pixels) {
  const vals = [];
  let skin = 0;
  let midTone = 0;
  let vivid = 0;
  let dark = 0;
  let nonSkin = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    vals.push(y);
    if (isSkinLike(r, g, b)) skin += 1;
    else if (y >= 42 && y <= 232) nonSkin += 1;
    if (y >= 28 && y <= 235) midTone += 1;
    if (Math.max(r, g, b) - Math.min(r, g, b) >= 20) vivid += 1;
    if (y < 45) dark += 1;
  }
  const n = vals.length || 1;
  const mean = vals.reduce((s, v) => s + v, 0) / n;
  const variance = vals.reduce((s, v) => s + (v - mean) ** 2, 0) / n;
  return {
    skinRatio: skin / n,
    nonSkinRatio: nonSkin / n,
    lumaStd: Math.sqrt(variance),
    midToneRatio: midTone / n,
    vividRatio: vivid / n,
    darkRatio: dark / n,
    meanLuma: mean,
  };
}

function decodeToPixels(buffer, mimeType) {
  const mime = String(mimeType || '').toLowerCase();
  if (mime.includes('png')) {
    const png = PNG.sync.read(buffer);
    return { width: png.width, height: png.height, data: png.data };
  }
  if (mime.includes('webp')) {
    throw new Error('WEBP_DECODE_NOT_AVAILABLE');
  }

  const decoded = jpeg.decode(buffer, { useTArray: true, maxMemoryUsageInMB: 64 });
  const data = Buffer.from(decoded.data);
  const rgbaBytes = decoded.width * decoded.height * 4;
  if (data.length >= rgbaBytes) {
    return { width: decoded.width, height: decoded.height, data: data.subarray(0, rgbaBytes) };
  }
  const out = Buffer.alloc(decoded.width * decoded.height * 4);
  for (let i = 0, j = 0; i < data.length; i += 3, j += 4) {
    out[j] = data[i];
    out[j + 1] = data[i + 1];
    out[j + 2] = data[i + 2];
    out[j + 3] = 255;
  }
  return { width: decoded.width, height: decoded.height, data: out };
}

function sampleRegion(pixels, width, height, rx, ry, rw, rh) {
  const x0 = Math.max(0, Math.floor(width * rx));
  const y0 = Math.max(0, Math.floor(height * ry));
  const sw = Math.max(8, Math.min(width - x0, Math.floor(width * rw)));
  const sh = Math.max(8, Math.min(height - y0, Math.floor(height * rh)));
  const out = Buffer.alloc(sw * sh * 4);
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const sx = x0 + x;
      const sy = y0 + y;
      const si = (sy * width + sx) * 4;
      const di = (y * sw + x) * 4;
      out[di] = pixels[si];
      out[di + 1] = pixels[si + 1];
      out[di + 2] = pixels[si + 2];
      out[di + 3] = 255;
    }
  }
  return { data: out, width: sw, height: sh };
}

function downscaleNearest(pixels, width, height, maxSide) {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const nw = Math.max(8, Math.round(width * scale));
  const nh = Math.max(8, Math.round(height * scale));
  const out = Buffer.alloc(nw * nh * 4);
  for (let y = 0; y < nh; y++) {
    for (let x = 0; x < nw; x++) {
      const sx = Math.min(width - 1, Math.floor((x / nw) * width));
      const sy = Math.min(height - 1, Math.floor((y / nh) * height));
      const si = (sy * width + sx) * 4;
      const di = (y * nw + x) * 4;
      out[di] = pixels[si];
      out[di + 1] = pixels[si + 1];
      out[di + 2] = pixels[si + 2];
      out[di + 3] = 255;
    }
  }
  return { data: out, width: nw, height: nh };
}

function analyzeRegions(pixels, width, height) {
  const regions = {
    full: sampleRegion(pixels, width, height, 0, 0, 1, 1),
    center: sampleRegion(pixels, width, height, 0.16, 0.08, 0.68, 0.84),
    upperCenter: sampleRegion(pixels, width, height, 0.18, 0.08, 0.64, 0.42),
    leftPortrait: sampleRegion(pixels, width, height, 0.02, 0.15, 0.58, 0.68),
    rightPortrait: sampleRegion(pixels, width, height, 0.4, 0.15, 0.58, 0.68),
    lowerBody: sampleRegion(pixels, width, height, 0.16, 0.45, 0.68, 0.45),
  };
  const stats = Object.fromEntries(Object.entries(regions).map(([key, r]) => [key, lumaStats(r.data)]));
  const bestSkin = Math.max(
    stats.center.skinRatio,
    stats.upperCenter.skinRatio,
    stats.leftPortrait.skinRatio,
    stats.rightPortrait.skinRatio,
    stats.lowerBody.skinRatio * (isSelfieLayout(stats) ? 1 : 0),
  );
  const bestDetail = Math.max(
    stats.center.lumaStd,
    stats.upperCenter.lumaStd,
    stats.leftPortrait.lumaStd,
    stats.rightPortrait.lumaStd,
    stats.lowerBody.lumaStd,
  );
  const informativeRegions = Object.values(stats).filter((s) =>
    s.lumaStd >= MIN_LUMA_STDDEV
    && s.midToneRatio >= 0.38
    && s.vividRatio >= 0.14
  ).length;
  return { stats, bestSkin, bestDetail, informativeRegions };
}

function regionSkinSpread(stats) {
  const values = [
    stats.center.skinRatio,
    stats.upperCenter.skinRatio,
    stats.leftPortrait.skinRatio,
    stats.rightPortrait.skinRatio,
    stats.lowerBody.skinRatio,
    stats.full.skinRatio,
  ];
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  const variance = values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

function hasPortraitStructure(stats, aspect) {
  if (isSelfieLayout(stats)) {
    return stats.lowerBody.skinRatio >= MIN_FACE_ZONE_SKIN
      && Math.max(stats.leftPortrait.skinRatio, stats.rightPortrait.skinRatio) >= MIN_FULL_BODY_SKIN_RATIO
      && stats.full.nonSkinRatio >= MIN_NON_SKIN_RATIO * 0.85;
  }

  const upperSkin = upperPortraitSkin(stats);
  const lowerSkin = stats.lowerBody.skinRatio;
  const isPortraitAspect = aspect >= 0.45 && aspect <= 1.45;
  const faceConcentration = upperSkin / (stats.full.skinRatio + 0.001);

  if (upperSkin < MIN_FACE_ZONE_SKIN && stats.center.skinRatio < MIN_FACE_ZONE_SKIN * 1.05) {
    return false;
  }
  if (faceConcentration < MIN_FACE_CONCENTRATION && upperSkin < MIN_SKIN_RATIO * 1.05) {
    return false;
  }
  if (upperSkin < lowerSkin * 0.78 && upperSkin < MIN_SKIN_RATIO) {
    return false;
  }
  if (isPortraitAspect && upperSkin >= MIN_SKIN_RATIO && upperSkin >= lowerSkin * 0.78) {
    return true;
  }
  if (upperSkin >= MIN_FACE_ZONE_SKIN && stats.center.skinRatio >= MIN_FULL_BODY_SKIN_RATIO) {
    return true;
  }
  if (stats.full.nonSkinRatio >= MIN_NON_SKIN_RATIO
    && stats.center.skinRatio >= MIN_SKIN_RATIO
    && stats.upperCenter.skinRatio >= MIN_FACE_ZONE_SKIN * 0.92) {
    return true;
  }
  return false;
}

async function verifyPortraitPhotoLocal(buffer, mimeType) {
  let decoded;
  try {
    decoded = decodeToPixels(buffer, mimeType);
  } catch (e) {
    return {
      ok: false,
      score: 18,
      reason: '照片编码暂时无法识别。请在登记页重新选择照片，系统会自动优化为标准 JPG 后再上传。',
      provider: 'local',
      code: 'IMAGE_DECODE_FAILED',
    };
  }

  const { width, height, data } = decoded;
  if (width < MIN_WIDTH || height < MIN_HEIGHT) {
    return {
      ok: false,
      score: 25,
      reason: `照片尺寸偏小（${width}x${height}），请上传至少 ${MIN_WIDTH}x${MIN_HEIGHT} 像素的清晰本人生活照。`,
      provider: 'local',
    };
  }

  const aspect = width / height;
  if (aspect < 0.42 || aspect > 2.35) {
    return {
      ok: false,
      score: 30,
      reason: '照片构图不太适合资料照。请上传本人正面、半身或全身生活照，人物保持清晰完整。',
      provider: 'local',
    };
  }

  const small = downscaleNearest(data, width, height, 160);
  const analysis = analyzeRegions(small.data, small.width, small.height);
  const { stats, bestSkin, bestDetail, informativeRegions } = analysis;
  const skinSpread = regionSkinSpread(stats);
  const isPortraitAspect = aspect >= 0.45 && aspect <= 1.45;
  const upperSkin = portraitFaceSkin(stats);
  const faceZoneSkin = primaryFaceZoneSkin(stats);
  const facePeak = bestSkinRegion(stats);
  const colorDominance = colorDominanceStats(small.data);
  const graphic = flatGraphicStats(small.data, small.width, small.height);
  const illustrationReason = looksLikeIllustration(graphic, stats, upperSkin);
  const documentReason = looksLikeDocument(stats, graphic, informativeRegions, bestDetail, upperSkin);
  const baseDetails = {
    width,
    height,
    aspect,
    bestSkin,
    bestDetail,
    informativeRegions,
    skinSpread,
    upperSkin,
    faceZoneSkin,
    selfieLayout: isSelfieLayout(stats),
    facePeak: facePeak.key,
    colorDominance,
    graphic,
    stats,
  };

  if (documentReason) {
    return {
      ok: false,
      score: 32,
      reason: documentReason,
      provider: 'local',
      details: baseDetails,
    };
  }

  if (illustrationReason) {
    return {
      ok: false,
      score: 33,
      reason: illustrationReason,
      provider: 'local',
      details: baseDetails,
    };
  }

  if (colorDominance.greenRatio > MAX_GREEN_DOMINANCE && upperSkin < MIN_SKIN_RATIO) {
    return {
      ok: false,
      score: 34,
      reason: '照片更像风景或植物场景，请上传本人正面、半身或全身生活照。',
      provider: 'local',
      details: baseDetails,
    };
  }

  if (colorDominance.blueRatio > MAX_BLUE_DOMINANCE && upperSkin < MIN_SKIN_RATIO) {
    return {
      ok: false,
      score: 35,
      reason: '照片更像天空、水面或冷色背景，请上传人物清晰的本人生活照。',
      provider: 'local',
      details: baseDetails,
    };
  }

  if (isInvalidFacePeak(facePeak, stats, graphic)) {
    return {
      ok: false,
      score: 37,
      reason: '未识别到清晰的人脸或上半身区域，请换一张本人正面、半身或全身生活照。',
      provider: 'local',
      details: baseDetails,
    };
  }

  if (stats.full.skinRatio > MAX_FULL_SKIN_RATIO) {
    return {
      ok: false,
      score: 36,
      reason: '未识别到清晰的人物与背景层次，请上传本人正面、半身或全身生活照，避免纯色图、截图或非人物照片。',
      provider: 'local',
      details: baseDetails,
    };
  }

  if (stats.full.nonSkinRatio < MIN_NON_SKIN_RATIO && bestSkin >= MIN_FULL_BODY_SKIN_RATIO) {
    return {
      ok: false,
      score: 38,
      reason: '照片里缺少背景、衣物或发型等真实生活场景细节，请换一张本人清晰生活照。',
      provider: 'local',
      details: baseDetails,
    };
  }

  if (skinSpread < MIN_REGION_SKIN_SPREAD && bestSkin >= 0.36) {
    return {
      ok: false,
      score: 40,
      reason: '未识别到清晰的人物轮廓，请换一张本人正面、半身或全身生活照，避免风景、物品或纹理图。',
      provider: 'local',
      details: baseDetails,
    };
  }

  if (upperSkin / (stats.full.skinRatio + 0.001) < MIN_FACE_CONCENTRATION && upperSkin < MIN_SKIN_RATIO) {
    return {
      ok: false,
      score: 41,
      reason: '照片里没有集中出现清晰人脸或上半身，请换一张人物更突出的本人生活照。',
      provider: 'local',
      details: baseDetails,
    };
  }

  if (!hasPortraitStructure(stats, aspect)) {
    return {
      ok: false,
      score: 42,
      reason: '照片里可识别的人像信息太少，可能人物太远、脸部太小，或画面更像风景/物品/截图。',
      provider: 'local',
      details: baseDetails,
    };
  }

  let score = 34;
  score += Math.min(32, Math.round(bestSkin * 360));
  score += Math.min(24, Math.round(bestDetail * 1.25));
  score += Math.min(12, informativeRegions * 3);
  if (skinSpread >= 0.06) score += 4;
  if (stats.full.nonSkinRatio >= 0.12) score += 4;
  if (width >= 720 && height >= 720) score += 6;
  if (isPortraitAspect) score += 5;
  if (stats.full.darkRatio > 0.55 && bestSkin < MIN_SKIN_RATIO * 0.8) score -= 8;
  score = Math.max(0, Math.min(100, score));

  const closePortraitOk = score >= PASS_SCORE
    && bestSkin >= MIN_SKIN_RATIO
    && upperSkin >= MIN_FACE_ZONE_SKIN
    && faceZoneSkin >= MIN_FACE_ZONE_SKIN * 0.88
    && bestDetail >= MIN_LUMA_STDDEV
    && graphic.edgeRatio >= MIN_PHOTO_EDGE_RATIO
    && graphic.dominantColorRatio < 0.62;
  const fullBodyOk = score >= PASS_SCORE - 2
    && isPortraitAspect
    && upperSkin >= MIN_FULL_BODY_SKIN_RATIO * 1.6
    && faceZoneSkin >= MIN_FACE_ZONE_SKIN * 0.88
    && informativeRegions >= 4
    && stats.center.midToneRatio >= 0.38
    && stats.full.nonSkinRatio >= MIN_NON_SKIN_RATIO;
  const darkPortraitOk = score >= PASS_SCORE - 1
    && upperSkin >= MIN_SKIN_RATIO * 0.92
    && faceZoneSkin >= MIN_FACE_ZONE_SKIN * 0.88
    && bestDetail >= MIN_LUMA_STDDEV * 1.25
    && informativeRegions >= 4
    && stats.full.nonSkinRatio >= MIN_NON_SKIN_RATIO;

  if (!closePortraitOk && !fullBodyOk && !darkPortraitOk) {
    let reason = '这张照片里的人物不够清楚，请换一张本人生活照；正面、半身或全身照都可以，但人物要完整清晰。';
    if (bestSkin < MIN_FULL_BODY_SKIN_RATIO) {
      reason = '照片里可识别的人像信息太少，可能人物太远、脸部太小、遮挡较多或画面更像风景/截图。';
    } else if (bestDetail < MIN_LUMA_STDDEV * 0.85) {
      reason = '照片整体偏暗、偏糊或细节太少，请换一张光线自然、人物轮廓和脸部更清楚的本人生活照。';
    }
    return {
      ok: false,
      score,
      reason,
      provider: 'local',
      details: { ...baseDetails, score },
    };
  }

  return {
    ok: true,
    score,
    reason: '照片通过真人生活照校验',
    provider: 'local',
    details: {
      ...baseDetails,
      acceptedAs: closePortraitOk ? 'portrait' : fullBodyOk ? 'full-body' : 'dark-portrait',
    },
  };
}

/** 解码并分析人像区域特征（供本地颜值打分使用） */
async function analyzePortraitImage(buffer, mimeType) {
  const decoded = decodeToPixels(buffer, mimeType);
  if (!decoded) return null;
  const { width, height, data } = decoded;
  const small = downscaleNearest(data, width, height, 160);
  const analysis = analyzeRegions(small.data, small.width, small.height);
  const graphic = flatGraphicStats(small.data, small.width, small.height);
  const colorDominance = colorDominanceStats(small.data);
  const { stats, bestSkin, bestDetail, informativeRegions } = analysis;
  return {
    width,
    height,
    aspect: width / height,
    small: { data: small.data, width: small.width, height: small.height },
    stats,
    bestSkin,
    bestDetail,
    informativeRegions,
    skinSpread: regionSkinSpread(stats),
    upperSkin: portraitFaceSkin(stats),
    faceZoneSkin: primaryFaceZoneSkin(stats),
    graphic,
    colorDominance,
    selfieLayout: isSelfieLayout(stats),
  };
}

module.exports = {
  verifyPortraitPhotoLocal,
  analyzePortraitImage,
  PASS_SCORE,
};
