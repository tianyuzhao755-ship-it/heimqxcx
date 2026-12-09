/**
 * 周五专场 · 线下现场页（独立页面）流程冒烟测试
 *
 * 用 mock 的 wx.request 模拟后端返回，驱动 onsite 页的
 * 「落座 → 等待对方 → 双方到齐出关键词 → 揭晓归属 → 查看解读 → 离座」全流程。
 *
 * 用法：node smoke-onsite.cjs
 */
const path = require("path");
const fs = require("fs");
const Module = require("module");

/* ---------------- mock 的接口返回 ---------------- */

// 落座状态：memberId → { seatNo, status }
const seatState = new Map();

const MY_ID = "MQ20261203MF010157";
const OTHER_ID = "MQ20261203FF0101D5";

function seatsPayload() {
  return {
    ok: true,
    weekKey: "2026-12-04",
    mySeatNo: 1,
    myStatus: seatState.get(MY_ID) ? "on" : "off",
    myCurrentSeat: seatState.get(MY_ID) ? seatState.get(MY_ID).seatNo : 0,
    totalSeats: 2,
    seats: [1, 2].map((n) => {
      const maleOn = [...seatState.values()].some(
        (s) => s.seatNo === n && s.memberId === MY_ID
      );
      const femaleOn = [...seatState.values()].some(
        (s) => s.seatNo === n && s.memberId === OTHER_ID
      );
      return {
        seatNo: n,
        seatLabel: String(n).padStart(2, "0"),
        isMine: n === 1,
        hasKeywords: true,
        memberCount: 2,
        maleSeated: maleOn,
        femaleSeated: femaleOn,
        allSeated: maleOn && femaleOn,
        myStatus: maleOn ? "on" : "off"
      };
    })
  };
}

const requested = [];

global.getApp = () => ({
  globalData: {
    coalLevel: 1,
    coalXp: 0,
    customColor: "#8B5E3C",
    navMetrics: null
  }
});
global.getCurrentPages = () => [{ route: "packageFriday/pages/onsite/onsite" }];
global.Behavior = (o) => o;
global.Component = (o) => o;
const pageDefs = [];
global.Page = (o) => {
  pageDefs.push(o);
  return o;
};
global.App = (o) => o;

const toasts = [];
const storage = { coal_app_phone: "13900000519", meiqiu_member_id: MY_ID };
global.wx = {
  getStorageSync: (k) => (k in storage ? storage[k] : ""),
  setStorageSync: (k, v) => {
    storage[k] = v;
  },
  removeStorageSync: (k) => {
    delete storage[k];
  },
  getSystemInfoSync: () => ({
    platform: "devtools",
    windowWidth: 375,
    windowHeight: 667,
    safeArea: { top: 0, bottom: 0 },
    statusBarHeight: 20,
    pixelRatio: 2
  }),
  getWindowInfo: () => ({
    windowWidth: 375,
    windowHeight: 667,
    statusBarHeight: 20,
    pixelRatio: 2
  }),
  getMenuButtonBoundingClientRect: () => ({
    top: 24,
    bottom: 56,
    height: 32,
    left: 300,
    right: 332
  }),
  getAccountInfoSync: () => ({
    miniProgram: { envVersion: "develop", appId: "wxmock" }
  }),
  getDeviceInfo: () => ({ platform: "devtools" }),
  request: (opts) => {
    const url = String(opts.url || "");
    requested.push(url);
    const pathOnly = url.replace(/^https?:\/\/[^/]+/, "").split("?")[0];
    const q = url.split("?")[1] || "";

    if (pathOnly === "/api/tuesday-match/onsite/seats") {
      opts.success && opts.success({ statusCode: 200, data: seatsPayload() });
      return;
    }

    if (pathOnly === "/api/tuesday-match/onsite/seat") {
      const seatNo = Number((q.match(/seatNo=(\d+)/) || [])[1] || 0);
      const action = (q.match(/action=(\w+)/) || [])[1] || "sit";
      if (action === "leave") seatState.delete(MY_ID);
      else seatState.set(MY_ID, { seatNo, memberId: MY_ID });
      opts.success && opts.success({ statusCode: 200, data: { ok: true, status: action } });
      return;
    }

    if (pathOnly === "/api/tuesday-match/onsite/seat-content") {
      const seatNo = Number((q.match(/seatNo=(\d+)/) || [])[1] || 1);
      const withReveal = /withReveal=1/.test(q);
      const withInterp = /withInterpretation=1/.test(q);
      const maleOn = [...seatState.values()].some((s) => s.seatNo === seatNo && s.memberId === MY_ID);
      const femaleOn = [...seatState.values()].some(
        (s) => s.seatNo === seatNo && s.memberId === OTHER_ID
      );
      const allSeated = maleOn && femaleOn;

      const payload = {
        ok: true,
        weekKey: "2026-12-04",
        seatNo,
        seatLabel: String(seatNo).padStart(2, "0"),
        mySeatNo: 1,
        isMySeat: seatNo === 1,
        myStatus: maleOn ? "on" : "off",
        maleSeated: maleOn,
        femaleSeated: femaleOn,
        allSeated,
        waiting: !allSeated,
        waitingHint: allSeated ? "" : maleOn ? "等她落座，就能揭晓关键词" : "等他落座，就能揭晓关键词",
        scene: {
          sceneKey: "appearance",
          sceneName: "颜值场",
          emoji: "✨",
          tagline: "从外形和气质切入"
        },
        keywords: [],
        entries: []
      };

      if (allSeated) {
        const word = seatNo === 1 ? "眼镜" : "戴眼镜";
        const side = seatNo === 1 ? "B" : "A";
        payload.keyword = word;
        payload.keywordSide = side;
        payload.keywordOwner = {
          memberId: side === "A" ? MY_ID : OTHER_ID,
          side,
          gender: side === "A" ? "男" : "女",
          ...(withReveal ? { name: side === "A" ? "阿哲" : "小雨" } : {})
        };
        payload.entries = [
          {
            memberId: side === "A" ? MY_ID : OTHER_ID,
            side,
            gender: side === "A" ? "男" : "女",
            keywords: [word],
            ...(withReveal ? { name: side === "A" ? "阿哲" : "小雨" } : {}),
            ...(withInterp ? { interpretation: "TA 的外形给人斯文、讲究的感觉。" } : {})
          }
        ];
        if (withReveal) {
          payload.owners = payload.entries.map((e) => ({
            memberId: e.memberId,
            side: e.side,
            name: e.name,
            gender: e.gender,
            keywords: e.keywords
          }));
        }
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
  navigateTo: (o) => {
    requested.push("navigateTo:" + o.url);
  },
  navigateBack: () => {
    requested.push("navigateBack");
  },
  redirectTo: (o) => {
    requested.push("redirectTo:" + o.url);
  },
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
  fn(
    req, m, m.exports, global.wx, global.getApp, global.getCurrentPages,
    global.Page, global.Component, global.Behavior, global.App
  );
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
    console.log(
      "❌ " + label + (extra !== undefined ? " → " + JSON.stringify(extra) : "")
    );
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

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  /* 1. 加载：座位清单（未落座） */
  page.onLoad({ weekKey: "2026-12-04" });
  await wait(30);

  check(page.data.loading === false, "加载：完成");
  check(page.data.error === "", "加载：无错误", page.data.error);
  check(page.data.seatOptions.length === 2, "加载：拿到 2 个座位", page.data.seatOptions.length);
  check(page.data.mySeatLabel === "#01", "加载：留座座位号 #01", page.data.mySeatLabel);
  check(page.data.seated === false, "加载：初始未落座");
  check(page.data.seatLabel === "未落座", "加载：初始显示未落座", page.data.seatLabel);
  check(page.data.waiting === true, "加载：等待双方落座");
  check(page.data.keyword === "", "加载：未落座不展示关键词", page.data.keyword);
  check(page.data.scene.sceneName === "颜值场", "加载：场景信息", page.data.scene.sceneName);

  /* 2. 点击座位 → 落座 */
  page.onSeatTap({ currentTarget: { dataset: { seat: 1 } } });
  await wait(40);

  check(page.data.currentSeat === 1, "落座：当前座位 = #01");
  check(page.data.seated === true, "落座：状态 = 已落座");
  check(page.data.seatLabel === "#01", "落座：主视觉显示 #01", page.data.seatLabel);
  check(page.data.maleSeated === true, "落座：他已落座");
  check(page.data.femaleSeated === false, "落座：她还没落座");
  check(page.data.allSeated === false, "落座：还没都到齐");
  check(page.data.waiting === true, "落座：仍在等待对方");
  check(page.data.keyword === "", "落座：未到齐不出关键词");
  check(toasts.includes("已落座"), "落座：toast 提示", toasts);

  /* 3. 模拟对方落座 → 刷新后关键词出现 */
  seatState.set(OTHER_ID, { seatNo: 1, memberId: OTHER_ID });
  await page.refresh(1);
  await wait(30);

  check(page.data.allSeated === true, "到齐：男女都已落座");
  check(page.data.waiting === false, "到齐：不再等待");
  check(page.data.keyword.length > 0, "到齐：展示随机关键词", page.data.keyword);
  check(page.data.keywordOwnerLabel === "", "到齐：揭晓前不显示归属");
  check(page.data.keywordReveal === false, "到齐：卡片未揭晓");

  /* 4. 揭晓这是谁的关键词 */
  page.revealOnsiteOwners();
  await wait(40);

  check(page.data.revealed === true, "揭晓：revealed = true");
  check(page.data.keywordOwnerLabel === "她", "揭晓：显示称呼", page.data.keywordOwnerLabel);
  check(page.data.keywordOwnerName === "小雨", "揭晓：显示姓名", page.data.keywordOwnerName);
  check(page.data.keywordReveal === true, "揭晓：卡片标记为已揭晓");

  /* 5. 点击解读 → 弹框 */
  page.openOnsiteInterpretation();
  await wait(40);

  check(page.data.showInterpretationModal === true, "解读：弹框打开");
  check(
    !!(page.data.interpretationModal && page.data.interpretationModal.interpretation),
    "解读：弹框带解读正文"
  );
  check(
    !!(page.data.interpretationModal && page.data.interpretationModal.keywords.length),
    "解读：弹框带关键词"
  );

  /* 6. 关闭 + 返回 */
  page.closeOnsiteInterpretation();
  check(page.data.showInterpretationModal === false, "解读：弹框可关闭");
  page.goBack();
  check(
    requested.some((u) => u === "navigateBack" || u.startsWith("redirectTo:")),
    "返回：可回到匹配页"
  );

  /* 7. 离座 → 清空关键词，回到等待状态 */
  page.onLeaveSeat();
  await wait(40);

  check(page.data.currentSeat === 0, "离座：当前座位清空");
  check(page.data.seated === false, "离座：状态 = 未落座");
  check(page.data.seatLabel === "未落座", "离座：主视觉回到未落座", page.data.seatLabel);
  check(page.data.keyword === "", "离座：关键词已清空", page.data.keyword);
  check(page.data.waiting === true, "离座：回到等待状态");
  check(toasts.includes("已离座"), "离座：toast 提示", toasts);

  /* 8. 请求确实打到了新接口 */
  check(
    requested.some((u) => u.includes("/api/tuesday-match/onsite/seats")),
    "接口：调用了 onsite/seats"
  );
  check(
    requested.some((u) => u.includes("/api/tuesday-match/onsite/seat-content")),
    "接口：调用了 onsite/seat-content"
  );
  check(
    requested.some((u) => u.includes("/api/tuesday-match/onsite/seat?")),
    "接口：调用了落座/离座接口"
  );

  console.log(failed ? `\n${failed} 项未通过` : "\n✅ 线下现场页流程全部通过");
  process.exit(failed ? 1 : 0);
})();
