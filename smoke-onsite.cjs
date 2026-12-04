/**
 * 周五专场 · 线下现场页（独立页面）流程冒烟测试
 *
 * 用 mock 的 wx.request 模拟后端返回，驱动 onsite 页的
 * 「进入现场 → 选落座座位号 → 揭晓归属 → 查看解读弹框」全流程。
 *
 * 用法：node smoke-onsite.cjs
 */
const path = require("path");
const fs = require("fs");
const Module = require("module");

/* ---------------- mock 的接口返回 ---------------- */
const RESPONSES = {
  "/api/tuesday-match/onsite/seats": {
    ok: true,
    weekKey: "2026-12-04",
    mySeatNo: 1,
    totalSeats: 2,
    seats: [
      { seatNo: 1, seatLabel: "01", isMine: true, hasKeywords: true, memberCount: 2 },
      { seatNo: 2, seatLabel: "02", isMine: false, hasKeywords: true, memberCount: 2 }
    ]
  }
};

const requested = [];

global.getApp = () => ({ globalData: { coalLevel: 1, coalXp: 0, customColor: "#8B5E3C" } });
global.getCurrentPages = () => [{ route: "packageFriday/pages/onsite/onsite" }];
global.Behavior = (o) => o;
global.Component = (o) => o;
const pageDefs = [];
global.Page = (o) => { pageDefs.push(o); return o; };
global.App = (o) => o;

const toasts = [];
const storage = { coal_app_phone: "13900000519", meiqiu_member_id: "MQ20261203MF010157" };
global.wx = {
  getStorageSync: (k) => (k in storage ? storage[k] : ""),
  setStorageSync: (k, v) => { storage[k] = v; },
  removeStorageSync: (k) => { delete storage[k]; },
  getSystemInfoSync: () => ({
    platform: "devtools",
    windowWidth: 375,
    windowHeight: 667,
    safeArea: { top: 0, bottom: 0 },
    statusBarHeight: 20,
    pixelRatio: 2
  }),
  getWindowInfo: () => ({ windowWidth: 375, windowHeight: 667, statusBarHeight: 20, pixelRatio: 2 }),
  getAccountInfoSync: () => ({ miniProgram: { envVersion: "develop", appId: "wxmock" } }),
  getDeviceInfo: () => ({ platform: "devtools" }),
  request: (opts) => {
    const url = String(opts.url || "");
    requested.push(url);
    const pathOnly = url.replace(/^https?:\/\/[^/]+/, "").split("?")[0];
    if (pathOnly === "/api/tuesday-match/onsite/seats") {
      const body = RESPONSES[pathOnly];
      opts.success && opts.success({ statusCode: 200, data: body });
      return;
    }
    if (pathOnly === "/api/tuesday-match/onsite/seat-content") {
      const q = url.split("?")[1] || "";
      const seatNo = Number((q.match(/seatNo=(\d+)/) || [])[1] || 1);
      const withReveal = /withReveal=1/.test(q);
      const withInterp = /withInterpretation=1/.test(q);
      const payload = {
        ok: true,
        weekKey: "2026-12-04",
        seatNo,
        seatLabel: String(seatNo).padStart(2, "0"),
        mySeatNo: 1,
        isMySeat: seatNo === 1,
        scene: {
          sceneKey: "appearance",
          sceneName: "颜值场",
          emoji: "✨",
          tagline: "从外形和气质切入"
        },
        topic: "你觉得最加分的外形特质是什么？",
        hintWords: ["诗人"],
        directions: ["聊聊细节"],
        keywords: seatNo === 1
          ? ["眼镜", "穿搭", "笑起来很温柔", "手指好看"]
          : ["戴眼镜", "爱穿深色", "笑起来很温柔", "说话慢"],
        entries: seatNo === 1
          ? [{ memberId: "m2", side: "B", gender: "女", keywords: ["眼镜", "穿搭"],
              ...(withInterp ? { interpretation: "TA 的外形给人斯文、讲究的感觉。" } : {}),
              ...(withReveal ? { name: "小雨", occupation: "设计师" } : {}) }]
          : [{ memberId: "m1", side: "A", gender: "男", keywords: ["戴眼镜", "爱穿深色"],
              ...(withInterp ? { interpretation: "TA 的外形给人沉稳、有条理的感觉。" } : {}),
              ...(withReveal ? { name: "阿哲", occupation: "工程师" } : {}) },
             { memberId: "m2", side: "B", gender: "女", keywords: ["笑起来很温柔", "说话慢"],
              ...(withInterp ? { interpretation: "TA 的笑容很有感染力。" } : {}),
              ...(withReveal ? { name: "小雨", occupation: "设计师" } : {}) }]
      };
      if (withReveal) {
        payload.owners = payload.entries.map((e) => ({
          memberId: e.memberId, side: e.side, name: e.name || "匿名", gender: e.gender, keywords: e.keywords
        }));
      }
      opts.success && opts.success({ statusCode: 200, data: payload });
      return;
    }
    opts.fail && opts.fail({ errMsg: "mock: no route " + pathOnly });
  },
  login: () => {},
  setBackgroundColor: () => {},
  setNavigationBarColor: () => {},
  showToast: (o) => toasts.push(o.title),
  showModal: () => {},
  vibrateShort: () => Promise.resolve(),
  nextTick: (f) => f && f(),
  navigateTo: (o) => { requested.push("navigateTo:" + o.url); },
  navigateBack: () => { requested.push("navigateBack"); },
  redirectTo: (o) => { requested.push("redirectTo:" + o.url); },
  createSelectorQuery: () => ({
    in() { return this; }, select() { return this; },
    boundingClientRect() { return this; }, exec() {}
  }),
  cloud: null
};

/* ---------------- 加载 miniprogram 源码 ---------------- */
const cache = new Map();
function load(rel) {
  const p = path.resolve("miniprogram", rel);
  if (cache.has(p)) return cache.get(p).exports;
  const m = new Module(p, null);
  m.filename = p;
  m.paths = Module._nodeModulePaths(path.dirname(p));
  cache.set(p, m);
  const src = fs.readFileSync(p, "utf8");
  const req = (r) => {
    if (r.startsWith(".")) {
      const b = path.resolve(path.dirname(p), r);
      for (const e of [".js", "/index.js"]) {
        if (fs.existsSync(b + e)) {
          return load(path.relative(path.resolve("miniprogram"), b + e));
        }
      }
      if (fs.existsSync(b + ".json")) {
        return JSON.parse(fs.readFileSync(b + ".json", "utf8"));
      }
      throw new Error("Cannot find module " + r);
    }
    return require(r);
  };
  const fn = new Function(
    "require", "module", "exports", "wx", "getApp", "getCurrentPages",
    "Page", "Component", "Behavior", "App", src
  );
  fn(req, m, m.exports, global.wx, global.getApp, global.getCurrentPages,
     global.Page, global.Component, global.Behavior, global.App);
  return m.exports;
}

load("packageFriday/pages/onsite/onsite.js");

/* ---------------- 断言 ---------------- */
let failed = 0;
function check(cond, label, extra) {
  if (cond) {
    console.log("✓ " + label);
  } else {
    failed += 1;
    console.log("❌ " + label + (extra !== undefined ? " → " + JSON.stringify(extra) : ""));
  }
}

const def = pageDefs[pageDefs.length - 1];
const page = Object.assign({}, def);
page.data = JSON.parse(JSON.stringify(def.data || {}));
page.setData = function (obj, cb) {
  Object.assign(page.data, obj || {});
  if (cb) cb();
};
page.selectComponent = () => null;
page.getTabBar = () => null;
page.route = "packageFriday/pages/onsite/onsite";

(async () => {
  /* 1. 加载：座位清单 + 自己座位关键词 */
  page.onLoad({ weekKey: "2026-12-04" });
  await new Promise((r) => setTimeout(r, 30));

  check(page.data.loading === false, "加载：完成");
  check(page.data.error === "", "加载：无错误", page.data.error);
  check(page.data.seatOptions.length === 2, "加载：拿到 2 个座位", page.data.seatOptions.length);
  check(page.data.mySeatLabel === "#01", "加载：留座座位号 #01", page.data.mySeatLabel);
  check(page.data.seatLabel === "#01", "加载：背景常驻座位号 = #01", page.data.seatLabel);
  check(page.data.keywords.length === 4, "加载：展示 4 个关键词", page.data.keywords.length);
  check(
    page.data.keywords.every((k) => !k.ownerName && !k.revealed),
    "加载：关键词归属未泄露"
  );
  check(page.data.scene.sceneName === "颜值场", "加载：场景信息", page.data.scene.sceneName);
  check(page.data.topic.length > 0, "加载：破冰话题");

  /* 2. 轮换座位：选别的座位号 */
  page.onOnsiteSeatSelect({ currentTarget: { dataset: { seat: 2 } } });
  await new Promise((r) => setTimeout(r, 30));

  check(page.data.currentSeat === 2, "换座：当前座位切到 #02");
  check(page.data.seatLabel === "#02", "换座：背景座位号跟着变", page.data.seatLabel);
  check(page.data.keywords.length === 4, "换座：别的桌也是 4 个关键词（两人混排）");
  check(
    page.data.keywords.some((k) => k.side === "A") &&
      page.data.keywords.some((k) => k.side === "B"),
    "换座：两人关键词混排"
  );

  /* 3. 揭晓这是谁的关键词 */
  page.revealOnsiteOwners();
  await new Promise((r) => setTimeout(r, 30));

  check(page.data.revealed === true, "揭晓：revealed = true");
  check(page.data.owners.length === 2, "揭晓：返回 2 位归属", page.data.owners.length);
  check(
    page.data.owners.every((o) => typeof o.keywordsText === "string" && o.keywordsText.length > 0),
    "揭晓：归属带关键词文本"
  );
  check(
    page.data.keywords.some((k) => k.revealed && k.ownerName),
    "揭晓：关键词卡片显示归属"
  );

  /* 4. 点击解读 → 弹框 */
  page.openOnsiteInterpretation();
  await new Promise((r) => setTimeout(r, 30));

  check(page.data.showInterpretationModal === true, "解读：弹框打开");
  check(
    !!(page.data.interpretationModal && page.data.interpretationModal.interpretation),
    "解读：弹框带解读正文"
  );
  check(
    !!(page.data.interpretationModal && page.data.interpretationModal.keywords.length),
    "解读：弹框带关键词"
  );

  /* 5. 关闭 + 返回 */
  page.closeOnsiteInterpretation();
  check(page.data.showInterpretationModal === false, "解读：弹框可关闭");
  page.goBack();
  check(
    requested.some((u) => u === "navigateBack" || u.startsWith("redirectTo:")),
    "返回：可回到匹配页"
  );

  /* 6. 请求确实打到了新接口 */
  check(
    requested.some((u) => u.includes("/api/tuesday-match/onsite/seats")),
    "接口：调用了 onsite/seats"
  );
  check(
    requested.some((u) => u.includes("/api/tuesday-match/onsite/seat-content")),
    "接口：调用了 onsite/seat-content"
  );

  console.log(failed ? `\n${failed} 项未通过` : "\n✅ 线下现场页流程全部通过");
  process.exit(failed ? 1 : 0);
})();
