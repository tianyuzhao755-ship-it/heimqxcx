/**
 * Tab 根页「再返回一次退出小程序」
 * 在 beforeleave 里拦截；切勿用 show=false 再 true 重开（会再次触发 leave，误吞第二次）。
 * 页面 hide 时必须关掉 page-container，否则 navigateTo 子页后再返回会出现空白/返回键锁死。
 */

const EXIT_WINDOW_MS = 2000;

const EXIT_TIPS = [
  "再返回一次将退出嘿！煤球",
  "再按一次返回即可退出小程序",
  "煤球先在这等你，再返回一次就退出啦"
];

function pickExitTip() {
  const h = new Date().getHours();
  if (h >= 22 || h < 6) return "夜深了，再返回一次将退出嘿！煤球";
  if (h < 11) return EXIT_TIPS[0];
  return EXIT_TIPS[Math.floor(Math.random() * EXIT_TIPS.length)];
}

Component({
  data: {
    guardShow: true
  },

  lifetimes: {
    attached() {
      this._armedUntil = 0;
      this._passThrough = false;
      this.setData({ guardShow: true });
    }
  },

  pageLifetimes: {
    show() {
      this._passThrough = false;
      this._armedUntil = 0;
      if (!this.data.guardShow) {
        this.setData({ guardShow: true });
      }
    },
    hide() {
      this._armedUntil = 0;
      this._passThrough = false;
      // 离开 Tab 页时关掉容器，避免与子页路由抢页面栈
      if (this.data.guardShow) {
        this.setData({ guardShow: false });
      }
    }
  },

  methods: {
    onBeforeLeave() {
      // 主动放行（第二次返回）
      if (this._passThrough) {
        this._passThrough = false;
        return;
      }

      const pages = getCurrentPages();
      if (pages.length > 1) {
        this.setData({ guardShow: true });
        return;
      }

      const now = Date.now();
      // 第二次：直接放行退出，不再提示
      if (this._armedUntil && now < this._armedUntil) {
        this._armedUntil = 0;
        this._passThrough = true;
        this.setData({ guardShow: false });
        if (typeof wx.exitMiniProgram === "function") {
          wx.exitMiniProgram({ fail() {} });
        }
        return;
      }

      // 第一次：保持拦截 + 提示
      this._armedUntil = now + EXIT_WINDOW_MS;
      this.setData({ guardShow: true });
      wx.showToast({
        title: pickExitTip(),
        icon: "none",
        duration: 1800
      });
    }
  }
});
