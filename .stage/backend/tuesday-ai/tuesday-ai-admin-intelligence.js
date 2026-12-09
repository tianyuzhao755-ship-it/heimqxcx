/**
 * 管理端 AI 智能分析报告
 *
 * 只读 ai_match_intelligence_results（SQL 拉取 + JSON 解析），禁止 LLM / 运行时 AI 计算。
 */

const db = require('../db');
const aiOutputSchema = require('./tuesday-ai-output-schema');
const patternCodes = require('./tuesday-ai-pattern-codes');
const consumerV2 = require('./tuesday-ai-consumer-layer-v2');

const HIGH_RULE_SCORE = 68;
const LOW_RULE_SCORE = 58;
const LOW_AI_SUCCESS = 55;
const HIGH_AI_SUCCESS = 65;
const SCORE_GAP_THRESHOLD = 12;
const DEFAULT_TOP_LIMIT = 10;

function clampPct(n) {
  const x = parseInt(n, 10);
  if (!Number.isFinite(x)) return 0;
  return Math.max(0, Math.min(100, x));
}

function toPctScore(raw) {
  if (raw == null) return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return n <= 1 ? Math.round(n * 100) : Math.round(n);
}

function parsePairKeyMembers(pairKey) {
  const parts = String(pairKey || '').split('|');
  if (parts.length < 2) return { member_a_id: null, member_b_id: null };
  return { member_a_id: parts[0], member_b_id: parts[1] };
}

/**
 * 从 json_result 解析分数（canonical + legacy 兼容）
 */
function extractScoresFromJson(jsonResult) {
  const j = jsonResult && typeof jsonResult === 'object' ? jsonResult : {};
  const canonical = aiOutputSchema.normalizeCanonicalAiOutput(j);

  const ruleScore = clampPct(
    j.published_score
    ?? j.rule_score
    ?? j.relationship_prediction?.published_score
  );

  let successScore = null;
  if (canonical.success_probability > 0) {
    successScore = Math.round(canonical.success_probability * 100);
  } else {
    const rel = j.relationship_prediction || j.relationshipPrediction || {};
    successScore = toPctScore(
      j.success_probability ?? rel.success_probability ?? j.llm_prediction?.success_probability
    );
  }

  let riskScore = null;
  if (canonical.emotional_sync_score > 0) {
    riskScore = Math.max(0, Math.min(100, 100 - canonical.emotional_sync_score));
  } else if (j.risk_score != null) {
    riskScore = toPctScore(j.risk_score);
  } else {
    const risk = j.risk_prediction || j.riskPrediction || {};
    const levelMap = { high: 85, medium: 55, low: 25 };
    if (risk.risk_level && levelMap[risk.risk_level] != null) {
      riskScore = levelMap[risk.risk_level];
    } else if (canonical.key_risk_points?.length >= 4) {
      riskScore = 80;
    } else if (canonical.key_risk_points?.length >= 2) {
      riskScore = 60;
    } else if (successScore != null) {
      riskScore = Math.max(0, Math.min(100, 100 - successScore));
    }
  }

  return { ruleScore, successScore, riskScore, canonical };
}

function buildPairRow(intelligenceRow, opts = {}) {
  const json = intelligenceRow?.jsonResult || intelligenceRow?.json_result || {};
  const wk = String(intelligenceRow?.weekKey || intelligenceRow?.week_key || json.week_key || '').slice(0, 10);
  const pairKey = intelligenceRow?.pairKey || intelligenceRow?.pair_key || json.pair_key || '';
  const members = parsePairKeyMembers(pairKey);
  const { ruleScore, successScore, riskScore, canonical } = extractScoresFromJson(json);

  const ai_consumer_layer = consumerV2.composeAiConsumerLayerV2({
    pairKey,
    weekKey: wk,
    memberAId: json.member_a || json.member_a_id || members.member_a_id,
    memberBId: json.member_b || json.member_b_id || members.member_b_id,
    jsonResult: json,
    reasonInterp: json.ai_reason?.status === 'success' ? json.ai_reason : null,
    learningRow: opts.learningRow || null,
  });

  return {
    week_key: wk,
    pair_key: pairKey,
    cache_key: json.meta?.cacheKey || `${wk}|${pairKey}`,
    member_a_id: json.member_a || json.member_a_id || members.member_a_id,
    member_b_id: json.member_b || json.member_b_id || members.member_b_id,
    rule_score: ruleScore,
    success_score: successScore,
    risk_score: riskScore,
    score_gap: successScore != null ? ruleScore - successScore : null,
    intelligence_version: json.meta?.intelligenceVersion ?? null,
    key_match_points: ai_consumer_layer.key_match_points.length
      ? ai_consumer_layer.key_match_points
      : (canonical.key_match_points || []),
    key_risk_points: ai_consumer_layer.risk_flags.length
      ? ai_consumer_layer.risk_flags
      : (canonical.key_risk_points || []),
    mismatch_warnings: ai_consumer_layer.mismatch_warnings,
    learning_signals: aiOutputSchema.normalizeLearningSignals(json?.learning_signals),
    failure_type: patternCodes.normalizeFailureTypes(
      json?.learning_signals?.failure_type || json?.failure_type
    ),
    hidden_signals: patternCodes.normalizeHiddenSignals(
      json?.learning_signals?.hidden_signals || json?.hidden_signals
    ),
    recommendation_strategy: canonical.recommendation_strategy || null,
    ai_consumer_layer,
    updated_at: intelligenceRow?.updatedAt || intelligenceRow?.updated_at || null,
  };
}

function isHighRuleLowAiSuccess(pair) {
  if (pair.success_score == null) return false;
  return (pair.rule_score >= HIGH_RULE_SCORE && pair.success_score <= LOW_AI_SUCCESS)
    || (pair.rule_score >= HIGH_RULE_SCORE && pair.score_gap >= SCORE_GAP_THRESHOLD);
}

function isLowRuleHighAiSuccess(pair) {
  if (pair.success_score == null) return false;
  return (pair.rule_score < LOW_RULE_SCORE && pair.success_score >= HIGH_AI_SUCCESS)
    || (pair.rule_score < LOW_RULE_SCORE && (pair.success_score - pair.rule_score) >= SCORE_GAP_THRESHOLD);
}

/**
 * @param {string} weekKey
 * @param {object} [opts]
 * @param {number} [opts.topLimit]
 */
async function buildAdminAiIntelligenceReport(weekKey, opts = {}) {
  const wk = String(weekKey || '').trim().slice(0, 10);
  if (!wk) {
    return { ok: false, error: '请提供 weekKey' };
  }

  const topLimit = Math.max(1, Math.min(50, parseInt(opts.topLimit, 10) || DEFAULT_TOP_LIMIT));

  const [intelligenceRows, learningRows] = await Promise.all([
    db.listAiMatchIntelligenceAdminByWeek(wk),
    db.listAiMatchLearningResultsByWeek(wk),
  ]);

  const learningMap = new Map(
    learningRows.map((row) => [row.pairKey || row.pair_key, row])
  );

  const pairs = intelligenceRows.map((row) => {
    const pk = row.pairKey || row.pair_key;
    return buildPairRow(row, { learningRow: learningMap.get(pk) || null });
  });
  const withScores = pairs.filter((p) => p.success_score != null);

  const high_rule_low_ai_success = withScores
    .filter(isHighRuleLowAiSuccess)
    .sort((a, b) => (b.score_gap || 0) - (a.score_gap || 0));

  const low_rule_high_ai_success = withScores
    .filter(isLowRuleHighAiSuccess)
    .sort(
      (a, b) => ((b.success_score || 0) - (b.rule_score || 0))
        - ((a.success_score || 0) - (a.rule_score || 0))
    );

  const highest_risk_pairs = withScores
    .filter((p) => p.risk_score != null)
    .sort((a, b) => (b.risk_score || 0) - (a.risk_score || 0))
    .slice(0, topLimit);

  const highest_success_pairs = withScores
    .filter((p) => p.success_score != null)
    .sort((a, b) => (b.success_score || 0) - (a.success_score || 0))
    .slice(0, topLimit);

  return {
    ok: true,
    weekKey: wk,
    summary: {
      total_intelligence_rows: pairs.length,
      scored_pairs: withScores.length,
      high_rule_low_ai_success_count: high_rule_low_ai_success.length,
      low_rule_high_ai_success_count: low_rule_high_ai_success.length,
      highest_risk_pairs_count: highest_risk_pairs.length,
      highest_success_pairs_count: highest_success_pairs.length,
    },
    thresholds: {
      high_rule_score: HIGH_RULE_SCORE,
      low_rule_score: LOW_RULE_SCORE,
      low_ai_success: LOW_AI_SUCCESS,
      high_ai_success: HIGH_AI_SUCCESS,
      score_gap: SCORE_GAP_THRESHOLD,
      top_limit: topLimit,
    },
    high_rule_low_ai_success,
    low_rule_high_ai_success,
    highest_risk_pairs,
    highest_success_pairs,
    meta: {
      readOnly: true,
      sources: ['ai_match_intelligence_results', 'ai_consumer_layer_v2'],
      method: 'sql_json_parse',
      engineParticipation: false,
      llmInvoked: false,
      consumerVersion: 'v2',
    },
  };
}

module.exports = {
  HIGH_RULE_SCORE,
  LOW_RULE_SCORE,
  extractScoresFromJson,
  buildPairRow,
  buildAdminAiIntelligenceReport,
};
