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

  if (!session.getMemberId() && !session.getJwt() && !session.getPhone()) {
    return {
      wechatBound: false,
      phoneBound: false,
      canEnter: false,
      phone: ""
    };
  }

  try {
    const res = await api.authSession();
    const phone = (res && res.session && res.session.phone) || session.getPhone();
    const loggedIn = !!(res && (res.session || res.member));
    return {
      wechatBound: loggedIn,
      phoneBound: !!phone,
      canEnter: loggedIn && !!phone,
      phone: phone || ""
    };
  } catch (err) {
    console.warn("登录态查询失败，使用本地会话:", err);
    const phone = session.getPhone();
    const localOk = session.hasWechatLogin() && !!phone;
    return {
      wechatBound: localOk,
      phoneBound: !!phone,
      canEnter: localOk,
      phone: phone || ""
    };
  }
}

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

async function syncUserProfileAfterBind() {
  const auth = await verifyServerAuth();
  if (!auth.phone) {
    throw new Error("请先绑定手机号");
  }

  await registerCustomerByPhone(auth.phone);

  const memberId = session.getMemberId();
  if (memberId) {
    try {
      const member = await api.getMember(memberId);
      const p = (member && member.profile) || {};
      const app = getApp();
      if (app && member && member.memberId && typeof app.applyUser === "function") {
        app.applyUser({
          phone: p.phone || auth.phone,
          name: p.name || "",
          city: p.city || "",
          mbti: p.mbti || "",
          bio: (member.values && member.values.personalityDesc) || "",
          customColor: app.globalData.customColor
        });
      }
    } catch (e) {
      /* 会员资料尚未登记 */
    }
  }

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

async function syncAfterPhoneBind() {
  return syncUserProfileAfterBind();
}

function isFullyBound() {
  const app = getApp();
  if (app && app.globalData.authReady && app.globalData.canEnter) {
    return true;
  }
  const authState = require("./auth-state");
  return authState.isLoggedIn();
}

module.exports = {
  verifyServerAuth,
  registerCustomerByPhone,
  syncUserProfileAfterBind,
  syncAfterPhoneBind,
  isFullyBound
};
