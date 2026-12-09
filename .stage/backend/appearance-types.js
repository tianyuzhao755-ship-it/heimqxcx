/**
 * 颜值类型：按性别区分本人标签与择偶偏好选项
 * 本人标签由会员自填；偏好可选「不限」表示无颜值气质限制
 */

const APPEARANCE_UNLIMITED = '不限';

const FEMALE_APPEARANCE_TYPES = [
  '甜美可爱型',
  '知性干练型',
  '清纯气质型',
  '温婉淑女型',
  '时尚精致型',
  '运动活力型',
];

const MALE_APPEARANCE_TYPES = [
  '阳光清爽型',
  '成熟稳重型',
  '儒雅斯文型',
  '运动健硕型',
  '硬朗有型型',
  '文艺清新型',
];

/** 择偶偏好：男生选女生类型，女生选男生类型，末尾含「不限」 */
function appearancePrefOptionsForGender(gender) {
  if (gender === '男') return [...FEMALE_APPEARANCE_TYPES, APPEARANCE_UNLIMITED];
  if (gender === '女') return [...MALE_APPEARANCE_TYPES, APPEARANCE_UNLIMITED];
  return [...FEMALE_APPEARANCE_TYPES, ...MALE_APPEARANCE_TYPES, APPEARANCE_UNLIMITED];
}

/** 会员自填本人气质标签：按会员自身性别 */
function appearanceTypeOptionsForMember(gender) {
  if (gender === '男') return MALE_APPEARANCE_TYPES;
  if (gender === '女') return FEMALE_APPEARANCE_TYPES;
  return [...MALE_APPEARANCE_TYPES, ...FEMALE_APPEARANCE_TYPES];
}

function isValidAppearanceType(type, gender) {
  const t = String(type || '').trim();
  if (!t) return false;
  return appearanceTypeOptionsForMember(gender).includes(t);
}

function isValidAppearancePref(pref) {
  const t = String(pref || '').trim();
  if (!t) return false;
  if (t === APPEARANCE_UNLIMITED) return true;
  return [...FEMALE_APPEARANCE_TYPES, ...MALE_APPEARANCE_TYPES].includes(t);
}

/** 过滤「不限」与无效项，得到有效偏好列表 */
function normalizeAppearancePrefs(prefs) {
  const list = (prefs || []).map((x) => String(x || '').trim()).filter(Boolean);
  if (list.includes(APPEARANCE_UNLIMITED)) return [];
  return list.filter((p) => p !== APPEARANCE_UNLIMITED && isValidAppearancePref(p));
}

function appearanceTypeMatches(candidateType, prefs) {
  const list = normalizeAppearancePrefs(prefs);
  if (!list.length) return null;
  const type = String(candidateType || '').trim();
  if (!type) return null;
  return list.includes(type);
}

module.exports = {
  APPEARANCE_UNLIMITED,
  FEMALE_APPEARANCE_TYPES,
  MALE_APPEARANCE_TYPES,
  appearancePrefOptionsForGender,
  appearanceTypeOptionsForMember,
  isValidAppearanceType,
  isValidAppearancePref,
  normalizeAppearancePrefs,
  appearanceTypeMatches,
};
