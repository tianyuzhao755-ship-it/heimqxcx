/**
 * Growth AI 学习模块
 *
 * 根据用户历史行为、反馈、管理员备注、长期 Memory 迭代 AI 画像。
 * - 读取：当前资料、历史画像、Memory、反馈、管理员备注
 * - 输出：新画像 + 增量 Memory
 * - 保留版本：user_ai_profile_history、user_memory（append-only）
 *
 * 不影响现有匹配逻辑与基础画像 generate 流程。
 */

const crypto = require('crypto');
const db = require('./db');
const aiService = require('./ai-service');
const { buildMemberContext } = require('./member-ai-profile');
const growthPrompt = require('./ai-prompt/member-growth-profile');

const MAX_PARSE_RETRY = 2;
const MAX_HISTORY_PROFILES = 5;
const MAX_MEMORIES_IN_PROMPT = 25;
const MAX_SNAPSHOTS_IN_PROMPT = 5;

function boundedString(value, max = 500) {
  const s = String(value || '').trim();
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

function cleanTags(value, maxItems = 8, maxLen = 16) {
  const arr = Array.isArray(value) ? value : (value ? [value] : []);
  return arr
    .map((x) => boundedString(x, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

function computeSourceHash(member) {
  const payload = {
    profile: member.profile || {},
    values: member.values || {},
    match: member.match || {},
    assessmentCompleted: !!(member.assessment?.dimensions || member.assessment?.report),
  };
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 32);
}

/**
 * 聚合 Growth 学习所需的反馈与行为信号
 * @param {string} memberId
 * @param {object} member
 */
async function collectFeedbackSignals(memberId, member) {
  const [
    dateBundle,
    tuesdayFeedbacks,
    matchInterests,
    growthEvents,
  ] = await Promise.all([
    db.listMemberDateFeedbackBundle(memberId, 30),
    db.listTuesdayMatchFeedbacksForMember(memberId, 30),
    db.listAssessmentMatchInterestsForMember(memberId, 30),
    db.listMemberGrowthEvents(memberId, 50),
  ]);

  const followLogs = (member.meta?.followLogs || []).slice(0, 30).map((log) => ({
    time: log.time,
    type: log.type,
    content: boundedString(log.content, 300),
    followStatus: log.followStatus || '',
  }));

  return {
    adminNotes: boundedString(member.meta?.adminNotes, 800),
    followStatus: member.meta?.followStatus || '',
    followLogs,
    dateMeetings: dateBundle.map((row) => ({
      dateId: row.dateId,
      scheduledAt: row.scheduledAt,
      status: row.status,
      partnerId: row.partnerId,
      interviewNotes: boundedString(row.interviewNotes, 400),
      satisfaction: row.satisfaction,
      followUp: boundedString(row.followUp, 300),
    })),
    tuesdayFeedbacks: tuesdayFeedbacks.map((fb) => ({
      weekKey: fb.weekKey,
      partnerId: fb.partnerId,
      decision: fb.decision,
      overallScore: fb.overallScore,
      continueInterest: fb.continueInterest,
      interestedPoints: boundedString(fb.interestedPoints, 300),
      concernPoints: boundedString(fb.concernPoints, 300),
      rejectReasons: fb.rejectReasons || [],
      updatedAt: fb.updatedAt,
    })),
    heartpickInterests: matchInterests.map((item) => ({
      targetMemberId: item.targetMemberId,
      rank: item.rank,
      matchScore: item.matchScore,
      status: item.status,
      notes: boundedString(item.notes, 200),
      context: item.context || {},
      clickedAt: item.clickedAt,
    })),
    growthEvents: growthEvents.map((ev) => ({
      eventType: ev.eventType,
      summary: boundedString(ev.summary, 300),
      payload: ev.payload || {},
      createdAt: ev.createdAt,
    })),
  };
}

/**
 * 构建 Growth 全量 Prompt 上下文
 */
async function buildGrowthContext(memberId, member) {
  const currentProfile = buildMemberContext(member);
  const [
    currentAiProfile,
    profileHistory,
    memories,
    profileSnapshots,
  ] = await Promise.all([
    db.getUserAiProfile(memberId),
    db.listUserAiProfileHistory(memberId, MAX_HISTORY_PROFILES),
    db.listActiveUserMemory(memberId, MAX_MEMORIES_IN_PROMPT),
    db.listMemberProfileSnapshots(memberId, MAX_SNAPSHOTS_IN_PROMPT),
  ]);

  const feedbackSignals = await collectFeedbackSignals(memberId, member);

  const previousProfiles = profileHistory.length
    ? profileHistory
    : (currentAiProfile && currentAiProfile.status === 'success'
      ? [{
        version: currentAiProfile.version || 1,
        summary: currentAiProfile.summary,
        personalityTags: currentAiProfile.personalityTags,
        realPreferences: currentAiProfile.realPreferences || [],
        idealVsReal: currentAiProfile.idealVsReal || [],
        generatedAt: currentAiProfile.generatedAt,
        note: '来自当前画像（尚无独立历史表记录）',
      }]
      : []);

  return {
    memberId,
    sourceHash: computeSourceHash(member),
    currentProfile,
    previousProfiles,
    memories: memories.map((m) => ({
      id: m.id,
      memoryType: m.memoryType,
      content: m.content,
      evidence: m.evidence,
      confidence: m.confidence,
      profileVersion: m.profileVersion,
      createdAt: m.createdAt,
    })),
    adminContext: {
      adminNotes: feedbackSignals.adminNotes,
      followStatus: feedbackSignals.followStatus,
      followLogs: feedbackSignals.followLogs,
    },
    feedbackSignals: {
      dateMeetings: feedbackSignals.dateMeetings,
      tuesdayFeedbacks: feedbackSignals.tuesdayFeedbacks,
      heartpickInterests: feedbackSignals.heartpickInterests,
      growthEvents: feedbackSignals.growthEvents,
    },
    profileSnapshots: profileSnapshots.map((s) => ({
      version: s.snapshotVersion,
      sourceHash: s.sourceHash,
      profileDelta: s.profileDelta || {},
      matchDelta: s.matchDelta || {},
      createdAt: s.createdAt,
    })),
  };
}

function normalizeIdealVsReal(items) {
  return (Array.isArray(items) ? items : [])
    .map((item) => ({
      dimension: boundedString(item.dimension, 32),
      stated_ideal: boundedString(item.stated_ideal, 120),
      observed_behavior: boundedString(item.observed_behavior, 200),
      judgment: ['真实偏好', '理想填答', '证据不足'].includes(item.judgment)
        ? item.judgment
        : '证据不足',
      confidence: ['高', '中', '低'].includes(item.confidence) ? item.confidence : '中',
    }))
    .filter((item) => item.dimension)
    .slice(0, 12);
}

function normalizeNewMemories(items) {
  const allowedTypes = [
    'preference_signal',
    'behavior_pattern',
    'feedback_insight',
    'admin_note',
    'growth_summary',
  ];
  return (Array.isArray(items) ? items : [])
    .map((item) => ({
      memory_type: allowedTypes.includes(item.memory_type) ? item.memory_type : 'growth_summary',
      content: boundedString(item.content, 300),
      evidence: boundedString(item.evidence, 400),
      confidence: ['高', '中', '低'].includes(item.confidence) ? item.confidence : '中',
    }))
    .filter((item) => item.content)
    .slice(0, 10);
}

/**
 * 校验并规范化 Growth AI 返回
 */
function normalizeGrowthProfile(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('AI 返回为空或格式无效');
  }
  const summary = boundedString(raw.summary, 500);
  if (!summary) {
    throw new Error('AI 返回缺少 summary 字段');
  }
  return {
    summary,
    personality_tags: cleanTags(raw.personality_tags),
    growth_tags: cleanTags(raw.growth_tags),
    family_tags: cleanTags(raw.family_tags),
    emotion_tags: cleanTags(raw.emotion_tags),
    communication_style: boundedString(raw.communication_style, 120),
    attachment_type: boundedString(raw.attachment_type, 60),
    real_preferences: cleanTags(raw.real_preferences, 8, 80),
    ideal_vs_real: normalizeIdealVsReal(raw.ideal_vs_real),
    preference_confidence: ['高', '中', '低'].includes(raw.preference_confidence)
      ? raw.preference_confidence
      : '中',
    learning_notes: boundedString(raw.learning_notes, 400),
    new_memories: normalizeNewMemories(raw.new_memories),
  };
}

async function archiveCurrentProfileBeforeGrowth(memberId) {
  const current = await db.getUserAiProfile(memberId);
  if (!current || current.status !== 'success') return null;
  return db.insertUserAiProfileHistory(memberId, {
    ...current,
    archivedReason: 'growth_regenerate',
  });
}

async function saveProfileSnapshot(memberId, member, sourceHash, profileVersion) {
  const snapshots = await db.listMemberProfileSnapshots(memberId, 1);
  const last = snapshots[0];
  const profileDelta = last
    ? diffShallow(last.profileSnapshot || {}, member.profile || {})
    : { note: '首次 Growth 快照' };
  const matchDelta = last
    ? diffShallow(last.matchSnapshot || {}, member.match || {})
    : { note: '首次 Growth 快照' };

  return db.insertMemberProfileSnapshot(memberId, {
    snapshotVersion: profileVersion,
    sourceHash,
    profileSnapshot: member.profile || {},
    matchSnapshot: member.match || {},
    valuesSnapshot: member.values || {},
    profileDelta,
    matchDelta,
  });
}

function diffShallow(before, after) {
  const delta = {};
  const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
  for (const key of keys) {
    const b = JSON.stringify(before?.[key] ?? null);
    const a = JSON.stringify(after?.[key] ?? null);
    if (b !== a) {
      delta[key] = { before: before?.[key] ?? null, after: after?.[key] ?? null };
    }
  }
  return delta;
}

/**
 * 获取 Growth 上下文预览（管理端）
 */
async function getGrowthContext(memberId) {
  const member = await db.findMemberById(memberId);
  if (!member) return { error: '会员不存在' };
  const context = await buildGrowthContext(memberId, member);
  return {
    ok: true,
    memberId,
    sourceHash: context.sourceHash,
    context,
    aiConfigured: aiService.isConfigured(),
  };
}

/**
 * Growth AI 重新生成画像
 */
async function generateGrowthProfile(memberId, options = {}) {
  const member = await db.findMemberById(memberId);
  if (!member) return { error: '会员不存在' };

  if (!aiService.isConfigured()) {
    return {
      error: 'AI Service 未配置 API Key',
      code: 'NOT_CONFIGURED',
    };
  }

  const existing = await db.getUserAiProfile(memberId);
  const baseRetryCount = existing?.retryCount || 0;

  await db.upsertUserAiProfilePending(memberId, {
    retryCount: options.isRetry ? baseRetryCount + 1 : baseRetryCount,
  });

  if (existing?.status === 'success') {
    await archiveCurrentProfileBeforeGrowth(memberId);
  }

  const context = await buildGrowthContext(memberId, member);
  const userPrompt = growthPrompt.buildUserPrompt(context);
  let lastError = null;

  for (let attempt = 1; attempt <= MAX_PARSE_RETRY; attempt += 1) {
    try {
      const result = await aiService.chatJson({
        scene: 'member-growth-profile',
        system: growthPrompt.SYSTEM_PROMPT,
        user: userPrompt,
        temperature: 0.25,
        metadata: {
          memberId,
          attempt,
          mode: 'growth',
          sourceHash: context.sourceHash,
        },
      });

      if (!result.ok) {
        throw new Error(result.error?.message || result.message || 'AI 调用失败');
      }

      const rawJson = result.data?.json;
      if (!rawJson || typeof rawJson !== 'object') {
        throw new Error('AI 未返回有效 JSON 对象');
      }

      const normalized = normalizeGrowthProfile(rawJson);
      const nextVersion = (existing?.version || 0) + 1;

      const saved = await db.upsertUserAiProfileGrowthSuccess(memberId, {
        ...normalized,
        version: nextVersion,
        generationMode: 'growth',
        sourceHash: context.sourceHash,
        provider: result.meta?.provider || '',
        model: result.meta?.model || '',
        requestId: result.meta?.requestId || '',
        promptTokens: result.usage?.promptTokens || 0,
        completionTokens: result.usage?.completionTokens || 0,
        totalTokens: result.usage?.totalTokens || 0,
        latencyMs: result.meta?.latencyMs || 0,
        retryCount: options.isRetry ? baseRetryCount + 1 : baseRetryCount,
        rawJson: normalized,
      });

      await db.insertUserAiProfileHistory(memberId, {
        ...saved,
        archivedReason: 'growth_success',
      });

      const memoryRows = await db.appendUserMemoryEntries(memberId, {
        profileVersion: nextVersion,
        entries: normalized.new_memories,
        requestId: result.meta?.requestId || '',
      });

      await saveProfileSnapshot(memberId, member, context.sourceHash, nextVersion);

      await db.insertMemberGrowthEvent(memberId, {
        eventType: 'growth_profile_generated',
        summary: normalized.learning_notes || 'Growth 画像已更新',
        payload: {
          version: nextVersion,
          preferenceConfidence: normalized.preference_confidence,
          newMemoryCount: memoryRows.length,
          sourceHash: context.sourceHash,
        },
      });

      return {
        ok: true,
        generated: true,
        memberId,
        profile: saved,
        newMemories: memoryRows,
        version: nextVersion,
        meta: result.meta,
        usage: result.usage,
      };
    } catch (err) {
      lastError = err;
      console.warn(
        `[member-ai-growth] 生成失败 memberId=${memberId} attempt=${attempt}/${MAX_PARSE_RETRY}:`,
        err.message
      );
    }
  }

  const failedProfile = await db.upsertUserAiProfileFailed(memberId, {
    errorMessage: lastError?.message || 'Growth 画像生成失败',
    retryCount: (options.isRetry ? baseRetryCount + 1 : baseRetryCount) + 1,
    provider: aiService.getConfig().provider,
    model: aiService.getConfig().model,
  });

  return {
    ok: false,
    generated: false,
    memberId,
    error: lastError?.message || 'Growth 画像生成失败',
    profile: failedProfile,
  };
}

async function getGrowthProfileBundle(memberId) {
  const member = await db.findMemberById(memberId);
  if (!member) return { error: '会员不存在' };

  const [profile, history, memories] = await Promise.all([
    db.getUserAiProfile(memberId),
    db.listUserAiProfileHistory(memberId, 20),
    db.listUserMemory(memberId, 50),
  ]);

  return {
    ok: true,
    memberId,
    profile,
    history,
    memories,
    aiConfigured: aiService.isConfigured(),
  };
}

/**
 * 记录资料/择偶变更事件（供外部钩子或脚本调用，不强制改现有 updateMember）
 */
async function recordProfileChangeEvent(memberId, changeType, payload = {}) {
  const member = await db.findMemberById(memberId);
  if (!member) return { error: '会员不存在' };
  const row = await db.insertMemberGrowthEvent(memberId, {
    eventType: changeType || 'profile_updated',
    summary: payload.summary || '会员资料或择偶要求发生变更',
    payload: {
      ...payload,
      sourceHash: computeSourceHash(member),
    },
  });
  return { ok: true, event: row };
}

module.exports = {
  computeSourceHash,
  collectFeedbackSignals,
  buildGrowthContext,
  normalizeGrowthProfile,
  getGrowthContext,
  generateGrowthProfile,
  getGrowthProfileBundle,
  recordProfileChangeEvent,
};
