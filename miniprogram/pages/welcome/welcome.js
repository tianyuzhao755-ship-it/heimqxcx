const theme = require("../../utils/theme");
const wechatAuth = require("../../utils/wechat-auth");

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
    wechatAuth.ensureWechatLogin().catch((err) => {
      console.warn("微信静默登录失败:", err);
    });
  },

  onShow() {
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
    this.setData({ entering: true });
    wx.setBackgroundColor({
      backgroundColor: "#0a0a0a",
      backgroundColorTop: "#0a0a0a",
      backgroundColorBottom: "#0a0a0a"
    });
    const pages = getCurrentPages();
    if (pages.length > 1) {
      wx.navigateBack({ delta: 1 });
      return;
    }
    wx.switchTab({ url: "/pages/home/home" });
  }
});
