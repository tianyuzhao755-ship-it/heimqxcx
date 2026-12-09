/**
 * 跟进记录 · AI 红娘建议
 * 综合全量资料 + 智谱 BigModel 双模型生成三条红娘专业建议。
 */

const crypto = require('crypto');
const db = require('./db');
const aiService = require('./ai-service');
const aiConfig = require('./ai-service/config');
const { createProvider } = require('./ai-service/providers');
const { generateRequestId } = require('./ai-service/request-id');
const cloudbaseAi = require('./cloudbase-ai-client');
const { buildMemberContext } = require('./member-ai-profile');
const growthAi = require('./member-ai-growth');
const followPrompt = require('./ai-prompt/member-follow-growth-suggestions');

const MAX_PARSE_RETRY = 2;
const MAX_HISTORY_SUGGESTIONS = 30;
const MAX_HISTORY_IN_PROMPT = 3;
const MAX_COAL_CHAT_MESSAGES = 200;
const MAX_FOLLOW_LOGS = 50;

function boundedString(value, max = 500) {
  const s = String(value || '').trim();
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

function formatDayKey(iso) {
  if (!iso) return '未知日期';
  try {
    return new Date(iso).toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
  } catch (_) {
    return '未知日期';
  }
}

/**
 * 构建全部聊天记录上下文
 */
async function buildAllChatRecordsContext(memberId, member) {
  const coalMessages = await db.listCoalChatMessages({ memberId, limit: MAX_COAL_CHAT_MESSAGES });
  const userMessages = coalMessages.filter((r) => r.role === 'user');
  const assistantMessages = coalMessages.filter((r) => r.role === 'assistant');

  return {
    coalChatTags: member.meta?.coalChatTags || [],
    coalChatSummary: boundedString(member.meta?.coalChatSummary, 800),
    coalChatMoodSentiment: member.meta?.coalChatMoodSentiment || null,
    stats: {
      totalTurns: coalMessages.length,
      userTurns: userMessages.length,
      assistantTurns: assistantMessages.length,
      avgUserLength: userMessages.length
        ? Math.round(userMessages.reduce((sum, r) => sum + String(r.content || '').length, 0) / userMessages.length)
        : 0,
      firstChatAt: coalMessages[0]?.created_at || null,
      lastChatAt: coalMessages[coalMessages.length - 1]?.created_at || null,
    },
    allMessages: coalMessages.map((row) => ({
      role: row.role,
      content: boundedString(row.content, 400),
      time: row.created_at,
    })),
  };
}

function buildAssessment66Pack(member) {
  const a = member.assessment || {};
  const answers = a.answers || {};
  const answerEntries = Object.entries(answers).map(([key, val]) => ({
    questionId: key,
    answer: boundedString(typeof val === 'object' ? JSON.stringify(val) : val, 150),
  }));

  return {
    completed: !!(a.dimensions || a.report || answerEntries.length),
    answeredCount: answerEntries.length,
    meiqiuType: a.meiqiuType || member.values?.meiqiuType || member.profile?.mbti || null,
    dimensions: a.dimensions || a.rawDimensions || null,
    reliability: a.reliability || a.report?.reliability || null,
    eightModules: a.report?.eightModules || a.analysis?.eightModules || null,
    fullSummary: boundedString(a.report?.fullSummary || a.analysis?.summary || '', 1000),
    contradictions: (a.contradictions || []).slice(0, 8),
    answers: answerEntries.slice(0, 66),
  };
}

async function listMemberEventHistory(memberId) {
  try {
    const { rows } = await db.query(
      `SELECT es.event_id, es.from_num, es.gender, es.vibe_tags, es.personality_tags,
              es.picks, es.submitted_at, e.title AS event_title
       FROM event_submissions es
       LEFT JOIN events e ON e.event_id = es.event_id
       WHERE es.member_id = $1
       ORDER BY es.submitted_at DESC
       LIMIT 20`,
      [String(memberId || '').trim()]
    );
    return rows.map((row) => ({
      eventId: row.event_id,
      eventTitle: boundedString(row.event_title, 80),
      fromNum: row.from_num,
      gender: row.gender,
      vibeTags: row.vibe_tags || [],
      personalityTags: row.personality_tags || [],
      picksCount: Array.isArray(row.picks) ? row.picks.length : 0,
      submittedAt: row.submitted_at,
    }));
  } catch (_) {
    return [];
  }
}

/**
 * 构建本次活动沟通上下文（权重 5%）
 */
async function buildCurrentActivityContext(memberId, member, followLog) {
  const coalMessages = await db.listCoalChatMessages({ memberId, limit: 30 });

  return {
    current_follow_log: followLog ? {
      id: followLog.id,
      time: followLog.time,
      type: followLog.type,
      content: boundedString(followLog.content, 600),
      followStatus: followLog.followStatus || member.meta?.followStatus || '',
    } : null,
    follow_status: member.meta?.followStatus || '',
    recent_chat_tail: coalMessages.slice(-12).map((row) => ({
      role: row.role,
      content: boundedString(row.content, 300),
      time: row.created_at,
    })),
  };
}

/**
 * 构建长期画像与加权重上下文
 */
async function buildLongTermProfileContext(memberId, member) {
  const growthContext = await growthAi.buildGrowthContext(memberId, member);
  const aiProfile = await db.getUserAiProfile(memberId);
  const memberCtx = buildMemberContext(member);
  const allChat = await buildAllChatRecordsContext(memberId, member);
  const eventHistory = await listMemberEventHistory(memberId);

  const allFollowLogs = (member.meta?.followLogs || []).slice(0, MAX_FOLLOW_LOGS).map((log) => ({
    id: log.id,
    time: log.time,
    type: log.type,
    content: boundedString(log.content, 500),
    followStatus: log.followStatus || member.meta?.followStatus || '',
  }));

  return {
    member_profile: memberCtx.profile,
    values_and_lifestyle: memberCtx.values,
    partner_requirements: memberCtx.partnerRequirements,
    assessment_66: buildAssessment66Pack(member),
    ai_profile: aiProfile?.status === 'success' ? {
      summary: aiProfile.summary,
      personalityTags: aiProfile.personalityTags,
      growthTags: aiProfile.growthTags,
      communicationStyle: aiProfile.communicationStyle,
      attachmentType: aiProfile.attachmentType,
      realPreferences: aiProfile.realPreferences,
      idealVsReal: aiProfile.idealVsReal,
      version: aiProfile.version,
      generatedAt: aiProfile.generatedAt,
    } : null,
    memories: growthContext.memories,
    admin_notes: boundedString(member.meta?.adminNotes, 1000),
    follow_status: member.meta?.followStatus || '',
    all_chat_records: allChat,
    behavior_trends: {
      profileSnapshots: growthContext.profileSnapshots,
      growthEvents: growthContext.feedbackSignals?.growthEvents || [],
      previousAiProfiles: growthContext.previousProfiles?.slice(0, 3) || [],
    },
    historical_interviews: allFollowLogs,
    historical_activities: eventHistory,
    date_and_match_feedback: {
      dateMeetings: growthContext.feedbackSignals?.dateMeetings || [],
      tuesdayFeedbacks: growthContext.feedbackSignals?.tuesdayFeedbacks || [],
      heartpickInterests: growthContext.feedbackSignals?.heartpickInterests || [],
    },
  };
}

function buildWeightedContext(longTermProfile, currentActivity) {
  return {
    long_term_profile: {
      member_profile: longTermProfile.member_profile,
      values_and_lifestyle: longTermProfile.values_and_lifestyle,
      ai_profile: longTermProfile.ai_profile,
      memories: longTermProfile.memories,
      admin_notes: longTermProfile.admin_notes,
      follow_status: longTermProfile.follow_status,
      all_chat_records: longTermProfile.all_chat_records,
      behavior_trends: longTermProfile.behavior_trends,
    },
    assessment_66: longTermProfile.assessment_66,
    partner_requirements: longTermProfile.partner_requirements,
    historical_interviews: longTermProfile.historical_interviews,
    historical_activities_feedback: {
      events: longTermProfile.historical_activities,
      date_and_match_feedback: longTermProfile.date_and_match_feedback,
    },
    current_communication: currentActivity,
  };
}

function getHistoryAiSuggestions(member) {
  const list = Array.isArray(member.meta?.followAiSuggestions)
    ? member.meta.followAiSuggestions
    : [];
  return list.slice(0, MAX_HISTORY_IN_PROMPT).map((row) => ({
    id: row.id,
    time: row.time,
    followLogId: row.followLogId,
    suggestions: (row.suggestions || []).map((s) => ({
      dimension: s.dimension,
      title: s.title,
      suggestion: s.suggestion,
    })),
  }));
}

async function buildFollowGrowthContext(memberId, member, followLog) {
  const [longTermProfile, currentActivity] = await Promise.all([
    buildLongTermProfileContext(memberId, member),
    buildCurrentActivityContext(memberId, member, followLog),
  ]);

  return {
    memberId,
    longTermProfile,
    currentActivity,
    weighted: buildWeightedContext(longTermProfile, currentActivity),
    history_ai_suggestions: getHistoryAiSuggestions(member),
  };
}

function normalizeDiagnosis(raw) {
  const d = raw.diagnosis || raw;
  const why = d.whyNoMatch || {};
  const ideal = d.idealPartner || {};
  const advice = d.matchmakerAdvice || {};

  if (!why.content && !ideal.description && !advice.coreProblem && !advice.whatToChange) {
    throw new Error('AI 返回 diagnosis 结构不完整');
  }

  const notRecommended = Array.isArray(ideal.notRecommended)
    ? ideal.notRecommended
      .map((row) => {
        const type = boundedString(row?.type, 80);
        const reason = boundedString(row?.reason, 200);
        return type ? `${type}：${reason || '原因未说明'}` : '';
      })
      .filter(Boolean)
      .join('\n')
    : boundedString(ideal.notRecommended, 600);

  return {
    format: 'diagnosis_v2',
    suggestions: [
      {
        dimension: '为什么一直没有遇到合适的人',
        title: boundedString(why.title, 80) || '为什么一直没有遇到合适的人',
        content: boundedString(why.content, 900) || '暂无足够数据支持该分析。',
      },
      {
        dimension: '最适合你的伴侣画像',
        title: boundedString(ideal.title, 80) || '最适合你的伴侣画像',
        description: boundedString(ideal.description, 900) || '暂无足够数据支持该分析。',
        whySuitable: boundedString(ideal.whySuitable, 600) || '暂无足够数据支持该分析。',
        notRecommended: notRecommended || '暂无足够数据支持该分析。',
      },
      {
        dimension: '红娘最想给你的建议',
        title: boundedString(advice.title, 80) || '红娘最想给你的建议',
        coreProblem: boundedString(advice.coreProblem, 500) || '暂无足够数据支持该分析。',
        whatToChange: boundedString(advice.whatToChange, 400) || '暂无足够数据支持该分析。',
        why: boundedString(advice.why, 500) || '暂无足够数据支持该分析。',
        howToDo: boundedString(advice.howToDo, 500) || '暂无足够数据支持该分析。',
      },
    ],
  };
}

function normalizeLegacySuggestions(raw) {
  const items = Array.isArray(raw.suggestions) ? raw.suggestions : [];
  if (!items.length) {
    throw new Error('AI 返回缺少 suggestions 数组');
  }

  const normalized = followPrompt.DIMENSIONS.map((dim, idx) => {
    const hit = items.find((s) => s?.dimension === dim) || items[idx];
    return normalizeLegacySuggestionItem(hit, dim);
  });

  return { format: 'legacy_cards', suggestions: normalized };
}

function normalizeLegacySuggestionItem(raw, fallbackDimension) {
  const dimRaw = String(raw?.dimension || '').trim();
  let dimension = fallbackDimension;
  if (followPrompt.DIMENSIONS.includes(dimRaw)) {
    dimension = dimRaw;
  }
  return {
    dimension,
    title: boundedString(raw?.title, 100) || `${dimension}`,
    observation: boundedString(raw?.observation, 600) || '暂无足够数据支持该建议。',
    reason: boundedString(raw?.reason, 600) || '暂无足够数据支持该建议。',
    suggestion: boundedString(raw?.suggestion, 500) || '暂无足够数据支持该建议。',
    action: boundedString(raw?.action, 300) || '暂无足够数据支持该建议。',
  };
}

function normalizeSuggestions(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('AI 返回为空或格式无效');
  }
  if (raw.diagnosis) {
    return normalizeDiagnosis(raw);
  }
  if (raw.whyNoMatch || raw.idealPartner || raw.matchmakerAdvice) {
    return normalizeDiagnosis({ diagnosis: raw });
  }
  return normalizeLegacySuggestions(raw);
}

function appendFollowAiSuggestion(member, followLog, payload, opts = {}) {
  member.meta = member.meta || {};
  member.meta.followAiSuggestions = member.meta.followAiSuggestions || [];
  const record = {
    id: crypto.randomBytes(4).toString('hex'),
    followLogId: followLog?.id || null,
    time: new Date().toISOString(),
    format: payload.format || 'diagnosis_v2',
    suggestions: payload.suggestions,
    provider: payload.provider || '',
    model: payload.model || '',
    route: payload.route || '',
    requestId: payload.requestId || '',
  };
  if (followLog?.id) {
    const idx = member.meta.followAiSuggestions.findIndex((r) => r.followLogId === followLog.id);
    if (idx >= 0) {
      if (!opts.replace) return member.meta.followAiSuggestions[idx];
      member.meta.followAiSuggestions[idx] = record;
      return record;
    }
  }
  member.meta.followAiSuggestions.unshift(record);
  if (member.meta.followAiSuggestions.length > MAX_HISTORY_SUGGESTIONS) {
    member.meta.followAiSuggestions.length = MAX_HISTORY_SUGGESTIONS;
  }
  return record;
}

function normalizeFollowAiProvider() {
  const raw = String(process.env.FOLLOW_AI_PROVIDER || 'zhipu').trim().toLowerCase();
  if (raw === 'bigmodel' || raw === 'glm') return 'zhipu';
  return raw;
}

function buildZhipuFollowConfig() {
  const base = aiConfig.getConfig();
  const apiKey = String(process.env.ZHIPU_API_KEY || process.env.BIGMODEL_API_KEY || process.env.GLM_API_KEY || '').trim();
  const baseUrl = String(process.env.ZHIPU_BASE_URL || base.baseUrl || 'https://open.bigmodel.cn/api/paas/v4').trim().replace(/\/$/, '');
  const primaryModel = String(process.env.ZHIPU_MODEL || base.zhipuPrimaryModel || 'glm-4.7-flash').trim();
  const fallbackModel = String(process.env.ZHIPU_MODEL_FALLBACK || base.zhipuFallbackModel || 'glm-4-flash').trim();
  return {
    ...base,
    provider: 'zhipu',
    apiKey,
    baseUrl,
    model: primaryModel,
    zhipuPrimaryModel: primaryModel,
    zhipuFallbackModel: fallbackModel,
    zhipuPrimaryConcurrency: Math.max(
      1,
      parseInt(process.env.ZHIPU_PRIMARY_CONCURRENCY || String(base.zhipuPrimaryConcurrency || 1), 10) || 1
    ),
    zhipuDualModelEnabled: process.env.ZHIPU_DUAL_MODEL_ENABLED !== 'false' && base.zhipuDualModelEnabled !== false,
  };
}

function isZhipuFollowAiConfigured() {
  const cfg = buildZhipuFollowConfig();
  return !!(cfg.apiKey && cfg.baseUrl && cfg.model);
}

function resolveFollowAiBackend() {
  const forced = normalizeFollowAiProvider();
  if (forced === 'cloudbase') {
    if (cloudbaseAi.isConfigured()) return 'cloudbase';
    return null;
  }
  if (forced === 'zhipu') {
    if (isZhipuFollowAiConfigured()) return 'zhipu-bigmodel';
    return null;
  }
  if (forced === 'ai-service' || ['deepseek', 'hunyuan', 'qwen', 'kimi', 'openai'].includes(forced)) {
    if (aiService.isConfigured()) return 'ai-service';
    return null;
  }
  if (isZhipuFollowAiConfigured()) return 'zhipu-bigmodel';
  if (aiService.isConfigured()) return 'ai-service';
  return null;
}

function summarizeContextForDebug(context) {
  const longTerm = context.longTermProfile || {};
  const activity = context.currentActivity || {};
  const chat = longTerm.all_chat_records || {};
  return {
    memberId: context.memberId,
    longTermProfile: {
      hasAiProfile: !!longTerm.ai_profile,
      assessmentAnswered: longTerm.assessment_66?.answeredCount ?? 0,
      memoriesCount: (longTerm.memories || []).length,
      followLogsTotal: (longTerm.historical_interviews || []).length,
      chatMessages: chat.stats?.totalTurns ?? 0,
      eventsJoined: (longTerm.historical_activities || []).length,
      dateFeedbackCount: (longTerm.date_and_match_feedback?.dateMeetings || []).length,
      profileFieldCount: Object.keys(longTerm.member_profile || {}).length,
    },
    currentActivity: {
      followLogId: activity.current_follow_log?.id || null,
      followLogType: activity.current_follow_log?.type || null,
      followLogContentChars: (activity.current_follow_log?.content || '').length,
      recentChatTail: (activity.recent_chat_tail || []).length,
    },
    historyAiSuggestions: (context.history_ai_suggestions || []).length,
    userPromptChars: followPrompt.buildUserPrompt(context).length,
    systemPromptChars: followPrompt.SYSTEM_PROMPT.length,
  };
}

function getFollowAiStatus() {
  const backend = resolveFollowAiBackend();
  const cloudStatus = cloudbaseAi.getPublicStatus();
  const aiServiceStatus = aiService.getStatus();
  const followProvider = normalizeFollowAiProvider();
  const zhipuCfg = buildZhipuFollowConfig();
  const zhipuReady = isZhipuFollowAiConfigured();

  let followAiModel = '';
  let message = '未配置可用 AI：请设置 ZHIPU_API_KEY（智谱 BigModel）';
  if (backend === 'zhipu-bigmodel') {
    followAiModel = zhipuCfg.zhipuDualModelEnabled
      ? `${zhipuCfg.zhipuPrimaryModel} + ${zhipuCfg.zhipuFallbackModel}`
      : zhipuCfg.model;
    message = zhipuCfg.zhipuDualModelEnabled
      ? `跟进 AI 使用智谱 BigModel 双模型：${zhipuCfg.zhipuPrimaryModel}（${zhipuCfg.zhipuPrimaryConcurrency} 并发）/ 备援 ${zhipuCfg.zhipuFallbackModel}`
      : `跟进 AI 使用智谱 BigModel：${zhipuCfg.model}`;
  } else if (backend === 'ai-service') {
    followAiModel = aiServiceStatus.model;
    message = `跟进 AI 红娘将使用 ${aiServiceStatus.provider}/${aiServiceStatus.model}`;
  } else if (backend === 'cloudbase') {
    followAiModel = cloudbaseAi.getCloudAiModel();
    message = '跟进 AI 红娘将使用 CloudBase 腾讯托管接口';
  }

  return {
    ok: true,
    activeBackend: backend,
    followAiProvider: followProvider,
    followAiModel,
    endpoint: backend === 'zhipu-bigmodel'
      ? `${zhipuCfg.baseUrl}/chat/completions`
      : (backend === 'ai-service' ? `${aiServiceStatus.baseUrl}/chat/completions` : ''),
    zhipuDualModel: backend === 'zhipu-bigmodel' ? {
      enabled: zhipuCfg.zhipuDualModelEnabled,
      primaryModel: zhipuCfg.zhipuPrimaryModel,
      fallbackModel: zhipuCfg.zhipuFallbackModel,
      primaryConcurrency: zhipuCfg.zhipuPrimaryConcurrency,
    } : (aiServiceStatus.zhipuDualModel || null),
    cloudbase: cloudStatus,
    aiService: {
      configured: aiServiceStatus.configured,
      provider: aiServiceStatus.provider,
      model: aiServiceStatus.model,
    },
    zhipu: {
      configured: zhipuReady,
      baseUrl: zhipuCfg.baseUrl,
      model: zhipuCfg.model,
      fallbackModel: zhipuCfg.zhipuFallbackModel,
    },
    ready: !!backend,
    message,
  };
}

async function callZhipuBigModelJson({ system, user, metadata, requestId }) {
  const cfg = buildZhipuFollowConfig();
  if (!cfg.apiKey) {
    return {
      ok: false,
      code: 'NOT_CONFIGURED',
      error: '智谱 BigModel 未配置：请设置 ZHIPU_API_KEY',
    };
  }

  const rid = requestId || generateRequestId();
  const provider = createProvider(cfg);
  const result = await provider.chat({
    system,
    messages: [{ role: 'user', content: String(user || '') }],
    scene: 'member-follow-growth-suggestions',
    temperature: 0.25,
    maxTokens: Math.max(cfg.maxTokens, 8192),
    jsonMode: true,
    requestId: rid,
    metadata,
  });

  return {
    ...result,
    backend: 'zhipu-bigmodel',
  };
}

async function callFollowAiJson({ system, user, metadata }) {
  const backend = resolveFollowAiBackend();
  if (!backend) {
    return {
      ok: false,
      code: 'NOT_CONFIGURED',
      error: 'AI 未配置：请设置 ZHIPU_API_KEY（智谱 BigModel）',
    };
  }

  if (backend === 'zhipu-bigmodel') {
    return callZhipuBigModelJson({ system, user, metadata });
  }

  if (backend === 'cloudbase') {
    try {
      const result = await cloudbaseAi.chatJson({
        system,
        user,
        temperature: 0.3,
        maxTokens: 4096,
        jsonMode: true,
      });
      return {
        ok: true,
        backend: 'cloudbase',
        data: result.data,
        usage: result.usage,
        meta: { ...result.meta, scene: 'member-follow-growth-suggestions', ...metadata },
      };
    } catch (err) {
      return {
        ok: false,
        backend: 'cloudbase',
        error: err.message || 'CloudBase AI 调用失败',
        code: err.code || 'CLOUDBASE_AI_FAILED',
      };
    }
  }

  const result = await aiService.chatJson({
    scene: 'member-follow-growth-suggestions',
    system,
    user,
    temperature: 0.25,
    metadata,
  });
  return {
    ...result,
    backend: 'ai-service',
  };
}

/**
 * 生成跟进 AI 红娘成长建议
 * @param {string} memberId
 * @param {object} member - 已写入最新 followLog 的会员对象
 * @param {object} followLog - 本次保存的跟进记录
 */
async function generateFollowGrowthSuggestions(memberId, member, followLog, options = {}) {
  const backend = resolveFollowAiBackend();
  if (!backend) {
    return {
      ok: false,
      skipped: true,
      code: 'NOT_CONFIGURED',
      error: getFollowAiStatus().message,
    };
  }

  const context = await buildFollowGrowthContext(memberId, member, followLog);
  const userPrompt = followPrompt.buildUserPrompt(context);
  const debugSummary = summarizeContextForDebug(context);
  let lastError = null;

  for (let attempt = 1; attempt <= MAX_PARSE_RETRY; attempt += 1) {
    try {
      const result = await callFollowAiJson({
        system: followPrompt.SYSTEM_PROMPT,
        user: userPrompt,
        metadata: {
          memberId,
          followLogId: followLog?.id,
          attempt,
          contextSummary: debugSummary,
        },
      });

      if (!result.ok) {
        throw new Error(result.error?.message || result.error || 'AI 调用失败');
      }

      const rawJson = result.data?.json;
      const normalized = normalizeSuggestions(rawJson);
      const saved = appendFollowAiSuggestion(member, followLog, {
        ...normalized,
        provider: result.meta?.provider || result.backend || 'zhipu',
        model: result.meta?.model || '',
        route: result.meta?.route || '',
        requestId: result.meta?.requestId || '',
      }, { replace: !!options.replace });

      await db.upsertMember(member);

      return {
        ok: true,
        generated: true,
        memberId,
        followLogId: followLog?.id,
        aiSuggestion: saved,
        suggestions: saved.suggestions,
        meta: result.meta,
        usage: result.usage,
        backend: result.backend,
        contextSummary: debugSummary,
      };
    } catch (err) {
      lastError = err;
      console.warn(
        `[member-ai-follow-suggestions] 生成失败 memberId=${memberId} attempt=${attempt}/${MAX_PARSE_RETRY}:`,
        err.message
      );
    }
  }

  return {
    ok: false,
    generated: false,
    memberId,
    error: lastError?.message || 'AI 红娘建议生成失败',
  };
}

module.exports = {
  buildFollowGrowthContext,
  buildCurrentActivityContext,
  buildLongTermProfileContext,
  normalizeSuggestions,
  generateFollowGrowthSuggestions,
  getFollowAiStatus,
  summarizeContextForDebug,
  resolveFollowAiBackend,
  formatDayKey,
};
