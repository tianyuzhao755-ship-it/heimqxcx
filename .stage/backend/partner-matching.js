/**
 * 择偶条件匹配：硬筛选 + 软评分 + 语义归一化
 * 与测评维度、三观标签结合，供 member-manage 综合打分
 */

const semantic = require('./partner-semantic');
const appearanceTypes = require('./appearance-types');
const lifestyleFields = require('./lifestyle-fields');
const employmentType = require('./employment-type');
const softNeedMatching = require('./soft-need-matching');
const careerStageMatching = require('./career-stage-matching');

const EDUCATION_RANK = semantic.EDUCATION_RANK;

const INCOME_RANK = semantic.INCOME_RANK;

const FIELD_WEIGHTS = {
  age: 18,
  height: 10,
  education: 14,
  income: 10,
  occupation: 8,
  city: 14,
  marital: 10,
  children: 10,
  smoking: 5,
  drinking: 5,
  personality: 12,
  niceToHave: 8,
  housing: 6,
  car: 5,
  appearanceType: 8,
  lifestyleHabits: 10,
  softSignals: 8,
};

function normalizeIncomeKey(income) {
  return semantic.normalizeIncome(income);
}

const PERSONALITY_OPTIONS = [
  '慢热', '外向', '独立', '顾家', '事业心',
  '浪漫', '理性', '幽默', '细腻', '直球',
  '佛系', '行动派', '爱折腾', '宅系', '社交达人',
];

function getAge(member) {
  const p = member?.profile || {};
  const by = parseInt(p.birthYear, 10);
  const now = new Date();
  const currentYear = now.getFullYear();
  if (by >= 1950 && by <= currentYear) {
    let age = currentYear - by;
    const monthNum = parseInt(String(p.birthMonth || '').replace(/月$/, ''), 10);
    if (monthNum >= 1 && monthNum <= 12 && monthNum > now.getMonth() + 1) age -= 1;
    if (age >= 0 && age <= 120) return age;
  }
  const age = parseInt(p.age, 10);
  return age > 0 ? age : null;
}

function parseHeight(val) {
  const n = parseInt(String(val || '').replace(/[^\d]/g, ''), 10);
  return n >= 140 && n <= 220 ? n : null;
}

function parseAgeRange(rangeStr) {
  const m = String(rangeStr || '').match(/(\d+)\s*[~～\-—]\s*(\d+)/);
  if (m) return { min: parseInt(m[1], 10), max: parseInt(m[2], 10) };
  return null;
}

function parseTagList(val) {
  if (Array.isArray(val)) return val.map((t) => String(t).trim()).filter(Boolean);
  if (typeof val === 'string' && val.trim()) {
    return val.split(/[,，、\s]+/).map((t) => t.trim()).filter(Boolean);
  }
  return [];
}

/** 择偶「不限 / 皆可 / 看情况」等开放式要求，不参与硬性比对（空值=未限制） */
function isOpenPreference(val) {
  const p = String(val || '').trim();
  if (!p) return true;
  return /^(不限|皆可|均可|都可以|都行|无所谓|没要求|无要求|随意|随便|看情况|无也可|无硬性|开放)$/u.test(p);
}

function filterActivePrefs(list) {
  return (list || []).filter((item) => !isOpenPreference(item));
}

function uniqueTerms(items) {
  return [...new Set((items || []).map((t) => String(t || '').trim()).filter((t) => t.length >= 2))];
}

function semanticTermMatches(terms, ctx, minConfidence = 58) {
  const hits = [];
  const misses = [];
  for (const term of uniqueTerms(terms)) {
    const hit = semantic.matchInText(term, ctx);
    if (hit.matched && hit.confidence >= minConfidence) {
      hits.push({ term, matched: hit.term || term, confidence: hit.confidence, method: hit.method });
    } else {
      misses.push({ term, confidence: hit.confidence || 0 });
    }
  }
  return { hits, misses, total: uniqueTerms(terms).length };
}

function splitHobbies(member) {
  return parseTagList(member.values?.hobbies);
}

/**
 * 交友态度分类：偏轻社交 / 开放式交友
 * - 「积极社交」：主动结识新朋友
 * - 「煤球随缘，不设限」：完全开放，不设边界
 * 历史值（玩乐探索 / 同频社交，不设限 / 煤球社交，不设限 等）一并兼容
 */
function isCasualSeeking(seekingType) {
  const s = String(seekingType || '').trim();
  if (!s) return false;
  return /积极社交|主动|广交|玩乐|探索|交朋友|社交|随缘|不设限/.test(s);
}

const ASSESSMENT_DIM_LABELS = {
  romantic: '浪漫感性',
  pragmatic: '务实理性',
  independent: '独立自主',
  familyOriented: '家庭导向',
  adventurous: '探索开放',
  stable: '稳定踏实',
  communicative: '沟通表达',
  traditional: '传统承诺',
  emotionalStability: '情绪稳定',
  empathy: '共情体贴',
  optimism: '积极乐观',
  conscientiousness: '责任心',
  socialEnergy: '社交能量',
  valueIntegrity: '价值坚守',
};

const CORE_ASSESSMENT_DIMS = [
  'familyOriented', 'traditional', 'valueIntegrity', 'pragmatic',
  'emotionalStability', 'empathy', 'independent', 'conscientiousness',
  'communicative', 'stable',
];

function assessmentFitSignals(a, b) {
  const da = a?.assessment?.dimensions;
  const db = b?.assessment?.dimensions;
  if (!da || !db) return null;
  const rows = CORE_ASSESSMENT_DIMS
    .map((key) => {
      const av = Number(da[key]);
      const bv = Number(db[key]);
      if (!Number.isFinite(av) || !Number.isFinite(bv)) return null;
      const diff = Math.abs(av - bv);
      return { key, label: ASSESSMENT_DIM_LABELS[key] || key, diff, avg: (av + bv) / 2 };
    })
    .filter(Boolean);
  if (!rows.length) return null;
  const close = rows.filter((r) => r.diff <= 18);
  const watch = rows.filter((r) => r.diff >= 30);
  const avgDiff = rows.reduce((sum, r) => sum + r.diff, 0) / rows.length;
  const score = Math.max(35, Math.min(96, Math.round(96 - avgDiff * 1.25 - watch.length * 3)));
  return { score, close, watch };
}

function buildSoftSignalTerms(seeker) {
  const prefs = getPartnerPrefs(seeker);
  return uniqueTerms([
    ...splitHobbies(seeker),
    ...(prefs.niceToHave || []),
  ]);
}

function getPartnerPrefs(member) {
  const m = member.match || {};
  const pp = m.partnerPrefs || {};
  const legacyRange = parseAgeRange(m.ageRange);
  return {
    ageMin: pp.ageMin ?? legacyRange?.min ?? null,
    ageMax: pp.ageMax ?? legacyRange?.max ?? null,
    heightMin: pp.heightMin ?? null,
    heightMax: pp.heightMax ?? null,
    educationMin: pp.educationMin || m.partnerEducationMin || '',
    incomeMin: pp.incomeMin || m.partnerIncomeMin || '',
    cityPreference: pp.cityPreference || m.partnerCityPref || '',
    preferredCities: pp.preferredCities || m.preferredCities || '',
    acceptMarital: pp.acceptMarital || m.acceptMaritalHistory || '不限',
    acceptPartnerChildren: pp.acceptPartnerChildren || m.acceptPartnerChildren || '看情况',
    smokingTolerance: pp.smokingTolerance || m.smokingTolerance || '不限',
    drinkingTolerance: pp.drinkingTolerance || m.drinkingTolerance || '不限',
    housingPref: pp.housingPref || m.partnerHousingPref || '不限',
    carPref: pp.carPref || m.partnerCarPref || '不限',
    occupationPrefs: employmentType.parseOccupationPrefList(
      pp.occupationPrefs ?? pp.occupationPref ?? m.partnerOccupationPref ?? m.partnerOccupationPrefs
    ),
    occupationPrefOpen: pp.occupationPrefOpen === true
      || pp.occupationPrefOpen === 1
      || pp.occupationPrefOpen === 'true'
      || (Array.isArray(pp.occupationPrefs) && pp.occupationPrefs.some((x) => String(x).trim() === '不限')),
    personalityPrefs: parseTagList(pp.personalityPrefs || m.partnerPersonalityPrefs),
    niceToHave: parseTagList(pp.niceToHave),
    appearanceTypePrefs: parseTagList(pp.appearanceTypePrefs),
    sleepSchedulePref: pp.sleepSchedulePref || '不限',
    dietHabitPref: pp.dietHabitPref || '不限',
    fitnessHabitPref: pp.fitnessHabitPref || '不限',
    petAttitudePref: pp.petAttitudePref || '不限',
    socialHabitPref: pp.socialHabitPref || '不限',
  };
}

function scoreRangeField(value, min, max, maxPoints, opts = {}) {
  const hardMargin = opts.hardMargin ?? 4;
  const nearMargin = opts.nearMargin ?? 2;
  if (value == null) {
    return { ratio: null, points: 0, max: 0, status: 'unknown', hardFail: false };
  }
  if (min == null && max == null) {
    return { ratio: null, points: 0, max: 0, status: 'unset', hardFail: false };
  }
  const lo = min ?? value - 100;
  const hi = max ?? value + 100;
  if (value >= lo && value <= hi) {
    const center = (lo + hi) / 2;
    const half = Math.max(1, (hi - lo) / 2);
    const dist = Math.abs(value - center) / half;
    const ratio = Math.round(100 - dist * 22);
    const r = Math.max(72, Math.min(100, ratio));
    return { ratio: r, points: Math.round(maxPoints * r / 100), max: maxPoints, status: 'pass', hardFail: false };
  }
  const over = value < lo ? lo - value : value - hi;
  if (over <= nearMargin) {
    const ratio = 52;
    return { ratio, points: Math.round(maxPoints * 0.52), max: maxPoints, status: 'near', hardFail: false };
  }
  if (over <= hardMargin) {
    const ratio = 28;
    return { ratio, points: Math.round(maxPoints * 0.28), max: maxPoints, status: 'miss', hardFail: opts.strictHardFail === true };
  }
  return { ratio: 0, points: 0, max: maxPoints, status: 'fail', hardFail: true };
}

function buildProfileSearchText(member) {
  const ctx = semantic.buildCandidateContext(member);
  return [
    ...Object.values(ctx.fields).filter((v) => v != null && typeof v !== 'number'),
    ...ctx.tags,
  ].filter(Boolean).join(' ');
}

function blendBidirectionalScore(scoreA, scoreB) {
  const minS = Math.min(scoreA, scoreB);
  const avg = (scoreA + scoreB) / 2;
  const harmonic = scoreA + scoreB > 0
    ? (2 * scoreA * scoreB) / (scoreA + scoreB)
    : 0;
  return Math.round(harmonic * 0.55 + minS * 0.25 + avg * 0.2);
}

function mergeFieldBreakdown(aFields, bFields) {
  const keys = [...new Set([...Object.keys(aFields || {}), ...Object.keys(bFields || {})])];
  const out = {};
  for (const k of keys) {
    const fa = aFields?.[k];
    const fb = bFields?.[k];
    if (!fa && !fb) continue;
    if (!fa) { out[k] = { ...fb, bidirectional: fb.ratio }; continue; }
    if (!fb) { out[k] = { ...fa, bidirectional: fa.ratio }; continue; }
    const avg = fa.ratio != null && fb.ratio != null
      ? Math.round((fa.ratio + fb.ratio) / 2)
      : fa.ratio ?? fb.ratio;
    out[k] = {
      label: fa.label || fb.label || k,
      seekerToCandidate: fa.ratio,
      candidateToSeeker: fb.ratio,
      bidirectional: avg,
      status: fa.hardFail || fb.hardFail ? 'fail' : (fa.status === 'fail' || fb.status === 'fail' ? 'miss' : 'pass'),
    };
  }
  return out;
}

function ageInRange(age, min, max) {
  if (!age) return null;
  if (min != null && age < min) return false;
  if (max != null && age > max) return false;
  return true;
}

function heightInRange(height, min, max) {
  if (!height) return null;
  if (min != null && height < min) return false;
  if (max != null && height > max) return false;
  return true;
}

function educationMeets(candidateEdu, requiredMin) {
  if (!requiredMin) return null;
  if (!String(candidateEdu || '').trim()) return null;
  const cRank = semantic.getEducationRank(candidateEdu);
  const rRank = semantic.getEducationRank(requiredMin);
  if (!cRank) return false;
  if (!rRank) return semantic.conceptsEquivalent(candidateEdu, requiredMin);
  return cRank >= rRank;
}

function incomeMeets(candidateIncome, requiredMin) {
  return semantic.incomeMeetsMinimum(candidateIncome, requiredMin);
}

function cityMatches(candidateCity, prefs, seekerCity) {
  const pref = prefs.cityPreference;
  const cities = String(prefs.preferredCities || '')
    .split(/[、，,\s/]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!pref && !cities.length) return null;
  const cc = String(candidateCity || '').trim();
  const sc = String(seekerCity || '').trim();

  if (cities.length) {
    return cities.some((c) => cc.includes(c) || c.includes(cc));
  }
  if (pref === '同城' || pref === '本地') {
    if (!sc || !cc) return null;
    return sc === cc || sc.includes(cc) || cc.includes(sc);
  }
  if (pref === '同省') return sc && cc && sc.slice(0, 2) === cc.slice(0, 2);
  if (isOpenPreference(pref)) return true;
  return null;
}

function maritalAcceptable(candidateMarital, acceptMarital) {
  if (!acceptMarital || isOpenPreference(acceptMarital)) return null;
  const pref = String(acceptMarital || '').trim();
  if (!String(candidateMarital || '').trim()) return null;
  const m = semantic.normalizeMarital(candidateMarital);
  if (/未婚或离异|未婚可离异|离异可|接受离异/.test(pref)) return m === '未婚' || m === '离异';
  if (/仅未婚|只未婚|未婚|没结过婚|从未结婚/.test(pref)) return m === '未婚';
  return null;
}

function childrenCompatible(candidateChildren, acceptPartnerChildren) {
  const pref = String(acceptPartnerChildren || '').trim();
  if (!pref || pref === '看情况') return null;
  const kind = semantic.classifyChildren(candidateChildren);
  if (/不接受|不要|无孩|未育/.test(pref)) return kind === 'none' || kind === null;
  if (/接受|可以/.test(pref)) return true;
  return null;
}

function housingPrefMatches(candidateHousing, pref) {
  const p = String(pref || '').trim();
  if (!p || isOpenPreference(p)) return null;
  const h = String(candidateHousing || '').trim();
  if (!h) return null;
  if (p === '自有') return h.includes('自有');
  if (p === '与父母同住亦可') return h.includes('自有') || h.includes('同住') || h.includes('父母');
  if (p === '租房可接受') return h.includes('租') || h.includes('自有') || h.includes('同住') || h.includes('计划');
  if (p === '计划购房可') return h.includes('计划') || h.includes('自有');
  return null;
}

function carPrefMatches(candidateCar, pref) {
  const p = String(pref || '').trim();
  // 不限 / 无也可 / 空：有车无车都算通过（不进入硬伤）
  if (!p || isOpenPreference(p)) return null;
  const c = String(candidateCar || '').trim();
  if (!c) return null;
  if (p === '须有') return c.includes('有') && !/无|没有/.test(c);
  if (p === '计划购买可') return c.includes('计划') || (c.includes('有') && !/无/.test(c));
  return null;
}

function habitCompatible(candidateHabit, tolerance, type) {
  if (!tolerance || isOpenPreference(tolerance)) return null;
  const tol = String(tolerance || '').trim();
  const kind = type === 'smoking'
    ? semantic.classifySmoking(candidateHabit)
    : semantic.classifyDrinking(candidateHabit);
  if (!kind) return null;
  if (type === 'smoking') {
    if (/不接受|拒绝|无烟|不吸|不抽|不碰/.test(tol)) return kind === 'none';
    if (/偶尔|社交|可接受|可/.test(tol)) return kind !== 'regular';
  }
  if (type === 'drinking') {
    if (/不接受|拒绝|不饮|不喝|戒酒|无酒/.test(tol)) return kind === 'none';
    if (/社交|偶尔|可接受|可/.test(tol)) return kind !== 'regular';
  }
  return true;
}

function scorePartnerFit(seeker, candidate) {
  const prefs = getPartnerPrefs(seeker);
  const sp = seeker.profile || {};
  const cp = candidate.profile || {};
  const candCtx = semantic.buildCandidateContext(candidate);
  const reasons = [];
  const warnings = [];
  const fieldScores = {};
  let hardPass = true;
  let score = 0;
  let maxScore = 0;

  const age = getAge(candidate);
  if (prefs.ageMin != null || prefs.ageMax != null) {
    const ageField = scoreRangeField(age, prefs.ageMin, prefs.ageMax, FIELD_WEIGHTS.age, {
      hardMargin: 5,
      nearMargin: 2,
      strictHardFail: true,
    });
    fieldScores.age = { label: '年龄', ...ageField };
    maxScore += ageField.max;
    score += ageField.points;
    if (ageField.status === 'pass') {
      reasons.push(`年龄 ${age} 岁符合期望${prefs.ageMin ?? '?'}-${prefs.ageMax ?? '?'}`);
    } else if (ageField.status === 'near') {
      warnings.push(`年龄 ${age ?? '未知'} 略超出期望范围`);
    } else if (ageField.hardFail) {
      hardPass = false;
      warnings.push(`年龄 ${age ?? '未知'} 不在期望范围`);
    } else if (ageField.status === 'miss') {
      warnings.push(`年龄 ${age ?? '未知'} 偏离期望较多`);
    }
  }

  const height = parseHeight(cp.height);
  if (prefs.heightMin != null || prefs.heightMax != null) {
    const heightField = scoreRangeField(height, prefs.heightMin, prefs.heightMax, FIELD_WEIGHTS.height, {
      hardMargin: 12,
      nearMargin: 4,
    });
    fieldScores.height = { label: '身高', ...heightField };
    maxScore += heightField.max;
    score += heightField.points;
    if (heightField.status === 'pass') {
      reasons.push(`身高 ${height}cm 符合期望`);
    } else if (heightField.status === 'near' || heightField.status === 'miss') {
      warnings.push(`身高 ${height ?? '未知'} 不在期望范围`);
    } else if (heightField.hardFail) {
      warnings.push(`身高 ${height ?? '未知'} 明显不符`);
    }
  }

  if (prefs.educationMin && !isOpenPreference(prefs.educationMin)) {
    const ok = educationMeets(cp.education, prefs.educationMin);
    const ratio = ok === true ? 100 : ok === false ? 22 : null;
    fieldScores.education = { label: '学历', ratio, status: ok === true ? 'pass' : ok === false ? 'miss' : 'unknown' };
    if (ok != null) maxScore += FIELD_WEIGHTS.education;
    if (ok === true) {
      score += FIELD_WEIGHTS.education;
      reasons.push(`学历 ${semantic.normalizeEducation(cp.education) || cp.education} 达标（要求 ${semantic.normalizeEducation(prefs.educationMin) || prefs.educationMin} 及以上）`);
    } else if (ok === false) {
      score += Math.round(FIELD_WEIGHTS.education * 0.22);
      warnings.push(`学历 ${semantic.normalizeEducation(cp.education) || cp.education || '未知'} 低于要求 ${prefs.educationMin}`);
    }
  }

  if (prefs.incomeMin && !isOpenPreference(prefs.incomeMin)) {
    const ok = incomeMeets(cp.income, prefs.incomeMin);
    const ratio = ok === true ? 100 : ok === false ? 20 : null;
    fieldScores.income = { label: '收入', ratio, status: ok === true ? 'pass' : ok === false ? 'miss' : 'unknown' };
    if (ok != null) maxScore += FIELD_WEIGHTS.income;
    if (ok === true) {
      score += FIELD_WEIGHTS.income;
      reasons.push(`收入 ${cp.income} 符合期望`);
    } else if (ok === false) {
      score += Math.round(FIELD_WEIGHTS.income * 0.2);
      warnings.push(`收入可能低于期望 ${prefs.incomeMin}`);
    }
  }

  const occupationPrefs = filterActivePrefs(prefs.occupationPrefs);
  if (occupationPrefs.length) {
    const occHit = semantic.matchOccupationPref(occupationPrefs, candCtx);
    const ok = occHit.matched === true && occHit.confidence >= 62;
    const ratio = ok ? Math.min(100, occHit.confidence) : occHit.matched === false ? 25 : null;
    fieldScores.occupation = { label: '单位性质', ratio, status: ok ? 'pass' : occHit.matched === false ? 'miss' : 'unknown' };
    const prefLabel = employmentType.formatOccupationPrefList(occupationPrefs);
    if (occHit.matched != null) maxScore += FIELD_WEIGHTS.occupation;
    if (ok) {
      score += Math.round(FIELD_WEIGHTS.occupation * (occHit.confidence / 100));
      const matchedPref = occHit.matchedPref ? `「${occHit.matchedPref}」` : `「${prefLabel}」`;
      reasons.push(`单位性质 ${cp.industry || cp.occupation || '—'} 符合偏好${matchedPref}${occHit.evidence ? `（${occHit.evidence}）` : ''}`);
    } else if (occHit.matched === false) {
      score += Math.round(FIELD_WEIGHTS.occupation * 0.25);
      warnings.push(`单位性质 ${cp.industry || '未知'} 与偏好「${prefLabel}」不一致`);
    }
  }

  const cityPref = prefs.cityPreference || prefs.preferredCities;
  if (cityPref) {
    const ok = cityMatches(cp.city, prefs, sp.city);
    const ratio = ok === true ? 100 : ok === false ? 15 : null;
    fieldScores.city = { label: '地域', ratio, status: ok === true ? 'pass' : ok === false ? 'miss' : 'unknown' };
    if (ok != null) maxScore += FIELD_WEIGHTS.city;
    if (ok === true) {
      score += FIELD_WEIGHTS.city;
      reasons.push('城市/地域符合偏好');
    } else if (ok === false) {
      score += Math.round(FIELD_WEIGHTS.city * 0.15);
      warnings.push('城市不符合地域偏好');
    }
  }

  if (prefs.acceptMarital && !isOpenPreference(prefs.acceptMarital)) {
    const ok = maritalAcceptable(cp.marital, prefs.acceptMarital);
    const ratio = ok === true ? 100 : ok === false ? 0 : null;
    fieldScores.marital = { label: '婚史', ratio, hardFail: ok === false, status: ok === true ? 'pass' : ok === false ? 'fail' : 'unknown' };
    if (ok != null) maxScore += FIELD_WEIGHTS.marital;
    if (ok === true) {
      score += FIELD_WEIGHTS.marital;
      reasons.push(`婚姻状况 ${cp.marital || '未婚'} 可接受`);
    } else if (ok === false) {
      hardPass = false;
      warnings.push(`婚姻状况 ${cp.marital} 不符合要求（${prefs.acceptMarital}）`);
    }
  }

  if (prefs.acceptPartnerChildren && !isOpenPreference(prefs.acceptPartnerChildren)) {
    const ok = childrenCompatible(cp.children, prefs.acceptPartnerChildren);
    const ratio = ok === true ? 100 : ok === false ? 20 : null;
    fieldScores.children = { label: '子女', ratio, status: ok === true ? 'pass' : ok === false ? 'miss' : 'unknown' };
    if (ok != null) maxScore += FIELD_WEIGHTS.children;
    if (ok === true) {
      score += FIELD_WEIGHTS.children;
    } else if (ok === false) {
      score += Math.round(FIELD_WEIGHTS.children * 0.2);
      warnings.push('子女情况不符合择偶要求');
    }
  }

  if (prefs.smokingTolerance && !isOpenPreference(prefs.smokingTolerance)) {
    const ok = habitCompatible(cp.smoking, prefs.smokingTolerance, 'smoking');
    const ratio = ok === true ? 100 : ok === false ? 20 : null;
    fieldScores.smoking = { label: '吸烟', ratio, status: ok === true ? 'pass' : ok === false ? 'miss' : 'unknown' };
    if (ok != null) maxScore += FIELD_WEIGHTS.smoking;
    if (ok === true) score += FIELD_WEIGHTS.smoking;
    else if (ok === false) { score += 1; warnings.push('吸烟习惯不符'); }
  }

  if (prefs.drinkingTolerance && !isOpenPreference(prefs.drinkingTolerance)) {
    const ok = habitCompatible(cp.drinking, prefs.drinkingTolerance, 'drinking');
    const ratio = ok === true ? 100 : ok === false ? 20 : null;
    fieldScores.drinking = { label: '饮酒', ratio, status: ok === true ? 'pass' : ok === false ? 'miss' : 'unknown' };
    if (ok != null) maxScore += FIELD_WEIGHTS.drinking;
    if (ok === true) score += FIELD_WEIGHTS.drinking;
    else if (ok === false) { score += 1; warnings.push('饮酒习惯不符'); }
  }

  if (prefs.housingPref && !isOpenPreference(prefs.housingPref)) {
    const ok = housingPrefMatches(cp.housing, prefs.housingPref);
    const ratio = ok === true ? 100 : ok === false ? 20 : null;
    fieldScores.housing = { label: '住房', ratio, status: ok === true ? 'pass' : ok === false ? 'miss' : 'unknown' };
    if (ok != null) maxScore += FIELD_WEIGHTS.housing;
    if (ok === true) {
      score += FIELD_WEIGHTS.housing;
      reasons.push(`住房 ${cp.housing} 符合偏好「${prefs.housingPref}」`);
    } else if (ok === false) {
      score += Math.round(FIELD_WEIGHTS.housing * 0.2);
      warnings.push(`住房 ${cp.housing || '未知'} 与偏好「${prefs.housingPref}」不一致`);
    }
  } else {
    fieldScores.housing = { label: '住房', ratio: 100, status: 'open' };
  }

  if (prefs.carPref && !isOpenPreference(prefs.carPref)) {
    const ok = carPrefMatches(cp.car, prefs.carPref);
    const ratio = ok === true ? 100 : ok === false ? 20 : null;
    fieldScores.car = { label: '车辆', ratio, status: ok === true ? 'pass' : ok === false ? 'miss' : 'unknown' };
    if (ok != null) maxScore += FIELD_WEIGHTS.car;
    if (ok === true) {
      score += FIELD_WEIGHTS.car;
      reasons.push(`车辆 ${cp.car} 符合偏好「${prefs.carPref}」`);
    } else if (ok === false) {
      score += Math.round(FIELD_WEIGHTS.car * 0.2);
      warnings.push(`车辆 ${cp.car || '未知'} 与偏好「${prefs.carPref}」不一致`);
    }
  } else {
    // 不限 / 无也可 / 空：有车无车均通过
    fieldScores.car = { label: '车辆', ratio: 100, status: 'open' };
  }

  const prefTags = prefs.personalityPrefs || [];
  if (prefTags.length) {
    maxScore += FIELD_WEIGHTS.personality;
    const hits = [];
    for (const tag of prefTags) {
      const hit = semantic.matchPersonalityPref(tag, candCtx);
      if (hit.matched && hit.confidence >= 60) {
        hits.push(hit.term || tag);
      }
    }
    const uniqueHits = [...new Set(hits)];
    const ratio = uniqueHits.length
      ? Math.min(100, Math.round((uniqueHits.length / prefTags.length) * 100))
      : 0;
    fieldScores.personality = { label: '性格偏好', ratio, status: uniqueHits.length ? 'pass' : 'miss' };
    if (uniqueHits.length) {
      score += Math.round(FIELD_WEIGHTS.personality * (ratio / 100));
      reasons.push(`性格偏好契合：${uniqueHits.slice(0, 3).join('、')}`);
    } else {
      warnings.push(`性格偏好「${prefTags.slice(0, 2).join('、')}」未在资料中找到同义表述`);
    }
  }

  const appearancePrefs = (prefs.appearanceTypePrefs || []).filter((t) => !isOpenPreference(t));
  if (appearancePrefs.length) {
    maxScore += FIELD_WEIGHTS.appearanceType;
    const candidateType = cp.appearanceType || '';
    const matched = appearanceTypes.appearanceTypeMatches(candidateType, appearancePrefs);
    const ratio = matched === true ? 100 : matched === false ? 18 : null;
    fieldScores.appearanceType = {
      label: '颜值类型',
      ratio,
      status: matched === true ? 'pass' : matched === false ? 'miss' : 'unknown',
    };
    if (matched === true) {
      score += FIELD_WEIGHTS.appearanceType;
      reasons.push(`颜值类型「${candidateType}」符合偏好`);
    } else if (matched === false) {
      score += Math.round(FIELD_WEIGHTS.appearanceType * 0.15);
      warnings.push(`颜值类型「${candidateType || '未标注'}」不在偏好「${appearancePrefs.slice(0, 2).join('、')}」内`);
    } else {
      score += Math.round(FIELD_WEIGHTS.appearanceType * 0.45);
      warnings.push('对方颜值类型尚未由后台标注，已按待确认计分');
    }
  }

  const lifestyleKeys = Object.keys(lifestyleFields.LIFESTYLE_FIELDS);
  const lifestyleHits = [];
  const lifestyleMisses = [];
  let lifestyleMax = 0;
  let lifestyleScore = 0;
  for (const key of lifestyleKeys) {
    const meta = lifestyleFields.LIFESTYLE_FIELDS[key];
    const pref = prefs[meta.partnerPrefKey];
    if (!pref || isOpenPreference(pref)) continue;
    lifestyleMax += 1;
    const ok = lifestyleFields.lifestylePrefMatches(cp[key], pref, key);
    if (ok === true) {
      lifestyleScore += 1;
      lifestyleHits.push(meta.label);
    } else if (ok === false) {
      lifestyleMisses.push(meta.label);
    }
  }
  if (lifestyleMax > 0) {
    const ratio = Math.round((lifestyleScore / lifestyleMax) * 100);
    fieldScores.lifestyleHabits = {
      label: '生活习惯',
      ratio,
      status: lifestyleScore === lifestyleMax ? 'pass' : lifestyleScore > 0 ? 'near' : 'miss',
    };
    maxScore += FIELD_WEIGHTS.lifestyleHabits;
    score += Math.round(FIELD_WEIGHTS.lifestyleHabits * (ratio / 100));
    if (lifestyleHits.length) reasons.push(`生活习惯契合：${lifestyleHits.join('、')}`);
    if (lifestyleMisses.length) warnings.push(`生活习惯偏好未满足：${lifestyleMisses.join('、')}`);
  }

  const softTerms = buildSoftSignalTerms(seeker);
  if (softTerms.length) {
    const softResult = semanticTermMatches(softTerms, candCtx, 58);
    const avgConfidence = softResult.hits.length
      ? softResult.hits.reduce((sum, h) => sum + h.confidence, 0) / softResult.hits.length
      : 0;
    const ratio = softResult.total
      ? Math.min(100, Math.round((softResult.hits.length / softResult.total) * 72 + avgConfidence * 0.28))
      : null;
    fieldScores.softSignals = {
      label: '兴趣/软性加分',
      ratio,
      status: softResult.hits.length ? 'pass' : 'miss',
    };
    maxScore += FIELD_WEIGHTS.softSignals;
    if (softResult.hits.length) {
      score += Math.round(FIELD_WEIGHTS.softSignals * (ratio / 100));
      reasons.push(`兴趣/软性加分契合：${softResult.hits.slice(0, 3).map((h) => `${h.term}→${h.matched}`).join('、')}`);
    } else {
      score += Math.round(FIELD_WEIGHTS.softSignals * 0.35);
      warnings.push(`兴趣/软性加分项「${softTerms.slice(0, 2).join('、')}」暂无明显对应`);
    }
  }

  const normalized = maxScore > 0 ? Math.round((score / maxScore) * 100) : 100;
  return {
    score: normalized,
    rawScore: score,
    maxScore,
    hardPass,
    reasons,
    warnings,
    fieldScores,
  };
}

function scoreValuesFit(seeker, candidate) {
  const va = seeker.values || {};
  const vb = candidate.values || {};
  const ma = seeker.match || {};
  const mb = candidate.match || {};
  const ctxA = semantic.buildCandidateContext(seeker);
  const ctxB = semantic.buildCandidateContext(candidate);
  const reasons = [];
  let score = 0;
  let maxScore = 0;

  const assessmentSignals = assessmentFitSignals(seeker, candidate);
  if (assessmentSignals) {
    maxScore += 35;
    score += Math.round(35 * (assessmentSignals.score / 100));
    if (assessmentSignals.close.length) {
      reasons.push(`测评结论同频：${assessmentSignals.close.slice(0, 4).map((r) => r.label).join('、')}`);
    }
    if (assessmentSignals.watch.length) {
      reasons.push(`⚠ 测评维度需确认：${assessmentSignals.watch.slice(0, 3).map((r) => `${r.label}差异${r.diff}分`).join('、')}`);
    }
  }

  const tagsA = parseTagList(va.personalityTags);
  const tagsB = parseTagList(vb.personalityTags);
  const tagEvidence = [];
  if (tagsA.length || tagsB.length) {
    maxScore += 8;
    for (const aTag of tagsA) {
      const hit = semantic.matchInText(aTag, ctxB);
      if (hit.matched && hit.confidence >= 60) tagEvidence.push(`${aTag}↔${hit.term || aTag}`);
    }
    for (const bTag of tagsB) {
      const hit = semantic.matchInText(bTag, ctxA);
      if (hit.matched && hit.confidence >= 60) tagEvidence.push(`${bTag}↔${hit.term || bTag}`);
    }
    const unique = [...new Set(tagEvidence)];
    const denom = Math.max(1, Math.max(tagsA.length, tagsB.length));
    const ratio = Math.min(100, Math.round((unique.length / denom) * 80));
    score += Math.round(8 * ratio / 100);
    if (unique.length) reasons.push(`自选人格标签参考：${unique.slice(0, 4).join('、')}`);
  }

  if (ma.seekingType && mb.seekingType) {
    maxScore += 20;
    if (ma.seekingType === mb.seekingType) {
      score += 20;
      reasons.push(`同样寻找：${ma.seekingType}`);
    } else if (
      (ma.seekingType.includes('结婚') && mb.seekingType.includes('结婚'))
      || (ma.seekingType.includes('恋爱') && mb.seekingType.includes('恋爱'))
      || (isCasualSeeking(ma.seekingType) && isCasualSeeking(mb.seekingType))
    ) {
      score += 12;
      reasons.push('交往目标相近');
    }
  }

  if (ma.wantChildren && mb.wantChildren) {
    maxScore += 15;
    const compatible = ma.wantChildren === mb.wantChildren
      || (ma.wantChildren === '看情况' || mb.wantChildren === '看情况');
    if (compatible) {
      score += 15;
      reasons.push(`生育观念一致或可调（${ma.wantChildren} / ${mb.wantChildren}）`);
    } else {
      score += 0;
      reasons.push(`⚠ 生育观念冲突（${ma.wantChildren} vs ${mb.wantChildren}）`);
    }
  }

  const hobbiesA = splitHobbies(seeker);
  const hobbiesB = splitHobbies(candidate);
  if (hobbiesA.length || hobbiesB.length) {
    maxScore += 12;
    const aHits = semanticTermMatches(hobbiesA, ctxB, 58).hits;
    const bHits = semanticTermMatches(hobbiesB, ctxA, 58).hits;
    const hits = [...new Set([...aHits, ...bHits].map((h) => `${h.term}↔${h.matched}`))];
    const denom = Math.max(1, Math.max(hobbiesA.length, hobbiesB.length));
    const ratio = hits.length ? Math.min(100, Math.round((hits.length / denom) * 78)) : 35;
    score += Math.round(12 * ratio / 100);
    if (hits.length) reasons.push(`兴趣爱好/生活方式有对应：${hits.slice(0, 3).join('、')}`);
  }

  const paceA = String(va.communicationPace || '').trim();
  const paceB = String(vb.communicationPace || '').trim();
  if (paceA && paceB) {
    maxScore += 10;
    if (paceA === paceB) {
      score += 10;
      reasons.push(`沟通节奏同频：${paceA}`);
    } else if (
      (paceA.includes('适度') && paceB.includes('适度'))
      || (paceA.includes('慢热') && paceB.includes('适度'))
      || (paceB.includes('慢热') && paceA.includes('适度'))
    ) {
      score += 7;
      reasons.push('沟通节奏接近，可磨合');
    } else if (
      (paceA.includes('高频') && paceB.includes('见面'))
      || (paceB.includes('高频') && paceA.includes('见面'))
    ) {
      score += 2;
      reasons.push(`⚠ 沟通节奏差异：${paceA} vs ${paceB}`);
    } else {
      score += 5;
      reasons.push(`沟通节奏需确认：${paceA} / ${paceB}`);
    }
  }

  const sincerityA = String(va.sincerityStyle || '').trim();
  const sincerityB = String(vb.sincerityStyle || '').trim();
  if (sincerityA && sincerityB) {
    maxScore += 8;
    if (sincerityA === sincerityB) {
      score += 8;
      reasons.push(`真诚期待一致：${sincerityA}`);
    } else if (
      (sincerityA.includes('承诺') && sincerityB.includes('坦诚'))
      || (sincerityB.includes('承诺') && sincerityA.includes('坦诚'))
      || (sincerityA.includes('行动') && sincerityB.includes('朋友'))
      || (sincerityB.includes('行动') && sincerityA.includes('朋友'))
    ) {
      score += 5;
      reasons.push('真诚期待方向接近');
    } else {
      score += 3;
      reasons.push(`真诚期待需对齐：${sincerityA} / ${sincerityB}`);
    }
  }

  const softNeed = softNeedMatching.scoreSoftNeedFit(seeker, candidate);
  if (softNeed) {
    maxScore += 18;
    score += Math.round(18 * (softNeed.score / 100));
    for (const r of softNeed.reasons || []) reasons.push(r);
    for (const w of softNeed.warnings || []) reasons.push(w);
  }

  const careerStage = careerStageMatching.scoreCareerStageFit(seeker, candidate);
  if (careerStage) {
    maxScore += 16;
    score += Math.round(16 * (careerStage.score / 100));
    for (const r of careerStage.reasons || []) reasons.push(r);
    for (const w of careerStage.warnings || []) reasons.push(w);
  }

  if (ma.acceptLongDistance === '不接受' && seeker.profile?.city !== candidate.profile?.city) {
    score = Math.max(0, score - 15);
    reasons.push('⚠ 异地风险（一方不接受异地）');
  }

  const normalized = maxScore > 0 ? Math.round((score / maxScore) * 100) : 55;
  return { score: normalized, reasons };
}

function scoreCriticalValues(seeker, candidate) {
  const ma = seeker.match || {};
  const mb = candidate.match || {};
  const reasons = [];
  const warnings = [];
  let penalty = 0;
  let hardFail = false;
  let childbearingConflict = false;
  let relationshipGoalConflict = false;
  let maritalConflict = false;
  let childrenConflict = false;

  if (ma.wantChildren && mb.wantChildren) {
    const a = ma.wantChildren;
    const b = mb.wantChildren;
    const incompatible = (a === '要' && b === '不要') || (a === '不要' && b === '要');
    if (incompatible) {
      hardFail = true;
      childbearingConflict = true;
      penalty += 35;
      warnings.push(`生育观念冲突：${seeker.profile?.name || '甲方'}「${a}」vs ${candidate.profile?.name || '乙方'}「${b}」`);
    } else if (a === b) {
      reasons.push(`生育观念一致（${a}）`);
    } else {
      reasons.push('生育观念一方待定，可沟通');
    }
  }

  const prefsA = getPartnerPrefs(seeker);
  const prefsB = getPartnerPrefs(candidate);
  const maritalA = maritalAcceptable(candidate.profile?.marital, prefsA.acceptMarital);
  const maritalB = maritalAcceptable(seeker.profile?.marital, prefsB.acceptMarital);
  if (maritalA === false || maritalB === false) {
    hardFail = true;
    maritalConflict = true;
    penalty += 30;
    if (maritalA === false) warnings.push(`${candidate.profile?.name || '对方'}婚史不符合 ${seeker.profile?.name || '甲方'}要求（${prefsA.acceptMarital}）`);
    if (maritalB === false) warnings.push(`${seeker.profile?.name || '甲方'}婚史不符合 ${candidate.profile?.name || '对方'}要求（${prefsB.acceptMarital}）`);
  }

  const childA = childrenCompatible(candidate.profile?.children, prefsA.acceptPartnerChildren);
  const childB = childrenCompatible(seeker.profile?.children, prefsB.acceptPartnerChildren);
  if (childA === false || childB === false) {
    childrenConflict = true;
    penalty += 25;
    if (childA === false) warnings.push(`${candidate.profile?.name || '对方'}子女情况不符合 ${seeker.profile?.name || '甲方'}要求`);
    if (childB === false) warnings.push(`${seeker.profile?.name || '甲方'}子女情况不符合 ${candidate.profile?.name || '对方'}要求`);
  }

  const seekA = ma.seekingType || '';
  const seekB = mb.seekingType || '';
  if (seekA && seekB) {
    const aMarriage = /结婚|成家|长期/.test(seekA);
    const bMarriage = /结婚|成家|长期/.test(seekB);
    const aCasual = /恋爱|了解|随缘|不设限|积极社交/.test(seekA);
    const bCasual = /恋爱|了解|随缘|不设限|积极社交/.test(seekB);
    if ((aMarriage && bCasual) || (bMarriage && aCasual)) {
      penalty += 18;
      relationshipGoalConflict = true;
      warnings.push(`交往目标可能错位：${seekA} vs ${seekB}`);
    } else if (seekA === seekB || (aMarriage && bMarriage) || (isCasualSeeking(seekA) && isCasualSeeking(seekB))) {
      reasons.push(`交往目标相近（${seekA} / ${seekB}）`);
    }
  }

  return {
    penalty,
    hardFail,
    reasons,
    warnings,
    childbearingConflict,
    relationshipGoalConflict,
    maritalConflict,
    childrenConflict,
  };
}

function scoreBidirectional(seeker, candidate) {
  const aToB = scorePartnerFit(seeker, candidate);
  const bToA = scorePartnerFit(candidate, seeker);
  const hardPass = aToB.hardPass && bToA.hardPass;
  const score = blendBidirectionalScore(aToB.score, bToA.score);
  const fieldBreakdown = mergeFieldBreakdown(aToB.fieldScores, bToA.fieldScores);
  const reasons = [];
  const seekerName = seeker.profile?.name || '甲方';
  const candName = candidate.profile?.name || '乙方';

  if (aToB.score >= 70) reasons.push(`${seekerName}→${candName} 择偶匹配 ${aToB.score}%`);
  else if (aToB.reasons.length) reasons.push(`${seekerName}侧：${aToB.reasons.slice(0, 2).join('；')}`);

  if (bToA.score >= 70) reasons.push(`${candName}→${seekerName} 择偶匹配 ${bToA.score}%`);
  else if (bToA.reasons.some((r) => !aToB.reasons.includes(r))) {
    const extra = bToA.reasons.filter((r) => !aToB.reasons.includes(r)).slice(0, 2);
    if (extra.length) reasons.push(`${candName}侧：${extra.join('；')}`);
  }

  const minDir = Math.min(aToB.score, bToA.score);
  if (aToB.score >= 60 && bToA.score >= 60) {
    reasons.push('双向择偶条件均达标');
  } else if (minDir < 50) {
    reasons.push(`双向择偶存在短板（${aToB.score}% / ${bToA.score}%，短板 ${minDir}%）`);
  } else if (Math.abs(aToB.score - bToA.score) >= 18) {
    reasons.push(`双向择偶不对称（${aToB.score}% / ${bToA.score}%）`);
  }

  const warnings = [...new Set([...aToB.warnings, ...bToA.warnings])];
  return {
    score,
    hardPass,
    reasons,
    warnings,
    aToB,
    bToA,
    fieldBreakdown,
    bidirectional: {
      seekerToCandidate: aToB.score,
      candidateToSeeker: bToA.score,
      minDirection: minDir,
      harmonic: aToB.score + bToA.score > 0
        ? Math.round(2 * aToB.score * bToA.score / (aToB.score + bToA.score))
        : 0,
    },
  };
}

/**
 * 返回候选人不满足快速硬筛的具体项（空数组=通过）。
 * passesQuickPrefFilter 只是它的布尔封装，避免两套逻辑漂移。
 */
function quickPrefFailures(seeker, candidate) {
  const failures = [];
  const add = (label, detail) => failures.push({ label, detail });
  const prefsA = getPartnerPrefs(seeker);
  const prefsB = getPartnerPrefs(candidate);
  const ageA = getAge(seeker);
  const ageB = getAge(candidate);
  const heightA = parseHeight(seeker.profile?.height);
  const heightB = parseHeight(candidate.profile?.height);

  if (prefsA.acceptMarital && !isOpenPreference(prefsA.acceptMarital)) {
    if (maritalAcceptable(candidate.profile?.marital, prefsA.acceptMarital) === false) {
      add('婚史', `对方${candidate.profile?.marital || '未填'}，要求${prefsA.acceptMarital}`);
    }
  }
  if (prefsB.acceptMarital && !isOpenPreference(prefsB.acceptMarital)) {
    if (maritalAcceptable(seeker.profile?.marital, prefsB.acceptMarital) === false) {
      add('婚史', `对方要求${prefsB.acceptMarital}，本人${seeker.profile?.marital || '未填'}`);
    }
  }

  if (ageB != null && (prefsA.ageMin != null || prefsA.ageMax != null)) {
    const af = scoreRangeField(ageB, prefsA.ageMin, prefsA.ageMax, 1, { hardMargin: 8, nearMargin: 3, strictHardFail: true });
    if (af.hardFail) add('年龄', `对方${ageB}岁，期望${prefsA.ageMin ?? '?'}-${prefsA.ageMax ?? '?'}岁`);
  }
  if (ageA != null && (prefsB.ageMin != null || prefsB.ageMax != null)) {
    const bf = scoreRangeField(ageA, prefsB.ageMin, prefsB.ageMax, 1, { hardMargin: 8, nearMargin: 3, strictHardFail: true });
    if (bf.hardFail) add('年龄', `对方期望${prefsB.ageMin ?? '?'}-${prefsB.ageMax ?? '?'}岁，本人${ageA}岁`);
  }

  if (heightB != null && (prefsA.heightMin != null || prefsA.heightMax != null)) {
    const hf = scoreRangeField(heightB, prefsA.heightMin, prefsA.heightMax, 1, { hardMargin: 12, nearMargin: 4 });
    if (hf.hardFail) add('身高', `对方${heightB}cm，期望${prefsA.heightMin ?? '?'}-${prefsA.heightMax ?? '?'}cm`);
  }
  if (heightA != null && (prefsB.heightMin != null || prefsB.heightMax != null)) {
    const hf = scoreRangeField(heightA, prefsB.heightMin, prefsB.heightMax, 1, { hardMargin: 12, nearMargin: 4 });
    if (hf.hardFail) add('身高', `对方期望${prefsB.heightMin ?? '?'}-${prefsB.heightMax ?? '?'}cm，本人${heightA}cm`);
  }

  if (prefsA.educationMin && !isOpenPreference(prefsA.educationMin) && educationMeets(candidate.profile?.education, prefsA.educationMin) === false) {
    add('学历', `对方${candidate.profile?.education || '未填'}，要求${prefsA.educationMin}及以上`);
  }
  if (prefsB.educationMin && !isOpenPreference(prefsB.educationMin) && educationMeets(seeker.profile?.education, prefsB.educationMin) === false) {
    add('学历', `对方要求${prefsB.educationMin}及以上，本人${seeker.profile?.education || '未填'}`);
  }

  if (childrenCompatible(candidate.profile?.children, prefsA.acceptPartnerChildren) === false) {
    add('子女', `对方${candidate.profile?.children || '未填'}，要求${prefsA.acceptPartnerChildren}`);
  }
  if (childrenCompatible(seeker.profile?.children, prefsB.acceptPartnerChildren) === false) {
    add('子女', `对方要求${prefsB.acceptPartnerChildren}，本人${seeker.profile?.children || '未填'}`);
  }

  if (habitCompatible(candidate.profile?.smoking, prefsA.smokingTolerance, 'smoking') === false) {
    add('吸烟', `对方${candidate.profile?.smoking || '未填'}，要求${prefsA.smokingTolerance}`);
  }
  if (habitCompatible(seeker.profile?.smoking, prefsB.smokingTolerance, 'smoking') === false) {
    add('吸烟', `对方要求${prefsB.smokingTolerance}，本人${seeker.profile?.smoking || '未填'}`);
  }
  if (habitCompatible(candidate.profile?.drinking, prefsA.drinkingTolerance, 'drinking') === false) {
    add('饮酒', `对方${candidate.profile?.drinking || '未填'}，要求${prefsA.drinkingTolerance}`);
  }
  if (habitCompatible(seeker.profile?.drinking, prefsB.drinkingTolerance, 'drinking') === false) {
    add('饮酒', `对方要求${prefsB.drinkingTolerance}，本人${seeker.profile?.drinking || '未填'}`);
  }

  const cityARequired = prefsA.cityPreference === '同城' || prefsA.cityPreference === '本地' || seeker.match?.acceptLongDistance === '不接受';
  const cityBRequired = prefsB.cityPreference === '同城' || prefsB.cityPreference === '本地' || candidate.match?.acceptLongDistance === '不接受';
  if (cityARequired && cityMatches(candidate.profile?.city, prefsA, seeker.profile?.city) === false) {
    add('地域', `对方${candidate.profile?.city || '未填'}，要求${prefsA.cityPreference || prefsA.preferredCities}`);
  }
  if (cityBRequired && cityMatches(seeker.profile?.city, prefsB, candidate.profile?.city) === false) {
    add('地域', `对方要求在${prefsB.cityPreference || prefsB.preferredCities}，本人${seeker.profile?.city || '未填'}`);
  }

  return failures;
}

function passesQuickPrefFilter(seeker, candidate) {
  return quickPrefFailures(seeker, candidate).length === 0;
}

module.exports = {
  EDUCATION_RANK,
  INCOME_RANK,
  FIELD_WEIGHTS,
  PERSONALITY_OPTIONS,
  getAge,
  getPartnerPrefs,
  scorePartnerFit,
  scoreValuesFit,
  scoreCriticalValues,
  scoreBidirectional,
  quickPrefFailures,
  passesQuickPrefFilter,
  parseAgeRange,
  ageInRange,
  normalizeIncomeKey,
  isOpenPreference,
  filterActivePrefs,
  blendBidirectionalScore,
  semantic,
  softNeedMatching,
  careerStageMatching,
};
