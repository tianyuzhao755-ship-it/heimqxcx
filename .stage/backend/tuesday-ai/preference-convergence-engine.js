/**
 * Preference Convergence Engine — EMA + 冲突检测 + 稳定强化
 * 输出 user_preference_vector；不参与 rule engine / pairing。
 */

const { VECTOR_DIMS, emptyVector } = require('./preference-signal-normalizer');

const EMA_RETAIN = 0.7;
const EMA_NEW = 0.3;
const CONFLICT_THRESHOLD = 0.35;
const CONSISTENCY_STREAK_TARGET = 3;

function clamp01(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return 0.5;
  return Math.max(0, Math.min(1, x));
}

function defaultPreferenceVector() {
  const base = emptyVector();
  return {
    ...base,
    confidence: 0.35,
    volatility: 0.25,
    last_updated: null,
  };
}

function roundVec(v) {
  const out = {};
  for (const k of VECTOR_DIMS) {
    out[k] = Math.round(clamp01(v[k]) * 1000) / 1000;
  }
  out.confidence = Math.round(clamp01(v.confidence) * 1000) / 1000;
  out.volatility = Math.round(clamp01(v.volatility) * 1000) / 1000;
  out.last_updated = v.last_updated || new Date().toISOString();
  return out;
}

function vectorDistance(a, b) {
  let sum = 0;
  for (const k of VECTOR_DIMS) {
    sum += Math.abs((a[k] ?? 0.5) - (b[k] ?? 0.5));
  }
  return sum / VECTOR_DIMS.length;
}

function detectCrossSourceConflicts(signals = []) {
  const conflicts = [];
  if (signals.length < 2) return conflicts;

  for (let i = 0; i < signals.length; i += 1) {
    for (let j = i + 1; j < signals.length; j += 1) {
      const dist = vectorDistance(signals[i].vector, signals[j].vector);
      if (dist >= CONFLICT_THRESHOLD) {
        conflicts.push({
          between: [signals[i].source, signals[j].source],
          distance: Math.round(dist * 1000) / 1000,
        });
      }
    }
  }
  return conflicts;
}

function applyEma(current, signalVector) {
  const out = { ...current };
  for (const k of VECTOR_DIMS) {
    const oldV = current[k] ?? 0.5;
    const newV = signalVector[k] ?? 0.5;
    out[k] = clamp01(oldV * EMA_RETAIN + newV * EMA_NEW);
  }
  return out;
}

function updateStabilityMeta(meta = {}, signals, conflicts, combined) {
  const next = {
    consistency_streak: meta.consistency_streak || 0,
    last_signal_snapshot: combined,
    recent_conflicts: Array.isArray(meta.recent_conflicts) ? [...meta.recent_conflicts] : [],
    signal_log: Array.isArray(meta.signal_log) ? [...meta.signal_log] : [],
  };

  const prev = meta.last_signal_snapshot;
  if (prev && combined) {
    const drift = vectorDistance(prev, combined);
    if (drift < 0.12) {
      next.consistency_streak += 1;
    } else {
      next.consistency_streak = 0;
    }
  }

  if (conflicts.length) {
    next.recent_conflicts.push({
      at: new Date().toISOString(),
      conflicts,
    });
    next.recent_conflicts = next.recent_conflicts.slice(-8);
    next.consistency_streak = 0;
  }

  next.signal_log.push({
    at: new Date().toISOString(),
    sources: signals.map((s) => s.source),
    combined,
    conflictCount: conflicts.length,
  });
  next.signal_log = next.signal_log.slice(-24);

  return next;
}

/**
 * @param {object} currentVector UserPreferenceVector
 * @param {object} normalized from normalizeSignals()
 * @param {object} [meta] convergence_meta
 */
function updatePreferenceVector(currentVector, normalized, meta = {}) {
  const current = currentVector && typeof currentVector === 'object'
    ? { ...defaultPreferenceVector(), ...currentVector }
    : defaultPreferenceVector();

  if (!normalized?.combined) {
    return {
      vector: roundVec(current),
      meta,
      skipped: true,
      reason: 'no_combined_signal',
    };
  }

  const signals = normalized.signals || [];
  const conflicts = detectCrossSourceConflicts(signals);
  let next = applyEma(current, normalized.combined);

  let confidence = current.confidence ?? 0.35;
  let volatility = current.volatility ?? 0.25;

  if (conflicts.length) {
    volatility = clamp01(volatility + 0.08 * conflicts.length);
    confidence = clamp01(confidence - 0.06 * conflicts.length);
    next.uncertainty_flag = true;
  } else {
    volatility = clamp01(volatility - 0.02);
    confidence = clamp01(confidence + 0.03);
  }

  const stabilityMeta = updateStabilityMeta(meta, signals, conflicts, normalized.combined);

  if (stabilityMeta.consistency_streak >= CONSISTENCY_STREAK_TARGET) {
    confidence = clamp01(confidence + 0.08);
    volatility = clamp01(volatility - 0.06);
  }

  next.confidence = confidence;
  next.volatility = volatility;
  next.last_updated = new Date().toISOString();

  return {
    vector: roundVec(next),
    meta: stabilityMeta,
    conflicts,
    consistency_streak: stabilityMeta.consistency_streak,
  };
}

/** 转为 learning-bias-ranker 的 preference_weights */
function vectorToBiasWeights(vector) {
  if (!vector) return {};
  return {
    communication: clamp01(vector.communication),
    emotionalSync: clamp01(vector.emotional_sync),
    initiative: clamp01(vector.initiative),
    values: clamp01(vector.stability * 0.6 + vector.attraction_pattern * 0.4),
    responsiveness: clamp01(vector.communication * 0.5 + vector.stability * 0.5),
  };
}

module.exports = {
  VECTOR_DIMS,
  EMA_RETAIN,
  EMA_NEW,
  defaultPreferenceVector,
  updatePreferenceVector,
  vectorToBiasWeights,
  vectorDistance,
};
