/**
 * 八维颜值特征 — 纯确定性像素/区域统计，无随机、无 LLM
 */

function clamp100(n) {
  return Math.round(Math.max(0, Math.min(100, n)));
}

function lumaAt(pixels, width, x, y) {
  const i = (y * width + x) * 4;
  return 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
}

function faceSharpness01(small) {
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
  return Math.max(0, Math.min(1, variance / 420));
}

function faceSymmetry01(small) {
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
  return Math.max(0, Math.min(1, 1 - avg / 72));
}

function faceComposition01(analysis) {
  const { stats, upperSkin, faceZoneSkin, aspect, informativeRegions } = analysis;
  const upper = stats.upperCenter?.skinRatio || 0;
  const center = stats.center?.skinRatio || 0;
  const zone = Math.max(upperSkin, faceZoneSkin, upper, center);
  let score = Math.max(0, Math.min(1, zone * 2.8));
  if (aspect >= 0.55 && aspect <= 1.35) score += 0.12;
  if (informativeRegions >= 4) score += 0.08;
  return Math.max(0, Math.min(1, score));
}

function lightingQuality01(analysis) {
  const full = analysis.stats?.full || {};
  const luma = Number(full.meanLuma) || 128;
  const std = Number(full.lumaStd) || 0;
  const vivid = Number(full.vividRatio) || 0;
  let score = 1 - Math.abs(luma - 128) / 128;
  score = Math.max(0, Math.min(1, score));
  if (std >= 14 && std <= 52) score += 0.15;
  else if (std < 10) score -= 0.2;
  if (vivid > 0.72) score -= 0.15;
  if (vivid < 0.08 && luma < 90) score -= 0.1;
  return Math.max(0, Math.min(1, score));
}

function skinEvenness01(analysis) {
  const spread = Number(analysis.skinSpread) || 0;
  const upper = Number(analysis.upperSkin) || 0;
  const detail = Number(analysis.bestDetail) || 0;
  let score = Math.max(0, Math.min(0.55, upper * 1.6));
  score += Math.max(0, Math.min(0.25, spread * 2.2));
  score += Math.max(0, Math.min(0.2, detail / 80));
  return Math.max(0, Math.min(1, score));
}

function resolution01(width, height) {
  const mp = (width * height) / 1e6;
  if (mp >= 1.2) return 1;
  if (mp >= 0.5) return 0.75;
  if (mp >= 0.25) return 0.5;
  return 0.3;
}

function regionVariance01(small, y0Ratio, y1Ratio, x0Ratio, x1Ratio) {
  const { data, width, height } = small;
  const y0 = Math.floor(height * y0Ratio);
  const y1 = Math.floor(height * y1Ratio);
  const x0 = Math.floor(width * x0Ratio);
  const x1 = Math.floor(width * x1Ratio);
  const vals = [];
  for (let y = y0; y < y1; y += 2) {
    for (let x = x0; x < x1; x += 2) {
      vals.push(lumaAt(data, width, x, y));
    }
  }
  if (vals.length < 4) return 0;
  const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
  const variance = vals.reduce((s, v) => s + (v - mean) ** 2, 0) / vals.length;
  return Math.max(0, Math.min(1, variance / 900));
}

function warmth01(analysis) {
  const full = analysis.stats?.full || {};
  const warm = Number(full.midToneRatio) || 0;
  const luma = Number(full.meanLuma) || 128;
  let score = warm * 0.65;
  if (luma >= 95 && luma <= 175) score += 0.2;
  return Math.max(0, Math.min(1, score));
}

function facialProportionScore(analysis, sym01, comp01) {
  const { aspect, faceZoneSkin, upperSkin, stats } = analysis;
  const idealAspect = 0.82;
  const aspectFit = 1 - Math.min(1, Math.abs(aspect - idealAspect) / 0.45);
  const zoneBalance = Math.min(1, (faceZoneSkin + upperSkin) * 2.2);
  const centerBias = 1 - Math.abs((stats.center?.skinRatio || 0) - (stats.upperCenter?.skinRatio || 0)) * 3;
  const raw = aspectFit * 0.28 + zoneBalance * 0.34 + comp01 * 0.22 + sym01 * 0.16 + Math.max(0, centerBias) * 0.1;
  return clamp100(raw * 100);
}

/**
 * @param {object} analysis — vision-adapter 输出
 * @returns {Record<string, number>} 八维 0–100 整数分
 */
function computeDimensionScores(analysis) {
  const { small, width, height, stats, graphic, informativeRegions } = analysis;
  const sym01 = faceSymmetry01(small);
  const sharp01 = faceSharpness01(small);
  const comp01 = faceComposition01(analysis);
  const light01 = lightingQuality01(analysis);
  const skin01 = skinEvenness01(analysis);
  const res01 = resolution01(width, height);
  const edge01 = Math.max(0, Math.min(1, (graphic?.edgeRatio || 0) * 4.5));

  const mouthVar = regionVariance01(small, 0.42, 0.62, 0.32, 0.68);
  const eyeVar = regionVariance01(small, 0.18, 0.42, 0.22, 0.78);
  const hairVar = regionVariance01(small, 0.02, 0.28, 0.12, 0.88);
  const warmth = warmth01(analysis);

  const facialHarmony = clamp100(sym01 * 34 + comp01 * 36 + skin01 * 30);
  const symmetry = clamp100(sym01 * 100);
  const facialProportion = facialProportionScore(analysis, sym01, comp01);
  const skinQuality = clamp100(skin01 * 72 + (1 - Math.min(1, (stats.full?.vividRatio || 0) * 1.2)) * 28);
  const expression = clamp100(mouthVar * 42 + eyeVar * 38 + light01 * 20);
  const friendliness = clamp100(warmth * 55 + light01 * 25 + sym01 * 20);
  const hairstyle = clamp100(hairVar * 48 + edge01 * 28 + Math.min(1, informativeRegions / 6) * 24);
  const photoQuality = clamp100(sharp01 * 38 + light01 * 28 + res01 * 22 + comp01 * 12 + edge01 * 10);

  return {
    facialHarmony,
    symmetry,
    facialProportion,
    skinQuality,
    expression,
    friendliness,
    hairstyle,
    photoQuality,
  };
}

module.exports = {
  computeDimensionScores,
  clamp100,
};
