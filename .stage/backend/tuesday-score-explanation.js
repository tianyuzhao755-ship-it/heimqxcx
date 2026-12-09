/**
 * 周二匹配分数可解释性（Explainability）
 *
 * 从引擎 pair.breakdown 生成 score_breakdown_snapshot 落库，
 * GET /result 时生成 score_explanation。
 * 不修改 tuesday-match-engine。
 */

const consumerLayer = require('./tuesday-ai/tuesday-ai-consumer-layer');

const WEIGHTS = { hard: 35, assessment: 35, preference: 15, mood: 15 };

const REASON_COMPONENT_PATTERNS = [
  /硬性\s*\d+/,
  /同频/,
  /测评/,
  /偏好/,
  /心情/,
  /必须项/,
  /加分项/,
  /亮点/,
  /需关注/,
  /TOP1/,
  /综合补缺/,
  /煤球/,
];

function roundAvg(a, b) {
  const x = Number(a);
  const y = Number(b);
  if (!Number.isFinite(x) && !Number.isFinite(y)) return 0;
  if (!Number.isFinite(y)) return Math.round(x);
  if (!Number.isFinite(x)) return Math.round(y);
  return Math.round((x + y) / 2);
}

function extractReasonComponents(reasons = []) {
  const lines = Array.isArray(reasons) ? reasons : [];
  return lines
    .filter((line) => {
      const text = String(line || '').trim();
      if (!text) return false;
      return REASON_COMPONENT_PATTERNS.some((re) => re.test(text));
    })
    .slice(0, 14);
}

/**
 * 从 runWeeklyMatching 的 pair 对象构建落库快照（insert 前调用）
 * @param {object} pair engine pair { breakdown, score, reasons, ... }
 */
function buildScoreBreakdownSnapshot(pair) {
  const ab = pair?.breakdown?.ab;
  const ba = pair?.breakdown?.ba;
  if (!ab || !ba) return null;

  const hard_score = roundAvg(ab.hard, ba.hard);
  const assessment_score = roundAvg(ab.assessment, ba.assessment);
  const preference_score = roundAvg(ab.preference, ba.preference);
  const mood_score = roundAvg(ab.mood, ba.mood);
  const total_score = pair.score ?? pair.breakdown?.combined ?? roundAvg(ab.total, ba.total);

  return {
    hard_score,
    assessment_score,
    preference_score,
    mood_score,
    total_score,
    reason_components: extractReasonComponents(pair.reasons),
    source: 'engine_pair_breakdown',
    captured_at: new Date().toISOString(),
  };
}

function parseSnapshotFromDb(row) {
  const raw = row?.score_breakdown_snapshot ?? row?.scoreBreakdownSnapshot;
  if (!raw || typeof raw !== 'object') return null;
  if (raw.hard_score == null && raw.assessment_score == null) return null;
  return {
    hard_score: Number(raw.hard_score) || 0,
    assessment_score: Number(raw.assessment_score) || 0,
    preference_score: Number(raw.preference_score) || 0,
    mood_score: Number(raw.mood_score) || 0,
    total_score: Number(raw.total_score) || Number(row?.score) || 0,
    reason_components: Array.isArray(raw.reason_components) ? raw.reason_components : [],
    source: raw.source || 'tuesday_match_results.score_breakdown_snapshot',
  };
}

function recoverSnapshotFromReasons(reasons, score) {
  const breakdown = consumerLayer.recoverBreakdownFromReasons(reasons, score);
  if (!breakdown?.ab) return null;

  const ab = breakdown.ab;
  const ba = breakdown.ba || ab;

  return {
    hard_score: ab.hard ?? 0,
    assessment_score: ab.assessment ?? 0,
    preference_score: ab.preference ?? 0,
    mood_score: ab.mood ?? 0,
    total_score: breakdown.combined ?? score ?? ab.total ?? 0,
    reason_components: extractReasonComponents(reasons),
    source: breakdown.source || 'reasons_text_parse',
  };
}

function resolveScoreBreakdownSnapshot(resultRow, matchReasons, matchScore) {
  const fromDb = parseSnapshotFromDb(resultRow);
  if (fromDb) return fromDb;
  return recoverSnapshotFromReasons(matchReasons || resultRow?.reasons, matchScore ?? resultRow?.score);
}

function factorRows(snapshot) {
  return [
    { key: '硬性资料', score: snapshot.hard_score, max: WEIGHTS.hard },
    { key: '同频测评', score: snapshot.assessment_score, max: WEIGHTS.assessment },
    { key: '择偶偏好', score: snapshot.preference_score, max: WEIGHTS.preference },
    { key: '本周心情', score: snapshot.mood_score, max: WEIGHTS.mood },
  ].map((f) => ({
    ...f,
    label: `${f.key} ${f.score}/${f.max}`,
    pct: f.max ? Math.round((f.score / f.max) * 100) : 0,
  }));
}

/**
 * @param {object} snapshot score_breakdown_snapshot
 * @param {object} [opts]
 * @param {object} [opts.loopContext] feedback→memory→learning 闭环
 * @param {object} [opts.aiConsumerLayer] ai_consumer_layer
 */
function buildScoreExplanation(snapshot, opts = {}) {
  if (!snapshot) {
    return {
      why_score_is_this: '暂无分项得分记录，仅显示综合分',
      dominant_factors: [],
      weak_factors: [],
      available: false,
    };
  }

  const factors = factorRows(snapshot);
  const sorted = [...factors].sort((a, b) => b.pct - a.pct);
  const dominant_factors = sorted
    .filter((f) => f.pct >= 55)
    .slice(0, 2)
    .map((f) => f.label);
  const weak_factors = sorted
    .filter((f) => f.pct < 45)
    .sort((a, b) => a.pct - b.pct)
    .slice(0, 2)
    .map((f) => f.label);

  const total = snapshot.total_score;
  const top = dominant_factors[0] || sorted[0]?.label || '各项较均衡';
  const parts = [`综合 ${total} 分，${top} 是主要支撑`];

  if (weak_factors.length) {
    parts.push(`${weak_factors.join('、')} 相对偏弱`);
  }

  if (snapshot.reason_components?.length) {
    const highlight = snapshot.reason_components.find((r) => /亮点|同频|必须项/.test(r));
    if (highlight) parts.push(String(highlight).slice(0, 80));
  }

  const loopText = opts.loopContext?.nextWeekExplanation?.text;
  if (loopText) {
    parts.push(loopText);
  } else if (opts.aiConsumerLayer?.next_week_explanation) {
    parts.push(opts.aiConsumerLayer.next_week_explanation);
  }

  const learningTags = opts.aiConsumerLayer?.learning_tags || [];
  if (learningTags.length && !loopText) {
    parts.push(`学习参考：${learningTags.slice(0, 2).join('、')}`);
  }

  return {
    why_score_is_this: parts.join('；').slice(0, 420),
    dominant_factors,
    weak_factors,
    breakdown_snapshot: {
      hard_score: snapshot.hard_score,
      assessment_score: snapshot.assessment_score,
      preference_score: snapshot.preference_score,
      mood_score: snapshot.mood_score,
      total_score: snapshot.total_score,
    },
    available: true,
    sources: [
      snapshot.source,
      loopText ? 'user_memory' : null,
      opts.loopContext?.priorLearning?.length ? 'ai_match_learning_results' : null,
    ].filter(Boolean),
  };
}

module.exports = {
  WEIGHTS,
  buildScoreBreakdownSnapshot,
  parseSnapshotFromDb,
  recoverSnapshotFromReasons,
  resolveScoreBreakdownSnapshot,
  buildScoreExplanation,
};
