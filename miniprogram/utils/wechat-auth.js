const api = require("./api");
const session = require("./session");
const authState = require("./auth-state");
const authError = require("./auth-error");
const { isWechatAuthEnabled } = require("./config");

function wxLogin() {
  return new Promise((resolve, reject) => {
    wx.login({
      success: resolve,
      fail(err) {
        reject(new Error((err && err.errMsg) || "wx.login 调用失败"));
      }
    });
  });
}

function attachNeedRegister(err, phone) {
  if (!err) return err;
  if (err.needRegister) {
    err.phone = err.phone || phone || session.getPhone();
  }
  return err;
}

function isWechatConfigReady(config) {
  if (!config) return false;
  if (config.wechatReady) return true;
  return !!(config.wechat && config.wechat.miniprogram);
}

async function fetchAuthConfig(options) {
  if (!isWechatAuthEnabled()) {
    return { wechatReady: false, phoneBindViaWechat: false };
  }
  return api.authConfig(options);
}

async function ensureWechatLogin(options) {
  options = options || {};
  if (!isWechatAuthEnabled()) {
    return { ready: false };
  }
  if (!options.force && session.hasWechatLogin()) {
    return { ready: true, cached: true };
  }
  const config = await fetchAuthConfig({ force: !!options.force });
  const ready = isWechatConfigReady(config);
  if (!ready) {
    const wechat = config && config.wechat;
    if (wechat && wechat.hasAppId === false) {
      throw new Error("后台未配置微信小程序 AppID，请联系主理人");
    }
    if (wechat && wechat.hasSecret === false) {
      throw new Error("后台未配置微信小程序 AppSecret，请联系主理人");
    }
    if (wechat && wechat.configured === false) {
      throw new Error("后台未配置微信小程序 AppID/AppSecret，请联系主理人");
    }
    throw new Error("微信小程序登录未配置，请联系主理人");
  }
  return { ready: true, config };
}

async function refreshBindState() {
  const config = await fetchAuthConfig();
  let loggedIn = false;
  let phone = session.getPhone();

  if (session.getMemberId() || session.getJwt()) {
    try {
      const res = await api.authSession();
      loggedIn = !!(res && (res.session || res.member));
      phone = (res && res.session && res.session.phone) || phone;
    } catch (err) {
      console.warn("登录态校验失败:", err);
    }
  }

  const app = typeof getApp === "function" ? getApp() : null;
  authState.syncGlobalAuth(app);
  return {
    ...config,
    wechatBound: loggedIn,
    phoneBound: !!phone,
    canEnter: loggedIn && !!phone,
    phone: phone || ""
  };
}

/**
 * 一次消耗 loginCode + phoneCode：
 * - 已登记：直接登录
 * - 未登记且带了 name：创建并登录
 * - 未登记且无 name：返回 needRegister
 */
async function loginFromGetPhoneEvent(event, extra) {
  extra = extra || {};
  const extracted = authError.extractPhoneCodeEvent(event);
  if (!extracted.ok) {
    if (extracted.cancelled) {
      const err = new Error("已取消授权");
      err.cancelled = true;
      throw err;
    }
    throw new Error(extracted.errMsg || "未能获取手机号授权码");
  }

  const loginRes = await wxLogin();
  if (!loginRes.code) {
    throw new Error("获取微信登录凭证失败");
  }

  const payload = {
    loginCode: loginRes.code,
    phoneCode: extracted.code
  };
  if (extra.name) payload.name = String(extra.name).trim();
  if (extra.gender) payload.gender = extra.gender;
  if (extra.seekingType) payload.seekingType = extra.seekingType;
  if (extra.birthYear) payload.birthYear = String(extra.birthYear);
  if (extra.birthMonth) payload.birthMonth = String(extra.birthMonth);
  if (extra.age) payload.age = String(extra.age);

  try {
    const result = await api.miniprogramLogin(payload);
    const phone =
      (result && result.session && result.session.phone) ||
      (result && result.member && result.member.profile && result.member.profile.phone) ||
      session.getPhone();
    if (phone) session.savePhone(phone);
    const app = typeof getApp === "function" ? getApp() : null;
    authState.syncGlobalAuth(app);
    return { registered: true, phone, result };
  } catch (err) {
    if (err && err.needRegister) {
      const phone = session.normalizePhone(err.phone || session.getPhone());
      if (phone) session.savePhone(phone);
      const app = typeof getApp === "function" ? getApp() : null;
      authState.syncGlobalAuth(app);
      return {
        registered: false,
        needRegister: true,
        phone
      };
    }
    throw err;
  }
}

/**
 * 快速登记提交后：重新 wx.login，绑定微信并建立会话（无需再次 phoneCode）
 */
async function bindAfterRegister(phone) {
  const normalized = session.normalizePhone(phone || session.getPhone());
  if (!/^1\d{10}$/.test(normalized)) {
    throw new Error("手机号无效");
  }
  const loginRes = await wxLogin();
  if (!loginRes.code) {
    throw new Error("获取微信登录凭证失败");
  }
  const result = await api.miniprogramBindAfterRegister({
    loginCode: loginRes.code,
    phone: normalized
  });
  const app = typeof getApp === "function" ? getApp() : null;
  authState.syncGlobalAuth(app);
  return result;
}

/** @deprecated 会重复消耗 code，请用 loginFromGetPhoneEvent */
async function verifyPhoneFromGetPhoneEvent(event) {
  return loginFromGetPhoneEvent(event);
}

/** @deprecated 请用 loginFromGetPhoneEvent / bindAfterRegister */
async function completeMiniprogramLogin(codes, extra) {
  extra = extra || {};
  const loginCode = String((codes && codes.loginCode) || "").trim();
  const phoneCode = String((codes && codes.phoneCode) || "").trim();
  if (!loginCode || !phoneCode) {
    throw new Error("登录凭证已失效，请重新验证手机号");
  }
  const payload = { loginCode, phoneCode };
  if (extra.name) payload.name = extra.name;
  try {
    const result = await api.miniprogramLogin(payload);
    const app = typeof getApp === "function" ? getApp() : null;
    authState.syncGlobalAuth(app);
    return result;
  } catch (err) {
    throw attachNeedRegister(err);
  }
}

async function bindPhoneFromGetPhoneEvent(event) {
  return loginFromGetPhoneEvent(event);
}

async function handleGetPhoneNumberEvent(event) {
  const res = await loginFromGetPhoneEvent(event);
  if (res.registered) return res.result;
  const err = new Error("请先完成资料登记");
  err.needRegister = true;
  err.phone = res.phone;
  throw err;
}

module.exports = {
  wxLogin,
  fetchAuthConfig,
  ensureWechatLogin,
  refreshBindState,
  loginFromGetPhoneEvent,
  bindAfterRegister,
  verifyPhoneFromGetPhoneEvent,
  completeMiniprogramLogin,
  bindPhoneFromGetPhoneEvent,
  handleGetPhoneNumberEvent
};
