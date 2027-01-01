const theme = require("../../../utils/theme");

Page({
  goBack() { wx.navigateBack({ fail: () => wx.switchTab({ url: "/pages/home/home" }) }); },
  data: {
    pageStyle: theme.toPageStyle(theme.getThemeColor()),
    match: null,
    showPrivacyPopup: false
  },

  onLoad() {
    theme.syncPageTheme(this);
    wx.redirectTo({ url: "/packageFriday/pages/matching/matching" });
  },

  onShow() {
    theme.syncPageTheme(this);
  },

  goHome() {
    wx.switchTab({ url: "/pages/home/home" });
  }
});
