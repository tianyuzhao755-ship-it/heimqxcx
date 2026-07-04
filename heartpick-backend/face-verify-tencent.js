/**
 * 腾讯云人脸识别 IAI — DetectFace
 * 文档：https://cloud.tencent.com/document/product/867/44989
 */

const crypto = require('crypto');

const SERVICE = 'iai';
const HOST = 'iai.tencentcloudapi.com';
const VERSION = '2020-03-03';
const ACTION = 'DetectFace';

function sha256hex(data) {
  return crypto.createHash('sha256').update(data, 'utf8').digest('hex');
}

function hmacSha256(key, data) {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function buildAuthorization(secretId, secretKey, payload, timestamp, region) {
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10);
  const canonicalHeaders = `content-type:application/json; charset=utf-8\nhost:${HOST}\nx-tc-action:${ACTION.toLowerCase()}\n`;
  const signedHeaders = 'content-type;host;x-tc-action';
  const canonicalRequest = [
    'POST',
    '/',
    '',
    canonicalHeaders,
    signedHeaders,
    sha256hex(payload),
  ].join('\n');
  const credentialScope = `${date}/${SERVICE}/tc3_request`;
  const stringToSign = [
    'TC3-HMAC-SHA256',
    String(timestamp),
    credentialScope,
    sha256hex(canonicalRequest),
  ].join('\n');
  const secretDate = hmacSha256(Buffer.from(`TC3${secretKey}`, 'utf8'), date);
  const secretService = hmacSha256(secretDate, SERVICE);
  const secretSigning = hmacSha256(secretService, 'tc3_request');
  const signature = hmacSha256(secretSigning, stringToSign).toString('hex');
  return `TC3-HMAC-SHA256 Credential=${secretId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
}

async function detectFaceTencent(buffer, opts = {}) {
  const secretId = opts.secretId;
  const secretKey = opts.secretKey;
  const region = opts.region || 'ap-guangzhou';
  const timeoutMs = opts.timeoutMs || 15000;

  if (!secretId || !secretKey) {
    return { ok: false, score: 0, reason: '腾讯云密钥未配置', code: 'NOT_CONFIGURED' };
  }

  const imageBase64 = buffer.toString('base64');
  const payload = JSON.stringify({
    Image: imageBase64,
    MaxFaceNum: 3,
    MinFaceSize: 40,
    NeedFaceAttributes: 0,
    NeedQualityDetection: 1,
  });

  const timestamp = Math.floor(Date.now() / 1000);
  const authorization = buildAuthorization(secretId, secretKey, payload, timestamp, region);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`https://${HOST}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        Host: HOST,
        'X-TC-Action': ACTION,
        'X-TC-Version': VERSION,
        'X-TC-Timestamp': String(timestamp),
        'X-TC-Region': region,
        Authorization: authorization,
      },
      body: payload,
      signal: controller.signal,
    });
    const json = await res.json().catch(() => ({}));
    const resp = json.Response || json;

    if (resp.Error) {
      const msg = resp.Error.Message || resp.Error.Code || '腾讯云人脸检测失败';
      return { ok: false, score: 0, reason: msg, code: resp.Error.Code, provider: 'tencent', raw: resp };
    }

    const faces = resp.FaceInfos || [];
    if (!faces.length) {
      return {
        ok: false,
        score: 15,
        reason: '未检测到人脸，请上传本人正面或半身真人照',
        provider: 'tencent',
        details: { faceCount: 0 },
      };
    }

    const primary = faces[0];
    const faceArea = (primary.Width || 0) * (primary.Height || 0);
    let score = 72;
    if (faceArea >= 8000) score = 88;
    else if (faceArea >= 4000) score = 80;
    else if (faceArea >= 2000) score = 74;

    const quality = primary.FaceQualityInfo || {};
    if (quality.Score != null && quality.Score < 40) {
      return {
        ok: false,
        score: Math.round(quality.Score),
        reason: '人脸清晰度不足，请在光线充足处重新拍照',
        provider: 'tencent',
        details: { faceCount: faces.length, quality: quality.Score },
      };
    }
    if (quality.Score != null) {
      score = Math.max(score, Math.min(95, Math.round(quality.Score)));
    }

    return {
      ok: true,
      score,
      reason: '腾讯云人脸检测通过',
      provider: 'tencent',
      details: {
        faceCount: faces.length,
        faceArea,
        quality: quality.Score,
        modelVersion: resp.FaceModelVersion,
      },
    };
  } catch (e) {
    const reason = e.name === 'AbortError'
      ? '人脸校验服务超时，请稍后重试'
      : (e.message || '腾讯云人脸检测请求失败');
    return { ok: false, score: 0, reason, provider: 'tencent' };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { detectFaceTencent };
