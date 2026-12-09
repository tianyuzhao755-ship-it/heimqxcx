/**
 * 可选侧车：InsightFace / MediaPipe / face_rank 等 HTTP 视觉服务
 * 仅提取特征，不直接采用模型输出作为最终 Beauty Score。
 */
const faceRankClient = require('../../face-rank-client');
const config = require('../config');

const TIMEOUT_MS = Math.max(3000, parseInt(process.env.BEAUTY_VISION_TIMEOUT_MS || '12000', 10) || 12000);

async function fetchJsonFeatures(buffer, mimeType) {
  const url = config.getVisionSidecarUrl();
  if (!url) return null;

  if (faceRankClient.isEnabled() && url === config.getVisionSidecarUrl()) {
    const fr = await faceRankClient.scoreWithFaceRank(buffer, mimeType);
    if (!fr) return null;
    return {
      provider: 'face_rank',
      embeddingBeauty: Math.max(0, Math.min(100, ((fr.raw - 2) / 5.5) * 100)),
      faceRankRaw: fr.raw,
    };
  }

  const form = new FormData();
  const blob = new Blob([buffer], { type: mimeType || 'image/jpeg' });
  form.append('file', blob, 'photo.jpg');

  try {
    const res = await fetch(`${url}/features`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const json = await res.json().catch(() => null);
    if (!json) return null;
    return {
      provider: json.provider || 'vision-sidecar',
      embeddingBeauty: Number(json.embeddingBeauty ?? json.beauty) || null,
      landmarks: json.landmarks || null,
      attributes: json.attributes || null,
    };
  } catch (_) {
    return null;
  }
}

module.exports = { fetchJsonFeatures };
