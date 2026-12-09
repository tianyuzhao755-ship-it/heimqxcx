/**
 * 学习偏置排序服务 — 只读组装 engine 候选 + learning profile + bias rank
 * 不参与 runTuesdayMatching / pairing。
 */

const db = require('../db');
const tuesdayMatchEngine = require('../tuesday-match-engine');
const rankingAssistant = require('./ai-candidate-ranking-assistant');
const profileBuilder = require('./learning-bias-profile');
const biasRanker = require('./learning-bias-ranker');

function isEnabled() {
  const raw = process.env.TUESDAY_LEARNING_BIAS_RANK_ENABLED;
  if (raw == null || raw === '') return true;
  const flag = String(raw).trim().toLowerCase();
  return flag !== 'false' && flag !== '0';
}

function oppositeGender(a, b) {
  const ga = a?.profile?.gender;
  const gb = b?.profile?.gender;
  if (!ga || !gb) return false;
  return (ga === '男' && gb === '女') || (ga === '女' && gb === '男');
}

function fallbackMood(member) {
  return String(member?.meta?.tuesdayMatchMood || member?.profile?.weeklyMood || '本周状态平稳').trim();
}

/**
 * 只读构建当周报名池（与匹配池同源数据，不触发引擎配对）
 */
async function loadWeeklyPoolContext(weekKey) {
  const wk = String(weekKey || '').slice(0, 10);
  const enrollments = await db.listTuesdayMatchEnrollments(wk);
  const memberMap = new Map();
  const moodMap = new Map();
  const moodAnalysisMap = new Map();

  for (const e of enrollments) {
    const m = await db.findMemberById(e.member_id);
    if (!m) continue;
    const mood = String(e.weekly_mood || '').trim() || fallbackMood(m);
    const analysis = tuesdayMatchEngine.analyzeWeeklyMood(mood);
    moodMap.set(e.member_id, mood);
    moodAnalysisMap.set(e.member_id, analysis);
    if (!analysis.blocked) memberMap.set(e.member_id, m);
  }

  return {
    weekKey: wk,
    pool: [...memberMap.values()],
    moodMap,
    moodAnalysisMap,
    membersById: memberMap,
  };
}

/**
 * @param {object} input
 * @param {string} input.memberId
 * @param {string} input.weekKey
 * @param {string} [input.pinnedPartnerId]
 * @param {number} [input.limit]
 */
async function buildLearningRankedCandidatesForMember(input = {}) {
  if (!isEnabled()) {
    return {
      ok: true,
      skipped: true,
      reason: 'learning_bias_rank_disabled',
      ranked: [],
    };
  }

  const memberId = String(input.memberId || '').trim();
  const weekKey = String(input.weekKey || '').slice(0, 10);
  const limit = Math.max(1, Math.min(30, input.limit ?? 12));

  if (!memberId || !weekKey) {
    return { ok: false, error: 'missing_member_or_week' };
  }

  const viewer = await db.findMemberById(memberId);
  if (!viewer) return { ok: false, error: 'member_not_found' };

  const ctx = await loadWeeklyPoolContext(weekKey);
  if (!ctx.pool.some((m) => m.memberId === memberId)) {
    return {
      ok: true,
      skipped: true,
      reason: 'viewer_not_in_pool',
      ranked: [],
      weekKey,
      memberId,
    };
  }

  const engineList = rankingAssistant.buildEngineCandidateListForViewer(
    viewer,
    ctx.pool.filter((m) => oppositeGender(viewer, m)),
    ctx.moodMap,
    ctx.moodAnalysisMap
  );

  const profile = await profileBuilder.buildUserLearningProfile(memberId, weekKey);

  const candidates = engineList.map((row) => {
    const other = ctx.membersById.get(row.candidateId)
      || ctx.pool.find((m) => m.memberId === row.candidateId);
    const forward = row.scoreBreakdown?.viewerToCandidate;
    return {
      memberId: row.candidateId,
      name: other?.profile?.name || '',
      score: row.combinedScore ?? row.engineScore,
      engineRank: row.engineRank,
      features: biasRanker.extractCandidateFeatures(forward, other),
      isMutualTop1: !!row.isMutualTop1,
    };
  });

  const pinnedPartnerId = input.pinnedPartnerId
    ? String(input.pinnedPartnerId)
    : null;

  const result = biasRanker.applyLearningBiasRank(candidates, profile, {
    pinnedMemberId: pinnedPartnerId,
    limit,
    scoreBandSize: parseInt(process.env.TUESDAY_LEARNING_BIAS_SCORE_BAND || '1', 10) || 1,
    maxBias: Number(process.env.TUESDAY_LEARNING_BIAS_MAX || '0.12') || 0.12,
  });

  return {
    ok: true,
    weekKey,
    memberId,
    viewerName: viewer.profile?.name || '',
    pinnedPartnerId,
    preferenceProfile: {
      weights: profile.preference_weights,
      rejectSignalCount: Object.keys(profile.reject_signals || {}).length,
      successSignalCount: Object.keys(profile.success_signals || {}).length,
      source: profile.meta?.source,
    },
    engineCandidateCount: candidates.length,
    ...result,
  };
}

module.exports = {
  isEnabled,
  loadWeeklyPoolContext,
  buildLearningRankedCandidatesForMember,
};
