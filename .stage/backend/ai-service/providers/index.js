/**
 * Provider 注册表 — 工厂模式创建 Provider 实例
 * 新增 Provider 只需在此注册，业务层无需修改
 */

const { HunyuanProvider } = require('./hunyuan-provider');
const { DeepSeekProvider } = require('./deepseek-provider');
const { QwenProvider } = require('./qwen-provider');
const { KimiProvider } = require('./kimi-provider');
const { OpenAIProvider } = require('./openai-provider');
const { ZhipuProvider } = require('./zhipu-provider');

/** @type {Record<string, typeof import('./base-provider').BaseProvider>} */
const PROVIDER_REGISTRY = {
  hunyuan: HunyuanProvider,
  deepseek: DeepSeekProvider,
  qwen: QwenProvider,
  kimi: KimiProvider,
  openai: OpenAIProvider,
  zhipu: ZhipuProvider,
  bigmodel: ZhipuProvider,
  glm: ZhipuProvider,
};

/**
 * @param {object} config
 * @returns {import('./base-provider').BaseProvider}
 */
function createProvider(config) {
  const name = String(config.provider || 'hunyuan').toLowerCase();
  const ProviderClass = PROVIDER_REGISTRY[name] || HunyuanProvider;
  return new ProviderClass(config);
}

function listProviders() {
  return Object.keys(PROVIDER_REGISTRY);
}

module.exports = {
  createProvider,
  listProviders,
  PROVIDER_REGISTRY,
};
