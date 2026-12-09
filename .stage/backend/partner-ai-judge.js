/**
 * 可选 AI 语言分析：基于规则引擎结果和现有文字字段生成红娘可读的匹配解读。
 * 环境变量：MATCH_AI_API_KEY（必填才启用）、MATCH_AI_BASE_URL、MATCH_AI_MODEL
 * 兼容腾讯混元等 OpenAI-compatible chat/completions 服务；地址和模型用环境变量配置。
 */

const semantic = require('./partner-semantic');

const CACHE = new Map();
const CACHE_TTL_MS = 60 * 60 * 1000;

function isEnabled() {
  return !!getApiKey();
}

function getApiKey() {
  return String(
    process.env.MATCH_AI_API_KEY
    || process.env.TENCENT_AI_API_KEY
    || process.env.HUNYUAN_API_KEY
    || ''
  ).trim();
}

function getBaseUrl() {
  return String(
    process.env.MATCH_AI_BASE_URL
    || process.env.TENCENT_AI_BASE_URL
    || process.env.HUNYUAN_BASE_URL
    || 'https://api.hunyuan.cloud.tencent.com/v1'
  ).trim().replace(/\/$/, '');
}

function getModel() {
  return String(
    process.env.MATCH_AI_MODEL
    || process.env.TENCENT_AI_MODEL
    || process.env.HUNYUAN_MODEL
    || 'hunyuan-lite'
  ).trim();
}

function cacheGet(key) {
  const hit = CACHE.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_TTL_MS) {
    CACHE.delete(key);
    return null;
  }
  return hit.value;
}

function cacheSet(key, value) {
  CACHE.set(key, { at: Date.now(), value });
  if (CACHE.size > 500) {
    const first = CACHE.keys().next().value;
    CACHE.delete(first);
  }
}

function buildMemberBrief(member) {
  const p = member.profile || {};
  const v = member.values || {};
  const m = member.match || {};
  const prefs = m.partnerPrefs || {};
  const pp = semantic.buildCandidateContext(member);
  return {
    memberId: member.memberId,
    name: p.name || member.memberId,
    gender: p.gender,
    birthYear: p.birthYear,
    age: p.birthYear ? new Date().getFullYear() - parseInt(p.birthYear, 10) : p.age,
    city: p.city,
    hometown: p.hometown,
    height: p.height,
    education: p.education,
    school: p.school,
    income: p.income,
    industry: p.industry,
    occupation: p.occupation,
    workPace: p.workPace || '',
    careerLovePriority: p.careerLovePriority || '',
    nearTermFocus: p.nearTermFocus || '',
    careerStageHints: (() => {
      try {
        return require('./career-stage-matching').careerStageHintsForAi(member);
      } catch (_) {
        return null;
      }
    })(),
    marital: p.marital,
    children: p.children,
    housing: p.housing,
    car: p.car,
    smoking: p.smoking,
    drinking: p.drinking,
    sleepSchedule: p.sleepSchedule || '',
    dietHabit: p.dietHabit || '',
    fitnessHabit: p.fitnessHabit || '',
    petAttitude: p.petAttitude || '',
    socialHabit: p.socialHabit || '',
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
    softNeedHints: (() => {
      try {
        return require('./soft-need-matching').softNeedKeywordsForAi(member);
      } catch (_) {
        return null;
      }
    })(),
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
    mbti: p.mbti || '',
    appearanceType: p.appearanceType || '',
    smokingKind: pp.fields.smokingKind,
    drinkingKind: pp.fields.drinkingKind,
  };
}

function clamp(n, min = 0, max = 100) {
  const x = Number.isFinite(n) ? n : min;
  return Math.max(min, Math.min(max, Math.round(x)));
}

function boundedString(value, max = 240) {
  const s = String(value || '').trim();
  return s.length > max ? `${s.slice(0, max)}...` : s;
}

function cleanStringList(value, maxItems = 6, maxLen = 180) {
  const arr = Array.isArray(value) ? value : (value ? [value] : []);
  return arr
    .map((x) => boundedString(x, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

function recommendationLevel(score, hardBlocked) {
  if (hardBlocked && score < 60) return '不太推荐，核心冲突较多';
  if (score >= 90) return '强推荐，长期适配度很高';
  if (score >= 80) return '推荐，值得认真了解';
  if (score >= 70) return '可尝试，存在明确磨合点';
  if (score >= 60) return '谨慎推荐，需要先确认关键问题';
  if (score >= 40) return '不太推荐，核心冲突较多';
  return '不推荐';
}

function scoreCapLimit(scored) {
  const caps = scored.breakdown?.scoreCaps || scored.breakdown?.caps || scored.matchSuggestion?.scoreBreakdown?.caps || [];
  const nums = caps.map((c) => parseInt(c.cap, 10)).filter(Number.isFinite);
  return nums.length ? Math.min(...nums) : 100;
}

function buildAiMatchPrompt(seeker, candidate, scored) {
  const matchSuggestion = scored.matchSuggestion || {};
  const analysis = scored.marriageAnalysis || {};
  return `请基于现有字段，为婚恋匹配做 AI 语言分析，并返回严格 JSON。不要使用未出现的字段，不要编造信息。

会员A资料：
${JSON.stringify(buildMemberBrief(seeker), null, 0)}

会员B资料：
${JSON.stringify(buildMemberBrief(candidate), null, 0)}

规则引擎结果：
${JSON.stringify({
    score: scored.score,
    recommendationLevel: matchSuggestion.recommendationLevel,
    hardPass: scored.breakdown?.hardPass,
    hardScreen: matchSuggestion.hardScreen || analysis.hardScreen,
    valuesDimensions: matchSuggestion.valuesDimensions || analysis.valuesDimensions,
    risks: matchSuggestion.risks || analysis.risks,
    caps: scored.breakdown?.scoreCaps || analysis.caps,
    whyRecommended: matchSuggestion.whyRecommended,
    redFlags: matchSuggestion.redFlags,
  }, null, 0)}

分析要求：
1. 重点分析三观、关系目标、真诚期待、沟通节奏、人格表达、生活方式、文字自述中的同频和冲突。
2. 不能忽略硬性要求：年龄、身高、学历、收入、城市/异地、婚史、子女、烟酒、性格偏好必须先核对；未填写项按不限制处理。
3. 如果硬性要求不满足，必须明确写出「谁要求什么、对方实际是什么」，且不能给强推荐。
4. 兴趣爱好只能作为话题和生活方式辅助，不能推出三观一致；loveExperience / sincerityStyle / communicationPace / idealRelationship / feelsLovedDesc / feelsInsecureDesc / relationshipInsight / personalityDesc 才是真诚与聊得来的重要证据。
4.1 softNeedHints.roleHints 若出现「引导型/配合型/表达型/承接型」，优先判断互补是否成立（引导↔配合、表达↔承接），不要把互补误写成冲突。
4.2 择偶字段为空或「不限/皆可」视为无硬性要求，不得因此扣分或写缺失。
5. 没有字段就写“现有资料未体现”，不要提示不存在字段缺失。
6. 给 matchScoreAdjustment 时只能在 -5 到 5 之间；硬性条件不通过时不得给正数。

返回 JSON 格式：
{
  "overallSummary": "一句红娘可直接读给客户的总结",
  "hardRequirementConclusion": "硬性要求核对结论，必须包含双方要求和实际情况",
  "valuesInterpretation": "三观/文字字段的 AI 解读",
  "recommendationCopy": ["可直接介绍给客户的话术，2-5条"],
  "riskCopy": ["风险怎么说，2-5条"],
  "valueInsights": [{"dimension":"婚恋观/家庭观/生活观等","score":0-100,"conclusion":"简短结论","evidence":"双方原文或事实依据","risk":"需要确认什么"}],
  "matchScoreAdjustment": 0,
  "confidence": "高/中/低"
}`;
}

function normalizeAiMatchAnalysis(ai) {
  const valueInsights = (Array.isArray(ai.valueInsights) ? ai.valueInsights : [])
    .map((v) => ({
      dimension: boundedString(v.dimension, 24),
      score: clamp(parseInt(v.score, 10), 0, 100),
      conclusion: boundedString(v.conclusion, 120),
      evidence: boundedString(v.evidence, 220),
      risk: boundedString(v.risk, 180),
    }))
    .filter((v) => v.dimension && (v.conclusion || v.evidence || v.risk))
    .slice(0, 6);
  return {
    overallSummary: boundedString(ai.overallSummary, 260),
    hardRequirementConclusion: boundedString(ai.hardRequirementConclusion, 360),
    valuesInterpretation: boundedString(ai.valuesInterpretation, 360),
    recommendationCopy: cleanStringList(ai.recommendationCopy, 5, 260),
    riskCopy: cleanStringList(ai.riskCopy, 5, 260),
    valueInsights,
    matchScoreAdjustment: Math.max(-5, Math.min(5, parseInt(ai.matchScoreAdjustment, 10) || 0)),
    confidence: ['高', '中', '低'].includes(ai.confidence) ? ai.confidence : '中',
    provider: 'ai-language-analysis',
  };
}

async function analyzePairLanguage(seeker, candidate, scored) {
  if (!isEnabled()) return null;
  const cacheKey = `pair-language|${seeker.memberId}|${candidate.memberId}|${scored.score}|${JSON.stringify(scored.breakdown?.scoreCaps || [])}`;
  const cached = cacheGet(cacheKey);
  if (cached) return cached;
  try {
    const raw = await callChatJson({
      system: '你是“嘿！煤球”婚恋匹配分析引擎。你只基于输入中已有字段做分析，三观、真诚期待、沟通节奏和文字表达优先，但硬性择偶要求是前置约束。输出严格 JSON，不要 Markdown。',
      user: buildAiMatchPrompt(seeker, candidate, scored),
      temperature: 0.2,
    });
    const normalized = normalizeAiMatchAnalysis(raw);
    cacheSet(cacheKey, normalized);
    return normalized;
  } catch (err) {
    console.warn('[partner-ai-language]', err.message);
    return null;
  }
}

function mergeAiLanguageAnalysis(scored, ai) {
  if (!ai) return { ...scored, aiReviewed: true, aiLanguageReviewed: false };
  const hardBlocked = scored.breakdown?.hardPass === false
    || (scored.matchSuggestion?.hardScreen?.status && !['完全通过', '基本通过'].includes(scored.matchSuggestion.hardScreen.status));
  const capLimit = scoreCapLimit(scored);
  const safeAdjustment = hardBlocked ? Math.min(0, ai.matchScoreAdjustment) : ai.matchScoreAdjustment;
  const nextScore = clamp(Math.min(capLimit, (scored.score || 0) + safeAdjustment));
  const nextLevel = recommendationLevel(nextScore, hardBlocked);
  const matchSuggestion = scored.matchSuggestion || {};
  const previousLanguage = matchSuggestion.languageAnalysis || {};
  const aiRecommendation = [
    ai.overallSummary ? `AI解读：${ai.overallSummary}` : '',
    ai.hardRequirementConclusion ? `硬性要求核对：${ai.hardRequirementConclusion}` : '',
    ai.valuesInterpretation ? `三观与文字解读：${ai.valuesInterpretation}` : '',
    ...ai.recommendationCopy,
  ].filter(Boolean);
  const aiRisks = ai.riskCopy.filter(Boolean);
  const languageAnalysis = {
    ...previousLanguage,
    aiAnalysis: ai,
    recommendationCopy: [
      ...aiRecommendation,
      ...(previousLanguage.recommendationCopy || []),
    ].filter(Boolean).slice(0, 10),
    riskCopy: [
      ...aiRisks,
      ...(previousLanguage.riskCopy || []),
    ].filter(Boolean).slice(0, 10),
  };
  return {
    ...scored,
    score: nextScore,
    aiReviewed: true,
    aiLanguageReviewed: true,
    aiLanguageAnalysis: ai,
    reasons: [
      ai.overallSummary ? `AI解读：${ai.overallSummary}` : '',
      ...(scored.reasons || []),
    ].filter(Boolean).slice(0, 12),
    breakdown: {
      ...(scored.breakdown || {}),
      total: nextScore,
      aiLanguageAdjustment: safeAdjustment,
      aiLanguageConfidence: ai.confidence,
      recommendationLevel: nextLevel,
    },
    matchSuggestion: {
      ...matchSuggestion,
      recommendationLevel: nextLevel,
      confidence: ai.confidence || matchSuggestion.confidence,
      languageAnalysis,
      aiLanguageAnalysis: ai,
      recommendationCopy: languageAnalysis.recommendationCopy,
      riskCopy: languageAnalysis.riskCopy,
      whyRecommended: [
        ...aiRecommendation,
        ...(matchSuggestion.whyRecommended || []),
      ].filter(Boolean).slice(0, 9),
      redFlags: [
        ...aiRisks,
        ...(matchSuggestion.redFlags || []),
      ].filter(Boolean).slice(0, 9),
      scoreBreakdown: {
        ...(matchSuggestion.scoreBreakdown || {}),
        total: nextScore,
        aiLanguageAdjustment: safeAdjustment,
        aiLanguageConfidence: ai.confidence,
      },
    },
  };
}

function parseJsonContent(content) {
  const raw = String(content || '').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch (_) {
    const m = raw.match(/\{[\s\S]*\}/);
    if (!m) return {};
    return JSON.parse(m[0]);
  }
}

async function callChatJson({ system, user, temperature = 0.2 }) {
  const apiKey = getApiKey();
  const baseUrl = getBaseUrl();
  const model = getModel();

  const buildBody = (withJsonMode) => {
    const body = {
      model,
      temperature,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    };
    if (withJsonMode) body.response_format = { type: 'json_object' };
    return body;
  };
  const request = (withJsonMode) => fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(buildBody(withJsonMode)),
  });

  let res = await request(true);
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    if ((res.status === 400 || res.status === 422) && /response_format|json_object/i.test(errText)) {
      res = await request(false);
      if (res.ok) {
        const data = await res.json();
        const content = data.choices?.[0]?.message?.content || '{}';
        return parseJsonContent(content);
      }
    }
    throw new Error(`AI judge HTTP ${res.status}: ${errText.slice(0, 200)}`);
  }
  const data = await res.json();
  const content = data.choices?.[0]?.message?.content || '{}';
  return parseJsonContent(content);
}

async function enhanceScorePair(seeker, candidate, scored) {
  if (!isEnabled()) return scored;

  const ai = await analyzePairLanguage(seeker, candidate, scored);
  return mergeAiLanguageAnalysis({ ...scored, aiReviewed: true }, ai);
}

module.exports = {
  isEnabled,
  analyzePairLanguage,
  enhanceScorePair,
  callChatJson,
  buildMemberBrief,
};
