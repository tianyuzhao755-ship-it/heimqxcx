/**
 * 复现「煤球派对 · 自动报名开关点了没反应」问题。
 *
 * 背景：
 *   onAutoSwitchChange 里先乐观更新 autoEnroll，成功后调用 applyData(data)，
 *   但 .finally() 又无条件把 autoEnroll 拨回 previous（切换前的旧值）。
 *   → 后端已保存成功，界面开关却弹回原位，用户看到的就是「自动报名无法使用」。
 *
 * 运行：node scripts/repro-auto-enroll-switch.cjs
 */
const path = require("path");
const Module = require("module");

const root = path.resolve(__dirname, "..");

// 仓库根 package.json 是 "type": "module"，会把 .js 当成 ESM。
// 小程序源码是 CommonJS，这里强制按 CJS 编译。
const fs = require("fs");
Module._extensions[".js"] = function (mod, filename) {
  const content = fs.readFileSync(filename, "utf8");
  mod._compile(content, filename);
};

// ---- 极简 wx 桩 -------------------------------------------------------
const toasts = [];
globalThis.wx = {
  getStorageSync: () => "",
  setStorageSync: () => {},
  showToast: (o) => toasts.push(o.title),
  showModal: () => {},
  navigateTo: () => {},
  switchTab: () => {},
  request: () => {},
  createSelectorQuery: () => ({
    in() { return this; },
    select() { return this; },
    boundingClientRect() { return this; },
    exec() {},
  }),
  getSystemInfoSync: () => ({ windowWidth: 375, windowHeight: 667, statusBarHeight: 20 }),
};
globalThis.getApp = () => ({ globalData: {} });
globalThis.getCurrentPages = () => [];

// ---- api 桩：模拟后端成功返回 -----------------------------------------
let preferencesCall = null;
const apiStub = {
  tuesdayMatchSetAutoEnroll: (autoEnroll) => {
    preferencesCall = { autoEnroll };
    // 后端真实返回体（见 /api/tuesday-match/preferences）
    return Promise.resolve({
      ok: true,
      status: "not_enrolled",
      weekKey: "2026-12-11",
      weekLabel: "12月11日（周五）",
      memberId: "MQ_TEST",
      enrolled: false,
      autoEnroll: !!autoEnroll,
      phase: "registration",
      canEnroll: true,
      manualCancelThisWeek: false,
      autoEnrollEffectiveWeekKey: "2026-12-18",
      canManageEnrollment: true,
      message: "已开启自动报名，不影响本期操作；12月18日（周五） 起报名时段自动续报",
    });
  },
  getTuesdayMatchResult: () => Promise.resolve({ ok: true, status: "not_enrolled", autoEnroll: false }),
  getTuesdayMatchMicroQuestions: () => Promise.resolve({ ok: true, needMicroQuestions: false, questions: [] }),
  tuesdayMatchSchedule: () => Promise.resolve({ ok: true, custom: false }),
};

// ---- 替换页面里 require 的 utils/api ---------------------------------
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (/utils\/api$/.test(request)) {
    return apiStub;
  }
  return originalLoad.call(this, request, parent, isMain);
};

let pageDef = null;
globalThis.Page = (def) => { pageDef = def; };
globalThis.Component = () => {};

require(path.join(root, "miniprogram", "packageFriday", "pages", "matching", "matching.js"));

// ---- 模拟页面实例 ---------------------------------------------------
const data = JSON.parse(JSON.stringify(pageDef.data));
const page = Object.assign({}, pageDef, {
  data,
  setData(patch, cb) {
    Object.assign(this.data, patch);
    if (typeof cb === "function") cb();
  },
});
page.getLoggedInPhone = () => "18636832486";

const raw = {
  ok: true,
  status: "not_enrolled",
  weekKey: "2026-12-11",
  weekLabel: "12月11日（周五）",
  memberId: "MQ_TEST",
  enrolled: false,
  autoEnroll: false,
  phase: "registration",
  canEnroll: true,
  canManageEnrollment: true,
  manualCancelThisWeek: false,
  message: "报名开放中",
};

page.applyData(raw);

console.log("初始状态：");
console.log("  view           =", page.data.view);
console.log("  orbitShowAuto  =", page.data.orbitShowAuto);
console.log("  canToggleAuto  =", page.data.canToggleAuto);
console.log("  autoEnroll     =", page.data.autoEnroll);

let failed = 0;
function assert(cond, msg) {
  console.log(`  ${cond ? "✓" : "✗"} ${msg}`);
  if (!cond) failed += 1;
}

console.log("\n用户点开「下期自动报名」开关：");
page.onAutoSwitchChange({ detail: { value: true } });

setTimeout(() => {
  console.log("  后端收到 autoEnroll =", preferencesCall && preferencesCall.autoEnroll);
  console.log("  页面 autoEnroll    =", page.data.autoEnroll);
  console.log("  toast             =", toasts[toasts.length - 1]);
  assert(preferencesCall && preferencesCall.autoEnroll === true, "请求已发给后端并开启自动报名");
  assert(page.data.autoEnroll === true, "开关保持开启状态（未被回滚）");

  console.log("\n用户再关闭开关：");
  page.onAutoSwitchChange({ detail: { value: false } });
  setTimeout(() => {
    console.log("  后端收到 autoEnroll =", preferencesCall && preferencesCall.autoEnroll);
    console.log("  页面 autoEnroll    =", page.data.autoEnroll);
    assert(preferencesCall && preferencesCall.autoEnroll === false, "请求已发给后端并关闭自动报名");
    assert(page.data.autoEnroll === false, "开关保持关闭状态（未被回滚）");

    console.log(failed ? `\n❌ 复现成功：${failed} 项断言失败` : "\n✅ 未复现");
    process.exit(failed ? 1 : 0);
  }, 80);
}, 80);
