/**
 * 管理平台 · 匹配 AI 运行时
 * 默认智谱 BigModel 双模型（glm-4.7-flash + glm-4-flash），与跟进 AI 一致。
 *
 * 环境变量：
 *   MATCH_AI_PROVIDER=zhipu（默认）
 *   MATCH_REASON_AI_PROVIDER（向后兼容，优先级低于 MATCH_AI_PROVIDER）
 *   ZHIPU_API_KEY / ZHIPU_MODEL / ZHIPU_MODEL_FALLBACK / ZHIPU_PRIMARY_CONCURRENCY
 */

const aiConfig = require('./ai-service/config');

const MATCH_AI_SCENES = new Set([
  'match-recommendation-reason',
  'match_decision_consultant',
  'match-ai-reason',
  'match-system-optimizer',
  'match-system-week-optimizer',
  'tuesday-match-reason',
  'tuesday-fit-reason',
  'tuesday-match-intelligence',
  'match-quality-analyzer',
  'ai-candidate-ranking-assistant',
  'ai-mismatch-detector',
  'relationship-risk-analyzer',
  'relationship-risk-predictor',
  'relationship-success-predictor',
  'real-preference-analyzer',
]);

const MATCH_SCENE_RE = /match|tuesday-match|tuesday_ai|candidate-ranking|mismatch|relationship-risk|relationship-success|real-preference/i;

const PROVIDER_ENV_KEYS = {
  deepseek: {
    apiKey: ['DEEPSEEK_API_KEY', 'AI_API_KEY', 'MATCH_AI_API_KEY'],
    baseUrl: ['DEEPSEEK_BASE_URL', 'AI_BASE_URL', 'MATCH_AI_BASE_URL'],
    model: ['DEEPSEEK_MODEL', 'AI_MODEL', 'MATCH_AI_MODEL'],
  },
  hunyuan: {
    apiKey: ['HUNYUAN_API_KEY', 'TENCENT_AI_API_KEY', 'MATCH_AI_API_KEY', 'AI_API_KEY'],
    baseUrl: ['HUNYUAN_BASE_URL', 'TENCENT_AI_BASE_URL', 'MATCH_AI_BASE_URL', 'AI_BASE_URL'],
    model: ['HUNYUAN_MODEL', 'TENCENT_AI_MODEL', 'MATCH_AI_MODEL', 'AI_MODEL'],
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
};

function readEnv(keys, fallback = '') {
  const list = Array.isArray(keys) ? keys : [keys];
  for (const key of list) {
    const val = String(process.env[key] || '').trim();
    if (val) return val;
  }
  return fallback;
}

function normalizeMatchAiProvider() {
  const raw = String(
    process.env.MATCH_AI_PROVIDER
    || process.env.MATCH_REASON_AI_PROVIDER
    || 'zhipu'
  ).trim().toLowerCase();
  if (raw === 'bigmodel' || raw === 'glm') return 'zhipu';
  return raw;
}

function getMatchAiProvider() {
  return normalizeMatchAiProvider();
}

const MATCH_DECISION_SCENE = 'match_decision_consultant';

function getMatchDecisionFastModel() {
  return String(
    process.env.MATCH_DECISION_AI_MODEL
    || process.env.MATCH_TOP3_AI_MODEL
    || 'glm-4-flash'
  ).trim();
}

function isMatchDecisionFastScene(scene) {
  return String(scene || '').trim().toLowerCase() === MATCH_DECISION_SCENE;
}

function applyMatchDecisionFastConfig(cfg) {
  const fastModel = getMatchDecisionFastModel();
  const maxConc = Math.max(
    3,
    parseInt(process.env.MATCH_DECISION_AI_CONCURRENCY || process.env.MATCH_TOP3_AI_CONCURRENCY || '3', 10) || 3
  );
  return {
    ...cfg,
    model: fastModel,
    zhipuPrimaryModel: fastModel,
    zhipuFallbackModel: fastModel,
    zhipuDualModelEnabled: false,
    zhipuPrimaryConcurrency: maxConc,
  };
}

function isMatchAiScene(scene) {
  const s = String(scene || '').trim().toLowerCase();
  if (!s) return false;
  if (MATCH_AI_SCENES.has(s)) return true;
  return MATCH_SCENE_RE.test(s);
}

function buildZhipuMatchConfig(base) {
  const cfg = base || aiConfig.getConfig();
  const apiKey = String(
    process.env.ZHIPU_API_KEY
    || process.env.BIGMODEL_API_KEY
    || process.env.GLM_API_KEY
    || process.env.MATCH_AI_API_KEY
    || process.env.AI_API_KEY
    || ''
  ).trim();
  const baseUrl = String(
    process.env.ZHIPU_BASE_URL
    || process.env.BIGMODEL_BASE_URL
    || cfg.baseUrl
    || 'https://open.bigmodel.cn/api/paas/v4'
  ).trim().replace(/\/$/, '');
  const primaryModel = String(
    process.env.ZHIPU_MODEL
    || process.env.BIGMODEL_MODEL
    || cfg.zhipuPrimaryModel
    || 'glm-4.7-flash'
  ).trim();
  const fallbackModel = String(
    process.env.ZHIPU_MODEL_FALLBACK
    || process.env.ZHIPU_FALLBACK_MODEL
    || cfg.zhipuFallbackModel
    || 'glm-4-flash'
  ).trim();

  return {
    ...cfg,
    provider: 'zhipu',
    apiKey,
    baseUrl,
    model: primaryModel,
    zhipuPrimaryModel: primaryModel,
    zhipuFallbackModel: fallbackModel,
    zhipuPrimaryConcurrency: Math.max(
      1,
      parseInt(
        process.env.ZHIPU_PRIMARY_CONCURRENCY
        || String(cfg.zhipuPrimaryConcurrency || 1),
        10
      ) || 1
    ),
    zhipuDualModelEnabled: process.env.ZHIPU_DUAL_MODEL_ENABLED !== 'false'
      && cfg.zhipuDualModelEnabled !== false,
  };
}

function buildProviderMatchConfig(provider, base) {
  const cfg = base || aiConfig.getConfig();
  const envKeys = PROVIDER_ENV_KEYS[provider];
  if (!envKeys) return { ...cfg, provider };
  return {
    ...cfg,
    provider,
    apiKey: readEnv(envKeys.apiKey, cfg.apiKey || ''),
    baseUrl: String(readEnv(envKeys.baseUrl, cfg.baseUrl || '')).trim().replace(/\/$/, ''),
    model: readEnv(envKeys.model, cfg.model || ''),
  };
}

function isZhipuMatchAiConfigured() {
  const cfg = buildZhipuMatchConfig();
  return !!(cfg.apiKey && cfg.baseUrl && cfg.model);
}

function isMatchAiConfigured() {
  const provider = getMatchAiProvider();
  if (provider === 'zhipu') return isZhipuMatchAiConfigured();
  return aiConfig.isConfigured(buildProviderMatchConfig(provider));
}

/**
 * 匹配相关 scene 使用独立 Provider 配置；其余走全局 AI Service。
 */
function resolveInvokeConfig(scene, baseConfig) {
  const base = baseConfig || aiConfig.getConfig();
  if (!isMatchAiScene(scene)) return base;

  const provider = getMatchAiProvider();
  if (provider === 'zhipu') {
    const cfg = buildZhipuMatchConfig(base);
    if (isMatchDecisionFastScene(scene)) return applyMatchDecisionFastConfig(cfg);
    return cfg;
  }
  return buildProviderMatchConfig(provider, base);
}

function withMatchAiProvider(fn) {
  const provider = getMatchAiProvider();
  const prev = process.env.AI_PROVIDER;
  process.env.AI_PROVIDER = provider;
  try {
    return fn();
  } finally {
    if (prev === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = prev;
  }
}

function getMatchAiStatus() {
  const provider = getMatchAiProvider();
  const zhipuCfg = buildZhipuMatchConfig();
  const zhipuReady = isZhipuMatchAiConfigured();
  const ready = isMatchAiConfigured();

  let matchAiModel = '';
  let message = '未配置匹配 AI：请设置 ZHIPU_API_KEY（智谱 BigModel）';
  let activeBackend = null;

  if (provider === 'zhipu' && zhipuReady) {
    activeBackend = 'zhipu-bigmodel';
    const fastModel = getMatchDecisionFastModel();
    matchAiModel = zhipuCfg.zhipuDualModelEnabled
      ? `${zhipuCfg.zhipuPrimaryModel} + ${zhipuCfg.zhipuFallbackModel}`
      : zhipuCfg.model;
    message = zhipuCfg.zhipuDualModelEnabled
      ? `匹配 AI 使用智谱 BigModel 双模型：${zhipuCfg.zhipuPrimaryModel}（${zhipuCfg.zhipuPrimaryConcurrency} 并发）/ 备援 ${zhipuCfg.zhipuFallbackModel}`
      : `匹配 AI 使用智谱 BigModel：${zhipuCfg.model}`;
    message += `；Top3 推荐理由固定 ${fastModel} 三路并行`;
  } else if (ready) {
    activeBackend = 'ai-service';
    const cfg = aiConfig.getConfig();
    matchAiModel = cfg.model;
    message = `匹配 AI 将使用 ${provider}/${cfg.model}`;
  }

  return {
    ok: ready,
    activeBackend,
    matchAiProvider: provider,
    matchAiModel,
    endpoint: activeBackend === 'zhipu-bigmodel'
      ? `${zhipuCfg.baseUrl}/chat/completions`
      : '',
    zhipuDualModel: activeBackend === 'zhipu-bigmodel' ? {
      enabled: zhipuCfg.zhipuDualModelEnabled,
      primaryModel: zhipuCfg.zhipuPrimaryModel,
      fallbackModel: zhipuCfg.zhipuFallbackModel,
      primaryConcurrency: zhipuCfg.zhipuPrimaryConcurrency,
    } : null,
    zhipu: {
      configured: zhipuReady,
      baseUrl: zhipuCfg.baseUrl,
      model: zhipuCfg.model,
      fallbackModel: zhipuCfg.zhipuFallbackModel,
    },
    matchDecisionFast: {
      scene: MATCH_DECISION_SCENE,
      model: getMatchDecisionFastModel(),
      parallel: Math.max(3, parseInt(process.env.MATCH_DECISION_AI_CONCURRENCY || '3', 10) || 3),
    },
    ready,
    message,
  };
}

module.exports = {
  MATCH_DECISION_SCENE,
  normalizeMatchAiProvider,
  getMatchAiProvider,
  getMatchDecisionFastModel,
  isMatchAiScene,
  isMatchDecisionFastScene,
  buildZhipuMatchConfig,
  applyMatchDecisionFastConfig,
  isZhipuMatchAiConfigured,
  isMatchAiConfigured,
  resolveInvokeConfig,
  withMatchAiProvider,
  getMatchAiStatus,
};
