/**
 * 智谱 BigModel Provider — OpenAI-compatible v4 chat/completions
 * 端点：https://open.bigmodel.cn/api/paas/v4/chat/completions
 *
 * 双模型调度（免费通道）：
 *   - 主模型 glm-4.7-flash：免费，仅 1 并发
 *   - 备模型 glm-4-flash：主模型槽位占满或 429 时自动切换
 */

const { OpenAICompatibleProvider } = require('./openai-compatible-provider');

/** 进程内主模型并发计数（createProvider 每次新建实例，须模块级共享） */
const primaryInflight = { count: 0 };

function isConcurrencyOrRateLimit(err) {
  const status = err?.details?.status;
  if (status === 429) return true;
  const msg = String(err?.message || '');
  return /429|并发|rate.?limit|too many|quota/i.test(msg);
}

class ZhipuProvider extends OpenAICompatibleProvider {
  get name() {
    return 'zhipu';
  }

  get primaryModel() {
    return this.config.zhipuPrimaryModel || this.config.model;
  }

  get fallbackModel() {
    return this.config.zhipuFallbackModel || 'glm-4-flash';
  }

  get primaryConcurrency() {
    return Math.max(1, Number(this.config.zhipuPrimaryConcurrency) || 1);
  }

  get dualModelEnabled() {
    return this.config.zhipuDualModelEnabled !== false && !!this.fallbackModel;
  }

  tryAcquirePrimary() {
    if (primaryInflight.count < this.primaryConcurrency) {
      primaryInflight.count += 1;
      return true;
    }
    return false;
  }

  releasePrimary() {
    primaryInflight.count = Math.max(0, primaryInflight.count - 1);
  }

  /**
   * @param {object} params
   * @returns {Promise<{ content: string, usage: object, raw: object, retries: number, model: string, route?: string }>}
   */
  async postChatCompletions(params) {
    if (!this.dualModelEnabled) {
      const result = await super.postChatCompletions(params);
      return { ...result, route: 'single' };
    }

    const acquired = this.tryAcquirePrimary();
    if (!acquired) {
      const result = await super.postChatCompletions({
        ...params,
        model: this.fallbackModel,
      });
      return { ...result, route: 'fallback_busy' };
    }

    try {
      try {
        const result = await super.postChatCompletions({
          ...params,
          model: this.primaryModel,
        });
        return { ...result, route: 'primary' };
      } catch (err) {
        if (!isConcurrencyOrRateLimit(err)) throw err;
        const result = await super.postChatCompletions({
          ...params,
          model: this.fallbackModel,
        });
        return { ...result, route: 'fallback_rate_limit' };
      }
    } finally {
      this.releasePrimary();
    }
  }
}

function getPrimaryInflightCount() {
  return primaryInflight.count;
}

module.exports = {
  ZhipuProvider,
  getPrimaryInflightCount,
};
