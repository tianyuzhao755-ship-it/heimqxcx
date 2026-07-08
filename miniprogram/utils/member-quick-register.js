const SEEKING_TYPE_OPTIONS = [
  "认真交往",
  "以结婚为前提",
  "先交朋友，自然发展",
  "煤球社交，不设限"
];

const BIRTH_MONTH_OPTIONS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"];

function validateQuickRegister(form) {
  const name = String((form && form.name) || "").trim();
  if (!name) return "请填写名称";
  if (!(form && form.seekingType)) return "请选择煤球频率";
  if (!(form && form.gender)) return "请选择性别";
  const birthYear = parseInt(form.birthYear, 10);
  const birthMonth = parseInt(form.birthMonth, 10);
  if (!birthYear || birthYear < 1950) return "请选择出生年份";
  if (!birthMonth || birthMonth < 1 || birthMonth > 12) return "请选择出生月份";
  const phone = String((form && form.phone) || "").replace(/\D/g, "");
  if (!/^1\d{10}$/.test(phone)) return "手机号未绑定，请返回重新授权";
  return "";
}

function computeAgeFromBirthYear(birthYear, birthMonth) {
  const y = parseInt(birthYear, 10);
  const m = parseInt(birthMonth, 10);
  if (!y || y < 1950) return "";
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
  const payload = {
    name: String(form.name || "").trim(),
    seekingType: form.seekingType,
    gender: form.gender,
    birthYear,
    birthMonth,
    phone,
    source: "quick_register",
    registrationMode: "quick"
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
  computeAgeFromBirthYear
};
