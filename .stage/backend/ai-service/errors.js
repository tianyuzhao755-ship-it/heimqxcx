/**
 * AI Service 统一异常体系
 * 所有 Provider 与 AIService 层抛出的错误均继承自 AIServiceError。
 */

/** @typedef {'NOT_CONFIGURED'|'TIMEOUT'|'HTTP_ERROR'|'PARSE_ERROR'|'PROVIDER_ERROR'|'NOT_IMPLEMENTED'|'VALIDATION_ERROR'|'RETRY_EXHAUSTED'|'UNKNOWN'} AIErrorCode */

class AIServiceError extends Error {
  /**
   * @param {AIErrorCode} code
   * @param {string} message
   * @param {object} [details]
   */
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'AIServiceError';
    this.code = code;
    this.details = details;
    this.retryable = ['TIMEOUT', 'HTTP_ERROR', 'PROVIDER_ERROR', 'RETRY_EXHAUSTED'].includes(code)
      && details.retryable !== false;
  }

  toJSON() {
    return {
      code: this.code,
      message: this.message,
      details: this.details,
    };
  }
}

class AIValidationError extends AIServiceError {
  constructor(message, details = {}) {
    super('VALIDATION_ERROR', message, details);
    this.name = 'AIValidationError';
  }
}

class AINotConfiguredError extends AIServiceError {
  constructor(provider, details = {}) {
    super('NOT_CONFIGURED', `AI Provider「${provider}」未配置 API Key 或 Base URL`, {
      provider,
      ...details,
    });
    this.name = 'AINotConfiguredError';
    this.retryable = false;
  }
}

class AINotImplementedError extends AIServiceError {
  constructor(method, provider, details = {}) {
    super('NOT_IMPLEMENTED', `Provider「${provider}」暂未实现 ${method} 接口`, {
      method,
      provider,
      ...details,
    });
    this.name = 'AINotImplementedError';
    this.retryable = false;
  }
}

function isRetryableError(err) {
  if (err instanceof AIServiceError) return err.retryable;
  const msg = String(err?.message || err || '');
  if (/abort|timeout|ECONNRESET|ETIMEDOUT|fetch failed/i.test(msg)) return true;
  const status = err?.details?.status || err?.status;
  if ([408, 429, 500, 502, 503, 504].includes(status)) return true;
  return false;
}

function wrapUnknownError(err, context = {}) {
  if (err instanceof AIServiceError) return err;
  return new AIServiceError('UNKNOWN', err?.message || String(err), {
    ...context,
    originalName: err?.name,
    stack: err?.stack,
  });
}

module.exports = {
  AIServiceError,
  AIValidationError,
  AINotConfiguredError,
  AINotImplementedError,
  isRetryableError,
  wrapUnknownError,
};
