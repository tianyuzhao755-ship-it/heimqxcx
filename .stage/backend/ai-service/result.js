/**
 * AI Service 统一返回对象 AIResult
 * 业务层只依赖此结构，不感知具体 Provider 实现。
 */

const { wrapUnknownError } = require('./errors');

/**
 * @typedef {object} AIUsage
 * @property {number} promptTokens
 * @property {number} completionTokens
 * @property {number} totalTokens
 */

/**
 * @typedef {object} AIMeta
 * @property {string} requestId
 * @property {string} provider
 * @property {string} model
 * @property {number} latencyMs
 * @property {number} retries
 * @property {string} timestamp
 * @property {string} [method]
 * @property {string} [scene]
 */

/**
 * @typedef {object} AIErrorInfo
 * @property {string} code
 * @property {string} message
 * @property {object} [details]
 */

class AIResult {
  /**
   * @param {object} params
   * @param {boolean} params.ok
   * @param {string} [params.code]
   * @param {string} [params.message]
   * @param {*} [params.data]
   * @param {AIUsage} [params.usage]
   * @param {AIMeta} [params.meta]
   * @param {AIErrorInfo|null} [params.error]
   */
  constructor({
    ok,
    code = ok ? 'OK' : 'ERROR',
    message = '',
    data = null,
    usage = null,
    meta = null,
    error = null,
  }) {
    this.ok = !!ok;
    this.code = code;
    this.message = message;
    this.data = data;
    this.usage = usage || { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
    this.meta = meta;
    this.error = error;
  }

  /** @returns {object} 可序列化 JSON */
  toJSON() {
    return {
      ok: this.ok,
      code: this.code,
      message: this.message,
      data: this.data,
      usage: this.usage,
      meta: this.meta,
      error: this.error,
    };
  }

  /** 成功时返回解析后的 JSON 数据，失败时抛错 */
  unwrap() {
    if (!this.ok) {
      const err = new Error(this.error?.message || this.message || 'AI 调用失败');
      err.code = this.error?.code || this.code;
      err.details = this.error?.details || {};
      err.aiResult = this;
      throw err;
    }
    return this.data;
  }
}

/**
 * @param {object} params
 * @returns {AIResult}
 */
function successResult({
  data,
  usage,
  meta,
  message = 'success',
  code = 'OK',
}) {
  return new AIResult({
    ok: true,
    code,
    message,
    data,
    usage,
    meta,
    error: null,
  });
}

/**
 * @param {Error|object} err
 * @param {object} [meta]
 * @returns {AIResult}
 */
function failureResult(err, meta = null) {
  const wrapped = wrapUnknownError(err, meta || {});
  return new AIResult({
    ok: false,
    code: wrapped.code || 'ERROR',
    message: wrapped.message,
    data: null,
    usage: meta?.usage || { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
    meta,
    error: wrapped.toJSON(),
  });
}

module.exports = {
  AIResult,
  successResult,
  failureResult,
};
