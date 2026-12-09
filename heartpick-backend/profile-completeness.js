/**
 * 会员资料完整度（单一算法源）
 * 小程序与管理后台必须与此保持一致。
 *
 * 「不限」视为已明确填写（无硬性要求），与空值（未填）区分。
 */

function isUnlimitedPref(val) {
  if (val == null) return false;
  if (Array.isArray(val)) {
    const list = val.map((x) => String(x || '').trim()).filter(Boolean);
    return list.length > 0 && list.every((x) => x === '不限');
  }
  return String(val).trim() === '不限';
}

function isCheckFilled(val) {
  if (isUnlimitedPref(val)) return true;
  if (val == null || val === false) return false;
  if (Array.isArray(val)) return val.length > 0;
  return String(val).trim().length > 0;
}

function occupationPrefFilled(pp) {
  const prefs = pp && pp.occupationPrefs;
  const legacy = pp && pp.occupationPref;
  if (isUnlimitedPref(prefs) || isUnlimitedPref(legacy)) return true;
  if (Array.isArray(prefs) && prefs.length > 0) return true;
  if (legacy != null && String(legacy).trim()) return true;
  return false;
}

function appearancePrefFilled(pp) {
  const prefs = pp && pp.appearanceTypePrefs;
  if (isUnlimitedPref(prefs)) return true;
  return Array.isArray(prefs) && prefs.length > 0;
}

function profileCompleteness(member) {
  if (!member) return 0;
  const p = member.profile || {};
  const v = member.values || {};
  const match = member.match || {};
  const pp = match.partnerPrefs || {};
  const checks = [
    p.name, p.phone, p.gender, p.birthYear, p.city, p.wechat,
    p.height, p.education, p.occupation, p.income, p.workPace, p.careerLovePriority, p.nearTermFocus, p.marital,
    p.children, p.housing, p.car, p.smoking, p.drinking, p.mbti, p.appearanceType,
    (v.personalityTags || []).length, v.personalityDesc, v.hobbies,
    v.socialPrefStyle, v.socialMeetupPref, v.onlineSocialStyle, v.duoCommModes, v.datingSpendStyle,
    v.loveExperience, v.sincerityStyle, v.idealRelationship, v.communicationPace,
    v.loveLanguage, v.conflictStyle, v.familyBoundary, v.moneyStyle,
    match.seekingType, match.acceptLongDistance, match.marriagePlan, match.wantChildren,
    pp.ageMin, pp.ageMax,
    pp.heightMin, pp.heightMax,
    pp.educationMin, pp.incomeMin,
    pp.cityPreference, pp.preferredCities,
    pp.acceptMarital, pp.acceptPartnerChildren,
    pp.smokingTolerance, pp.drinkingTolerance,
    pp.housingPref, pp.carPref,
    occupationPrefFilled(pp),
    (pp.personalityPrefs || []).length,
    (pp.niceToHave || []).length,
    appearancePrefFilled(pp),
  ];
  const filled = checks.filter(isCheckFilled).length;
  return Math.round((filled / checks.length) * 100);
}

module.exports = {
  profileCompleteness,
  isUnlimitedPref,
  isCheckFilled,
  occupationPrefFilled,
  appearancePrefFilled,
};
