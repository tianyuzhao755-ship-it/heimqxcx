/**
 * AI Service HTTP 客户端
 * 封装 fetch：超时、重试、统一错误转换
 */

const { AIServiceError, isRetryableError, wrapUnknownError } = require('./errors');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * @param {object} opts
 * @param {string} opts.url
 * @param {object} opts.headers
 * @param {string|object} opts.body
 * @param {number} opts.timeoutMs
 * @param {number} [opts.maxRetries=0]
 * @param {number} [opts.retryDelayMs=1000]
 * @param {string} [opts.requestId]
 * @returns {Promise<{ ok: boolean, status: number, json: object, text: string, retries: number }>}
 */
async function httpRequest({
  url,
  headers = {},
  body,
  timeoutMs = 60000,
  maxRetries = 0,
  retryDelayMs = 1000,
  requestId = '',
}) {
  const payload = typeof body === 'string' ? body : JSON.stringify(body);
  let lastError = null;
  let retries = 0;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: payload,
        signal: controller.signal,
      });
      clearTimeout(timer);

      const text = await res.text().catch(() => '');
      let json = {};
      try {
        json = text ? JSON.parse(text) : {};
      } catch (_) {
        json = { raw: text };
      }

      if (!res.ok) {
        const err = new AIServiceError('HTTP_ERROR', `HTTP ${res.status}: ${text.slice(0, 300)}`, {
          status: res.status,
          requestId,
          url,
          retryable: [408, 429, 500, 502, 503, 504].includes(res.status),
        });
        if (attempt < maxRetries && err.retryable) {
          lastError = err;
          retries += 1;
          await sleep(retryDelayMs * attempt + retryDelayMs);
          continue;
        }
        throw err;
      }

      return { ok: true, status: res.status, json, text, retries };
    } catch (err) {
      clearTimeout(timer);
      const wrapped = wrapUnknownError(err, { requestId, url });
      if (wrapped.name === 'AbortError' || /abort/i.test(wrapped.message)) {
        lastError = new AIServiceError('TIMEOUT', `请求超时（${timeoutMs}ms）`, {
          requestId,
          url,
          timeoutMs,
          retryable: true,
        });
      } else {
        lastError = wrapped;
      }
      if (attempt < maxRetries && isRetryableError(lastError)) {
        retries += 1;
        await sleep(retryDelayMs * attempt + retryDelayMs);
        continue;
      }
      throw lastError;
    }
  }

  throw lastError || new AIServiceError('RETRY_EXHAUSTED', '重试次数已用尽', { requestId, retries });
}

module.exports = {
  httpRequest,
  sleep,
};
