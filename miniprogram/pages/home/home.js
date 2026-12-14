const { COAL_POSITIVE_QUOTES } = require("../../utils/quotes");
const theme = require("../../utils/theme");
const coalAvatars = require("../../utils/coal-avatars");
const nav = require("../../utils/nav");
const session = require("../../utils/session");
const authState = require("../../utils/auth-state");
const scheduleUtil = require("../../utils/tuesday-schedule");

const FORCE_AUTH_SHEET_KEY = "coal_force_auth_sheet";
const WHISPER_SHOW_MS = 6000;
const WHISPER_HIDE_MS = 2000;
const SWIPE_HINT_KEY = "coal_swipe_hint_done";
const TAP_ANIM_MS = 520;
const BUBBLE_FADE_MS = 420;
/** 滑动切换煤球主题：判定阈值（px）与跟手位移上限 */
const SWIPE_THRESHOLD_PX = 42;
const SWIPE_MAX_PX = 120;

Page({
  data: {
    quoteIndex: 0,
    quote: COAL_POSITIVE_QUOTES[0],
    ...theme.getPageThemeData({ route: "pages/home/home" }),
    navStyle: "",
    ballAnim: false,
    bubbleVisible: false,
    bubbleOpen: false,
    bubbleAnim: "",
    whisperPaused: false,
    showSwipeHint: true,
    showHeartpickEntry: false,
    slideStyle: "",
    slideAnim: "",
    // 煤球派对时间（以后台自定义周期为准）
    partyEnrollText: "",
    partyMeetingText: ""
  },

  onLoad() {
    try { this.setData({ showSwipeHint: !wx.getStorageSync(SWIPE_HINT_KEY) }); } catch (e) {}
    nav.syncNavBar(this);
    theme.syncPageTheme(this, { withHomeAccent: true });
    this.loadPartySchedule();
  },

  onShow() {
    theme.syncPageTheme(this, { withHomeAccent: true });
    nav.syncNavBar(this);
    this.loadPartySchedule();
    if (typeof this.getTabBar === "function" && this.getTabBar()) {
      this.getTabBar().setData({ selected: 1 });
    }
    if (this.data.bubbleVisible) {
      this.setData({ bubbleOpen: true });
      this.scheduleHide();
    }
  },

  /** 拉取后台配置的报名/见面时间（首页「煤球派对」卡片文案） */
  loadPartySchedule() {
    scheduleUtil.loadSchedule().then((data) => {
      if (!data || !data.schedule) return;
      const enroll = scheduleUtil.getEnrollWindowText(data);
      const meeting = scheduleUtil.getMeetingText(data);
      if (!enroll && !meeting) return;
      this.setData({
        partyEnrollText: enroll ? `报名：${enroll}` : "",
        partyMeetingText: meeting ? `线下：${meeting}` : ""
      });
    });
  },

  onHide() {
    this.clearWhisperTimers();
    this.clearSwipeTimer();
  },

  onUnload() {
    this.clearWhisperTimers();
    this.clearSwipeTimer();
  },

  clearWhisperTimers() {
    if (this._ballTimer) {
      clearTimeout(this._ballTimer);
      this._ballTimer = null;
    }
    if (this._whisperTimer) {
      clearTimeout(this._whisperTimer);
      this._whisperTimer = null;
    }
    if (this._fadeTimer) {
      clearTimeout(this._fadeTimer);
      this._fadeTimer = null;
    }
  },

  nextQuote() {
    const quoteIndex = (this.data.quoteIndex + 1) % COAL_POSITIVE_QUOTES.length;
    this.setData({
      quoteIndex,
      quote: COAL_POSITIVE_QUOTES[quoteIndex]
    });
  },

  showBubble(withPop) {
    this.setData({
      bubbleVisible: true,
      bubbleOpen: true,
      bubbleAnim: withPop ? "pop" : "fade-in"
    });
    if (withPop) {
      this._fadeTimer = setTimeout(() => {
        if (this.data.bubbleVisible) {
          this.setData({ bubbleAnim: "" });
        }
      }, BUBBLE_FADE_MS);
    }
  },

  hideBubble(onHidden) {
    this.setData({ bubbleAnim: "fade-out", bubbleOpen: false });
    this._fadeTimer = setTimeout(() => {
      this.setData({ bubbleVisible: false, bubbleAnim: "", bubbleOpen: false });
      if (typeof onHidden === "function") onHidden();
    }, BUBBLE_FADE_MS);
  },

  scheduleHide() {
    if (this.data.whisperPaused) return;
    if (this._whisperTimer) clearTimeout(this._whisperTimer);
    this._whisperTimer = setTimeout(() => {
      this.hideBubble(() => this.scheduleShow());
    }, WHISPER_SHOW_MS);
  },

  scheduleShow() {
    if (this.data.whisperPaused) return;
    if (this._whisperTimer) clearTimeout(this._whisperTimer);
    this._whisperTimer = setTimeout(() => {
      this.nextQuote();
      this.showBubble(true);
      this.scheduleHide();
    }, WHISPER_HIDE_MS);
  },

  startWhisperCycle() {
    this.clearWhisperTimers();
    this.showBubble(true);
    this.scheduleHide();
  },

  toggleWhisper() {
    const paused = !this.data.whisperPaused;
    this.setData({ whisperPaused: paused });
    if (paused) this.clearWhisperTimers();
    else if (this.data.bubbleVisible) this.scheduleHide();
    else this.startWhisperCycle();
  },

  playBallTap() {
    if (this._ballTimer) clearTimeout(this._ballTimer);
    this.setData({ ballAnim: true });
    wx.vibrateShort({ type: "light" }).catch(() => {});
    this._ballTimer = setTimeout(() => {
      this.setData({ ballAnim: false });
    }, TAP_ANIM_MS);
  },

  onBallTap() {
    // 滑动刚结束时不再触发点击（避免滑动换色同时弹出气泡）
    if (this._swipeMoved || this._suppressTap) {
      this._suppressTap = false;
      return;
    }
    this.playBallTap();

    if (!this.data.bubbleVisible) {
      this.startWhisperCycle();
      return;
    }

    this.nextQuote();
    this.setData({ bubbleAnim: "pop" });
    this._fadeTimer = setTimeout(() => {
      if (this.data.bubbleVisible) {
        this.setData({ bubbleAnim: "" });
      }
    }, BUBBLE_FADE_MS);
    this.scheduleHide();
  },

  /* ---------- 左右滑动煤球切换主题颜色 ---------- */

  onBallTouchStart(e) {
    const touch = e && e.touches && e.touches[0];
    if (!touch) return;
    this._swipeStartX = touch.clientX;
    this._swipeStartY = touch.clientY;
    this._swipeMoved = false;
    this._swipeDx = 0;
    this.clearSwipeTimer();
  },

  onBallTouchMove(e) {
    if (this._swipeStartX == null) return;
    const touch = e && e.touches && e.touches[0];
    if (!touch) return;
    const dx = touch.clientX - this._swipeStartX;
    const dy = touch.clientY - (this._swipeStartY || 0);
    // 纵向滑动更多时视为页面滚动，不参与主题切换
    if (!this._swipeMoved && Math.abs(dy) > Math.abs(dx)) {
      this._swipeStartX = null;
      return;
    }
    if (Math.abs(dx) > 8) this._swipeMoved = true;
    if (!this._swipeMoved) return;
    const offset = Math.max(-SWIPE_MAX_PX, Math.min(SWIPE_MAX_PX, dx * 0.55));
    this._swipeDx = offset;
    this.setData({
      slideStyle: `transform: translateX(${offset}px) rotate(${offset / 18}deg);`,
      slideAnim: ""
    });
  },

  onBallTouchEnd() {
    if (this._swipeStartX == null) {
      this._swipeMoved = false;
      return;
    }
    const moved = this._swipeMoved;
    const dx = this._swipeDx || 0;
    this._swipeStartX = null;
    this._swipeMoved = false;
    this._swipeDx = 0;

    if (!moved || Math.abs(dx) < SWIPE_THRESHOLD_PX) {
      this.resetSlideStyle();
      return;
    }
    this._suppressTap = true;
    if (this.data.showSwipeHint) {
      try { wx.setStorageSync(SWIPE_HINT_KEY, true); } catch (e) {}
      this.setData({ showSwipeHint: false });
    }
    this.applySwipeTheme(dx > 0 ? -1 : 1);
  },

  onBallTouchCancel() {
    this._swipeStartX = null;
    this._swipeMoved = false;
    this._swipeDx = 0;
    this.resetSlideStyle();
  },

  resetSlideStyle() {
    this.setData({
      slideStyle: "transform: translateX(0) rotate(0deg);",
      slideAnim: "slide-back"
    });
    this.clearSwipeTimer();
    this._swipeTimer = setTimeout(() => {
      this._swipeTimer = null;
      this.setData({ slideStyle: "", slideAnim: "" });
    }, 320);
  },

  clearSwipeTimer() {
    if (this._swipeTimer) {
      clearTimeout(this._swipeTimer);
      this._swipeTimer = null;
    }
  },

  /** 按方向切换到上/下一颗煤球主题 */
  applySwipeTheme(direction) {
    const presets = coalAvatars.getCoalBallPresets();
    if (!presets.length) return;
    const current = theme.normalizeColor(theme.getThemeColor());
    let index = presets.findIndex(
      (item) => theme.normalizeColor(item.color) === current
    );
    if (index < 0) index = theme.getCoalThemeIndex();
    const nextIndex = (index + direction + presets.length) % presets.length;
    const preset = presets[nextIndex];
    if (!preset) return;

    const nextColor = theme.normalizeColor(preset.color);
    theme.applyTheme(nextColor);
    this.setData({
      customColor: nextColor,
      pageStyle: theme.toPageStyle(nextColor),
      coalBallImage: theme.getCoalBallImage(nextColor),
      themeLabel: preset.label,
      ...theme.toHomeAccentStyles(nextColor),
      slideStyle: `transform: translateX(${direction > 0 ? -26 : 26}px) rotate(0deg);`,
      slideAnim: "slide-back"
    });
    this.clearSwipeTimer();
    this._swipeTimer = setTimeout(() => {
      this._swipeTimer = null;
      this.setData({ slideStyle: "", slideAnim: "" });
    }, 320);
    wx.vibrateShort({ type: "light" }).catch(() => {});
  },

  goNeeds() {
    wx.navigateTo({ url: "/pages/needs/needs" });
  },

  goMatching() {
    wx.navigateTo({ url: "/packageFriday/pages/matching/matching" });
  },

  goSelect() {
    const phone = session.normalizePhone(session.getPhone());
    if (!authState.isLoggedIn() || !/^1\d{10}$/.test(phone)) {
      try {
        wx.setStorageSync(FORCE_AUTH_SHEET_KEY, "1");
      } catch (e) {}
      wx.switchTab({ url: "/pages/profile/profile" });
      return;
    }
    this.setData({ showHeartpickEntry: true });
  },

  onHeartpickEntryClose() {
    this.setData({ showHeartpickEntry: false });
  },

  goEvents() {
    wx.switchTab({ url: "/pages/events/events" });
  }
});
