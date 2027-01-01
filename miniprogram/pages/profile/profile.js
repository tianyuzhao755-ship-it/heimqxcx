const api = require("../../utils/api");
const memberAccess = require("../../utils/member-access");
const theme = require("../../utils/theme");
const coalAvatars = require("../../utils/coal-avatars");
const nav = require("../../utils/nav");
const session = require("../../utils/session");
const memberForm = require("../../utils/member-form");
const memberSession = require("../../utils/member-session");
const wechatAuth = require("../../utils/wechat-auth");
const accountSync = require("../../utils/account-sync");
const memberCache = require("../../utils/member-cache");
const glowEffects = require("../../utils/glow-effects");
const authState = require("../../utils/auth-state");
const authPending = require("../../utils/auth-pending");
const { isAssessmentCompleted, mapAssessmentResult } = require("../../utils/quiz");
const { computeMemberActivityStats } = require("../../utils/social-activity");
const coalGrowth = require("../../utils/coal-growth");
const taiyuanCheckins = require("../../utils/taiyuan-checkins");
const taiyuanAlbum = require("../../utils/taiyuan-album");

const AUTH_SHEET_MS = 340;
const LOGOUT_SHEET_MS = 340;
// data 在模块首次加载时求值：这里用当前主题，onLoad 前还会再注入一次最新主题
const INITIAL_COLOR = theme.getThemeColor();

const SWIPE_BUBBLE_TIPS = [
  "左右滑一滑，换颗煤球点燃不同焰色",
  "滑动切换煤球，背景与外圈会一起燃烧",
  "八种煤球无限轮播，滑一下试试",
  "填充不同煤球，外圈光晕跟着变色",
  "煤球轮播中…循环切换主题与燃烧感",
  "长按煤球，挑选喜欢的外圈特效（4 种）"
];

const BUBBLE_SHOW_MS = 6500;
const AVATAR_SIZE_RPX = 286;
const CAROUSEL_MS = 420;
const LONG_PRESS_MS = 520;
const GLOW_SHEET_MS = 340;

function getPresets() {
  return coalAvatars.getCoalBallPresets();
}

function getBurnTheme(color) {
  return coalAvatars.getBurnMeta(color);
}

function buildColorPresets(selected) {
  const accent = theme.normalizeColor(selected);
  return theme.COLOR_PRESETS.map((item) => ({
    color: item.color,
    label: item.label,
    selected: theme.normalizeColor(item.color) === accent
  }));
}

function currentThemeIndex(color) {
  const accent = theme.normalizeColor(color);
  const idx = getPresets().findIndex(
    (item) => theme.normalizeColor(item.color) === accent
  );
  return idx >= 0 ? idx : 0;
}

function mapSlide(item, slideKey) {
  return {
    color: item.color,
    label: item.label,
    image: item.image,
    burnId: item.burnId,
    burnAnim: item.burnAnim,
    slideKey
  };
}

function buildThemeSlides() {
  const presets = getPresets();
  const base = presets.map((item, i) => mapSlide(item, `real-${i}`));
  if (base.length <= 1) return base;
  return [
    mapSlide(presets[presets.length - 1], "clone-last"),
    ...base,
    mapSlide(presets[0], "clone-first")
  ];
}

function realIndexFromCarousel(carouselIndex) {
  const n = getPresets().length;
  if (n <= 1) return 0;
  let idx = carouselIndex - 1;
  if (idx < 0) idx = n - 1;
  if (idx >= n) idx = 0;
  return idx;
}

function carouselIndexFromReal(realIndex) {
  const n = getPresets().length;
  if (n <= 1) return 0;
  return realIndex + 1;
}

function randomBubbleTip() {
  return SWIPE_BUBBLE_TIPS[Math.floor(Math.random() * SWIPE_BUBBLE_TIPS.length)];
}

function getXpProgressPercent(coalXp, xpPerLevel) {
  const xp = coalGrowth.normalizeXp(coalXp);
  const cap = parseInt(xpPerLevel, 10) || coalGrowth.XP_PER_LEVEL;
  if (cap <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((xp / cap) * 100)));
}

function maskPhone(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.length === 11) {
    return digits.slice(0, 3) + "****" + digits.slice(7);
  }
  return digits || "已登录";
}

function avatarFrameStyle(color) {
  return coalAvatars.avatarFrameStyle(color);
}

Page({
  data: {
    profileAccessGranted: false,
    name: "嘿！煤球君",
    memberNo: "",
    city: "成都",
    mbti: "INFJ",
    bio: "",
    ageGroup: "95后",
    coalLevel: 1,
    coalXp: 0,
    coalXpPercent: 0,
    levelTitle: coalGrowth.getLevelTitle(1),
    levelTitleShort: coalGrowth.getLevelTitleShort(1),
    levelEmoji: coalGrowth.getLevelEmoji(1),
    xpPerLevel: coalGrowth.XP_PER_LEVEL,
    ...theme.getPageThemeData({ route: "pages/profile/profile" }),
    colorPresets: buildColorPresets(INITIAL_COLOR),
    profileCompleteRate: 0,
    quizBadge: "去测测",
    quizCompleted: false,
    stats: { eventsJoined: 0, peopleMet: 0, matchesSuccess: 0 },
    checkinCount: "—",
    hasNewCheckins: false,
    navStyle: "",
    themeSlides: buildThemeSlides(),
    carouselIndex: carouselIndexFromReal(currentThemeIndex(INITIAL_COLOR)),
    carouselTranslate: 0,
    carouselAnim: false,
    coverHintDismissed: false,
    swipeBubbleVisible: false,
    swipeBubbleText: "",
    swipeBubbleAnim: "",
    avatarFrameStyle: avatarFrameStyle(INITIAL_COLOR),
    frameBurnStyle: coalAvatars.frameBurnStyle(INITIAL_COLOR),
    frameBurnId: getBurnTheme(INITIAL_COLOR).id,
    frameBurnAnim: getBurnTheme(INITIAL_COLOR).anim,
    frameBurnPulse: false,
    glowEffectId: glowEffects.getGlowEffectId(),
    glowEffectClass: glowEffects.glowEffectClass(),
    glowEffects: glowEffects.buildGlowEffectList(),
    glowSheetVisible: false,
    glowSheetAnim: "",
    avatarPressing: false,
    needsPhone: true,
    loadingProfile: true,
    authSheetVisible: false,
    authSheetAnim: "",
    authSheetOpenStep: "auto",
    logoutSheetVisible: false,
    logoutSheetAnim: "",
    loggedInPhoneLabel: ""
  },

  onLoad() {
    nav.syncNavBar(this);
    theme.syncPageTheme(this);
    this._slideWidthPx = 0;
    this._carouselDragPx = 0;
    this._unsubscribeAvatarTheme = theme.subscribe(() => {
      if (this._applyingAvatarTheme) return;
      const color = theme.getThemeColor();
      const burn = getBurnTheme(color);
      this.clearCarouselLoopTimer();
      this.syncCarouselToTheme(color, false);
      this.setData({
        colorPresets: buildColorPresets(color),
        avatarFrameStyle: avatarFrameStyle(color),
        frameBurnStyle: coalAvatars.frameBurnStyle(color),
        frameBurnId: burn.id,
        frameBurnAnim: burn.anim
      });
    });
  },

  onReady() {
    this.measureSlideWidth(() => {
      this.syncCarouselToTheme(theme.getThemeColor(), false);
    });
  },

  onHide() {
    this._profileAccessGeneration = (this._profileAccessGeneration || 0) + 1;
    this.setData({ profileAccessGranted: false });
    this.clearSwipeBubbleTimer();
    this.clearLongPressTimer();
    this.clearPressFeedbackTimer();
    this.clearGlowSheetTimer();
    if (this.data.glowSheetVisible) {
      this.setData({ glowSheetVisible: false, glowSheetAnim: "" });
    }
    if (this.data.authSheetVisible) {
      this.setData({ authSheetVisible: false, authSheetAnim: "" });
    }
    if (this.data.logoutSheetVisible) {
      this.setData({ logoutSheetVisible: false, logoutSheetAnim: "" });
    }
  },

  onUnload() {
    if (this._unsubscribeAvatarTheme) this._unsubscribeAvatarTheme();
    this.clearSwipeBubbleTimer();
    this.clearCarouselLoopTimer();
    this.clearLongPressTimer();
    this.clearPressFeedbackTimer();
    this.clearGlowSheetTimer();
    if (this._burnPulseTimer) clearTimeout(this._burnPulseTimer);
    if (this._authSheetTimer) clearTimeout(this._authSheetTimer);
    if (this._logoutSheetTimer) clearTimeout(this._logoutSheetTimer);
  },

  clearLongPressTimer() {
    if (this._longPressTimer) {
      clearTimeout(this._longPressTimer);
      this._longPressTimer = null;
    }
  },

  clearPressFeedbackTimer() {
    if (this._pressFeedbackTimer) {
      clearTimeout(this._pressFeedbackTimer);
      this._pressFeedbackTimer = null;
    }
  },

  clearGlowSheetTimer() {
    if (this._glowSheetTimer) {
      clearTimeout(this._glowSheetTimer);
      this._glowSheetTimer = null;
    }
  },

  noop() {},

  measureSlideWidth(done) {
    const applyFallback = () => {
      try {
        const { getWindowInfo } = require("../../utils/device");
        const sys = getWindowInfo();
        this._slideWidthPx = (AVATAR_SIZE_RPX / 750) * sys.windowWidth;
      } catch (e) {
        this._slideWidthPx = (AVATAR_SIZE_RPX / 750) * 375;
      }
    };

    wx.nextTick(() => {
      const query = wx.createSelectorQuery().in(this);
      query
        .select(".avatar-carousel-slide")
        .boundingClientRect((rect) => {
          if (rect && rect.width > 0) {
            this._slideWidthPx = rect.width;
          } else {
            applyFallback();
          }
          if (typeof done === "function") done();
          else this.syncCarouselTranslate(false);
        })
        .exec();
    });
  },

  normalizeCarouselPosition() {
    const slides = this.data.themeSlides || [];
    const n = getPresets().length;
    if (n <= 1 || slides.length <= 2) return false;

    const index = this.data.carouselIndex || 0;
    let target = null;
    if (index <= 0) target = n;
    else if (index >= slides.length - 1) target = 1;
    if (target === null) return false;

    this._carouselDragPx = 0;
    const slideW = this._slideWidthPx || 86;
    this.setData({
      carouselIndex: target,
      carouselAnim: false,
      carouselTranslate: -target * slideW
    });
    return true;
  },

  clearCarouselLoopTimer() {
    if (this._carouselLoopTimer) {
      clearTimeout(this._carouselLoopTimer);
      this._carouselLoopTimer = null;
    }
  },

  syncCarouselTranslate(animate) {
    const slideW = this._slideWidthPx || 86;
    const index = this.data.carouselIndex || 0;
    const drag = this._carouselDragPx || 0;
    this.setData({
      carouselAnim: !!animate,
      carouselTranslate: -index * slideW + drag
    });
  },

  syncCarouselToTheme(color, animate) {
    const real = currentThemeIndex(color);
    this._carouselDragPx = 0;
    this.setData({ carouselIndex: carouselIndexFromReal(real) });
    this.syncCarouselTranslate(animate);
  },

  applyThemeFromRealIndex(realIndex, options = {}) {
    const preset = getPresets()[realIndex];
    if (!preset) return;
    const next = theme.normalizeColor(preset.color);
    const burn = getBurnTheme(next);
    this._applyingAvatarTheme = true;
    try { theme.applyTheme(next); } finally { this._applyingAvatarTheme = false; }
    this.setData({
      customColor: next,
      pageStyle: theme.toPageStyle(next),
      themeLabel: preset.label,
      colorPresets: buildColorPresets(next),
      avatarFrameStyle: avatarFrameStyle(next),
      frameBurnStyle: coalAvatars.frameBurnStyle(next),
      frameBurnId: burn.id,
      frameBurnAnim: burn.anim,
      frameBurnPulse: !!options.pulse
    });
    if (options.pulse) {
      if (this._burnPulseTimer) clearTimeout(this._burnPulseTimer);
      this._burnPulseTimer = setTimeout(() => {
        this.setData({ frameBurnPulse: false });
      }, 720);
    }
  },

  goToCarouselIndex(targetIndex, animate) {
    const slides = this.data.themeSlides || [];
    const n = getPresets().length;
    if (!slides.length) return;

    this.clearCarouselLoopTimer();

    let index = targetIndex;
    if (n <= 1) {
      index = 0;
    } else {
      index = Math.max(0, Math.min(slides.length - 1, index));
    }

    this._carouselDragPx = 0;
    const slideW = this._slideWidthPx || 86;
    const realIdx = realIndexFromCarousel(index);
    const preset = getPresets()[realIdx];
    if (!preset) return;

    const nextColor = theme.normalizeColor(preset.color);
    const burn = getBurnTheme(nextColor);
    this._applyingAvatarTheme = true;
    try { theme.applyTheme(nextColor); } finally { this._applyingAvatarTheme = false; }
    // Keep the current tab instance in step with the exact carousel slide.
    // Other cached tab instances continue to receive the shared theme broadcast.
    try {
      const tabBar = typeof this.getTabBar === "function" && this.getTabBar();
      if (tabBar && typeof tabBar.setData === "function") tabBar.setData({ coalMain: preset.image });
    } catch (e) {}
    this.setData({
      carouselIndex: index,
      carouselAnim: !!animate,
      carouselTranslate: -index * slideW,
      customColor: nextColor,
      pageStyle: theme.toPageStyle(nextColor),
      themeLabel: preset.label,
      colorPresets: buildColorPresets(nextColor),
      avatarFrameStyle: avatarFrameStyle(nextColor),
      frameBurnStyle: coalAvatars.frameBurnStyle(nextColor),
      frameBurnId: burn.id,
      frameBurnAnim: burn.anim,
      frameBurnPulse: !!animate
    });

    if (animate) {
      if (this._burnPulseTimer) clearTimeout(this._burnPulseTimer);
      this._burnPulseTimer = setTimeout(() => {
        this.setData({ frameBurnPulse: false });
      }, 720);
    }

    if (!animate || n <= 1) return;

    this._carouselLoopTimer = setTimeout(() => {
      this._carouselLoopTimer = null;
      let jump = null;
      if (index === 0) jump = n;
      else if (index === slides.length - 1) jump = 1;
      if (jump === null) return;
      this._carouselDragPx = 0;
      this.setData({
        carouselIndex: jump,
        carouselAnim: false,
        carouselTranslate: -jump * slideW
      });
    }, CAROUSEL_MS + 48);
  },

  clearSwipeBubbleTimer() {
    if (this._swipeBubbleTimer) {
      clearTimeout(this._swipeBubbleTimer);
      this._swipeBubbleTimer = null;
    }
    if (this._swipeBubbleHideTimer) {
      clearTimeout(this._swipeBubbleHideTimer);
      this._swipeBubbleHideTimer = null;
    }
  },

  scheduleSwipeBubble() {
    this.clearSwipeBubbleTimer();
    this._swipeBubbleTimer = setTimeout(() => {
      this.setData({
        swipeBubbleVisible: true,
        swipeBubbleText: randomBubbleTip(),
        swipeBubbleAnim: "fade-in"
      });
      this._swipeBubbleHideTimer = setTimeout(() => {
        this.setData({ swipeBubbleAnim: "fade-out" });
        setTimeout(() => {
          this.setData({ swipeBubbleVisible: false, swipeBubbleAnim: "" });
        }, 320);
      }, BUBBLE_SHOW_MS);
    }, 900);
  },

  hideSwipeBubble() {
    this.clearSwipeBubbleTimer();
    if (!this.data.swipeBubbleVisible) return;
    this.setData({ swipeBubbleAnim: "fade-out" });
    setTimeout(() => {
      this.setData({ swipeBubbleVisible: false, swipeBubbleAnim: "" });
    }, 280);
  },

  onShow() {
    const generation = this._profileAccessGeneration = (this._profileAccessGeneration || 0) + 1;
    this.setData({ profileAccessGranted: false });
    memberAccess.ensureWritable().then(() => {
      if (generation !== this._profileAccessGeneration) return;
      this.setData({ profileAccessGranted: true });
      this.showAllowedProfile();
    }).catch(err => {
      if (generation !== this._profileAccessGeneration) return;
      if (err && err.code === "MEMBER_DISABLED") {
        wx.switchTab({ url: "/pages/home/home", success: () => wx.showToast({ title: err.message || "账号已禁用，请联系管理员", icon: "none" }) });
        return;
      }
      // 账号校验暂不可用时允许打开只读页面，以便恢复登录；写操作仍独立校验。
      this.setData({ profileAccessGranted: true });
      this.showAllowedProfile();
    });
  },

  showAllowedProfile() {
    const color = theme.syncPageTheme(this);
    const real = theme.getCoalThemeIndex();
    const glowId = glowEffects.getGlowEffectId();
    const burn = getBurnTheme(color);
    this.setData({
      themeSlides: buildThemeSlides(),
      carouselIndex: carouselIndexFromReal(real),
      colorPresets: buildColorPresets(color),
      avatarFrameStyle: avatarFrameStyle(color),
      frameBurnStyle: coalAvatars.frameBurnStyle(color),
      frameBurnId: burn.id,
      frameBurnAnim: burn.anim,
      frameBurnPulse: false,
      glowEffectId: glowId,
      glowEffectClass: glowEffects.glowEffectClass(glowId),
      glowEffects: glowEffects.buildGlowEffectList(glowId)
    });
    this.syncCarouselTranslate(false);
    this.measureSlideWidth(() => this.syncCarouselToTheme(theme.getThemeColor(), false));
    nav.syncNavBar(this);
    if (typeof this.getTabBar === "function" && this.getTabBar()) {
      this.getTabBar().setData({ selected: 2 });
    }
    Promise.resolve(this.loadUser())
      .finally(() => {
        this.syncCoalGrowth();
        this.tryAutoOpenBindSheet();
        this.loadCheckinCount();
      });
    this.loadActivityStats();
    this.scheduleSwipeBubble();
  },

  onSelectUiTheme(e) {
    const skin = (e.currentTarget.dataset && e.currentTarget.dataset.skin) || "";
    const next = theme.normalizeSkin(skin);
    if (next === theme.getUiTheme()) return;
    theme.applyUiTheme(next);
    // 切换后统一以「当前主题色」为准，避免再从轮盘索引反推颜色造成二次跳变
    const color = theme.getThemeColor();
    const real = theme.getCoalThemeIndex();
    const burn = getBurnTheme(color);
    this.setData({
      uiTheme: next,
      customColor: color,
      pageStyle: theme.toPageStyle(color),
      themeLabel: theme.getThemeLabel(color),
      colorPresets: buildColorPresets(color),
      avatarFrameStyle: avatarFrameStyle(color),
      frameBurnStyle: coalAvatars.frameBurnStyle(color),
      frameBurnId: burn.id,
      frameBurnAnim: burn.anim,
      frameBurnPulse: false,
      themeSlides: buildThemeSlides(),
      carouselIndex: carouselIndexFromReal(real)
    });
    this.syncCarouselTranslate(false);
    theme.syncTabBarTheme(color);
    theme.applyChrome(next, color);
    wx.showToast({
      title: next === "dark" ? "已切换经典黑" : "已切换毛绒金",
      icon: "none"
    });
  },

  /** 未绑定 / 未登录：进入「我的」自动弹出微信绑定 */
  tryAutoOpenBindSheet() {
    let forceAuth = false;
    try {
      forceAuth = wx.getStorageSync("coal_force_auth_sheet") === "1";
      if (forceAuth) wx.removeStorageSync("coal_force_auth_sheet");
    } catch (e) {}
    const needBind =
      !authState.isLoggedIn() || !!this.data.needsPhone || forceAuth || authPending.hasPending();
    if (!needBind) return;
    wx.nextTick(() => {
      if (!this.data.authSheetVisible) {
        this.openAuthSheet();
      }
    });
  },

  syncCoalGrowth() {
    const app = getApp();
    const paintLocal = () => {
      const memberId = session.getMemberId();
      const phone = session.getPhone();
      const cached = coalGrowth.loadGrowthCache(memberId, phone);
      const raw = cached || {
        coalLevel: app.globalData.coalLevel || 1,
        coalXp: app.globalData.coalXp || 0
      };
      this.applyCoalGrowth(raw);
    };
    paintLocal();
    return memberSession
      .resolveMember(api)
      .then((resolved) => {
        const memberId = (resolved && resolved.memberId) || session.getMemberId();
        const phone =
          (resolved &&
            resolved.member &&
            resolved.member.profile &&
            resolved.member.profile.phone) ||
          session.getPhone();
        if (!memberId && !phone) {
          paintLocal();
          return null;
        }
        return coalGrowth.fetchAndSync(api, { memberId, phone }, {
          toast: false,
          pullRemote: false,
          protectFresher: true,
          onSync: (payload) => this.applyCoalGrowth(payload)
        });
      })
      .catch((err) => {
        console.warn("[profile] coal growth:", err);
        paintLocal();
      });
  },

  applyCoalGrowth(raw) {
    if (!raw) return null;
    if (raw.ok === false) return null;
    const hasLevel =
      raw.coalLevel != null ||
      raw.level != null ||
      raw.coalXp != null ||
      raw.xp != null;
    if ((raw.skipped || raw.awarded === false) && !hasLevel) return null;
    const growth = coalGrowth.formatGrowthPayload(raw);
    const app = getApp();
    const current = {
      coalLevel: app.globalData.coalLevel || 1,
      coalXp: app.globalData.coalXp || 0
    };
    if (
      !growth.xpGained &&
      !coalGrowth.isFresherGrowth(growth, current) &&
      (current.coalXp > 0 || current.coalLevel > 1)
    ) {
      const kept = coalGrowth.formatGrowthPayload(current);
      const color = this.data.customColor || theme.getThemeColor();
      this.setData({
        coalLevel: kept.coalLevel,
        coalXp: kept.coalXp,
        coalXpPercent: getXpProgressPercent(kept.coalXp, kept.xpPerLevel),
        levelTitle: kept.levelTitle,
        levelTitleShort: kept.levelTitleShort,
        levelEmoji: kept.levelEmoji,
        xpPerLevel: kept.xpPerLevel,
        avatarFrameStyle: avatarFrameStyle(color)
      });
      return kept;
    }
    const memberId = session.getMemberId();
    const phone = session.getPhone();
    coalGrowth.syncToApp(app, growth, { memberId, phone });
    const color = this.data.customColor || theme.getThemeColor();
    this.setData({
      coalLevel: growth.coalLevel,
      coalXp: growth.coalXp,
      coalXpPercent: getXpProgressPercent(growth.coalXp, growth.xpPerLevel),
      levelTitle: growth.levelTitle,
      levelTitleShort: growth.levelTitleShort,
      levelEmoji: growth.levelEmoji,
      xpPerLevel: growth.xpPerLevel,
      avatarFrameStyle: avatarFrameStyle(color)
    });
    return growth;
  },

  syncLoginSession() {
    return wechatAuth
      .ensureWechatLogin()
      .catch(() => {})
      .then(() => accountSync.verifyServerAuth().catch(() => null));
  },

  loadUser() {
    const seq = (this._loadSeq = (this._loadSeq || 0) + 1);
    const cached = memberCache.getMember();
    const activeId = session.getMemberId();
    const activePhone = session.normalizePhone(session.getPhone());
    const cachedPhone = session.normalizePhone(cached && cached.profile && cached.profile.phone);
    const hasCache = !!(cached && cached.memberId && (!activeId || cached.memberId === activeId) &&
      (!activePhone || !cachedPhone || activePhone === cachedPhone));

    if (hasCache) {
      this.applyMemberData(cached);
    } else if (!session.getMemberId() && !session.getPhone()) {
      this.setUnboundState();
      return Promise.resolve();
    } else {
      this.setData({ loadingProfile: true });
    }

    const applyResolved = (resolved) => {
      if (seq !== this._loadSeq) return;
      if (resolved && resolved.member) {
        this.applyMemberData(resolved.member);
        return;
      }
      if (!hasCache) this.setUnboundState();
    };

    const loadMemberProfile = () => {
      if (!session.getMemberId() && !session.getPhone()) {
        if (!hasCache) applyResolved(null);
        return Promise.resolve();
      }
      return memberSession
        .resolveMember(api)
        .then((resolved) => applyResolved(resolved))
        .catch((err) => {
          if (seq !== this._loadSeq) return;
          console.warn("加载会员资料失败:", err);
          if (hasCache) {
            this.setData({ loadingProfile: false });
            return;
          }
          const memberId = session.getMemberId();
          if (!memberId) {
            this.setUnboundState();
            return;
          }
          return api
            .getMember(memberId)
            .then((member) => {
              if (seq !== this._loadSeq) return;
              if (member && member.memberId) {
                this.applyMemberData(member);
                return;
              }
              this.setUnboundState();
            })
            .catch(() => {
              if (!hasCache) this.setUnboundState();
            });
        });
    };

    return this.syncLoginSession()
      .catch(() => null)
      .then(() => loadMemberProfile());
  },

  applyMemberData(member) {
    const p = member.profile || {};
    let quizResult = { title: "去测测" };
    let quizCompleted = false;
    try {
      quizResult = mapAssessmentResult(member.assessment);
      quizCompleted = isAssessmentCompleted(member.assessment);
    } catch (err) {
      console.warn("测评结果解析失败:", err);
    }
    memberSession.persistMember(member);
    memberCache.saveMember(member);
    getApp().applyUser({
      phone: p.phone,
      name: p.coalNickname || p.name,
      city: p.city,
      mbti: p.mbti,
      bio: (member.values && member.values.personalityDesc) || "",
      customColor: theme.getThemeColor()
    });
    const color = theme.getThemeColor();
    const burn = getBurnTheme(color);
    const prevStats = this.data.stats || {};
    this.setData({
      loadingProfile: false,
      needsPhone: false,
      name: p.coalNickname || p.name || "嘿！煤球君",
      memberNo:
        member.memberNo != null && Number(member.memberNo) > 0
          ? String(member.memberNo)
          : "",
      city: p.city || "",
      mbti: p.mbti || "",
      bio: (member.values && member.values.personalityDesc) || "",
      ageGroup: p.birthYear ? `${String(p.birthYear).slice(-2)}后` : "",
      customColor: color,
      pageStyle: theme.toPageStyle(color),
      themeLabel: coalAvatars.presetByColor(color).label,
      colorPresets: buildColorPresets(color),
      avatarFrameStyle: avatarFrameStyle(color),
      frameBurnStyle: coalAvatars.frameBurnStyle(color),
      frameBurnId: burn.id,
      frameBurnAnim: burn.anim,
      profileCompleteRate: memberForm.computeProfileCompleteness(member),
      quizBadge: quizCompleted ? quizResult.title : "去测测",
      quizCompleted,
      stats: {
        eventsJoined: prevStats.eventsJoined || 0,
        peopleMet: prevStats.peopleMet || 0,
        matchesSuccess: prevStats.matchesSuccess || 0
      }
    });
    this.syncCoalGrowth();
  },

  setUnboundState() {
    const color = theme.getThemeColor();
    const burn = getBurnTheme(color);
    const hasLocalProfile = !!(session.getMemberId() || session.getPhone());
    this.setData({
      loadingProfile: false,
      needsPhone: !hasLocalProfile,
      profileCompleteRate: 0,
      quizBadge: "去测测",
      quizCompleted: false,
      memberNo: "",
      customColor: color,
      pageStyle: theme.toPageStyle(color),
      themeLabel: coalAvatars.presetByColor(color).label,
      colorPresets: buildColorPresets(color),
      avatarFrameStyle: avatarFrameStyle(color),
      frameBurnStyle: coalAvatars.frameBurnStyle(color),
      frameBurnId: burn.id,
      frameBurnAnim: burn.anim,
      stats: { eventsJoined: 0, peopleMet: 0, matchesSuccess: 0 }
    });
  },

  onAvatarTouchStart(e) {
    this.hideSwipeBubble();
    this.clearCarouselLoopTimer();
    if (!this.data.carouselAnim) {
      this.normalizeCarouselPosition();
    }
    this._avatarTouchX = e.touches[0].clientX;
    this._avatarTouchY = e.touches[0].clientY;
    this._avatarSwiping = true;
    this._avatarMoved = false;
    this._longPressTriggered = false;
    this._carouselDragPx = 0;
    this.setData({ carouselAnim: false, avatarPressing: false });
    this.clearLongPressTimer();
    this.clearPressFeedbackTimer();
    this._pressFeedbackTimer = setTimeout(() => {
      if (this._avatarSwiping && !this._longPressTriggered) {
        this.setData({ avatarPressing: true });
      }
    }, 180);
    this._longPressTimer = setTimeout(() => {
      this.setData({ coverHintDismissed: true });
      this._longPressTriggered = true;
      this._avatarSwiping = false;
      this._carouselDragPx = 0;
      this.syncCarouselTranslate(true);
      this.openGlowSheet();
    }, LONG_PRESS_MS);
  },

  onAvatarTouchMove(e) {
    if (this._longPressTriggered) return;
    const slideW = this._slideWidthPx || 86;
    const dx = e.touches[0].clientX - this._avatarTouchX;
    const dy = e.touches[0].clientY - (this._avatarTouchY || 0);
    if (Math.abs(dx) > 12 || Math.abs(dy) > 12) {
      this._avatarMoved = true;
      this.clearLongPressTimer();
      this.clearPressFeedbackTimer();
      if (this.data.avatarPressing) {
        this.setData({ avatarPressing: false });
      }
    }
    if (!this._avatarSwiping) return;
    const maxDrag = slideW * 0.85;
    this._carouselDragPx = Math.max(-maxDrag, Math.min(maxDrag, dx));
    this.syncCarouselTranslate(false);
  },

  onAvatarTouchEnd() {
    this.clearLongPressTimer();
    this.clearPressFeedbackTimer();
    if (this.data.avatarPressing) {
      this.setData({ avatarPressing: false });
    }
    if (this._longPressTriggered) {
      this._longPressTriggered = false;
      this._avatarSwiping = false;
      return;
    }
    if (!this._avatarSwiping) return;
    this._avatarSwiping = false;
    const slideW = this._slideWidthPx || 86;
    const offset = this._carouselDragPx || 0;
    const threshold = slideW * 0.22;
    const current = this.data.carouselIndex || 0;

    if (Math.abs(offset) >= threshold) {
      this.setData({ coverHintDismissed: true });
      const next = offset > 0 ? current - 1 : current + 1;
      this.goToCarouselIndex(next, true);
      return;
    }

    if (!this._avatarMoved) {
      this._carouselDragPx = 0;
      this.syncCarouselTranslate(true);
      if (authState.isLoggedIn() && !this.data.needsPhone) {
        this.openLogoutSheet();
      } else {
        this.openAuthSheet();
      }
      return;
    }

    this._carouselDragPx = 0;
    this.syncCarouselTranslate(true);
  },

  resolveAuthOpenStep() {
    if (authPending.hasPending() && !authState.isLoggedIn()) {
      return "register";
    }
    return "auth";
  },

  openAuthSheet() {
    if (this.data.glowSheetVisible || this.data.logoutSheetVisible) return;
    const openStep = this.resolveAuthOpenStep();
    if (this.data.authSheetVisible) {
      if (this.data.authSheetAnim === "leave") {
        this.clearAuthSheetTimer();
        this.setData({ authSheetAnim: "", authSheetOpenStep: openStep });
      } else {
        this.setData({ authSheetOpenStep: openStep });
        const sheet = this.selectComponent("#authSheet");
        if (sheet && typeof sheet.onOpen === "function") {
          sheet.onOpen();
        }
        return;
      }
    }
    this.setData({
      authSheetOpenStep: openStep,
      authSheetVisible: true,
      authSheetAnim: "enter"
    });
  },

  closeAuthSheet() {
    if (!this.data.authSheetVisible || this.data.authSheetAnim === "leave") return;
    this.setData({ authSheetAnim: "leave" });
    this.clearAuthSheetTimer();
    this._authSheetTimer = setTimeout(() => {
      this.setData({
        authSheetVisible: false,
        authSheetAnim: ""
      });
    }, AUTH_SHEET_MS);
  },

  clearAuthSheetTimer() {
    if (this._authSheetTimer) {
      clearTimeout(this._authSheetTimer);
      this._authSheetTimer = null;
    }
  },

  onAuthSuccess(e) {
    const member = e.detail && e.detail.member;
    if (!member) return;
    this._loadSeq = (this._loadSeq || 0) + 1;
    this.applyMemberData(member);
    Promise.resolve(this.loadUser()).finally(() => this.loadCheckinCount());
    this.loadActivityStats(true);
    authState.syncGlobalAuth(getApp());
    this.closeAuthSheet();
  },

  openLogoutSheet() {
    if (
      this.data.logoutSheetVisible ||
      this.data.glowSheetVisible ||
      this.data.authSheetVisible
    ) {
      return;
    }
    this.setData({
      logoutSheetVisible: true,
      logoutSheetAnim: "enter",
      loggedInPhoneLabel: maskPhone(session.getPhone())
    });
  },

  closeLogoutSheet() {
    if (!this.data.logoutSheetVisible || this.data.logoutSheetAnim === "leave") return;
    this.setData({ logoutSheetAnim: "leave" });
    this.clearLogoutSheetTimer();
    this._logoutSheetTimer = setTimeout(() => {
      this.setData({
        logoutSheetVisible: false,
        logoutSheetAnim: "",
        loggedInPhoneLabel: ""
      });
    }, LOGOUT_SHEET_MS);
  },

  clearLogoutSheetTimer() {
    if (this._logoutSheetTimer) {
      clearTimeout(this._logoutSheetTimer);
      this._logoutSheetTimer = null;
    }
  },

  onLogoutConfirm() {
    wx.showModal({
      title: "退出登录",
      content: "退出后需重新手机号快捷登录",
      confirmText: "退出",
      confirmColor: "#ff6b6b",
      cancelText: "取消",
      success: (res) => {
        if (!res.confirm) return;
        this.performLogout();
      }
    });
  },

  performLogout() {
    authState.clearAuthSession();
    memberCache.clearMember();
    this._loadSeq = (this._loadSeq || 0) + 1;
    const app = getApp();
    if (app) {
      app.globalData.user = null;
      app.globalData.cachedMember = null;
      app.globalData.profileBound = false;
      authState.syncGlobalAuth(app);
    }
    this.setData({
      name: "嘿！煤球君",
      memberNo: "",
      city: "成都",
      mbti: "INFJ",
      bio: "",
      ageGroup: "95后"
    });
    this.setUnboundState();
    this.closeLogoutSheet();
    wx.showToast({ title: "已退出登录", icon: "success" });
  },

  openBindModal() {
    this.openAuthSheet();
  },

  openGlowSheet() {
    if (this.data.glowSheetVisible) return;
    wx.vibrateShort({ type: "medium" }).catch(() => {});
    this.setData({
      avatarPressing: false,
      glowSheetVisible: true,
      glowSheetAnim: "enter",
      glowEffects: glowEffects.buildGlowEffectList(this.data.glowEffectId)
    });
  },

  closeGlowSheet() {
    if (!this.data.glowSheetVisible || this.data.glowSheetAnim === "leave") return;
    this.setData({ glowSheetAnim: "leave" });
    this.clearGlowSheetTimer();
    this._glowSheetTimer = setTimeout(() => {
      this.setData({ glowSheetVisible: false, glowSheetAnim: "" });
    }, GLOW_SHEET_MS);
  },

  onGlowEffectPick(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    if (id === this.data.glowEffectId) {
      this.closeGlowSheet();
      return;
    }
    const nextId = glowEffects.setGlowEffectId(id);
    wx.vibrateShort({ type: "light" }).catch(() => {});
    this.setData({
      glowEffectId: nextId,
      glowEffectClass: glowEffects.glowEffectClass(nextId),
      glowEffects: glowEffects.buildGlowEffectList(nextId),
      frameBurnPulse: true
    });
    if (this._burnPulseTimer) clearTimeout(this._burnPulseTimer);
    this._burnPulseTimer = setTimeout(() => {
      this.setData({ frameBurnPulse: false });
    }, 720);
    this.closeGlowSheet();
  },

  goProfileEdit() {
    if (!this.requireLogin()) return;
    wx.navigateTo({
      url: "/pages/profile-edit/profile-edit",
      fail: () => {
        wx.showToast({ title: "暂时无法打开资料页", icon: "none" });
      }
    });
  },

  loadActivityStats(force) {
    if (!session.getMemberId()) return Promise.resolve();
    const now = Date.now();
    if (!force && this._lastStatsLoad && now - this._lastStatsLoad < 60000) {
      return Promise.resolve();
    }

    // 统计统一由后端 /api/social-activities/mine 返回，与「我的活动」列表同一口径：
    //   参与活动 = 已报名且非自己发起的活动数
    //   认识的人 = 参加过的活动里其他参与者（按会员去重，不含自己）
    //   煤球派对 = 报名过且匹配成功的期数（按周去重）
    return api
      .getMySocialActivities()
      .then((data) => {
        const stats = data.stats || computeMemberActivityStats(data.joined || []);
        this._lastStatsLoad = Date.now();
        this.setData({
          stats: {
            eventsJoined: Number(stats.eventsJoined) || 0,
            peopleMet: Number(stats.peopleMet) || 0,
            matchesSuccess: Number(stats.matchesSuccess) || 0
          }
        });
      })
      .catch(() => {});
  },

  loadCheckinCount() {
    const generation = (this._checkinGeneration || 0) + 1;
    this._checkinGeneration = generation;
    const identity = session.getJwt() || session.getMemberToken();
    this.setData({ checkinCount: "—", hasNewCheckins: false, displayStamps: [] });
    if (!session.hasWechatLogin()) return;
    api.getTaiyuanGuide()
      .then((guide) => {
        if (!guide || !Array.isArray(guide.guidePlaces)) throw new Error("指南数据格式有误");
        return Promise.all(guide.guidePlaces.map((place) =>
          api.getTaiyuanCheckIn(place.id).then((result) => result.checked ? place.id : null)
        ));
      })
      .then((results) => {
        if (generation !== this._checkinGeneration || identity !== (session.getJwt() || session.getMemberToken())) return;
        const ids = results.filter(Boolean);
        const seen = taiyuanCheckins.getSeen();
        const local = taiyuanAlbum.getAll();
        const displayStamps = ["fenhe", "botanic", "lake"]
          .filter(id => ids.includes(id) || local[id])
          .map(id => local[id] && local[id].gold ? "gold" : id);
        this.setData({ displayStamps, checkinCount: ids.length, hasNewCheckins: ids.some((id) => !seen.includes(id)) });
      })
      .catch((err) => {
        if (generation !== this._checkinGeneration || identity !== (session.getJwt() || session.getMemberToken())) return;
        console.warn("加载打卡数量失败:", err);
        this.setData({ checkinCount: "—" });
      });
  },

  goMyCheckins() {
    if (!this.requireLogin()) return;
    wx.navigateTo({
      url: "/packageGuide/pages/taiyuan/taiyuan?mode=checkins",
      fail: () => wx.showToast({ title: "暂时无法打开", icon: "none" })
    });
  },

  goMyActivities() {
    if (!this.requireLogin()) return;
    wx.navigateTo({
      url: "/pages/my-activities/my-activities",
      fail: () => wx.showToast({ title: "暂时无法打开", icon: "none" })
    });
  },

  /**
   * 「参与活动」连点 6 次进入家庭版点餐页。
   * 计数存在本地 storage，跨会话保留；进入页面后清零。
   */
  onEventsJoinedTap() {
    const KEY = "family_dining_tap_count";
    const THRESHOLD = 6;
    let count = 0;
    try {
      count = parseInt(wx.getStorageSync(KEY), 10) || 0;
    } catch (e) {
      count = 0;
    }
    count += 1;

    if (count >= THRESHOLD) {
      try {
        wx.removeStorageSync(KEY);
      } catch (e) {}
      wx.navigateTo({
        url: "/pages/family-dining/family-dining",
        fail: () => wx.showToast({ title: "暂时无法打开", icon: "none" })
      });
      return;
    }

    try {
      wx.setStorageSync(KEY, count);
    } catch (e) {}
  },

  goQuiz() {
    if (!this.requireLogin()) return;
    wx.navigateTo({ url: "/pages/quiz/quiz" });
  },

  requireLogin() {
    if (authState.isLoggedIn() && !this.data.needsPhone) return true;
    this.openAuthSheet();
    return false;
  },

  showVip() {
    wx.showToast({ title: "高级会员即将上线", icon: "none" });
  }
});
