/** 与 member-register.html / seeking-mode.js 煤球频率选项对齐 */
const seekingMode = require("./seeking-mode");
const SEEKING_TYPE_OPTIONS = seekingMode.SEEKING_OPTIONS.map((o) => o.value);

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
  // 快速登记需煤球昵称（微信昵称自动反填）+ 性别，其余资料稍后可在「资料完善度」补充
  const coalNickname = String((form && form.coalNickname) || "").trim();
  if (!coalNickname) return "请填写煤球昵称";
  const gender = String((form && form.gender) || "").trim();
  if (gender !== "男" && gender !== "女") return "请选择性别";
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
    seekingType: form.seekingType || "",
    gender: form.gender || "",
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
