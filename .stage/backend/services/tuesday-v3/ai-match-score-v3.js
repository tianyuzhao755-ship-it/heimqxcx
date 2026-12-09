/**
 * AI Match Score V3 — 综合 Rule + Learning + Memory + Vector + Pattern
 */

const db = require('../../db');
const profileBuilder = require('../../tuesday-ai/learning-bias-profile');
const biasRanker = require('../../tuesday-ai/learning-bias-ranker');
const preferenceVector = require('../../tuesday-ai/preference-vector-service');
const flags = require('./feature-flags-v3');
const behaviorPattern = require('./learning/behavior-pattern');
const observedPreference = require('./learning/observed-preference');
const tuesdayAppearance = require('../../tuesday-appearance-match');

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

function cosine(a, b) {
  if (!a?.length || !b?.length) return 0;
  const n = Math.min(a.length, b.length);
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < n; i += 1) {
    dot += (a[i] || 0) * (b[i] || 0);
    na += (a[i] || 0) ** 2;
    nb += (b[i] || 0) ** 2;
  }
  if (!na || !nb) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

async function loadMemberContext(memberId, weekKey) {
  const id = String(memberId || '').trim();
  const scope = flags.getMemoryScope();
  const evolutionEnabled = flags.isLearningEvolutionEnabled();

  const basePromises = [
    profileBuilder.buildUserLearningProfile(id, weekKey).catch(() => null),
    db.listActiveUserMemory(id, 25, scope).catch(() => []),
    db.listTuesdayV3Patterns(id, null, 20).catch(() => []),
    db.getTuesdayPortraitDeltaV3(id).catch(() => null),
    db.getUserAiProfile(id).catch(() => null),
    preferenceVector.getPreferenceVector(id).catch(() => null),
  ];

  if (evolutionEnabled) {
    basePromises.push(
      db.listTuesdayV3BehaviorPatterns(id, null, 30).catch(() => []),
      db.getTuesdayV3ObservedPreference(id).catch(() => null),
      db.getTuesdayV3ProfileConfidence(id).catch(() => null),
      db.getTuesdayV3LearningVector(id).catch(() => null),
    );
  }

  const results = await Promise.all(basePromises);
  const [
    profile,
    memories,
    patterns,
    portraitDelta,
    aiProfile,
    prefVector,
    behaviorPatterns,
    observedPrefRow,
    confidenceRow,
    learningVectorRow,
  ] = evolutionEnabled
    ? results
    : [...results, [], null, null, null];

  const learningSignalCount = (memories?.length || 0)
    + (patterns?.length || 0)
    + (profile?.meta?.signalCount || 0)
    + (behaviorPatterns?.length || 0);

  const evolutionCtx = evolutionEnabled ? {
    behaviorPatterns: behaviorPatterns || [],
    observedPreference: observedPrefRow ? {
      declared: observedPrefRow.declared_json || {},
      observed: observedPrefRow.observed_json || {},
      declaredWeight: observedPrefRow.declared_weight ?? 0.6,
      observedWeight: observedPrefRow.observed_weight ?? 0.4,
      positivePreference: observedPrefRow.positive_preference || {},
      negativePreference: observedPrefRow.negative_preference || {},
    } : null,
    profileConfidence: confidenceRow ? {
      dimensions: confidenceRow.dimensions || {},
      overallConfidence: confidenceRow.overall_confidence ?? 50,
    } : null,
    learningWeight: learningVectorRow?.learning_weight ?? 0.2,
    learningMetrics: learningVectorRow || null,
  } : null;

  return {
    profile: profile || { preference_weights: {}, reject_signals: {}, success_signals: {} },
    memories: memories || [],
    patterns: patterns || [],
    portraitDelta: portraitDelta?.delta_json || {},
    aiProfile,
    prefVector: prefVector?.vector || prefVector,
    learningSignalCount,
    evolutionCtx,
  };
}

function memoryCompatibility(viewerCtx, candidateCtx) {
  const vMem = viewerCtx.memories || [];
  if (!vMem.length) return 0.5;
  let bonus = 0.5;
  for (const m of vMem) {
    const t = String(m.memoryType || m.memory_type || '');
    if (t.includes('success')) bonus += 0.05;
    if (t.includes('reject')) bonus -= 0.04;
  }
  return clamp(bonus, 0, 1);
}

function patternMatch(viewerCtx, candidateId) {
  const patterns = viewerCtx.patterns || [];
  if (!patterns.length) return 0.5;
  let score = 0.5;
  for (const p of patterns) {
    const type = p.pattern_type || p.patternType;
    const weight = Number(p.weight) || 1;
    if (type === 'success') score += 0.03 * weight;
    if (type === 'failure') score -= 0.03 * weight;
    const json = p.pattern_json || p.patternJson || {};
    if (json.partnerId === candidateId) {
      score += type === 'success' ? 0.08 : -0.1;
    }
  }
  return clamp(score, 0, 1);
}

function moodSync(viewerAnalysis, candidateAnalysis) {
  const vSent = viewerAnalysis?.sentiment ?? 0;
  const cSent = candidateAnalysis?.sentiment ?? 0;
  return clamp(1 - Math.abs(vSent - cSent) / 2, 0, 1);
}

function vectorSimilarity(viewerCtx, candidateCtx) {
  const va = viewerCtx.prefVector?.dimensions || viewerCtx.prefVector?.vector;
  const vb = candidateCtx.prefVector?.dimensions || candidateCtx.prefVector?.vector;
  if (!va || !vb) return 0.5;
  if (typeof va === 'object' && typeof vb === 'object' && !Array.isArray(va)) {
    const keys = [...new Set([...Object.keys(va), ...Object.keys(vb)])];
    const a = keys.map((k) => Number(va[k]) || 0);
    const b = keys.map((k) => Number(vb[k]) || 0);
    return clamp((cosine(a, b) + 1) / 2, 0, 1);
  }
  return 0.5;
}

function rejectPenalty(viewerCtx, forward, candidateId) {
  const profile = viewerCtx.profile || {};
  const features = biasRanker.extractCandidateFeatures(forward);
  const rejects = profile.reject_signals || {};
  let penalty = 0;
  if (rejects.communication_mismatch && (features.communication ?? 0) < 0.35) penalty += 0.15;
  if (rejects.value_mismatch && (features.values ?? 0) < 0.35) penalty += 0.15;
  if (rejects.feedback_reject) penalty += 0.05;

  for (const m of viewerCtx.memories || []) {
    const ev = String(m.evidence || '');
    if (candidateId && ev.includes(String(candidateId))) penalty += 0.12;
    if (String(m.memoryType || m.memory_type || '').includes('reject')) penalty += 0.03;
  }
  return clamp(penalty, 0, 0.45);
}

function confidenceBonus(viewerCtx) {
  const conf = viewerCtx.evolutionCtx?.profileConfidence;
  if (!conf) return 0.5;
  const overall = Number(conf.overallConfidence) || 50;
  return clamp(overall / 100, 0, 1);
}

function appearanceMatchNorm(pairEntry, viewerCtx) {
  if (!tuesdayAppearance.isAppearanceMatchEnabled()) return 0.5;

  const am = pairEntry.forward?.appearanceMatch;
  if (am?.enabled && am.prefs?.length) {
    let declaredNorm = 0.65;
    if (am.status === 'pass') declaredNorm = 1;
    else if (am.status === 'miss') declaredNorm = 0.22;
    else if (am.status === 'unknown') declaredNorm = 0.55;

    const observedPref = viewerCtx.evolutionCtx?.observedPreference;
    if (observedPref) {
      const candidate = { tuesdayAppearanceType: am.candidateType };
      const viewer = {
        match: { partnerPrefs: { appearanceTypePrefs: am.prefs } },
      };
      return tuesdayAppearance.computeAppearanceAffinity(viewer, candidate, observedPref);
    }
    return declaredNorm;
  }

  return 0.65;
}

function computeEvolutionComponents(pairEntry, viewerCtx, candidateCtx, moodAnalysisMap) {
  const features = biasRanker.extractCandidateFeatures(pairEntry.forward);
  const behaviorNorm = behaviorPattern.computeBehaviorScore(
    viewerCtx.evolutionCtx?.behaviorPatterns,
    features
  );
  const observedNorm = observedPreference.computeObservedAffinity(
    viewerCtx.evolutionCtx?.observedPreference,
    features
  );
  const confBonus = confidenceBonus(viewerCtx);
  const learningNorm = clamp(
    (behaviorNorm * 0.4 + observedNorm * 0.6),
    0,
    1
  );
  return { behaviorNorm, observedNorm, confBonus, learningNorm };
}

function computeAiMatchScore(pairEntry, viewerCtx, candidateCtx, moodAnalysisMap) {
  const minSig = flags.getMinLearningSignals();
  const signals = viewerCtx.learningSignalCount || 0;
  const coldStart = signals < minSig;
  const evolutionEnabled = flags.isLearningEvolutionEnabled();

  let weights = evolutionEnabled
    ? flags.getEvolutionScoreWeights()
    : flags.getScoreWeights();

  if (coldStart && !evolutionEnabled) {
    weights = { ...weights, rule: 0.70, learning: 0.05, memory: 0.05, vector: 0.05, pattern: 0.05, mood: 0.10 };
  } else if (coldStart && evolutionEnabled) {
    weights = { ...weights, rule: 0.65, learning: 0.08, observed: 0.05, behavior: 0.03, confidenceBonus: 0.02, memory: 0.05, vector: 0.04, pattern: 0.03, mood: 0.05 };
  } else if (signals >= minSig + 3 && !evolutionEnabled) {
    weights = { rule: 0.38, learning: 0.26, memory: 0.16, vector: 0.10, pattern: 0.05, mood: 0.05 };
  } else if (signals >= minSig + 3 && evolutionEnabled) {
    const dynWeight = viewerCtx.evolutionCtx?.learningWeight;
    if (dynWeight && dynWeight > 0.15) {
      weights = {
        ...weights,
        learning: Math.min(0.28, dynWeight),
        observed: Math.min(0.15, dynWeight * 0.5),
      };
    }
  } else if (signals >= minSig && !evolutionEnabled) {
    weights = { rule: 0.42, learning: 0.22, memory: 0.12, vector: 0.10, pattern: 0.06, mood: 0.08 };
  }

  const ruleNorm = clamp((pairEntry.ruleScore || 0) / 100, 0, 1);
  const features = biasRanker.extractCandidateFeatures(pairEntry.forward);
  const learningAff = biasRanker.computeFeatureAffinity(features, viewerCtx.profile);
  let learningNorm = clamp((learningAff + 1) / 2, 0, 1);

  let behaviorNorm = 0.5;
  let observedNorm = 0.5;
  let confBonus = 0.5;
  if (evolutionEnabled && viewerCtx.evolutionCtx) {
    const evo = computeEvolutionComponents(pairEntry, viewerCtx, candidateCtx, moodAnalysisMap);
    behaviorNorm = evo.behaviorNorm;
    observedNorm = evo.observedNorm;
    confBonus = evo.confBonus;
    learningNorm = evo.learningNorm;
  }

  const moodNorm = moodSync(
    moodAnalysisMap?.get(pairEntry.viewerId),
    moodAnalysisMap?.get(pairEntry.candidateId)
  );
  const memNorm = memoryCompatibility(viewerCtx, candidateCtx);
  const vecNorm = vectorSimilarity(viewerCtx, candidateCtx);
  const patNorm = patternMatch(viewerCtx, pairEntry.candidateId);
  const reject = rejectPenalty(viewerCtx, pairEntry.forward, pairEntry.candidateId);
  const appearanceNorm = appearanceMatchNorm(pairEntry, viewerCtx);

  let blended;
  if (evolutionEnabled) {
    blended = (
      (weights.rule || 0.36) * ruleNorm
      + (weights.learning || 0.16) * learningNorm
      + (weights.observed || 0.11) * observedNorm
      + (weights.behavior || 0.07) * behaviorNorm
      + (weights.appearance || 0.06) * appearanceNorm
      + (weights.confidenceBonus || 0.05) * confBonus
      + (weights.mood || 0.07) * moodNorm
      + (weights.memory || 0.06) * memNorm
      + (weights.vector || 0.04) * vecNorm
      + (weights.pattern || 0.04) * patNorm
    );
  } else {
    blended = (
      (weights.rule || 0.42) * ruleNorm
      + (weights.learning || 0.18) * learningNorm
      + (weights.appearance || 0.06) * appearanceNorm
      + (weights.mood || 0.10) * moodNorm
      + (weights.memory || 0.10) * memNorm
      + (weights.vector || 0.09) * vecNorm
      + (weights.pattern || 0.05) * patNorm
    );
  }

  const aiScore = clamp(Math.round((blended - reject) * 100), 0, 100);
  const confidence = clamp(
    coldStart
      ? 0.35 + signals * 0.02 + (evolutionEnabled ? confBonus * 0.05 : 0)
      : 0.45 + signals * 0.05 + (evolutionEnabled ? confBonus * 0.08 : 0),
    0.35,
    0.95
  );

  return {
    aiScore,
    ruleScore: pairEntry.ruleScore,
    confidence,
    breakdown: {
      rule: Math.round(ruleNorm * 100),
      learning: Math.round(learningNorm * 100),
      observed: evolutionEnabled ? Math.round(observedNorm * 100) : undefined,
      behavior: evolutionEnabled ? Math.round(behaviorNorm * 100) : undefined,
      confidenceBonus: evolutionEnabled ? Math.round(confBonus * 100) : undefined,
      appearance: tuesdayAppearance.isAppearanceMatchEnabled()
        ? Math.round(appearanceNorm * 100)
        : undefined,
      appearanceStatus: pairEntry.forward?.appearanceMatch?.status,
      mood: Math.round(moodNorm * 100),
      memory: Math.round(memNorm * 100),
      vector: Math.round(vecNorm * 100),
      pattern: Math.round(patNorm * 100),
      rejectPenalty: Math.round(reject * 100),
      weights,
      coldStart,
      evolutionEnabled,
      weightTier: coldStart ? 'cold' : (signals >= minSig + 3 ? 'warm' : 'learning'),
      learningSignalCount: signals,
    },
    forward: pairEntry.forward,
    reverse: pairEntry.reverse,
    viewerId: pairEntry.viewerId,
    candidateId: pairEntry.candidateId,
    pairKey: pairEntry.pairKey,
  };
}

module.exports = {
  loadMemberContext,
  computeAiMatchScore,
};
