/**
 * 服务优先级规则引擎 — 基于现有会员资料，不调用 AI
 */

const RULES = require('./rules.config');
const partnerMatching = require('../partner-matching');
const semantic = require('../partner-semantic');
const { profileCompleteness } = require('../member-manage');

const EDUCATION_RANK = semantic.EDUCATION_RANK;
const INCOME_RANK = semantic.INCOME_RANK;

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function normText(val) {
  return String(val || '').trim();
}

function joinText(...parts) {
  return parts.map(normText).filter(Boolean).join(' ');
}

function scoreFromKeywords(text, rules, cap) {
  const s = normText(text);
  if (!s) return 0;
  let total = 0;
  for (const rule of rules || []) {
    if (rule.re.test(s)) total += rule.score;
  }
  return Math.min(cap, total);
}

function starsFromScore(totalScore) {
  const n = clamp(Math.round(totalScore), 0, RULES.totalMax);
  for (const tier of RULES.starThresholds) {
    if (n >= tier.min) {
      return {
        starCount: tier.stars,
        starsLabel: '⭐'.repeat(tier.stars),
      };
    }
  }
  return { starCount: 1, starsLabel: '⭐' };
}

function scoreMarriageIntent(member) {
  const max = RULES.weights.marriageIntent;
  const cfg = RULES.marriageIntent;
  const match = member.match || {};
  const values = member.values || {};

  const seeking = normText(match.seekingType);
  const seekingScore = cfg.seekingTypeScores[seeking] ?? cfg.seekingTypeDefault;

  const planText = normText(match.marriagePlan);
  const planScore = scoreFromKeywords(planText, cfg.urgencyKeywords, cfg.marriagePlanMax);

  const descText = joinText(
    values.personalityDesc,
    values.feelsLovedDesc,
    values.idealRelationship,
    values.relationshipInsight,
    values.sincerityStyle,
  );
  const descScore = scoreFromKeywords(descText, cfg.urgencyKeywords, cfg.descMax);

  const raw = seekingScore + planScore + descScore;
  const score = clamp(Math.round(raw), 0, max);
  return {
    key: 'marriageIntent',
    label: '婚恋意愿',
    score,
    max,
    details: [
      { key: 'seekingType', label: '寻找类型', score: seekingScore, max: cfg.seekingTypeMax || 14 },
      { key: 'marriagePlan', label: '婚姻计划', score: planScore, max: cfg.marriagePlanMax },
      { key: 'descIntent', label: '自述意向', score: descScore, max: cfg.descMax },
    ],
  };
}

function scoreClientValue(member) {
  const max = RULES.weights.clientValue;
  const cfg = RULES.clientValue;
  const p = member.profile || {};

  const incomeRank = rankIncome(p.income);
  const incomeScore = incomeRank > 0 ? (cfg.incomeByRank[incomeRank] || 0) : 0;

  const housing = normText(p.housing);
  let housingScore = 0;
  for (const [key, pts] of Object.entries(cfg.housingScores || {})) {
    if (housing.includes(key)) {
      housingScore = Math.max(housingScore, pts);
    }
  }
  housingScore = clamp(housingScore, 0, cfg.housingMax);

  const car = normText(p.car);
  const carScore = /有/u.test(car) && !/无|没有/u.test(car)
    ? cfg.carHas
    : 0;

  const eduRank = rankEducation(p.education);
  const educationScore = eduRank > 0
    ? clamp(cfg.educationByRank[eduRank] || 0, 0, cfg.educationMax)
    : 0;

  const details = [
    { key: 'income', label: '年收入', score: incomeScore, max: cfg.incomeMax },
    { key: 'housing', label: '住房', score: housingScore, max: cfg.housingMax },
    { key: 'car', label: '车辆', score: carScore, max: cfg.carMax },
    { key: 'education', label: '学历', score: educationScore, max: cfg.educationMax },
  ];
  const score = clamp(Math.round(details.reduce((s, d) => s + d.score, 0)), 0, max);
  return {
    key: 'clientValue',
    label: '客户价值',
    score,
    max,
    details,
  };
}

function parseIntSafe(v) {
  const n = parseInt(String(v ?? '').replace(/[^\d-]/g, ''), 10);
  return Number.isFinite(n) ? n : null;
}

function isOpenPref(val) {
  const p = normText(val);
  if (!p) return true;
  return /^(不限|皆可|均可|都可以|无所谓|没要求|无要求|随意|随便|看情况|随缘)/u.test(p);
}

function scoreAgeRange(member) {
  const subMax = RULES.serviceSuccess.subMax;
  const cfg = RULES.serviceSuccess.ageRange;
  const age = partnerMatching.getAge(member);
  const pp = member.match?.partnerPrefs || {};
  const min = parseIntSafe(pp.ageMin);
  const max = parseIntSafe(pp.ageMax);
  if (age == null) return subMax * 0.35;
  if (min == null && max == null) return subMax * 0.55;
  const lo = min ?? max;
  const hi = max ?? min;
  if (lo == null || hi == null) return subMax * 0.5;
  const width = Math.abs(hi - lo);
  const mid = (lo + hi) / 2;
  const offset = Math.abs(mid - age);
  let score = subMax;
  if (width > cfg.acceptableWidthMax) score -= 2;
  else if (width > cfg.idealWidthMax) score -= 1;
  if (offset > cfg.selfOffsetAcceptable) score -= 2.5;
  else if (offset > cfg.selfOffsetIdeal) score -= 1;
  if (age < lo - 3 || age > hi + 3) score -= 1.5;
  return clamp(Math.round(score * 10) / 10, 0, subMax);
}

function scoreLongDistance(member) {
  const subMax = RULES.serviceSuccess.subMax;
  const match = member.match || {};
  const pp = member.match?.partnerPrefs || {};
  const accept = normText(match.acceptLongDistance);
  const cityPref = normText(pp.cityPreference);
  const cities = Array.isArray(pp.preferredCities) ? pp.preferredCities : [];
  const memberCity = normText(member.profile?.city);
  if (!accept) return subMax * 0.5;
  if (accept === '接受') return subMax;
  if (accept === '看情况') return subMax * 0.85;
  if (accept === '不接受') {
    if (isOpenPref(cityPref) && !cities.length) return subMax * 0.75;
    if (memberCity && (cityPref.includes(memberCity) || cities.some((c) => normText(c) === memberCity))) {
      return subMax;
    }
    return subMax * 0.35;
  }
  return subMax * 0.6;
}

function scoreChildrenPref(member) {
  const subMax = RULES.serviceSuccess.subMax;
  const want = normText(member.match?.wantChildren);
  const accept = normText(member.match?.partnerPrefs?.acceptPartnerChildren);
  if (!want && !accept) return subMax * 0.5;
  if (isOpenPref(accept)) return subMax;
  const wantChild = /要|希望|想|愿意|可以/u.test(want) && !/不要|不/u.test(want);
  const acceptChild = /接受|可以|有也行|不介意/u.test(accept);
  const rejectChild = /不接受|不要|无/u.test(accept);
  if (wantChild && acceptChild) return subMax;
  if (!wantChild && rejectChild) return subMax;
  if (wantChild && rejectChild) return subMax * 0.25;
  if (!wantChild && acceptChild) return subMax * 0.7;
  return subMax * 0.55;
}

function scoreMaritalPref(member) {
  const subMax = RULES.serviceSuccess.subMax;
  const marital = normText(member.profile?.marital);
  const accept = normText(member.match?.partnerPrefs?.acceptMarital);
  if (!marital) return subMax * 0.5;
  if (isOpenPref(accept)) return subMax;
  if (marital === '未婚' && /未婚/u.test(accept)) return subMax;
  if (marital === '离异' && /离异|均可|不限/u.test(accept)) return subMax;
  if (marital === '丧偶' && /丧偶|均可|不限/u.test(accept)) return subMax;
  if (marital === '离异' && /仅.*未婚|只要未婚/u.test(accept)) return subMax * 0.2;
  return subMax * 0.55;
}

function scoreAppearancePref(member) {
  const subMax = RULES.serviceSuccess.subMax;
  const pp = member.match?.partnerPrefs || {};
  const prefs = Array.isArray(pp.appearanceTypePrefs) ? pp.appearanceTypePrefs : [];
  const selfType = normText(member.profile?.appearanceType);
  if (!prefs.length) return subMax;
  if (prefs.length >= 4) return subMax * 0.45;
  if (selfType && prefs.some((p) => normText(p) === selfType || normText(p).includes(selfType))) {
    return subMax;
  }
  if (prefs.length <= 2) return subMax * 0.75;
  return subMax * 0.55;
}

function rankEducation(val) {
  const key = semantic.normalizeEducation(val);
  return EDUCATION_RANK[key] || 0;
}

function rankIncome(val) {
  const key = semantic.normalizeIncome(val);
  return INCOME_RANK[key] || 0;
}

function scoreHousingPref(member) {
  const subMax = RULES.serviceSuccess.subMax;
  const pref = normText(member.match?.partnerPrefs?.housingPref);
  const self = normText(member.profile?.housing);
  if (isOpenPref(pref)) return subMax;
  if (!self) return subMax * 0.55;
  if (pref.includes(self) || self.includes(pref)) return subMax;
  if (/自有|购房|有房/u.test(self) && /自有|购房/u.test(pref)) return subMax * 0.85;
  return subMax * 0.5;
}

function scoreCarPref(member) {
  const subMax = RULES.serviceSuccess.subMax;
  const pref = normText(member.match?.partnerPrefs?.carPref);
  const self = normText(member.profile?.car);
  if (isOpenPref(pref)) return subMax;
  if (!self) return subMax * 0.55;
  if (/有/u.test(self) && /有/u.test(pref)) return subMax;
  if (/无|没有/u.test(self) && /无|不限/u.test(pref)) return subMax * 0.9;
  if (/有/u.test(pref) && /无|没有/u.test(self)) return subMax * 0.35;
  return subMax * 0.55;
}

function scoreServiceSuccess(member) {
  const max = RULES.weights.serviceSuccess;
  const subs = {
    ageRange: scoreAgeRange(member),
    longDistance: scoreLongDistance(member),
    children: scoreChildrenPref(member),
    marital: scoreMaritalPref(member),
    appearance: scoreAppearancePref(member),
    housing: scoreHousingPref(member),
    car: scoreCarPref(member),
  };
  const subLabels = {
    ageRange: '年龄范围',
    longDistance: '接受异地',
    children: '关于孩子',
    marital: '婚姻接受度',
    appearance: '颜值偏好',
    housing: '住房偏好',
    car: '车辆偏好',
  };
  const details = Object.entries(subs).map(([key, score]) => ({
    key,
    label: subLabels[key] || key,
    score: clamp(Math.round(score * 10) / 10, 0, RULES.serviceSuccess.subMax),
    max: RULES.serviceSuccess.subMax,
  }));
  const score = clamp(Math.round(details.reduce((s, d) => s + d.score, 0)), 0, max);
  return {
    key: 'serviceSuccess',
    label: '服务成功率',
    score,
    max,
    details,
  };
}

function scoreOccupationStable(occupation, industry) {
  const cfg = RULES.credibility;
  const text = joinText(occupation, industry);
  if (!text) return 0;
  let total = normText(occupation) ? 2 : 0;
  for (const rule of cfg.occupationStableKeywords || []) {
    if (rule.re.test(text)) total += rule.score;
  }
  return clamp(Math.round(total * 10) / 10, 0, cfg.occupation || 3);
}

function scoreCredibility(member) {
  const max = RULES.weights.credibility;
  const cfg = RULES.credibility;
  const p = member.profile || {};
  const v = member.values || {};

  const completeness = profileCompleteness(member);
  const completenessScore = (completeness / 100) * cfg.completeness;

  const hobbies = String(v.hobbies || '').split(/[,，、\s]+/).filter(Boolean);
  const hobbiesScore = hobbies.length >= cfg.hobbiesMinTags
    ? cfg.hobbies
    : (hobbies.length > 0 ? cfg.hobbies * 0.5 : 0);

  const tags = Array.isArray(v.personalityTags) ? v.personalityTags : [];
  const tagsScore = tags.length >= cfg.tagsMinCount
    ? cfg.personalityTags
    : (tags.length > 0 ? cfg.personalityTags * 0.55 : 0);

  const occupationScore = scoreOccupationStable(p.occupation, p.industry);

  const descLen = normText(v.personalityDesc).length;
  let descScore = 0;
  for (const tier of cfg.descLengthTiers) {
    if (descLen >= tier.min) {
      descScore = tier.score;
      break;
    }
  }

  const parts = {
    completeness: clamp(Math.round(completenessScore * 10) / 10, 0, cfg.completeness),
    hobbies: clamp(Math.round(hobbiesScore * 10) / 10, 0, cfg.hobbies),
    personalityTags: clamp(Math.round(tagsScore * 10) / 10, 0, cfg.personalityTags),
    occupation: clamp(Math.round(occupationScore * 10) / 10, 0, cfg.occupation),
    descLength: descScore,
  };

  const partLabels = {
    completeness: '资料完整度',
    hobbies: '兴趣',
    personalityTags: '人格标签',
    occupation: '职业稳定度',
    descLength: '自我描述',
  };

  const details = Object.entries(parts).map(([key, score]) => ({
    key,
    label: partLabels[key] || key,
    score,
    max: cfg[key] || cfg.descLength,
  }));

  const score = clamp(Math.round(details.reduce((s, d) => s + d.score, 0)), 0, max);
  return {
    key: 'credibility',
    label: '资料可信度',
    score,
    max,
    details,
  };
}

function buildSummary(breakdown, totalScore) {
  const intent = breakdown.marriageIntent?.score >= breakdown.marriageIntent?.max * 0.75
    ? '婚恋意愿强'
    : breakdown.marriageIntent?.score >= breakdown.marriageIntent?.max * 0.5
      ? '婚恋目标较清晰'
      : '婚恋意愿待确认';
  const value = breakdown.clientValue?.score >= breakdown.clientValue?.max * 0.7
    ? '高价值客户'
    : breakdown.clientValue?.score >= breakdown.clientValue?.max * 0.45
      ? '中等价值'
      : '价值待提升';
  const success = breakdown.serviceSuccess?.score >= breakdown.serviceSuccess?.max * 0.7
    ? '易促成'
    : '条件偏严';
  if (totalScore >= 85) return `${value}，${intent}，优先1v1`;
  if (totalScore >= 70) return `${value}，${intent}`;
  if (totalScore >= 55) return `${success}，可常规跟进`;
  return '意愿或价值不足，暂缓重点服务';
}

/**
 * @param {object} member 原始会员记录
 * @returns {object} 服务优先级结果（可写入 meta.servicePriority，不新增 profile 字段）
 */
function computeServicePriority(member) {
  if (!member) {
    return { status: 'failed', errorMessage: '会员不存在' };
  }

  const marriageIntent = scoreMarriageIntent(member);
  const clientValue = scoreClientValue(member);
  const serviceSuccess = scoreServiceSuccess(member);
  const credibility = scoreCredibility(member);

  const totalScore = clamp(
    marriageIntent.score + clientValue.score + serviceSuccess.score + credibility.score,
    0,
    RULES.totalMax,
  );
  const { starCount, starsLabel } = starsFromScore(totalScore);
  const breakdown = {
    marriageIntent,
    clientValue,
    serviceSuccess,
    credibility,
  };
  const reason = buildSummary(breakdown, totalScore).slice(0, 20);

  return {
    status: 'success',
    engine: RULES.version,
    totalScore,
    starCount,
    starsLabel,
    reason,
    breakdown,
    generatedAt: new Date().toISOString(),
    errorMessage: '',
  };
}

module.exports = {
  RULES,
  computeServicePriority,
  starsFromScore,
};
