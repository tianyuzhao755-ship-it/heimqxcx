const { getWindowInfo } = require("./device");

function initNavMetrics(app) {
  try {
    const sys = getWindowInfo();
    const menu = wx.getMenuButtonBoundingClientRect();
    const statusBarHeight = sys.statusBarHeight || 20;
    const gap = menu.top - statusBarHeight;
    const navBarHeight = menu.bottom + gap;
    const metrics = {
      statusBarHeight,
      navContentHeight: gap * 2 + menu.height,
      navBarHeight,
      menuButtonHeight: menu.height,
      headerStyle: `padding-top:${statusBarHeight}px;padding-bottom:${gap}px;height:${navBarHeight}px;box-sizing:border-box;align-items:center;`,
      heroPadStyle: `padding-top:${navBarHeight + 8}px;box-sizing:border-box;`
    };
    if (app) app.globalData.navMetrics = metrics;
    return metrics;
  } catch (e) {
    const fallback = {
      statusBarHeight: 20,
      navBarHeight: 64,
      headerStyle: "padding-top:20px;height:64px;box-sizing:border-box;",
      heroPadStyle: "padding-top:72px;box-sizing:border-box;"
    };
    if (app) app.globalData.navMetrics = fallback;
    return fallback;
  }
}

function getNavMetrics() {
  const app = getApp();
  if (app && app.globalData.navMetrics) return app.globalData.navMetrics;
  return initNavMetrics(app);
}

function syncNavBar(page) {
  const metrics = getNavMetrics();
  page.setData({
    navStyle: metrics.headerStyle,
    heroPadStyle: metrics.heroPadStyle
  });
  return metrics;
}

module.exports = {
  initNavMetrics,
  getNavMetrics,
  syncNavBar
};
