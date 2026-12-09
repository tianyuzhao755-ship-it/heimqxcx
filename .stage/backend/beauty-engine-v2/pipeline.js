const crypto = require('crypto');
const config = require('./config');
const { extractVisionFeatures } = require('./adapters/vision-router');
const { analyzePhotoQuality } = require('./layers/photo-quality');
const { analyzeFaceAttributes } = require('./layers/face-analysis');
const { analyzeAppearance } = require('./layers/appearance-analysis');
const { fuseBeautyScore } = require('./layers/beauty-fusion');
const { computeConfidence } = require('./layers/confidence');

function imageHash(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

/**
 * 单图完整分析管线
 * @returns {object}
 */
async function runPipeline(buffer, mimeType) {
  if (!config.isEnabled()) {
    return { ok: false, code: 'DISABLED', error: 'Beauty Engine V2 已关闭' };
  }

  const vision = await extractVisionFeatures(buffer, mimeType);
  const { local, sidecar } = vision;

  if (!local?.raw) {
    return {
      ok: false,
      code: local?.code || 'VISION_FAILED',
      error: local?.error || '视觉特征提取失败',
      portraitOk: false,
      portraitScore: local?.portraitScore || 0,
    };
  }

  if (!local.raw) {
    return {
      ok: false,
      code: local.code || 'VISION_FAILED',
      error: local.error || '视觉特征提取失败',
      portraitOk: false,
      portraitScore: local.portraitScore || 0,
    };
  }

  const photoQuality = analyzePhotoQuality(local.raw, local.landmarks);
  const { face, facialScore } = analyzeFaceAttributes(local.raw, local.landmarks, sidecar);
  const { appearance, appearanceScore, styleScore } = analyzeAppearance(local.raw, photoQuality, face);
  let { beautyScore, rawWeighted } = fuseBeautyScore(photoQuality, face, { styleScore });

  if (local.raw.indoorClutter) beautyScore = Math.max(0, beautyScore - 5);
  if ((local.raw.faceAreaRatio || 0) < 0.20) beautyScore = Math.max(0, beautyScore - 4);
  beautyScore = Math.round(beautyScore * 10) / 10;
  const confidence = computeConfidence(local.raw, photoQuality);

  const version = config.getVersion();
  const provider = sidecar?.provider
    ? `${local.provider}+${sidecar.provider}`
    : local.provider;

  const rawAnalysis = {
    version,
    provider,
    photoQuality: { score: photoQuality.score, ...photoQuality.sub },
    face,
    appearance,
    facialScore,
    appearanceScore,
    styleScore,
    rawWeighted,
    visionMeta: {
      portraitOk: local.portraitOk,
      portraitScore: local.portraitScore,
      embeddingUsed: !!face._embeddingUsed,
      embeddingScore: face._embeddingScore ?? null,
    },
  };

  const displayDetails = {
    photoQuality: photoQuality.score,
    facialHarmony: face.facialHarmony,
    facialSymmetry: face.facialSymmetry,
    faceProportion: face.faceProportion,
    skinQuality: face.skinQuality,
    expression: face.expression,
    friendliness: appearance.friendliness,
    hairstyle: face.hairQuality,
    style: styleScore,
    temperament: appearance.temperament,
    outfitImpression: appearance.outfitImpression,
    photoPremium: appearance.photoPremium,
  };

  return {
    ok: true,
    imageHash: imageHash(buffer),
    beautyScore,
    beautyConfidence: confidence.score,
    confidenceWarning: confidence.warning,
    lowConfidence: confidence.lowConfidence || !local.portraitOk,
    photoQualityScore: photoQuality.score,
    appearanceImpressionScore: appearanceScore,
    styleScore,
    facialScore,
    analysisVersion: version,
    provider,
    portraitOk: !!local.portraitOk,
    portraitScore: local.portraitScore || 0,
    portraitReason: local.portraitReason || local.error,
    details: displayDetails,
    rawAnalysis,
  };
}

module.exports = {
  imageHash,
  runPipeline,
};
