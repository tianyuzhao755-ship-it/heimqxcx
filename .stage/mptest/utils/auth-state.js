const session = require("./session");
const wechatSession = require("./wechat-session");
const { isWechatAuthEnabled } = require("./config");

/** 本地是否已有登录凭证（JWT 或 member token） */
function isWechatLoggedIn() {
  return session.hasWechatLogin();
}

/** 本地是否已绑定手机号 */
function isPhoneBound() {
  return session.hasBoundPhone();
}

/** 是否已有会员资料（memberId 或手机号） */
function hasMemberProfile() {
  return session.hasMemberProfile();
}

/**
 * 完整登录态：微信 token + 手机号
 * 未启用微信鉴权时，仅以手机号为准
 */
function isLoggedIn() {
  if (isWechatAuthEnabled()) {
    return isWechatLoggedIn() && isPhoneBound();
  }
  return isPhoneBound();
}

function getAuthToken() {
  return wechatSession.getAuthToken();
}

function getOpenid() {
  return wechatSession.getOpenid();
}

function getPhone() {
  return session.getPhone();
}

function getSnapshot() {
  const wechatBound = isWechatLoggedIn();
  const phoneBound = isPhoneBound();
  const profileBound = hasMemberProfile();
  return {
    wechatBound,
    phoneBound,
    profileBound,
    isLoggedIn: isWechatAuthEnabled() ? wechatBound && phoneBound : phoneBound,
    canEnter: phoneBound,
    phone: getPhone(),
    token: getAuthToken(),
    openid: getOpenid(),
    memberId: session.getMemberId()
  };
}

function syncGlobalAuth(app) {
  const snapshot = getSnapshot();
  if (app && app.globalData) {
    app.globalData.wechatBound = snapshot.wechatBound;
    app.globalData.phoneBound = snapshot.phoneBound;
    app.globalData.profileBound = snapshot.profileBound;
    app.globalData.canEnter = snapshot.canEnter;
    app.globalData.authReady = true;
  }
  return snapshot;
}

function clearAuthSession() {
  wechatSession.clearWechatSession();
  session.clearSession();
}

module.exports = {
  isWechatLoggedIn,
  isPhoneBound,
  hasMemberProfile,
  isLoggedIn,
  getAuthToken,
  getOpenid,
  getPhone,
  getSnapshot,
  syncGlobalAuth,
  clearAuthSession
};
