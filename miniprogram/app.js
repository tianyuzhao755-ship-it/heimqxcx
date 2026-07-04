const session = require("./utils/session");
const memberSession = require("./utils/member-session");
const wechatAuth = require("./utils/wechat-auth");
const privacyAuth = require("./utils/privacy-auth");

App({
  globalData: {
    user: null,
    cachedMember: null,
    coalLevel: 1,
    coalXp: 0,
    customColor: "#D9FF00",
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
    const accountSync = require("./utils/account-sync");
    nav.initNavMetrics(this);
    const accent = theme.applyTheme(theme.getThemeColor());
    this.globalData.customColor = accent;
    this.globalData.coalBallImage = theme.getCoalBallImage(accent);
    wx.setBackgroundColor({
      backgroundColor: "#0a0a0a",
      backgroundColorTop: "#0a0a0a",
      backgroundColorBottom: "#0a0a0a"
    });
    this.globalData.profileBound = session.hasMemberProfile();
    privacyAuth.install();

    wechatAuth.ensureWechatLogin().catch((err) => {
      console.warn("微信静默登录失败:", err);
    });
    if (session.hasBoundPhone()) {
      this.refreshUser();
    }
  },

  refreshUser() {
    const api = require("./utils/api");
    this.globalData.profileBound = session.hasMemberProfile();

    return memberSession.resolveMember(api)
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
        return resolved.member;
      })
      .catch((err) => {
        console.warn("加载会员资料失败:", err);
        if (memberSession.isMemberNotFoundError(err)) {
          session.clearMemberSession();
        }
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
        if (!resolved) return null;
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
        return resolved.member;
      })
      .catch((err) => {
        console.warn("加载用户资料失败:", err);
        return null;
      });
  },

  applyUser(user) {
    if (!user) return;
    const theme = require("./utils/theme");
    this.globalData.user = user;
    this.globalData.coalLevel = user.coalLevel || 1;
    this.globalData.coalXp = user.coalXp || 0;
    const accent = user.customColor
      ? theme.normalizeColor(user.customColor)
      : theme.getThemeColor();
    this.globalData.customColor = accent;
    this.globalData.profileBound = !!(session.getMemberId() || (user.phone && session.getPhone()));
    theme.applyTheme(this.globalData.customColor);
    try {
      wx.setStorageSync("customColor", this.globalData.customColor);
    } catch (e) {}
  },

  setCoalStats(level, xp) {
    this.globalData.coalLevel = level;
    this.globalData.coalXp = xp;
  }
});
