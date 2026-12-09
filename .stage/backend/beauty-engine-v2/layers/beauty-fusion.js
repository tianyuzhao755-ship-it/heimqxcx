const { round1, spreadBeauty, weightedSum } = require('../lib/math');
const config = require('../config');

function fuseBeautyScore(photoQuality, face, appearance) {
  const weights = config.loadConfig().beautyFusion;
  const raw = weightedSum({
    facialHarmony: face.facialHarmony,
    facialSymmetry: face.facialSymmetry,
    faceProportion: face.faceProportion,
    skinQuality: face.skinQuality,
    expression: face.expression,
    hairstyle: face.hairQuality,
    style: appearance.styleScore,
    photoQuality: photoQuality.score,
  }, weights);

  const beautyScore = spreadBeauty(raw);
  return { beautyScore, rawWeighted: round1(raw) };
}

module.exports = { fuseBeautyScore };
