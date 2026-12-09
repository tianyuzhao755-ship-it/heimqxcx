/**
 * 管理端 AI Dashboard
 *
 * GET /api/manage/tuesday-match/ai-dashboard
 * 统一消费 ai_consumer_bundle + intelligence 分数解析
 */

const db = require('../db');
const adminIntel = require('./tuesday-ai-admin-intelligence');
const aiConsumerBundle = require('./ai-consumer-bundle');

const DEFAULT_TOP_LIMIT = 10;

async function enrichPairNames(pairRow) {
  const a = pairRow.member_a_id;
  const b = pairRow.member_b_id;
  if (!a || !b) return pairRow;

  const [memberA, memberB] = await Promise.all([
    db.findMemberById(a),
    db.findMemberById(b),
  ]);

  return {
    ...pairRow,
    name_a: memberA?.profile?.name || a,
    name_b: memberB?.profile?.name || b,
    phone_a: memberA?.profile?.phone || '',
    phone_b: memberB?.profile?.phone || '',
  };
}

function attachLearningFields(pairRow, bundle) {
  const layer = pairRow.ai_consumer_layer || {};
  const lj = bundle?.learning?.jsonResult || {};
  const insight = bundle?.learning?.insight || null;
  return {
    ...pairRow,
    learning_success_label: lj.success_label || insight?.success_label || null,
    learning_summary: layer.learning_summary || lj.summary || insight?.summary || '',
    learning_tags: layer.behavior_insights || insight?.pattern_tags || [],
    bundle_sources: bundle?.sources || pairRow.bundle_sources || layer.sources || [],
  };
}

/**
 * @param {string} weekKey
 * @param {object} [opts]
 * @param {number} [opts.topLimit]
 */
async function buildAdminAiDashboard(weekKey, opts = {}) {
  const wk = String(weekKey || '').trim().slice(0, 10);
  if (!wk) {
    return { ok: false, error: '请提供 weekKey' };
  }

  const topLimit = Math.max(1, Math.min(50, parseInt(opts.topLimit, 10) || DEFAULT_TOP_LIMIT));

  const [intelligenceRows, weekBundles] = await Promise.all([
    db.listAiMatchIntelligenceAdminByWeek(wk),
    aiConsumerBundle.loadWeekAiBundles(wk),
  ]);

  const bundleMap = new Map(weekBundles.map((b) => [b.pairKey, b]));

  const pairs = intelligenceRows.map((row) => {
    const pk = row.pairKey || row.pair_key;
    const bundle = bundleMap.get(pk) || null;
    const base = adminIntel.buildPairRow(row, { learningRow: bundle?.learning?.row || null });
    return attachLearningFields(base, bundle);
  });

  const withScores = pairs.filter((p) => p.success_score != null);

  const high_score_low_ai_success = withScores
    .filter((p) => (p.rule_score >= 68 && p.success_score <= 55)
      || (p.rule_score >= 68 && (p.score_gap || 0) >= 12))
    .sort((a, b) => (b.score_gap || 0) - (a.score_gap || 0));

  const low_score_high_ai_success = withScores
    .filter((p) => {
      if (p.success_score == null) return false;
      return (p.rule_score < 58 && p.success_score >= 65)
        || (p.rule_score < 58 && ((p.success_score || 0) - p.rule_score) >= 12);
    })
    .sort(
      (a, b) => ((b.success_score || 0) - (b.rule_score || 0))
        - ((a.success_score || 0) - (a.rule_score || 0))
    );

  const high_risk_pairs = withScores
    .filter((p) => p.risk_score != null)
    .sort((a, b) => (b.risk_score || 0) - (a.risk_score || 0))
    .slice(0, topLimit);

  const high_success_pairs = withScores
    .filter((p) => p.success_score != null)
    .sort((a, b) => (b.success_score || 0) - (a.success_score || 0))
    .slice(0, topLimit);

  const enrichedHighSuccess = await Promise.all(high_success_pairs.map(enrichPairNames));
  const enrichedHighRisk = await Promise.all(high_risk_pairs.map(enrichPairNames));
  const enrichedLowHigh = await Promise.all(low_score_high_ai_success.map(enrichPairNames));
  const enrichedHighLow = await Promise.all(high_score_low_ai_success.map(enrichPairNames));

  return {
    ok: true,
    weekKey: wk,
    summary: {
      total_intelligence_rows: pairs.length,
      scored_pairs: withScores.length,
      learning_rows: weekBundles.filter((b) => b.learning).length,
      high_success_pairs_count: enrichedHighSuccess.length,
      high_risk_pairs_count: enrichedHighRisk.length,
      low_score_high_ai_success_count: enrichedLowHigh.length,
      high_score_low_ai_success_count: enrichedHighLow.length,
    },
    thresholds: {
      high_rule_score: adminIntel.HIGH_RULE_SCORE,
      low_rule_score: adminIntel.LOW_RULE_SCORE,
      top_limit: topLimit,
    },
    high_success_pairs: enrichedHighSuccess,
    high_risk_pairs: enrichedHighRisk,
    low_score_high_ai_success: enrichedLowHigh,
    high_score_low_ai_success: enrichedHighLow,
    meta: {
      readOnly: true,
      sources: [
        'ai_match_intelligence_results',
        'ai_match_learning_results',
        'ai_match_pair_reason_legacy',
      ],
      bundleEntry: 'ai_consumer_bundle',
      method: 'sql_json_parse',
      llmInvoked: false,
    },
  };
}

module.exports = {
  buildAdminAiDashboard,
  enrichPairNames,
};
