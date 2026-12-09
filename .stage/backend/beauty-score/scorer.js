const { getWeights, DIMENSION_KEYS } = require('./config');

/**
 * 加权综合颜值分，保留一位小数
 * @param {Record<string, number>} details
 * @param {Record<string, number>} [weights]
 */
function computeBeautyScore(details, weights = getWeights()) {
  let sum = 0;
  for (const key of DIMENSION_KEYS) {
    const v = Number(details[key]);
    const w = Number(weights[key]) || 0;
    if (!Number.isFinite(v)) continue;
    sum += v * w;
  }
  return Math.round(sum * 10) / 10;
}

module.exports = {
  computeBeautyScore,
};
