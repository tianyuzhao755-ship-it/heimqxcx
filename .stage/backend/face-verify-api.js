/**
 * 真人照片校验 — 统一 API 入口
 *
 * 环境变量：
 *   FACE_VERIFY_PROVIDER   tencent | baidu | http（默认 tencent）
 *   FACE_VERIFY_MIN_SCORE  通过最低分，默认 70
 *   FACE_VERIFY_TIMEOUT_MS 超时毫秒，默认 15000
 *
 * 腾讯云（provider=tencent）：
 *   FACE_VERIFY_SECRET_ID / FACE_VERIFY_SECRET_KEY
 *   或 TENCENT_SECRET_ID / TENCENT_SECRET_KEY
 *   FACE_VERIFY_REGION（默认 ap-guangzhou）
 *
 * 百度（provider=baidu）：
 *   FACE_VERIFY_BAIDU_API_KEY
 *   FACE_VERIFY_BAIDU_SECRET_KEY
 *
 * 通用 HTTP（provider=http）：
 *   FACE_VERIFY_API_URL
 *   FACE_VERIFY_API_KEY（可选 Bearer）
 */

const { detectFaceTencent } = require('./face-verify-tencent');
const { detectFaceBaidu } = require('./face-verify-baidu');
const { detectFaceHttp } = require('./face-verify-http');

function getConfig() {
  const provider = String(process.env.FACE_VERIFY_PROVIDER || 'baidu').trim().toLowerCase();
  const minScore = Math.max(1, parseInt(process.env.FACE_VERIFY_MIN_SCORE || '70', 10) || 70);
  const timeoutMs = Math.max(3000, parseInt(process.env.FACE_VERIFY_TIMEOUT_MS || '15000', 10) || 15000);
  return {
    provider,
    minScore,
    timeoutMs,
    tencent: {
      secretId: String(process.env.FACE_VERIFY_SECRET_ID || process.env.TENCENT_SECRET_ID || '').trim(),
      secretKey: String(process.env.FACE_VERIFY_SECRET_KEY || process.env.TENCENT_SECRET_KEY || '').trim(),
      region: String(process.env.FACE_VERIFY_REGION || 'ap-guangzhou').trim(),
    },
    baidu: {
      apiKey: String(process.env.FACE_VERIFY_BAIDU_API_KEY || '').trim(),
      secretKey: String(process.env.FACE_VERIFY_BAIDU_SECRET_KEY || '').trim(),
    },
    http: {
      url: String(process.env.FACE_VERIFY_API_URL || '').trim(),
      apiKey: String(process.env.FACE_VERIFY_API_KEY || '').trim(),
    },
  };
}

function isConfigured(cfg = getConfig()) {
  if (cfg.provider === 'tencent') {
    return !!(cfg.tencent.secretId && cfg.tencent.secretKey);
  }
  if (cfg.provider === 'baidu') {
    return !!(cfg.baidu.apiKey && cfg.baidu.secretKey);
  }
  if (cfg.provider === 'http') {
    return !!cfg.http.url;
  }
  return false;
}

function notConfiguredResult(cfg) {
  return {
    ok: false,
    score: 0,
    reason: cfg.provider === 'baidu'
      ? '真人校验 API 未配置，请在服务端设置 FACE_VERIFY_PROVIDER=baidu 及百度 API Key/Secret'
      : cfg.provider === 'http'
        ? '真人校验 API 未配置，请在服务端设置 FACE_VERIFY_API_URL'
        : '真人校验 API 未配置，请在服务端设置 FACE_VERIFY_SECRET_ID 与 FACE_VERIFY_SECRET_KEY',
    code: 'FACE_VERIFY_NOT_CONFIGURED',
    provider: cfg.provider,
  };
}

async function callProvider(buffer, mimeType, cfg) {
  if (cfg.provider === 'baidu') {
    return detectFaceBaidu(buffer, { ...cfg.baidu, timeoutMs: cfg.timeoutMs });
  }
  if (cfg.provider === 'http') {
    return detectFaceHttp(buffer, mimeType, { ...cfg.http, timeoutMs: cfg.timeoutMs });
  }
  return detectFaceTencent(buffer, { ...cfg.tencent, timeoutMs: cfg.timeoutMs });
}

/**
 * @returns {Promise<{ ok: boolean, score: number, reason: string, provider?: string, code?: string, details?: object }>}
 */
async function verifyFaceByApi(buffer, mimeType) {
  const cfg = getConfig();
  if (!isConfigured(cfg)) {
    return notConfiguredResult(cfg);
  }

  const result = await callProvider(buffer, mimeType, cfg);
  if (!result.ok) return result;

  const score = Number(result.score) || 0;
  if (score < cfg.minScore) {
    return {
      ...result,
      ok: false,
      reason: result.reason || `人脸置信度 ${score} 未达到要求（${cfg.minScore}）`,
    };
  }
  return { ...result, ok: true, score };
}

module.exports = {
  getConfig,
  isConfigured,
  verifyFaceByApi,
};
