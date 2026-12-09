/**
 * 开发者工具自动化：真实点击测试（模拟用户手指点面板按钮）
 *
 * 用法：node scripts/test-friday-dev-panel-tap.cjs
 *
 * 与 test-friday-dev-panel.cjs 的区别：
 *   那个用 callMethod 直接调组件方法（验证逻辑）
 *   这个用真实 tap 点 DOM 元素（验证事件绑定 + 用户实际能点得到）
 */
const path = require("path");
const fs = require("fs");
const automator = require("miniprogram-automator");

const PROJECT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(PROJECT, "artifacts");
const API_BASE = "http://127.0.0.1:8080";
const ADMIN_PIN = process.env.ADMIN_PIN || "8089";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * 安全退出。
 * 直接调 process.exit() 会在 websocket 还没完全关闭时触发
 * libuv 的 "Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)"（Windows 上退出码 -1），
 * 即使所有断言都通过了也会被判定为失败。
 */
async function safeExit(miniProgram, code) {
  try {
    await miniProgram.disconnect();
  } catch (e) {
    /* ignore */
  }
  await sleep(400);
  process.exit(code);
}

let failed = 0;
function check(cond, label, extra) {
  if (cond) console.log("✓ " + label);
  else {
    failed += 1;
    console.log("❌ " + label + (extra !== undefined ? " → " + JSON.stringify(extra) : ""));
  }
}

async function readSchedule(weekKey) {
  return fetch(`${API_BASE}/api/tuesday-match/schedule?weekKey=${weekKey}`).then((r) => r.json());
}

async function readPeriod(weekKey) {
  const r = await fetch(`${API_BASE}/api/manage/tuesday-match/periods`, {
    headers: { "X-Admin-Pin": ADMIN_PIN }
  }).then((x) => x.json());
  return (r.periods || []).find((p) => p.weekKey === weekKey) || null;
}

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const mp = await automator.connect({ wsEndpoint: "ws://127.0.0.1:9420" });
  console.log("已连接开发者工具\n");

  const page = await mp.reLaunch("/packageFriday/pages/matching/matching");
  await sleep(2200);

  await mp.evaluate((pin) => {
    wx.setStorageSync("coal_friday_match_dev_admin_pin", pin);
    wx.setStorageSync(
      "coal_friday_match_dev_accounts",
      JSON.stringify([{ phone: "13900000692", name: "女甲" }])
    );
  }, ADMIN_PIN);

  const comp = (await page.$$("friday-dev-panel"))[0];

  /* ---------- 1. 点悬浮按钮展开 ---------- */
  const fab = await comp.$(".fdv-fab");
  await fab.tap();
  await sleep(1800);
  check(!!(await comp.$(".fdv-panel")), "真实点击悬浮按钮 → 面板展开");
  await mp.screenshot({ path: path.join(OUT_DIR, "tap-1-open.png") });

  const periodsRes = await fetch(`${API_BASE}/api/manage/tuesday-match/periods`, {
    headers: { "X-Admin-Pin": ADMIN_PIN }
  }).then((x) => x.json());
  const weekKey = periodsRes.activeWeekKey || (periodsRes.periods[0] || {}).weekKey;
  const original = await readPeriod(weekKey);

  /* ---------- 2. 真实点「报名中」按钮 ---------- */
  // 阶段按钮的 class 是 .fdv-btn，按文案区分
  const phaseBtns = await comp.$$(".fdv-btn");
  check(phaseBtns.length === 4, "面板上有 4 个阶段按钮", phaseBtns.length);

  let enrollBtn = null;
  for (const b of phaseBtns) {
    const t = await b.text();
    if (t && t.indexOf("报名中") >= 0) enrollBtn = b;
  }
  check(!!enrollBtn, "找到「报名中」按钮");
  if (enrollBtn) {
    await enrollBtn.tap();
    await sleep(2600);
    const after = await readPeriod(weekKey);
    check(
      after.enrollStart !== original.enrollStart,
      "真实点击「报名中」→ 后端排期已改",
      { before: original.enrollStart, after: after.enrollStart }
    );
    const sched = await readSchedule(weekKey);
    check(sched.phase === "registration", "真实点击「报名中」→ 后台 phase = registration", sched.phase);
    const cd = await comp.data();
    check(cd.hasBackup === true, "点击后自动记录了备份（可还原）", cd.hasBackup);
    check(!!cd.message, "面板给出了结果提示", cd.message);
    await mp.screenshot({ path: path.join(OUT_DIR, "tap-2-enroll.png") });
  }

  /* ---------- 3. 真实点「还原排期」按钮 ---------- */
  const smallBtns = await comp.$$(".fdv-btn-small");
  let restoreBtn = null;
  for (const b of smallBtns) {
    const t = await b.text();
    if (t && t.indexOf("还原排期") >= 0) restoreBtn = b;
  }
  check(!!restoreBtn, "找到「还原排期」按钮");
  if (restoreBtn) {
    await restoreBtn.tap();
    await sleep(2600);
    const restored = await readPeriod(weekKey);
    const keys = [
      "enrollStart",
      "enrollEnd",
      "matchStart",
      "matchEnd",
      "confirmStart",
      "confirmEnd",
      "meetingStart",
      "meetingEnd"
    ];
    const diff = keys.filter((k) => restored[k] !== original[k]);
    check(diff.length === 0, "真实点击「还原排期」→ 四段时间全部回到原样", diff);
    const cd = await comp.data();
    check(cd.hasBackup === false, "还原后备份标记已清空", cd.hasBackup);
  }

  /* ---------- 4. 真实点账号切换 ---------- */
  const acctMain = await comp.$(".fdv-account-main");
  check(!!acctMain, "找到账号条目");
  if (acctMain) {
    await acctMain.tap();
    await sleep(2800);
    const stored = await mp.evaluate(() => wx.getStorageSync("coal_app_phone"));
    check(stored === "13900000692", "真实点击账号 → 已切换到该号", stored);
    const cd = await comp.data();
    check(cd.currentPhone === "13900000692", "面板当前账号已更新", cd.currentPhone);
    await mp.screenshot({ path: path.join(OUT_DIR, "tap-3-switch.png") });
  }

  /* ---------- 5. 真实点「立即跑匹配」 ---------- */
  const smalls = await comp.$$(".fdv-btn-small");
  let runBtn = null;
  for (const b of smalls) {
    const t = await b.text();
    if (t && t.indexOf("立即跑匹配") >= 0) runBtn = b;
  }
  check(!!runBtn, "找到「立即跑匹配」按钮");
  if (runBtn) {
    await runBtn.tap();
    await sleep(3000);
    const cd = await comp.data();
    check(!!cd.message, "点「立即跑匹配」有反馈", cd.message);
    console.log("   反馈:", cd.message);
  }

  console.log(failed ? "\n" + failed + " 项未通过" : "\n✅ 面板真实点击测试全部通过");
  await safeExit(mp, failed ? 1 : 0);
})().catch((e) => {
  console.error("自动化失败:", e.message);
  console.error(e.stack);
  process.exit(1);
});
