const api = require("../../utils/api");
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
const quickRegister = require("../../utils/member-quick-register");
const { isAssessmentCompleted, mapAssessmentResult } = require("../../utils/quiz");
const { computeMemberActivityStats } = require("../../utils/social-activity");

const GENDER_OPTIONS = ["男", "女"];
const BIND_SHEET_MS = 340;

const SWIPE_BUBBLE_TIPS = [
  "左右滑一滑，换颗煤球点燃不同焰色",
  "滑动切换煤球，背景与外圈会一起燃烧",
  "八种煤球无限轮播，滑一下试试",
  "填充不同煤球，外圈光晕跟着变色",
  "煤球轮播中…循环切换主题与燃烧感",
  "长按煤球，挑选喜欢的外圈燃烧特效"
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

function avatarFrameStyle(color) {
  return "";
}

Page({
  data: {
    name: "嘿！煤球君",
    city: "成都",
    mbti: "INFJ",
    bio: "",
    ageGroup: "95后",
    coalLevel: 1,
    customColor: theme.DEFAULT_COLOR,
    pageStyle: theme.toPageStyle(theme.DEFAULT_COLOR),
    themeLabel: theme.COLOR_PRESETS[0].label,
    colorPresets: buildColorPresets(theme.DEFAULT_COLOR),
    profileCompleteRate: 0,
    quizBadge: "去测测",
    quizCompleted: false,
    stats: { eventsJoined: 0, peopleMet: 0, matchesSuccess: 0 },
    navStyle: "",
    themeSlides: buildThemeSlides(),
    carouselIndex: carouselIndexFromReal(0),
    carouselTranslate: 0,
    carouselAnim: false,
    swipeBubbleVisible: false,
    swipeBubbleText: "",
    swipeBubbleAnim: "",
    avatarFrameStyle: avatarFrameStyle(theme.DEFAULT_COLOR),
    frameBurnStyle: coalAvatars.frameBurnStyle(theme.DEFAULT_COLOR),
    frameBurnId: getBurnTheme(theme.DEFAULT_COLOR).id,
    frameBurnAnim: getBurnTheme(theme.DEFAULT_COLOR).anim,
    frameBurnPulse: false,
    glowEffectId: glowEffects.getGlowEffectId(),
    glowEffectClass: glowEffects.glowEffectClass(),
    glowEffects: glowEffects.buildGlowEffectList(),
    glowSheetVisible: false,
    glowSheetAnim: "",
    avatarPressing: false,
    needsPhone: true,
    loadingProfile: true,
    bindModalVisible: false,
    bindModalAnim: "",
    bindStep: "phone",
    bindPhone: "",
    bindName: "",
    bindGender: "",
    bindBirthYear: "",
    bindAgeLabel: "",
    bindError: "",
    bindLoading: false,
    wechatPhoneBind: false,
    genderOptions: GENDER_OPTIONS,
    birthYearOptions: memberForm.buildBirthYearOptions(),
    picker_bindGender: 0,
    picker_bindBirthYear: 0
  },

  onLoad() {
    nav.syncNavBar(this);
    this._slideWidthPx = 0;
    this._carouselDragPx = 0;
  },

  onReady() {
    this.measureSlideWidth(() => {
      this.syncCarouselToTheme(theme.getThemeColor(), false);
    });
  },

  onHide() {
    this.clearSwipeBubbleTimer();
    this.clearLongPressTimer();
    this.clearPressFeedbackTimer();
    this.clearGlowSheetTimer();
    if (this.data.glowSheetVisible) {
      this.setData({ glowSheetVisible: false, glowSheetAnim: "" });
    }
    if (this.data.bindModalVisible) {
      this.setData({ bindModalVisible: false, bindModalAnim: "" });
    }
  },

  onUnload() {
    this.clearSwipeBubbleTimer();
    this.clearCarouselLoopTimer();
    this.clearLongPressTimer();
    this.clearPressFeedbackTimer();
    this.clearGlowSheetTimer();
    if (this._burnPulseTimer) clearTimeout(this._burnPulseTimer);
    if (this._bindSheetTimer) clearTimeout(this._bindSheetTimer);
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

  clearBindSheetTimer() {
    if (this._bindSheetTimer) {
      clearTimeout(this._bindSheetTimer);
      this._bindSheetTimer = null;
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
    theme.applyTheme(next);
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
    theme.applyTheme(nextColor);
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
    const color = theme.getThemeColor();
    const real = theme.getCoalThemeIndex();
    const glowId = glowEffects.getGlowEffectId();
    this.applyThemeFromRealIndex(real, { pulse: false });
    this.setData({
      themeSlides: buildThemeSlides(),
      carouselIndex: carouselIndexFromReal(real),
      glowEffectId: glowId,
      glowEffectClass: glowEffects.glowEffectClass(glowId),
      glowEffects: glowEffects.buildGlowEffectList(glowId)
    });
    this.syncCarouselToTheme(color, false);
    theme.syncTabBarTheme(color);
    nav.syncNavBar(this);
    if (typeof this.getTabBar === "function" && this.getTabBar()) {
      this.getTabBar().setData({ selected: 2 });
    }
    this.loadUser();
    this.loadActivityStats();
    this.scheduleSwipeBubble();
    this.loadWechatPhoneBind();
  },

  loadWechatPhoneBind() {
    api
      .wechatConfig()
      .then((config) => {
        this.setData({
          wechatPhoneBind: !!(config && config.wechatReady && config.phoneBindViaWechat)
        });
      })
      .catch(() => {
        this.setData({ wechatPhoneBind: false });
      });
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
    const hasCache = !!(cached && cached.memberId);

    if (hasCache) {
      this.applyMemberData(cached);
    } else if (!session.getMemberId() && !session.getPhone()) {
      this.setUnboundState();
      return Promise.resolve();
    } else {
      this.setData({ loadingProfile: true });
    }

    if (hasCache && !memberCache.isStale()) {
      return Promise.resolve();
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
      name: p.name,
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
      name: p.name || "嘿！煤球君",
      city: p.city || "",
      mbti: p.mbti || "",
      bio: (member.values && member.values.personalityDesc) || "",
      ageGroup: p.birthYear ? `${String(p.birthYear).slice(-2)}后` : "",
      coalLevel: 1,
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
      const next = offset > 0 ? current - 1 : current + 1;
      this.goToCarouselIndex(next, true);
      return;
    }

    if (!this._avatarMoved) {
      this._carouselDragPx = 0;
      this.syncCarouselTranslate(true);
      this.openBindModal();
      return;
    }

    this._carouselDragPx = 0;
    this.syncCarouselTranslate(true);
  },

  openBindModal() {
    if (this.data.bindModalVisible || this.data.glowSheetVisible) return;
    const phone = session.getPhone() || "";
    const birthYears = this.data.birthYearOptions || memberForm.buildBirthYearOptions();
    this.setData({
      bindModalVisible: true,
      bindModalAnim: "enter",
      bindStep: "phone",
      bindPhone: phone,
      bindName: "",
      bindGender: "",
      bindBirthYear: "",
      bindAgeLabel: "",
      bindError: "",
      bindLoading: false,
      birthYearOptions: birthYears,
      picker_bindGender: 0,
      picker_bindBirthYear: 0
    });
  },

  closeBindModal() {
    if (!this.data.bindModalVisible || this.data.bindModalAnim === "leave") return;
    this.setData({ bindModalAnim: "leave", bindLoading: false });
    this.clearBindSheetTimer();
    this._bindSheetTimer = setTimeout(() => {
      this.setData({
        bindModalVisible: false,
        bindModalAnim: "",
        bindStep: "phone",
        bindError: ""
      });
    }, BIND_SHEET_MS);
  },

  onBindPhoneInput(e) {
    this.setData({ bindPhone: e.detail.value, bindError: "" });
  },

  onBindNameInput(e) {
    this.setData({ bindName: e.detail.value, bindError: "" });
  },

  onBindGenderChange(e) {
    const idx = parseInt(e.detail.value, 10) || 0;
    this.setData({
      picker_bindGender: idx,
      bindGender: GENDER_OPTIONS[idx] || "",
      bindError: ""
    });
  },

  onBindBirthYearChange(e) {
    const idx = parseInt(e.detail.value, 10) || 0;
    const years = this.data.birthYearOptions || [];
    const birthYear = years[idx] || "";
    this.setData({
      picker_bindBirthYear: idx,
      bindBirthYear: birthYear,
      bindAgeLabel: quickRegister.computeAgeFromBirthYear(birthYear),
      bindError: ""
    });
  },

  onBindPhoneSubmit() {
    if (this.data.bindLoading) return;
    const phone = session.normalizePhone(this.data.bindPhone);
    if (!/^1\d{10}$/.test(phone)) {
      this.setData({ bindError: "请输入正确的 11 位手机号" });
      return;
    }
    this.setData({ bindLoading: true, bindError: "", bindPhone: phone });
    this.lookupMemberByPhone(phone);
  },

  onWechatGetPhone(e) {
    if (this.data.bindLoading) return;
    const phoneCode = e.detail && e.detail.code;
    if (!phoneCode) {
      if (e.detail && e.detail.errMsg && !/cancel/i.test(e.detail.errMsg)) {
        wx.showToast({ title: "未能获取微信手机号", icon: "none" });
      }
      return;
    }
    this.setData({ bindLoading: true, bindError: "" });
    wechatAuth
      .ensureWechatLogin()
      .then(() => api.wechatBindPhoneCode(phoneCode))
      .then((res) => {
        const phone = session.normalizePhone((res && res.phone) || "");
        if (!/^1\d{10}$/.test(phone)) {
          throw new Error("未能绑定微信手机号");
        }
        session.savePhone(phone);
        this.setData({ bindPhone: phone });
        return this.lookupMemberByPhone(phone);
      })
      .catch((err) => {
        this.setData({
          bindLoading: false,
          bindError: (err && err.message) || "微信手机号绑定失败"
        });
      });
  },

  lookupMemberByPhone(phone) {
    const normalized = session.normalizePhone(phone);
    return api
      .memberLookupByPhone(normalized)
      .then((lookup) => {
        if (!lookup || !lookup.memberId) {
          return this.showBindRegisterStep(normalized);
        }
        return api.getMember(lookup.memberId).then((member) => this.finishBindSuccess(member));
      })
      .catch((err) => {
        if (memberSession.isMemberNotFoundError(err)) {
          return this.showBindRegisterStep(normalized);
        }
        this.setData({
          bindLoading: false,
          bindError: (err && err.message) || "查询失败，请稍后重试"
        });
      });
  },

  showBindRegisterStep(phone) {
    this.setData({
      bindStep: "register",
      bindPhone: phone,
      bindLoading: false,
      bindError: ""
    });
  },

  onBindRegisterSubmit() {
    if (this.data.bindLoading) return;
    const form = {
      name: this.data.bindName,
      gender: this.data.bindGender,
      birthYear: this.data.bindBirthYear,
      phone: this.data.bindPhone
    };
    const errMsg = quickRegister.validateQuickRegister(form);
    if (errMsg) {
      this.setData({ bindError: errMsg });
      return;
    }
    this.setData({ bindLoading: true, bindError: "" });
    api
      .memberRegister(quickRegister.buildRegisterPayload(form))
      .then((member) => this.finishBindSuccess(member))
      .catch((err) => {
        this.setData({
          bindLoading: false,
          bindError: (err && err.message) || "注册失败，请稍后重试"
        });
      });
  },

  finishBindSuccess(member) {
    if (!member || !member.memberId) {
      this.setData({ bindLoading: false, bindError: "资料同步失败" });
      return;
    }
    this.applyMemberData(member);
    this.loadActivityStats(true);
    const app = getApp();
    if (app) {
      app.globalData.phoneBound = true;
      app.globalData.profileBound = true;
    }
    wx.showToast({ title: "资料已同步", icon: "success" });
    this.closeBindModal();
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
    return api
      .getMySocialActivities()
      .then((data) => {
        this._lastStatsLoad = Date.now();
        const stats = data.stats || computeMemberActivityStats(data.joined || []);
        this.setData({
          stats: {
            ...this.data.stats,
            eventsJoined: stats.eventsJoined || 0,
            peopleMet: stats.peopleMet || 0
          }
        });
      })
      .catch(() => {});
  },

  goMyActivities() {
    wx.navigateTo({
      url: "/pages/my-activities/my-activities",
      fail: () => wx.showToast({ title: "暂时无法打开", icon: "none" })
    });
  },

  goQuiz() {
    wx.navigateTo({ url: "/pages/quiz/quiz" });
  },

  showVip() {
    wx.showToast({ title: "高级会员即将上线", icon: "none" });
  }
});
