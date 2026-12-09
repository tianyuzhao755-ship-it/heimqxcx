/**
 * AIService — 统一 AI 服务入口（单例）
 *
 * 架构：
 *   业务层 → AIService → Provider → 第三方 API
 *
 * 所有 AI 调用必须经过本模块，禁止业务层直接请求第三方 API。
 * 切换 Provider / Model 只需修改 application.yml 或环境变量，无需改业务代码。
 *
 * 统一能力：请求封装、JSON 解析、异常处理、超时、重试、日志、Token 统计、耗时、请求 ID
 *
 * @example
 * const aiService = require('./ai-service');
 * const result = await aiService.chatJson({
 *   scene: 'match-analysis',
 *   system: '你是婚恋分析助手',
 *   user: '请分析这对会员的匹配度，返回 JSON',
 * });
 * if (result.ok) console.log(result.data.json);
 */

const config = require('./config');
const matchAiRuntime = require('../match-ai-runtime');
const { createProvider } = require('./providers');
const { generateRequestId } = require('./request-id');
const { successResult, failureResult } = require('./result');
const { logCall, getRecentLogs, getStatsSummary, resetStats } = require('./logger');
const { AIValidationError, AINotConfiguredError, wrapUnknownError } = require('./errors');

class AIService {
  /**
   * 获取当前运行时配置（只读快照）
   */
  getConfig() {
    return config.getConfig();
  }

  /** 是否已配置 API Key（可调用 AI）；匹配 scene 另查 MATCH_AI_PROVIDER */
  isConfigured(scene) {
    if (scene && matchAiRuntime.isMatchAiScene(scene)) {
      return matchAiRuntime.isMatchAiConfigured();
    }
    if (config.isConfigured()) return true;
    return matchAiRuntime.isMatchAiConfigured();
  }

  /** 向后兼容别名 */
  isEnabled() {
    return this.isConfigured();
  }

  /** 管理端状态摘要 */
  getStatus() {
    return {
      ...config.getPublicStatus(),
      stats: getStatsSummary().totals,
    };
  }

  /** Token / 成本统计 */
  getStats() {
    return getStatsSummary();
  }

  /** 最近调用日志 */
  getRecentLogs(limit = 50) {
    return getRecentLogs(limit);
  }

  /** 热加载 application.yml */
  reloadConfig() {
    return config.reload();
  }

  /**
   * 内部统一调度
   * @param {'generate'|'chat'|'embedding'|'image'} method
   * @param {object} request
   * @returns {Promise<import('./result').AIResult>}
   */
  async invoke(method, request = {}) {
    const requestId = request.requestId || generateRequestId();
    const scene = request.scene || '';
    const cfg = matchAiRuntime.resolveInvokeConfig(scene, config.getConfig());
    const started = Date.now();
    let retries = 0;

    try {
      const provider = createProvider(cfg);

      if (!provider.isConfigured()) {
        throw new AINotConfiguredError(cfg.provider);
      }

      if (typeof provider[method] !== 'function') {
        throw new AIValidationError(`未知 AI 方法: ${method}`);
      }

      const result = await provider[method]({ ...request, requestId });
      retries = result.meta?.retries || 0;

      logCall({
        requestId,
        provider: cfg.provider,
        model: result.meta?.model || cfg.model,
        method,
        scene,
        ok: true,
        latencyMs: result.meta?.latencyMs ?? (Date.now() - started),
        retries,
        usage: result.usage,
        verbose: cfg.verboseLog,
        meta: { ...(request.metadata || {}), route: result.meta?.route },
      });

      return result;
    } catch (err) {
      const wrapped = wrapUnknownError(err, { method, scene, requestId });
      const latencyMs = Date.now() - started;

      logCall({
        requestId,
        provider: cfg.provider,
        model: cfg.model,
        method,
        scene,
        ok: false,
        latencyMs,
        retries,
        usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
        error: wrapped,
        verbose: cfg.verboseLog,
        meta: request.metadata || {},
      });

      return failureResult(wrapped, {
        requestId,
        provider: cfg.provider,
        model: cfg.model,
        latencyMs,
        retries,
        timestamp: new Date().toISOString(),
        method,
        scene,
      });
    }
  }

  /**
   * 单轮文本生成
   * @param {import('./dto').AIGenerateRequest} request
   * @returns {Promise<import('./result').AIResult>}
   */
  async generate(request) {
    if (!request?.prompt) {
      return failureResult(new AIValidationError('generate 需要 prompt 参数'));
    }
    return this.invoke('generate', request);
  }

  /**
   * 多轮对话
   * @param {import('./dto').AIChatRequest} request
   * @returns {Promise<import('./result').AIResult>}
   */
  async chat(request) {
    if (!request?.messages?.length && !request?.system) {
      return failureResult(new AIValidationError('chat 需要 messages 或 system 参数'));
    }
    return this.invoke('chat', request);
  }

  /**
   * 便捷方法：单轮 JSON 对话（匹配分析、画像等场景常用）
   * @param {object} params
   * @param {string} params.system
   * @param {string} params.user
   * @param {string} [params.scene]
   * @param {number} [params.temperature]
   * @param {object} [params.metadata]
   * @returns {Promise<import('./result').AIResult>} data.json 为解析后的对象
   */
  async chatJson(params) {
    const { system, user, scene, temperature, metadata, maxTokens, requestId } = params || {};
    if (!user) {
      return failureResult(new AIValidationError('chatJson 需要 user 参数'));
    }
    const messages = [{ role: 'user', content: String(user) }];
    const result = await this.chat({
      system,
      messages,
      scene,
      temperature,
      maxTokens,
      metadata,
      requestId,
      jsonMode: true,
    });
    if (!result.ok) return result;

    // 若 Provider 未解析 JSON，在此二次解析
    if (result.data && result.data.json == null && result.data.content) {
      try {
        const { parseJsonContent } = require('./json-utils');
        result.data.json = parseJsonContent(result.data.content);
      } catch (parseErr) {
        return failureResult(parseErr, result.meta);
      }
    }
    return successResult({
      data: result.data,
      usage: result.usage,
      meta: result.meta,
    });
  }

  /**
   * 向量嵌入（预留 — AI 学习 / 长期 Memory）
   * @param {import('./dto').AIEmbeddingRequest} request
   * @returns {Promise<import('./result').AIResult>}
   */
  async embedding(request) {
    if (!request?.input) {
      return failureResult(new AIValidationError('embedding 需要 input 参数'));
    }
    return this.invoke('embedding', request);
  }

  /**
   * 图像生成（预留 — 仅 openai Provider 已实现）
   * @param {import('./dto').AIImageRequest} request
   * @returns {Promise<import('./result').AIResult>}
   */
  async image(request) {
    if (!request?.prompt) {
      return failureResult(new AIValidationError('image 需要 prompt 参数'));
    }
    return this.invoke('image', request);
  }
}

/** 全局单例 */
const aiService = new AIService();

module.exports = aiService;
module.exports.AIService = AIService;
module.exports.config = config;
module.exports.errors = require('./errors');
module.exports.result = require('./result');
module.exports.providers = require('./providers');
module.exports.logger = require('./logger');
module.exports.resetStats = resetStats;
