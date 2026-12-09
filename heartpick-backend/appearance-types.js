/**
 * 颜值类型：按性别区分本人标签与择偶偏好选项
 */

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

/** 择偶偏好：男生选女生类型，女生选男生类型 */
function appearancePrefOptionsForGender(gender) {
  if (gender === '男') return FEMALE_APPEARANCE_TYPES;
  if (gender === '女') return MALE_APPEARANCE_TYPES;
  return [...FEMALE_APPEARANCE_TYPES, ...MALE_APPEARANCE_TYPES];
}

/** 后台给会员贴标签：按会员自身性别 */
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

function appearanceTypeMatches(candidateType, prefs) {
  const type = String(candidateType || '').trim();
  const list = (prefs || [])
    .map((x) => String(x || '').trim())
    .filter((x) => x && x !== '不限');
  if (!list.length) return null;
  if (!type) return null;
  return list.includes(type);
}

module.exports = {
  FEMALE_APPEARANCE_TYPES,
  MALE_APPEARANCE_TYPES,
  appearancePrefOptionsForGender,
  appearanceTypeOptionsForMember,
  isValidAppearanceType,
  appearanceTypeMatches,
};
