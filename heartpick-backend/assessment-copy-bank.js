/**
 * 测评报告文案组合 · 从 assessment-copy 大文案池按种子选取，保证每位用户组合不同
 */
const {
  VALUES_OPENERS,
  VALUES_CLOSERS,
  VALUES_MONEY_SCENES,
  VALUES_FAMILY_SCENES,
  VALUES_CAREER_SCENES,
  HOPE_OPENERS,
  HOPE_CLOSERS,
  HOPE_FRAGMENTS,
  LOVE_STYLE_SCENES,
  LOVE_RESPONSIBILITY,
  SOCIAL_ENERGY_SCENES,
  SOCIAL_STATE_SCENES,
  ATTRACTION_SCENES,
  ATTRACTION_TYPE_LABELS,
  INTERACTION_SCENES,
  INTERACTION_OPENERS,
  GROWTH_SCENES,
  GROWTH_OPENERS,
  validateAllPools,
} = require('./assessment-copy');

function hashSeed(answers, dimensions) {
  let h = 5381;
  if (answers && typeof answers === 'object') {
    const keys = Object.keys(answers).sort();
    for (const k of keys) {
      const v = answers[k];
      if (v == null || v === '') continue;
      h = ((h << 5) + h) ^ (String(v).charCodeAt(0) + k.length * 7);
      h = ((h << 5) + h) ^ (parseInt(v, 10) || 0);
    }
  }
  if (dimensions) {
    for (const k of ['extraversion', 'emotionalStability', 'savings', 'familyPriority', 'activeCommunication', 'agreeableness']) {
      const v = dimensions[k];
      if (v != null && Number.isFinite(v)) h = ((h << 5) + h) ^ Math.round(v * 137);
    }
  }
  return Math.abs(h) || 1;
}

function pick(pool, seed, salt = 0) {
  if (!pool?.length) return '';
  return pool[(seed + salt * 7919) % pool.length];
}

function pickMany(pool, seed, count, saltBase = 0) {
  if (!pool?.length) return [];
  const out = [];
  const used = new Set();
  for (let i = 0; i < count + pool.length && used.size < count && used.size < pool.length; i++) {
    const idx = (seed + saltBase + i * 9973) % pool.length;
    if (used.has(idx)) continue;
    used.add(idx);
    out.push(pool[idx]);
  }
  return out;
}

function joinParagraph(parts) {
  return parts.filter(Boolean).map((p) => String(p).trim()).join('').replace(/\s+/g, '');
}

function ensurePeriod(text) {
  const t = String(text || '').trim();
  if (!t) return '';
  if (/[。！？]$/.test(t)) return t;
  if (isContinuationEnd(t)) return t;
  return `${t}。`;
}

const { polishPunctuation, isContinuationEnd } = require('./assessment-copy/pool-polish');

function composeSummary(parts) {
  return polishPunctuation(joinParagraph(parts));
}

function joinOpenerWithSentences(opener, sentences) {
  return composeSummary([opener, ...sentences.map(ensurePeriod)]);
}

function isHigh(score) { return score != null && score >= 4; }
function isLow(score) { return score != null && score <= 2.5; }

function avgDim(dimensions, keys) {
  const vals = keys.map((k) => dimensions[k]).filter((v) => v != null && Number.isFinite(v));
  if (!vals.length) return null;
  return vals.reduce((s, n) => s + n, 0) / vals.length;
}

function resolveMoneyKey(dimensions) {
  const savings = avgDim(dimensions, ['savings']);
  const spending = dimensions.spending;
  if (isHigh(savings) && (spending == null || spending <= 3)) return 'saver';
  if (isHigh(spending)) return 'spender';
  return 'balanced';
}

function resolveFamilyKey(dimensions) {
  const modern = isLow(dimensions.cohabitAcceptance) && isLow(dimensions.elderInterferenceAccept);
  const traditional = isHigh(dimensions.traditionalFilial) && isHigh(dimensions.traditionalMarriage);
  if (traditional && !modern) return 'traditional';
  if (modern && !traditional) return 'modern';
  return 'open';
}

function resolveCareerKey(dimensions) {
  const career = avgDim(dimensions, ['careerPriority', 'wealthAchievement']);
  const family = avgDim(dimensions, ['familyPriority', 'familyHelp']);
  const life = avgDim(dimensions, ['lifePriority', 'stabilityAchievement']);
  if (isHigh(career) && (family == null || family <= 3)) return 'career';
  if (isHigh(family) && (career == null || career <= 3)) return 'family';
  if (isHigh(life)) return 'life';
  return 'balance';
}

function composeMateValues(dimensions, answers) {
  const seed = hashSeed(answers, dimensions);
  const moneyKey = resolveMoneyKey(dimensions);
  const familyKey = resolveFamilyKey(dimensions);
  const careerKey = resolveCareerKey(dimensions);

  const scenePool = [
    ...VALUES_MONEY_SCENES[moneyKey],
    ...VALUES_FAMILY_SCENES[familyKey],
    ...VALUES_CAREER_SCENES[careerKey],
  ];
  const scenes = pickMany(scenePool, seed, 4, 1);
  const opener = pick(VALUES_OPENERS, seed, 0);
  const bridge = pick(VALUES_CLOSERS, seed, 2);
  const closer = pick(VALUES_CLOSERS, seed, 99);

  const summary = composeSummary([
    `${opener}会在意「日子怎么过」的人。`,
    ...scenes.map(ensurePeriod),
    bridge,
    closer,
  ]);

  return {
    key: 'mateValues',
    title: '你的生活读解',
    subtitle: '从日常选择里读出的个人三观',
    summary,
    sections: [],
  };
}

function buildHopeSignals(dimensions) {
  const signals = [];
  const stable = dimensions.emotionalStability;
  const anxious = dimensions.anxiousAttachment;
  const active = dimensions.activeCommunication;
  const agree = dimensions.agreeableness;

  if (isLow(stable) || isHigh(anxious)) signals.push('releaseEmotion', 'talkToFriends');
  if (isHigh(avgDim(dimensions, ['careerPriority', 'wealthAchievement'])) || isLow(avgDim(dimensions, ['lifePriority']))) {
    signals.push('enjoyPresent');
  }
  if (isLow(active) || isHigh(anxious)) signals.push('speakUp');
  if (isHigh(dimensions.privacyLeakIntolerance) || isHigh(dimensions.brokenPromiseIntolerance)
    || isHigh(dimensions.coldViolenceIntolerance)) signals.push('setBoundary');
  if (isHigh(dimensions.freedomNeed) || isHigh(dimensions.overCareIntolerance)) signals.push('giveSpace');
  if (isHigh(anxious) || isLow(dimensions.secureAttachment)) signals.push('slowDown');
  if (isHigh(agree) && isLow(stable)) signals.push('stayReal');
  if (isHigh(dimensions.decisionDependencyIntolerance) || isHigh(dimensions.underResponsibilityIntolerance)) {
    signals.push('trustSelf');
  }
  if (!signals.length) signals.push('enjoyPresent', 'stayReal', 'talkToFriends');
  return [...new Set(signals)].slice(0, 5);
}

function composeHopeForYou(dimensions, answers) {
  const seed = hashSeed(answers, dimensions);
  const signals = buildHopeSignals(dimensions);
  const opener = pick(HOPE_OPENERS, seed, 5);
  const frags = [];
  signals.forEach((sig, i) => {
    const frag = pick(HOPE_FRAGMENTS[sig], seed, 10 + i * 3);
    if (frag) frags.push(frag);
  });
  const body = frags.length ? `${opener}${frags.join('，')}` : opener;
  const closer = pick(HOPE_CLOSERS, seed, 20);
  return polishPunctuation(`${body}。${closer}`);
}

function composeLoveStyle(dimensions, answers, attachment, conflict, responsibility) {
  const seed = hashSeed(answers, dimensions);
  let sceneKey = 'mixed';
  if (attachment.includes('安全') && conflict === '主动沟通型') sceneKey = 'secure_active';
  else if (attachment.includes('安全')) sceneKey = 'secure_calm';
  else if (attachment.includes('焦虑')) sceneKey = 'anxious';
  else if (attachment.includes('回避')) sceneKey = 'avoidant';

  const respKey = responsibility === '付出型' ? '付出型'
    : responsibility === '依赖型' ? '依赖型' : '平等型';
  const scenes = pickMany(LOVE_STYLE_SCENES[sceneKey], seed, 3, 30);
  const respText = pick(LOVE_RESPONSIBILITY[respKey], seed, 35);

  const attachmentTip = attachment.includes('焦虑')
    ? pick(LOVE_STYLE_SCENES.anxious, seed, 40)
    : attachment.includes('回避')
      ? pick(LOVE_STYLE_SCENES.avoidant, seed, 41)
      : pick(LOVE_STYLE_SCENES.secure_active, seed, 42);

  const summary = composeSummary([
    ...scenes.map(ensurePeriod),
    ensurePeriod(respText),
    ensurePeriod(attachmentTip),
  ]);

  return {
    key: 'loveStyle',
    title: '靠近方式',
    subtitle: '你怎么走进一段关系',
    summary,
    items: [],
    attachment,
    conflictStyle: conflict,
    responsibilityMode: responsibility,
  };
}

function composeSocialEnergy(dimensions, answers, ext, levelFn) {
  const seed = hashSeed(answers, dimensions);
  const key = isHigh(ext) ? 'high' : isLow(ext) ? 'low' : 'mid';
  const scenes = pickMany(SOCIAL_ENERGY_SCENES[key], seed, 3, 40);
  return {
    key: 'socialEnergy',
    title: '社交能量',
    subtitle: '你的相处电量',
    summary: composeSummary(scenes.map(ensurePeriod)),
    score: ext,
    level: levelFn(ext),
  };
}

function composeSocialState(dimensions, answers) {
  const seed = hashSeed(answers, dimensions);
  const agree = dimensions.agreeableness;
  const cons = dimensions.conscientiousness;
  const parts = [];

  if (isHigh(agree)) parts.push(...pickMany(SOCIAL_STATE_SCENES.empath, seed, 2, 50));
  else if (isLow(agree)) parts.push(...pickMany(SOCIAL_STATE_SCENES.rational, seed, 2, 51));
  else parts.push(...pickMany(SOCIAL_STATE_SCENES.mid_empath, seed, 2, 52));

  if (isHigh(cons)) parts.push(...pickMany(SOCIAL_STATE_SCENES.reliable, seed, 2, 53));
  else if (isLow(cons)) parts.push(...pickMany(SOCIAL_STATE_SCENES.free, seed, 2, 54));
  else parts.push(...pickMany(SOCIAL_STATE_SCENES.mid_reliable, seed, 2, 55));

  return {
    key: 'socialState',
    title: '社交里的你',
    subtitle: '朋友眼中的侧面',
    summary: composeSummary(parts.map(ensurePeriod)),
  };
}

function composeAttraction(dimensions, answers) {
  const seed = hashSeed(answers, dimensions);
  const stable = dimensions.emotionalStability;
  const agree = dimensions.agreeableness;
  const cons = dimensions.conscientiousness;
  const boundary = avgDim(dimensions, ['parentingBoundary', 'freedomNeed']);
  const picks = [];
  if (isHigh(stable)) picks.push('stable');
  if (isHigh(agree)) picks.push('warm');
  if (isHigh(cons)) picks.push('reliable');
  if (isHigh(boundary)) picks.push('independent');
  if (!picks.length) picks.push('general');

  const scenePool = picks.flatMap((k) => ATTRACTION_SCENES[k] || []);
  const scenes = pickMany(scenePool, seed, 3, 60);
  const typeLabel = pick(ATTRACTION_TYPE_LABELS, seed, 65);

  return {
    key: 'attraction',
    title: '同频吸引力',
    subtitle: '别人容易感受到的你',
    summary: typeLabel,
    items: [],
    traits: scenes,
    narrative: composeSummary([
      ensurePeriod(typeLabel),
      ...scenes.map(ensurePeriod),
    ]),
  };
}

function composeInteractionAdvice(dimensions, answers, attachment) {
  const seed = hashSeed(answers, dimensions);
  const ext = dimensions.extraversion;
  const tips = [...INTERACTION_SCENES.general];
  if (isHigh(ext)) tips.push(...INTERACTION_SCENES.extrovert_tip);
  else if (isLow(ext)) tips.push(...INTERACTION_SCENES.introvert_tip);
  if (attachment.includes('焦虑')) tips.push(...INTERACTION_SCENES.anxious_tip);
  if (attachment.includes('回避')) tips.push(...INTERACTION_SCENES.avoidant_tip);
  tips.push(...INTERACTION_SCENES.boundary_tip);

  const chosen = pickMany(tips, seed, 3, 70);
  const opener = pick(INTERACTION_OPENERS, seed, 75);
  const summary = joinOpenerWithSentences(opener, chosen);

  return {
    key: 'interactionAdvice',
    title: '相处小贴士',
    subtitle: '同频相处的小画面',
    summary,
    tips: [],
  };
}

function composeGrowthAreas(dimensions, answers) {
  const seed = hashSeed(answers, dimensions);
  const stable = dimensions.emotionalStability;
  const anxious = dimensions.anxiousAttachment;
  const cons = dimensions.conscientiousness;
  const active = dimensions.activeCommunication;
  const giving = avgDim(dimensions, ['interpersonalGiving', 'familyHelp']);

  const pool = [];
  if (isLow(stable) || isHigh(anxious)) pool.push(...GROWTH_SCENES.emotion);
  if (isHigh(giving) && isLow(dimensions.parentingBoundary)) pool.push(...GROWTH_SCENES.boundary);
  if (isLow(cons)) pool.push(...GROWTH_SCENES.plan);
  if (isLow(active)) pool.push(...GROWTH_SCENES.express);
  if (!pool.length) pool.push(...GROWTH_SCENES.balanced);

  const chosen = pickMany(pool, seed, 3, 80);
  const opener = pick(GROWTH_OPENERS, seed, 85);
  const summary = joinOpenerWithSentences(opener, chosen);

  return {
    key: 'growthAreas',
    title: '可升级点',
    subtitle: '送自己的一小步',
    summary,
    tips: [],
  };
}

function composeEmotionalBottomLine(dimensions, answers) {
  return {
    key: 'emotionalBottomLine',
    title: '希望你能',
    subtitle: '基于你的作答',
    summary: composeHopeForYou(dimensions, answers),
    items: [],
  };
}

module.exports = {
  hashSeed,
  composeMateValues,
  composeEmotionalBottomLine,
  composeLoveStyle,
  composeSocialEnergy,
  composeSocialState,
  composeAttraction,
  composeInteractionAdvice,
  composeGrowthAreas,
  validateCopyPools: () => validateAllPools(require('./assessment-copy')),
};
