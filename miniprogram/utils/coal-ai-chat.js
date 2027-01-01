/**
 * 煤球聊天 — 小程序 wx.cloud.extend.AI
 * 人设与回答规则：本地 coal-ai-persona（与后端同步），不再请求 /api/chat/persona
 * 说明：个人版套餐下服务端 HTTP 网关调 AI 会 ACTION_FORBIDDEN，故生成在小程序端完成
 */
const { getCloudEnvId } = require("./config");
const persona = require("./coal-ai-persona");
const memberCache = require("./member-cache");

const WX_MODEL_ATTEMPTS = [
  { provider: "cloudbase", model: "hy4-flash" }
];

const MAX_HISTORY = persona.MAX_HISTORY_TURNS || 10;
const MAX_OUTPUT_TOKENS = 220;
const STREAM_TIMEOUT_MS = 45000;
const MODEL_CACHE_KEY = "coal_ai_model_v2";

let cloudInited = false;
let cloudInitFailed = false;

function shouldSkipCloudAi() {
  try {
    const { DEVTOOLS_USE_LOCAL_API } = require("./config");
    if (DEVTOOLS_USE_LOCAL_API) return true;
  } catch (e) {}
  return cloudInitFailed;
}

function hasWxCloudAi() {
  if (shouldSkipCloudAi()) return false;
  try {
    return !!(
      typeof wx !== "undefined" &&
      wx.cloud &&
      wx.cloud.extend &&
      wx.cloud.extend.AI &&
      typeof wx.cloud.extend.AI.createModel === "function"
    );
  } catch (e) {
    return false;
  }
}

function initCloud() {
  if (cloudInited) return true;
  if (shouldSkipCloudAi()) return false;
  const envId = getCloudEnvId();
  if (!envId || typeof wx === "undefined" || !wx.cloud) return false;
  if (!hasWxCloudAi()) return false;
  try {
    wx.cloud.init({ env: envId, traceUser: true });
    cloudInited = true;
    return true;
  } catch (e) {
    cloudInitFailed = true;
    console.warn("[coal-ai] wx.cloud.init failed", e);
    return false;
  }
}

function markCloudAiFailed(err) {
  if (err) console.warn("[coal-ai] cloud AI attempt failed:", err);
}

function clearCloudAiFailure() {
  cloudInitFailed = false;
}

function isCloudAiReady() {
  if (shouldSkipCloudAi()) return false;
  return !!(getCloudEnvId() && initCloud() && hasWxCloudAi());
}

function defaultSystemPrompt(level, levelTitle) {
  return persona.buildCompactSystemPrompt(level, levelTitle, null);
}

function resolveSystemPrompt(systemPrompt, systemPromptCompact, level, levelTitle) {
  const full = String(systemPrompt || "").trim();
  const compact = String(systemPromptCompact || "").trim();
  if (full) return full.length <= 2400 ? full : full.slice(0, 1500) + "\n…\n" + full.slice(-700);
  if (compact) return compact;
  return defaultSystemPrompt(level, levelTitle);
}

function withTimeout(promise, ms, errCode) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(errCode || "TIMEOUT")), ms);
    Promise.resolve(promise).then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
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
  if (!cached || !WX_MODEL_ATTEMPTS.some((a) => a.provider === cached.provider && a.model === cached.model)) return WX_MODEL_ATTEMPTS.slice();
  const rest = WX_MODEL_ATTEMPTS.filter(
    (a) => a.provider !== cached.provider || a.model !== cached.model
  );
  return [{ provider: cached.provider, model: cached.model }, ...rest];
}

function resolveMemberContext(memberContext) {
  if (memberContext) return memberContext;
  try {
    const member = memberCache.getMember();
    if (member) return persona.buildMemberContext(member, []);
  } catch (e) {}
  return null;
}

/** 组装发给大模型的 messages（完整人设 + 本轮回答规则） */
function toApiMessages(userMessage, history, level, levelTitle, memberContext, opts) {
  return persona.toApiMessages(
    userMessage,
    history,
    level,
    levelTitle,
    resolveMemberContext(memberContext),
    opts || { compact: false }
  );
}

function mergeStreamText(full, chunk) {
  const prev = String(full || "");
  const piece = String(chunk || "");
  if (!piece) return prev;
  if (!prev) return piece;
  if (piece === prev) return prev;
  if (piece.startsWith(prev)) return piece;
  if (prev.startsWith(piece)) return prev;
  if (prev.endsWith(piece)) return prev;
  const max = Math.min(prev.length, piece.length, 48);
  for (let len = max; len > 0; len -= 1) {
    if (prev.slice(-len) === piece.slice(0, len)) return prev + piece.slice(len);
  }
  return prev + piece;
}

function dedupeReplyText(text) {
  let t = String(text || "").trim();
  if (!t) return t;
  for (let i = 0; i < 3; i += 1) {
    if (t.length < 4 || t.length % 2 !== 0) break;
    const half = t.length / 2;
    if (t.slice(0, half) === t.slice(half)) t = t.slice(0, half).trim();
    else break;
  }
  let guard = 0;
  let prev = "";
  while (prev !== t && guard < 8) {
    prev = t;
    t = t.replace(/(.{2,24}?)\1+/g, "$1");
    guard += 1;
  }
  t = t.replace(/(.{4,40}?)([，,。！？!?~～…])\s*\1\2/g, "$1$2");
  t = t.replace(/([\u4e00-\u9fff])\1{2,}/g, "$1");
  return t.trim();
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
      temperature: 0.82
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
  if (deliveredViaCallback && String(full || "").trim()) {
    return String(full).trim();
  }

  if (res.textStream) {
    for await (const chunk of res.textStream) {
      if (chunk) {
        full = mergeStreamText(full, chunk);
        if (onDelta) onDelta(dedupeReplyText(full.trim()), chunk);
      }
    }
    const fromStream = dedupeReplyText(full.trim()) || String(full || "").trim();
    if (fromStream) return fromStream;
  }

  throw new Error("WX_CLOUD_AI_EMPTY");
}

async function streamCoalChat(opts) {
  await require("./member-access").ensureWritable();
  const {
    message,
    history,
    level,
    levelTitle,
    memberContext,
    systemPrompt,
    systemPromptCompact,
    matchPoolPrompt,
    onDelta
  } = opts || {};
  if (!isCloudAiReady()) {
    throw new Error("CLOUD_AI_UNAVAILABLE");
  }

  const ctx = resolveMemberContext(memberContext);
  // 优先用本地完整人设；若调用方已注入 systemPrompt 则仍走 toApiMessages 的轮次规则
  let messages;
  if (systemPrompt || systemPromptCompact) {
    const prompt = resolveSystemPrompt(systemPrompt, systemPromptCompact, level, levelTitle);
    const trimmed = persona.trimHistory(history);
    const turnRule = persona.buildTurnRule(trimmed, ctx);
    messages = [
      { role: "system", content: prompt },
      { role: "system", content: turnRule }
    ];
    trimmed.forEach((m) => messages.push(m));
    messages.push({
      role: "user",
      content: String(message || "").trim().slice(0, persona.MAX_USER_MSG_CHARS)
    });
  } else {
    messages = toApiMessages(message, history, level, levelTitle, ctx, { compact: false });
  }

  const poolBlock = String(matchPoolPrompt || "").trim();
  if (poolBlock) {
    // 插在人设之后、轮次规则之前，保证模型稳定读到匹配体感块
    const insertAt = messages.length > 1 ? 1 : 0;
    messages.splice(insertAt, 0, { role: "system", content: poolBlock });
    // 再钉一条短确认，降低长人设冲掉数字的概率
    messages.splice(insertAt + 1, 0, {
      role: "system",
      content:
        "【本轮优先】若上方有「最少约」数字，回答必须自然用上；禁止泄露平台/客户隐私与地域细节。"
    });
  }

  const attempts = buildModelAttempts();
  let lastErr;
  for (let i = 0; i < attempts.length; i += 1) {
    const attempt = attempts[i];
    let active = true;
    try {
      const text = await withTimeout(
        streamOneModel(attempt.provider, attempt.model, messages, (full, chunk) => {
          if (active && onDelta) onDelta(full, chunk);
        }),
        STREAM_TIMEOUT_MS,
        "WX_CLOUD_AI_TIMEOUT"
      );
      saveModelCache(attempt.provider, attempt.model);
      active = false;
      return dedupeReplyText(text);
    } catch (err) {
      active = false;
      lastErr = err;
      const msg = String((err && err.message) || err || "");
      console.warn("[coal-ai] model failed:", attempt.provider + "/" + attempt.model, err);
      if (/timeout|TIMEOUT/i.test(msg) && i === attempts.length - 1) {
        markCloudAiFailed(err);
      }
    }
  }
  throw lastErr || new Error("WX_CLOUD_AI_FAILED");
}

/** 本地组装人设（可用缓存会员资料个性化） */
function buildLocalPersona(level, levelTitle, memberOverride) {
  let member = memberOverride || null;
  if (!member) {
    try {
      member = memberCache.getMember();
    } catch (e) {}
  }
  return persona.buildLocalPersonaPayload({ member, level, levelTitle });
}

module.exports = {
  initCloud,
  isCloudAiReady,
  markCloudAiFailed,
  clearCloudAiFailure,
  streamCoalChat,
  defaultSystemPrompt,
  resolveSystemPrompt,
  dedupeReplyText,
  buildLocalPersona,
  toApiMessages,
  MAX_HISTORY,
  WX_MODEL_ATTEMPTS
};
