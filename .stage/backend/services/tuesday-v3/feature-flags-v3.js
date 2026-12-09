/**
 * Tuesday Match V3 — Feature Flags
 * 全自动周二匹配，与后台红娘/ suggestMatches 业务隔离。
 */

const DECISION_VERSION = 'v3.0.0';

function envBool(name, defaultValue = false) {
  const raw = process.env[name];
  if (raw == null || raw === '') return defaultValue;
  const v = String(raw).trim().toLowerCase();
  return v === 'true' || v === '1' || v === 'yes';
}

function envInt(name, defaultValue = 0) {
  const n = parseInt(process.env[name], 10);
  return Number.isFinite(n) ? n : defaultValue;
}

function envJson(name, fallback = {}) {
  const raw = process.env[name];
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function isTuesdayAiDecisionEnabled() {
  return envBool('TUESDAY_AI_DECISION_ENABLED', false);
}

function isShadowMode() {
  return isTuesdayAiDecisionEnabled() && envBool('TUESDAY_V3_SHADOW_MODE', false);
}

function getCanaryPercent() {
  if (!isTuesdayAiDecisionEnabled() || isShadowMode()) return 0;
  return Math.max(0, Math.min(100, envInt('TUESDAY_V3_CANARY_PERCENT', 0)));
}

function isFullAiDecision() {
  if (!isTuesdayAiDecisionEnabled()) return false;
  if (isShadowMode()) return false;
  return getCanaryPercent() >= 100;
}

function memberInCanary(memberId) {
  const pct = getCanaryPercent();
  if (pct <= 0) return false;
  if (pct >= 100) return true;
  const s = String(memberId || '');
  let h = 0;
  for (let i = 0; i < s.length; i += 1) {
    h = ((h << 5) - h) + s.charCodeAt(i);
    h |= 0;
  }
  return Math.abs(h) % 100 < pct;
}

function shouldUseV3DecisionForMember(memberId) {
  if (!isTuesdayAiDecisionEnabled()) return false;
  if (isShadowMode()) return false;
  return memberInCanary(memberId) || isFullAiDecision();
}

function getScoreWeights() {
  return envJson('TUESDAY_V3_SCORE_WEIGHTS', {
    rule: 0.42,
    learning: 0.18,
    appearance: 0.06,
    mood: 0.10,
    memory: 0.10,
    vector: 0.09,
    pattern: 0.05,
  });
}

function getMinAiPairScore() {
  return Math.max(40, Math.min(90, envInt('TUESDAY_V3_MIN_PAIR_SCORE', 55)));
}

function getMinLearningSignals() {
  return Math.max(0, envInt('TUESDAY_V3_MIN_LEARNING_SIGNALS', 3));
}

function getMemoryScope() {
  return String(process.env.TUESDAY_V3_MEMORY_SCOPE || 'tuesday').trim() || 'tuesday';
}

function getMinMarriageCompatScore() {
  return Math.max(0, Math.min(100, envInt('TUESDAY_MIN_MARRIAGE_COMPAT_SCORE', 60)));
}

function isBatchLlmAsync() {
  return envBool('TUESDAY_AI_BATCH_LLM_ASYNC', true);
}

function isLearningEvolutionEnabled() {
  return envBool('TUESDAY_V3_LEARNING_EVOLUTION_ENABLED', false);
}

function getEvolutionScoreWeights() {
  return envJson('TUESDAY_V3_EVOLUTION_SCORE_WEIGHTS', {
    rule: 0.36,
    learning: 0.16,
    observed: 0.11,
    behavior: 0.07,
    appearance: 0.06,
    confidenceBonus: 0.05,
    mood: 0.07,
    memory: 0.06,
    vector: 0.04,
    pattern: 0.04,
  });
}

module.exports = {
  DECISION_VERSION,
  isTuesdayAiDecisionEnabled,
  isShadowMode,
  getCanaryPercent,
  isFullAiDecision,
  memberInCanary,
  shouldUseV3DecisionForMember,
  getScoreWeights,
  getEvolutionScoreWeights,
  getMinAiPairScore,
  getMinMarriageCompatScore,
  getMinLearningSignals,
  getMemoryScope,
  isBatchLlmAsync,
  isLearningEvolutionEnabled,
};
