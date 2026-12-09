const { trimmedMean, round1 } = require('../lib/math');
const config = require('../config');

function aggregateMemberBeauty(photoScores) {
  const scores = (photoScores || [])
    .map((p) => Number(p.beautyScore ?? p.beauty_score))
    .filter((n) => Number.isFinite(n) && n > 0);

  if (!scores.length) {
    return {
      finalBeautyScore: null,
      photoCount: 0,
      perPhoto: [],
      method: 'none',
    };
  }

  const perPhoto = photoScores.map((p) => ({
    photoId: p.photoId || p.photo_id,
    beautyScore: round1(Number(p.beautyScore ?? p.beauty_score)),
    confidence: round1(Number(p.confidence ?? p.beauty_confidence) || 0),
  }));

  const minTrim = config.loadConfig().minPhotosForTrimmedMean ?? 3;
  let finalBeautyScore;
  let method;

  if (scores.length >= minTrim) {
    finalBeautyScore = trimmedMean(scores);
    method = 'trimmed_mean';
  } else {
    finalBeautyScore = round1(scores.reduce((a, b) => a + b, 0) / scores.length);
    method = 'mean';
  }

  const confidences = perPhoto.map((p) => p.confidence).filter((n) => n > 0);
  const avgConfidence = confidences.length
    ? round1(confidences.reduce((a, b) => a + b, 0) / confidences.length)
    : null;

  return {
    finalBeautyScore,
    avgConfidence,
    photoCount: scores.length,
    perPhoto,
    method,
    trimmed: method === 'trimmed_mean',
  };
}

module.exports = { aggregateMemberBeauty };
