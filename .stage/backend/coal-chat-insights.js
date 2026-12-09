/**
 * 煤球聊后标签提取 — 严格准入 + LLM 预检 + 写入 member_chat_insights
 */
const db = require("./db");
const coalAiChat = require("./coal-ai-chat");
const persona = require("./coal-ai-persona");
const policy = require("./coal-extract-policy");

async function mergeTagsIntoMemberMeta(memberId, payload, stats) {
  const member = await db.findMemberById(memberId);
  if (!member) return;

  const meta = { ...(member.meta || {}) };
  const prevTags = Array.isArray(meta.coalChatTags) ? meta.coalChatTags : [];
  const prevPartner = Array.isArray(meta.coalPartnerHints) ? meta.coalPartnerHints : [];
  const prevSocial = Array.isArray(meta.coalSocialPrefs) ? meta.coalSocialPrefs : [];
  const prevMood = Array.isArray(meta.coalMoodThemes) ? meta.coalMoodThemes : [];

  meta.coalChatTags = [...new Set([...prevTags, ...(payload.tags || [])])].slice(-24);
  meta.coalPartnerHints = [...new Set([...prevPartner, ...(payload.partnerHints || [])])].slice(-16);
  meta.coalSocialPrefs = [...new Set([...prevSocial, ...(payload.socialPrefs || [])])].slice(-12);
  meta.coalMoodThemes = [...new Set([...prevMood, ...(payload.moodThemes || [])])].slice(-8);
  meta.coalChatSummary = payload.summary || meta.coalChatSummary || "";
  meta.coalChatInsightsAt = new Date().toISOString();
  meta.coalChatMoodSentiment = payload.moodSentiment;
  meta.coalChatExtractUserTurns = stats ? stats.userTurns : meta.coalChatExtractUserTurns;
  meta.coalChatExtractDepthScore = payload.depthScore != null ? payload.depthScore : meta.coalChatExtractDepthScore;

  await db.upsertMember({ ...member, meta });
}

function countExtractableTags(payload) {
  return (
    (payload.tags || []).length +
    (payload.partnerHints || []).length +
    (payload.socialPrefs || []).length
  );
}

async function runPreflight(history, stats) {
  const messages = [
    { role: "system", content: "你只输出合法 JSON，不要任何解释。" },
    { role: "user", content: policy.buildPreflightPrompt(history, stats) },
  ];
  try {
    const raw = await coalAiChat.callCloudBaseChat(messages, { temperature: 0.15, maxTokens: 280 });
    const parsed = policy.parsePreflightJson(raw);
    return policy.evaluatePreflight(parsed, stats);
  } catch (err) {
    console.warn("[coal-chat-insights] preflight failed:", err.message || err);
    return { pass: false, reason: "preflight_llm_error" };
  }
}

async function tryExtractForMember(memberId, opts = {}) {
  if (!memberId) return { skipped: true, reason: "no_member" };

  const member = await db.findMemberById(memberId);
  if (!member) return { error: "会员不存在" };

  const history = await policy.loadMemberChatHistory(memberId, opts.limit || 300);
  if (!history.length) {
    return { skipped: true, reason: "no_messages", progress: policy.buildProgress(policy.analyzeConversation([])) };
  }

  const stats = policy.analyzeConversation(history);
  stats.topicLabels = Object.fromEntries(policy.TOPIC_DEFS.map((t) => [t.id, t.label]));

  const gate = policy.checkHeuristicEligibility(stats, member.meta || {});
  if (!gate.eligible) {
    return { skipped: true, reason: gate.reason, progress: gate.progress, stats };
  }

  const preflight = await runPreflight(history, stats);
  if (!preflight.pass) {
    return {
      skipped: true,
      reason: preflight.reason,
      progress: policy.buildProgress(stats, {
        hint: preflight.llmReason || (preflight.gaps && preflight.gaps[0]) || "对话深度未通过 AI 复核",
        depthScore: preflight.depthScore,
      }),
      stats,
    };
  }

  const extractMessages = [
    { role: "system", content: "你只输出合法 JSON，不要任何解释。" },
    { role: "user", content: persona.buildExtractPrompt(history) },
  ];

  let raw;
  try {
    raw = await coalAiChat.callCloudBaseChat(extractMessages, { temperature: 0.2, maxTokens: 640 });
  } catch (err) {
    console.warn("[coal-chat-insights] extract LLM failed:", err.message || err);
    return { error: String((err && err.message) || err) };
  }

  const parsed = persona.normalizeExtractPayload(persona.parseExtractJson(raw));
  if (!parsed) {
    return { error: "parse_failed" };
  }

  parsed.depthScore = preflight.depthScore;

  if (countExtractableTags(parsed) < policy.MIN_TOTAL_TAGS) {
    return {
      skipped: true,
      reason: "too_few_tags",
      progress: policy.buildProgress(stats, { hint: "提取标签数量不足，需更充分对话后再试" }),
    };
  }

  const confidence = Math.min(0.95, 0.55 + (preflight.depthScore || 70) / 200);

  await db.insertMemberChatInsight({
    memberId,
    sessionId: opts.sessionId || null,
    summary: parsed.summary,
    tags: parsed.tags,
    moodThemes: parsed.moodThemes,
    moodSentiment: parsed.moodSentiment,
    partnerHints: parsed.partnerHints,
    socialPrefs: parsed.socialPrefs,
    rawExcerpt: history
      .filter((m) => m.role === "user")
      .map((m) => m.content)
      .slice(-4)
      .join("\n"),
    confidence,
  });

  await mergeTagsIntoMemberMeta(memberId, parsed, stats);

  return {
    ok: true,
    insight: parsed,
    depthScore: preflight.depthScore,
    progress: policy.buildProgress(stats, { percent: 100, eligible: true, hint: "已提取匹配标签" }),
  };
}

async function assessMemberEligibility(memberId) {
  return policy.assessMemberEligibility(memberId);
}

async function extractAndSave(opts) {
  const { memberId, sessionId } = opts || {};
  if (!memberId) return { skipped: true, reason: "no_member" };
  return tryExtractForMember(memberId, { sessionId });
}

module.exports = {
  tryExtractForMember,
  extractAndSave,
  assessMemberEligibility,
  mergeTagsIntoMemberMeta,
};
