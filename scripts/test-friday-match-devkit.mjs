/**
 * 煤球派对 · 本地测试工具（devkit）单元测试
 *
 * 运行：node scripts/test-friday-match-devkit.mjs
 *
 * 覆盖：
 * 1. 环境守卫：默认关闭、线上 API 一律拒绝
 * 2. 时间窗生成：四个阶段各自正确、时间不重叠、顺序合法、见面段留足尾巴
 * 3. 账号列表：增删改查
 * 4. 安全默认值：FRIDAY_MATCH_DEV_PANEL 默认 false
 */

import { createRequire } from "module";
import Module from "module";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const MINI_ROOT = path.join(ROOT, "miniprogram");

/* ---- 迷你 CJS 加载器：绕过仓库根 "type": "module" ---- */
const cache = new Map();
function miniRequire(request, fromDir) {
  if (!request.startsWith(".")) return require(request);
  const target = path.resolve(fromDir, request);
  const file = [target, `${target}.js`, path.join(target, "index.js")].find((p) => {
    try {
      return fs.statSync(p).isFile();
    } catch {
      return false;
    }
  });
  if (!file) return require(request);
  if (cache.has(file)) return cache.get(file).exports;

  const mod = new Module(file, null);
  mod.filename = file;
  mod.paths = Module._nodeModulePaths(path.dirname(file));
  const dir = path.dirname(file);
  mod.require = (req) => miniRequire(req, dir);
  cache.set(file, mod);
  mod._compile(fs.readFileSync(file, "utf8"), file);
  return mod.exports;
}

/* ---- 模拟 wx 存储 ---- */
const store = new Map();
globalThis.wx = {
  getStorageSync: (k) => (store.has(k) ? store.get(k) : ""),
  setStorageSync: (k, v) => store.set(k, v),
  removeStorageSync: (k) => store.delete(k),
  getDeviceInfo: () => ({ platform: "devtools" }),
  getAccountInfoSync: () => ({ miniProgram: { envVersion: "develop" } })
};

const devkit = miniRequire("./utils/friday-match-devkit.js", MINI_ROOT);
const config = miniRequire("./utils/config.js", MINI_ROOT);

let passed = 0;
let failed = 0;

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function run(name, fn) {
  console.log(`\n${name}`);
  try {
    await fn();
    console.log(`  ✓ ${name}`);
    passed += 1;
  } catch (e) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${e.message}`);
    failed += 1;
  }
}

/** 'YYYY-MM-DD HH:mm'（北京时间）→ 毫秒 */
function parseChinaMs(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(String(s || ""));
  if (!m) return NaN;
  return (
    Date.UTC(
      Number(m[1]),
      Number(m[2]) - 1,
      Number(m[3]),
      Number(m[4]),
      Number(m[5])
    ) - 8 * 3600 * 1000
  );
}

console.log("煤球派对 · 本地测试工具（devkit）单元测试");

/* ============ 1. 安全默认值与开关 ============ */

await run("config.js 里 devkit 相关开关都导出", () => {
  assert("FRIDAY_MATCH_DEV_PANEL" in config, "缺少 FRIDAY_MATCH_DEV_PANEL 导出");
});

await run("开关值只能是布尔类型（避免误写成字符串 'false'）", () => {
  assert(
    typeof config.FRIDAY_MATCH_DEV_PANEL === "boolean",
    `FRIDAY_MATCH_DEV_PANEL 应为 boolean，实际 ${typeof config.FRIDAY_MATCH_DEV_PANEL}`
  );
});

await run("开关为 false 时面板必然关闭（守卫第①条）", () => {
  const saved = config.FRIDAY_MATCH_DEV_PANEL;
  try {
    config.FRIDAY_MATCH_DEV_PANEL = false;
    assert(
      devkit.isDevPanelEnabled() === false,
      "开关关掉后必须关闭面板"
    );
  } finally {
    config.FRIDAY_MATCH_DEV_PANEL = saved;
  }
});

await run("开关为 true 但环境不对时仍然关闭（守卫第②条）", () => {
  const saved = config.FRIDAY_MATCH_DEV_PANEL;
  const savedInfo = globalThis.wx.getDeviceInfo;
  const savedAcct = globalThis.wx.getAccountInfoSync;
  try {
    config.FRIDAY_MATCH_DEV_PANEL = true;
    // 模拟正式版真机
    globalThis.wx.getDeviceInfo = () => ({ platform: "ios" });
    globalThis.wx.getAccountInfoSync = () => ({
      miniProgram: { envVersion: "release" }
    });
    assert(
      devkit.isDevPanelEnabled() === false,
      "release 环境即使开关打开也必须关闭"
    );
  } finally {
    config.FRIDAY_MATCH_DEV_PANEL = saved;
    globalThis.wx.getDeviceInfo = savedInfo;
    globalThis.wx.getAccountInfoSync = savedAcct;
  }
});

await run("开关为 true 但 API 指向线上时仍然关闭（守卫第③条）", () => {
  const saved = config.FRIDAY_MATCH_DEV_PANEL;
  const savedBase = config.getApiBase;
  try {
    config.FRIDAY_MATCH_DEV_PANEL = true;
    config.getApiBase = () => "https://heimq.cn";
    assert(
      devkit.isDevPanelEnabled() === false,
      "线上 API 即使开关打开也必须关闭"
    );
    config.getApiBase = () => "http://127.0.0.1:8080";
    assert(
      devkit.isDevPanelEnabled() === true,
      "本地 API + 开发环境 + 开关打开 → 面板应开启"
    );
  } finally {
    config.FRIDAY_MATCH_DEV_PANEL = saved;
    config.getApiBase = savedBase;
  }
});

/* ============ 2. 环境守卫 ============ */

await run("线上 API 判定为非本地", () => {
  // 直接测判定逻辑：heimq.cn 永远不算本地
  const base = "https://heimq.cn";
  const isLocal = ["127.0.0.1", "localhost", "192.168."].some((m) =>
    base.toLowerCase().includes(m)
  );
  assert(!isLocal, "heimq.cn 不应被判定为本地");
});

await run("本地 API 判定为本地", () => {
  for (const base of [
    "http://127.0.0.1:8080",
    "http://localhost:8080",
    "http://192.168.1.59:8080"
  ]) {
    const isLocal = ["127.0.0.1", "localhost", "192.168."].some((m) =>
      base.toLowerCase().includes(m)
    );
    assert(isLocal, `${base} 应被判定为本地`);
  }
});

await run("isDevtools / isDevEnvVersion 在开发者工具下为真", () => {
  assert(devkit.isDevtools() === true, "应识别出开发者工具");
  assert(devkit.isDevEnvVersion() === true, "应识别出 develop 环境");
});

await run("release 环境不触发面板", () => {
  globalThis.wx.getAccountInfoSync = () => ({
    miniProgram: { envVersion: "release" }
  });
  globalThis.wx.getDeviceInfo = () => ({ platform: "ios" });
  assert(devkit.isDevtools() === false, "非开发者工具");
  assert(devkit.isDevEnvVersion() === false, "release 环境不是 develop/trial");
  assert(devkit.isDevPanelEnabled() === false, "release 环境必须关闭面板");
  // 复原
  globalThis.wx.getDeviceInfo = () => ({ platform: "devtools" });
  globalThis.wx.getAccountInfoSync = () => ({
    miniProgram: { envVersion: "develop" }
  });
});

/* ============ 3. 时间窗生成 ============ */

const NOW = new Date("2026-12-06T10:20:00Z"); // 北京时间 2026-12-06 18:20

await run("beijingStamp 按 UTC+8 输出", () => {
  const s = devkit.beijingStamp(NOW);
  assert(s === "2026-12-06 18:20", `实际 ${s}`);
});

await run("四个阶段各自把「现在」放在窗口内", () => {
  const expect = {
    enroll: ["enrollStart", "enrollEnd"],
    compute: ["matchStart", "matchEnd"],
    results: ["confirmStart", "confirmEnd"],
    meeting: ["meetingStart", "meetingEnd"]
  };
  for (const [phase, [sKey, eKey]] of Object.entries(expect)) {
    const w = devkit.buildPhaseWindows(phase, NOW);
    const s = parseChinaMs(w[sKey]);
    const e = parseChinaMs(w[eKey]);
    const t = NOW.getTime();
    assert(
      t >= s && t < e,
      `${phase}: 现在 ${t} 不在 [${w[sKey]}, ${w[eKey]}) 内`
    );
  }
});

await run("时间窗严格递增（报名 → 匹配 → 确认 → 见面）", () => {
  for (const phase of ["enroll", "compute", "results", "meeting"]) {
    const w = devkit.buildPhaseWindows(phase, NOW);
    const seq = [
      ["enrollStart", "enrollEnd"],
      ["matchStart", "matchEnd"],
      ["confirmStart", "confirmEnd"],
      ["meetingStart", "meetingEnd"]
    ];
    let prevEnd = -Infinity;
    for (const [sKey, eKey] of seq) {
      const s = parseChinaMs(w[sKey]);
      const e = parseChinaMs(w[eKey]);
      assert(Number.isFinite(s) && Number.isFinite(e), `${phase}: ${sKey}/${eKey} 格式非法`);
      assert(e > s, `${phase}: ${eKey} 必须晚于 ${sKey}`);
      assert(s >= prevEnd, `${phase}: ${sKey} 与上一段重叠`);
      prevEnd = e;
    }
  }
});

await run("见面时段留足尾巴（避免该期被后台锁死）", () => {
  const w = devkit.buildPhaseWindows("meeting", NOW);
  const meetEnd = parseChinaMs(w.meetingEnd);
  const now = NOW.getTime();
  assert(
    meetEnd - now >= devkit.MEETING_TAIL_HOURS * 3600 * 1000 - 1000,
    `见面结束 ${w.meetingEnd} 离现在太近`
  );
});

await run("报名阶段的报名窗口现在就可报名", () => {
  const w = devkit.buildPhaseWindows("enroll", NOW);
  const t = NOW.getTime();
  assert(
    t >= parseChinaMs(w.enrollStart) && t < parseChinaMs(w.enrollEnd),
    `报名窗口 ${w.enrollStart} ~ ${w.enrollEnd} 未覆盖现在`
  );
});

await run("非法阶段回退到第一个阶段（不抛异常）", () => {
  const w = devkit.buildPhaseWindows("bogus", NOW);
  assert(w && w.enrollStart, "应返回可用时间窗");
});

/* ============ 3b. weekKey 归一锚定（关键回归） ============ */

await run("期次标识落在「报名开始日 ~ 见面结束日」区间内", () => {
  // 关键回归：后台 normalizeDateToPeriod() 按「日期区间」归一 weekKey，
  // 如果期次标识落在区间外，后台会归一到别的期次去。
  const weekKey = "2026-12-11";
  const meetingEnd = "2026-12-11 20:00";
  const wkDay = parseChinaMs(`${weekKey} 00:00`);
  for (const phase of ["enroll", "compute", "results", "meeting"]) {
    const w = devkit.buildPhaseWindows(phase, NOW, { meetingEnd });
    const start = parseChinaMs(w.enrollStart);
    const end = parseChinaMs(w.meetingEnd);
    assert(
      wkDay >= start && wkDay < end,
      `${phase}: 期次日 ${weekKey} 不在 [${w.enrollStart}, ${w.meetingEnd}) 区间内`
    );
  }
});

await run("见面段保留在期次原本的见面日", () => {
  const w = devkit.buildPhaseWindows("results", NOW, {
    meetingEnd: "2026-12-11 20:00"
  });
  assert(
    w.meetingEnd === "2026-12-11 20:00",
    `见面结束应保持 2026-12-11 20:00，实际 ${w.meetingEnd}`
  );
});

await run("期次原本的见面时段已过时，自动退到「现在 + 12 小时」", () => {
  const w = devkit.buildPhaseWindows("results", NOW, {
    meetingEnd: "2020-01-01 10:00"
  });
  const end = parseChinaMs(w.meetingEnd);
  assert(
    end >= NOW.getTime() + devkit.MEETING_TAIL_HOURS * 3600 * 1000 - 1000,
    `见面结束 ${w.meetingEnd} 应留足尾巴`
  );
});

await run("不传 meetingEnd 时也能生成合法时间窗", () => {
  const w = devkit.buildPhaseWindows("compute", NOW);
  assert(w.enrollStart && w.meetingEnd, "应返回完整时间窗");
  const seq = [
    ["enrollStart", "enrollEnd"],
    ["matchStart", "matchEnd"],
    ["confirmStart", "confirmEnd"],
    ["meetingStart", "meetingEnd"]
  ];
  let prevEnd = -Infinity;
  for (const [sKey, eKey] of seq) {
    const s = parseChinaMs(w[sKey]);
    const e = parseChinaMs(w[eKey]);
    assert(e > s, `${eKey} 必须晚于 ${sKey}`);
    assert(s >= prevEnd, `${sKey} 与上一段重叠`);
    prevEnd = e;
  }
});

/* ============ 4. 账号列表 ============ */

await run("账号列表增删", () => {
  store.clear();
  assert(devkit.loadDevAccounts().length === 0, "初始应为空");

  const r1 = devkit.addDevAccount("13900000692", "女甲");
  assert(r1.ok, "添加应成功");
  assert(r1.accounts.length === 1, "列表应有 1 条");

  const r2 = devkit.addDevAccount("13900000692", "重复");
  assert(!r2.ok, "重复添加应被拒绝");

  const r3 = devkit.addDevAccount("123", "非法");
  assert(!r3.ok, "非法手机号应被拒绝");

  devkit.addDevAccount("13800000001", "男乙");
  const list = devkit.removeDevAccount("13900000692");
  assert(list.length === 1 && list[0].phone === "13800000001", "删除后应只剩 1 条");
});

await run("账号列表写入 Storage 的 key 正确", () => {
  store.clear();
  devkit.addDevAccount("13900000693", "测试");
  const raw = store.get(devkit.DEV_ACCOUNTS_STORAGE_KEY);
  assert(Array.isArray(raw) && raw.length === 1, "应写入本地 Storage");
  assert(raw[0].phone === "13900000693", "手机号应原样保存");
});

/* ============ 5. 小程序侧阶段判定联动 ============ */

await run("生成的时间窗能被小程序阶段判定识别", () => {
  const scheduleUtil = miniRequire("./utils/tuesday-schedule.js", MINI_ROOT);
  for (const [phase, key] of [
    ["enroll", "registration"],
    ["compute", "compute"],
    ["results", "results"],
    ["meeting", "meeting"]
  ]) {
    const w = devkit.buildPhaseWindows(phase, NOW);
    const src = {
      registration: { start: w.enrollStart, end: w.enrollEnd },
      compute: { start: w.matchStart, end: w.matchEnd },
      results: { start: w.confirmStart, end: w.confirmEnd },
      confirm: { start: w.confirmStart, end: w.confirmEnd },
      meeting: { start: w.meetingStart, end: w.meetingEnd }
    };
    const got = scheduleUtil.resolvePhase(src, NOW);
    assert(got === phase, `${phase}: 阶段判定得到 ${got}`);
  }
});

console.log(`\n结果: ${passed}/${passed + failed} 通过`);
if (failed > 0) process.exit(1);
