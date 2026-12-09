/**
 * Provider 基类 — 定义统一接口，所有 Provider 必须继承
 *
 * 接口：
 *   generate()   — 单轮文本生成（预留扩展：AI画像、推荐理由）
 *   chat()       — 多轮对话
 *   embedding()  — 向量嵌入（预留）
 *   image()      — 图像生成（预留）
 */

const { AINotConfiguredError, AINotImplementedError } = require('../errors');

class BaseProvider {
  /**
   * @param {object} config AIService 运行时配置
   */
  constructor(config) {
    this.config = config;
  }

  /** @returns {string} Provider 标识 */
  get name() {
    throw new Error('Provider 必须实现 name getter');
  }

  /** @returns {boolean} */
  isConfigured() {
    return !!(this.config.apiKey && this.config.baseUrl && this.config.model);
  }

  assertConfigured() {
    if (!this.isConfigured()) {
      throw new AINotConfiguredError(this.name, {
        baseUrl: this.config.baseUrl,
        model: this.config.model,
      });
    }
  }

  /**
   * 单轮文本生成
   * @param {import('../dto').AIGenerateRequest} request
   * @returns {Promise<import('../result').AIResult>}
   */
  async generate(request) {
    throw new AINotImplementedError('generate', this.name);
  }

  /**
   * 多轮对话
   * @param {import('../dto').AIChatRequest} request
   * @returns {Promise<import('../result').AIResult>}
   */
  async chat(request) {
    throw new AINotImplementedError('chat', this.name);
  }

  /**
   * 向量嵌入（预留 — 供 AI 学习 / Memory 使用）
   * @param {import('../dto').AIEmbeddingRequest} request
   * @returns {Promise<import('../result').AIResult>}
   */
  async embedding(request) {
    throw new AINotImplementedError('embedding', this.name);
  }

  /**
   * 图像生成（预留）
   * @param {import('../dto').AIImageRequest} request
   * @returns {Promise<import('../result').AIResult>}
   */
  async image(request) {
    throw new AINotImplementedError('image', this.name);
  }
}

module.exports = {
  BaseProvider,
};
