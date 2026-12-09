/**
 * V2.2 学习层只读聚合（GET 路径：SQL + JSON parse，禁止 LLM）
 */

const db = require('../../db');
const insightBuilder = require('./tuesday-ai-match-insight-builder');

const HIGH_RULE_SCORE = 68;
const LOW_RULE_SCORE = 58;
const DEFAULT_TOP_LIMIT = 10;

function clampPct(n) {
  const x = parseInt(n, 10);
  if (!Number.isFinite(x)) return 0;
  return Math.max(0, Math.min(100, x));
}

function parsePairKeyMembers(pairKey) {
  const parts = String(pairKey || '').split('|');
  if (parts.length < 2) return { member_a_id: null, member_b_id: null };
  return { member_a_id: parts[0], member_b_id: parts[1] };
}

function rowToLearningItem(row) {
  const j = row?.jsonResult || {};
  const members = parsePairKeyMembers(row?.pairKey);
  return {
    week_key: row?.weekKey,
    pair_key: row?.pairKey,
    member_a_id: j.member_a || members.member_a_id,
    member_b_id: j.member_b || members.member_b_id,
    published_score: clampPct(j.published_score),
    success_label: j.success_label || 'partial_success',
    failure_type: j.failure_type || [],
    hidden_signals: j.hidden_signals || [],
    behavior_bias_insights: j.behavior_bias_insights || [],
    success_pattern: j.success_pattern || [],
    system_insights: j.system_insights || [],
    summary: j.summary || '',
    confidence: j.confidence ?? 0,
    learning_priority: j.learning_priority ?? 0,
    created_at: row?.createdAt || null,
    updated_at: row?.updatedAt || null,
  };
}

function countPatternFrequency(rows, field) {
  const counts = new Map();
  for (const row of rows) {
    const codes = row[field] || [];
    for (const code of codes) {
      const key = String(code || '').trim();
      if (!key) continue;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([code, count]) => ({
      code,
      label: insightBuilder.patternLabel(code),
      count,
    }));
}

function buildLearningSummary(rows) {
  const total = rows.length;
  const trueCount = rows.filter((r) => r.success_label === 'true').length;
  const falseCount = rows.filter((r) => r.success_label === 'false').length;
  const partialCount = rows.filter((r) => r.success_label === 'partial_success').length;
  const avgConfidence = total
    ? Math.round(rows.reduce((s, r) => s + (r.confidence || 0), 0) / total)
    : 0;

  return {
    total_pairs: total,
    success_count: trueCount,
    failure_count: falseCount,
    partial_count: partialCount,
    avg_confidence: avgConfidence,
    note: '学习层事后统计，不影响匹配结果',
  };
}

function filterPairsForMember(rows, memberId) {
  const id = String(memberId || '').trim();
  if (!id) return rows;
  return rows.filter(
    (r) => r.member_a_id === id || r.member_b_id === id
  );
}

/**
 * GET /api/tuesday-match/v2.2/learning
 */
async function buildPublicLearningReport(weekKey, opts = {}) {
  const wk = String(weekKey || '').trim().slice(0, 10);
  if (!wk) return { error: '请提供 weekKey' };

  const limit = Math.max(1, Math.min(50, parseInt(opts.topLimit, 10) || DEFAULT_TOP_LIMIT));
  let rows = (await db.listAiMatchLearningResultsByWeek(wk)).map(rowToLearningItem);

  if (opts.memberId) {
    rows = filterPairsForMember(rows, opts.memberId);
  }

  const high_risk_pairs = rows
    .filter((r) => r.success_label === 'false' || r.learning_priority >= 70)
    .sort((a, b) => b.learning_priority - a.learning_priority)
    .slice(0, limit);

  const high_potential_pairs = rows
    .filter((r) => r.success_label === 'true' || r.success_pattern.length >= 1)
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, limit);

  return {
    ok: true,
    weekKey: wk,
    learning_summary: buildLearningSummary(rows),
    top_success_patterns: countPatternFrequency(rows, 'success_pattern').slice(0, limit),
    top_failure_patterns: countPatternFrequency(rows, 'failure_type').slice(0, limit),
    high_risk_pairs,
    high_potential_pairs,
    meta: {
      readOnly: true,
      llmInvoked: false,
      sources: ['ai_match_learning_results'],
      method: 'db_cache_json_parse',
      learningVersion: 'v2.2',
    },
  };
}

/**
 * GET /api/manage/tuesday-match/v2.2/learning
 */
async function buildAdminLearningReport(weekKey, opts = {}) {
  const wk = String(weekKey || '').trim().slice(0, 10);
  if (!wk) return { error: '请提供 weekKey' };

  const limit = Math.max(1, Math.min(50, parseInt(opts.topLimit, 10) || DEFAULT_TOP_LIMIT));
  const rows = (await db.listAiMatchLearningResultsByWeek(wk)).map(rowToLearningItem);

  const high_score_failures = rows
    .filter((r) => r.published_score >= HIGH_RULE_SCORE && r.success_label === 'false')
    .sort((a, b) => b.published_score - a.published_score)
    .slice(0, limit);

  const low_score_successes = rows
    .filter((r) => r.published_score < LOW_RULE_SCORE && r.success_label === 'true')
    .sort((a, b) => a.published_score - b.published_score)
    .slice(0, limit);

  return {
    ok: true,
    weekKey: wk,
    learning_summary: buildLearningSummary(rows),
    most_successful_patterns: countPatternFrequency(rows, 'success_pattern').slice(0, limit),
    most_failure_patterns: countPatternFrequency(rows, 'failure_type').slice(0, limit),
    high_score_failure_list: high_score_failures,
    low_score_success_list: low_score_successes,
    counterintuitive_pairs: [...high_score_failures, ...low_score_successes]
      .sort((a, b) => b.learning_priority - a.learning_priority)
      .slice(0, limit),
    meta: {
      readOnly: true,
      llmInvoked: false,
      sources: ['ai_match_learning_results'],
      method: 'db_cache_json_parse',
      learningVersion: 'v2.2',
    },
  };
}

module.exports = {
  buildPublicLearningReport,
  buildAdminLearningReport,
  rowToLearningItem,
};
