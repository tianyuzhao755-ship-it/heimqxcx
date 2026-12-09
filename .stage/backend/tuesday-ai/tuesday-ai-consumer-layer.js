/**
 * V2.2 数据消费层：聚合 intelligence / learning / reason 缓存，供 GET /result 产品层使用。
 * 只读 DB，禁止 LLM。
 */

const db = require('../db');
const aiOutputSchema = require('./tuesday-ai-output-schema');
const patternCodes = require('./tuesday-ai-pattern-codes');
const insightBuilder = require('./v2.2/tuesday-ai-match-insight-builder');

const DISPLAY_NOTE = '基于系统缓存生成，不影响匹配结果';

const SCORE_LINE_RE = /^(.*?)→(.*?)：硬性\s*(\d+)\/35\s*·\s*同频测评\s*(\d+)\/35\s*·\s*偏好\s*(\d+)\/15\s*·\s*心情\s*(\d+)\/15\s*·\s*小计\s*(\d+)/;

function cleanStringList(value, max = 8, maxLen = 120) {
  const arr = Array.isArray(value) ? value : (value ? [value] : []);
  return arr
    .map((x) => String(x || '').trim())
    .filter(Boolean)
    .map((x) => (x.length > maxLen ? `${x.slice(0, maxLen)}…` : x))
    .slice(0, max);
}

function labelPattern(code) {
  return insightBuilder.patternLabel(code) || String(code || '').replace(/_/g, ' ');
}

function parseDirectionLine(line) {
  const m = String(line || '').match(SCORE_LINE_RE);
  if (!m) return null;
  return {
    from: m[1].trim(),
    to: m[2].trim(),
    hard: parseInt(m[3], 10),
    assessment: parseInt(m[4], 10),
    preference: parseInt(m[5], 10),
    mood: parseInt(m[6], 10),
    total: parseInt(m[7], 10),
  };
}

function simplifyDirectionScore(s) {
  if (!s || typeof s !== 'object') return null;
  return {
    hard: s.hard ?? null,
    assessment: s.assessment ?? null,
    preference: s.preference ?? null,
    mood: s.mood ?? null,
    total: s.total ?? null,
  };
}

/**
 * 从 match.reasons 文本恢复 breakdown（兼容历史数据）
 */
function recoverBreakdownFromReasons(reasons, combinedScore) {
  const lines = Array.isArray(reasons) ? reasons : [];
  const dirs = lines.map(parseDirectionLine).filter(Boolean);
  if (!dirs.length) return null;

  const ab = dirs[0];
  const ba = dirs[1] || null;
  const combined = Number.isFinite(Number(combinedScore))
    ? Number(combinedScore)
    : (ba ? Math.round((ab.total + ba.total) / 2) : ab.total);

  return {
    ab,
    ba,
    combined,
    source: 'reasons_text_parse',
  };
}

function normalizeCachedBreakdown(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const ab = simplifyDirectionScore(raw.ab || raw.viewerToCandidate || raw.scoreAB);
  const ba = simplifyDirectionScore(raw.ba || raw.candidateToViewer || raw.scoreBA);
  if (!ab && !ba) return null;
  const combined = raw.combined ?? raw.combinedScore ?? null;
  return {
    ab,
    ba,
    combined: combined != null ? combined : (ab && ba ? Math.round((ab.total + ba.total) / 2) : ab?.total ?? null),
    source: raw.source || 'ai_match_intelligence_results.score_breakdown',
  };
}

function resolveBreakdown(result, jsonResult, resultRow) {
  const cached = normalizeCachedBreakdown(jsonResult?.score_breakdown);
  if (cached) return cached;

  const scoreExplanation = require('../tuesday-score-explanation');
  const snapshot = scoreExplanation.resolveScoreBreakdownSnapshot(
    resultRow,
    result?.match?.reasons,
    result?.match?.score,
  );
  if (snapshot) {
    return {
      ab: {
        hard: snapshot.hard_score,
        assessment: snapshot.assessment_score,
        preference: snapshot.preference_score,
        mood: snapshot.mood_score,
        total: snapshot.total_score,
      },
      ba: null,
      combined: snapshot.total_score,
      source: snapshot.source,
    };
  }

  const fromIntel = scoreExplanation.parseSnapshotFromDb({ score_breakdown_snapshot: jsonResult?.score_breakdown_snapshot });
  if (fromIntel) {
    return {
      ab: {
        hard: fromIntel.hard_score,
        assessment: fromIntel.assessment_score,
        preference: fromIntel.preference_score,
        mood: fromIntel.mood_score,
        total: fromIntel.total_score,
      },
      combined: fromIntel.total_score,
      source: fromIntel.source,
    };
  }

  return recoverBreakdownFromReasons(result?.match?.reasons, result?.match?.score);
}

function extractRankings(jsonResult, memberId, resultRow) {
  const hints = jsonResult?.ranking_hints;
  if (!hints || !resultRow || !memberId) return null;

  const viewerHint = resultRow.member_a_id === memberId
    ? hints.member_a
    : resultRow.member_b_id === memberId
      ? hints.member_b
      : null;

  if (!viewerHint || typeof viewerHint !== 'object') return null;

  return {
    best_match: viewerHint.best_match || null,
    alternative_best_match: viewerHint.alternative_best_match || null,
    reasoning: cleanStringList(
      typeof viewerHint.reasoning === 'string'
        ? [viewerHint.reasoning]
        : viewerHint.reasoning,
      3,
      200
    ).join(' '),
    risk_notes: viewerHint.risk_notes && typeof viewerHint.risk_notes === 'object'
      ? Object.entries(viewerHint.risk_notes)
        .filter(([, v]) => String(v || '').trim())
        .map(([id, note]) => ({ candidate_id: id, note: String(note).slice(0, 100) }))
        .slice(0, 4)
      : [],
    stable_top1: viewerHint.stable_top1 || null,
    source: 'ai_match_intelligence_results.ranking_hints',
  };
}

function buildRiskFlags(jsonResult, aiLayer) {
  const flags = new Set();
  const j = jsonResult && typeof jsonResult === 'object' ? jsonResult : {};

  cleanStringList(aiLayer?.key_risk_points, 6).forEach((x) => flags.add(x));

  const risk = j.risk_prediction || j.relationship_risk || {};
  if (risk.risk_level === 'high') flags.add('高风险相处预警');
  if (risk.high_score_low_fit) flags.add('高分低契合信号');
  if (risk.low_score_high_potential) flags.add('低分高潜力信号');
  cleanStringList(risk.early_warning_signs || risk.warning_flags, 4).forEach((x) => flags.add(x));

  const mismatch = j.mismatch_analysis;
  if (mismatch?.flagged_pair) flags.add('系统标记：高分低互动风险');
  cleanStringList(mismatch?.warnings?.map((w) => w.message || w.code), 4).forEach((x) => {
    if (x) flags.add(x);
  });

  const learningSignals = aiOutputSchema.normalizeLearningSignals(j.learning_signals);
  cleanStringList(learningSignals.strong_negative_signals, 4).forEach((x) => flags.add(x));

  if (aiLayer?.should_go_slow) flags.add('建议放慢节奏');

  return [...flags].slice(0, 8);
}

function buildHiddenSignals(jsonResult, learningRow) {
  const codes = new Set();
  const j = jsonResult && typeof jsonResult === 'object' ? jsonResult : {};
  const lj = learningRow?.jsonResult || learningRow?.json_result || {};

  patternCodes.normalizeHiddenSignals(
    j.learning_signals?.hidden_signals || j.hidden_signals
  ).forEach((c) => codes.add(c));

  patternCodes.normalizeHiddenSignals(lj.hidden_signals).forEach((c) => codes.add(c));

  return [...codes].map(labelPattern).slice(0, 8);
}

function buildLearningTags(learningRow, jsonResult) {
  const tags = new Set();
  const lj = learningRow?.jsonResult || learningRow?.json_result || {};
  const j = jsonResult && typeof jsonResult === 'object' ? jsonResult : {};

  const codes = [
    ...(lj.failure_type || []),
    ...(lj.success_pattern || []),
    ...(lj.behavior_bias_insights || []),
    ...(lj.system_insights || []),
    ...(j.learning_signals?.failure_type || []),
    ...(j.learning_signals?.repeat_failure_pattern || []),
    ...(j.learning_signals?.repeat_success_pattern || []),
  ];

  for (const code of codes) {
    const text = labelPattern(code);
    if (text) tags.add(text);
  }

  if (lj.success_label === 'true') tags.add('事后验证：相处正向');
  if (lj.success_label === 'false') tags.add('事后验证：相处未达预期');
  if (lj.summary) tags.add(String(lj.summary).slice(0, 80));

  return [...tags].slice(0, 10);
}

function buildConversationAdvice(aiLayer, jsonResult, reasonInterp) {
  const pick = [
    aiLayer?.communication_advice,
    aiLayer?.first_chat_suggestion,
    aiLayer?.recommendation_strategy?.reason,
    reasonInterp?.communication_advice,
    reasonInterp?.first_chat_suggestion,
    jsonResult?.ai_reason?.communication_advice,
    jsonResult?.ai_reason?.first_chat_suggestion,
  ];
  for (const text of pick) {
    const t = String(text || '').trim();
    if (t) return t;
  }
  return '';
}

/**
 * @param {object} input
 * @param {object} input.result GET /result 基础响应（matched）
 * @param {object} [input.aiLayer] 已合并的 ai_layer
 * @param {object} [input.jsonResult] intelligence 缓存
 * @param {object} [input.learningRow] learning 行
 * @param {object} [input.reasonInterp] ai_reason / legacy reason
 * @param {object} [input.loopContext] feedback→memory→learning 闭环上下文
 */
function buildAiConsumerLayer(input = {}) {
  const {
    result,
    aiLayer,
    jsonResult,
    learningRow,
    reasonInterp,
    resultRow,
    loopContext,
  } = input;

  const sources = [];
  if (jsonResult && Object.keys(jsonResult).length) sources.push('ai_match_intelligence_results');
  if (learningRow) sources.push('ai_match_learning_results');
  if (reasonInterp?.status === 'success') {
    sources.push(
      jsonResult?.ai_reason
        ? 'ai_match_intelligence_results.ai_reason'
        : 'ai_match_pair_reason_legacy'
    );
  }

  const success_probability = aiLayer?.success_probability ?? 0;
  const conversation_advice = buildConversationAdvice(aiLayer, jsonResult, reasonInterp);
  const risk_flags = buildRiskFlags(jsonResult, aiLayer);
  const hidden_signals = buildHiddenSignals(jsonResult, learningRow);
  const learning_tags = buildLearningTags(learningRow, jsonResult);
  const mergedLearningTags = [...learning_tags];

  const breakdown = resolveBreakdown(result, jsonResult, resultRow);
  if (breakdown) {
    sources.push(breakdown.source);
  }

  const rankings = extractRankings(jsonResult, result?.memberId, resultRow);
  if (rankings) sources.push(rankings.source);

  const nextWeekExplanation = loopContext?.nextWeekExplanation
    || { available: false, text: '', tags: [], sources: [] };
  if (nextWeekExplanation.available) {
    sources.push(...(nextWeekExplanation.sources || []));
    nextWeekExplanation.tags.forEach((t) => {
      if (t && !mergedLearningTags.includes(t)) mergedLearningTags.push(t);
    });
  }

  const ready = sources.some((s) => s.startsWith('ai_match_') || s === 'user_memory');

  return {
    success_probability,
    risk_flags,
    conversation_advice,
    hidden_signals,
    learning_tags: mergedLearningTags,
    breakdown: breakdown || null,
    rankings: rankings || null,
    next_week_explanation: nextWeekExplanation.available ? nextWeekExplanation.text : '',
    sources: [...new Set(sources)],
    ready,
    displayNote: DISPLAY_NOTE,
  };
}

/**
 * 加载 result 行（用于 rankings 视角 member_a/b）
 */
async function loadResultRowForPair(memberId, partnerId, weekKey) {
  if (!memberId || !partnerId || !weekKey) return null;
  return db.findTuesdayMatchResultForMember(memberId, weekKey);
}

module.exports = {
  DISPLAY_NOTE,
  parseDirectionLine,
  recoverBreakdownFromReasons,
  normalizeCachedBreakdown,
  resolveBreakdown,
  extractRankings,
  buildRiskFlags,
  buildHiddenSignals,
  buildLearningTags,
  loadResultRowForPair,
  simplifyDirectionScore,
};
