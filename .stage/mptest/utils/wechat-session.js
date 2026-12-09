const OPENID_KEY = "coal_app_openid";
const AUTH_TOKEN_KEY = "coal_app_auth_token";

function saveWechatSession(payload) {
  if (!payload) return;
  try {
    if (payload.openid) wx.setStorageSync(OPENID_KEY, String(payload.openid));
    if (payload.token) wx.setStorageSync(AUTH_TOKEN_KEY, String(payload.token));
  } catch (e) {}
}

function getOpenid() {
  try {
    const openid = wx.getStorageSync(OPENID_KEY);
    return openid != null && openid !== "" ? String(openid) : "";
  } catch (e) {
    return "";
  }
}

function getAuthToken() {
  try {
    const token = wx.getStorageSync(AUTH_TOKEN_KEY);
    return token != null && token !== "" ? String(token) : "";
  } catch (e) {
    return "";
  }
}

function clearWechatSession() {
  try {
    wx.removeStorageSync(OPENID_KEY);
    wx.removeStorageSync(AUTH_TOKEN_KEY);
  } catch (e) {}
}

function hasWechatLogin() {
  return !!(getOpenid() && getAuthToken());
}

module.exports = {
  OPENID_KEY,
  AUTH_TOKEN_KEY,
  saveWechatSession,
  getOpenid,
  getAuthToken,
  clearWechatSession,
  hasWechatLogin
};
