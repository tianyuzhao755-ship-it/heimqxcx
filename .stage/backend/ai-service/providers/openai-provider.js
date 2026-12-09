/**
 * OpenAI Provider
 */

const { OpenAICompatibleProvider } = require('./openai-compatible-provider');
const { AIServiceError } = require('../errors');
const { successResult } = require('../result');

class OpenAIProvider extends OpenAICompatibleProvider {
  get name() {
    return 'openai';
  }

  /**
   * 图像生成 — 预留接口，调用 OpenAI /v1/images/generations
   * @param {import('../dto').AIImageRequest} request
   */
  async image(request) {
    this.assertConfigured();
    const started = Date.now();
    const { httpRequest } = require('../http-client');
    const url = `${this.config.baseUrl}/images/generations`;
    const res = await httpRequest({
      url,
      headers: this.buildHeaders(),
      body: {
        model: request.model || 'dall-e-3',
        prompt: String(request.prompt || ''),
        n: request.n || 1,
        size: request.size || '1024x1024',
      },
      timeoutMs: this.config.timeoutMs,
      maxRetries: this.config.retryMax,
      retryDelayMs: this.config.retryDelayMs,
      requestId: request.requestId,
    });

    const images = (res.json?.data || []).map((d) => d.url || d.b64_json).filter(Boolean);
    if (!images.length) {
      throw new AIServiceError('PROVIDER_ERROR', '图像生成未返回有效数据', {
        provider: this.name,
        raw: res.json,
      });
    }

    return successResult({
      data: { images, raw: res.json },
      usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      meta: {
        requestId: request.requestId,
        provider: this.name,
        model: request.model || 'dall-e-3',
        latencyMs: Date.now() - started,
        retries: res.retries || 0,
        timestamp: new Date().toISOString(),
        method: 'image',
        scene: request.scene || '',
      },
    });
  }
}

module.exports = { OpenAIProvider };
