const theme = require("../../utils/theme");
const wechatAuth = require("../../utils/wechat-auth");
const { DEVTOOLS_USE_LOCAL_API } = require("../../utils/config");

const initialColor = theme.getThemeColor();

Page({
  data: {
    customColor: initialColor,
    pageStyle: theme.toPageStyle(initialColor),
    coalBallImage: theme.getCoalBallImage(initialColor),
    ...theme.toWelcomeAccentStyles(initialColor),
    fontLoaded: false,
    entering: false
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
    if (this.data.entering) {
      this.setData({ entering: false });
    }
    this.syncWelcomeTheme();
  },

  syncWelcomeTheme() {
    const color = theme.getThemeColor();
    this.setData({
      customColor: color,
      pageStyle: theme.toPageStyle(color),
      coalBallImage: theme.getCoalBallImage(color),
      ...theme.toWelcomeAccentStyles(color)
    });
  },

  loadHandwritingFont() {
    // 小程序无法稳定加载 Google Fonts，使用 welcome.wxss 中的系统楷体回退
    this.setData({ fontLoaded: true });
  },

  onEnterTap() {
    if (this.data.entering) return;
    theme.applyChrome(theme.getUiTheme(), theme.getThemeColor());
    this.setData({ entering: true });
    // 始终 switchTab：可正确关闭欢迎页栈，避开首页 page-container 与 navigateBack 冲突导致的空白页
    wx.switchTab({
      url: "/pages/home/home",
      fail: (err) => {
        console.warn("进入首页失败:", err);
        this.setData({ entering: false });
        wx.showToast({ title: "进入失败，请重试", icon: "none" });
      }
    });
  }
});
