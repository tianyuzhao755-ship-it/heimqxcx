const theme = require("../utils/theme");
const config = require("../utils/config");

const HINT_VISIBLE_MS = 3000;
const HINT_CYCLE_MS = 15000;
const HINT_FADE_MS = 280;

/**
 * 底栏主题快照。
 * 注意：不能在模块顶层缓存颜色 —— 模块只加载一次，切主题后再创建的底栏实例会拿到旧色。
 */
function themeSnapshot() {
  const color = theme.getThemeColor();
  return {
    accentColor: color,
    tabBarStyle: theme.toTabBarStyle(color),
    coalMain: theme.getCoalBallImage(color),
    uiTheme: theme.getUiTheme()
  };
}

Component({
  data: {
    selected: -1,
    hidden: false,
    showHint: false,
    hintAnim: "",
    hintCycleStopped: false,
    cabinEnabled: config.isCabinEnabled(),
    themeReady: false
  },

  lifetimes: {
    attached() {
      this.syncTheme();
      // 主题切换时立即换肤（含被缓存 tab 页上的底栏实例）
      this._unsubscribeTheme = theme.subscribe(() => this.syncTheme());
      if (!this.data.cabinEnabled) {
        // 小屋已隐藏：不启动长按提示轮播
        this.setData({ hintCycleStopped: true });
        return;
      }
      this.startHintCycle();
    },
    detached() {
      if (this._unsubscribeTheme) {
        this._unsubscribeTheme();
        this._unsubscribeTheme = null;
      }
      this.clearCenterTimer();
      this.clearHintTimers();
    }
  },

  pageLifetimes: {
    show() {
      this.syncTheme();
    }
  },

  methods: {
    syncTheme() {
      const next = themeSnapshot();
      // 值没变就不 setData：避免每次切页重复渲染底栏
      const data = this.data || {};
      const changed = Object.keys(next).some((key) => data[key] !== next[key]);
      if (changed || !data.themeReady) this.setData({ ...next, themeReady: true });
    },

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
