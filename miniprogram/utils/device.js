function getDeviceInfo() {
  try {
    if (typeof wx.getDeviceInfo === "function") {
      return wx.getDeviceInfo();
    }
    return wx.getSystemInfoSync();
  } catch (e) {
    return { platform: "unknown" };
  }
}

function getWindowInfo() {
  try {
    if (typeof wx.getWindowInfo === "function") {
      return wx.getWindowInfo();
    }
    return wx.getSystemInfoSync();
  } catch (e) {
    return { statusBarHeight: 20, windowWidth: 375, pixelRatio: 2 };
  }
}

module.exports = {
  getDeviceInfo,
  getWindowInfo
};
