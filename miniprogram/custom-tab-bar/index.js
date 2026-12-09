const theme = require("../utils/theme");
const config = require("../utils/config");

const HINT_VISIBLE_MS = 3000;
const HINT_CYCLE_MS = 15000;
const HINT_FADE_MS = 280;

Component({
  data: {
    selected: -1,
    hidden: false,
    showHint: false,
    hintAnim: "",
    hintCycleStopped: false,
    cabinEnabled: config.isCabinEnabled(),
    accentColor: theme.DEFAULT_COLOR,
    tabBarStyle: theme.toTabBarStyle(theme.DEFAULT_COLOR),
    coalMain: theme.getCoalBallImage(theme.DEFAULT_COLOR),
    uiTheme: theme.getUiTheme()
  },

  lifetimes: {
    attached() {
      const color = theme.getThemeColor();
      this.setData({
        accentColor: color,
        tabBarStyle: theme.toTabBarStyle(color),
        coalMain: theme.getCoalBallImage(color),
        uiTheme: theme.getUiTheme()
      });
      if (!this.data.cabinEnabled) {
        // 小屋已隐藏：不启动长按提示轮播
        this.setData({ hintCycleStopped: true });
        return;
      }
      this.startHintCycle();
    },
    detached() {
      this.clearCenterTimer();
      this.clearHintTimers();
    }
  },

  pageLifetimes: {
    show() {
      const color = theme.getThemeColor();
      this.setData({
        accentColor: color,
        tabBarStyle: theme.toTabBarStyle(color),
        coalMain: theme.getCoalBallImage(color),
        uiTheme: theme.getUiTheme()
      });
    }
  },

  methods: {
    clearCenterTimer() {
      if (this._centerTimer) {
        clearTimeout(this._centerTimer);
        this._centerTimer = null;
      }
    },

    clearHintTimers() {
      if (this._hintHideTimer) {
        clearTimeout(this._hintHideTimer);
        this._hintHideTimer = null;
      }
      if (this._hintFadeTimer) {
        clearTimeout(this._hintFadeTimer);
        this._hintFadeTimer = null;
      }
      if (this._hintCycleTimer) {
        clearInterval(this._hintCycleTimer);
        this._hintCycleTimer = null;
      }
    },

    stopHintCycle() {
      this.setData({ hintCycleStopped: true, showHint: false, hintAnim: "" });
      this.clearHintTimers();
    },

    showHintBubble() {
      if (this.data.hintCycleStopped) return;
      if (this._hintHideTimer) {
        clearTimeout(this._hintHideTimer);
        this._hintHideTimer = null;
      }
      if (this._hintFadeTimer) {
        clearTimeout(this._hintFadeTimer);
        this._hintFadeTimer = null;
      }
      this.setData({ showHint: true, hintAnim: "fade-in" });
      this._hintHideTimer = setTimeout(() => {
        this.setData({ hintAnim: "fade-out" });
        this._hintFadeTimer = setTimeout(() => {
          this.setData({ showHint: false, hintAnim: "" });
        }, HINT_FADE_MS);
      }, HINT_VISIBLE_MS);
    },

    startHintCycle() {
      if (this.data.hintCycleStopped) return;
      this.clearHintTimers();
      this.showHintBubble();
      this._hintCycleTimer = setInterval(() => {
        this.showHintBubble();
      }, HINT_CYCLE_MS);
    },

    switchTab(e) {
      const path = e.currentTarget.dataset.path;
      const index = parseInt(e.currentTarget.dataset.index, 10);
      if (!path || Number.isNaN(index)) return;

      this.setData({ selected: index });

      const pages = getCurrentPages();
      const current = pages[pages.length - 1];
      const targetRoute = String(path).replace(/^\//, "");
      if (current && current.route === targetRoute) return;

      wx.switchTab({ url: path });
    },

    onCenterTouchStart() {
      this._centerLongPressed = false;
      this.clearCenterTimer();
      if (!this.data.cabinEnabled) return;
      this._centerTimer = setTimeout(() => {
        this._centerLongPressed = true;
        this.stopHintCycle();
        wx.navigateTo({ url: "/pages/cabin/cabin" });
      }, 600);
    },

    onCenterTouchEnd() {
      this.clearCenterTimer();
      if (this._centerLongPressed) return;

      this.setData({ selected: 1 });

      const pages = getCurrentPages();
      const current = pages[pages.length - 1];
      if (current && current.route === "pages/home/home") return;

      wx.switchTab({ url: "/pages/home/home" });
    },

    onCenterTouchCancel() {
      this.clearCenterTimer();
    }
  }
});
