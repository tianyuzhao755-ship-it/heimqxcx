/**
 * 择偶偏好「已填写」判定：显式「不限 / 皆可」等开放式选择视为已填，避免资料完整度被低估。
 */
const partnerMatching = require('./partner-matching');

function isScalarPartnerPrefFilled(val) {
  if (val == null) return false;
  if (Array.isArray(val)) return val.length > 0;
  return String(val).trim().length > 0;
}

function isTagListPartnerPrefFilled(list) {
  return Array.isArray(list) && list.length > 0;
}

function isTruthyOpenFlag(val) {
  return val === true || val === 1 || val === '1' || val === 'true';
}

/**
 * 表单用空值表示「不限」的标量偏好（最低学历、期望收入）：
 * null/undefined = 未设置；'' / 「不限」/ 具体值 = 已填。
 */
function isOpenOrBlankPartnerPrefFilled(val) {
  if (val == null) return false;
  return true;
}

/** 对方单位性质：具体类型、显式「不限」、或 occupationPrefOpen */
function isOccupationPrefFilled(pp) {
  if (!pp || typeof pp !== 'object') return false;
  if (isTruthyOpenFlag(pp.occupationPrefOpen)) return true;
  if (Array.isArray(pp.occupationPrefs) && pp.occupationPrefs.some((p) => String(p || '').trim())) {
    return true;
  }
  const legacy = String(pp.occupationPref || '').trim();
  return !!legacy;
}

/** 期待颜值类型：含「不限」或具体标签均算已填 */
function isAppearanceTypePrefFilled(pp) {
  if (!pp || typeof pp !== 'object') return false;
  const prefs = pp.appearanceTypePrefs;
  if (!Array.isArray(prefs) || !prefs.length) return false;
  return prefs.some((p) => String(p || '').trim().length > 0);
}

/** 地域偏好：已选同城/同省/不限等 */
function isCityPrefFilled(pp) {
  if (!pp || typeof pp !== 'object') return false;
  return isScalarPartnerPrefFilled(pp.cityPreference);
}

/**
 * 具体城市：已填写，或地域偏好为「不限」时不再要求。
 */
function isPreferredCitiesFilled(pp) {
  if (!pp || typeof pp !== 'object') return false;
  if (isScalarPartnerPrefFilled(pp.preferredCities)) return true;
  const cityPref = String(pp.cityPreference || '').trim();
  return !!(cityPref && partnerMatching.isOpenPreference(cityPref));
}

module.exports = {
  isScalarPartnerPrefFilled,
  isTagListPartnerPrefFilled,
  isOpenOrBlankPartnerPrefFilled,
  isOccupationPrefFilled,
  isAppearanceTypePrefFilled,
  isCityPrefFilled,
  isPreferredCitiesFilled,
  isOpenPreference: partnerMatching.isOpenPreference,
};
