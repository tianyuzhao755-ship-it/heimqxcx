/**
 * 煤球聊天 — 优先 CloudBase TokenHub，失败时回退 ai-service（DeepSeek 等）
 * 网关：https://{CLOUD_ENV_ID}.api.tcloudbasegateway.com/v1/ai/cloudbase/chat/completions
 */
const persona = require("./coal-ai-persona");
const db = require("./db");
const chatHistory = require("./coal-chat-history");

const FALLBACKS = [
  "你刚才说的那件事，煤球听到了～要是愿意，可以再多讲一点当时的感受。",
  "听你这么说，煤球能感觉到你挺在意的。不急，我们慢慢把话说开。",
  "你提到的这段经历不容易，先对自己温柔一点；想继续聊哪一块都行。",
  "谢谢你愿意跟我说这些。你已经在认真面对了，今天也别忘了夸夸自己。",
  "收到你的分享啦～不评判、不催促，你想从哪一段开始细说，煤球都在 🖤"
];

function getCloudEnvId() {
  return String(process.env.CLOUD_ENV_ID || "zty-d4gcnq7pb507f8e35").trim();
}

function getCloudAiKey() {
  return String(
    process.env.CLOUD_AI_PUBLISHABLE_KEY ||
      process.env.CLOUD_PUBLISHABLE_KEY ||
      ""
  ).trim();
}

function getCoalAiModel() {
  return String(process.env.COAL_AI_MODEL || "deepseek-v4-flash").trim();
}

function isCloudBaseConfigured() {
  return !!(getCloudEnvId() && getCloudAiKey());
}

async function resolveMemberContext(memberId, phone) {
  let member = null;
  if (memberId) member = await db.findMemberById(String(memberId).trim());
  if (!member && phone) member = await db.findMemberByPhone(String(phone).trim());
  if (!member) return null;

  const recentInsights = await db.listRecentChatInsights(member.memberId, 2);
  return persona.buildMemberContext(member, recentInsights);
}

async function getPersonaPayload(opts) {
  const { memberId, phone, level, levelTitle } = opts || {};
  const memberContext = await resolveMemberContext(memberId, phone);
  const lv = Number(level) || 1;
  const title = levelTitle || "初识";
  const tagGaps = (memberContext && memberContext.tagGaps) || null;
  return {
    memberContext,
    tagGaps,
    systemPrompt: persona.buildSystemPrompt(lv, title, memberContext),
    systemPromptCompact: persona.buildCompactSystemPrompt(lv, title, memberContext),
  };
}

async function callCloudBaseChat(messages, options) {
  const envId = getCloudEnvId();
  const token = getCloudAiKey();
  if (!envId || !token) {
    throw new Error("CLOUD_AI_CONFIG_MISSING");
  }

  const url =
    "https://" +
    envId +
    ".api.tcloudbasegateway.com/v1/ai/cloudbase/chat/completions";

  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: (options && options.model) || getCoalAiModel(),
      stream: false,
      temperature: options && options.temperature != null ? options.temperature : 0.82,
      max_tokens: (options && options.maxTokens) || 256,
      messages
    })
  });

  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = body.message || body.code || "HTTP " + res.status;
    throw new Error(String(msg));
  }

  const choice = body.choices && body.choices[0];
  const text =
    (choice && choice.message && choice.message.content) ||
    (choice && choice.text) ||
    "";
  const reply = String(text || "").trim();
  if (!reply) throw new Error("CLOUD_AI_EMPTY");
  return reply;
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

async function chat(opts) {
  const { message, history, level, levelTitle, memberId, phone, memberContext } = opts || {};
  if (!String(message || "").trim()) {
    return { error: "Message is required" };
  }

  const phoneNorm = phone ? String(phone).trim() : "";
  const resolvedMemberId = await chatHistory.resolveMemberId(memberId, phoneNorm);

  let ctx = memberContext || null;
  if (!ctx && (resolvedMemberId || phoneNorm)) {
    ctx = await resolveMemberContext(resolvedMemberId, phoneNorm);
  }

  let historyForApi = persona.trimHistory(history || []);
  if (resolvedMemberId || phoneNorm) {
    const dbHistory = await chatHistory.getApiHistory(resolvedMemberId, phoneNorm);
    if (dbHistory.length) historyForApi = dbHistory;
  }

  // 使用完整引导规则，保证多轮了解用户的提问结构
  const messages = persona.toApiMessages(message, historyForApi, level, levelTitle, ctx, { compact: false });

  let matchPool = null;
  try {
    const coalMatchPool = require("./coal-match-pool");
    if (coalMatchPool.looksLikeMatchPoolQuestion(message)) {
      matchPool = await coalMatchPool.computeMatchPoolSummary({
        memberId: resolvedMemberId,
        phone: phoneNorm,
      });
      if (matchPool && matchPool.ok && matchPool.promptBlock) {
        messages.splice(1, 0, { role: "system", content: matchPool.promptBlock });
        messages.splice(2, 0, {
          role: "system",
          content:
            "【本轮优先】若上方有「最少约」数字，回答必须自然用上；禁止泄露平台/客户隐私与地域细节；语气要有「这里值得遇见」的期待感。",
        });
      }
    }
  } catch (poolErr) {
    console.warn("[coal-ai-chat] match-pool inject failed:", poolErr.message || poolErr);
  }

  let text;
  let fallback = false;
  let reason = "";
  let provider = "";
  try {
    if (isCloudBaseConfigured()) {
      text = await callCloudBaseChat(messages, { temperature: 0.82, maxTokens: 220 });
      provider = "cloudbase";
    } else {
      throw new Error("CLOUD_AI_CONFIG_MISSING");
    }
    text = dedupeReplyText(text);
    if (!text || text.length < 8) {
      throw new Error("CLOUD_AI_EMPTY");
    }
  } catch (err) {
    const cloudErr = String((err && err.message) || err);
    console.warn("[coal-ai-chat] CloudBase failed:", cloudErr);
    try {
      text = await callAiServiceChat(messages, { temperature: 0.82, maxTokens: 220 });
      text = dedupeReplyText(text);
      if (!text || text.length < 8) throw new Error("AI_SERVICE_EMPTY");
      provider = "ai-service";
      reason = cloudErr;
      console.warn("[coal-ai-chat] fell back to ai-service after CloudBase error");
    } catch (err2) {
      console.warn("[coal-ai-chat] ai-service failed:", err2.message || err2);
      text = FALLBACKS[Math.floor(Math.random() * FALLBACKS.length)];
      fallback = true;
      reason = cloudErr + " | " + String((err2 && err2.message) || err2);
      provider = "fallback";
    }
  }

  if (resolvedMemberId || phoneNorm) {
    try {
      await chatHistory.appendTurn({
        memberId: resolvedMemberId,
        phone: phoneNorm,
        userMessage: message,
        assistantMessage: text,
        sessionId: resolvedMemberId || phoneNorm,
      });
    } catch (saveErr) {
      console.warn("[coal-ai-chat] save turn failed:", saveErr.message || saveErr);
    }
  }

  return {
    text,
    fallback,
    reason,
    personalized: !!ctx,
    provider,
    matchPool:
      matchPool && matchPool.ok
        ? {
            nationwide: matchPool.nationwide,
            sameCity: matchPool.sameCity,
            eligibleTotal: matchPool.eligibleTotal,
            targetLabel: matchPool.targetLabel,
          }
        : null,
  };
}

async function callAiServiceChat(messages, options) {
  const aiService = require("./ai-service");
  if (!aiService.isConfigured()) {
    throw new Error("AI_SERVICE_NOT_CONFIGURED");
  }
  const result = await aiService.chat({
    scene: "coal-chat",
    messages,
    temperature: options && options.temperature != null ? options.temperature : 0.82,
    maxTokens: (options && options.maxTokens) || 220,
  });
  if (!result || !result.ok) {
    throw new Error((result && result.error && result.error.message) || "AI_SERVICE_FAILED");
  }
  const text = String(
    (result.data && (result.data.content || result.data.text)) ||
      result.content ||
      ""
  ).trim();
  if (!text) throw new Error("AI_SERVICE_EMPTY");
  return text;
}

module.exports = {
  chat,
  getPersonaPayload,
  resolveMemberContext,
  callCloudBaseChat,
  callAiServiceChat,
  isCloudBaseConfigured,
  getCloudEnvId,
  getCoalAiModel
};
