/**
 * CloudBase AI — OpenAI 兼容 HTTP 客户端
 * 端点：https://{envId}.api.tcloudbasegateway.com/v1/ai/cloudbase/chat/completions
 * 鉴权：Bearer {CLOUD_AI_PUBLISHABLE_KEY}
 * 模型：cloudbase 托管组内的 model 字段（如 hunyuan-2.0-instruct-20251111、deepseek-v4-flash）
 */
const { parseJsonContent, normalizeUsage } = require('./ai-service/json-utils');

const DEFAULT_ENV_ID = 'zty-d4gcnq7pb507f8e35';
const DEFAULT_MODEL = 'hunyuan-2.0-instruct-20251111';

function getCloudEnvId() {
  return String(process.env.CLOUD_ENV_ID || DEFAULT_ENV_ID).trim();
}

function getCloudAiKey() {
  return String(
    process.env.CLOUD_AI_PUBLISHABLE_KEY
    || process.env.CLOUD_PUBLISHABLE_KEY
    || ''
  ).trim();
}

function getCloudAiModel(override) {
  return String(
    override
    || process.env.FOLLOW_AI_MODEL
    || process.env.COAL_AI_MODEL
    || DEFAULT_MODEL
  ).trim();
}

function getChatCompletionsUrl(envId) {
  return `https://${envId}.api.tcloudbasegateway.com/v1/ai/cloudbase/chat/completions`;
}

function maskSecret(value) {
  const s = String(value || '').trim();
  if (!s) return '';
  if (s.length <= 8) return '****';
  return `${s.slice(0, 4)}…${s.slice(-4)}`;
}

function isConfigured() {
  return !!(getCloudEnvId() && getCloudAiKey());
}

function getPublicStatus() {
  const envId = getCloudEnvId();
  const key = getCloudAiKey();
  return {
    provider: 'cloudbase',
    configured: isConfigured(),
    envId: envId || null,
    envIdSource: process.env.CLOUD_ENV_ID ? 'CLOUD_ENV_ID' : 'default',
    publishableKeySet: !!key,
    publishableKeyHint: maskSecret(key),
    publishableKeySource: process.env.CLOUD_AI_PUBLISHABLE_KEY
      ? 'CLOUD_AI_PUBLISHABLE_KEY'
      : (process.env.CLOUD_PUBLISHABLE_KEY ? 'CLOUD_PUBLISHABLE_KEY' : null),
    model: getCloudAiModel(),
    endpoint: envId ? getChatCompletionsUrl(envId) : null,
    note: isConfigured()
      ? 'CloudBase AI 已配置，可走腾讯 TokenHub 托管接口'
      : '请设置 CLOUD_ENV_ID 与 CLOUD_AI_PUBLISHABLE_KEY（云开发控制台 → API Key → 发布密钥）',
  };
}

/**
 * @param {object} params
 * @param {Array<{role:string,content:string}>} params.messages
 * @param {string} [params.model]
 * @param {number} [params.temperature]
 * @param {number} [params.maxTokens]
 * @param {boolean} [params.jsonMode]
 */
async function chatCompletions(params = {}) {
  const envId = getCloudEnvId();
  const token = getCloudAiKey();
  if (!envId || !token) {
    const err = new Error('CloudBase AI 未配置：请设置 CLOUD_ENV_ID 与 CLOUD_AI_PUBLISHABLE_KEY');
    err.code = 'NOT_CONFIGURED';
    throw err;
  }

  const url = getChatCompletionsUrl(envId);
  const model = getCloudAiModel(params.model);
  const temperature = params.temperature != null ? params.temperature : 0.3;
  const maxTokens = params.maxTokens != null ? params.maxTokens : 4096;
  const messages = Array.isArray(params.messages) ? params.messages : [];

  async function post(withJsonMode) {
    const body = {
      model,
      stream: false,
      temperature,
      max_tokens: maxTokens,
      messages,
    };
    if (withJsonMode) {
      body.response_format = { type: 'json_object' };
    }

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data.message || data.error?.message || data.code || `HTTP ${res.status}`;
      const err = new Error(String(msg));
      err.status = res.status;
      err.raw = data;
      throw err;
    }
    return data;
  }

  let data;
  if (params.jsonMode !== false) {
    try {
      data = await post(true);
    } catch (err) {
      const errText = String(err.message || '');
      if (err.status === 400 || err.status === 422 || /response_format|json_object/i.test(errText)) {
        data = await post(false);
      } else {
        throw err;
      }
    }
  } else {
    data = await post(false);
  }

  const choice = data.choices && data.choices[0];
  const content = String(
    (choice && choice.message && choice.message.content)
    || (choice && choice.text)
    || ''
  ).trim();

  if (!content) {
    const err = new Error('CloudBase AI 返回空内容');
    err.code = 'EMPTY_RESPONSE';
    err.raw = data;
    throw err;
  }

  return {
    content,
    usage: normalizeUsage(data.usage),
    raw: data,
    meta: {
      provider: 'cloudbase',
      model,
      endpoint: url,
      requestId: data.id || '',
    },
  };
}

/**
 * JSON 对话（system + user）
 */
async function chatJson(params = {}) {
  const { system, user, model, temperature, maxTokens, jsonMode } = params;
  const messages = [];
  if (system) messages.push({ role: 'system', content: String(system) });
  if (user) messages.push({ role: 'user', content: String(user) });

  const started = Date.now();
  const result = await chatCompletions({
    messages,
    model,
    temperature,
    maxTokens,
    jsonMode: jsonMode !== false,
  });

  const json = parseJsonContent(result.content);
  return {
    ok: true,
    data: { json, content: result.content },
    usage: result.usage,
    meta: {
      ...result.meta,
      latencyMs: Date.now() - started,
      systemChars: system ? String(system).length : 0,
      userChars: user ? String(user).length : 0,
    },
  };
}

module.exports = {
  getCloudEnvId,
  getCloudAiKey,
  getCloudAiModel,
  getChatCompletionsUrl,
  isConfigured,
  getPublicStatus,
  chatCompletions,
  chatJson,
};
