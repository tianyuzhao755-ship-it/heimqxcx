/**
 * 主题切换回归测试（node scripts/test-theme-switch.cjs）
 *
 * 覆盖用户反馈的 bug：
 * 1. 切到黑色主题后再切页，页面先闪一下金色（旧主题）。
 * 2. 每次切页都有布局跳动。
 *
 * 思路：用 mock 小程序运行时加载真实源码，模拟「页面模块在黄色主题下已加载缓存，
 * 之后切成黑色主题，再创建页面实例」的时序，断言 onLoad 首帧前数据已是新主题。
 */
const path = require("path");
const fs = require("fs");
const Module = require("module");

const root = path.resolve(__dirname, "..");
const miniRoot = path.join(root, "miniprogram");

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok });
  console.log(`${ok ? "✓" : "✗"} ${name}${detail ? ` — ${detail}` : ""}`);
}

/* ---------------- mock 小程序运行时 ---------------- */
const storage = { uiTheme: "yellow", customColor: "#8B5E3C" };
const appInst = {
  globalData: { uiTheme: "yellow", customColor: "#8B5E3C", coalLevel: 1, coalXp: 0 },
  applyUser() {},
  refreshUser() {
    return Promise.resolve();
  },
  setCoalStats() {}
};
const pageStack = [];
global.getApp = () => appInst;
global.getCurrentPages = () => pageStack.slice();
global.Behavior = (o) => o;
const pageDefs = [];
const compDefs = [];
global.Page = function (o) {
  pageDefs.push(o);
  return o;
};
global.Component = function (o) {
  compDefs.push(o);
  return o;
};
global.App = function (o) {
  appInst.__app = o;
  return o;
};
global.wx = {
  getStorageSync: (k) => (k in storage ? storage[k] : ""),
  setStorageSync: (k, v) => {
    storage[k] = v;
  },
  removeStorageSync: (k) => {
    delete storage[k];
  },
  getSystemInfoSync: () => ({ platform: "devtools", windowWidth: 375, statusBarHeight: 20, pixelRatio: 2 }),
  getWindowInfo: () => ({ windowWidth: 375, windowHeight: 667, statusBarHeight: 20, pixelRatio: 2 }),
  getMenuButtonBoundingClientRect: () => ({ top: 26, bottom: 58, height: 32, width: 87, right: 368 }),
  getAccountInfoSync: () => ({ miniProgram: { envVersion: "develop", appId: "wxmock" } }),
  getDeviceInfo: () => ({ platform: "devtools" }),
  request: ({ fail }) => fail && fail({ errMsg: "mock" }),
  login: ({ success }) => success && success({ code: "mockcode" }),
  setBackgroundColor() {},
  setBackgroundTextStyle() {},
  setNavigationBarColor() {},
  showToast() {},
  showModal() {},
  vibrateShort() {
    return Promise.resolve();
  },
  nextTick: (f) => f && f(),
  createSelectorQuery: () => ({
    in() {
      return this;
    },
    select() {
      return this;
    },
    boundingClientRect() {
      return this;
    },
    exec() {}
  }),
  onKeyboardHeightChange() {},
  offKeyboardHeightChange() {},
  cloud: null,
  onNeedPrivacyAuthorization: null
};

/* ---------------- 加载器（同一份源码，走真实 require 缓存语义） ---------------- */
const cache = new Map();
function load(rel) {
  const p = path.resolve(miniRoot, rel);
  if (cache.has(p)) return cache.get(p).exports;
  const m = new Module(p, null);
  m.filename = p;
  m.paths = Module._nodeModulePaths(path.dirname(p));
  cache.set(p, m);
  const src = fs.readFileSync(p, "utf8");
  const req = (r) => {
    if (r.startsWith(".")) {
      const base = path.resolve(path.dirname(p), r);
      for (const ext of [".js", "/index.js"]) {
        if (fs.existsSync(base + ext)) {
          return load(path.relative(miniRoot, base + ext));
        }
      }
      if (fs.existsSync(base + ".json")) return JSON.parse(fs.readFileSync(base + ".json", "utf8"));
      throw new Error(`Cannot find module ${r}`);
    }
    return require(r);
  };
  const fn = new Function(
    "require", "module", "exports", "wx", "getApp", "getCurrentPages", "console",
    src
  );
  const pageCountBefore = pageDefs.length;
  fn(req, m, m.exports, global.wx, global.getApp, global.getCurrentPages, console);
  // 页面 / 组件模块注册后返回注册的配置对象（与小程序运行时一致）
  if (pageDefs.length > pageCountBefore) return pageDefs[pageDefs.length - 1];
  return m.exports;
}

/* ---------------- 1. 启动：黄色主题下加载页面模块 ---------------- */
load("app.js");
const eventsDef = load("pages/events/events.js");
const matchesDef = load("pages/matches/matches.js");
const theme = load("utils/theme.js");

const YELLOW_BG = theme.PALETTE_YELLOW.pageBg;
const DARK_BG = theme.PALETTE_DARK.pageBg;

/* ---------------- 2. 切到黑色主题 ---------------- */
theme.applyUiTheme("dark");
check("切换皮肤后 getUiTheme = dark", theme.getUiTheme() === "dark");

const tabBarStub = { data: {}, setData(p) { Object.assign(this.data, p); } };

function makeInstance(def, route) {
  const inst = {
    route,
    data: JSON.parse(JSON.stringify(def.data || {})),
    setData(patch, cb) {
      Object.assign(this.data, patch);
      if (typeof cb === "function") cb();
    },
    getTabBar: () => tabBarStub
  };
  // 像小程序运行时一样把页面方法挂到实例上（onLoad 里会调用 this.xxx）
  for (const key of Object.keys(def)) {
    if (typeof def[key] === "function" && !inst[key]) inst[key] = def[key];
  }
  pageStack.push(inst);
  return inst;
}

/* ---------------- 3. 页面实例：onLoad 首帧前必须是黑色主题 ---------------- */
const eventsInst = makeInstance(eventsDef, "pages/events/events");
check(
  "缓存页面定义在注入当前主题前保持隐藏",
  eventsInst.data.pageStyle === "opacity:0" && eventsInst.data.themeReady === false
);

eventsDef.onLoad.call(eventsInst, {});
const styleAfter = String(eventsInst.data.pageStyle || "").toUpperCase();
check("onLoad 后首帧 pageStyle 为黑色主题", styleAfter.indexOf(DARK_BG.toUpperCase()) >= 0, DARK_BG);
check("onLoad 后首帧不含旧的金色主题", styleAfter.indexOf(YELLOW_BG.toUpperCase()) < 0);
check("onLoad 后 uiTheme = dark", eventsInst.data.uiTheme === "dark");
check("onLoad 后已带主题版本号", typeof eventsInst.data.themeVersion === "number");
check("onLoad 后导航尺寸已就绪（不再 onShow 才跳动）", /padding-top/.test(eventsInst.data.navStyle || ""));

/* ---------------- 4. 再切回黄色：所有存活页面被立即广播 ---------------- */
theme.applyUiTheme("yellow");
const styleBack = String(eventsInst.data.pageStyle || "").toUpperCase();
check("切回黄色后缓存页面立即更新", styleBack.indexOf(YELLOW_BG.toUpperCase()) >= 0 && eventsInst.data.uiTheme === "yellow");

/* ---------------- 5. 加载遮罩：只在首次就绪前出现 ---------------- */
const matchesInst = makeInstance(matchesDef, "pages/matches/matches");
matchesDef.onLoad.call(matchesInst);
check("页面 loading 中显示加载遮罩", matchesInst.data.pageLoading === true);
// 最短 1 秒：就绪后先等计时器，再隐藏遮罩
let readyCallback = null;
const realTimeout5 = global.setTimeout;
global.setTimeout = (fn, ms) => {
  if (ms <= 1000) readyCallback = fn;
  return { unref() {} };
};
matchesInst.setData({ loading: false });
global.setTimeout = realTimeout5;
check("数据就绪后仍保留最短展示时间", matchesInst.data.pageLoading === true && typeof readyCallback === "function");
if (readyCallback) readyCallback();
check("最短时长结束后隐藏加载遮罩", matchesInst.data.pageLoading === false);
matchesInst.setData({ loading: true });
check("就绪后的刷新不再遮挡页面", matchesInst.data.pageLoading === false);

/* ---------------- 6. 静态检查：每页都有 page-meta / page-loading ---------------- */
const appJson = JSON.parse(fs.readFileSync(path.join(miniRoot, "app.json"), "utf8"));
const pages = [
  ...appJson.pages,
  ...(appJson.subPackages || []).flatMap((sp) => sp.pages.map((p) => `${sp.root}/${p}`))
];
const missingMeta = [];
const missingLoading = [];
for (const p of pages) {
  const wxml = fs.readFileSync(path.join(miniRoot, `${p}.wxml`), "utf8");
  if (!/^\s*<page-meta page-style="\{\{pageStyle\}\}"\s*\/>/.test(wxml)) missingMeta.push(p);
  if (!wxml.includes('<page-loading show="{{pageLoading}}"')) missingLoading.push(p);
}
check("所有页面 wxml 顶部都有 page-meta（page 根节点同步主题）", missingMeta.length === 0, missingMeta.join(", "));
check("所有页面 wxml 都有 page-loading 遮罩", missingLoading.length === 0, missingLoading.join(", "));
check(
  "app.json 全局注册 page-loading",
  !!(appJson.usingComponents && appJson.usingComponents["page-loading"])
);
const loadingWxml = fs.readFileSync(
  path.join(miniRoot, "components/page-loading/page-loading.wxml"),
  "utf8"
);
check(
  "加载画面使用动图",
  loadingWxml.includes("pl-gif") && loadingWxml.includes("{{resolvedImage}}")
);
const loadingJs = fs.readFileSync(
  path.join(miniRoot, "components/page-loading/page-loading.js"),
  "utf8"
);
check(
  "跳转动画使用图鉴的页面切换表情",
  loadingJs.includes('expr: "switch"') &&
    loadingWxml.includes('/assets/coal-expressions.png') &&
    fs.existsSync(path.join(miniRoot, "assets/coal-expressions.png"))
);
check(
  "加载动图也提供深色版",
  fs.existsSync(path.join(miniRoot, "assets/loading-coal.gif")) &&
    fs.existsSync(path.join(miniRoot, "assets/loading-coal-dark.gif"))
);
check("深色主题自动切换 -dark 动图", loadingJs.includes("-dark.gif") && loadingJs.includes("SKIN_DARK"));
const loadingWxss = fs.readFileSync(
  path.join(miniRoot, "components/page-loading/page-loading.wxss"),
  "utf8"
);
check(
  "加载遮罩等待主题就绪，并从同一份主题快照取底色",
  loadingWxml.includes("mounted && uiClass") &&
    loadingWxml.includes('style="{{themeStyle}}"') &&
    loadingWxss.includes("background-color: var(--page-bg)")
);

load("components/page-loading/page-loading.js");
const loaderDef = compDefs[compDefs.length - 1];
const loader = {
  data: { ...loaderDef.data, image: "" },
  ...loaderDef.methods,
  setData(patch) { Object.assign(this.data, patch); }
};
theme.applyUiTheme("dark");
loader.applyShow(true);
check("深色加载首帧使用当前底色和图鉴第 16 格", loader.data.mounted &&
  loader.data.uiClass === "theme-dark" &&
  loader.data.themeStyle.includes(DARK_BG) && loader.data.switchSpriteStyle.includes("top:-300%"));
theme.applyUiTheme("yellow");
loader.syncTheme();
check("切回浅色后加载遮罩使用浅色快照", loader.data.themeStyle.includes(YELLOW_BG));

const quizMood = load("utils/quiz-coal-mood.js");
const questions = require("../heartpick-backend/assessment-questions.js");
const questionMoods = questions.map((question) => quizMood.moodForQuestion(question));
check("66 道题均有有效的图鉴表情和动效", questions.length === 66 &&
  questionMoods.every((mood) => mood.id !== "default" && mood.exprLabel && mood.anim));
check("测评开始与加载阶段使用对应表情", quizMood.idleMood().expr === "hello" &&
  quizMood.loadingMood().expr === "loading" && quizMood.submittingMood().expr === "loading");

/* ---------------- 6.1 切换页面：加载画面至少 1 秒 ---------------- */

const eventsInst2 = makeInstance(eventsDef, "pages/events/events");
eventsInst2._loadingStartedAt = Date.now();
const captured = [];
const realTimeout = global.setTimeout;
global.setTimeout = (fn, ms) => {
  captured.push(ms);
  return { unref() {} };
};
try {
  eventsDef.onLoad.call(eventsInst2, {});
  // 页面数据就绪（loading: false）后才会开始补足最短时长
  eventsInst2.setData({ loading: false });
} finally {
  global.setTimeout = realTimeout;
}
check(
  "切页时先显示加载画面",
  eventsInst2.data.pageLoading === true,
  String(eventsInst2.data.pageLoading)
);
const minDelays = captured.filter((ms) => ms <= 1000);
check(
  "页面就绪后补足到 1 秒再进入",
  minDelays.length === 1 && minDelays[0] > 900 && minDelays[0] <= 1000,
  captured.join(",") + "ms"
);
const slowInst = makeInstance(eventsDef, "pages/events/events");
slowInst._loadingStartedAt = Date.now() - 800;
slowInst._loadingMinMs = 1000;
let slowDelay = null;
global.setTimeout = (fn, ms) => {
  slowDelay = ms;
  return { unref() {} };
};
try {
  eventsDef.finishPageLoading.call(slowInst);
} finally {
  global.setTimeout = realTimeout;
}
check(
  "已展示 800ms 时只补 200ms",
  typeof slowDelay === "number" && slowDelay > 100 && slowDelay <= 200,
  `${slowDelay}ms`
);

/* ---------------- 7. 会员登记页：进入先播 2 秒加载画面 ---------------- */
const editDef = load("pages/profile-edit/profile-edit.js");
const editInst = makeInstance(editDef, "pages/profile-edit/profile-edit");
check(
  "登记页初始为加载画面（页面未就绪）",
  editInst.data.pageLoading === true && editInst.data.pageReady === false
);
editDef.onLoad.call(editInst, {});
check("app 包装不会提前关闭登记页自己的加载遮罩", editInst.data.pageLoading === true);

const probeInst = makeInstance(editDef, "pages/profile-edit/profile-edit");
probeInst._loadingStartedAt = Date.now() - 500;
let capturedDelay = null;
const realSetTimeout = global.setTimeout;
global.setTimeout = (fn, ms) => {
  capturedDelay = ms;
  return { unref() {} };
};
editDef.finishPageLoading.call(probeInst);
global.setTimeout = realSetTimeout;
check(
  "资料就绪后补足到 2 秒再进入",
  typeof capturedDelay === "number" && capturedDelay > 1300 && capturedDelay <= 1500,
  `${capturedDelay}ms`
);

/* ---------------- 8. 静态检查：不再有模块级旧主题常量 ---------------- */
const homeSrc = fs.readFileSync(path.join(miniRoot, "pages/home/home.js"), "utf8");
check("home.js 不再缓存模块级主题色", !/const initialColor = theme\.getThemeColor\(\)/.test(homeSrc));
const tabSrc = fs.readFileSync(path.join(miniRoot, "custom-tab-bar/index.js"), "utf8");
check("custom-tab-bar 不再缓存模块级主题色", !tabSrc.includes("INITIAL_COLOR"));

/* ---------------- 汇总 ---------------- */
const failed = results.filter((r) => !r.ok);
console.log(`\n=== 结果: ${results.length - failed.length}/${results.length} 通过 ===`);
if (failed.length) {
  console.error("\n失败项:");
  for (const item of failed) console.error(`- ${item.name}`);
  process.exit(1);
}
