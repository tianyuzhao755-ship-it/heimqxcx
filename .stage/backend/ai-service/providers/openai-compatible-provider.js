/**
 * OpenAI-Compatible Provider 基类
 * 适用于：Hunyuan / DeepSeek / Qwen / Kimi / OpenAI 等 chat/completions 兼容 API
 */

const { BaseProvider } = require('./base-provider');
const { httpRequest } = require('../http-client');
const { parseJsonContent, normalizeUsage } = require('../json-utils');
const { successResult } = require('../result');
const { AIServiceError } = require('../errors');
const { buildChatMessages } = require('../dto');

class OpenAICompatibleProvider extends BaseProvider {
  /** @returns {string} */
  get chatCompletionsPath() {
    return '/chat/completions';
  }

  /** @returns {string} */
  get completionsPath() {
    return '/completions';
  }

  /** @returns {string} */
  get embeddingsPath() {
    return '/embeddings';
  }

  buildUrl(path) {
    return `${this.config.baseUrl}${path}`;
  }

  buildHeaders() {
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${this.config.apiKey}`,
    };
  }

  buildChatBody({ messages, temperature, maxTokens, jsonMode, model }) {
    const body = {
      model: model || this.config.model,
      temperature: temperature ?? this.config.temperature,
      max_tokens: maxTokens ?? this.config.maxTokens,
      messages,
    };
    if (jsonMode) {
      body.response_format = { type: 'json_object' };
    }
    return body;
  }

  extractChatContent(data) {
    return data?.choices?.[0]?.message?.content || '';
  }

  extractCompletionContent(data) {
    return data?.choices?.[0]?.text || '';
  }

  /**
   * @param {object} params
   * @returns {Promise<{ content: string, usage: object, raw: object, retries: number }>}
   */
  async postChatCompletions(params) {
    this.assertConfigured();
    const {
      messages,
      temperature,
      maxTokens,
      jsonMode = this.config.jsonMode,
      requestId,
      model,
    } = params;

    const url = this.buildUrl(this.chatCompletionsPath);
    const headers = this.buildHeaders();

    const doRequest = async (withJsonMode) => {
      const body = this.buildChatBody({ messages, temperature, maxTokens, jsonMode: withJsonMode, model });
      return httpRequest({
        url,
        headers,
        body,
        timeoutMs: this.config.timeoutMs,
        maxRetries: this.config.retryMax,
        retryDelayMs: this.config.retryDelayMs,
        requestId,
      });
    };

    let res;
    if (jsonMode) {
      try {
        res = await doRequest(true);
      } catch (err) {
        const status = err.details?.status;
        const errText = String(err.message || '');
        if (status === 400 || status === 422 || /response_format|json_object/i.test(errText)) {
          res = await doRequest(false);
        } else {
          throw err;
        }
      }
    } else {
      res = await doRequest(false);
    }

    const content = this.extractChatContent(res.json);
    if (!content && res.json?.error) {
      throw new AIServiceError('PROVIDER_ERROR', res.json.error.message || 'Provider 返回错误', {
        provider: this.name,
        raw: res.json.error,
        requestId,
      });
    }

    return {
      content,
      usage: normalizeUsage(res.json?.usage),
      raw: res.json,
      retries: res.retries || 0,
      model: model || this.config.model,
    };
  }

  /**
   * @param {import('../dto').AIGenerateRequest} request
   */
  async generate(request) {
    const messages = [];
    if (request.system) messages.push({ role: 'system', content: request.system });
    messages.push({ role: 'user', content: String(request.prompt || '') });

    const started = Date.now();
    const result = await this.postChatCompletions({
      messages,
      temperature: request.temperature,
      maxTokens: request.maxTokens,
      jsonMode: request.jsonMode ?? this.config.jsonMode,
      requestId: request.requestId,
    });

    const jsonMode = request.jsonMode ?? this.config.jsonMode;
    let parsed = null;
    if (jsonMode) {
      try {
        parsed = parseJsonContent(result.content);
      } catch (_) {
        parsed = null;
      }
    }

    return successResult({
      data: {
        content: result.content,
        json: parsed,
      },
      usage: result.usage,
      meta: {
        requestId: request.requestId,
        provider: this.name,
        model: result.model || this.config.model,
        route: result.route || undefined,
        latencyMs: Date.now() - started,
        retries: result.retries,
        timestamp: new Date().toISOString(),
        method: 'generate',
        scene: request.scene || '',
      },
    });
  }

  /**
   * @param {import('../dto').AIChatRequest} request
   */
  async chat(request) {
    const messages = buildChatMessages(request);
    const started = Date.now();
    const jsonMode = request.jsonMode ?? this.config.jsonMode;

    const result = await this.postChatCompletions({
      messages,
      temperature: request.temperature,
      maxTokens: request.maxTokens,
      jsonMode,
      requestId: request.requestId,
    });

    let parsed = null;
    if (jsonMode) {
      try {
        parsed = parseJsonContent(result.content);
      } catch (_) {
        parsed = null;
      }
    }

    const assistantMessage = { role: 'assistant', content: result.content };
    return successResult({
      data: {
        content: result.content,
        json: parsed,
        messages: [...messages, assistantMessage],
      },
      usage: result.usage,
      meta: {
        requestId: request.requestId,
        provider: this.name,
        model: result.model || this.config.model,
        route: result.route || undefined,
        latencyMs: Date.now() - started,
        retries: result.retries,
        timestamp: new Date().toISOString(),
        method: 'chat',
        scene: request.scene || '',
      },
    });
  }

  /**
   * 向量嵌入 — OpenAI-compatible /embeddings（预留实现）
   * @param {import('../dto').AIEmbeddingRequest} request
   */
  async embedding(request) {
    this.assertConfigured();
    const started = Date.now();
    const input = request.input;
    const url = this.buildUrl(this.embeddingsPath);
    const res = await httpRequest({
      url,
      headers: this.buildHeaders(),
      body: {
        model: this.config.model,
        input,
      },
      timeoutMs: this.config.timeoutMs,
      maxRetries: this.config.retryMax,
      retryDelayMs: this.config.retryDelayMs,
      requestId: request.requestId,
    });

    const embeddings = (res.json?.data || []).map((d) => d.embedding);
    return successResult({
      data: {
        embeddings,
        raw: res.json,
      },
      usage: normalizeUsage(res.json?.usage),
      meta: {
        requestId: request.requestId,
        provider: this.name,
        model: this.config.model,
        latencyMs: Date.now() - started,
        retries: res.retries || 0,
        timestamp: new Date().toISOString(),
        method: 'embedding',
        scene: request.scene || '',
      },
    });
  }
}

module.exports = {
  OpenAICompatibleProvider,
};
