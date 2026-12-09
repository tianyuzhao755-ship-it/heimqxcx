function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

function clamp100(n) {
  return Math.round(clamp(n, 0, 100));
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

function scale01(v, lo, hi) {
  if (hi <= lo) return 0;
  return clamp((v - lo) / (hi - lo), 0, 1);
}

/** 保留组间差异：中段近似线性，两端轻微 S 曲线 */
function spreadBeauty(raw0to100) {
  const x = clamp(raw0to100, 0, 100) / 100;
  const sig = 1 / (1 + Math.exp(-5 * (x - 0.40)));
  return round1(15 + sig * 82);
}

function weightedSum(scores, weights) {
  let sum = 0;
  let wsum = 0;
  for (const [key, w] of Object.entries(weights || {})) {
    const v = Number(scores[key]);
    if (!Number.isFinite(v) || w <= 0) continue;
    sum += v * w;
    wsum += w;
  }
  if (wsum <= 0) return 0;
  return sum / wsum;
}

function trimmedMean(values) {
  const nums = (values || []).map(Number).filter((n) => Number.isFinite(n) && n > 0);
  if (!nums.length) return null;
  if (nums.length <= 2) {
    return round1(nums.reduce((a, b) => a + b, 0) / nums.length);
  }
  const sorted = [...nums].sort((a, b) => a - b);
  const trimmed = sorted.slice(1, -1);
  return round1(trimmed.reduce((a, b) => a + b, 0) / trimmed.length);
}

module.exports = {
  clamp,
  clamp100,
  round1,
  scale01,
  spreadBeauty,
  weightedSum,
  trimmedMean,
};
