/**
 * AI Learning Dashboard — 管理端学习看板数据
 */

const db = require('../../../db');
const evolution = require('./learning-evolution-orchestrator');
const { DIMENSION_LABELS } = require('./profile-layers');

async function buildLearningDashboard(weekKey, opts = {}) {
  const wk = String(weekKey || '').trim().slice(0, 10);
  const limit = Math.max(1, Math.min(100, parseInt(opts.limit, 10) || 30));

  const enrollments = wk
    ? await db.listTuesdayMatchEnrollments(wk).catch(() => [])
    : [];

  const memberIds = enrollments.length
    ? enrollments.map((e) => e.member_id || e.memberId).filter(Boolean)
    : await db.listMembersWithLearningEvolution(limit).catch(() => []);

  const summaries = [];
  for (const mid of memberIds.slice(0, limit)) {
    try {
      const summary = await evolution.getMemberLearningSummary(mid);
      summaries.push(summary);
    } catch (err) {
      summaries.push({ memberId: mid, error: err.message });
    }
  }

  const confidenceStats = summaries
    .filter((s) => s.layers?.confidence)
    .map((s) => s.layers.confidence.overallConfidence);

  const avgConfidence = confidenceStats.length
    ? Math.round(confidenceStats.reduce((a, b) => a + b, 0) / confidenceStats.length)
    : 0;

  const lowConfidence = summaries
    .filter((s) => (s.layers?.confidence?.overallConfidence ?? 100) < 70)
    .sort((a, b) => (a.layers?.confidence?.overallConfidence ?? 0) - (b.layers?.confidence?.overallConfidence ?? 0));

  const divergences = summaries
    .filter((s) => (s.observedVsDeclared?.divergenceNotes || []).length > 0);

  const dimensionAvgs = {};
  for (const s of summaries) {
    const dims = s.layers?.confidence?.dimensions || {};
    for (const [k, v] of Object.entries(dims)) {
      if (!dimensionAvgs[k]) dimensionAvgs[k] = { sum: 0, count: 0 };
      dimensionAvgs[k].sum += Number(v) || 0;
      dimensionAvgs[k].count += 1;
    }
  }

  const dimensionCompleteness = Object.entries(dimensionAvgs).map(([key, { sum, count }]) => ({
    dimension: key,
    label: DIMENSION_LABELS[key] || key,
    avgConfidence: count ? Math.round(sum / count) : 0,
  })).sort((a, b) => a.avgConfidence - b.avgConfidence);

  return {
    ok: true,
    weekKey: wk,
    engine: 'learning_evolution_v1',
    summary: {
      memberCount: summaries.length,
      avgConfidence,
      lowConfidenceCount: lowConfidence.length,
      divergenceCount: divergences.length,
      questionsAnsweredTotal: summaries.reduce(
        (s, m) => s + (m.recentQuestions?.filter((q) => !q.skipped).length || 0),
        0
      ),
    },
    dimensionCompleteness,
    members: summaries,
    lowConfidenceMembers: lowConfidence.slice(0, 20),
    divergenceMembers: divergences.slice(0, 15),
    meta: {
      readOnly: false,
      sources: [
        'tuesday_v3_profile_confidence',
        'tuesday_v3_behavior_pattern',
        'tuesday_v3_observed_preference',
        'tuesday_v3_learning_vector',
        'tuesday_v3_question_history',
        'tuesday_v3_learning_version',
      ],
    },
  };
}

async function getMemberDashboard(memberId) {
  const id = String(memberId || '').trim();
  if (!id) return { ok: false, error: '缺少 memberId' };
  const summary = await evolution.getMemberLearningSummary(id);
  return { ok: true, ...summary };
}

module.exports = {
  buildLearningDashboard,
  getMemberDashboard,
};
