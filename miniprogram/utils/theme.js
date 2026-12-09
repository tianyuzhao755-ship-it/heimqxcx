/**
 * 小程序双皮肤：yellow（品牌黄）| dark（原黑主题）
 * 表面色由 uiTheme 控制；accent 仍可由用户煤球色覆盖。
 */

const SKIN_YELLOW = "yellow";
const SKIN_DARK = "dark";
const DEFAULT_SKIN = SKIN_YELLOW;
const STORAGE_SKIN_KEY = "uiTheme";

const DEFAULT_COLOR_BY_SKIN = {
  [SKIN_YELLOW]: "#8B5E3C",
  [SKIN_DARK]: "#B8D84A"
};

const COLOR_PRESETS = [
  { color: "#8B5E3C", label: "暖褐煤光" },
  { color: "#FF7E67", label: "蜜桃汽水" },
  { color: "#5CB8AE", label: "雾青星海" },
  { color: "#C77DFF", label: "薰衣草迷雾" },
  { color: "#FF9F43", label: "琥珀暖焰" },
  { color: "#FF6B9D", label: "玫瑰余温" },
  { color: "#6BA8C9", label: "雾冰蓝" },
  { color: "#F43F5E", label: "赤诚烬火" }
];

/**
 * 奶油杏黄皮肤 — 年轻浅暖；黑主题 PALETTE_DARK 勿改
 */
const PALETTE_YELLOW = {
  pageBg: "#FFF6E8",
  pageText: "#3D2A1F",
  headerBg: "#FFF6E8",
  borderColor: "rgba(92,24,24,0.08)",
  cardBg: "#FFFCFA",
  cardSubtle: "#FFE9C8",
  iconBtnBg: "#5C1818",
  iconBtnText: "#FFF6E8",
  tabBarBg: "#FFFBF5",
  tabBarBorder: "rgba(92,24,24,0.06)",
  tabMuted: "#B39A82",
  tabCenterRing: "#FFF6E8",
  textMuted: "#9A8168",
  textSoft: "rgba(61,42,31,0.40)",
  cardGradientFrom: "#FFFCFA",
  cardGradientTo: "#FFE9C8",
  shadowSoft: "rgba(180,120,60,0.12)",
  btnOnAccent: "#FFF8F0",
  navBarBg: "#FFF6E8",
  navBarTextStyle: "black",
  windowBg: "#FFF6E8",
  bgTextStyle: "dark",
  welcomePageBg: "#FFE8C4",
  welcomeTitle: "#3D2A1F",
  welcomeSlogan: "#5C4030",
  brandHoney: "#C9BE14",
  brandBurgundy: "#5C1818",
  pageBgGlow:
    "radial-gradient(ellipse at 30% 0%, rgba(255,255,255,0.85) 0%, transparent 55%), radial-gradient(ellipse at 90% 100%, rgba(201,190,20,0.10) 0%, transparent 50%)",
  profileHeroTop: "#FFEFD8",
  profileHeroMid: "#FFE0B0",
  bubbleBg: "#FFFCFA",
  bubbleBorder: "rgba(92,24,24,0.10)",
  sheetBg: "#FFFCFA",
  sheetMask: "rgba(61,42,31,0.32)",
  menuRowHighlight: "rgba(92,24,24,0.05)",
  menuRowPress: "rgba(61,42,31,0.04)",
  menuIconBg: "rgba(92,24,24,0.05)",
  menuIconBorder: "rgba(92,24,24,0.08)"
};

/** 原黑主题皮肤 */
const PALETTE_DARK = {
  pageBg: "#0a0a0a",
  pageText: "#f2f2f2",
  headerBg: "#0f0f11",
  borderColor: "#2c2c2e",
  cardBg: "#141416",
  cardSubtle: "#1c1c1e",
  iconBtnBg: "#1c1c1e",
  iconBtnText: "#cccccc",
  tabBarBg: "#0f0f11",
  tabBarBorder: "rgba(255,255,255,0.08)",
  tabMuted: "#8a8a8a",
  tabCenterRing: "#0a0a0a",
  textMuted: "#888888",
  textSoft: "rgba(255,255,255,0.32)",
  cardGradientFrom: "#1c1c1e",
  cardGradientTo: "#2c2c2e",
  shadowSoft: "rgba(0,0,0,0.3)",
  btnOnAccent: "#0a0a0a",
  navBarBg: "#0A0A0A",
  navBarTextStyle: "white",
  windowBg: "#0A0A0A",
  bgTextStyle: "light",
  welcomeTitle: "",
  welcomeSlogan: "",
  welcomePageBg: "",
  brandHoney: "#B8D84A",
  brandBurgundy: "#B8D84A",
  pageBgGlow: "linear-gradient(180deg, #111115 0%, #0a0a0a 100%)",
  profileHeroTop: "#18181b",
  profileHeroMid: "#121214",
  bubbleBg: "rgba(29,29,34,0.96)",
  bubbleBorder: "rgba(184,216,74,0.28)",
  sheetBg: "#141416",
  sheetMask: "rgba(0,0,0,0.55)",
  menuRowHighlight: "rgba(184,216,74,0.06)",
  menuRowPress: "rgba(255,255,255,0.03)",
  menuIconBg: "rgba(255,255,255,0.05)",
  menuIconBorder: "rgba(255,255,255,0.06)"
};

const SKIN_PALETTES = {
  [SKIN_YELLOW]: PALETTE_YELLOW,
  [SKIN_DARK]: PALETTE_DARK
};

function normalizeSkin(skin) {
  const s = String(skin || "")
    .trim()
    .toLowerCase();
  if (s === SKIN_DARK || s === "black") return SKIN_DARK;
  if (s === SKIN_YELLOW || s === "brand" || s === "light") return SKIN_YELLOW;
  return DEFAULT_SKIN;
}

function normalizeColor(color) {
  if (!color) return getDefaultAccent();
  return String(color).trim().toUpperCase();
}

function hexToRgba(hex, alpha) {
  const normalized = normalizeColor(hex).replace("#", "");
  if (normalized.length < 6) return `rgba(0,0,0,${alpha})`;
  const r = parseInt(normalized.slice(0, 2), 16);
  const g = parseInt(normalized.slice(2, 4), 16);
  const b = parseInt(normalized.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

function getDefaultAccent(skin) {
  const s = normalizeSkin(skin || getUiTheme());
  return DEFAULT_COLOR_BY_SKIN[s] || DEFAULT_COLOR_BY_SKIN[DEFAULT_SKIN];
}

/** @deprecated 兼容旧引用：默认强调色随当前皮肤 */
const DEFAULT_COLOR = DEFAULT_COLOR_BY_SKIN[DEFAULT_SKIN];

function getPresetByColor(color) {
  const accent = normalizeColor(color);
  return COLOR_PRESETS.find((item) => normalizeColor(item.color) === accent) || COLOR_PRESETS[0];
}

function getUiTheme() {
  try {
    const app = getApp();
    if (app && app.globalData && app.globalData.uiTheme) {
      return normalizeSkin(app.globalData.uiTheme);
    }
  } catch (e) {}
  try {
    const stored = wx.getStorageSync(STORAGE_SKIN_KEY);
    if (stored) return normalizeSkin(stored);
  } catch (e) {}
  return DEFAULT_SKIN;
}

function getPalette(skin) {
  return SKIN_PALETTES[normalizeSkin(skin || getUiTheme())] || PALETTE_YELLOW;
}

function paletteToCssVars(palette, accent) {
  const a = normalizeColor(accent);
  const honey = palette.brandHoney || a;
  const burgundy = palette.brandBurgundy || a;
  return {
    "--page-bg": palette.pageBg,
    "--page-text": palette.pageText,
    "--header-bg": palette.headerBg,
    "--border-color": palette.borderColor,
    "--card-bg": palette.cardBg,
    "--card-subtle": palette.cardSubtle,
    "--icon-btn-bg": palette.iconBtnBg,
    "--icon-btn-text": palette.iconBtnText,
    "--tab-bar-bg": palette.tabBarBg,
    "--tab-bar-border": palette.tabBarBorder,
    "--tab-muted": palette.tabMuted,
    "--tab-center-ring": palette.tabCenterRing,
    "--text-muted": palette.textMuted,
    "--text-soft": palette.textSoft,
    "--card-gradient-from": palette.cardGradientFrom,
    "--card-gradient-to": palette.cardGradientTo,
    "--shadow-soft": palette.shadowSoft,
    "--accent-color": a,
    "--btn-on-accent": palette.btnOnAccent,
    "--accent-bg": hexToRgba(a, 0.1),
    "--accent-border-soft": hexToRgba(a, 0.2),
    "--accent-glow-soft": hexToRgba(honey, 0.28),
    "--brand-honey": honey,
    "--brand-burgundy": burgundy,
    "--page-bg-glow": palette.pageBgGlow || "none",
    "--welcome-page-bg": palette.welcomePageBg || palette.pageBg,
    "--welcome-title-color": palette.welcomeTitle || a,
    "--welcome-slogan-color": palette.welcomeSlogan || a,
    "--profile-hero-top": palette.profileHeroTop || palette.headerBg,
    "--profile-hero-mid": palette.profileHeroMid || palette.cardSubtle,
    "--bubble-bg": palette.bubbleBg || palette.cardBg,
    "--bubble-border": palette.bubbleBorder || palette.borderColor,
    "--sheet-bg": palette.sheetBg || palette.cardBg,
    "--sheet-mask": palette.sheetMask || "rgba(0,0,0,0.45)",
    "--menu-row-highlight": palette.menuRowHighlight || "transparent",
    "--menu-row-press": palette.menuRowPress || "transparent",
    "--menu-icon-bg": palette.menuIconBg || palette.cardSubtle,
    "--menu-icon-border": palette.menuIconBorder || palette.borderColor
  };
}

function cssVarsToStyle(vars) {
  return Object.keys(vars)
    .map((k) => `${k}:${vars[k]}`)
    .join(";");
}

function toPageStyle(color, skin) {
  const palette = getPalette(skin);
  const accent = normalizeColor(color || getThemeColor());
  return cssVarsToStyle(paletteToCssVars(palette, accent));
}

function toTabBarStyle(color, skin) {
  return toPageStyle(color, skin);
}

function applyChrome(skin, accent) {
  const palette = getPalette(skin);
  const bg = palette.windowBg;
  try {
    wx.setBackgroundColor({
      backgroundColor: bg,
      backgroundColorTop: bg,
      backgroundColorBottom: bg
    });
  } catch (e) {}
  try {
    wx.setBackgroundTextStyle({ textStyle: palette.bgTextStyle });
  } catch (e) {}
  try {
    wx.setNavigationBarColor({
      frontColor: palette.navBarTextStyle === "black" ? "#000000" : "#ffffff",
      backgroundColor: palette.navBarBg,
      animation: { duration: 0, timingFunc: "easeIn" }
    });
  } catch (e) {}
  return accent;
}

function toHomeAccentStyles(color) {
  const accent = normalizeColor(color);
  const skin = getUiTheme();
  if (skin === SKIN_YELLOW) {
    return {
      ballGlowStyle: `background:radial-gradient(circle, rgba(201,190,20,0.22) 0%, rgba(255,232,196,0.35) 40%, transparent 74%);`,
      ballShellStyle: `border-color:rgba(92,24,24,0.12);box-shadow:0 16rpx 48rpx rgba(180,120,60,0.14), 0 0 36rpx rgba(201,190,20,0.16);`
    };
  }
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
  const skin = getUiTheme();
  const btnOn = getPalette(skin).btnOnAccent || "#FFF8F0";
  if (skin === SKIN_YELLOW) {
    return {
      welcomeGlowStyle: `background:radial-gradient(circle, rgba(255,255,255,0.75) 0%, ${hexToRgba(accent, 0.2)} 48%, transparent 72%);`,
      welcomeAvatarStyle: `border-color:${hexToRgba(accent, 0.42)};box-shadow:0 20rpx 52rpx rgba(180,120,60,0.14), 0 0 40rpx ${hexToRgba(accent, 0.22)};`,
      welcomeHeyStyle: `background:linear-gradient(135deg, ${accent} 0%, ${accent}cc 100%);color:${btnOn};box-shadow:0 10rpx 24rpx ${hexToRgba(accent, 0.28)};`,
      welcomeSloganStyle: `text-shadow:none;`,
      welcomeBtnStyle: `background:${accent};color:${btnOn};box-shadow:0 14rpx 36rpx ${hexToRgba(accent, 0.28)};`
    };
  }
  return {
    welcomeGlowStyle: `background:${hexToRgba(accent, 0.2)};`,
    welcomeAvatarStyle: `border-color:${hexToRgba(accent, 0.35)};box-shadow:0 24rpx 60rpx rgba(0,0,0,0.8), 0 0 48rpx ${hexToRgba(accent, 0.2)};`,
    welcomeHeyStyle: `background:linear-gradient(135deg, ${accent} 0%, ${accent}cc 100%);color:${btnOn};box-shadow:0 8rpx 24rpx ${hexToRgba(accent, 0.35)};`,
    welcomeSloganStyle: `text-shadow:0 2rpx 16rpx ${hexToRgba(accent, 0.22)},0 0 40rpx ${hexToRgba(accent, 0.08)};`,
    welcomeBtnStyle: `background:${accent};color:${btnOn};box-shadow:0 16rpx 40rpx ${hexToRgba(accent, 0.28)};`
  };
}

function syncWelcomeTheme(color) {
  const accent = normalizeColor(color || getThemeColor());
  const image = getCoalBallImage(accent);
  const patch = {
    customColor: accent,
    uiTheme: getUiTheme(),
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
  // 黑煤球历史别名（酒红/纯黑/旧荧光等）统一落到 0 号
  if (coalAvatars.isBlackCoalAccent(color)) return 0;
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
  const idx = presets.findIndex((item) => normalizeColor(item.color) === accent);
  if (idx >= 0) saveCoalThemeIndex(idx);
  applyChrome(getUiTheme(), accent);
  syncTabBarTheme(accent);
  syncHomeCoalBall(accent);
  syncWelcomeTheme(accent);
  return accent;
}

/**
 * 应用全局皮肤（后台可切换 yellow | dark）
 */
function applyUiTheme(skin, options = {}) {
  const prev = getUiTheme();
  const next = normalizeSkin(skin);
  const app = getApp();
  if (app) {
    app.globalData.uiTheme = next;
  }
  try {
    wx.setStorageSync(STORAGE_SKIN_KEY, next);
  } catch (e) {}

  let accent = getThemeColor();
  const prevDefault = normalizeColor(getDefaultAccent(prev));
  const accentNorm = normalizeColor(accent);
  const legacyYellowDefaults = [
    "#5C1818",
    "#1C1914",
    "#141414",
    "#000000",
    "#FF9A6A",
    "#D9FF00",
    "#C9BE14",
    "#8B5E3C",
    "#C4A574",
    "#B8956C",
    "#E8B86D",
    "#B8D84A",
    "#C2DB58"
  ];
  const isPrevDefault =
    accentNorm === prevDefault ||
    (prev === SKIN_YELLOW && legacyYellowDefaults.indexOf(accentNorm) >= 0) ||
    (prev === SKIN_DARK &&
      (accentNorm === "#D9FF00" ||
        accentNorm === "#C9BE14" ||
        accentNorm === "#FF9A6A" ||
        accentNorm === "#8B5E3C" ||
        accentNorm === "#C4A574" ||
        accentNorm === "#B8956C" ||
        accentNorm === "#E8B86D" ||
        accentNorm === "#B8D84A" ||
        accentNorm === "#C2DB58"));
  const shouldResetAccent = options.resetAccentToSkinDefault || (prev !== next && isPrevDefault);
  if (shouldResetAccent) {
    // 与煤球轮盘 0 号（黑煤球）当前皮肤色保持一致
    const coalAvatars = require("./coal-avatars");
    accent = coalAvatars.resolveBlackCoalAccent(next);
    try {
      wx.setStorageSync("customColor", accent);
    } catch (e) {}
    if (app) {
      app.globalData.customColor = accent;
      app.globalData.coalBallImage = getCoalBallImage(accent);
    }
    saveCoalThemeIndex(0);
  }

  applyChrome(next, accent);
  syncTabBarTheme(accent);
  syncHomeCoalBall(accent);
  syncWelcomeTheme(accent);
  syncAllVisiblePages(accent);
  return next;
}

function syncAllVisiblePages(color) {
  const accent = normalizeColor(color || getThemeColor());
  const patch = {
    customColor: accent,
    uiTheme: getUiTheme(),
    pageStyle: toPageStyle(accent),
    themeLabel: getThemeLabel(accent),
    coalBallImage: getCoalBallImage(accent)
  };
  try {
    const pages = getCurrentPages();
    for (let i = 0; i < pages.length; i++) {
      const page = pages[i];
      if (!page || typeof page.setData !== "function") continue;
      const data = { ...patch };
      const route = page.route || "";
      if (route.endsWith("pages/home/home")) {
        Object.assign(data, toHomeAccentStyles(accent));
      }
      if (route.endsWith("pages/welcome/welcome")) {
        Object.assign(data, toWelcomeAccentStyles(accent));
      }
      page.setData(data);
    }
  } catch (e) {}
}

function getCoalBallImage(color) {
  const coalAvatars = require("./coal-avatars");
  return coalAvatars.presetByColor(color).image;
}

function getThemeLabel(color) {
  const coalAvatars = require("./coal-avatars");
  const accent = normalizeColor(color);
  const presets = coalAvatars.getCoalBallPresets();
  const found = presets.find((item) => normalizeColor(item.color) === accent);
  if (found) return found.label;
  if (coalAvatars.isBlackCoalAccent(accent)) {
    return presets[0] ? presets[0].label : "暖褐煤光";
  }
  return coalAvatars.presetByColor(accent).label;
}

function syncHomeCoalBall(color) {
  const accent = normalizeColor(color);
  const image = getCoalBallImage(accent);
  const patch = {
    coalBallImage: image,
    customColor: accent,
    uiTheme: getUiTheme(),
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
      let accent = normalizeColor(stored);
      const skin = getUiTheme();
      const coalAvatars = require("./coal-avatars");
      // 黑煤球历史别名 → 当前皮肤唯一对应色（黄=暖褐，黑=柔荧青柠）
      if (coalAvatars.isBlackCoalAccent(accent)) {
        const canonical = coalAvatars.resolveBlackCoalAccent(skin);
        if (accent !== canonical) {
          accent = canonical;
          try {
            wx.setStorageSync("customColor", accent);
          } catch (e2) {}
        }
      } else if (accent === "#00F5D4" || accent === "#38BDF8") {
        accent = accent === "#38BDF8" ? "#6BA8C9" : "#5CB8AE";
        try {
          wx.setStorageSync("customColor", accent);
        } catch (e2) {}
      }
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
  return getDefaultAccent();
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
          tabBar.setData({
            accentColor: accent,
            tabBarStyle,
            coalMain,
            uiTheme: getUiTheme()
          });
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
    uiTheme: getUiTheme(),
    pageStyle: toPageStyle(color),
    themeLabel: getThemeLabel(color),
    coalBallImage: getCoalBallImage(color)
  };
  if (options.withHomeAccent) {
    Object.assign(data, toHomeAccentStyles(color));
  }
  if (options.withWelcomeAccent) {
    Object.assign(data, toWelcomeAccentStyles(color));
  }
  page.setData(data);
  syncTabBarTheme(color);
  applyChrome(getUiTheme(), color);
  return color;
}

/**
 * 从后端 /api/config 拉取 uiTheme 并应用
 */
function fetchAndApplyRemoteTheme() {
  const config = require("./config");
  const base = config.getApiBase();
  return new Promise((resolve) => {
    wx.request({
      url: `${base}/api/config`,
      method: "GET",
      timeout: 8000,
      success(res) {
        const body = res.data || {};
        const remote = body.uiTheme || body.theme;
        if (remote) {
          const next = applyUiTheme(remote);
          resolve(next);
          return;
        }
        resolve(getUiTheme());
      },
      fail() {
        resolve(getUiTheme());
      }
    });
  });
}

module.exports = {
  SKIN_YELLOW,
  SKIN_DARK,
  DEFAULT_SKIN,
  DEFAULT_COLOR,
  DEFAULT_COLOR_BY_SKIN,
  COLOR_PRESETS,
  PALETTE_YELLOW,
  PALETTE_DARK,
  STORAGE_SKIN_KEY,
  normalizeColor,
  normalizeSkin,
  hexToRgba,
  getPresetByColor,
  getDefaultAccent,
  getUiTheme,
  getPalette,
  toPageStyle,
  toTabBarStyle,
  toHomeAccentStyles,
  toWelcomeAccentStyles,
  computeProfileComplete,
  applyTheme,
  applyUiTheme,
  applyChrome,
  getThemeColor,
  getCoalBallImage,
  getThemeLabel,
  saveCoalThemeIndex,
  getCoalThemeIndex,
  syncTabBarTheme,
  syncPageTheme,
  syncHomeCoalBall,
  syncWelcomeTheme,
  syncAllVisiblePages,
  fetchAndApplyRemoteTheme
};
