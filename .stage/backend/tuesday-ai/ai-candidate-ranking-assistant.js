/**
 * 婚恋匹配辅助排序系统
 *
 * 输入：用户 A、候选列表、engine score、心情、历史反馈
 * 输出：recommended_order、best_match、alternative_best_match、risk_notes、reasoning
 *
 * 不参与配对决策、不调用 runTuesdayMatching、不修改 engine score、不替换 TOP1。
 */

const db = require('../db');
const aiService = require('../ai-service');
const assessmentModel = require('../assessment');
const tuesdayMatchEngine = require('../tuesday-match-engine');
const { buildMemberBundle } = require('../member-ai-match-reason');
const predictor = require('./relationship-success-predictor');
const rankingPrompt = require('../ai-prompt/ai-candidate-ranking-assistant');

const MAX_PARSE_RETRY = 2;
const HISTORY_LIMIT = 12;
const ASYMMETRY_WARN = 15;

function clampPct(n) {
  const x = parseInt(n, 10);
  if (!Number.isFinite(x)) return 0;
  return Math.max(0, Math.min(100, x));
}

function boundedString(value, max = 300) {
  const s = String(value || '').trim();
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

function oppositeGender(a, b) {
  const ga = a?.profile?.gender;
  const gb = b?.profile?.gender;
  if (!ga || !gb) return false;
  return (ga === '男' && gb === '女') || (ga === '女' && gb === '男');
}

function sanitizeBreakdown(scored) {
  if (!scored) return null;
  return {
    total: clampPct(scored.total),
    hard: clampPct(scored.hard),
    assessment: clampPct(scored.assessment),
    preference: clampPct(scored.preference),
    mood: clampPct(scored.mood),
    assessmentWarnings: (scored.assessmentWarnings || []).slice(0, 4),
    assessmentReasons: (scored.assessmentReasons || []).slice(0, 4),
    preferenceReasons: (scored.preferenceReasons || []).slice(0, 3),
    moodNote: boundedString(scored.moodNote, 120),
  };
}

function normalizeBreakdownInput(raw) {
  if (!raw || typeof raw !== 'object') return { viewerToCandidate: null, candidateToViewer: null };
  return {
    viewerToCandidate: sanitizeBreakdown(
      raw.viewerToCandidate || raw.ab || raw.forward || raw.viewer_to_candidate
    ),
    candidateToViewer: sanitizeBreakdown(
      raw.candidateToViewer || raw.ba || raw.reverse || raw.candidate_to_viewer
    ),
  };
}

function normalizeCandidateEntry(raw, index = 0) {
  if (!raw || typeof raw !== 'object') return null;
  const candidateId = String(
    raw.candidateId || raw.candidate_id || raw.id || raw.memberId || raw.member_id || ''
  ).trim();
  if (!candidateId) return null;

  const breakdown = normalizeBreakdownInput(raw.scoreBreakdown || raw.breakdown || raw);
  const fwd = breakdown.viewerToCandidate?.total;
  const rev = breakdown.candidateToViewer?.total;
  const combined = raw.combinedScore ?? raw.combined_score ?? raw.engineScore
    ?? raw.engine_score ?? raw.total ?? raw.score;
  const combinedScore = clampPct(
    combined != null ? combined : (fwd != null && rev != null ? Math.round((fwd + rev) / 2) : fwd)
  );

  return {
    candidateId,
    engineRank: parseInt(raw.engineRank ?? raw.engine_rank ?? raw.rank, 10) || index + 1,
    engineScore: combinedScore,
    combinedScore,
    scoreBreakdown: breakdown,
    isMutualTop1: !!(raw.isMutualTop1 ?? raw.is_mutual_top1 ?? raw.mutualTop1),
    matchKind: raw.matchKind || raw.match_kind || '',
  };
}

function normalizeEngineCandidateList(list = []) {
  const arr = Array.isArray(list) ? list : [];
  return arr
    .map((item, i) => normalizeCandidateEntry(item, i))
    .filter(Boolean)
    .sort((a, b) => a.engineRank - b.engineRank || b.combinedScore - a.combinedScore);
}

function getEngineTop1(candidates = []) {
  const sorted = [...candidates].sort((a, b) => a.engineRank - b.engineRank);
  return sorted[0] || null;
}

function buildProfileSnapshot(member, aiProfile) {
  if (!member) return null;
  const bundle = buildMemberBundle(member, aiProfile || null);
  return {
    memberId: member.memberId,
    name: bundle.profile?.name || member.memberId,
    gender: bundle.profile?.gender || '',
    city: bundle.profile?.city || '',
    assessment: bundle.assessment || null,
    aiProfile: bundle.aiProfile,
    tags: (bundle.tags || []).slice(0, 8),
  };
}

function computeAiRankScore(candidate) {
  const fwd = candidate.scoreBreakdown?.viewerToCandidate?.total ?? candidate.combinedScore ?? 0;
  const rev = candidate.scoreBreakdown?.candidateToViewer?.total ?? 0;

  let score;
  if (rev) {
    const minDir = Math.min(fwd, rev);
    const avgDir = (fwd + rev) / 2;
    score = minDir * 0.55 + avgDir * 0.45;
  } else {
    score = fwd * 0.9;
  }

  const warnings = [
    ...(candidate.scoreBreakdown?.viewerToCandidate?.assessmentWarnings || []),
    ...(candidate.scoreBreakdown?.candidateToViewer?.assessmentWarnings || []),
  ];
  score -= warnings.length * 3;

  if (rev) {
    const asymmetry = Math.abs(fwd - rev);
    if (asymmetry >= ASYMMETRY_WARN) score -= Math.min(12, (asymmetry - ASYMMETRY_WARN) * 0.6 + 4);
  }

  const prefReasons = [
    ...(candidate.scoreBreakdown?.viewerToCandidate?.preferenceReasons || []),
    ...(candidate.scoreBreakdown?.candidateToViewer?.preferenceReasons || []),
  ];
  const prefMiss = prefReasons.filter((r) => /未满足|不符|差距|偏低/.test(String(r))).length;
  score -= prefMiss * 4;

  if (candidate.isMutualTop1) score += 6;

  return clampPct(score);
}

function buildCandidateRiskNote(candidate) {
  const warnings = [
    ...(candidate.scoreBreakdown?.viewerToCandidate?.assessmentWarnings || []),
    ...(candidate.scoreBreakdown?.candidateToViewer?.assessmentWarnings || []),
  ];
  const fwd = candidate.scoreBreakdown?.viewerToCandidate?.total ?? candidate.engineScore ?? 0;
  const rev = candidate.scoreBreakdown?.candidateToViewer?.total ?? 0;
  const asymmetry = rev ? Math.abs(fwd - rev) : 0;

  if (warnings.length) return boundedString(`需关注：${warnings[0]}`, 80);
  if (asymmetry >= ASYMMETRY_WARN) {
    return boundedString(`双向分差 ${asymmetry}，建议慢热验证真实互动`, 80);
  }
  if (candidate.isMutualTop1) return '';
  return '';
}

function buildRiskNotes(scoredCandidates) {
  const notes = {};
  scoredCandidates.forEach((c) => {
    notes[c.candidateId] = buildCandidateRiskNote(c);
  });
  return notes;
}

function enforceEngineTop1Order(orderIds, engineTopId, allCandidateIds) {
  const engineId = String(engineTopId || '').trim();
  const allIds = allCandidateIds.map((id) => String(id).trim()).filter(Boolean);
  if (!engineId || !allIds.length) return allIds;

  const seen = new Set();
  const result = [engineId];
  seen.add(engineId);

  (orderIds || []).forEach((id) => {
    const cid = String(id).trim();
    if (!cid || seen.has(cid) || !allIds.includes(cid)) return;
    seen.add(cid);
    result.push(cid);
  });

  allIds.forEach((id) => {
    if (!seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  });

  return result;
}

function buildRecommendedOrderDetail(scored, engineTopId) {
  const engineTopRank = scored.find((c) => c.candidateId === engineTopId)?.engineRank || 1;
  return scored.map((c, idx) => ({
    candidate_id: c.candidateId,
    rank: idx + 1,
    engine_rank: c.engineRank,
    engine_score: c.engineScore,
    rank_delta: c.engineRank - (idx + 1),
    ai_score: c.aiScore,
    combined_score: c.combinedScore,
    is_mutual_top1: !!c.isMutualTop1,
    rationale: boundedString(
      c.candidateId === engineTopId
        ? '引擎 TOP1，排序建议保持不变'
        : c.engineRank < idx + 1
          ? `AI 辅助排序提升至第 ${idx + 1} 位（引擎第 ${c.engineRank} 位）`
          : c.engineRank > idx + 1
            ? `稳定性参考略低，建议排序第 ${idx + 1} 位（引擎第 ${c.engineRank} 位）`
            : '与引擎排序一致',
      120
    ),
    method: 'rule_heuristic',
  }));
}

function pickAlternativeBestMatch(scored, engineTopId) {
  const alt = scored.find((c) => c.candidateId !== engineTopId);
  return alt?.candidateId || '';
}

function buildRankingReasoning(scored, engineTopId, alternativeId, reorderedCount) {
  const engineTop = scored.find((c) => c.candidateId === engineTopId);
  const alt = scored.find((c) => c.candidateId === alternativeId);
  const parts = [
    `引擎 TOP1（${engineTopId}，score ${engineTop?.engineScore ?? '—'}）保持不变`,
  ];
  if (alternativeId && alt) {
    parts.push(`次优辅助建议为 ${alternativeId}（AI 参考分 ${alt.aiScore}，引擎第 ${alt.engineRank} 位）`);
  }
  if (reorderedCount > 0) {
    parts.push(`其余 ${reorderedCount} 位候选人顺序有微调，仅供了解节奏参考`);
  } else {
    parts.push('其余候选人顺序与引擎一致');
  }
  parts.push('本排序不改变 engine score，不替换 TOP1');
  return boundedString(parts.join('；'), 220);
}

function rankCandidatesRuleBased(input = {}) {
  const viewerId = String(input.viewerId || input.viewer?.memberId || '').trim();
  const candidates = normalizeEngineCandidateList(input.engineCandidateList || input.candidates);
  if (!viewerId) return { error: '请提供 viewerId' };
  if (!candidates.length) {
    return {
      ok: true,
      viewerId,
      recommended_order: [],
      best_match: '',
      alternative_best_match: '',
      risk_notes: {},
      reasoning: '暂无候选人',
      meta: { candidateCount: 0, method: 'rule_heuristic' },
    };
  }

  const engineTop = getEngineTop1(candidates);
  const engineTopId = engineTop.candidateId;

  const scored = candidates.map((c) => ({
    ...c,
    aiScore: computeAiRankScore(c),
  }));

  const others = scored
    .filter((c) => c.candidateId !== engineTopId)
    .sort((a, b) => b.aiScore - a.aiScore || b.combinedScore - a.combinedScore || a.engineRank - b.engineRank);

  const orderedScored = [
    scored.find((c) => c.candidateId === engineTopId) || engineTop,
    ...others,
  ].filter(Boolean);

  const aiOrderIds = orderedScored.map((c) => c.candidateId);
  const allIds = candidates.map((c) => c.candidateId);
  const recommended_order = enforceEngineTop1Order(aiOrderIds, engineTopId, allIds);
  const alternative_best_match = pickAlternativeBestMatch(
    [...others].sort((a, b) => b.aiScore - a.aiScore),
    engineTopId
  );

  const recommended_order_detail = buildRecommendedOrderDetail(
    orderedScored.map((c, idx) => ({ ...c, displayRank: idx + 1 })),
    engineTopId
  );

  const reorderedCount = recommended_order_detail.filter((r) => r.rank_delta !== 0).length;

  return {
    ok: true,
    viewerId,
    recommended_order,
    best_match: engineTopId,
    alternative_best_match,
    risk_notes: buildRiskNotes(orderedScored),
    reasoning: buildRankingReasoning(orderedScored, engineTopId, alternative_best_match, reorderedCount),
    recommended_order_detail,
    stable_top1: {
      candidate_id: engineTopId,
      confidence: engineTop?.isMutualTop1 ? '高' : '中',
      mutual: !!engineTop?.isMutualTop1,
      engine_agrees: true,
      engine_score: engineTop?.engineScore,
      ai_score: engineTop?.aiScore,
      engine_rank: 1,
      rationale: '引擎 TOP1 不可替换，排序建议保持首位',
      method: 'rule_heuristic',
    },
    meta: {
      candidateCount: candidates.length,
      engineTopId,
      reorderedCount,
      method: 'rule_heuristic',
    },
  };
}

function buildRankingContext(input = {}) {
  const viewerId = String(input.viewerId || input.viewer?.memberId || '').trim();
  const viewer = input.viewer || input.userProfiles?.[viewerId];
  const candidates = normalizeEngineCandidateList(input.engineCandidateList || input.candidates);
  const engineTop = getEngineTop1(candidates);
  const profiles = input.userProfiles || {};

  const profileSnapshots = {};
  Object.keys(profiles).forEach((id) => {
    profileSnapshots[id] = typeof profiles[id]?.memberId === 'string'
      ? buildProfileSnapshot(profiles[id], input.aiProfilesByMember?.[id])
      : profiles[id];
  });

  return {
    userA: buildProfileSnapshot(viewer, input.aiProfilesByMember?.[viewerId]) || { memberId: viewerId },
    candidates: candidates.map((c) => ({
      candidate_id: c.candidateId,
      engine_rank: c.engineRank,
      engine_score: c.engineScore,
      is_mutual_top1: c.isMutualTop1,
      score_breakdown: c.scoreBreakdown,
      profile: profileSnapshots[c.candidateId] || null,
      historicalFeedback: input.historicalFeedbackByMember?.[c.candidateId]?.summary || null,
    })),
    engineTop1: engineTop ? {
      candidate_id: engineTop.candidateId,
      engine_rank: engineTop.engineRank,
      engine_score: engineTop.engineScore,
      is_mutual_top1: engineTop.isMutualTop1,
      note: '不可替换，必须作为 best_match 与 recommended_order 首位',
    } : null,
    weeklyMood: {
      userA: boundedString(input.moodA || input.weeklyMoodA || '', 120),
      byCandidate: candidates.reduce((acc, c) => {
        acc[c.candidateId] = boundedString(input.moodByCandidate?.[c.candidateId] || '', 120);
        return acc;
      }, {}),
    },
    historicalFeedback: {
      userA: input.historicalFeedbackByMember?.[viewerId]?.summary || null,
      byCandidate: candidates.reduce((acc, c) => {
        acc[c.candidateId] = input.historicalFeedbackByMember?.[c.candidateId]?.summary || null;
        return acc;
      }, {}),
    },
  };
}

function normalizeRiskNotes(raw, candidateIds = []) {
  const notes = {};
  const source = raw && typeof raw === 'object' ? raw : {};
  candidateIds.forEach((id) => {
    notes[id] = boundedString(source[id] || '', 100);
  });
  return notes;
}

function normalizeRankingResult(raw, engineCandidates = []) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('排名结果为空或格式无效');
  }

  const engineTop = getEngineTop1(engineCandidates);
  const engineTopId = engineTop?.candidateId || '';
  const allIds = engineCandidates.map((c) => c.candidateId);

  let orderRaw = Array.isArray(raw.recommended_order) ? raw.recommended_order : [];
  const orderIds = orderRaw.map((item) => (
    typeof item === 'string'
      ? item.trim()
      : String(item.candidate_id || item.candidateId || '').trim()
  )).filter(Boolean);

  const recommended_order = enforceEngineTop1Order(orderIds, engineTopId, allIds);
  const best_match = engineTopId || String(raw.best_match || raw.bestMatch || '').trim();
  let alternative_best_match = String(raw.alternative_best_match || raw.alternativeBestMatch || '').trim();
  if (alternative_best_match === best_match) {
    alternative_best_match = recommended_order.find((id) => id !== best_match) || '';
  }

  const risk_notes = normalizeRiskNotes(raw.risk_notes || raw.riskNotes, allIds);
  const reasoning = boundedString(raw.reasoning, 240);

  const engineMap = new Map(engineCandidates.map((c) => [c.candidateId, c]));
  const recommended_order_detail = recommended_order.map((candidateId, idx) => {
    const eng = engineMap.get(candidateId);
    return {
      candidate_id: candidateId,
      rank: idx + 1,
      engine_rank: eng?.engineRank || idx + 1,
      engine_score: eng?.engineScore || 0,
      rank_delta: (eng?.engineRank || idx + 1) - (idx + 1),
      rationale: risk_notes[candidateId] || '',
      method: 'ai_llm',
    };
  });

  return {
    recommended_order,
    best_match,
    alternative_best_match,
    risk_notes,
    reasoning,
    recommended_order_detail,
    stable_top1: best_match ? {
      candidate_id: best_match,
      confidence: engineTop?.isMutualTop1 ? '高' : '中',
      mutual: !!engineTop?.isMutualTop1,
      engine_agrees: true,
      engine_score: engineTop?.engineScore,
      engine_rank: 1,
      rationale: reasoning,
      method: 'ai_llm',
    } : null,
  };
}

/**
 * 只读构建引擎候选列表（供调用方传入，不触发 runTuesdayMatching）
 */
function buildEngineCandidateListForViewer(viewer, pool, moodMap = new Map(), moodAnalysisMap = new Map()) {
  if (!viewer?.memberId) return [];

  const forwardRows = [];
  for (const other of pool) {
    if (other.memberId === viewer.memberId) continue;
    const forward = tuesdayMatchEngine.scoreDirection(viewer, other, moodMap, moodAnalysisMap);
    if (!forward) continue;
    const reverse = tuesdayMatchEngine.scoreDirection(other, viewer, moodMap, moodAnalysisMap);
    forwardRows.push({
      candidateId: other.memberId,
      other,
      combinedScore: reverse
        ? Math.round((forward.total + reverse.total) / 2)
        : forward.total,
      scoreBreakdown: {
        viewerToCandidate: sanitizeBreakdown(forward),
        candidateToViewer: sanitizeBreakdown(reverse),
      },
    });
  }

  forwardRows.sort(
    (a, b) => b.combinedScore - a.combinedScore
      || (b.scoreBreakdown.viewerToCandidate?.total || 0) - (a.scoreBreakdown.viewerToCandidate?.total || 0)
  );

  const topByViewer = new Map();
  for (const member of pool) {
    let bestId = null;
    let bestScore = -1;
    for (const target of pool) {
      if (target.memberId === member.memberId) continue;
      const scored = tuesdayMatchEngine.scoreDirection(member, target, moodMap, moodAnalysisMap);
      if (!scored || scored.total <= bestScore) continue;
      bestScore = scored.total;
      bestId = target.memberId;
    }
    if (bestId) topByViewer.set(member.memberId, bestId);
  }

  return forwardRows.map((row, idx) => {
    const isMutualTop1 = idx === 0
      && topByViewer.get(viewer.memberId) === row.candidateId
      && topByViewer.get(row.candidateId) === viewer.memberId;
    return {
      candidateId: row.candidateId,
      engineRank: idx + 1,
      engineScore: row.combinedScore,
      combinedScore: row.combinedScore,
      scoreBreakdown: row.scoreBreakdown,
      isMutualTop1,
      matchKind: isMutualTop1 ? 'mutual-top1' : 'engine-ranked',
    };
  });
}

/**
 * @param {object} input
 * @param {string} input.viewerId
 * @param {object} [input.viewer]
 * @param {object[]} input.engineCandidateList
 * @param {Record<string, object>} [input.userProfiles]
 * @param {Record<string, object>} [input.aiProfilesByMember]
 * @param {Record<string, object>} [input.historicalFeedbackByMember]
 * @param {boolean} [input.preferAi]
 */
async function assistCandidateRanking(input = {}) {
  const viewerId = String(input.viewerId || input.viewer?.memberId || '').trim();
  const candidates = normalizeEngineCandidateList(input.engineCandidateList || input.candidates);
  if (!viewerId) return { error: '请提供 viewerId' };
  if (!candidates.length) return { error: '请提供 engine candidate list' };

  const ruleResult = rankCandidatesRuleBased({
    viewerId,
    viewer: input.viewer,
    engineCandidateList: candidates,
    userProfiles: input.userProfiles,
  });

  const preferAi = input.preferAi !== false;
  if (!preferAi || !aiService.isConfigured()) {
    return ruleResult;
  }

  const context = buildRankingContext({
    viewerId,
    viewer: input.viewer,
    engineCandidateList: candidates,
    userProfiles: input.userProfiles,
    aiProfilesByMember: input.aiProfilesByMember,
    historicalFeedbackByMember: input.historicalFeedbackByMember,
    moodA: input.moodA,
    moodByCandidate: input.moodByCandidate,
  });

  let lastError = null;
  for (let attempt = 1; attempt <= MAX_PARSE_RETRY; attempt += 1) {
    try {
      const result = await aiService.chatJson({
        scene: 'ai-candidate-ranking-assistant',
        system: rankingPrompt.SYSTEM_PROMPT,
        user: rankingPrompt.buildUserPrompt(context),
        temperature: 0.2,
        metadata: { viewerId, candidateCount: candidates.length, attempt },
      });

      if (!result.ok) {
        throw new Error(result.error?.message || result.message || 'AI 调用失败');
      }

      const normalized = normalizeRankingResult(result.data?.json, candidates);
      if (!normalized.recommended_order.length) {
        throw new Error('AI 返回 recommended_order 为空');
      }

      return {
        ok: true,
        viewerId,
        ...normalized,
        meta: {
          candidateCount: candidates.length,
          method: 'ai_llm',
          aiMeta: result.meta,
        },
        ruleFallback: ruleResult,
      };
    } catch (err) {
      lastError = err;
      console.warn(`[ai-candidate-ranking-assistant] AI failed attempt=${attempt}:`, err.message);
    }
  }

  console.warn('[ai-candidate-ranking-assistant] fallback to rule:', lastError?.message);
  return {
    ...ruleResult,
    meta: { ...ruleResult.meta, aiError: lastError?.message || 'AI 调用失败' },
  };
}

/**
 * 按 weekKey + viewerId 加载池子并生成排名建议
 */
async function loadAndAssist(viewerId, weekKey, opts = {}) {
  const vid = String(viewerId || '').trim();
  const wk = String(weekKey || '').trim().slice(0, 10);
  if (!vid) return { error: '请提供 viewerId' };
  if (!wk) return { error: '请提供 weekKey' };

  const viewer = opts.viewer || await db.findMemberById(vid);
  if (!viewer) return { error: '会员不存在' };

  if (viewer.assessment?.answers && !viewer.assessment?.meiqiuType) {
    try {
      const enriched = assessmentModel.enrichAssessment(viewer.assessment, { member: viewer });
      if (enriched) viewer.assessment = { ...viewer.assessment, ...enriched };
    } catch (_) { /* ignore */ }
  }

  let engineCandidateList = opts.engineCandidateList;
  let userProfiles = { ...(opts.userProfiles || {}) };
  const moodMap = opts.moodMap instanceof Map ? opts.moodMap : new Map();
  const moodAnalysisMap = opts.moodAnalysisMap instanceof Map ? opts.moodAnalysisMap : new Map();
  const moodByCandidate = { ...(opts.moodByCandidate || {}) };
  const historicalFeedbackByMember = { ...(opts.historicalFeedbackByMember || {}) };

  if (!engineCandidateList) {
    const enrollments = await db.listTuesdayMatchEnrollments(wk);
    const pool = [];
    for (const e of enrollments) {
      let m = userProfiles[e.member_id] || await db.findMemberById(e.member_id);
      if (!m) continue;
      if (m.assessment?.answers && !m.assessment?.meiqiuType) {
        try {
          const enriched = assessmentModel.enrichAssessment(m.assessment, { member: m });
          if (enriched) m = { ...m, assessment: { ...m.assessment, ...enriched } };
        } catch (_) { /* ignore */ }
      }
      userProfiles[m.memberId] = m;
      const mood = String(e.weekly_mood || opts.moodByMember?.[m.memberId] || '').trim();
      moodByCandidate[m.memberId] = mood;
      if (mood) moodMap.set(m.memberId, mood);
      if (!moodAnalysisMap.has(m.memberId) && mood) {
        moodAnalysisMap.set(m.memberId, tuesdayMatchEngine.analyzeWeeklyMood(mood));
      }
      if (oppositeGender(viewer, m)) pool.push(m);
    }
    engineCandidateList = buildEngineCandidateListForViewer(viewer, pool, moodMap, moodAnalysisMap);
  } else {
    engineCandidateList.forEach((c) => {
      const id = c.candidateId || c.candidate_id || c.id;
      if (id && !userProfiles[id]) {
        userProfiles[id] = opts.userProfiles?.[id] || null;
      }
    });
  }

  const aiProfilesByMember = { ...(opts.aiProfilesByMember || {}) };
  const profileIds = [vid, ...engineCandidateList.map((c) => c.candidateId || c.candidate_id)];
  await Promise.all([
    ...profileIds.filter((id) => id && !aiProfilesByMember[id]).map(async (id) => {
      aiProfilesByMember[id] = await db.getUserAiProfile(id);
    }),
    ...profileIds.filter((id) => id && !historicalFeedbackByMember[id]).map(async (id) => {
      historicalFeedbackByMember[id] = await predictor.loadHistoricalFeedback(id, HISTORY_LIMIT);
    }),
    ...profileIds.filter((id) => id && !userProfiles[id]).map(async (id) => {
      userProfiles[id] = await db.findMemberById(id);
    }),
  ]);

  const viewerEnrollment = await db.getTuesdayMatchEnrollment(vid, wk);

  return assistCandidateRanking({
    viewerId: vid,
    viewer,
    engineCandidateList,
    userProfiles,
    aiProfilesByMember,
    historicalFeedbackByMember,
    moodA: opts.moodA ?? viewerEnrollment?.weekly_mood ?? moodMap.get(vid) ?? '',
    moodByCandidate,
    preferAi: opts.preferAi,
  });
}

module.exports = {
  sanitizeBreakdown,
  normalizeEngineCandidateList,
  getEngineTop1,
  enforceEngineTop1Order,
  buildEngineCandidateListForViewer,
  buildRankingContext,
  computeAiRankScore,
  rankCandidatesRuleBased,
  assistCandidateRanking,
  loadAndAssist,
  normalizeRankingResult,
};
