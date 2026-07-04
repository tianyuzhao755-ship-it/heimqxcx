/** 我的页快速登记：只校验弹窗字段，提交时只传基础资料给后台登记接口 */

function validateQuickRegister(form) {
  const name = String((form && form.name) || "").trim();
  if (!name) return "请填写名称";
  if (!(form && form.gender)) return "请选择性别";
  const birthYear = parseInt(form.birthYear, 10);
  if (!birthYear || birthYear < 1950) return "请选择出生年份";
  const phone = String((form && form.phone) || "").replace(/\D/g, "");
  if (!/^1\d{10}$/.test(phone)) return "请输入正确的 11 位手机号";
  return "";
}

function computeAgeFromBirthYear(birthYear) {
  const y = parseInt(birthYear, 10);
  if (!y || y < 1950) return "";
  const age = new Date().getFullYear() - y;
  return age > 0 && age < 120 ? String(age) : "";
}

/** /api/members/register 所需最小字段，不含完整资料项 */
function buildRegisterPayload(form) {
  const birthYear = String(form.birthYear || "");
  const age = computeAgeFromBirthYear(birthYear);
  const payload = {
    name: String(form.name || "").trim(),
    gender: form.gender,
    birthYear,
    phone: String(form.phone || "").replace(/\D/g, ""),
    source: "小程序快速登记",
    registrationMode: "quick"
  };
  if (age) payload.age = age;
  return payload;
}

module.exports = {
  validateQuickRegister,
  buildRegisterPayload,
  buildQuickRegisterPayload: buildRegisterPayload,
  computeAgeFromBirthYear
};
