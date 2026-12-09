/**
 * AI 匹配推荐理由模块
 *
 * 读取双方资料、AI 画像、择偶要求、三观与标签，调用 AIService 生成解读。
 * AI 仅负责解释，不参与、不修改系统匹配结果。
 */

const db = require('./db');
const aiService = require('./ai-service');
const matchAiRuntime = require('./match-ai-runtime');
const { buildMemberContext } = require('./member-ai-profile');
const { scorePairRuleOnly } = require('./member-manage');
const members = require('./members');

const MAX_PARSE_RETRY = 2;

const SYSTEM_PROMPT = `你是「嘿！煤球」婚恋平台的 AI 匹配解读顾问。
你的任务是根据双方资料，为红娘/管理员生成匹配解读报告。

重要原则：
1. 你只负责「解释与分析」，不负责决定系统是否匹配。系统规则引擎评分仅供参考。
2. 只基于输入中已有字段分析，不得编造未出现的具体事实（学历、收入、城市等硬信息）。
3. 必须严格输出 JSON，禁止 Markdown、禁止代码块、禁止 JSON 以外的任何文字。
4. match_score 是你对双方契合度的独立评估（0-100 整数），用于管理员参考，不影响系统匹配算法。
5. advantages / risks / suggestions 每条为 15-80 字中文，各 2-6 条，具体可落地。
6. summary 为 80-220 字，红娘可直接读给客户。
7. 硬性择偶条件冲突必须在 risks 中明确写出。
8. 若某方 AI 画像缺失，基于原始资料分析，并在 risks 中注明=提示资料不足。`;

function normalizePairIds(memberAId, memberBId) {
  const a = String(memberAId || '').trim();
  const b = String(memberBId || '').trim();
  if (!a || !b) return null;
  return a <= b ? [a, b] : [b, a];
}

function buildPairKey(memberAId, memberBId) {
  const ids = normalizePairIds(memberAId, memberBId);
  if (!ids) return null;
  return `${ids[0]}|${ids[1]}`;
}

function collectMemberTags(member) {
  const p = member.profile || {};
  const v = member.values || {};
  const m = member.match || {};
  const prefs = m.partnerPrefs || {};
  const tags = [];

  (v.personalityTags || []).forEach((t) => tags.push({ type: 'personality', value: t }));
  (prefs.personalityPrefs || []).forEach((t) => tags.push({ type: 'partnerPersonalityPref', value: t }));
  (prefs.occupationPrefs || []).forEach((t) => tags.push({ type: 'partnerOccupationPref', value: t }));
  (prefs.niceToHave || []).forEach((t) => tags.push({ type: 'niceToHave', value: t }));
  (prefs.appearanceTypePrefs || []).forEach((t) => tags.push({ type: 'appearancePref', value: t }));
  if (p.appearanceType) tags.push({ type: 'appearanceType', value: p.appearanceType });
  if (v.meiqiuType?.name) tags.push({ type: 'meiqiuType', value: v.meiqiuType.name });
  if (member.assessment?.meiqiuType?.name) {
    tags.push({ type: 'assessmentMeiqiuType', value: member.assessment.meiqiuType.name });
  }

  return tags;
}

/**
 * @param {object} member
 * @param {object|null} aiProfile
 */
function buildMemberBundle(member, aiProfile) {
  const ctx = buildMemberContext(member);
  return {
    ...ctx,
    tags: collectMemberTags(member),
    aiProfile: aiProfile && aiProfile.status === 'success' ? {
      summary: aiProfile.summary,
      personalityTags: aiProfile.personalityTags,
      growthTags: aiProfile.growthTags,
      familyTags: aiProfile.familyTags,
      emotionTags: aiProfile.emotionTags,
      communicationStyle: aiProfile.communicationStyle,
      attachmentType: aiProfile.attachmentType,
      generatedAt: aiProfile.generatedAt,
    } : {
      available: false,
      note: aiProfile?.status === 'failed'
        ? `AI 画像生成失败：${aiProfile.errorMessage || '未知'}`
        : '尚未生成 AI 画像',
    },
  };
}

/**
 * @param {object} memberA
 * @param {object} memberB
 * @param {object|null} aiProfileA
 * @param {object|null} aiProfileB
 * @param {object} ruleEngine
 */
function buildUserPrompt(memberA, memberB, aiProfileA, aiProfileB, ruleEngine) {
  const bundleA = buildMemberBundle(memberA, aiProfileA);
  const bundleB = buildMemberBundle(memberB, aiProfileB);

  return `请分析以下两位会员的匹配情况，输出严格 JSON。

## 系统规则引擎参考（仅供对照，你的 match_score 是独立评估）
${JSON.stringify(ruleEngine, null, 2)}

## 会员 A
${JSON.stringify(bundleA, null, 2)}

## 会员 B
${JSON.stringify(bundleB, null, 2)}

## 输出 JSON 格式（字段名必须完全一致，不得增减）
{
  "match_score": 91,
  "advantages": ["优势1", "优势2"],
  "risks": ["风险1", "风险2"],
  "suggestions": ["建议1", "建议2"],
  "summary": "80-220字总结"
}`;
}

function clampScore(n) {
  const x = parseInt(n, 10);
  if (!Number.isFinite(x)) return 0;
  return Math.max(0, Math.min(100, x));
}

function cleanStringList(value, maxItems = 8, maxLen = 120) {
  const arr = Array.isArray(value) ? value : (value ? [value] : []);
  return arr
    .map((x) => String(x || '').trim())
    .filter(Boolean)
    .map((x) => (x.length > maxLen ? `${x.slice(0, maxLen)}…` : x))
    .slice(0, maxItems);
}

function boundedString(value, max = 400) {
  const s = String(value || '').trim();
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

function normalizeAiMatchReason(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('AI 返回为空或格式无效');
  }
  const summary = boundedString(raw.summary, 400);
  if (!summary) {
    throw new Error('AI 返回缺少 summary 字段');
  }
  return {
    match_score: clampScore(raw.match_score),
    advantages: cleanStringList(raw.advantages),
    risks: cleanStringList(raw.risks),
    suggestions: cleanStringList(raw.suggestions),
    summary,
  };
}

function buildRuleEngineSnapshot(a, b, scored, ruleEngineScoreOverride) {
  const scoredResult = scored || scorePairRuleOnly(a, b);
  return {
    score: ruleEngineScoreOverride != null ? clampScore(ruleEngineScoreOverride) : scoredResult.score,
    hardPass: scoredResult.breakdown?.hardPass ?? true,
    recommendationLevel: scoredResult.breakdown?.recommendationLevel
      || scoredResult.matchSuggestion?.recommendationLevel
      || '',
    topReasons: (scoredResult.reasons || []).slice(0, 6),
    whyRecommended: (scoredResult.matchSuggestion?.whyRecommended || []).slice(0, 4),
    redFlags: (scoredResult.matchSuggestion?.redFlags || []).slice(0, 4),
    note: '此评分为系统规则引擎结果，AI 解读不得修改系统匹配决策',
  };
}

async function getAiMatchReason(memberAId, memberBId) {
  const ids = normalizePairIds(memberAId, memberBId);
  if (!ids) return { error: '请提供两位会员 ID' };
  if (ids[0] === ids[1]) return { error: '请选择两位不同会员' };

  const reason = await db.getAiMatchPairReason(ids[0], ids[1]);
  return {
    ok: true,
    memberA: ids[0],
    memberB: ids[1],
    pairKey: buildPairKey(ids[0], ids[1]),
    reason,
    hasReason: !!(reason && reason.status === 'success'),
    aiConfigured: aiService.isConfigured(),
    meta: {
      readOnly: true,
      llmInvoked: false,
      method: 'db_cache',
    },
  };
}

/**
 * @param {string} memberAId
 * @param {string} memberBId
 * @param {object} [options]
 * @param {number} [options.ruleEngineScore] 前端传入的规则引擎分（可选）
 */
async function generateAiMatchReason(memberAId, memberBId, options = {}) {
  const ids = normalizePairIds(memberAId, memberBId);
  if (!ids) return { error: '请提供两位会员 ID' };
  if (ids[0] === ids[1]) return { error: '请选择两位不同会员' };

  if (!matchAiRuntime.isMatchAiConfigured()) {
    return {
      error: '匹配 AI 未配置 API Key，请设置 ZHIPU_API_KEY（智谱 BigModel）',
      code: 'NOT_CONFIGURED',
    };
  }

  const [idA, idB] = ids;
  const memberA = await members.findMember(idA);
  const memberB = await members.findMember(idB);
  if (!memberA) return { error: '会员 A 不存在' };
  if (!memberB) return { error: '会员 B 不存在' };

  const existing = await db.getAiMatchPairReason(idA, idB);
  const baseRetryCount = existing?.retryCount || 0;

  const scored = scorePairRuleOnly(memberA, memberB);
  const ruleEngine = buildRuleEngineSnapshot(
    memberA,
    memberB,
    scored,
    options.ruleEngineScore
  );

  await db.upsertAiMatchPairReasonPending(idA, idB, {
    ruleEngineScore: ruleEngine.score,
    retryCount: options.isRetry ? baseRetryCount + 1 : baseRetryCount,
  });

  const aiProfileA = await db.getUserAiProfile(idA);
  const aiProfileB = await db.getUserAiProfile(idB);
  const userPrompt = buildUserPrompt(memberA, memberB, aiProfileA, aiProfileB, ruleEngine);

  let lastError = null;

  for (let attempt = 1; attempt <= MAX_PARSE_RETRY; attempt += 1) {
    try {
      const result = await aiService.chatJson({
        scene: 'match-ai-reason',
        system: SYSTEM_PROMPT,
        user: userPrompt,
        temperature: 0.25,
        metadata: {
          memberA: idA,
          memberB: idB,
          attempt,
          ruleEngineScore: ruleEngine.score,
        },
      });

      if (!result.ok) {
        throw new Error(result.error?.message || result.message || 'AI 调用失败');
      }

      const rawJson = result.data?.json;
      if (!rawJson || typeof rawJson !== 'object') {
        throw new Error('AI 未返回有效 JSON 对象');
      }

      const normalized = normalizeAiMatchReason(rawJson);

      const saved = await db.upsertAiMatchPairReasonSuccess(idA, idB, {
        ...normalized,
        ruleEngineScore: ruleEngine.score,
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
        memberA: idA,
        memberB: idB,
        reason: saved,
        ruleEngineScore: ruleEngine.score,
        meta: result.meta,
        usage: result.usage,
      };
    } catch (err) {
      lastError = err;
      console.warn(
        `[ai-match-reason] 生成失败 pair=${idA}|${idB} attempt=${attempt}/${MAX_PARSE_RETRY}:`,
        err.message
      );
    }
  }

  const failed = await db.upsertAiMatchPairReasonFailed(idA, idB, {
    errorMessage: lastError?.message || '生成失败',
    ruleEngineScore: ruleEngine.score,
    retryCount: (options.isRetry ? baseRetryCount + 1 : baseRetryCount) + 1,
    provider: aiService.getConfig().provider,
    model: aiService.getConfig().model,
  });

  return {
    ok: false,
    generated: false,
    memberA: idA,
    memberB: idB,
    error: lastError?.message || 'AI 匹配解读生成失败',
    reason: failed,
    ruleEngineScore: ruleEngine.score,
  };
}

module.exports = {
  normalizePairIds,
  buildPairKey,
  buildMemberBundle,
  buildUserPrompt,
  normalizeAiMatchReason,
  getAiMatchReason,
  generateAiMatchReason,
};
