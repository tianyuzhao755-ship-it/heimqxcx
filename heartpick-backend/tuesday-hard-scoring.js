/**
 * 周二匹配 · 硬性资料严格打分（独立模块，仅用 partner-semantic 归一化工具）
 */
const semantic = require('./partner-semantic');

const WEIGHTS_HARD = 50;

const HARD_POINTS = {
  age: 10,
  height: 8,
  education: 8,
  income: 7,
  region: 7,
  marital: 5,
  children: 3,
  smoking: 1,
  drinking: 1,
};

function normText(s) {
  return String(s || '').trim();
}

function parseAge(raw) {
  const n = parseInt(String(raw || '').replace(/\D/g, ''), 10);
  return Number.isFinite(n) && n >= 18 && n <= 80 ? n : null;
}

function parseHeight(raw) {
  const n = parseInt(String(raw || '').replace(/\D/g, ''), 10);
  return Number.isFinite(n) && n >= 140 && n <= 220 ? n : null;
}

function normCity(s) {
  return normText(s).replace(/市$/, '');
}

function inRangeStrict(value, min, max) {
  if (value == null) return null;
  if (min != null && value < min) return false;
  if (max != null && value > max) return false;
  return true;
}

function cityCompatible(viewer, candidate) {
  const pp = viewer.match?.partnerPrefs || {};
  const pref = normText(pp.cityPreference);
  const cities = normText(pp.preferredCities);
  const viewerCity = normCity(viewer.profile?.city);
  const candCity = normCity(candidate.profile?.city);
  const acceptLd = normText(viewer.match?.acceptLongDistance);

  if (pref === '同城' || pref === '必须同城') {
    if (viewerCity && candCity && viewerCity !== candCity) return false;
  }
  if (cities && !cities.includes('不限') && candCity) {
    const parts = cities.split(/[、,，/|]/).map((x) => normCity(x)).filter(Boolean);
    if (parts.length && !parts.some((c) => candCity.includes(c) || c.includes(candCity))) {
      if (acceptLd !== '可以' && acceptLd !== '能接受') return false;
    }
  }
  return true;
}

function maritalCompatible(viewer, candidate) {
  const accept = normText(viewer.match?.partnerPrefs?.acceptMarital);
  const marital = semantic.normalizeMarital(candidate.profile?.marital) || '未婚';
  if (!accept || accept === '不限') return true;
  if (accept === '仅未婚') return marital === '未婚';
  if (accept === '未婚或离异') return marital === '未婚' || marital === '离异';
  return true;
}

function childrenCompatible(viewer, candidate) {
  const pref = normText(viewer.match?.partnerPrefs?.acceptPartnerChildren);
  if (!pref || pref === '看情况' || pref === '不限') return true;
  const kind = semantic.classifyChildren(candidate.profile?.children);
  if (/不接受|不要|无孩|未育/.test(pref)) return kind === 'none' || kind === null;
  if (/接受|可以/.test(pref)) return true;
  return true;
}

function smokingCompatible(viewer, candidate) {
  const tol = normText(viewer.match?.partnerPrefs?.smokingTolerance);
  if (!tol || tol === '不限') return true;
  const kind = semantic.classifySmoking(candidate.profile?.smoking);
  if (!kind) return true;
  if (/不接受|拒绝|无烟|不吸|不抽/.test(tol)) return kind === 'none';
  if (/偶尔|社交|可接受/.test(tol)) return kind !== 'regular';
  return true;
}

function drinkingCompatible(viewer, candidate) {
  const tol = normText(viewer.match?.partnerPrefs?.drinkingTolerance);
  if (!tol || tol === '不限') return true;
  const kind = semantic.classifyDrinking(candidate.profile?.drinking);
  if (!kind) return true;
  if (/不接受|拒绝|不饮|不喝/.test(tol)) return kind === 'none';
  if (/社交|偶尔|可接受/.test(tol)) return kind !== 'regular';
  return true;
}

function educationMeets(candidateEdu, requiredMin) {
  if (!requiredMin || requiredMin === '不限') return null;
  const cRank = semantic.getEducationRank(candidateEdu);
  const rRank = semantic.getEducationRank(requiredMin);
  if (!rRank) return semantic.conceptsEquivalent(candidateEdu, requiredMin);
  if (!cRank) return false;
  return cRank >= rRank;
}

function incomeMeets(candidateIncome, requiredMin) {
  if (!requiredMin || requiredMin === '不限') return null;
  const cRank = semantic.getIncomeRank(candidateIncome);
  const rRank = semantic.getIncomeRank(requiredMin);
  if (!rRank) return semantic.conceptsEquivalent(candidateIncome, requiredMin);
  if (!cRank) return false;
  return cRank >= rRank;
}

/** 硬性底线：双方资料可核对且明显冲突才淘汰；资料缺失时不挡、不扣分 */
function hasHardBottomConflict(viewer, candidate) {
  const pp = viewer.match?.partnerPrefs || {};
  const age = parseAge(candidate.profile?.age);
  const ageMin = parseAge(pp.ageMin);
  const ageMax = parseAge(pp.ageMax);
  if ((ageMin != null || ageMax != null) && age != null) {
    if (inRangeStrict(age, ageMin, ageMax) === false) return true;
  }

  const height = parseHeight(candidate.profile?.height);
  const hMin = parseHeight(pp.heightMin);
  const hMax = parseHeight(pp.heightMax);
  if ((hMin != null || hMax != null) && height != null) {
    if (inRangeStrict(height, hMin, hMax) === false) return true;
  }

  if (normCity(candidate.profile?.city) && !cityCompatible(viewer, candidate)) return true;
  if (normText(candidate.profile?.marital) && !maritalCompatible(viewer, candidate)) return true;
  if (normText(candidate.profile?.children) && !childrenCompatible(viewer, candidate)) return true;

  const eduMin = normText(pp.educationMin);
  if (eduMin && eduMin !== '不限' && normText(candidate.profile?.education)) {
    const ok = educationMeets(candidate.profile?.education, eduMin);
    if (ok === false) return true;
  }

  const incomeMin = normText(pp.incomeMin);
  if (incomeMin && incomeMin !== '不限' && normText(candidate.profile?.income)) {
    const ok = incomeMeets(candidate.profile?.income, incomeMin);
    if (ok === false) return true;
  }

  if (normText(candidate.profile?.smoking) && !smokingCompatible(viewer, candidate)) return true;
  if (normText(candidate.profile?.drinking) && !drinkingCompatible(viewer, candidate)) return true;

  return false;
}

function awardHardPoints(breakdown, key, points, eligible) {
  breakdown[key] = eligible ? points : 0;
  return eligible ? points : 0;
}

function awardSoftPoints(breakdown, key, points, ratio) {
  const score = Math.max(0, Math.min(points, Math.round(points * ratio)));
  breakdown[key] = score;
  return score;
}

function softRangeRatio(value, min, max, kind) {
  if (value == null) return 0.65;
  if (inRangeStrict(value, min, max) !== false) return 1;
  const lowerGap = min != null && value < min ? min - value : 0;
  const upperGap = max != null && value > max ? value - max : 0;
  const gap = Math.max(lowerGap, upperGap);
  const near = kind === 'height' ? 5 : 3;
  const mid = kind === 'height' ? 10 : 6;
  if (gap <= near) return 0.82;
  if (gap <= mid) return 0.58;
  return 0.28;
}

function softRankRatio(candidateRank, requiredRank) {
  if (!requiredRank) return 1;
  if (!candidateRank) return 0.65;
  const diff = requiredRank - candidateRank;
  if (diff <= 0) return 1;
  if (diff === 1) return 0.72;
  if (diff === 2) return 0.48;
  return 0.25;
}

function softBooleanRatio(ok, missingRatio = 0.7, missRatio = 0.35) {
  if (ok == null) return missingRatio;
  return ok ? 1 : missRatio;
}

/** 严格计分：达标才给满分，不达标 0 分（无部分分） */
function scoreHardProfileStrict(viewer, candidate) {
  if (hasHardBottomConflict(viewer, candidate)) return { total: 0, breakdown: {} };

  const pp = viewer.match?.partnerPrefs || {};
  const breakdown = {};
  let total = 0;

  const age = parseAge(candidate.profile?.age);
  const ageMin = parseAge(pp.ageMin);
  const ageMax = parseAge(pp.ageMax);
  if (ageMin != null || ageMax != null) {
    const eligible = age == null || inRangeStrict(age, ageMin, ageMax) !== false;
    total += awardHardPoints(breakdown, 'age', HARD_POINTS.age, eligible);
  } else {
    total += awardHardPoints(breakdown, 'age', HARD_POINTS.age, true);
  }

  const height = parseHeight(candidate.profile?.height);
  const hMin = parseHeight(pp.heightMin);
  const hMax = parseHeight(pp.heightMax);
  if (hMin != null || hMax != null) {
    const eligible = height == null || inRangeStrict(height, hMin, hMax) !== false;
    total += awardHardPoints(breakdown, 'height', HARD_POINTS.height, eligible);
  } else {
    total += awardHardPoints(breakdown, 'height', HARD_POINTS.height, true);
  }

  const eduMin = normText(pp.educationMin);
  if (eduMin && eduMin !== '不限') {
    const candEdu = normText(candidate.profile?.education);
    const eligible = !candEdu || educationMeets(candEdu, eduMin) !== false;
    total += awardHardPoints(breakdown, 'education', HARD_POINTS.education, eligible);
  } else {
    total += awardHardPoints(breakdown, 'education', HARD_POINTS.education, true);
  }

  const incomeMin = normText(pp.incomeMin);
  if (incomeMin && incomeMin !== '不限') {
    const candIncome = normText(candidate.profile?.income);
    const eligible = !candIncome || incomeMeets(candIncome, incomeMin) !== false;
    total += awardHardPoints(breakdown, 'income', HARD_POINTS.income, eligible);
  } else {
    total += awardHardPoints(breakdown, 'income', HARD_POINTS.income, true);
  }

  const candCity = normCity(candidate.profile?.city);
  total += awardHardPoints(
    breakdown,
    'region',
    HARD_POINTS.region,
    !candCity || cityCompatible(viewer, candidate),
  );

  const candMarital = normText(candidate.profile?.marital);
  total += awardHardPoints(
    breakdown,
    'marital',
    HARD_POINTS.marital,
    !candMarital || maritalCompatible(viewer, candidate),
  );

  const candChildren = normText(candidate.profile?.children);
  total += awardHardPoints(
    breakdown,
    'children',
    HARD_POINTS.children,
    !candChildren || childrenCompatible(viewer, candidate),
  );

  const candSmoking = normText(candidate.profile?.smoking);
  total += awardHardPoints(
    breakdown,
    'smoking',
    HARD_POINTS.smoking,
    !candSmoking || smokingCompatible(viewer, candidate),
  );

  const candDrinking = normText(candidate.profile?.drinking);
  total += awardHardPoints(
    breakdown,
    'drinking',
    HARD_POINTS.drinking,
    !candDrinking || drinkingCompatible(viewer, candidate),
  );

  return { total: Math.min(WEIGHTS_HARD, total), breakdown };
}

/**
 * 柔性计分：周二匹配偏“灵魂社交”，硬性资料只做接近度参考，不因年龄、身高、收入等单项出界直接淘汰。
 * 返回仍按 WEIGHTS_HARD=50 的原始分，调用方可缩放到自己的权重。
 */
function scoreHardProfileFlexible(viewer, candidate) {
  const pp = viewer.match?.partnerPrefs || {};
  const breakdown = {};
  let total = 0;

  const age = parseAge(candidate.profile?.age);
  const ageMin = parseAge(pp.ageMin);
  const ageMax = parseAge(pp.ageMax);
  total += awardSoftPoints(
    breakdown,
    'age',
    HARD_POINTS.age,
    (ageMin != null || ageMax != null) ? softRangeRatio(age, ageMin, ageMax, 'age') : 1,
  );

  const height = parseHeight(candidate.profile?.height);
  const hMin = parseHeight(pp.heightMin);
  const hMax = parseHeight(pp.heightMax);
  total += awardSoftPoints(
    breakdown,
    'height',
    HARD_POINTS.height,
    (hMin != null || hMax != null) ? softRangeRatio(height, hMin, hMax, 'height') : 1,
  );

  const eduMin = normText(pp.educationMin);
  const candEdu = normText(candidate.profile?.education);
  total += awardSoftPoints(
    breakdown,
    'education',
    HARD_POINTS.education,
    eduMin && eduMin !== '不限'
      ? softRankRatio(semantic.getEducationRank(candEdu), semantic.getEducationRank(eduMin))
      : 1,
  );

  const incomeMin = normText(pp.incomeMin);
  const candIncome = normText(candidate.profile?.income);
  total += awardSoftPoints(
    breakdown,
    'income',
    HARD_POINTS.income,
    incomeMin && incomeMin !== '不限'
      ? softRankRatio(semantic.getIncomeRank(candIncome), semantic.getIncomeRank(incomeMin))
      : 1,
  );

  const candCity = normCity(candidate.profile?.city);
  total += awardSoftPoints(
    breakdown,
    'region',
    HARD_POINTS.region,
    candCity ? softBooleanRatio(cityCompatible(viewer, candidate), 0.75, 0.45) : 0.72,
  );

  const candMarital = normText(candidate.profile?.marital);
  total += awardSoftPoints(
    breakdown,
    'marital',
    HARD_POINTS.marital,
    candMarital ? softBooleanRatio(maritalCompatible(viewer, candidate), 0.75, 0.35) : 0.72,
  );

  const candChildren = normText(candidate.profile?.children);
  total += awardSoftPoints(
    breakdown,
    'children',
    HARD_POINTS.children,
    candChildren ? softBooleanRatio(childrenCompatible(viewer, candidate), 0.75, 0.35) : 0.72,
  );

  const candSmoking = normText(candidate.profile?.smoking);
  total += awardSoftPoints(
    breakdown,
    'smoking',
    HARD_POINTS.smoking,
    candSmoking ? softBooleanRatio(smokingCompatible(viewer, candidate), 0.7, 0.35) : 0.7,
  );

  const candDrinking = normText(candidate.profile?.drinking);
  total += awardSoftPoints(
    breakdown,
    'drinking',
    HARD_POINTS.drinking,
    candDrinking ? softBooleanRatio(drinkingCompatible(viewer, candidate), 0.7, 0.35) : 0.7,
  );

  return { total: Math.min(WEIGHTS_HARD, total), breakdown };
}

module.exports = {
  WEIGHTS_HARD,
  HARD_POINTS,
  hasHardBottomConflict,
  scoreHardProfileStrict,
  scoreHardProfileFlexible,
};
