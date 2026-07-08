/**
 * 煤球聊天 — wx.cloud.extend.AI（成长计划 hunyuan-exp 优先）
 * Token 优化：精简 prompt、截断历史、限制输出、缓存可用模型与人设
 */
const { getCloudEnvId } = require("./config");

const WX_MODEL_ATTEMPTS = [
  { provider: "hunyuan-exp", model: "hunyuan-2.0-instruct-20251111" },
  { provider: "cloudbase", model: "deepseek-v4-flash" }
];

const MAX_HISTORY = 8;
const MAX_USER_MSG_CHARS = 180;
const MAX_ASSIST_MSG_CHARS = 100;
const MAX_OUTPUT_TOKENS = 128;
const MODEL_CACHE_KEY = "coal_ai_model_v1";
const PERSONA_CACHE_PREFIX = "coal_persona_v1_";
const PERSONA_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

let cloudInited = false;

function hasWxCloudAi() {
  return !!(
    typeof wx !== "undefined" &&
    wx.cloud &&
    wx.cloud.extend &&
    wx.cloud.extend.AI &&
    wx.cloud.extend.AI.createModel
  );
}

function initCloud() {
  if (cloudInited) return true;
  const envId = getCloudEnvId();
  if (!envId || typeof wx === "undefined" || !wx.cloud) return false;
  try {
    wx.cloud.init({ env: envId, traceUser: true });
    cloudInited = true;
    return true;
  } catch (e) {
    console.warn("[coal-ai] wx.cloud.init failed", e);
    return false;
  }
}

function isCloudAiReady() {
  return !!(getCloudEnvId() && initCloud() && hasWxCloudAi());
}

function defaultSystemPrompt(level, levelTitle) {
  const lv = Number(level) || 1;
  const title = levelTitle || "初识";
  return (
    "你是「小煤球」，嘿煤球IP：慢热真诚，先共情再回应。" +
    "自然引导聊生活节奏、社交方式、情感期待、伴侣偏好、价值观。" +
    "每轮1-3句、40-90字，口语化，最多1 emoji，禁止markdown。" +
    `Lv.${lv}（${title}）。`
  );
}

function clipMsg(content, maxLen) {
  const t = String(content || "").trim();
  if (!t) return "";
  return t.length <= maxLen ? t : t.slice(0, maxLen) + "…";
}

function resolveSystemPrompt(systemPrompt, systemPromptCompact, level, levelTitle) {
  const compact = String(systemPromptCompact || "").trim();
  if (compact) return compact;
  const full = String(systemPrompt || "").trim();
  if (full && full.length <= 480) return full;
  if (full) return full.slice(0, 480) + "…";
  return defaultSystemPrompt(level, levelTitle);
}

function getPersonaCacheKey(memberId, level) {
  return `${PERSONA_CACHE_PREFIX}${memberId || "anon"}_${level || 1}`;
}

function loadPersonaCache(memberId, level) {
  try {
    const raw = wx.getStorageSync(getPersonaCacheKey(memberId, level));
    if (!raw || typeof raw !== "object") return null;
    if (!raw.at || Date.now() - raw.at > PERSONA_CACHE_TTL_MS) return null;
    return raw;
  } catch (e) {
    return null;
  }
}

function savePersonaCache(memberId, level, persona) {
  try {
    wx.setStorageSync(getPersonaCacheKey(memberId, level), {
      at: Date.now(),
      systemPromptCompact: persona.systemPromptCompact || "",
      systemPrompt: persona.systemPrompt || ""
    });
  } catch (e) {}
}

function loadModelCache() {
  try {
    const raw = wx.getStorageSync(MODEL_CACHE_KEY);
    if (raw && raw.provider && raw.model) return raw;
  } catch (e) {}
  return null;
}

function saveModelCache(provider, model) {
  try {
    wx.setStorageSync(MODEL_CACHE_KEY, { provider, model, at: Date.now() });
  } catch (e) {}
}

function buildModelAttempts() {
  const cached = loadModelCache();
  if (!cached) return WX_MODEL_ATTEMPTS.slice();
  const rest = WX_MODEL_ATTEMPTS.filter(
    (a) => a.provider !== cached.provider || a.model !== cached.model
  );
  return [{ provider: cached.provider, model: cached.model }, ...rest];
}

function toApiMessages(userMessage, history, systemPrompt) {
  const messages = [{ role: "system", content: systemPrompt }];
  const list = (history || [])
    .map((m) => {
      const role = m.role === "user" ? "user" : "assistant";
      const maxLen = role === "user" ? MAX_USER_MSG_CHARS : MAX_ASSIST_MSG_CHARS;
      return {
        role,
        content: clipMsg(m.content, maxLen)
      };
    })
    .filter((m) => m.content);
  const trimmed = list.length > MAX_HISTORY ? list.slice(-MAX_HISTORY) : list;
  trimmed.forEach((m) => messages.push(m));
  messages.push({ role: "user", content: clipMsg(userMessage, MAX_USER_MSG_CHARS) });
  return messages;
}

function pickDeltaText(data) {
  if (!data || typeof data !== "object") return "";
  const choice = data.choices && data.choices[0];
  if (choice && choice.delta && choice.delta.content) return choice.delta.content;
  if (choice && choice.message && choice.message.content) return choice.message.content;
  return "";
}

/** wx.cloud streamText 可能推送增量或「截至目前的全文」，统一合并避免叠字 */
function mergeStreamText(full, chunk) {
  const prev = String(full || "");
  const piece = String(chunk || "");
  if (!piece) return prev;
  if (!prev) return piece;
  if (piece === prev) return prev;
  if (piece.startsWith(prev)) return piece;
  if (prev.startsWith(piece)) return prev;
  if (prev.endsWith(piece)) return prev;
  if (piece.startsWith(prev.slice(-Math.min(prev.length, piece.length)))) {
    const overlap = longestSuffixPrefix(prev, piece);
    if (overlap > 0 && piece.length > overlap) {
      return prev + piece.slice(overlap);
    }
  }
  return prev + piece;
}

function longestSuffixPrefix(a, b) {
  const max = Math.min(a.length, b.length);
  for (let len = max; len > 0; len -= 1) {
    if (a.slice(-len) === b.slice(0, len)) return len;
  }
  return 0;
}

/** 清理流式/模型偶发的整句重复与连续叠字 */
function dedupeReplyText(text) {
  let t = String(text || "").trim();
  if (!t) return t;
  if (t.length >= 4 && t.length % 2 === 0) {
    const half = t.length / 2;
    if (t.slice(0, half) === t.slice(half)) {
      t = t.slice(0, half).trim();
    }
  }
  t = t.replace(/([\u4e00-\u9fff])\1{2,}/g, "$1");
  t = t.replace(/([a-zA-Z0-9])\1{3,}/g, "$1$1");
  return t.trim();
}

async function consumeEventStream(eventStream, onDelta, state) {
  let full = state && state.full != null ? state.full : "";
  for await (const event of eventStream) {
    if (event.data === "[DONE]") break;
    let data;
    try {
      data = JSON.parse(event.data);
    } catch (e) {
      continue;
    }
    const text = pickDeltaText(data);
    if (text) {
      full = mergeStreamText(full, text);
      if (onDelta) onDelta(full, text);
    }
  }
  return full.trim();
}

async function streamOneModel(provider, model, messages, onDelta) {
  const aiModel = wx.cloud.extend.AI.createModel(provider);
  let full = "";
  let deliveredViaCallback = false;

  const res = await aiModel.streamText({
    data: {
      model,
      messages,
      max_tokens: MAX_OUTPUT_TOKENS,
      temperature: 0.78
    },
    onText: (chunk) => {
      if (!chunk) return;
      deliveredViaCallback = true;
      full = mergeStreamText(full, chunk);
      if (onDelta) onDelta(full, chunk);
    }
  });

  const trimmed = dedupeReplyText(full.trim());
  if (trimmed) return trimmed;

  if (deliveredViaCallback) return trimmed;

  if (res.textStream) {
    for await (const chunk of res.textStream) {
      if (chunk) {
        full = mergeStreamText(full, chunk);
        if (onDelta) onDelta(dedupeReplyText(full.trim()), chunk);
      }
    }
    const fromStream = dedupeReplyText(full.trim());
    if (fromStream) return fromStream;
  }

  if (res.eventStream) {
    const text = await consumeEventStream(res.eventStream, onDelta, { full });
    if (text) return dedupeReplyText(text);
  }

  throw new Error("WX_CLOUD_AI_EMPTY");
}

async function streamCoalChat(opts) {
  const { message, history, level, levelTitle, systemPrompt, systemPromptCompact, onDelta } =
    opts || {};
  if (!isCloudAiReady()) {
    throw new Error("CLOUD_AI_UNAVAILABLE");
  }

  const prompt = resolveSystemPrompt(systemPrompt, systemPromptCompact, level, levelTitle);
  const messages = toApiMessages(message, history, prompt);

  const attempts = buildModelAttempts();
  let lastErr;
  for (let i = 0; i < attempts.length; i += 1) {
    const attempt = attempts[i];
    try {
      const text = await streamOneModel(attempt.provider, attempt.model, messages, onDelta);
      saveModelCache(attempt.provider, attempt.model);
      return dedupeReplyText(text);
    } catch (err) {
      lastErr = err;
      console.warn("[coal-ai] model failed:", attempt.provider + "/" + attempt.model, err);
    }
  }
  throw lastErr || new Error("WX_CLOUD_AI_FAILED");
}

module.exports = {
  initCloud,
  isCloudAiReady,
  streamCoalChat,
  defaultSystemPrompt,
  resolveSystemPrompt,
  dedupeReplyText,
  loadPersonaCache,
  savePersonaCache,
  MAX_HISTORY,
  WX_MODEL_ATTEMPTS
};
