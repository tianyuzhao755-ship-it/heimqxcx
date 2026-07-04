const DEFAULT_COLOR = "#D9FF00";

const COLOR_PRESETS = [
  { color: "#D9FF00", label: "荧光极客" },
  { color: "#FF7E67", label: "蜜桃汽水" },
  { color: "#00F5D4", label: "极光星海" },
  { color: "#C77DFF", label: "薰衣草迷雾" },
  { color: "#FF9F43", label: "琥珀暖焰" },
  { color: "#FF6B9D", label: "玫瑰余温" },
  { color: "#38BDF8", label: "冰蓝低燃" },
  { color: "#F43F5E", label: "赤诚烬火" }
];

function normalizeColor(color) {
  if (!color) return DEFAULT_COLOR;
  return String(color).trim().toUpperCase();
}

function hexToRgba(hex, alpha) {
  const normalized = normalizeColor(hex).replace("#", "");
  const r = parseInt(normalized.slice(0, 2), 16);
  const g = parseInt(normalized.slice(2, 4), 16);
  const b = parseInt(normalized.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

function getPresetByColor(color) {
  const accent = normalizeColor(color);
  return COLOR_PRESETS.find((item) => normalizeColor(item.color) === accent) || COLOR_PRESETS[0];
}

function toPageStyle(color) {
  const accent = normalizeColor(color);
  return `--accent-color:${accent};`;
}

function toTabBarStyle(color) {
  const accent = normalizeColor(color);
  return `--accent-color:${accent};`;
}

function toHomeAccentStyles(color) {
  const accent = normalizeColor(color);
  return {
    ballGlowStyle: `background:radial-gradient(circle, ${hexToRgba(accent, 0.28)} 0%, transparent 70%);`,
    ballShellStyle: `border-color:${hexToRgba(accent, 0.45)};box-shadow:0 0 80rpx ${hexToRgba(accent, 0.32)};`
  };
}

function computeProfileComplete(user) {
  if (!user) return 0;
  const fields = [
    user.name && String(user.name).trim(),
    user.city && String(user.city).trim(),
    user.mbti && String(user.mbti).trim(),
    user.bio && String(user.bio).trim(),
    user.ageGroup && String(user.ageGroup).trim(),
    user.customColor
  ];
  const filled = fields.filter(Boolean).length;
  return Math.round((filled / fields.length) * 100);
}

function toWelcomeAccentStyles(color) {
  const accent = normalizeColor(color);
  return {
    welcomeGlowStyle: `background:${hexToRgba(accent, 0.2)};`,
    welcomeAvatarStyle: `border-color:${hexToRgba(accent, 0.35)};box-shadow:0 24rpx 60rpx rgba(0,0,0,0.8), 0 0 48rpx ${hexToRgba(accent, 0.2)};`,
    welcomeHeyStyle: `box-shadow:0 8rpx 24rpx ${hexToRgba(accent, 0.35)};`,
    welcomeSloganStyle: `text-shadow:0 2rpx 16rpx ${hexToRgba(accent, 0.22)},0 0 40rpx ${hexToRgba(accent, 0.08)};`,
    welcomeBtnStyle: `box-shadow:0 16rpx 40rpx ${hexToRgba(accent, 0.18)};`
  };
}

function syncWelcomeTheme(color) {
  const accent = normalizeColor(color || getThemeColor());
  const image = getCoalBallImage(accent);
  const patch = {
    customColor: accent,
    pageStyle: toPageStyle(accent),
    coalBallImage: image,
    ...toWelcomeAccentStyles(accent)
  };
  try {
    const pages = getCurrentPages();
    for (let i = 0; i < pages.length; i++) {
      const page = pages[i];
      if (!page || typeof page.setData !== "function") continue;
      const route = page.route || "";
      if (route.endsWith("pages/welcome/welcome")) {
        page.setData(patch);
      }
    }
  } catch (e) {}
  return patch;
}

function saveCoalThemeIndex(index) {
  try {
    wx.setStorageSync("coalThemeIndex", index);
  } catch (e) {}
}

function getCoalThemeIndex() {
  const coalAvatars = require("./coal-avatars");
  const presets = coalAvatars.getCoalBallPresets();
  const color = getThemeColor();
  const byColor = presets.findIndex(
    (item) => normalizeColor(item.color) === normalizeColor(color)
  );
  if (byColor >= 0) return byColor;
  try {
    const saved = wx.getStorageSync("coalThemeIndex");
    if (typeof saved === "number" && saved >= 0 && saved < presets.length) {
      return saved;
    }
  } catch (e) {}
  return 0;
}

function applyTheme(color) {
  const accent = normalizeColor(color);
  const app = getApp();
  if (app) {
    app.globalData.customColor = accent;
    app.globalData.coalBallImage = getCoalBallImage(accent);
  }
  try {
    wx.setStorageSync("customColor", accent);
  } catch (e) {}
  const coalAvatars = require("./coal-avatars");
  const presets = coalAvatars.getCoalBallPresets();
  const idx = presets.findIndex(
    (item) => normalizeColor(item.color) === accent
  );
  if (idx >= 0) saveCoalThemeIndex(idx);
  syncTabBarTheme(accent);
  syncHomeCoalBall(accent);
  syncWelcomeTheme(accent);
  return accent;
}

function getCoalBallImage(color) {
  const coalAvatars = require("./coal-avatars");
  return coalAvatars.presetByColor(color).image;
}

function getThemeLabel(color) {
  const coalAvatars = require("./coal-avatars");
  return coalAvatars.presetByColor(color).label;
}

function syncHomeCoalBall(color) {
  const accent = normalizeColor(color);
  const image = getCoalBallImage(accent);
  const patch = {
    coalBallImage: image,
    customColor: accent,
    pageStyle: toPageStyle(accent),
    ...toHomeAccentStyles(accent)
  };
  try {
    const pages = getCurrentPages();
    for (let i = 0; i < pages.length; i++) {
      const page = pages[i];
      if (!page || typeof page.setData !== "function") continue;
      const route = page.route || "";
      if (route.endsWith("pages/home/home")) {
        page.setData(patch);
      }
    }
  } catch (e) {}
  return image;
}

function getThemeColor() {
  try {
    const stored = wx.getStorageSync("customColor");
    if (stored) {
      const accent = normalizeColor(stored);
      const app = getApp();
      if (app) {
        app.globalData.customColor = accent;
      }
      return accent;
    }
  } catch (e) {}
  const app = getApp();
  if (app && app.globalData.customColor) {
    return normalizeColor(app.globalData.customColor);
  }
  return DEFAULT_COLOR;
}

function syncTabBarTheme(color) {
  const accent = normalizeColor(color || getThemeColor());
  const tabBarStyle = toTabBarStyle(accent);
  const coalMain = getCoalBallImage(accent);
  try {
    const pages = getCurrentPages();
    for (let i = pages.length - 1; i >= 0; i--) {
      const page = pages[i];
      if (typeof page.getTabBar === "function") {
        const tabBar = page.getTabBar();
        if (tabBar) {
          tabBar.setData({ accentColor: accent, tabBarStyle, coalMain });
        }
      }
    }
  } catch (e) {}
  return accent;
}

function syncPageTheme(page, options = {}) {
  const color = getThemeColor();
  const data = {
    customColor: color,
    pageStyle: toPageStyle(color),
    themeLabel: getThemeLabel(color),
    coalBallImage: getCoalBallImage(color)
  };
  if (options.withHomeAccent) {
    Object.assign(data, toHomeAccentStyles(color));
  }
  page.setData(data);
  syncTabBarTheme(color);
  return color;
}

module.exports = {
  DEFAULT_COLOR,
  COLOR_PRESETS,
  normalizeColor,
  hexToRgba,
  getPresetByColor,
  toPageStyle,
  toTabBarStyle,
  toHomeAccentStyles,
  toWelcomeAccentStyles,
  computeProfileComplete,
  applyTheme,
  getThemeColor,
  getCoalBallImage,
  getThemeLabel,
  saveCoalThemeIndex,
  getCoalThemeIndex,
  syncTabBarTheme,
  syncPageTheme,
  syncHomeCoalBall,
  syncWelcomeTheme
};
