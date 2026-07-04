const api = require("./api");
const session = require("./session");
const wechatSession = require("./wechat-session");
const { isWechatAuthEnabled } = require("./config");
const accountSync = require("./account-sync");

function wxLogin() {
  return new Promise((resolve, reject) => {
    wx.login({
      success: resolve,
      fail: reject
    });
  });
}

async function ensureWechatLogin() {
  if (!isWechatAuthEnabled()) {
    if (wechatSession.hasWechatLogin()) {
      return {
        openid: wechatSession.getOpenid(),
        token: wechatSession.getAuthToken()
      };
    }
    return { openid: "", token: "" };
  }

  if (wechatSession.hasWechatLogin()) {
    return {
      openid: wechatSession.getOpenid(),
      token: wechatSession.getAuthToken()
    };
  }

  const loginRes = await wxLogin();
  if (!loginRes.code) {
    throw new Error("获取微信登录凭证失败");
  }

  const result = await api.wechatLogin(loginRes.code);
  wechatSession.saveWechatSession(result);
  if (result.userId != null) {
    session.saveUserId(result.userId);
  }
  if (result.hasPhone && result.user && result.user.phone) {
    session.savePhone(result.user.phone);
  }
  return result;
}

async function refreshBindState() {
  let config = { wechatReady: false, phoneBindViaWechat: false };
  try {
    config = await api.wechatConfig();
  } catch (e) {
    console.warn("获取微信配置失败:", e);
  }

  try {
    await ensureWechatLogin();
  } catch (err) {
    console.warn("微信登录失败:", err);
    return Object.assign(
      { wechatBound: false, phoneBound: false, canEnter: false },
      config
    );
  }

  const auth = await accountSync.verifyServerAuth();
  return Object.assign({}, auth, config);
}

/**
 * 微信授权手机号 code → 后端解密绑定 → 同步资料
 */
async function bindPhoneByWechatCode(phoneCode) {
  await ensureWechatLogin();
  const res = await api.wechatBindPhoneCode(phoneCode);
  if (!res.phone) {
    throw new Error("未能绑定微信手机号");
  }
  session.savePhone(res.phone);
  await accountSync.registerCustomerByPhone(res.phone);
  return accountSync.syncUserProfileAfterBind();
}

module.exports = {
  ensureWechatLogin,
  refreshBindState,
  bindPhoneByWechatCode
};
