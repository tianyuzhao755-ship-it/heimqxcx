/**
 * 百度 AI 人脸识别 — face/v3/detect
 * 文档：https://ai.baidu.com/ai-doc/FACE/yk37c1u4t
 */

const { withBaiduRetry } = require('./face-verify-rate');

let tokenCache = { token: '', expiresAt: 0 };

async function getAccessToken(apiKey, secretKey, timeoutMs) {
  if (tokenCache.token && Date.now() < tokenCache.expiresAt - 60000) {
    return tokenCache.token;
  }
  const url = `https://aip.baidubce.com/oauth/2.0/token?grant_type=client_credentials&client_id=${encodeURIComponent(apiKey)}&client_secret=${encodeURIComponent(secretKey)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    const json = await res.json().catch(() => ({}));
    if (!json.access_token) {
      throw new Error(json.error_description || json.error || '获取百度 access_token 失败');
    }
    tokenCache = {
      token: json.access_token,
      expiresAt: Date.now() + (json.expires_in || 2592000) * 1000,
    };
    return json.access_token;
  } finally {
    clearTimeout(timer);
  }
}

async function detectFaceBaidu(buffer, opts = {}) {
  const apiKey = opts.apiKey;
  const secretKey = opts.secretKey;
  const timeoutMs = opts.timeoutMs || 15000;
  const faceField = opts.faceField || 'quality,eye_status';

  if (!apiKey || !secretKey) {
    return { ok: false, score: 0, reason: '百度人脸 API 密钥未配置', code: 'NOT_CONFIGURED' };
  }

  return withBaiduRetry(async () => {
    let token;
    try {
      token = await getAccessToken(apiKey, secretKey, timeoutMs);
    } catch (e) {
      return { ok: false, score: 0, reason: e.message || '百度鉴权失败', provider: 'baidu' };
    }

    const body = new URLSearchParams({
      image: buffer.toString('base64'),
      image_type: 'BASE64',
      face_field: faceField,
      max_face_num: '1',
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`https://aip.baidubce.com/rest/2.0/face/v3/detect?access_token=${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
        signal: controller.signal,
      });
      const json = await res.json().catch(() => ({}));

      if (json.error_code) {
        const msg = json.error_msg || `百度人脸检测错误 ${json.error_code}`;
        if (json.error_code === 222202 || json.error_code === 222203) {
          return { ok: false, score: 12, reason: '未检测到人脸，请上传本人正面或半身真人照', provider: 'baidu', code: json.error_code };
        }
        if (json.error_code === 18 || json.error_code === 4) {
          return { ok: false, score: 0, reason: msg, provider: 'baidu', code: json.error_code };
        }
        if (json.error_code === 17 || json.error_code === 19) {
          return { ok: false, score: 0, reason: '今日人脸检测额度已用完，请联系管理员或明日再试', provider: 'baidu', code: json.error_code };
        }
        return { ok: false, score: 0, reason: msg, provider: 'baidu', code: json.error_code };
      }

      const faceNum = json.result?.face_num || 0;
      if (faceNum < 1) {
        return { ok: false, score: 15, reason: '未检测到人脸，请上传本人真人生活照', provider: 'baidu', details: { faceCount: 0 } };
      }

      const face = json.result?.face_list?.[0] || {};
      const quality = face.quality || {};
      const beauty = parseInt(face.beauty, 10);
      let score = 78;
      if (Number.isFinite(beauty) && beauty > 0) score = beauty;
      else if (quality.completeness != null) score = Math.max(score, Math.round(quality.completeness));
      if (quality.blur != null && quality.blur > 0.6) {
        return { ok: false, score: 40, reason: '照片模糊，请重新拍摄清晰人像', provider: 'baidu' };
      }

      return {
        ok: true,
        score: Math.min(100, Math.max(0, score)),
        reason: Number.isFinite(beauty) && beauty > 0 ? '百度颜值评分' : '百度人脸检测通过',
        provider: 'baidu',
        details: { faceCount: faceNum, quality, beauty: Number.isFinite(beauty) ? beauty : null },
      };
    } catch (e) {
      const reason = e.name === 'AbortError'
        ? '人脸校验服务超时，请稍后重试'
        : (e.message || '百度人脸检测请求失败');
      return { ok: false, score: 0, reason, provider: 'baidu' };
    } finally {
      clearTimeout(timer);
    }
  });
}

module.exports = { detectFaceBaidu, detectBeautyBaidu: (buffer, opts) => detectFaceBaidu(buffer, { ...opts, faceField: 'beauty,quality,face_shape,expression' }) };
