/**
 * Match Decision Copilot — 证据打包（无 LLM）
 */

const crypto = require('crypto');

const DIMENSION_DEFS = [
  { key: 'profile_fit', label: '基础画像契合', fields: ['profile', 'partnerPrefs'] },
  { key: 'lifestyle', label: '生活方式', fields: ['lifestyle', 'interests'] },
  { key: 'money_values', label: '消费观', fields: ['moneyStyle', 'income'] },
  { key: 'marriage_goal', label: '婚姻目标', fields: ['seekingType', 'marriagePlan'] },
  { key: 'communication', label: '沟通方式', fields: ['personality', 'loveLanguage'] },
  { key: 'emotional_stability', label: '情绪稳定性', fields: ['assessment', 'conflictStyle'] },
  { key: 'growth_stage', label: '成长阶段', fields: ['career', 'age'] },
  { key: 'family_values', label: '家庭观念', fields: ['familyBoundary', 'wantChildren'] },
  { key: 'social_pattern', label: '社交模式', fields: ['lifestyle', 'softTags'] },
  { key: 'future_plan', label: '未来规划', fields: ['marriagePlan', 'career'] },
];

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function pushEvidence(list, source, text, weight = 0.7) {
  const t = String(text || '').trim();
  if (!t) return;
  list.push({
    id: `E${String(list.length + 1).padStart(3, '0')}`,
    source,
    text: t.slice(0, 220),
    weight: clamp(Number(weight) || 0.7, 0.1, 1),
  });
}

function buildMemberEvidenceSnippets(member) {
  const p = member?.profile || {};
  const m = member?.match || {};
  const v = member?.values || {};
  const pp = m.partnerPrefs || {};
  return {
    seekingType: m.seekingType || '',
    marriagePlan: m.marriagePlan || '',
    wantChildren: m.wantChildren || '',
    city: p.city || '',
    education: p.education || '',
    income: p.income || '',
    occupation: p.occupation || '',
    industry: p.industry || '',
    appearanceType: p.appearanceType || '',
    sleepSchedule: p.sleepSchedule || '',
    dietHabit: p.dietHabit || '',
    fitnessHabit: p.fitnessHabit || '',
    petAttitude: p.petAttitude || '',
    socialHabit: p.socialHabit || '',
    moneyStyle: v.moneyStyle || '',
    loveLanguage: v.loveLanguage || '',
    conflictStyle: v.conflictStyle || '',
    familyBoundary: v.familyBoundary || '',
    personalityDesc: v.personalityDesc || '',
    hobbies: v.hobbies || '',
    ageRange: pp.ageMin != null ? `${pp.ageMin}-${pp.ageMax}` : '',
    educationMin: pp.educationMin || '',
    incomeMin: pp.incomeMin || '',
  };
}

function buildEvidenceBundle(seeker, candidate, scored) {
  const bundle = [];
  const analysis = scored.marriageAnalysis || {};
  const ms = scored.matchSuggestion || {};
  const bd = scored.breakdown || {};
  const seekerSnip = buildMemberEvidenceSnippets(seeker);
  const candSnip = buildMemberEvidenceSnippets(candidate);

  pushEvidence(bundle, 'rule.score', `规则匹配分 ${scored.score}（锁定，不参与 AI 改写）`, 1);
  if (ms.recommendationLevel) {
    pushEvidence(bundle, 'rule.recommendationLevel', ms.recommendationLevel, 0.9);
  }
  if (analysis.summary) pushEvidence(bundle, 'marriage.summary', analysis.summary, 0.85);

  if (seekerSnip.seekingType && candSnip.seekingType) {
    pushEvidence(
      bundle,
      'profile.seekingType',
      `甲方「${seekerSnip.seekingType}」/ 乙方「${candSnip.seekingType}」`,
      seekerSnip.seekingType === candSnip.seekingType ? 0.9 : 0.5
    );
  }
  if (seekerSnip.city && candSnip.city) {
    pushEvidence(bundle, 'profile.city', `同城 ${seekerSnip.city === candSnip.city ? '是' : `否（${seekerSnip.city} vs ${candSnip.city}）`}`, 0.8);
  }
  if (bd.prefsScore != null) {
    pushEvidence(bundle, 'score.prefs', `双向择偶 ${bd.prefsScore} 分`, 0.85);
  }
  if (bd.assessmentScore != null) {
    pushEvidence(bundle, 'score.assessment', `测评契合 ${bd.assessmentScore} 分`, 0.85);
  }
  if (bd.valuesScore != null) {
    pushEvidence(bundle, 'score.values', `三观契合 ${bd.valuesScore} 分`, 0.85);
  }

  for (const d of (analysis.valuesDimensions || []).slice(0, 4)) {
    if (d.conclusion) {
      pushEvidence(bundle, `values.${d.label || d.key}`, `${d.label || ''} ${d.score || ''}分：${d.conclusion}`, 0.75);
    }
  }

  for (const r of (analysis.risks || []).slice(0, 4)) {
    pushEvidence(
      bundle,
      `risk.${r.dimension || 'general'}`,
      `${r.level || ''}风险·${r.dimension || ''}：${r.manifestation || ''}`,
      0.8
    );
  }

  for (const w of (ms.whyRecommended || []).slice(0, 5)) {
    pushEvidence(bundle, 'match.whyRecommended', w, 0.7);
  }

  return bundle;
}

function detectDataGaps(seeker, candidate) {
  const gaps = [];
  const check = (field, label, pick, impact = 'medium') => {
    const a = pick(seeker);
    const b = pick(candidate);
    if (!a && !b) {
      gaps.push({
        field,
        label,
        impact,
        accuracyGain: impact === 'high' ? '+12%' : '+6%',
        howToCollect: `引导双方补全「${label}」或在面谈时确认`,
      });
    }
  };
  check('moneyStyle', '消费观/金钱安排', (m) => m?.values?.moneyStyle, 'high');
  check('wantChildren', '婚育意愿', (m) => m?.match?.wantChildren, 'high');
  check('familyBoundary', '家庭边界', (m) => m?.values?.familyBoundary, 'medium');
  check('marriagePlan', '婚姻推进节奏', (m) => m?.match?.marriagePlan, 'medium');
  return gaps.slice(0, 5);
}

function buildInputHash(seeker, candidate, scored) {
  const payload = {
    seekerId: seeker.memberId,
    candidateId: candidate.memberId,
    score: scored.score,
    hardPass: scored.breakdown?.hardPass,
    prefs: scored.breakdown?.prefsScore,
    assess: scored.breakdown?.assessmentScore,
    values: scored.breakdown?.valuesScore,
    seekerUpdated: seeker.meta?.updatedAt || seeker.registeredAt,
    candidateUpdated: candidate.meta?.updatedAt || candidate.registeredAt,
  };
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 24);
}

function scoreToLevel(score) {
  if (score >= 80) return 'high';
  if (score >= 65) return 'medium';
  return 'low';
}

function buildReasonBreakdown(seeker, candidate, scored, evidenceBundle) {
  const bd = scored.breakdown || {};
  const analysis = scored.marriageAnalysis || {};
  const dimScores = {
    profile_fit: bd.prefsScore ?? bd.hardScore,
    lifestyle: bd.lifestyleScore ?? bd.interestScore,
    money_values: analysis.valuesScore,
    marriage_goal: bd.relationshipGoalScore,
    communication: bd.personalityScore,
    emotional_stability: bd.assessmentScore,
    growth_stage: bd.assessmentScore,
    family_values: bd.valuesScore,
    social_pattern: bd.softTagScore,
    future_plan: bd.relationshipGoalScore,
  };

  return DIMENSION_DEFS.map((def) => {
    const raw = dimScores[def.key];
    if (raw == null) {
      return {
        dimension: def.key,
        label: def.label,
        score: null,
        level: 'insufficient_data',
        reason: '资料不足，建议红娘面谈确认',
        evidence: evidenceBundle.filter((e) => e.source.includes(def.key.split('_')[0])).slice(0, 2),
      };
    }
    const score = clamp(Math.round(raw), 0, 100);
    const related = evidenceBundle.filter((e) =>
      e.source.includes('score') || e.source.includes('values') || e.source.includes('profile')
    ).slice(0, 2);
    return {
      dimension: def.key,
      label: def.label,
      score,
      level: scoreToLevel(score),
      reason: score >= 75 ? `${def.label}表现良好` : score >= 60 ? `${def.label}可磨合` : `${def.label}需重点确认`,
      evidence: related,
    };
  });
}

module.exports = {
  DIMENSION_DEFS,
  buildEvidenceBundle,
  buildInputHash,
  detectDataGaps,
  buildReasonBreakdown,
};
