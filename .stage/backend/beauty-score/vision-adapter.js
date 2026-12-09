/**
 * 视觉特征提取适配层 — 可替换底层模型，当前基于本地人像解码与人脸区域分析
 */
const { analyzePortraitImage, verifyPortraitPhotoLocal } = require('../photo-verify-local');

const SUPPORTED_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

function normalizeMime(mimeType) {
  const m = String(mimeType || '').toLowerCase().split(';')[0].trim();
  if (m === 'image/jpg') return 'image/jpeg';
  return m;
}

function isSupportedMime(mimeType) {
  return SUPPORTED_MIMES.has(normalizeMime(mimeType));
}

/**
 * @returns {Promise<{ ok: boolean, analysis?: object, portraitOk?: boolean, portraitScore?: number, error?: string, code?: string }>}
 */
async function extractFeatures(buffer, mimeType) {
  if (!buffer?.length) {
    return { ok: false, error: '图片数据为空', code: 'EMPTY_BUFFER' };
  }
  const mime = normalizeMime(mimeType);
  if (!isSupportedMime(mime)) {
    return { ok: false, error: '仅支持 JPG、PNG、WEBP 格式', code: 'UNSUPPORTED_MIME' };
  }

  const [verify, analysis] = await Promise.all([
    verifyPortraitPhotoLocal(buffer, mime),
    analyzePortraitImage(buffer, mime),
  ]);

  if (!analysis) {
    return {
      ok: false,
      error: '无法解析图片，请确认文件未损坏',
      code: 'DECODE_FAILED',
      portraitOk: false,
      portraitScore: Number(verify?.score) || 0,
    };
  }

  if (!verify?.ok) {
    return {
      ok: false,
      error: verify?.reason || '未检测到清晰人脸，请上传本人正面或半身真人照',
      code: 'NO_CLEAR_FACE',
      analysis,
      portraitOk: false,
      portraitScore: Number(verify?.score) || 0,
    };
  }

  return {
    ok: true,
    analysis,
    portraitOk: true,
    portraitScore: Number(verify.score) || 0,
    portraitReason: verify.reason || '',
  };
}

module.exports = {
  SUPPORTED_MIMES,
  normalizeMime,
  isSupportedMime,
  extractFeatures,
};
