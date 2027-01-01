const theme = require("../utils/theme");
const { COAL_POSITIVE_QUOTES } = require("../utils/quotes");
const coalAvatars = require("../utils/coal-avatars");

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
    themeReady: false,
    bubbleVisible: false,
    dragStyle: "",
    dragging: false,
    bubbleText: "左右滑动煤球，换个心情 ✨"
  },

  lifetimes: {
    attached() {
      this.syncTheme();
      // 主题切换时立即换肤（含被缓存 tab 页上的底栏实例）
      this._unsubscribeTheme = theme.subscribe(() => this.syncTheme());
      this.startBubbleCycle();
    },
    detached() {
      if (this._unsubscribeTheme) {
        this._unsubscribeTheme();
        this._unsubscribeTheme = null;
      }
      this.stopBubbleCycle();
    }
  },

  pageLifetimes: {
    show() {
      this.syncTheme();
      this.startBubbleCycle();
    },
    hide() {
      this.stopBubbleCycle();
    }
  },

  methods: {
    stopBubbleCycle() {
      clearTimeout(this._bubbleTimer);
      this._bubbleTimer = null;
      if (this.data.bubbleVisible) this.setData({ bubbleVisible: false });
    },
    startBubbleCycle() {
      if (this._bubbleTimer) return;
      this._bubbleTimer = setTimeout(() => this.showBubble(), 1800);
    },
    showBubble() {
      clearTimeout(this._bubbleTimer);
      const quotes = COAL_POSITIVE_QUOTES;
      this._quoteIndex = ((this._quoteIndex == null ? -1 : this._quoteIndex) + 1) % quotes.length;
      this.setData({ bubbleText: quotes[this._quoteIndex], bubbleVisible: true });
      this._bubbleTimer = setTimeout(() => {
        this.setData({ bubbleVisible: false });
        this._bubbleTimer = setTimeout(() => this.showBubble(), 9000);
      }, 5000);
    },
    onCenterTouchStart(e) {
      const touch = e.touches && e.touches[0];
      this._touchX = touch && touch.clientX;
      this._touchY = touch && touch.clientY;
      this._swiped = false;
    },
    onCenterTouchEnd(e) {
      const touch = e.changedTouches && e.changedTouches[0];
      if (!touch || this._touchX == null) return;
      const dx = touch.clientX - this._touchX;
      const dy = touch.clientY - this._touchY;
      this._touchX = null;
      this.setData({ dragStyle: "", dragging: false });
      if (Math.abs(dx) < 42 || Math.abs(dx) <= Math.abs(dy)) return;
      this._swiped = true;
      const presets = coalAvatars.getCoalBallPresets();
      if (!presets.length) return;
      let index = presets.findIndex((item) => theme.normalizeColor(item.color) === theme.normalizeColor(theme.getThemeColor()));
      if (index < 0) index = theme.getCoalThemeIndex();
      const next = presets[(index + (dx > 0 ? -1 : 1) + presets.length) % presets.length];
      theme.applyTheme(theme.normalizeColor(next.color));
      this.showBubble();
    },
    onCenterTouchMove(e) {
      const touch = e.touches && e.touches[0];
      if (!touch || this._touchX == null) return;
      const dx = touch.clientX - this._touchX;
      const dy = touch.clientY - this._touchY;
      if (Math.abs(dx) < 8 || Math.abs(dx) <= Math.abs(dy)) return;
      const offset = Math.max(-40, Math.min(40, dx * .55));
      this.setData({ dragging: true, dragStyle: `transform: translateX(${offset}px) rotate(${offset / 5}deg);` });
    },
    onCenterTouchCancel() { this._touchX = null; this.setData({ dragStyle: "", dragging: false }); },
    syncTheme() {
      const next = themeSnapshot();
      // 值没变就不 setData：避免每次切页重复渲染底栏
      const data = this.data || {};
      const changed = Object.keys(next).some((key) => data[key] !== next[key]);
      if (changed || !data.themeReady) this.setData({ ...next, themeReady: true });
    },

    switchTab(e) {
      const path = e.currentTarget.dataset.path;
      const index = parseInt(e.currentTarget.dataset.index, 10);
      if (!path || Number.isNaN(index)) return;

      const pages = getCurrentPages();
      const current = pages[pages.length - 1];
      const targetRoute = String(path).replace(/^\//, "");
      if (current && current.route === targetRoute) return;
      this.setData({ selected: index });
      wx.switchTab({ url: path });
    },

    onCenterTap() {
      if (this._swiped) { this._swiped = false; return; }
      this.setData({ selected: 1 });

      const pages = getCurrentPages();
      const current = pages[pages.length - 1];
      if (current && current.route === "pages/home/home") { this.showBubble(); return; }

      wx.switchTab({ url: "/pages/home/home" });
    }
  }
});
