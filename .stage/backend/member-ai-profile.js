/**
 * AI 画像模块
 *
 * 读取会员资料、择偶要求、三观问卷，拼接 Prompt 后调用 AIService，
 * 解析严格 JSON 并保存至 user_ai_profile 表。
 *
 * 特性：重复生成、覆盖更新、失败重试、不影响现有业务逻辑。
 */

const db = require('./db');
const aiService = require('./ai-service');

/** 解析失败或 AI 调用失败时的额外重试次数（AIService 层另有 HTTP 重试） */
const MAX_PARSE_RETRY = 2;

const SYSTEM_PROMPT = `你是「嘿！煤球」婚恋平台的 AI 画像分析师。
你的任务是根据会员已有资料，生成结构化 AI 画像。

硬性规则：
1. 只基于输入中已有的字段分析，不得编造未出现的具体事实。
2. 缺失信息可通过合理推断标注为倾向性描述，但不得虚构学历、城市、收入等硬事实。
3. 必须严格输出 JSON，禁止 Markdown、禁止代码块、禁止任何 JSON 以外的文字。
4. 所有 tag 数组元素为简短中文标签（2-8 字），每个数组 3-6 个。
5. summary 为 80-200 字的中文总结，红娘可直接阅读。
6. communication_style 描述沟通风格（20-60 字）。
7. attachment_type 使用依恋类型术语（如：安全型、焦虑型、回避型、混乱型，或组合描述）。
8. feelsLovedDesc / feelsInsecureDesc 是会员自填的亲密关系感受，应重点用于 emotion_tags 与 attachment_type 分析，不得脱离原文臆造经历。
9. loveExperience / sincerityStyle / relationshipInsight / idealRelationship / communicationPace 用于判断真诚取向、相处期待与聊得来节奏，不得编造未出现的恋爱史细节。
10. 从 feelsLovedDesc / feelsInsecureDesc / personalityDesc / idealRelationship 提炼软性需求关键词与情感角色倾向（引导/配合、表达/承接、亲密/空间），写入 emotion_tags 与 communication_style，供后续互补匹配。`;

/**
 * 从会员记录中提取 AI 画像所需上下文
 * @param {object} member
 */
function buildMemberContext(member) {
  const p = member.profile || {};
  const v = member.values || {};
  const m = member.match || {};
  const prefs = m.partnerPrefs || {};
  const a = member.assessment || null;

  const profile = {
    memberId: member.memberId,
    name: p.name || member.memberId,
    gender: p.gender,
    birthYear: p.birthYear,
    age: p.age || (p.birthYear ? new Date().getFullYear() - parseInt(p.birthYear, 10) : null),
    city: p.city,
    hometown: p.hometown,
    height: p.height,
    education: p.education,
    school: p.school,
    occupation: p.occupation,
    industry: p.industry,
    income: p.income,
    workPace: p.workPace || '',
    careerLovePriority: p.careerLovePriority || '',
    nearTermFocus: p.nearTermFocus || '',
    housing: p.housing,
    car: p.car,
    marital: p.marital,
    children: p.children,
    smoking: p.smoking,
    drinking: p.drinking,
    sleepSchedule: p.sleepSchedule,
    dietHabit: p.dietHabit,
    fitnessHabit: p.fitnessHabit,
    petAttitude: p.petAttitude,
    socialHabit: p.socialHabit,
    mbti: p.mbti,
    appearanceType: p.appearanceType,
  };

  const values = {
    personalityTags: v.personalityTags || [],
    personalityDesc: v.personalityDesc || '',
    feelsLovedDesc: v.feelsLovedDesc || '',
    feelsInsecureDesc: v.feelsInsecureDesc || '',
    loveExperience: v.loveExperience || '',
    sincerityStyle: v.sincerityStyle || '',
    relationshipInsight: v.relationshipInsight || '',
    idealRelationship: v.idealRelationship || '',
    hobbies: v.hobbies || '',
    loveLanguage: v.loveLanguage || '',
    conflictStyle: v.conflictStyle || '',
    communicationPace: v.communicationPace || '',
    familyBoundary: v.familyBoundary || '',
    moneyStyle: v.moneyStyle || '',
    meiqiuType: v.meiqiuType || null,
  };

  const partnerRequirements = {
    seekingType: m.seekingType || '',
    acceptLongDistance: m.acceptLongDistance || '',
    marriagePlan: m.marriagePlan || '',
    wantChildren: m.wantChildren || '',
    partnerPrefs: {
      ageMin: prefs.ageMin ?? null,
      ageMax: prefs.ageMax ?? null,
      heightMin: prefs.heightMin ?? null,
      heightMax: prefs.heightMax ?? null,
      educationMin: prefs.educationMin || '',
      incomeMin: prefs.incomeMin || '',
      cityPreference: prefs.cityPreference || '',
      preferredCities: prefs.preferredCities || '',
      acceptMarital: prefs.acceptMarital || '',
      acceptPartnerChildren: prefs.acceptPartnerChildren || '',
      smokingTolerance: prefs.smokingTolerance || '',
      drinkingTolerance: prefs.drinkingTolerance || '',
      housingPref: prefs.housingPref || '',
      carPref: prefs.carPref || '',
      occupationPrefs: prefs.occupationPrefs || [],
      personalityPrefs: prefs.personalityPrefs || [],
      niceToHave: prefs.niceToHave || [],
      appearanceTypePrefs: prefs.appearanceTypePrefs || [],
      sleepSchedulePref: prefs.sleepSchedulePref || '',
      dietHabitPref: prefs.dietHabitPref || '',
      fitnessHabitPref: prefs.fitnessHabitPref || '',
      petAttitudePref: prefs.petAttitudePref || '',
      socialHabitPref: prefs.socialHabitPref || '',
    },
  };

  const assessment = a ? {
    completed: true,
    completedAt: a.completedAt || a.answeredAt || null,
    meiqiuType: a.meiqiuType || v.meiqiuType || null,
    dimensions: a.dimensions || null,
    analysis: a.analysis || null,
    fullSummary: a.report?.fullSummary || '',
    eightModules: a.report?.eightModules || null,
    reliability: a.reliability || a.report?.reliability || null,
  } : {
    completed: false,
    note: '会员尚未完成三观问卷',
  };

  return { profile, values, partnerRequirements, assessment };
}

/**
 * 构建用户 Prompt
 * @param {object} member
 */
function buildUserPrompt(member) {
  const ctx = buildMemberContext(member);
  return `请根据以下会员资料生成 AI 画像，严格按指定 JSON 格式输出。

## 用户资料
${JSON.stringify(ctx.profile, null, 2)}

## 三观与自我表达
${JSON.stringify(ctx.values, null, 2)}

## 择偶要求
${JSON.stringify(ctx.partnerRequirements, null, 2)}

## 三观问卷（煤球测评）
${JSON.stringify(ctx.assessment, null, 2)}

## 输出 JSON 格式（字段名必须完全一致，不得增减）
{
  "summary": "80-200字画像总结",
  "personality_tags": ["标签1", "标签2"],
  "growth_tags": ["标签1", "标签2"],
  "family_tags": ["标签1", "标签2"],
  "emotion_tags": ["标签1", "标签2"],
  "communication_style": "沟通风格描述",
  "attachment_type": "依恋类型"
}`;
}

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

/**
 * 校验并规范化 AI 返回的 JSON
 * @param {object} raw
 */
function normalizeAiProfile(raw) {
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
  };
}

/**
 * 获取会员 AI 画像
 * @param {string} memberId
 */
async function getMemberAiProfile(memberId) {
  const member = await db.findMemberById(memberId);
  if (!member) return { error: '会员不存在' };

  const profile = await db.getUserAiProfile(memberId);
  return {
    ok: true,
    memberId,
    profile,
    hasProfile: !!(profile && profile.status === 'success'),
    aiConfigured: aiService.isConfigured(),
  };
}

/**
 * 生成（或重新生成）会员 AI 画像
 * @param {string} memberId
 * @param {object} [options]
 * @param {boolean} [options.force=false] 强制覆盖已有画像
 */
async function generateMemberAiProfile(memberId, options = {}) {
  const member = await db.findMemberById(memberId);
  if (!member) return { error: '会员不存在' };

  if (!aiService.isConfigured()) {
    return {
      error: 'AI Service 未配置 API Key，请在服务端配置 AI_PROVIDER 与对应 API Key',
      code: 'NOT_CONFIGURED',
    };
  }

  const existing = await db.getUserAiProfile(memberId);
  const baseRetryCount = existing?.retryCount || 0;

  // 标记生成中
  await db.upsertUserAiProfilePending(memberId, {
    retryCount: options.isRetry ? baseRetryCount + 1 : baseRetryCount,
  });

  const userPrompt = buildUserPrompt(member);
  let lastError = null;

  for (let attempt = 1; attempt <= MAX_PARSE_RETRY; attempt += 1) {
    try {
      const result = await aiService.chatJson({
        scene: 'member-ai-profile',
        system: SYSTEM_PROMPT,
        user: userPrompt,
        temperature: 0.3,
        metadata: {
          memberId,
          attempt,
          force: !!options.force,
        },
      });

      if (!result.ok) {
        throw new Error(result.error?.message || result.message || 'AI 调用失败');
      }

      const rawJson = result.data?.json;
      if (!rawJson || typeof rawJson !== 'object') {
        throw new Error('AI 未返回有效 JSON 对象');
      }

      const normalized = normalizeAiProfile(rawJson);

      const saved = await db.upsertUserAiProfileSuccess(memberId, {
        ...normalized,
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

      return {
        ok: true,
        generated: true,
        memberId,
        profile: saved,
        meta: result.meta,
        usage: result.usage,
      };
    } catch (err) {
      lastError = err;
      console.warn(
        `[member-ai-profile] 生成失败 memberId=${memberId} attempt=${attempt}/${MAX_PARSE_RETRY}:`,
        err.message
      );
    }
  }

  const failedProfile = await db.upsertUserAiProfileFailed(memberId, {
    errorMessage: lastError?.message || '生成失败',
    retryCount: (options.isRetry ? baseRetryCount + 1 : baseRetryCount) + 1,
    provider: aiService.getConfig().provider,
    model: aiService.getConfig().model,
  });

  return {
    ok: false,
    generated: false,
    memberId,
    error: lastError?.message || 'AI 画像生成失败',
    profile: failedProfile,
  };
}

module.exports = {
  buildMemberContext,
  buildUserPrompt,
  normalizeAiProfile,
  getMemberAiProfile,
  generateMemberAiProfile,
};
