/**
 * Behavior Pattern — 从真实行为学习偏好模式（Layer3）
 * 相信行为，不相信用户填写
 */

const db = require('../../../db');

const TRAIT_PATTERNS = {
  success: {
    high_satisfaction: { code: 'high_satisfaction', label: '高满意度', traits: ['表达欲强', '稳定型', '责任感高'] },
    has_interests: { code: 'has_interests', label: '有吸引点', traits: ['幽默', '表达欲强', '共情力'] },
    continue_interest: { code: 'continue_interest', label: '愿意继续', traits: ['稳定型', '沟通顺畅', '情绪稳定'] },
    arrived: { code: 'arrived', label: '准时到场', traits: ['守时', '重视承诺'] },
  },
  failure: {
    low_satisfaction: { code: 'low_satisfaction', label: '低满意度', traits: ['控制欲', '冷漠', '情绪化'] },
    no_continue: { code: 'no_continue', label: '不愿继续', traits: ['沟通不畅', '价值观差异'] },
    has_concerns: { code: 'has_concerns', label: '有顾虑', traits: ['现实差距', '节奏不合'] },
    no_show: { code: 'no_show', label: '未到场', traits: ['不可靠'] },
    consent_reject: { code: 'consent_reject', label: '意向拒绝', traits: ['不匹配'] },
  },
};

const CONCERN_TRAIT_MAP = {
  control: { code: 'control', label: '控制欲' },
  cold: { code: 'cold', label: '冷漠' },
  emotional: { code: 'emotional', label: '情绪化' },
  communication: { code: 'communication_gap', label: '沟通不畅' },
  values: { code: 'values_gap', label: '价值观差异' },
  pace: { code: 'pace_mismatch', label: '节奏不合' },
  appearance: { code: 'appearance_gap', label: '外貌差距' },
};

function extractTraitsFromFeedback(feedback = {}) {
  const positive = [];
  const negative = [];

  const score = Number(feedback.overall_score ?? feedback.overallScore) || 0;
  const appScore = Number(feedback.score_appearance ?? feedback.scoreAppearance) || 0;
  const continueInterest = feedback.continue_interest ?? feedback.continueInterest;

  if (score >= 4) {
    positive.push(...TRAIT_PATTERNS.success.high_satisfaction.traits);
  } else if (score <= 2) {
    negative.push(...TRAIT_PATTERNS.failure.low_satisfaction.traits);
  }

  if (appScore >= 4) {
    positive.push('眼缘契合', '形象吸引');
  } else if (appScore <= 2) {
    negative.push('外貌差距', '眼缘不足');
  }

  if (continueInterest === true) {
    positive.push(...TRAIT_PATTERNS.success.continue_interest.traits);
  } else if (continueInterest === false) {
    negative.push(...TRAIT_PATTERNS.failure.no_continue.traits);
  }

  const interested = feedback.interested_points || feedback.interestedPoints || '';
  const concerns = feedback.concern_points || feedback.concernPoints || '';

  if (interested) {
    positive.push('表达欲强', '共情力');
    const text = String(interested).toLowerCase();
    if (text.includes('幽默') || text.includes('有趣')) positive.push('幽默');
    if (text.includes('稳定') || text.includes('靠谱')) positive.push('稳定型');
    if (text.includes('责任')) positive.push('责任感高');
  }

  if (concerns) {
    const text = String(concerns).toLowerCase();
    if (text.includes('控制')) negative.push('控制欲');
    if (text.includes('冷') || text.includes('淡')) negative.push('冷漠');
    if (text.includes('情绪')) negative.push('情绪化');
    if (text.includes('沟通')) negative.push('沟通不畅');
    if (text.includes('价值')) negative.push('价值观差异');
    if (text.includes('节奏') || text.includes('快') || text.includes('慢')) negative.push('节奏不合');
  }

  const arrival = feedback.arrival_status || feedback.arrivalStatus;
  if (arrival === 'arrived' || arrival === 'on_time') {
    positive.push('守时');
  } else if (arrival === 'no_show') {
    negative.push('不可靠');
  }

  return {
    positive: [...new Set(positive)],
    negative: [...new Set(negative)],
  };
}

async function upsertPattern(memberId, kind, traitCode, traitLabel, weightDelta = 1, evidence = {}) {
  const id = String(memberId || '').trim();
  await db.upsertTuesdayV3BehaviorPattern(id, {
    patternKind: kind,
    traitCode,
    traitLabel,
    weightDelta,
    source: evidence.source || 'feedback',
    evidence,
  });
}

async function learnFromFeedback(memberId, feedback = {}, ctx = {}) {
  const id = String(memberId || '').trim();
  if (!id) return { ok: false };

  const { positive, negative } = extractTraitsFromFeedback(feedback);
  const evidence = {
    source: 'feedback',
    weekKey: ctx.weekKey || '',
    partnerId: ctx.partnerId || '',
    score: feedback.overall_score ?? feedback.overallScore,
    scoreAppearance: feedback.score_appearance ?? feedback.scoreAppearance,
    partnerAppearanceType: ctx.partnerAppearanceType || '',
  };

  if (ctx.partnerAppearanceType) {
    const typeCode = String(ctx.partnerAppearanceType).replace(/\s/g, '_').toLowerCase();
    const appScore = Number(feedback.score_appearance ?? feedback.scoreAppearance) || 0;
    const rejected = (feedback.reject_reasons || feedback.rejectReasons || [])
      .some((r) => String(r).includes('appearance'));
    if (appScore >= 4 || (feedback.continue_interest === true && appScore >= 3)) {
      await upsertPattern(id, 'positive', typeCode, ctx.partnerAppearanceType, 1.4, evidence);
    } else if (appScore <= 2 || rejected) {
      await upsertPattern(id, 'negative', typeCode, ctx.partnerAppearanceType, 1.4, evidence);
    }
  }

  for (const trait of positive) {
    const code = trait.replace(/\s/g, '_').toLowerCase();
    await upsertPattern(id, 'positive', code, trait, 1.2, evidence);
  }

  for (const trait of negative) {
    const code = trait.replace(/\s/g, '_').toLowerCase();
    await upsertPattern(id, 'negative', code, trait, 1.2, evidence);
  }

  const patterns = await db.listTuesdayV3BehaviorPatterns(id, null, 50);
  return {
    ok: true,
    memberId: id,
    positiveLearned: positive,
    negativeLearned: negative,
    patternCount: patterns.length,
  };
}

async function learnFromConsent(memberId, decision, partnerId, weekKey) {
  const id = String(memberId || '').trim();
  if (!id || decision !== 'reject') return { ok: true, skipped: true };

  await upsertPattern(id, 'negative', 'consent_reject', '意向阶段拒绝', 1, {
    source: 'consent',
    partnerId,
    weekKey,
  });

  return { ok: true, memberId: id, learned: ['consent_reject'] };
}

async function getBehaviorSummary(memberId) {
  const id = String(memberId || '').trim();
  const patterns = await db.listTuesdayV3BehaviorPatterns(id, null, 100);

  const positive = patterns
    .filter((p) => p.pattern_kind === 'positive' || p.patternKind === 'positive')
    .sort((a, b) => (b.weight || 0) - (a.weight || 0));

  const negative = patterns
    .filter((p) => p.pattern_kind === 'negative' || p.patternKind === 'negative')
    .sort((a, b) => (b.weight || 0) - (a.weight || 0));

  return {
    memberId: id,
    positivePatterns: positive.slice(0, 15),
    negativePatterns: negative.slice(0, 15),
    totalSignals: patterns.reduce((s, p) => s + (p.signal_count || p.signalCount || 1), 0),
  };
}

function computeBehaviorScore(viewerPatterns, candidateFeatures = {}) {
  const positives = (viewerPatterns || []).filter(
    (p) => (p.pattern_kind || p.patternKind) === 'positive'
  );
  const negatives = (viewerPatterns || []).filter(
    (p) => (p.pattern_kind || p.patternKind) === 'negative'
  );

  if (!positives.length && !negatives.length) return 0.5;

  let score = 0.5;
  for (const p of positives) {
    const w = (Number(p.weight) || 1) * (Number(p.signal_count || p.signalCount) || 1);
    score += 0.02 * Math.min(w, 5);
  }
  for (const p of negatives) {
    const w = (Number(p.weight) || 1) * (Number(p.signal_count || p.signalCount) || 1);
    score -= 0.025 * Math.min(w, 5);
  }

  if (candidateFeatures.initiative > 0.7) score += 0.03;
  if (candidateFeatures.emotionalSync > 0.7) score += 0.03;
  if (candidateFeatures.values > 0.7) score += 0.02;

  return Math.max(0, Math.min(1, score));
}

module.exports = {
  learnFromFeedback,
  learnFromConsent,
  getBehaviorSummary,
  computeBehaviorScore,
  extractTraitsFromFeedback,
};
