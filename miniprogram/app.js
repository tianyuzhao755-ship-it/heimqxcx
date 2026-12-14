const privacyPageBehavior = require("./behaviors/privacy-page");
const pageRegistry = require("./utils/page-registry");
const originalPage = Page;

/** 切换页面时加载画面至少展示的时长（ms） */
const PAGE_LOADING_MIN_MS = 1000;
/** 加载画面兜底：页面异常时最长展示时长（ms） */
const PAGE_LOADING_TIMEOUT_MS = 12000;

/**
 * 页面包装：
 * 1. onLoad 首帧前同步注入当前主题快照（pageStyle / uiTheme / 煤球色…），
 *    避免页面先用模块加载时的旧主题渲染一帧，再跳变成新主题（切页闪金色）。
 * 2. 同时预置导航尺寸，避免 onShow 才 setData 造成头部高度跳动。
 * 3. 登记 / 注销存活页面：主题切换时可推送到被缓存的 tab 页。
 */
Page = function (pageOptions) {
  const behaviors = pageOptions.behaviors || [];
  pageOptions.behaviors = [privacyPageBehavior].concat(behaviors);

  // 页面自己管理 pageLoading（如会员登记页的最短 2 秒加载画面）时不接管
  const pageData = pageOptions.data || {};
  const pageOwnsLoading = Object.prototype.hasOwnProperty.call(pageData, "pageLoading");
  const initialLoading = !!pageData.loading;
  pageOptions.data = {
    pageLoading: true,
    ...pageData,
    // 模块级 data 可能来自旧主题，拿到当前主题快照再显示。
    pageStyle: "opacity:0",
    themeReady: false
  };

  const rawOnLoad = pageOptions.onLoad;
  pageOptions.onLoad = function () {
    pageRegistry.register(this);
    try {
      const theme = require("./utils/theme");
      const nav = require("./utils/nav");
      const metrics = nav.getNavMetrics();
      // 切换页面：先播放至少 PAGE_LOADING_MIN_MS 的加载画面，页面准备好后再进入
      this._loadingStartedAt = Date.now();
      this._loadingMinMs = pageOwnsLoading ? 0 : PAGE_LOADING_MIN_MS;
      this._loadingFinished = false;
      if (!pageOwnsLoading) {
        // 把页面自身的 loading 状态镜像到遮罩：数据没就绪时显示加载画面。
        // 只在「首次就绪」前显示，之后的后台刷新不再遮挡页面。
        if (!this.__pageLoadingHooked) {
          this.__pageLoadingHooked = true;
          const rawSetData = this.setData.bind(this);
          this.setData = function (patch, callback) {
            if (
              patch &&
              typeof patch === "object" &&
              !Array.isArray(patch) &&
              Object.prototype.hasOwnProperty.call(patch, "loading") &&
              !Object.prototype.hasOwnProperty.call(patch, "pageLoading")
            ) {
              patch = Object.assign({}, patch);
              if (patch.loading) {
                if (!this._loadingFinished) patch.pageLoading = true;
              } else {
                this.finishPageLoading();
              }
            }
            return rawSetData(patch, callback);
          };
        }
      }
      // setData 在 onLoad 内完成：首次渲染就会带上正确主题，不闪旧色
      const bootPatch = {
        navStyle: metrics.headerStyle,
        heroPadStyle: metrics.heroPadStyle,
        ...theme.getPageThemeData(this)
      };
      if (!pageOwnsLoading) bootPatch.pageLoading = true;
      this.setData(bootPatch);
      // 页面没有自己的 loading 状态时，onLoad 结束即视为准备就绪（仍满足最短时长）
      if (!pageOwnsLoading && !initialLoading) this.finishPageLoading();
      // 兜底：页面异常时遮罩不会永远挡住操作
      if (!pageOwnsLoading) {
        if (this._pageLoadingTimeout) clearTimeout(this._pageLoadingTimeout);
        this._pageLoadingTimeout = setTimeout(() => {
          this._pageLoadingTimeout = null;
          if (this.data && this.data.pageLoading) this.setData({ pageLoading: false });
        }, PAGE_LOADING_TIMEOUT_MS);
        // Node 测试环境下不阻塞进程退出（小程序里没有 unref，做兼容判断）
        if (typeof this._pageLoadingTimeout.unref === "function") this._pageLoadingTimeout.unref();
      }
    } catch (e) {
      console.warn("[app] 首帧主题注入失败:", e);
    }
    if (typeof rawOnLoad === "function") {
      return rawOnLoad.apply(this, arguments);
    }
  };

  /**
   * 关闭加载画面：页面就绪 + 至少展示最短时长后才进入。
   * 重复调用无副作用。
   */
  function finishPageLoading() {
    if (this._loadingFinished) return;
    this._loadingFinished = true;
    if (this._pageLoadingTimeout) {
      clearTimeout(this._pageLoadingTimeout);
      this._pageLoadingTimeout = null;
    }
    const elapsed = Date.now() - (this._loadingStartedAt || Date.now());
    const wait = Math.max(0, (this._loadingMinMs || 0) - elapsed);
    if (this._loadingTimer) clearTimeout(this._loadingTimer);
    this._loadingTimer = setTimeout(() => {
      this._loadingTimer = null;
      if (this.data && this.data.pageLoading) this.setData({ pageLoading: false });
    }, wait);
    if (this._loadingTimer && typeof this._loadingTimer.unref === "function") {
      this._loadingTimer.unref();
    }
  }
  // 页面自己有同名方法（如会员登记页的最短 2 秒逻辑）时不覆盖
  if (typeof pageOptions.finishPageLoading !== "function") {
    pageOptions.finishPageLoading = finishPageLoading;
  }

  const rawOnShow = pageOptions.onShow;
  pageOptions.onShow = function () {
    try {
      const theme = require("./utils/theme");
      // 只在页面数据落后于最新主题时补齐（缓存页 / 切页），避免每次 onShow 都重复渲染造成跳动
      const stale =
        !this.data ||
        this.data.themeReady !== true ||
        this.data.themeVersion !== theme.getThemeVersion();
      if (stale) {
        this.setData(theme.getPageThemeData(this));
      }
      // 原生导航栏 / 窗口底色是每页独立的：缓存页切回时也要按当前皮肤重新刷一遍
      theme.applyChrome(theme.getUiTheme(), theme.getThemeColor());
    } catch (e) {}
    if (typeof rawOnShow === "function") {
      return rawOnShow.apply(this, arguments);
    }
  };
  const rawOnUnload = pageOptions.onUnload;
  pageOptions.onUnload = function () {
    pageRegistry.unregister(this);
    clearTimeout(this._pageLoadingTimeout);
    clearTimeout(this._loadingTimer);
    if (typeof rawOnUnload === "function") {
      return rawOnUnload.apply(this, arguments);
    }
  };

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
    // 启动时只应用缓存的皮肤，不再走 applyUiTheme：
    // 它会广播给所有页面并重置强调色，冷启动时会把用户选的煤球色覆盖掉，看起来像「主题还是旧的」。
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
          name: p.coalNickname || p.name,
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
          name: p.coalNickname || p.name,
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
