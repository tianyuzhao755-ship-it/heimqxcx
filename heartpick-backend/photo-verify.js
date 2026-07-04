const crypto = require('crypto');
const { verifyFaceByApi, isConfigured, getConfig } = require('./face-verify-api');
const { verifyPortraitPhotoLocal } = require('./photo-verify-local');
const { isQpsError } = require('./face-verify-rate');

const MIN_FILE_BYTES = 8 * 1024;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const VERIFY_CACHE_TTL_MS = 15 * 60 * 1000;
const VERIFY_CACHE_MAX = 200;
const VERIFY_LOGIC_VERSION = 'local-v6';
const verifyCache = new Map();

function normalizeMime(mimeType) {
  const mime = String(mimeType || '').toLowerCase().split(';')[0].trim();
  if (mime === 'image/jpg') return 'image/jpeg';
  return mime;
}

function useCloudApi(opts = {}) {
  if (typeof opts.useApi === 'boolean') return opts.useApi;
  const env = String(process.env.FACE_VERIFY_USE_API || 'false').trim().toLowerCase();
  return env === 'true' || env === '1' || env === 'on';
}

function isRequireApi(opts = {}) {
  if (typeof opts.requireApi === 'boolean') return opts.requireApi;
  const env = String(process.env.FACE_VERIFY_REQUIRE_API || 'false').trim().toLowerCase();
  return env === 'true' || env === '1' || env === 'on';
}

function apiRequiredNotConfiguredResult() {
  const cfg = getConfig();
  return {
    ok: false,
    score: 0,
    reason: '真人照片校验服务未就绪，请联系管理员配置百度或腾讯云人脸检测 API',
    code: 'FACE_VERIFY_NOT_CONFIGURED',
    provider: cfg.provider,
  };
}

function validateBasic(buffer, mime) {
  if (!buffer?.length) {
    return { ok: false, score: 0, reason: '图片为空，请重新选择一张照片。' };
  }
  if (!ALLOWED_MIMES.has(mime)) {
    return { ok: false, score: 0, reason: '请上传 JPG、PNG 或 WebP 格式的照片。' };
  }
  if (buffer.length < MIN_FILE_BYTES) {
    return { ok: false, score: 12, reason: '照片文件太小，画面可能不够清楚，请换一张更清晰的本人生活照。' };
  }
  if (buffer.length > MAX_FILE_BYTES) {
    return { ok: false, score: 0, reason: '单张照片请控制在 5MB 以内。' };
  }
  return null;
}

function verifyCacheKey(buffer, mime, useApi, requireApi) {
  return crypto
    .createHash('sha256')
    .update(buffer)
    .update(`|${mime}|api=${useApi ? 1 : 0}|req=${requireApi ? 1 : 0}|v=${VERIFY_LOGIC_VERSION}`)
    .digest('hex');
}

function getCachedVerify(key) {
  const row = verifyCache.get(key);
  if (!row) return null;
  if (row.expiresAt <= Date.now()) {
    verifyCache.delete(key);
    return null;
  }
  return row.result;
}

function shouldCacheVerifyResult(result) {
  if (!result || isQpsError(result)) return false;
  const code = String(result.code || '');
  if (code === 'FACE_VERIFY_NOT_CONFIGURED' || code === 'NOT_CONFIGURED') return false;
  return true;
}

function setCachedVerify(key, result) {
  if (!shouldCacheVerifyResult(result)) return;
  if (verifyCache.size >= VERIFY_CACHE_MAX) {
    const firstKey = verifyCache.keys().next().value;
    if (firstKey) verifyCache.delete(firstKey);
  }
  verifyCache.set(key, {
    result: { ...result, details: { ...(result.details || {}) } },
    expiresAt: Date.now() + VERIFY_CACHE_TTL_MS,
  });
}

function friendlyApiReason(result) {
  if (!result) return '未检测到清晰人脸，请上传本人正面或半身真人生活照';
  if (isQpsError(result)) {
    return '人脸检测服务繁忙，请等待几秒后重新上传照片';
  }
  const code = Number(result.code);
  if (code === 17 || code === 19) {
    return '今日人脸检测额度已用完，请联系管理员或明日再试';
  }
  return result.reason || '未检测到清晰人脸，请上传本人正面或半身真人生活照';
}

async function verifyPortraitPhotoLocalOnly(buffer, mime, baseDetails, cacheKey) {
  const localResult = await verifyPortraitPhotoLocal(buffer, mime);
  const out = {
    ...localResult,
    details: { ...(localResult.details || {}), ...baseDetails, mode: 'local' },
  };
  setCachedVerify(cacheKey, out);
  return out;
}

async function verifyPortraitPhoto(buffer, mimeType, opts = {}) {
  const mime = normalizeMime(mimeType);
  const basicErr = validateBasic(buffer, mime);
  if (basicErr) return basicErr;

  const useApi = useCloudApi(opts);
  const requireApi = isRequireApi(opts);
  const baseDetails = { mime, bytes: buffer.length, requireApi, useApi };
  const cacheKey = verifyCacheKey(buffer, mime, useApi, requireApi);

  if (!opts.skipCache) {
    const cached = getCachedVerify(cacheKey);
    if (cached) {
      return {
        ...cached,
        details: { ...(cached.details || {}), ...baseDetails, cached: true },
      };
    }
  }

  if (!useApi) {
    return verifyPortraitPhotoLocalOnly(buffer, mime, baseDetails, cacheKey);
  }

  if (requireApi && !isConfigured()) {
    return { ...apiRequiredNotConfiguredResult(), details: { ...baseDetails, mode: 'api-required' } };
  }

  if (isConfigured()) {
    const apiResult = await verifyFaceByApi(buffer, mime);
    if (apiResult.ok) {
      const out = { ...apiResult, details: { ...(apiResult.details || {}), ...baseDetails, mode: 'api' } };
      setCachedVerify(cacheKey, out);
      return out;
    }

    if (requireApi) {
      const out = {
        ...apiResult,
        ok: false,
        reason: friendlyApiReason(apiResult),
        details: {
          ...baseDetails,
          mode: 'api-required',
          apiDetails: apiResult.details || null,
        },
      };
      setCachedVerify(cacheKey, out);
      return out;
    }

    const localFallback = await verifyPortraitPhotoLocal(buffer, mime);
    const out = {
      ...localFallback,
      provider: localFallback.ok ? localFallback.provider : (apiResult.provider || localFallback.provider),
      code: localFallback.ok ? undefined : apiResult.code,
      details: {
        ...(localFallback.details || {}),
        ...baseDetails,
        mode: 'local-fallback',
        apiError: apiResult.reason,
        apiDetails: apiResult.details || null,
      },
    };
    setCachedVerify(cacheKey, out);
    return out;
  }

  if (requireApi) {
    return { ...apiRequiredNotConfiguredResult(), details: { ...baseDetails, mode: 'api-required' } };
  }

  return verifyPortraitPhotoLocalOnly(buffer, mime, baseDetails, cacheKey);
}

module.exports = {
  verifyPortraitPhoto,
  isConfigured,
  isRequireApi,
  useCloudApi,
  getConfig,
};
