/**
 * 周二匹配 AI 推荐理由生成器
 *
 * 职责：事后解释生成，不参与配对、不调用 match engine、不改 score。
 * 输入：tuesday_match_results + members + user_ai_profile + weekly_mood + assessment
 * 输出：ai_match_pair_reason（pair_key = memberA|memberB|weekKey）
 */

const db = require('../db');
const aiService = require('../ai-service');
const assessmentModel = require('../assessment');
const { buildMemberBundle } = require('../member-ai-match-reason');
const tuesdayPrompt = require('../ai-prompt/tuesday-match-reason');
const aiOutputSchema = require('./tuesday-ai-output-schema');
const evidenceWeights = require('./tuesday-ai-evidence-weights');

const MAX_PARSE_RETRY = 2;

function normalizePairIds(memberAId, memberBId) {
  const a = String(memberAId || '').trim();
  const b = String(memberBId || '').trim();
  if (!a || !b) return null;
  return a <= b ? [a, b] : [b, a];
}

function buildTuesdayPairKey(memberAId, memberBId, weekKey) {
  return db.buildTuesdayAiMatchPairKey(memberAId, memberBId, weekKey);
}

function clampScore(n) {
  const x = parseInt(n, 10);
  if (!Number.isFinite(x)) return 0;
  return Math.max(0, Math.min(100, x));
}

function boundedString(value, max = 400) {
  const s = String(value || '').trim();
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

function cleanStringList(value, maxItems = 8, maxLen = 120) {
  const arr = Array.isArray(value) ? value : (value ? [value] : []);
  return arr
    .map((x) => String(x || '').trim())
    .filter(Boolean)
    .map((x) => (x.length > maxLen ? `${x.slice(0, maxLen)}…` : x))
    .slice(0, maxItems);
}

function enrichAssessmentForPrompt(member) {
  if (!member?.assessment) return null;
  const raw = member.assessment;
  let enriched = raw;
  try {
    if (raw.answers && (!raw.meiqiuType || !raw.dimensions)) {
      enriched = {
        ...raw,
        ...assessmentModel.enrichAssessment(raw, { member }),
      };
    } else if (raw.dimensions || raw.report) {
      enriched = assessmentModel.enrichAssessment(raw, { member }) || raw;
    }
  } catch (_) {
    enriched = raw;
  }
  return {
    completedAt: enriched.completedAt || enriched.answeredAt || null,
    meiqiuType: enriched.meiqiuType?.name || enriched.meiqiuType?.code || null,
    reliability: enriched.reliability || null,
    dimensions: enriched.dimensions || null,
    reportSummary: enriched.report?.summaryForMatchmaker
      || enriched.analysis?.loveStyle
      || enriched.report?.summary
      || null,
  };
}

function buildMemberPromptBundle(member, aiProfile, weeklyMood) {
  const bundle = buildMemberBundle(member, aiProfile);
  return {
    ...bundle,
    weeklyMood: boundedString(weeklyMood, 120),
    assessment: enrichAssessmentForPrompt(member),
  };
}

/**
 * 组装 Prompt 上下文（不调用 match engine，不解析 rule reasons）
 */
function buildTuesdayReasonContext({
  weekKey,
  resultRow,
  memberA,
  memberB,
  aiProfileA,
  aiProfileB,
  weeklyMoodA,
  weeklyMoodB,
  weekFeedbackA,
  weekFeedbackB,
}) {
  const publishedScore = resultRow?.score != null ? clampScore(resultRow.score) : null;
  return {
    tuesdayContext: {
      weekKey: String(weekKey || '').slice(0, 10),
      source: 'tuesday_match_results',
      publishedScore,
      note: 'publishedScore 只读对照，禁止复述为成功原因或匹配亮点',
    },
    weekFeedbackA: weekFeedbackA || null,
    weekFeedbackB: weekFeedbackB || null,
    memberA: buildMemberPromptBundle(memberA, aiProfileA, weeklyMoodA),
    memberB: buildMemberPromptBundle(memberB, aiProfileB, weeklyMoodB),
  };
}

function normalizeTuesdayAiReason(raw) {
  return aiOutputSchema.normalizeAiReasonOutput({
    key_match_points: raw.key_match_points ?? raw.common_strengths,
    key_risk_points: raw.key_risk_points ?? raw.potential_risks,
    recommendation_strategy: raw.recommendation_strategy ?? {
      type: raw.strategy_type,
      reason: raw.relationship_strategy ?? raw.reason_summary,
    },
    communication_advice: raw.conversation_advice,
    first_chat_suggestion: raw.first_chat_suggestion,
    first_meeting_suggestion: raw.first_meeting_suggestion ?? raw.first_date_suggestion,
    should_go_slow: raw.should_go_slow,
    confidence: raw.confidence ?? raw.confidence_score,
    reason_summary: raw.reason_summary,
    relationship_strategy: raw.relationship_strategy,
  });
}

function mapToDbRow(normalized, weekKey, publishedScore) {
  const suggestions = [
    normalized.communication_advice,
    normalized.first_chat_suggestion,
    normalized.first_meeting_suggestion,
    normalized.recommendation_strategy?.reason,
  ].filter(Boolean);

  return {
    match_score: normalized.confidence,
    advantages: normalized.key_match_points,
    risks: normalized.key_risk_points,
    suggestions,
    summary: normalized.recommendation_strategy?.reason || '',
    ruleEngineScore: publishedScore || 0,
    rawJson: {
      ...normalized,
      weekKey: String(weekKey || '').slice(0, 10),
      source: 'tuesday_ai_reason_v2',
      publishedScore: publishedScore || null,
    },
  };
}

async function loadTuesdayReasonInputs(memberAId, memberBId, weekKey, resultRow = null) {
  const ids = normalizePairIds(memberAId, memberBId);
  if (!ids) return { error: '请提供两位会员 ID' };
  const wk = String(weekKey || '').trim().slice(0, 10);
  if (!wk) return { error: '请提供 weekKey' };

  const [idA, idB] = ids;
  let result = resultRow;
  if (!result) {
    const rows = await db.listTuesdayMatchResults(wk);
    result = rows.find(
      (r) => (r.member_a_id === idA && r.member_b_id === idB)
        || (r.member_a_id === idB && r.member_b_id === idA)
    );
  }
  if (!result) {
    return { error: `未找到 ${wk} 周的匹配结果` };
  }

  const [memberA, memberB, aiProfileA, aiProfileB, enrollA, enrollB, fbA, fbB] = await Promise.all([
    db.findMemberById(result.member_a_id),
    db.findMemberById(result.member_b_id),
    db.getUserAiProfile(result.member_a_id),
    db.getUserAiProfile(result.member_b_id),
    db.getTuesdayMatchEnrollment(result.member_a_id, wk),
    db.getTuesdayMatchEnrollment(result.member_b_id, wk),
    db.getTuesdayMatchFeedback(result.member_a_id, wk),
    db.getTuesdayMatchFeedback(result.member_b_id, wk),
  ]);

  if (!memberA || !memberB) {
    return { error: '会员资料不存在' };
  }

  return {
    ok: true,
    weekKey: wk,
    memberAId: result.member_a_id,
    memberBId: result.member_b_id,
    result,
    memberA,
    memberB,
    aiProfileA,
    aiProfileB,
    weeklyMoodA: enrollA?.weekly_mood || '',
    weeklyMoodB: enrollB?.weekly_mood || '',
    weekFeedbackA: fbA ? evidenceWeights.normalizeFeedbackRow(fbA) : null,
    weekFeedbackB: fbB ? evidenceWeights.normalizeFeedbackRow(fbB) : null,
    publishedScore: clampScore(result.score),
  };
}

async function getTuesdayAiReason(memberAId, memberBId, weekKey) {
  const ids = normalizePairIds(memberAId, memberBId);
  if (!ids) return { error: '请提供两位会员 ID' };
  const wk = String(weekKey || '').trim().slice(0, 10);
  if (!wk) return { error: '请提供 weekKey' };

  const intelligence = await db.getAiMatchIntelligenceResultForPair(ids[0], ids[1], wk);
  const embedded = intelligence?.jsonResult?.ai_reason;
  if (embedded && (embedded.status === 'success' || embedded.recommendation_strategy)) {
    const interpretation = embedded.status === 'success'
      ? aiOutputSchema.normalizeCanonicalAiOutput(embedded)
      : null;
    return {
      ok: true,
      memberA: ids[0],
      memberB: ids[1],
      weekKey: wk,
      pairKey: buildTuesdayPairKey(ids[0], ids[1], wk),
      interpretation,
      ai_reason: embedded,
      hasReason: embedded.status === 'success',
      source: 'ai_match_intelligence_results',
      aiConfigured: aiService.isConfigured(),
      meta: {
        readOnly: true,
        llmInvoked: false,
        method: 'db_cache_json_parse',
      },
    };
  }

  const reason = await db.getTuesdayAiMatchPairReason(ids[0], ids[1], wk);
  const parsed = reason?.rawJson && typeof reason.rawJson === 'object'
    ? reason.rawJson
    : null;

  return {
    ok: true,
    memberA: ids[0],
    memberB: ids[1],
    weekKey: wk,
    pairKey: buildTuesdayPairKey(ids[0], ids[1], wk),
    reason,
    interpretation: parsed || (reason?.status === 'success' ? {
      reason_summary: reason.summary,
      common_strengths: reason.advantages || [],
      potential_risks: reason.risks || [],
      conversation_advice: (reason.suggestions || [])[0] || '',
      first_chat_suggestion: (reason.suggestions || [])[1] || '',
      first_date_suggestion: (reason.suggestions || [])[2] || '',
      relationship_strategy: (reason.suggestions || [])[3] || '',
      confidence_score: reason.matchScore || 0,
    } : null),
    hasReason: !!(reason && reason.status === 'success'),
    source: reason ? 'ai_match_pair_reason_legacy' : null,
    aiConfigured: aiService.isConfigured(),
    meta: {
      readOnly: true,
      llmInvoked: false,
      method: 'db_cache_json_parse',
    },
  };
}

/**
 * 生成周二 AI 推荐理由
 * @param {string} memberAId
 * @param {string} memberBId
 * @param {string} weekKey
 * @param {object} [options]
 * @param {object} [options.resultRow] 可传入已加载的 tuesday_match_results 行
 * @param {boolean} [options.force] 是否强制重新生成
 */
async function generateTuesdayAiReason(memberAId, memberBId, weekKey, options = {}) {
  const loaded = await loadTuesdayReasonInputs(memberAId, memberBId, weekKey, options.resultRow);
  if (loaded.error) return loaded;

  const {
    memberAId: idA,
    memberBId: idB,
    weekKey: wk,
    memberA,
    memberB,
    aiProfileA,
    aiProfileB,
    weeklyMoodA,
    weeklyMoodB,
    weekFeedbackA,
    weekFeedbackB,
    result,
    publishedScore,
  } = loaded;

  if (!aiService.isConfigured()) {
    return {
      error: 'AI Service 未配置 API Key',
      code: 'NOT_CONFIGURED',
    };
  }

  const persist = options.persist !== false;

  if (!persist && !options.force) {
    const intelligence = await db.getAiMatchIntelligenceResultForPair(idA, idB, wk);
    const cachedReason = intelligence?.jsonResult?.ai_reason;
    if (cachedReason?.status === 'success') {
      return {
        ok: true,
        generated: false,
        cached: true,
        persisted: false,
        memberA: idA,
        memberB: idB,
        weekKey: wk,
        pairKey: buildTuesdayPairKey(idA, idB, wk),
        interpretation: cachedReason,
      };
    }
  }

  if (persist) {
    const existing = await db.getTuesdayAiMatchPairReason(idA, idB, wk);
    if (existing?.status === 'success' && !options.force) {
      return {
        ok: true,
        generated: false,
        cached: true,
        memberA: idA,
        memberB: idB,
        weekKey: wk,
        pairKey: buildTuesdayPairKey(idA, idB, wk),
        reason: existing,
      };
    }
  }

  const baseRetryCount = persist
    ? ((await db.getTuesdayAiMatchPairReason(idA, idB, wk))?.retryCount || 0)
    : 0;

  if (persist) {
    await db.upsertTuesdayAiMatchPairReasonPending(idA, idB, wk, {
      ruleEngineScore: publishedScore,
      retryCount: options.isRetry ? baseRetryCount + 1 : baseRetryCount,
    });
  }

  const promptContext = buildTuesdayReasonContext({
    weekKey: wk,
    resultRow: result,
    memberA,
    memberB,
    aiProfileA,
    aiProfileB,
    weeklyMoodA,
    weeklyMoodB,
    weekFeedbackA,
    weekFeedbackB,
  });
  const userPrompt = tuesdayPrompt.buildUserPrompt(promptContext);

  let lastError = null;
  for (let attempt = 1; attempt <= MAX_PARSE_RETRY; attempt += 1) {
    try {
      const resultAi = await aiService.chatJson({
        scene: 'tuesday-match-reason',
        system: tuesdayPrompt.SYSTEM_PROMPT,
        user: userPrompt,
        temperature: 0.25,
        metadata: {
          memberA: idA,
          memberB: idB,
          weekKey: wk,
          attempt,
          publishedScore,
        },
      });

      if (!resultAi.ok) {
        throw new Error(resultAi.error?.message || resultAi.message || 'AI 调用失败');
      }

      const rawJson = resultAi.data?.json;
      if (!rawJson || typeof rawJson !== 'object') {
        throw new Error('AI 未返回有效 JSON 对象');
      }

      const normalized = normalizeTuesdayAiReason(rawJson);

      if (!persist) {
        return {
          ok: true,
          generated: true,
          persisted: false,
          memberA: idA,
          memberB: idB,
          weekKey: wk,
          pairKey: buildTuesdayPairKey(idA, idB, wk),
          interpretation: normalized,
          publishedScore,
          meta: resultAi.meta,
          usage: resultAi.usage,
        };
      }

      const dbPayload = mapToDbRow(normalized, wk, publishedScore);

      const saved = await db.upsertTuesdayAiMatchPairReasonSuccess(idA, idB, wk, {
        ...dbPayload,
        provider: resultAi.meta?.provider || '',
        model: resultAi.meta?.model || '',
        requestId: resultAi.meta?.requestId || '',
        promptTokens: resultAi.usage?.promptTokens || 0,
        completionTokens: resultAi.usage?.completionTokens || 0,
        totalTokens: resultAi.usage?.totalTokens || 0,
        latencyMs: resultAi.meta?.latencyMs || 0,
        retryCount: options.isRetry ? baseRetryCount + 1 : baseRetryCount,
      });

      return {
        ok: true,
        generated: true,
        memberA: idA,
        memberB: idB,
        weekKey: wk,
        pairKey: buildTuesdayPairKey(idA, idB, wk),
        interpretation: normalized,
        reason: saved,
        publishedScore,
        meta: resultAi.meta,
        usage: resultAi.usage,
      };
    } catch (err) {
      lastError = err;
      console.warn(
        `[tuesday-ai-reason] 生成失败 pair=${idA}|${idB}|${wk} attempt=${attempt}/${MAX_PARSE_RETRY}:`,
        err.message
      );
    }
  }

  if (!persist) {
    return {
      ok: false,
      generated: false,
      persisted: false,
      memberA: idA,
      memberB: idB,
      weekKey: wk,
      pairKey: buildTuesdayPairKey(idA, idB, wk),
      error: lastError?.message || '周二 AI 推荐理由生成失败',
      publishedScore,
    };
  }

  const failed = await db.upsertTuesdayAiMatchPairReasonFailed(idA, idB, wk, {
    errorMessage: lastError?.message || '生成失败',
    ruleEngineScore: publishedScore,
    retryCount: (options.isRetry ? baseRetryCount + 1 : baseRetryCount) + 1,
    provider: aiService.getConfig().provider,
    model: aiService.getConfig().model,
  });

  return {
    ok: false,
    generated: false,
    memberA: idA,
    memberB: idB,
    weekKey: wk,
    pairKey: buildTuesdayPairKey(idA, idB, wk),
    error: lastError?.message || '周二 AI 推荐理由生成失败',
    reason: failed,
    publishedScore,
  };
}

/**
 * 按 result 行生成（跑批后 worker 用）
 */
async function generateTuesdayAiReasonFromResult(resultRow, options = {}) {
  if (!resultRow?.member_a_id || !resultRow?.member_b_id || !resultRow?.week_key) {
    return { error: '无效的 tuesday_match_results 行' };
  }
  return generateTuesdayAiReason(
    resultRow.member_a_id,
    resultRow.member_b_id,
    resultRow.week_key,
    { ...options, resultRow }
  );
}

module.exports = {
  buildTuesdayPairKey,
  buildTuesdayReasonContext,
  normalizeTuesdayAiReason,
  loadTuesdayReasonInputs,
  getTuesdayAiReason,
  generateTuesdayAiReason,
  generateTuesdayAiReasonFromResult,
};
