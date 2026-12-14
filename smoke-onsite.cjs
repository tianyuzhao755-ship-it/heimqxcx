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
// 会员性别（mock 后端给出的性别）
const genderOf = new Map();

const MY_ID = "MQ20261203MF010157";
const OTHER_ID = "MQ20261203FF0101D5";

function seatsPayload() {
  const me = seatState.get(MY_ID);
  const other = seatState.get(OTHER_ID);
  return {
    ok: true,
    weekKey: "2026-12-04",
    mySeatNo: 1,
    myStatus: me ? "on" : "off",
    myCurrentSeat: me ? me.seatNo : 0,
    mySide: me ? me.side || "" : "",
    myGender: genderOf.get(MY_ID) || "",
    totalSeats: 2,
    seats: [1, 2].map((n) => {
      const meOn = !!me && me.seatNo === n;
      const otherOn = !!other && other.seatNo === n;
      const leftOn = (meOn && me.side === "left") || (otherOn && other.side === "left");
      const rightOn = (meOn && me.side === "right") || (otherOn && other.side === "right");
      const leftGender = leftOn ? (meOn ? genderOf.get(MY_ID) || "男" : genderOf.get(OTHER_ID) || "女") : "";
      const rightGender = rightOn ? (meOn ? genderOf.get(MY_ID) || "男" : genderOf.get(OTHER_ID) || "女") : "";
      return {
        seatNo: n,
        seatLabel: String(n).padStart(2, "0"),
        isMine: n === 1,
        hasKeywords: true,
        memberCount: 2,
        leftSeated: leftOn,
        rightSeated: rightOn,
        leftGender,
        rightGender,
        maleSeated: leftGender === "男" || rightGender === "男",
        femaleSeated: leftGender === "女" || rightGender === "女",
        allSeated: leftOn && rightOn,
        mySide: meOn ? me.side || "" : "",
        myStatus: meOn ? "on" : "off"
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
      const side = (q.match(/side=(\w+)/) || [])[1] || "";
      if (action === "leave") seatState.delete(MY_ID);
      else {
        // 未指定侧别时取空着的一侧（与后端一致）
        const others = [...seatState.values()].filter(
          (s) => s.seatNo === seatNo && s.memberId !== MY_ID
        );
        let finalSide = side;
        if (!finalSide) {
          finalSide = others.some((s) => s.side === "left") ? "right" : "left";
        }
        // 与后端一致：位置被占 / 同性别 → 400
        if (others.some((s) => s.side === finalSide)) {
          opts.success && opts.success({
            statusCode: 400,
            data: { ok: false, error: "这个座位已经有人了" }
          });
          return;
        }
        const myGender = genderOf.get(MY_ID) || "";
        const clash = myGender && others.some((s) => (genderOf.get(s.memberId) || "") === myGender);
        if (clash) {
          opts.success && opts.success({
            statusCode: 400,
            data: { ok: false, error: "这一桌已经有人了（同性别不能同桌）" }
          });
          return;
        }
        seatState.set(MY_ID, { seatNo, memberId: MY_ID, side: finalSide });
      }
      opts.success && opts.success({ statusCode: 200, data: { ok: true, status: action, side } });
      return;
    }

    if (pathOnly === "/api/tuesday-match/onsite/seat-content") {
      const seatNo = Number((q.match(/seatNo=(\d+)/) || [])[1] || 1);
      const withReveal = /withReveal=1/.test(q);
      const withInterp = /withInterpretation=1/.test(q);
      const me = seatState.get(MY_ID);
      const other = seatState.get(OTHER_ID);
      const meOn = !!me && me.seatNo === seatNo;
      const otherOn = !!other && other.seatNo === seatNo;
      const leftOn = (meOn && me.side === "left") || (otherOn && other.side === "left");
      const rightOn = (meOn && me.side === "right") || (otherOn && other.side === "right");
      const maleOn = meOn || otherOn;
      const femaleOn = otherOn;
      const allSeated = leftOn && rightOn;

      const payload = {
        ok: true,
        weekKey: "2026-12-04",
        seatNo,
        seatLabel: String(seatNo).padStart(2, "0"),
        mySeatNo: 1,
        isMySeat: seatNo === 1,
        myStatus: meOn ? "on" : "off",
        leftSeated: leftOn,
        rightSeated: rightOn,
        leftGender: leftOn ? "男" : "",
        rightGender: rightOn ? "女" : "",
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
        // 与真实后端一致：每人 3 个场次特性词，interpretation 是这些词解读拼接的整段
        const traitsOf = {
          [MY_ID]: [
            { word: "眼镜", meaning: "他的外形给人斯文、讲究的感觉。" },
            { word: "细节控", meaning: "在意细节的人，往往把认真藏在日常的小事里。" }
          ],
          [OTHER_ID]: [
            { word: "温柔", meaning: "她的气质温和、让人放松。" },
            { word: "慢热观察者", meaning: "慢热不是冷淡，而是先确认安全再交出真心。" }
          ]
        };
        const ownerOf = (memberId) => ({
          memberId,
          side: memberId === MY_ID ? "A" : "B",
          gender: memberId === MY_ID ? "男" : "女",
          name: memberId === MY_ID ? "阿哲" : "小雨",
          keywords: traitsOf[memberId].map((t) => t.word),
          interpretation: traitsOf[memberId].map((t) => `${t.word}：${t.meaning}`).join(" ")
        });
        const pool = [];
        [MY_ID, OTHER_ID].forEach((id) => {
          const owner = ownerOf(id);
          traitsOf[id].forEach((t) => pool.push({ word: t.word, owner }));
        });
        // 带 keyword 时定位到该关键词的主人（与后端一致），否则随机；
        // 带 exclude（点骰子重摇）时从池里排除当前词。
        const wanted = (q.match(/keyword=([^&]+)/) || [])[1] || "";
        const wantedWord = wanted ? decodeURIComponent(wanted) : "";
        const excluded = (q.match(/exclude=([^&]+)/) || [])[1] || "";
        const excludedWord = excluded ? decodeURIComponent(excluded) : "";
        const rollPool = excludedWord ? pool.filter((p) => p.word !== excludedWord) : pool;
        const picked =
          pool.find((p) => p.word === wantedWord) ||
          (rollPool.length ? rollPool : pool)[
            Math.floor(Math.random() * (rollPool.length ? rollPool.length : pool.length))
          ];
        const owner = picked.owner;
        payload.keyword = picked.word;
        payload.keywordSide = owner.side;
        if (withInterp) payload.keywordInterpretation = owner.interpretation;
        payload.keywordOwner = {
          memberId: owner.memberId,
          side: owner.side,
          gender: owner.gender,
          ...(withReveal ? { name: owner.name } : {})
        };
        payload.entries = [
          {
            memberId: owner.memberId,
            side: owner.side,
            gender: owner.gender,
            keywords: pool.filter((p) => p.owner === owner).map((p) => p.word),
            ...(withReveal ? { name: owner.name } : {}),
            ...(withInterp ? { interpretation: owner.interpretation } : {})
          }
        ];
        if (withReveal) {
          payload.owners = pool.map((p) => ({
            memberId: p.owner.memberId,
            side: p.owner.side,
            name: p.owner.name,
            gender: p.owner.gender,
            keywords: p.owner.keywords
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
    select(sel) {
      this._sels = this._sels || [];
      this._sels.push(String(sel));
      return this;
    },
    boundingClientRect() {
      return this;
    },
    exec(cb) {
      if (!cb) return;
      // 模拟布局：座位图里的桌子 100×60（左上 40,300）；放大画面桌位槽 200×120（居中 88,220）
      const sels = this._sels || [];
      cb(
        sels.map((sel) =>
          sel.indexOf("focus-table") >= 0
            ? { left: 88, top: 220, width: 200, height: 120 }
            : { left: 40, top: 300, width: 100, height: 60 }
        )
      );
    }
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
const waitFor = async (cond, ms = 1500) => {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (cond()) return true;
    await wait(20);
  }
  return false;
};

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
  check(!toasts.includes("已落座"), "落座：不再弹出「已落座」提示", toasts);

  /* 3. 模拟对方落座 → 刷新后关键词出现 */
  seatState.set(OTHER_ID, { seatNo: 1, memberId: OTHER_ID, side: "right" });
  await page.refresh(1);
  await wait(30);

  check(page.data.allSeated === true, "到齐：男女都已落座");
  check(page.data.waiting === false, "到齐：不再等待");
  check(page.data.keyword.length > 0, "到齐：展示随机关键词", page.data.keyword);
  check(page.data.keywordOwnerLabel === "", "到齐：揭晓前不显示归属");
  check(page.data.keywordReveal === false, "到齐：卡片未揭晓");
  check(
    page.data.focusKeywords.length === 1 && page.data.focusKeywords[0].word === page.data.keyword,
    "到齐：只展示随机出来的这一个关键词",
    page.data.focusKeywords
  );

  /* 3b. 骰子：再摇一次，关键词来自男女双方提示词池 */
  const beforeRoll = page.data.keyword;
  page.rollOnsiteKeyword();
  await wait(80);
  check(
    ["眼镜", "细节控", "温柔", "慢热观察者"].includes(page.data.keyword),
    "骰子：摇出的仍是同桌男女双方的特性词",
    page.data.keyword
  );
  check(page.data.keyword !== beforeRoll, "骰子：排除当前词，摇出另一个", {
    before: beforeRoll,
    after: page.data.keyword
  });
  check(page.data.focusKeywords.length === 1, "骰子：只保留一个关键词", page.data.focusKeywords);

  /* 4. 揭晓这是谁的关键词：必须是屏幕上这个关键词的主人 */
  const shownWord = page.data.keyword;
  const EXPECTED = {
    眼镜: { label: "他", name: "阿哲", interp: "斯文、讲究" },
    细节控: { label: "他", name: "阿哲", interp: "把认真藏在日常的小事里" },
    温柔: { label: "她", name: "小雨", interp: "温和、让人放松" },
    慢热观察者: { label: "她", name: "小雨", interp: "先确认安全再交出真心" }
  };
  const expected = EXPECTED[shownWord];
  page.revealOnsiteOwners();
  await wait(40);

  check(page.data.revealed === true, "揭晓：revealed = true");
  check(page.data.keyword === shownWord, "揭晓：关键词不跳变", {
    before: shownWord,
    after: page.data.keyword
  });
  check(page.data.keywordOwnerLabel === expected.label, "揭晓：称呼对应这个关键词的主人", {
    expected: expected.label,
    got: page.data.keywordOwnerLabel
  });
  check(page.data.keywordOwnerName === expected.name, "揭晓：姓名对应这个关键词的主人", {
    expected: expected.name,
    got: page.data.keywordOwnerName
  });
  check(page.data.keywordReveal === true, "揭晓：卡片标记为已揭晓");

  /* 5. 查看解读 → 在上方提示卡里内联展开（解读也必须是同一个人的） */
  page.openOnsiteInterpretation();
  await waitFor(() => !!page.data.hintInterpretation);
  await wait(20);

  check(
    ((page.data.hintInterpretation || "").includes(expected.interp)),
    "解读：正文对应这个关键词的主人",
    page.data.hintInterpretation
  );
  // 再次点击收起
  page.openOnsiteInterpretation();
  await wait(20);
  check(page.data.hintInterpretation === "", "解读：再次点击收起", page.data.hintInterpretation);

  /* 6. 返回 */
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
  check(!toasts.includes("已离座"), "离座：不再弹出「已离座」提示", toasts);

  /* 9. 回归：落座到不是自己匹配的座位
   *    —— 座位开放共享，后端按实际落座会员统计男/女，
   *    座位图上应显示我已落座，双方都到齐时也要展示关键词 */
  seatState.set(OTHER_ID, { seatNo: 2, memberId: OTHER_ID, side: "right" });
  page.onSideSelect({ detail: { seatNo: 2, kind: "left" } });
  await wait(300);
  const seat2 = page.data.seatOptions.find((s) => s.seatNo === 2) || {};
  check(page.data.currentSeat === 2, "别桌落座：当前座位 = #02", page.data.currentSeat);
  check(seat2.occupiedByMe === true, "别桌落座：座位图显示我在此落座", seat2);
  check(seat2.maleSeated === true || seat2.femaleSeated === true, "别桌落座：我这一侧显示已落座", seat2);
  check(page.data.allSeated === true, "别桌落座：双方到齐判定正确", {
    allSeated: page.data.allSeated,
    waiting: page.data.waiting
  });
  check(!!page.data.keyword, "别桌落座：展示关键词内容", page.data.keyword);
  page.onLeaveSeat();
  await wait(60);

  /* 9c. 不在这一桌的人：能看关键词，但不能摇骰子 / 揭晓 / 查看解读 */
  seatState.set(OTHER_ID, { seatNo: 2, memberId: OTHER_ID, side: "left" });
  page.focusSeat(2, "table");
  await wait(300);
  check(page.data.canViewHint === false, "不是本桌：不允许操作提示卡", page.data.canViewHint);
  const outsiderWord = page.data.keyword;
  page.rollOnsiteKeyword();
  await wait(40);
  check(page.data.keyword === outsiderWord, "不是本桌：摇不了骰子", page.data.keyword);
  page.revealOnsiteOwners();
  await wait(40);
  check(page.data.revealed === false, "不是本桌：揭晓不了", page.data.revealed);
  page.openOnsiteInterpretation();
  await wait(40);
  check(page.data.hintInterpretation === "", "不是本桌：看不到解读", page.data.hintInterpretation);
  page.closeFocus();
  await wait(60);

  /* 10. 回归：同一位置并发点击 → 排队，先落座者成功，后者不再弹框 */
  page.closeFocus();
  await wait(30);
  const focusBefore = page.data.focusedSeatNo;
  page.onSideSelect({ detail: { seatNo: 1, kind: "left" } });
  page.onSideSelect({ detail: { seatNo: 1, kind: "left" } });
  await wait(200);
  check(page.data.currentSeat === 1, "并发：先点击者落座成功", page.data.currentSeat);
  check(
    page.data.focusedSeatNo === 1,
    "并发：只有先点击者进入放大弹框",
    { before: focusBefore, after: page.data.focusedSeatNo }
  );
  page.onLeaveSeat();
  await wait(60);
  page.closeFocus();

  /* 10b. 回归：同桌点对面 → 换到对面，不能两边都点亮 */
  page.closeFocus();
  await wait(30);
  page.onSideSelect({ detail: { seatNo: 1, kind: "left" } });
  await wait(200);
  const beforeSwitch = page.data.seatOptions.find((s) => s.seatNo === 1) || {};
  check(beforeSwitch.leftSeated === true, "换座：落座左侧", beforeSwitch);
  page.onSideSelect({ detail: { seatNo: 1, kind: "right" } });
  check(await waitFor(() => seatState.get(MY_ID).side === "right"), "换座：点对面换到右侧", seatState.get(MY_ID));
  await wait(150);
  const afterSwitch = page.data.seatOptions.find((s) => s.seatNo === 1) || {};
  check(
    !(afterSwitch.leftSeated && afterSwitch.rightSeated),
    "换座：同一人不会左右两侧同时点亮",
    afterSwitch
  );
  check(page.data.mySide === "right", "换座：侧别更新为右侧", page.data.mySide);
  // 对面来了另一个人 → 两侧各一人，点对面应提示已有人
  seatState.set(OTHER_ID, { seatNo: 1, memberId: OTHER_ID, side: "left" });
  page.onSideSelect({ detail: { seatNo: 1, kind: "left" } });
  await wait(200);
  const mixed = page.data.seatOptions.find((s) => s.seatNo === 1) || {};
  check(mixed.leftSeated === true && mixed.rightSeated === true, "换座：一桌两人各坐一侧", mixed);
  check(
    page.data.seatTip === "这个位置已经有人" || toasts.includes("这个位置已经有人"),
    "换座：对面有人时提示已经有人",
    { tip: page.data.seatTip, toasts: toasts.slice(-3) }
  );
  seatState.delete(OTHER_ID);
  page.onLeaveSeat();
  await wait(200);
  page.closeFocus();
  await wait(80);

  /* 9b. 缩放动画：防重影（原桌隐藏、落点几何正确、落定后清理） */
  page.onSideSelect({ detail: { seatNo: 1, kind: "left" } });
  check(await waitFor(() => page.data.zoomSourceSeat === 1), "缩放：飞行中隐藏原桌", page.data.zoomSourceSeat);
  const initialStyle = page.data.zoomStyle || "";
  check(/scale\(1\)/.test(initialStyle), "缩放：先落位到原桌再起飞", initialStyle);
  await wait(140);
  const geoStyle = page.data.zoomStyle || "";
  const mScale = geoStyle.match(/scale\(([\d.]+)\)/);
  const mTx = geoStyle.match(/translate\(([-\d.]+)px, ([-\d.]+)px\)/);
  // 源 100×60 @ (40,300)，中心 (90,330)；目标 200×120 @ (88,220)，中心 (188,280)
  check(!!mScale && Math.abs(Number(mScale[1]) - 3.8) < 0.01, "缩放：终态比例 = 目标/源", mScale && mScale[1]);
  check(!!mTx && Math.abs(Number(mTx[1]) - 98) < 0.01 && Math.abs(Number(mTx[2]) + 50) < 0.01, "缩放：位移对齐两桌中心", mTx && [mTx[1], mTx[2]]);
  check(await waitFor(() => page.data.zooming === false), "缩放：落定后撤掉飞层");
  check(page.data.zoomSourceSeat === 0, "缩放：落定后恢复原桌");
  check(page.data.sheetReady === true, "缩放：落定后内容就位");
  page.closeFocus();
  check(await waitFor(() => page.data.focusVisible === false), "缩放：上钻结束关闭画面");
  check(page.data.zooming === false, "缩放：上钻结束无残留飞层");

  page.onLeaveSeat();
  check(await waitFor(() => page.data.currentSeat === 0), "缩放：离座完成");
  page.closeFocus();
  check(await waitFor(() => page.data.focusVisible === false), "缩放：离座后关闭画面");

  /* 10c. 回归：点右侧就坐右侧（不按性别固定左右） */
  page.onSideSelect({ detail: { seatNo: 2, kind: "right" } });
  check(await waitFor(() => page.data.currentSeat === 2), "侧别：右侧落座成功", page.data.currentSeat);
  const rightRow = page.data.seatOptions.find((s) => s.seatNo === 2) || {};
  check(rightRow.rightSeated === true && rightRow.leftSeated === false, "侧别：点右侧只点亮右侧", rightRow);
  check(page.data.mySide === "right", "侧别：记住我坐右侧", page.data.mySide);
  page.onLeaveSeat();
  await wait(200);
  page.closeFocus();
  await wait(80);

  /* 11. 回归：展示的关键词一定属于已落座的某一人 */
  seatState.set(OTHER_ID, { seatNo: 1, memberId: OTHER_ID, side: "right" });
  page.onSideSelect({ detail: { seatNo: 1, kind: "left" } });
  check(await waitFor(() => !!page.data.keyword), "关键词：落座并展示");
  const kw = page.data.keyword;
  const chips = page.data.focusKeywords.map((c) => c.word);
  check(!!kw, "关键词：有展示", kw);
  check(chips.includes(kw), "关键词：一定是已落座成员的关键词之一", { kw, chips });
  page.revealOnsiteOwners();
  await wait(300);
  check(page.data.keyword === kw, "关键词：揭晓后关键词不跳变", { before: kw, after: page.data.keyword });
  check(!!(page.data.keywordOwnerLabel || page.data.keywordOwnerName), "关键词：揭晓后有归属内容", {
    label: page.data.keywordOwnerLabel,
    name: page.data.keywordOwnerName
  });
  page.onLeaveSeat();
  await wait(60);
  page.closeFocus();

  /* 12. 性别规则：每桌只能有一男一女，同性别不能同桌 */
  seatState.clear();
  page.onLeaveSeat();
  await wait(100);
  page.data.myGender = "男";
  genderOf.set(MY_ID, "男");
  // 桌上已有女性 → 男性可以坐
  seatState.set(OTHER_ID, { seatNo: 1, memberId: OTHER_ID, side: "left" });
  genderOf.set(OTHER_ID, "女");
  await page.fetchSeats();
  page.onSideSelect({ detail: { seatNo: 1, kind: "right" } });
  check(await waitFor(() => page.data.currentSeat === 1), "性别：一男一女可以同桌", page.data.currentSeat);
  page.onLeaveSeat();
  await wait(100);
  page.closeFocus();
  await wait(60);
  // 桌上已有男性（另一个人）→ 同为男性不能坐
  const THIRD_ID = "MQ20261203MM0202AA";
  seatState.clear();
  seatState.set(THIRD_ID, { seatNo: 2, memberId: THIRD_ID, side: "left" });
  genderOf.set(THIRD_ID, "男");
  page.onSideSelect({ detail: { seatNo: 2, kind: "right" } });
  await wait(100);
  check(
    /同性别/.test(page.data.seatTip || ""),
    "性别：同性别的桌会被拦截并提示",
    { tip: page.data.seatTip }
  );
  check(page.data.currentSeat === 0, "性别：被拦截时没有落座", page.data.currentSeat);
  seatState.clear();
  genderOf.clear();
  page.data.myGender = "";

  /* 13. 回归：老后端没有左右字段时，我的座位按实际侧别显示（男性点右侧不能亮左侧） */
  const legacyPicker = load("utils/tuesday-onsite.js").buildSeatPicker({
    mySeatNo: 1,
    myStatus: "on",
    myCurrentSeat: 1,
    mySide: "right",
    myGender: "男",
    seats: [
      { seatNo: 1, maleSeated: true, femaleSeated: false, allSeated: false },
      { seatNo: 2, maleSeated: false, femaleSeated: true, allSeated: false }
    ]
  });
  const legacySeat1 = legacyPicker.seats.find((s) => s.seatNo === 1) || {};
  check(
    legacySeat1.leftSeated === false && legacySeat1.rightSeated === true,
    "老后端：男性坐右侧时右侧点亮",
    legacySeat1
  );
  check(legacySeat1.mySide === "right", "老后端：我的侧别为右侧", legacySeat1.mySide);
  const legacySeat2 = legacyPicker.seats.find((s) => s.seatNo === 2) || {};
  check(
    legacySeat2.leftSeated === false && legacySeat2.rightSeated === true,
    "老后端：别人的座位仍按性别推断",
    legacySeat2
  );

  /* 14. 请求确实打到了新接口 */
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
