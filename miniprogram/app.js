const privacyPageBehavior = require("./behaviors/privacy-page");
const originalPage = Page;
Page = function (pageOptions) {
  const behaviors = pageOptions.behaviors || [];
  pageOptions.behaviors = [privacyPageBehavior].concat(behaviors);
  return originalPage(pageOptions);
};

const session = require("./utils/session");
const memberSession = require("./utils/member-session");
const wechatAuth = require("./utils/wechat-auth");
const authState = require("./utils/auth-state");
const privacyAuth = require("./utils/privacy-auth");

App({
  globalData: {
    user: null,
    cachedMember: null,
    coalLevel: 1,
    coalXp: 0,
    customColor: "#5C1818",
    uiTheme: "yellow",
    tuesdayMatch: null,
    profileBound: false,
    wechatBound: false,
    phoneBound: false,
    canEnter: false,
    authReady: false
  },

  onLaunch() {
    const theme = require("./utils/theme");
    const nav = require("./utils/nav");
    nav.initNavMetrics(this);

    const cachedSkin = theme.getUiTheme();
    this.globalData.uiTheme = cachedSkin;
    theme.applyUiTheme(cachedSkin);

    const accent = theme.applyTheme(theme.getThemeColor());
    this.globalData.customColor = accent;
    this.globalData.coalBallImage = theme.getCoalBallImage(accent);

    privacyAuth.install();
    authState.syncGlobalAuth(this);

    const config = require("./utils/config");
    this.globalData.apiBase = config.getApiBase();
    // 煤球小屋 AI：启动时初始化云开发；超时只打日志，不永久禁用 wx.cloud
    try {
      const coalAi = require("./utils/coal-ai-chat");
      coalAi.initCloud();
    } catch (e) {
      console.warn("[app] coal cloud init skipped:", e);
    }
    if (typeof wx.onUnhandledRejection === "function") {
      wx.onUnhandledRejection((res) => {
        const reason = (res && res.reason) || {};
        const msg = String(reason.message || reason.errMsg || reason || "");
        if (/^timeout$/i.test(msg.trim()) || /cloud.*timeout|TIMEOUT/i.test(msg)) {
          console.warn("[app] ignored cloud/runtime timeout:", msg);
        }
      });
    }

    this.refreshAuthState().catch((err) => {
      console.warn("启动登录态同步失败:", err);
    });
  },

  refreshAuthState() {
    authState.syncGlobalAuth(this);
    return wechatAuth
      .refreshBindState()
      .catch((err) => {
        console.warn("启动登录态同步失败:", err);
        return null;
      })
      .then((auth) => {
        authState.syncGlobalAuth(this);
        if (auth && auth.canEnter) {
          return this.refreshUser();
        }
        return null;
      });
  },

  refreshCoalGrowth(identity) {
    const api = require("./utils/api");
    const coalGrowth = require("./utils/coal-growth");
    const id = identity || {
      memberId: session.getMemberId(),
      phone: session.getPhone()
    };
    // 启动时拉一次服务端兜底；平时以本地为准
    return coalGrowth
      .fetchAndSync(api, id, { app: this, toast: false, pullRemote: true, protectFresher: true })
      .catch((err) => {
        console.warn("同步煤球经验失败:", err);
        return null;
      });
  },

  refreshUser() {
    const api = require("./utils/api");
    this.globalData.profileBound = session.hasMemberProfile();

    return memberSession
      .resolveMember(api)
      .then((resolved) => {
        if (!resolved) {
          return this.refreshCoalUser();
        }
        const p = resolved.member.profile || {};
        this.applyUser({
          phone: p.phone,
          name: p.name,
          city: p.city,
          mbti: p.mbti,
          bio: (resolved.member.values && resolved.member.values.personalityDesc) || "",
          customColor: this.globalData.customColor
        });
        this.globalData.profileBound = true;
        authState.syncGlobalAuth(this);
        return this.refreshCoalGrowth({
          memberId: resolved.memberId || session.getMemberId(),
          phone: (p && p.phone) || session.getPhone()
        }).then(() => resolved.member);
      })
      .catch((err) => {
        console.warn("加载会员资料失败:", err);
        if (memberSession.isMemberNotFoundError(err)) {
          session.clearMemberSession();
        }
        authState.syncGlobalAuth(this);
        return this.refreshCoalUser();
      });
  },

  refreshCoalUser() {
    if (!session.hasBoundPhone()) {
      return Promise.resolve(null);
    }
    const api = require("./utils/api");
    return memberSession
      .resolveMember(api)
      .then((resolved) => {
        if (!resolved) {
          return this.refreshCoalGrowth();
        }
        const p = resolved.member.profile || {};
        this.applyUser({
          phone: p.phone,
          name: p.name,
          city: p.city,
          mbti: p.mbti,
          bio: (resolved.member.values && resolved.member.values.personalityDesc) || "",
          customColor: this.globalData.customColor
        });
        this.globalData.profileBound = true;
        authState.syncGlobalAuth(this);
        return this.refreshCoalGrowth({
          memberId: resolved.memberId || session.getMemberId(),
          phone: (p && p.phone) || session.getPhone()
        }).then(() => resolved.member);
      })
      .catch((err) => {
        console.warn("加载用户资料失败:", err);
        return this.refreshCoalGrowth();
      });
  },

  applyUser(user) {
    if (!user) return;
    const theme = require("./utils/theme");
    this.globalData.user = user;
    if (user.coalLevel != null) {
      this.globalData.coalLevel = user.coalLevel;
    } else if (!this.globalData.coalLevel) {
      this.globalData.coalLevel = 1;
    }
    if (user.coalXp != null) {
      this.globalData.coalXp = user.coalXp;
    } else if (this.globalData.coalXp == null) {
      this.globalData.coalXp = 0;
    }
    const accent = user.customColor
      ? theme.normalizeColor(user.customColor)
      : theme.getThemeColor();
    this.globalData.customColor = accent;
    this.globalData.profileBound = !!(session.getMemberId() || (user.phone && session.getPhone()));
    theme.applyTheme(this.globalData.customColor);
    try {
      wx.setStorageSync("customColor", this.globalData.customColor);
    } catch (e) {}
    authState.syncGlobalAuth(this);
  },

  setCoalStats(level, xp) {
    this.globalData.coalLevel = level;
    this.globalData.coalXp = xp;
  }
});
