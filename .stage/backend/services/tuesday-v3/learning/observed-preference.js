/**
 * Observed Preference — Declared vs Observed 双轨偏好
 * 匹配优先参考 Observed Preference
 */

const db = require('../../../db');
const behaviorPattern = require('./behavior-pattern');

const MIN_SIGNALS_FOR_OBSERVED_DOMINANCE = 5;
const OBSERVED_WEIGHT_MAX = 0.85;
const DECLARED_WEIGHT_MIN = 0.15;

function extractDeclaredPreference(member, aiProfile) {
  const declared = {};
  const match = member?.match || {};
  const prefs = match.partnerPrefs || match.preferences || {};
  const assessment = member?.assessment?.dimensions || {};

  if (prefs.personality) declared.personality = prefs.personality;
  if (prefs.ageRange) declared.ageRange = prefs.ageRange;
  if (prefs.education) declared.education = prefs.education;
  if (prefs.appearanceTypePrefs?.length) {
    declared.appearanceTypePrefs = prefs.appearanceTypePrefs;
  } else if (Array.isArray(match.partnerPrefs?.appearanceTypePrefs)) {
    declared.appearanceTypePrefs = match.partnerPrefs.appearanceTypePrefs;
  }

  const aiReal = aiProfile?.realPreferences || aiProfile?.real_preferences;
  if (aiReal && typeof aiReal === 'object') {
    Object.assign(declared, aiReal);
  }

  if (member?.profile?.idealRelationship) {
    declared.idealRelationship = member.profile.idealRelationship;
  }
  if (assessment.meiqiuType) declared.meiqiuType = assessment.meiqiuType;

  return declared;
}

function buildObservedFromPatterns(patterns = []) {
  const positive = {};
  const negative = {};

  for (const p of patterns) {
    const kind = p.pattern_kind || p.patternKind;
    const code = p.trait_code || p.traitCode;
    const label = p.trait_label || p.traitLabel || code;
    const weight = (Number(p.weight) || 1) * (Number(p.signal_count || p.signalCount) || 1);

    if (kind === 'positive') {
      positive[code] = { label, weight, count: p.signal_count || p.signalCount || 1 };
    } else if (kind === 'negative') {
      negative[code] = { label, weight, count: p.signal_count || p.signalCount || 1 };
    }
  }

  return { positive, negative };
}

function computeWeightShift(positiveCount, negativeCount) {
  const totalSignals = positiveCount + negativeCount;
  if (totalSignals < MIN_SIGNALS_FOR_OBSERVED_DOMINANCE) {
    const ratio = totalSignals / MIN_SIGNALS_FOR_OBSERVED_DOMINANCE;
    const observedWeight = 0.4 + ratio * 0.35;
    return {
      declaredWeight: 1 - observedWeight,
      observedWeight,
      dominance: 'declared',
    };
  }

  const observedWeight = Math.min(
    OBSERVED_WEIGHT_MAX,
    0.5 + (totalSignals - MIN_SIGNALS_FOR_OBSERVED_DOMINANCE) * 0.03
  );

  return {
    declaredWeight: Math.max(DECLARED_WEIGHT_MIN, 1 - observedWeight),
    observedWeight,
    dominance: 'observed',
  };
}

function detectDivergence(declared, observedPositive) {
  const notes = [];
  const declaredMature = String(declared.personality || declared.idealRelationship || '').includes('成熟');
  const observedHumor = observedPositive.humor || observedPositive['幽默'];
  const observedExpressive = observedPositive.expressive || observedPositive['表达欲强'];

  if (declaredMature && (observedHumor || observedExpressive)) {
    notes.push({
      type: 'declared_vs_observed',
      declared: '偏好成熟型',
      observed: '实际被幽默/表达欲强吸引',
      action: '降低 declared 权重，提高 observed 权重',
    });
  }

  return notes;
}

async function getObservedPreference(memberId) {
  const id = String(memberId || '').trim();
  const row = await db.getTuesdayV3ObservedPreference(id);
  if (!row) return null;
  return {
    memberId: id,
    declared: row.declared_json || row.declaredJson || {},
    observed: row.observed_json || row.observedJson || {},
    declaredWeight: row.declared_weight ?? row.declaredWeight ?? 0.6,
    observedWeight: row.observed_weight ?? row.observedWeight ?? 0.4,
    positivePreference: row.positive_preference || row.positivePreference || {},
    negativePreference: row.negative_preference || row.negativePreference || {},
    divergenceNotes: row.divergence_notes || row.divergenceNotes || [],
  };
}

async function refreshObservedPreference(memberId, opts = {}) {
  const id = String(memberId || '').trim();
  const member = opts.member || await db.findMemberById(id);
  const aiProfile = opts.aiProfile || await db.getUserAiProfile(id).catch(() => null);
  const patterns = await db.listTuesdayV3BehaviorPatterns(id, null, 100);

  const declared = extractDeclaredPreference(member, aiProfile);
  const { positive, negative } = buildObservedFromPatterns(patterns);

  const posCount = Object.keys(positive).length;
  const negCount = Object.keys(negative).length;
  const weights = computeWeightShift(posCount, negCount);
  const divergenceNotes = detectDivergence(declared, positive);

  const saved = await db.upsertTuesdayV3ObservedPreference(id, {
    declaredJson: declared,
    observedJson: { positive, negative },
    declaredWeight: weights.declaredWeight,
    observedWeight: weights.observedWeight,
    positivePreference: positive,
    negativePreference: negative,
    divergenceNotes,
  });

  return {
    memberId: id,
    declared,
    observed: { positive, negative },
    declaredWeight: weights.declaredWeight,
    observedWeight: weights.observedWeight,
    dominance: weights.dominance,
    divergenceNotes,
    saved,
  };
}

function computeObservedAffinity(observedPref, candidateFeatures = {}) {
  if (!observedPref) return 0.5;

  const pos = observedPref.positivePreference || observedPref.positive_preference || {};
  const neg = observedPref.negativePreference || observedPref.negative_preference || {};

  let score = 0.5;
  const obsWeight = observedPref.observedWeight ?? observedPref.observed_weight ?? 0.4;

  for (const [, v] of Object.entries(pos)) {
    const w = (v.weight || 1) * 0.04;
    score += w;
  }

  for (const [, v] of Object.entries(neg)) {
    const w = (v.weight || 1) * 0.05;
    score -= w;
  }

  if (candidateFeatures.initiative > 0.65 && pos.expressive) score += 0.06 * obsWeight;
  if (candidateFeatures.emotionalSync > 0.65 && pos.stable) score += 0.05 * obsWeight;
  if (candidateFeatures.communication > 0.65) score += 0.04 * obsWeight;

  return Math.max(0, Math.min(1, score));
}

module.exports = {
  getObservedPreference,
  refreshObservedPreference,
  computeObservedAffinity,
  extractDeclaredPreference,
  computeWeightShift,
};
