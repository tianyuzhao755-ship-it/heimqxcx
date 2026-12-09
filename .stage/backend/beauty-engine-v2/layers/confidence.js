const { clamp100 } = require('../lib/math');
const config = require('../config');

function computeConfidence(raw, photoQuality) {
  const pq = photoQuality.score;
  const sub = photoQuality.sub;

  let confidence = 0;
  confidence += sub.sharpness * 0.18;
  confidence += sub.frontal * 0.16;
  confidence += sub.faceSize * 0.12;
  confidence += sub.lighting * 0.12;
  confidence += sub.resolution * 0.08;
  confidence += sub.multiFace * 0.08;
  confidence += sub.occlusion * 0.08;
  confidence += sub.sunglasses * 0.06;
  confidence += sub.heavyFilter * 0.06;
  confidence += sub.backlit * 0.06;
  confidence += sub.profile * 0.05;
  confidence += sub.blur * 0.05;

  if (raw.portraitOk) confidence += 8;
  if (pq < 60) confidence -= 12;
  if (raw.lowResolution) confidence -= 10;
  if (raw.multipleFaces) confidence -= 25;
  if (raw.occlusion) confidence -= 15;

  const score = clamp100(confidence);
  const threshold = config.loadConfig().confidencePenaltyBelow ?? 60;
  const lowConfidence = score < threshold;

  return {
    score,
    lowConfidence,
    warning: lowConfidence ? buildConfidenceWarning(raw, photoQuality, score) : null,
  };
}

function buildConfidenceWarning(raw = {}, photoQuality = {}, score = 0) {
  const sub = photoQuality.sub || {};
  const hints = [];
  if ((sub.sharpness ?? 100) < 52) hints.push('清晰度不足');
  if ((sub.frontal ?? 100) < 50) hints.push('尽量正脸拍摄');
  if ((sub.lighting ?? 100) < 52) hints.push('光线偏暗或不均匀');
  if ((sub.faceSize ?? 100) < 45) hints.push('人脸在画面中偏小');
  if ((sub.heavyFilter ?? 100) < 55 || raw.beautyFilterSuspect) hints.push('美颜/滤镜偏重，建议用自然原图');
  if (raw.indoorClutter || (sub.backgroundClean ?? 100) < 45) hints.push('背景较杂乱，可换简洁场景');
  if (raw.multipleFaces) hints.push('检测到多张人脸');
  if (raw.occlusion || (sub.occlusion ?? 100) < 50) hints.push('面部有遮挡');
  if (raw.lowResolution || (sub.resolution ?? 100) < 45) hints.push('分辨率偏低');
  if (hints.length) {
    return `建议：${hints.slice(0, 3).join('；')}，重新上传后 AI 分析会更准`;
  }
  if (score < 45) return '照片质量偏低，建议换一张正脸、光线自然、背景简洁的生活照';
  return '建议上传更清晰、正脸、光线自然的照片重新分析';
}

module.exports = { computeConfidence, buildConfidenceWarning };
