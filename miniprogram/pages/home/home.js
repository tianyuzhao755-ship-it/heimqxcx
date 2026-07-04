const { COAL_POSITIVE_QUOTES } = require("../../utils/quotes");
const theme = require("../../utils/theme");
const nav = require("../../utils/nav");

const WHISPER_SHOW_MS = 10000;
const WHISPER_HIDE_MS = 5000;
const TAP_ANIM_MS = 520;
const BUBBLE_FADE_MS = 420;

const initialColor = theme.getThemeColor();

Page({
  data: {
    quoteIndex: 0,
    quote: COAL_POSITIVE_QUOTES[0],
    pageStyle: theme.toPageStyle(initialColor),
    customColor: initialColor,
    coalBallImage: theme.getCoalBallImage(initialColor),
    navStyle: "",
    ballAnim: false,
    bubbleVisible: false,
    bubbleOpen: false,
    bubbleAnim: ""
  },

  onLoad() {
    nav.syncNavBar(this);
    theme.syncPageTheme(this, { withHomeAccent: true });
    wx.navigateTo({ url: "/pages/welcome/welcome" });
  },

  onShow() {
    theme.syncPageTheme(this, { withHomeAccent: true });
    nav.syncNavBar(this);
    if (typeof this.getTabBar === "function" && this.getTabBar()) {
      this.getTabBar().setData({ selected: -1 });
    }
    if (this.data.bubbleVisible) {
      this.setData({ bubbleOpen: true });
      this.scheduleHide();
    }
  },

  onHide() {
    this.clearWhisperTimers();
  },

  onUnload() {
    this.clearWhisperTimers();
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
    if (this._whisperTimer) clearTimeout(this._whisperTimer);
    this._whisperTimer = setTimeout(() => {
      this.hideBubble(() => this.scheduleShow());
    }, WHISPER_SHOW_MS);
  },

  scheduleShow() {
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

  playBallTap() {
    if (this._ballTimer) clearTimeout(this._ballTimer);
    this.setData({ ballAnim: true });
    wx.vibrateShort({ type: "light" }).catch(() => {});
    this._ballTimer = setTimeout(() => {
      this.setData({ ballAnim: false });
    }, TAP_ANIM_MS);
  },

  onBallTap() {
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

  goMatching() {
    wx.navigateTo({ url: "/pages/matching/matching" });
  },

  goEvents() {
    wx.switchTab({ url: "/pages/events/events" });
  },

  goProfile() {
    wx.switchTab({ url: "/pages/profile/profile" });
  }
});
