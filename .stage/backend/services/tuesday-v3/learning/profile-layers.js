/**
 * Profile Layers — 四层画像维度定义（Tuesday Match V3 Learning Evolution）
 * Layer1 Static / Layer2 Dynamic / Layer3 Behavior / Layer4 Confidence
 */

const PROFILE_DIMENSIONS = [
  { key: 'communication', label: '沟通风格', layer: 'static' },
  { key: 'values', label: '价值观', layer: 'static' },
  { key: 'marriage', label: '婚姻观', layer: 'static' },
  { key: 'emotion', label: '情绪表达', layer: 'static' },
  { key: 'family', label: '家庭观', layer: 'static' },
  { key: 'career', label: '事业观', layer: 'static' },
  { key: 'pace', label: '恋爱节奏', layer: 'static' },
  { key: 'consumption', label: '消费观', layer: 'static' },
  { key: 'appearance', label: '颜值气质', layer: 'dynamic' },
];

const DIMENSION_KEYS = PROFILE_DIMENSIONS.map((d) => d.key);

const DIMENSION_LABELS = Object.fromEntries(
  PROFILE_DIMENSIONS.map((d) => [d.key, d.label])
);

const DEFAULT_CONFIDENCE = {
  communication: 55,
  values: 60,
  marriage: 58,
  emotion: 50,
  family: 52,
  career: 55,
  pace: 45,
  consumption: 48,
  appearance: 42,
};

const CONFIDENCE_TRIGGER_THRESHOLD = 70;
const CONFIDENCE_STOP_THRESHOLD = 90;
const MAX_DYNAMIC_QUESTIONS = 3;

function clampConfidence(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return 50;
  return Math.max(0, Math.min(100, Math.round(x)));
}

function defaultDimensions() {
  return { ...DEFAULT_CONFIDENCE };
}

module.exports = {
  PROFILE_DIMENSIONS,
  DIMENSION_KEYS,
  DIMENSION_LABELS,
  DEFAULT_CONFIDENCE,
  CONFIDENCE_TRIGGER_THRESHOLD,
  CONFIDENCE_STOP_THRESHOLD,
  MAX_DYNAMIC_QUESTIONS,
  clampConfidence,
  defaultDimensions,
};
