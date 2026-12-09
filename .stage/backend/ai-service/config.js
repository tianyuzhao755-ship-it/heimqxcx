/**
 * AI Service 配置管理
 * 支持 application.yml + 环境变量，支持热加载
 */

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const CONFIG_PATH = path.join(__dirname, 'application.yml');

/** @type {object|null} */
let cachedYaml = null;
/** @type {number} */
let lastLoadedAt = 0;

const PROVIDER_ENV_KEYS = {
  hunyuan: {
    apiKey: ['HUNYUAN_API_KEY', 'TENCENT_AI_API_KEY', 'MATCH_AI_API_KEY', 'AI_API_KEY'],
    baseUrl: ['HUNYUAN_BASE_URL', 'TENCENT_AI_BASE_URL', 'MATCH_AI_BASE_URL', 'AI_BASE_URL'],
    model: ['HUNYUAN_MODEL', 'TENCENT_AI_MODEL', 'MATCH_AI_MODEL', 'AI_MODEL'],
  },
  deepseek: {
    apiKey: ['DEEPSEEK_API_KEY', 'AI_API_KEY', 'MATCH_AI_API_KEY'],
    baseUrl: ['DEEPSEEK_BASE_URL', 'AI_BASE_URL', 'MATCH_AI_BASE_URL'],
    model: ['DEEPSEEK_MODEL', 'AI_MODEL', 'MATCH_AI_MODEL'],
  },
  qwen: {
    apiKey: ['QWEN_API_KEY', 'DASHSCOPE_API_KEY', 'AI_API_KEY', 'MATCH_AI_API_KEY'],
    baseUrl: ['QWEN_BASE_URL', 'DASHSCOPE_BASE_URL', 'AI_BASE_URL', 'MATCH_AI_BASE_URL'],
    model: ['QWEN_MODEL', 'DASHSCOPE_MODEL', 'AI_MODEL', 'MATCH_AI_MODEL'],
  },
  kimi: {
    apiKey: ['KIMI_API_KEY', 'MOONSHOT_API_KEY', 'AI_API_KEY', 'MATCH_AI_API_KEY'],
    baseUrl: ['KIMI_BASE_URL', 'MOONSHOT_BASE_URL', 'AI_BASE_URL', 'MATCH_AI_BASE_URL'],
    model: ['KIMI_MODEL', 'MOONSHOT_MODEL', 'AI_MODEL', 'MATCH_AI_MODEL'],
  },
  openai: {
    apiKey: ['OPENAI_API_KEY', 'AI_API_KEY', 'MATCH_AI_API_KEY'],
    baseUrl: ['OPENAI_BASE_URL', 'AI_BASE_URL', 'MATCH_AI_BASE_URL'],
    model: ['OPENAI_MODEL', 'AI_MODEL', 'MATCH_AI_MODEL'],
  },
  zhipu: {
    apiKey: ['ZHIPU_API_KEY', 'BIGMODEL_API_KEY', 'GLM_API_KEY', 'AI_API_KEY', 'MATCH_AI_API_KEY'],
    baseUrl: ['ZHIPU_BASE_URL', 'BIGMODEL_BASE_URL', 'GLM_BASE_URL', 'AI_BASE_URL', 'MATCH_AI_BASE_URL'],
    model: ['ZHIPU_MODEL', 'BIGMODEL_MODEL', 'GLM_MODEL', 'AI_MODEL', 'MATCH_AI_MODEL'],
  },
};

const PROVIDER_ALIASES = {
  bigmodel: 'zhipu',
  glm: 'zhipu',
};

const SUPPORTED_PROVIDERS = Object.keys(PROVIDER_ENV_KEYS);

function readEnv(keys, fallback = '') {
  const list = Array.isArray(keys) ? keys : [keys];
  for (const key of list) {
    const val = String(process.env[key] || '').trim();
    if (val) return val;
  }
  return fallback;
}

function loadYamlFile() {
  try {
    if (!fs.existsSync(CONFIG_PATH)) return {};
    const raw = fs.readFileSync(CONFIG_PATH, 'utf8');
    const parsed = yaml.load(raw) || {};
    cachedYaml = parsed;
    lastLoadedAt = Date.now();
    return parsed;
  } catch (err) {
    console.warn('[ai-service:config] 加载 application.yml 失败:', err.message);
    return cachedYaml || {};
  }
}

function getYamlConfig() {
  return cachedYaml || loadYamlFile();
}

function initHotReload() {
  if (!fs.existsSync(CONFIG_PATH)) return;
  fs.watchFile(CONFIG_PATH, { interval: 2000 }, () => {
    console.info('[ai-service:config] 检测到 application.yml 变更，热加载配置');
    loadYamlFile();
  });
}

/**
 * 解析当前生效配置
 * @returns {object}
 */
function normalizeProvider(name) {
  const raw = String(name || '').trim().toLowerCase();
  return PROVIDER_ALIASES[raw] || raw;
}

function getConfig() {
  const yamlCfg = getYamlConfig();
  const ai = yamlCfg.ai || {};
  const provider = normalizeProvider(
    readEnv(['AI_PROVIDER'], ai.provider || 'hunyuan')
  );

  const providerDefaults = (ai.providers && ai.providers[provider]) || {};
  const envKeys = PROVIDER_ENV_KEYS[provider] || PROVIDER_ENV_KEYS.hunyuan;

  const apiKey = readEnv(envKeys.apiKey, ai.apiKey || '');
  const baseUrl = String(
    readEnv(envKeys.baseUrl, ai.baseUrl || providerDefaults.baseUrl || '')
  ).trim().replace(/\/$/, '');
  const model = readEnv(envKeys.model, ai.model || providerDefaults.model || '');

  const temperature = parseFloat(
    readEnv(['AI_TEMPERATURE'], String(ai.temperature ?? 0.2))
  );
  const maxTokens = Math.max(
    1,
    parseInt(readEnv(['AI_MAX_TOKENS'], String(ai.maxTokens ?? 4096)), 10) || 4096
  );
  const timeoutMs = Math.max(
    1000,
    parseInt(readEnv(['AI_TIMEOUT_MS'], String(ai.timeoutMs ?? 60000)), 10) || 60000
  );
  const retryMax = Math.max(
    0,
    parseInt(readEnv(['AI_RETRY_MAX'], String(ai.retryMax ?? 2)), 10) || 0
  );
  const retryDelayMs = Math.max(
    200,
    parseInt(readEnv(['AI_RETRY_DELAY_MS'], String(ai.retryDelayMs ?? 1000)), 10) || 1000
  );
  const jsonMode = readEnv(['AI_JSON_MODE'], String(ai.jsonMode ?? true)) !== 'false';
  const verboseLog = readEnv(['AI_VERBOSE_LOG'], String(ai.verboseLog ?? false)) === 'true';

  const zhipuDefaults = (ai.providers && ai.providers.zhipu) || {};
  const zhipuPrimaryModel = provider === 'zhipu'
    ? readEnv(['ZHIPU_MODEL', 'BIGMODEL_MODEL', 'GLM_MODEL', 'AI_MODEL'], model || zhipuDefaults.model || 'glm-4.7-flash')
    : '';
  const zhipuFallbackModel = provider === 'zhipu'
    ? readEnv(['ZHIPU_MODEL_FALLBACK', 'ZHIPU_FALLBACK_MODEL'], zhipuDefaults.fallbackModel || 'glm-4-flash')
    : '';
  const zhipuPrimaryConcurrency = provider === 'zhipu'
    ? Math.max(1, parseInt(readEnv(['ZHIPU_PRIMARY_CONCURRENCY'], String(zhipuDefaults.primaryConcurrency ?? 1)), 10) || 1)
    : 1;
  const zhipuDualModelEnabled = provider === 'zhipu'
    ? readEnv(['ZHIPU_DUAL_MODEL_ENABLED'], String(zhipuDefaults.dualModelEnabled ?? true)) !== 'false'
    : false;

  const effectiveModel = provider === 'zhipu' && zhipuPrimaryModel ? zhipuPrimaryModel : model;

  return {
    provider: SUPPORTED_PROVIDERS.includes(provider) ? provider : 'hunyuan',
    apiKey,
    baseUrl,
    model: effectiveModel,
    temperature: Number.isFinite(temperature) ? temperature : 0.2,
    maxTokens,
    timeoutMs,
    retryMax,
    retryDelayMs,
    jsonMode,
    verboseLog,
    zhipuPrimaryModel: zhipuPrimaryModel || effectiveModel,
    zhipuFallbackModel,
    zhipuPrimaryConcurrency,
    zhipuDualModelEnabled,
    supportedProviders: SUPPORTED_PROVIDERS,
    configPath: CONFIG_PATH,
    lastLoadedAt,
  };
}

function isConfigured(cfg = getConfig()) {
  return !!(cfg.apiKey && cfg.baseUrl && cfg.model);
}

function getPublicStatus(cfg = getConfig()) {
  const status = {
    configured: isConfigured(cfg),
    provider: cfg.provider,
    model: cfg.model,
    baseUrl: cfg.baseUrl,
    temperature: cfg.temperature,
    maxTokens: cfg.maxTokens,
    timeoutMs: cfg.timeoutMs,
    retryMax: cfg.retryMax,
    jsonMode: cfg.jsonMode,
    supportedProviders: cfg.supportedProviders,
    configPath: cfg.configPath,
    lastLoadedAt: cfg.lastLoadedAt,
    note: isConfigured(cfg)
      ? 'AI Service 已配置，业务层请通过 AIService 调用'
      : 'AI Service 未配置 API Key，调用将返回 NOT_CONFIGURED',
  };

  if (cfg.provider === 'zhipu') {
    let primaryInflight = 0;
    try {
      primaryInflight = require('./providers/zhipu-provider').getPrimaryInflightCount();
    } catch (_) {}
    status.zhipuDualModel = {
      enabled: cfg.zhipuDualModelEnabled,
      primaryModel: cfg.zhipuPrimaryModel || cfg.model,
      fallbackModel: cfg.zhipuFallbackModel,
      primaryConcurrency: cfg.zhipuPrimaryConcurrency,
      primaryInflight,
      strategy: '主模型免费通道占满或 429 时自动切备模型',
    };
    if (isConfigured(cfg) && cfg.zhipuDualModelEnabled) {
      status.note = `智谱双模型：优先 ${cfg.zhipuPrimaryModel}（${cfg.zhipuPrimaryConcurrency} 并发），备援 ${cfg.zhipuFallbackModel}`;
    }
  }

  return status;
}

// 模块加载时初始化
loadYamlFile();
initHotReload();

module.exports = {
  getConfig,
  isConfigured,
  getPublicStatus,
  reload: loadYamlFile,
  SUPPORTED_PROVIDERS,
  CONFIG_PATH,
};
