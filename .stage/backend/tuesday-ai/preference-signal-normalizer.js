/**
 * 三路信号归一化 → 统一维度向量片段（0~1）
 * 维度：communication, emotional_sync, initiative, stability, attraction_pattern
 */

const VECTOR_DIMS = [
  'communication',
  'emotional_sync',
  'initiative',
  'stability',
  'attraction_pattern',
];

const SOURCE_WEIGHTS = {
  micro: 0.6,
  behavior: 0.25,
  feedback: 0.75,
};

function clamp01(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return 0.5;
  return Math.max(0, Math.min(1, x));
}

function emptyVector() {
  return {
    communication: 0.5,
    emotional_sync: 0.5,
    initiative: 0.5,
    stability: 0.5,
    attraction_pattern: 0.5,
  };
}

function mergeVectors(a, b, weightB = 0.5) {
  const out = emptyVector();
  const wA = 1 - weightB;
  for (const k of VECTOR_DIMS) {
    out[k] = clamp01((a[k] ?? 0.5) * wA + (b[k] ?? 0.5) * weightB);
  }
  return out;
}

/** micro-question 答案 → 向量 */
function normalizeMicroSignals(answers = []) {
  const v = emptyVector();
  const list = Array.isArray(answers) ? answers : [];
  if (!list.length) return { source: 'micro', weight: SOURCE_WEIGHTS.micro, vector: v, rawCount: 0 };

  for (const ans of list) {
    const val = ans.value || ans.optionValue;
    switch (ans.dimension) {
      case 'communication':
        if (val === 'wait') {
          v.communication = 0.35;
          v.initiative = 0.3;
        } else if (val === 'remind') {
          v.communication = 0.85;
          v.initiative = 0.8;
        } else if (val === 'cool_down') {
          v.communication = 0.45;
          v.stability = 0.55;
        }
        break;
      case 'emotional':
        if (val === 'eager') {
          v.emotional_sync = 0.85;
          v.stability = 0.7;
        } else if (val === 'neutral') {
          v.emotional_sync = 0.55;
          v.stability = 0.6;
        } else if (val === 'fatigued') {
          v.emotional_sync = 0.35;
          v.stability = 0.4;
        }
        break;
      case 'attraction':
        if (val === 'active') {
          v.attraction_pattern = 0.85;
          v.initiative = 0.8;
        } else if (val === 'stable') {
          v.attraction_pattern = 0.75;
          v.stability = 0.85;
          v.emotional_sync = 0.7;
        } else if (val === 'rational') {
          v.attraction_pattern = 0.7;
          v.communication = 0.65;
          v.stability = 0.72;
        }
        break;
      case 'pace':
        if (val === 'fast') {
          v.initiative = 0.8;
          v.attraction_pattern = 0.72;
        } else if (val === 'natural') {
          v.stability = 0.65;
        } else if (val === 'slow') {
          v.initiative = 0.4;
          v.stability = 0.8;
        }
        break;
      default:
        break;
    }
  }

  return {
    source: 'micro',
    weight: SOURCE_WEIGHTS.micro,
    vector: v,
    rawCount: list.length,
    at: new Date().toISOString(),
  };
}

/** 行为信号（意向/到场/轻量互动） */
function normalizeBehaviorSignal(payload = {}, eventType = 'tuesday_behavior') {
  const v = emptyVector();
  const decision = payload.decision;
  const arrival = payload.arrival || payload.arrivalStatus || payload.arrival_status;
  const continueInterest = !!payload.continueInterest || !!payload.continue_interest;

  if (decision === 'accept') {
    v.initiative = 0.72;
    v.emotional_sync = 0.68;
    v.communication = 0.62;
  } else if (decision === 'reject') {
    v.initiative = 0.38;
    v.emotional_sync = 0.42;
    v.stability = 0.55;
  }

  if (arrival === 'confirmed') {
    v.initiative = Math.max(v.initiative, 0.78);
    v.stability = Math.max(v.stability, 0.7);
    v.communication = Math.max(v.communication, 0.65);
  } else if (arrival === 'no_show') {
    v.initiative = 0.25;
    v.stability = 0.35;
    v.emotional_sync = 0.4;
  }

  if (eventType === 'tuesday_feedback' && continueInterest) {
    v.emotional_sync = 0.82;
    v.attraction_pattern = 0.78;
    v.stability = 0.75;
  }

  return {
    source: 'behavior',
    weight: SOURCE_WEIGHTS.behavior,
    vector: v,
    eventType,
    at: payload.trackedAt || new Date().toISOString(),
  };
}

/** 派对反馈 / 强信号 */
function normalizeFeedbackSignal(entry = {}) {
  const v = emptyVector();
  const score = entry.overallScore ?? entry.overall_score;
  const decision = entry.decision;
  const continueInterest = !!entry.continueInterest || !!entry.continue_interest;

  if (score != null) {
    const norm = clamp01((Number(score) - 1) / 4);
    v.emotional_sync = norm;
    v.attraction_pattern = norm * 0.9 + 0.1;
    v.communication = clamp01(norm * 0.85 + 0.1);
    v.stability = clamp01(norm * 0.8 + 0.15);
    v.initiative = clamp01(norm * 0.75 + 0.15);
  }

  if (decision === 'accept' && !score) {
    v.emotional_sync = 0.65;
    v.initiative = 0.62;
  }
  if (decision === 'reject') {
    v.emotional_sync = 0.35;
    v.attraction_pattern = 0.32;
    v.stability = 0.48;
  }

  if (continueInterest) {
    v.emotional_sync = Math.max(v.emotional_sync, 0.85);
    v.attraction_pattern = Math.max(v.attraction_pattern, 0.8);
    v.initiative = Math.max(v.initiative, 0.7);
  }

  const concern = String(entry.concernPoints || entry.concern_points || '');
  const interested = String(entry.interestedPoints || entry.interested_points || '');
  if (/沟通|聊天|表达/.test(interested)) v.communication = Math.max(v.communication, 0.75);
  if (/稳定|靠谱|踏实/.test(interested)) v.stability = Math.max(v.stability, 0.8);
  if (/主动|积极/.test(interested)) v.initiative = Math.max(v.initiative, 0.78);
  if (/沟通|冷淡|回复/.test(concern)) v.communication = Math.min(v.communication, 0.4);
  if (/外貌|眼缘|形象/.test(concern)) v.attraction_pattern = Math.min(v.attraction_pattern, 0.35);

  return {
    source: 'feedback',
    weight: SOURCE_WEIGHTS.feedback,
    vector: v,
    hasScore: score != null,
    at: new Date().toISOString(),
  };
}

/**
 * 合并多路信号为单次收敛输入
 * @param {object} input
 * @param {object[]} [input.micro]
 * @param {object} [input.behavior]
 * @param {object} [input.feedback]
 */
function normalizeSignals(input = {}) {
  const signals = [];

  if (input.micro?.length) {
    signals.push(normalizeMicroSignals(input.micro));
  }
  if (input.behavior) {
    signals.push(normalizeBehaviorSignal(
      input.behavior.payload || input.behavior,
      input.behavior.eventType || 'tuesday_behavior'
    ));
  }
  if (input.feedback) {
    signals.push(normalizeFeedbackSignal(input.feedback));
  }

  if (!signals.length) {
    return {
      signals: [],
      combined: null,
      sourceCount: 0,
    };
  }

  let combined = { ...signals[0].vector };
  let totalW = signals[0].weight;
  for (let i = 1; i < signals.length; i += 1) {
    const s = signals[i];
    const blend = s.weight / (totalW + s.weight);
    combined = mergeVectors(combined, s.vector, blend);
    totalW += s.weight;
  }

  return {
    signals,
    combined,
    sourceCount: signals.length,
    sources: signals.map((s) => s.source),
  };
}

module.exports = {
  VECTOR_DIMS,
  SOURCE_WEIGHTS,
  emptyVector,
  normalizeMicroSignals,
  normalizeBehaviorSignal,
  normalizeFeedbackSignal,
  normalizeSignals,
};
