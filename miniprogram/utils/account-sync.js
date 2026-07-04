const api = require("./api");
const session = require("./session");
const memberSession = require("./member-session");
const { isWechatAuthEnabled } = require("./config");

async function verifyServerAuth() {
  if (!isWechatAuthEnabled()) {
    return {
      wechatBound: session.hasWechatLogin(),
      phoneBound: session.hasBoundPhone(),
      canEnter: session.hasBoundPhone(),
      phone: session.getPhone()
    };
  }

  if (!session.hasWechatLogin()) {
    return {
      wechatBound: false,
      phoneBound: session.hasBoundPhone(),
      canEnter: session.hasBoundPhone(),
      phone: session.getPhone()
    };
  }

  let status = null;
  try {
    status = await api.wechatAuthStatus();
  } catch (err) {
    console.warn("微信状态查询失败，使用本地会话:", err);
    return {
      wechatBound: session.hasWechatLogin(),
      phoneBound: session.hasBoundPhone(),
      canEnter: session.hasBoundPhone(),
      phone: session.getPhone()
    };
  }

  if (!status || !status.loggedIn) {
    return {
      wechatBound: false,
      phoneBound: session.hasBoundPhone(),
      canEnter: session.hasBoundPhone(),
      phone: session.getPhone()
    };
  }

  if (status.phone) {
    session.savePhone(status.phone);
  }

  const phone = status.phone || session.getPhone();
  const phoneBound = !!(status.hasPhone && status.phone) || session.hasBoundPhone();
  return {
    wechatBound: true,
    phoneBound,
    canEnter: phoneBound,
    phone: phone || ""
  };
}

/**
 * 绑定手机号后自动注册客户：仅写入手机号，其它资料留空
 */
async function registerCustomerByPhone(phone) {
  const normalized = session.normalizePhone(phone || session.getPhone());
  if (!normalized) {
    throw new Error("手机号无效");
  }

  session.savePhone(normalized);

  let hasMember = !!session.getMemberId();
  if (!hasMember) {
    try {
      const lookup = await api.memberLookupByPhone(normalized);
      hasMember = !!(lookup && lookup.memberId);
      if (lookup && lookup.memberId) {
        session.saveMemberId(lookup.memberId);
      }
    } catch (e) {
      /* 未登记过 */
    }
  }

  return normalized;
}

/**
 * 绑定手机号后：注册客户并拉取后端用户资料
 */
async function syncUserProfileAfterBind() {
  const auth = await verifyServerAuth();
  if (!auth.phone) {
    throw new Error("请先绑定手机号");
  }

  await registerCustomerByPhone(auth.phone);

  const app = getApp();
  if (app && typeof app.refreshUser === "function") {
    await app.refreshUser();
  } else {
    await memberSession.resolveMember(api);
  }

  if (app) {
    app.globalData.phoneBound = true;
    app.globalData.wechatBound = session.hasWechatLogin();
    app.globalData.profileBound = session.hasMemberProfile();
  }

  return auth;
}

/**
 * @deprecated 使用 syncUserProfileAfterBind
 */
async function syncAfterPhoneBind() {
  return syncUserProfileAfterBind();
}

function isFullyBound() {
  const app = getApp();
  if (app && app.globalData.authReady && app.globalData.canEnter) {
    return true;
  }
  return session.hasWechatLogin() && session.hasBoundPhone();
}

module.exports = {
  verifyServerAuth,
  registerCustomerByPhone,
  syncUserProfileAfterBind,
  syncAfterPhoneBind,
  isFullyBound
};
