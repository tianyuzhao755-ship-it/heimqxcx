/** 与 member-register.html / seeking-mode.js 煤球频率选项对齐 */
const SEEKING_TYPE_OPTIONS = [
  "积极社交",
  "煤球随缘，不设限"
];

const BIRTH_MONTH_OPTIONS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"];

function getBirthYearRange() {
  const nowY = new Date().getFullYear();
  return { minAge: 18, maxAge: 41, minYear: nowY - 41, maxYear: nowY - 18 };
}

function isBirthYearInAllowedRange(year) {
  const y = parseInt(year, 10);
  const range = getBirthYearRange();
  return Number.isFinite(y) && y >= range.minYear && y <= range.maxYear;
}

function validateQuickRegister(form) {
  // 快速登记已删除「名称」字段：昵称即称呼
  const coalNickname = String((form && form.coalNickname) || "").trim();
  if (!coalNickname) return "请填写煤球昵称";
  if (!(form && form.seekingType)) return "请选择煤球频率";
  if (!(form && form.gender)) return "请选择性别";
  const birthYear = parseInt(form.birthYear, 10);
  if (!isBirthYearInAllowedRange(birthYear)) {
    const range = getBirthYearRange();
    return `请选择 ${range.minAge}～${range.maxAge} 岁对应的出生年份`;
  }
  const birthMonth = parseInt(form.birthMonth, 10);
  if (!birthMonth || birthMonth < 1 || birthMonth > 12) return "请选择出生月份";
  const phone = String((form && form.phone) || "").replace(/\D/g, "");
  if (!/^1\d{10}$/.test(phone)) return "手机号未绑定，请返回重新授权";
  return "";
}

function computeAgeFromBirthYear(birthYear, birthMonth) {
  const y = parseInt(birthYear, 10);
  const m = parseInt(birthMonth, 10);
  if (!isBirthYearInAllowedRange(y)) return "";
  const now = new Date();
  let age = now.getFullYear() - y;
  if (m && now.getMonth() + 1 < m) age -= 1;
  return age > 0 && age < 120 ? String(age) : "";
}

/** /api/members/register 所需最小字段，手机号/微信由授权自动带入 */
function buildRegisterPayload(form) {
  const birthYear = String(form.birthYear || "");
  const birthMonth = String(form.birthMonth || "");
  const phone = String(form.phone || "").replace(/\D/g, "");
  const age = computeAgeFromBirthYear(birthYear, birthMonth);
  const nickname = String(form.coalNickname || "").trim();
  const payload = {
    // 已删除「名称」输入项：昵称同时作为登记姓名，保证后台可识别
    name: nickname,
    coalNickname: nickname,
    seekingType: form.seekingType,
    gender: form.gender,
    birthYear,
    birthMonth,
    phone,
    source: "quick_register",
    registrationMode: "quick",
    profileReviewStatus: "pending"
  };
  if (age) payload.age = age;
  if (form.wechat) payload.wechat = String(form.wechat).trim();
  return payload;
}

module.exports = {
  SEEKING_TYPE_OPTIONS,
  BIRTH_MONTH_OPTIONS,
  validateQuickRegister,
  buildRegisterPayload,
  buildQuickRegisterPayload: buildRegisterPayload,
  computeAgeFromBirthYear,
  getBirthYearRange,
  isBirthYearInAllowedRange
};
