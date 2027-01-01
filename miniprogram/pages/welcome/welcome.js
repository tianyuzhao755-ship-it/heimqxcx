const theme = require("../../utils/theme");
const wechatAuth = require("../../utils/wechat-auth");
const { DEVTOOLS_USE_LOCAL_API } = require("../../utils/config");

const CONFETTI = Array.from({ length: 32 }, (_, i) => {
  const angle = (Math.PI * 2 * i) / 32;
  const horizontal = Math.cos(angle);
  const vertical = Math.sin(angle);
  return {
    id: i,
    x: 50 + horizontal * 40,
    y: 50 + vertical * 36,
    dx: Math.round(horizontal * (65 + (i % 4) * 13)),
    dy: Math.round(vertical * (68 + (i % 5) * 12)),
    spin: (i % 2 ? -1 : 1) * (140 + i * 11),
    delay: (i % 4) * 22,
    color: ["#e65d46", "#ffce32", "#fff4c7", "#292720", "#f5829a", "#86bda5"][i % 6],
    shape: ["✦", "✳", "●", "✸", "◆", "★"][i % 6],
    size: 20 + (i % 4) * 7
  };
});

Page({
  data: {
    ...theme.getPageThemeData({ route: "pages/welcome/welcome" }),
    fontLoaded: false,
    entering: false,
    celebrating: false,
    confetti: CONFETTI
  },

  onLoad() {
    this.syncWelcomeTheme();
    this.loadHandwritingFont();
    // 本地联调时后台常未配微信 AppSecret，跳过 ensure 避免无意义报错
    const warmAuth = DEVTOOLS_USE_LOCAL_API
      ? wechatAuth.fetchAuthConfig().catch((err) => {
          console.warn("拉取登录配置失败:", err);
        })
      : wechatAuth.ensureWechatLogin().catch((err) => {
          console.warn("微信静默登录失败:", err);
        });
    void warmAuth;
  },

  onShow() {
    // 从首页返回欢迎页时恢复可见（进入失败回退）
    if (this.data.entering || this.data.celebrating) {
      this.setData({ entering: false, celebrating: false });
    }
    this.syncWelcomeTheme();
  },

  syncWelcomeTheme() {
    // 只同步本页（统一广播在 applyTheme / applyUiTheme 里做，避免每次显示都刷新所有页面）
    theme.syncPageTheme(this, { withWelcomeAccent: true });
  },

  loadHandwritingFont() {
    // 小程序无法稳定加载 Google Fonts，使用 welcome.wxss 中的系统楷体回退
    this.setData({ fontLoaded: true });
  },

  onUnload() {
    clearTimeout(this._enterTimer);
  },

  onEnterTap() {
    if (this.data.entering || this.data.celebrating) return;
    this.setData({ celebrating: true });
    this._enterTimer = setTimeout(() => {
      theme.applyChrome(theme.getUiTheme(), theme.getThemeColor());
      this.setData({ entering: true });
      // 始终 switchTab：关闭欢迎页栈，避免返回时出现空白页。
      wx.switchTab({
        url: "/pages/home/home",
        fail: (err) => {
          console.warn("进入首页失败:", err);
          this.setData({ entering: false, celebrating: false });
          wx.showToast({ title: "进入失败，请重试", icon: "none" });
        }
      });
    }, 1050);
  }
});
