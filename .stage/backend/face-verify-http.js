/**
 * 通用 HTTP 人脸校验 API
 *
 * 请求：POST FACE_VERIFY_API_URL
 * Headers: Authorization: Bearer {FACE_VERIFY_API_KEY}（可选）
 * Body JSON: { imageBase64, mimeType }
 *
 * 响应约定（任一即可）：
 *   { ok: true, score: 85, reason?: "..." }
 *   { face_detected: true, face_count: 1, score?: 80 }
 *   { success: true, data: { passed: true, score: 80 } }
 */

function parseHttpResponse(json) {
  if (json == null || typeof json !== 'object') {
    return { ok: false, score: 0, reason: '校验接口返回格式无效' };
  }
  if (typeof json.ok === 'boolean') {
    return {
      ok: json.ok,
      score: parseInt(json.score, 10) || (json.ok ? 80 : 0),
      reason: json.reason || json.message || (json.ok ? '人脸校验通过' : '人脸校验未通过'),
    };
  }
  if (json.success === true && json.data) {
    const d = json.data;
    const passed = d.passed ?? d.ok ?? d.face_detected;
    return {
      ok: !!passed,
      score: parseInt(d.score, 10) || (passed ? 80 : 0),
      reason: d.reason || d.message || json.message || '',
    };
  }
  if (json.face_detected === true || (json.face_count != null && json.face_count > 0)) {
    return {
      ok: true,
      score: parseInt(json.score, 10) || 80,
      reason: json.reason || '人脸校验通过',
    };
  }
  return {
    ok: false,
    score: parseInt(json.score, 10) || 0,
    reason: json.reason || json.message || json.error || '未检测到人脸',
  };
}

async function detectFaceHttp(buffer, mimeType, opts = {}) {
  const url = opts.url;
  const apiKey = opts.apiKey || '';
  const timeoutMs = opts.timeoutMs || 15000;

  if (!url) {
    return { ok: false, score: 0, reason: '通用校验 API 地址未配置', code: 'NOT_CONFIGURED' };
  }

  const payload = JSON.stringify({
    imageBase64: buffer.toString('base64'),
    mimeType: mimeType || 'image/jpeg',
  });

  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: payload,
      signal: controller.signal,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        score: 0,
        reason: json.error || json.message || `校验接口 HTTP ${res.status}`,
        provider: 'http',
      };
    }
    const parsed = parseHttpResponse(json);
    return { ...parsed, provider: 'http', raw: json };
  } catch (e) {
    const reason = e.name === 'AbortError'
      ? '人脸校验服务超时，请稍后重试'
      : (e.message || '人脸校验 API 请求失败');
    return { ok: false, score: 0, reason, provider: 'http' };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { detectFaceHttp };
