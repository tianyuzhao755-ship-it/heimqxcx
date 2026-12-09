const JWT_KEY = "meiqiu_jwt_token";
const PHONE_KEY = "coal_app_phone";
const USER_ID_KEY = "coal_app_user_id";
const MEMBER_ID_KEY = "meiqiu_member_id";
const MEMBER_TOKEN_KEY = "meiqiu_member_token";
const OPENID_KEY = "coal_app_openid";
const AUTH_TOKEN_KEY = "coal_app_auth_token";

function normalizePhone(phone) {
  const digits = String(phone || "").replace(/\s/g, "").replace(/\D/g, "");
  return /^1\d{10}$/.test(digits) ? digits : "";
}

function saveJwt(token) {
  if (!token) return;
  try {
    wx.setStorageSync(JWT_KEY, String(token));
  } catch (e) {}
}

function getJwt() {
  try {
    const token = wx.getStorageSync(JWT_KEY);
    return token != null && token !== "" ? String(token) : "";
  } catch (e) {
    return "";
  }
}

function clearJwt() {
  try {
    wx.removeStorageSync(JWT_KEY);
  } catch (e) {}
}

function savePhone(phone) {
  const normalized = normalizePhone(phone);
  if (!normalized) return false;
  try {
    wx.setStorageSync(PHONE_KEY, normalized);
  } catch (e) {
    return false;
  }
  return true;
}

function getPhone() {
  try {
    return normalizePhone(wx.getStorageSync(PHONE_KEY));
  } catch (e) {
    return "";
  }
}

function saveUserId(id) {
  if (id == null || id === "") return;
  try {
    wx.setStorageSync(USER_ID_KEY, String(id));
  } catch (e) {}
}

function getUserId() {
  try {
    const id = wx.getStorageSync(USER_ID_KEY);
    return id != null && id !== "" ? String(id) : "";
  } catch (e) {
    return "";
  }
}

function saveMemberId(id) {
  if (!id) return;
  try {
    wx.setStorageSync(MEMBER_ID_KEY, String(id));
  } catch (e) {}
}

function getMemberId() {
  try {
    const id = wx.getStorageSync(MEMBER_ID_KEY);
    return id != null && id !== "" ? String(id) : "";
  } catch (e) {
    return "";
  }
}

function saveMemberToken(token) {
  if (!token) return;
  try {
    wx.setStorageSync(MEMBER_TOKEN_KEY, String(token));
  } catch (e) {}
}

function getMemberToken() {
  try {
    const token = wx.getStorageSync(MEMBER_TOKEN_KEY);
    return token != null && token !== "" ? String(token) : "";
  } catch (e) {
    return "";
  }
}

function persistMemberSession(member) {
  if (!member) return;
  const phone = (member.profile && member.profile.phone) || member.phone;
  if (phone) savePhone(phone);
  if (member.memberId) saveMemberId(member.memberId);
  const token =
    (member.qrPayload && member.qrPayload.token) || member.token || "";
  if (token) saveMemberToken(token);
}

function clearMemberSession() {
  try {
    wx.removeStorageSync(MEMBER_ID_KEY);
    wx.removeStorageSync(MEMBER_TOKEN_KEY);
  } catch (e) {}
  try {
    require("./member-cache").clearMember();
  } catch (e) {}
}

function clearSession() {
  try {
    wx.removeStorageSync(PHONE_KEY);
    wx.removeStorageSync(USER_ID_KEY);
    wx.removeStorageSync(MEMBER_ID_KEY);
    wx.removeStorageSync(MEMBER_TOKEN_KEY);
    wx.removeStorageSync(OPENID_KEY);
    wx.removeStorageSync(AUTH_TOKEN_KEY);
    wx.removeStorageSync(JWT_KEY);
  } catch (e) {}
}

function hasWechatLogin() {
  return !!(getJwt() || (getMemberId() && getMemberToken()));
}

function clearPhone() {
  try {
    wx.removeStorageSync(PHONE_KEY);
  } catch (e) {}
}

function hasBoundPhone() {
  return !!getPhone();
}

function hasMemberProfile() {
  return !!(getMemberId() || getPhone());
}

module.exports = {
  JWT_KEY,
  PHONE_KEY,
  USER_ID_KEY,
  MEMBER_ID_KEY,
  MEMBER_TOKEN_KEY,
  OPENID_KEY,
  AUTH_TOKEN_KEY,
  normalizePhone,
  savePhone,
  getPhone,
  saveUserId,
  getUserId,
  saveMemberId,
  getMemberId,
  saveMemberToken,
  getMemberToken,
  saveJwt,
  getJwt,
  clearJwt,
  persistMemberSession,
  clearMemberSession,
  clearPhone,
  clearSession,
  hasBoundPhone,
  hasMemberProfile,
  hasWechatLogin
};
