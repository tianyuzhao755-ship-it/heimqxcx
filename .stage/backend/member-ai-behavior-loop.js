/**
 * Growth AI 行为闭环
 *
 * 用户每一次行为 → AI/规则理解 → 更新 Memory → 影响下一次匹配排序
 *
 * 流程：
 *   trackBehavior() → 记录事件 → 写入 Memory（结构化 + 可选 LLM）
 *   suggestMatches 读取 Memory → growthBoost 排序加成
 *
 * 不修改 scorePair 规则分，不影响硬性匹配条件。
 */

const db = require('./db');
const aiService = require('./ai-service');
const behaviorPrompt = require('./ai-prompt/member-behavior-memory');
const { computeSourceHash } = require('./member-ai-growth');
const growthAuto = require('./member-ai-growth-auto');

const SIGNIFICANT_EVENTS = new Set([
  'assessment_completed',
  'date_feedback',
  'tuesday_feedback',
  'heartpick_interest',
  'partner_prefs_updated',
  'profile_updated',
  'admin_note',
]);

function isGrowthLoopEnabled() {
  const flag = String(process.env.AI_GROWTH_LOOP_ENABLED ?? 'true').trim().toLowerCase();
  return flag !== 'false' && flag !== '0';
}

function isBehaviorLlmEnabled() {
  const flag = String(process.env.AI_GROWTH_BEHAVIOR_LLM ?? 'true').trim().toLowerCase();
  return flag !== 'false' && flag !== '0' && aiService.isConfigured();
}

function boundedString(value, max = 400) {
  return String(value || '').trim().slice(0, max);
}

function buildStructuredMemories(eventType, payload = {}) {
  const memories = [];

  switch (eventType) {
    case 'profile_updated':
      memories.push({
        memory_type: 'behavior_pattern',
        content: boundedString(payload.summary || '用户更新了个人资料'),
        evidence: boundedString(payload.changedFields?.join('、') || 'profile_update', 200),
        confidence: '中',
      });
      break;
    case 'partner_prefs_updated':
      memories.push({
        memory_type: 'preference_signal',
        content: boundedString(payload.summary || '用户调整了择偶要求'),
        evidence: boundedString(payload.changedFields?.join('、') || 'partner_prefs', 200),
        confidence: '中',
      });
      break;
    case 'admin_note':
      memories.push({
        memory_type: 'admin_note',
        content: boundedString(payload.content || payload.summary),
        evidence: '管理员跟进备注',
        confidence: '高',
      });
      break;
    case 'assessment_completed':
      memories.push({
        memory_type: 'growth_summary',
        content: boundedString(`完成三观测评，煤球类型：${payload.meiqiuType || '未知'}`),
        evidence: 'assessment_submit',
        confidence: '高',
      });
      break;
    case 'date_feedback':
      memories.push({
        memory_type: 'feedback_insight',
        content: boundedString(
          `见面反馈：满意度 ${payload.satisfaction ?? '—'}，${payload.followUp || payload.interviewNotes || ''}`
        ),
        evidence: `date_id:${payload.dateId || ''}`,
        confidence: payload.satisfaction >= 4 ? '高' : '中',
      });
      break;
    case 'tuesday_feedback':
      memories.push({
        memory_type: 'feedback_insight',
        content: boundedString(
          `周二见面：决策 ${payload.decision || '—'}，${payload.continueInterest ? '愿意再见' : '暂不愿再见'}；心动点：${payload.interestedPoints || '—'}；顾虑：${payload.concernPoints || '—'}`
        ),
        evidence: `week:${payload.weekKey || ''}`,
        confidence: payload.decision === 'accept' ? '高' : '中',
      });
      if (Array.isArray(payload.rejectReasons) && payload.rejectReasons.length) {
        memories.push({
          memory_type: 'preference_signal',
          content: boundedString(`拒绝原因：${payload.rejectReasons.join('、')}`),
          evidence: 'tuesday_reject_reasons',
          confidence: '高',
        });
      }
      break;
    case 'heartpick_interest':
      memories.push({
        memory_type: 'preference_signal',
        content: boundedString(`对测评推荐第 ${payload.rank} 名表达心动意向`),
        evidence: `target:${payload.targetMemberId || ''}, score:${payload.matchScore ?? ''}`,
        confidence: '高',
      });
      break;
    case 'follow_log':
      memories.push({
        memory_type: 'behavior_pattern',
        content: boundedString(`跟进记录（${payload.type || '备注'}）：${payload.content || ''}`),
        evidence: 'follow_log',
        confidence: '中',
      });
      break;
    default:
      memories.push({
        memory_type: 'growth_summary',
        content: boundedString(payload.summary || `用户行为：${eventType}`),
        evidence: eventType,
        confidence: '低',
      });
  }

  return memories.filter((m) => m.content);
}

async function extractMemoriesWithLlm(memberId, eventType, payload, memberBrief) {
  if (!isBehaviorLlmEnabled() || !SIGNIFICANT_EVENTS.has(eventType)) {
    return null;
  }
  try {
    const result = await aiService.chatJson({
      scene: 'member-behavior-memory',
      system: behaviorPrompt.SYSTEM_PROMPT,
      user: behaviorPrompt.buildUserPrompt({ eventType, payload, memberBrief }),
      temperature: 0.2,
      metadata: { memberId, eventType },
    });
    if (!result.ok || !result.data?.json?.memories?.length) return null;
    return result.data.json.memories.map((m) => ({
      memory_type: m.memory_type || 'growth_summary',
      content: boundedString(m.content, 300),
      evidence: boundedString(m.evidence, 400),
      confidence: ['高', '中', '低'].includes(m.confidence) ? m.confidence : '中',
    })).filter((m) => m.content);
  } catch (err) {
    console.warn('[ai-behavior-loop] LLM memory extract failed:', err.message);
    return null;
  }
}

async function appendMemoriesForBehavior(memberId, eventType, payload, memberBrief) {
  const structured = buildStructuredMemories(eventType, payload);
  const llmMemories = await extractMemoriesWithLlm(memberId, eventType, payload, memberBrief);
  const merged = llmMemories?.length ? [...structured, ...llmMemories] : structured;

  const profile = await db.getUserAiProfile(memberId);
  const profileVersion = profile?.version || 0;

  return db.appendUserMemoryEntries(memberId, {
    profileVersion,
    requestId: `behavior-${eventType}-${Date.now()}`,
    entries: merged.slice(0, 6),
  });
}

/**
 * 追踪用户行为（异步，不阻塞主流程）
 * @param {string} memberId
 * @param {string} eventType
 * @param {object} payload
 */
async function trackBehavior(memberId, eventType, payload = {}) {
  if (!isGrowthLoopEnabled()) return { skipped: true, reason: 'loop_disabled' };
  const id = String(memberId || '').trim();
  if (!id) return { skipped: true, reason: 'no_member_id' };

  const member = await db.findMemberById(id);
  const memberBrief = member ? {
    memberId: id,
    gender: member.profile?.gender,
    city: member.profile?.city,
    sourceHash: computeSourceHash(member),
  } : { memberId: id };

  await db.insertMemberGrowthEvent(id, {
    eventType,
    summary: boundedString(payload.summary || eventType, 300),
    payload: { ...payload, trackedAt: new Date().toISOString() },
  });

  const memories = await appendMemoriesForBehavior(id, eventType, payload, memberBrief);

  console.info(
    `[ai-behavior-loop] tracked ${eventType} member=${id} memories=${memories.length}`
  );

  growthAuto.maybeAutoRegenerateGrowth(id).catch((err) => {
    console.warn('[ai-behavior-loop] auto growth check failed:', err.message);
  });

  return { ok: true, memberId: id, eventType, memoriesAdded: memories.length };
}

/** 非阻塞投递 */
function trackBehaviorAsync(memberId, eventType, payload = {}) {
  if (!isGrowthLoopEnabled()) return;
  setImmediate(() => {
    trackBehavior(memberId, eventType, payload).catch((err) => {
      console.warn('[ai-behavior-loop] track failed:', err.message);
    });
  });
}

function detectUpdateMemberEvents(body = {}) {
  const profileKeys = [
    'name', 'gender', 'birthYear', 'birthMonth', 'phone', 'wechat', 'city', 'address',
    'hometown', 'height', 'weight', 'education', 'school', 'occupation', 'industry',
    'income', 'housing', 'car', 'marital', 'children', 'smoking', 'drinking',
    'sleepSchedule', 'dietHabit', 'fitnessHabit', 'petAttitude', 'socialHabit', 'mbti',
    'personalityTags', 'personalityDesc', 'feelsLovedDesc', 'feelsInsecureDesc', 'hobbies', 'loveLanguage', 'conflictStyle',
    'familyBoundary', 'moneyStyle', 'idealRelationship', 'appearanceType', 'photoNote',
    'marriagePlan', 'acceptLongDistance', 'ageRange',
  ];
  const prefKeys = [
    'partnerAgeMin', 'partnerAgeMax', 'partnerHeightMin', 'partnerHeightMax',
    'partnerEducationMin', 'partnerIncomeMin', 'partnerCityPreference',
    'partnerPersonalityPrefs', 'partnerPreferredCities', 'partnerDealbreakers',
    'seekingType', 'wantChildren',
  ];
  const changedProfile = profileKeys.filter((k) => Object.prototype.hasOwnProperty.call(body, k));
  const changedPrefs = prefKeys.filter((k) => Object.prototype.hasOwnProperty.call(body, k));
  return { changedProfile, changedPrefs };
}

/** 统一：从请求 body 检测资料/择偶变更并追踪（管理端 + H5 自助登记） */
function trackMemberBodyChanges(memberId, body = {}, opts = {}) {
  if (!isGrowthLoopEnabled()) return;
  const source = opts.source || 'admin';

  if (opts.firstRegistration) {
    trackBehaviorAsync(memberId, 'profile_updated', {
      summary: '首次完成资料登记',
      changedFields: ['registration'],
      source: 'h5',
    });
    return;
  }

  const { changedProfile, changedPrefs } = detectUpdateMemberEvents(body);

  if (changedProfile.length) {
    trackBehaviorAsync(memberId, 'profile_updated', {
      summary: `${source === 'h5' ? '会员自助' : '后台'}更新了资料：${changedProfile.join('、')}`,
      changedFields: changedProfile,
      source,
    });
  }
  if (changedPrefs.length) {
    trackBehaviorAsync(memberId, 'partner_prefs_updated', {
      summary: `${source === 'h5' ? '会员自助' : '后台'}调整了择偶要求：${changedPrefs.join('、')}`,
      changedFields: changedPrefs,
      source,
    });
  }
  if (body.adminNotes != null && String(body.adminNotes).trim()) {
    trackBehaviorAsync(memberId, 'admin_note', {
      summary: '管理员更新了长期备注',
      content: boundedString(body.adminNotes, 500),
      source,
    });
  }
}

module.exports = {
  isGrowthLoopEnabled,
  isBehaviorLlmEnabled,
  trackBehavior,
  trackBehaviorAsync,
  detectUpdateMemberEvents,
  trackMemberBodyChanges,
  buildStructuredMemories,
};
