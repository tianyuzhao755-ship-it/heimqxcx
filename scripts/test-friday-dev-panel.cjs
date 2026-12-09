/**
 * 开发者工具自动化：煤球派对「本地测试面板」端到端验证
 *
 * 用法：
 *   1. 打开开发者工具 → 工具 → 自动化（开启服务端口 9420）
 *   2. node scripts/test-friday-dev-panel.cjs
 *
 * 验证内容：
 *   ① 面板在页面上真的渲染出来了（组件内 DOM 有「测试」悬浮按钮）
 *   ② 守卫：devPanelEnabled 由三重守卫决定
 *   ③ 期次时间切换：点「报名中」→ 后端排期真的变了 → 后端 phase 跟着变
 *   ④ 见面段锚定：切换后 weekKey 仍归一回本期（关键回归）
 *   ⑤ 逐阶段切换：报名/匹配/结果/见面 四个阶段后端 phase 全对
 *   ⑥ 还原排期：点「还原排期」→ 后端四段时间全部回到原样
 *   ⑦ 账号切换：切到另一个手机号 → 本地登录态真的换了
 */
const path = require("path");
const fs = require("fs");
const automator = require("miniprogram-automator");

const PROJECT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(PROJECT, "artifacts");
const API_BASE = "http://127.0.0.1:8080";
const ADMIN_PIN = process.env.ADMIN_PIN || "8089";

const PHONE_B = "18636832486";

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

async function adminApi(method, p, body) {
  const res = await fetch(API_BASE + p, {
    method,
    headers: { "Content-Type": "application/json", "X-Admin-Pin": ADMIN_PIN },
    body: body ? JSON.stringify(body) : undefined
  });
  const t = await res.text();
  try {
    return JSON.parse(t);
  } catch {
    return { raw: t };
  }
}

async function readPeriod(weekKey) {
  const r = await adminApi("GET", "/api/manage/tuesday-match/periods");
  const hit = (r.periods || []).find((p) => p.weekKey === weekKey);
  return hit || null;
}

async function readSchedule(weekKey) {
  const r = await fetch(
    `${API_BASE}/api/tuesday-match/schedule?weekKey=${weekKey}`
  ).then((x) => x.json());
  return r;
}

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const miniProgram = await automator.connect({ wsEndpoint: "ws://127.0.0.1:9420" });
  console.log("已连接开发者工具\n");

  /* ---------- 0. 准备：记下原始排期 ---------- */
  const periodsRes = await adminApi("GET", "/api/manage/tuesday-match/periods");
  const activeWeekKey = periodsRes.activeWeekKey || (periodsRes.periods[0] || {}).weekKey;
  const original = await readPeriod(activeWeekKey);
  console.log(`当前期次 ${activeWeekKey}`);
  console.log(
    `  原始排期 报名 ${original.enrollStart}~${original.enrollEnd} | ` +
      `匹配 ${original.matchStart}~${original.matchEnd} | ` +
      `确认 ${original.confirmStart}~${original.confirmEnd} | ` +
      `见面 ${original.meetingStart}~${original.meetingEnd}\n`
  );

  /* ---------- 1. 面板渲染 ---------- */
  const page = await miniProgram.reLaunch("/packageFriday/pages/matching/matching");
  await sleep(2500);

  const d0 = await page.data();
  check(d0.devPanelEnabled === true, "页面 devPanelEnabled = true（守卫通过）", d0.devPanelEnabled);

  // 预先写好 PIN + 测试账号（面板打开时会去读）
  await miniProgram.evaluate((pin) => {
    wx.setStorageSync("coal_friday_match_dev_admin_pin", pin);
    wx.setStorageSync(
      "coal_friday_match_dev_accounts",
      JSON.stringify([
        { phone: "13900000692", name: "女甲" },
        { phone: "18636832486", name: "男乙" }
      ])
    );
  }, ADMIN_PIN);

  const comps = await page.$$("friday-dev-panel");
  check(comps.length === 1, "DOM：页面挂载了 friday-dev-panel 组件", comps.length);
  if (!comps.length) {
    await safeExit(miniProgram, 1);
  }
  const comp = comps[0];

  const cd0 = await comp.data();
  check(cd0.visible === true, "组件 visible = true（面板已渲染）", cd0.visible);
  check(cd0.open === false, "组件默认收起", cd0.open);

  const fab = await comp.$(".fdv-fab");
  check(!!fab, "DOM：组件内存在「测试」悬浮按钮");
  await miniProgram.screenshot({ path: path.join(OUT_DIR, "devpanel-1-fab.png") });

  /* ---------- 2. 展开面板 ---------- */
  await fab.tap();
  await sleep(1500);
  const panel = await comp.$(".fdv-panel");
  check(!!panel, "DOM：展开后存在 .fdv-panel");
  await miniProgram.screenshot({ path: path.join(OUT_DIR, "devpanel-2-open.png") });

  /* ---------- 3. 面板自动加载后台期次 / 会员 ---------- */
  const cd1 = await comp.data();
  check(
    (cd1.periodOptions || []).length > 0,
    "面板自动加载了后台期次列表",
    (cd1.periodOptions || []).length
  );
  check(
    (cd1.memberOptions || []).length > 0,
    "面板自动加载了后台会员列表",
    (cd1.memberOptions || []).length
  );
  check(cd1.weekKey === activeWeekKey, "面板自动选中了当前期次", cd1.weekKey);
  check(
    (cd1.accounts || []).length === 2,
    "面板读到了本地收藏的测试账号",
    (cd1.accounts || []).length
  );

  /* ---------- 4. 切到「报名中」 ---------- */
  await comp.callMethod("onPickPhase", {
    currentTarget: { dataset: { phase: "enroll" } }
  });
  await sleep(2500);

  const after = await readPeriod(activeWeekKey);
  check(
    after.enrollStart !== original.enrollStart,
    "后端排期已改（报名时段变了）",
    { before: original.enrollStart, after: after.enrollStart }
  );
  check(
    after.meetingEnd === original.meetingEnd,
    "见面段保持原样（weekKey 归一锚定）",
    { before: original.meetingEnd, after: after.meetingEnd }
  );

  const t = (s) => Date.parse(String(s).replace(" ", "T") + ":00+08:00");
  check(
    t(after.enrollStart) < t(after.enrollEnd) &&
      t(after.enrollEnd) <= t(after.matchStart) &&
      t(after.matchStart) < t(after.matchEnd) &&
      t(after.matchEnd) <= t(after.confirmStart) &&
      t(after.confirmStart) < t(after.confirmEnd) &&
      t(after.confirmEnd) <= t(after.meetingStart) &&
      t(after.meetingStart) < t(after.meetingEnd),
    "排期顺序合法（报名→匹配→确认→见面）",
    after
  );

  let sched = await readSchedule(activeWeekKey);
  check(sched.weekKey === activeWeekKey, "后台 weekKey 归一仍回到本期", sched.weekKey);
  check(sched.phase === "registration", "后台 phase = registration（报名中）", sched.phase);
  check(sched.canEnroll === true, "后台 canEnroll = true", sched.canEnroll);
  await miniProgram.screenshot({ path: path.join(OUT_DIR, "devpanel-3-enroll.png") });

  /* ---------- 5. 逐阶段切换 ---------- */
  for (const [phase, expectPhase] of [
    ["compute", "compute"],
    ["results", "results"],
    ["meeting", "meeting"]
  ]) {
    await comp.callMethod("onPickPhase", {
      currentTarget: { dataset: { phase } }
    });
    await sleep(2200);
    sched = await readSchedule(activeWeekKey);
    check(sched.phase === expectPhase, `切到「${phase}」→ 后台 phase = ${expectPhase}`, sched.phase);
    check(
      sched.weekKey === activeWeekKey,
      `切到「${phase}」→ weekKey 仍归一回本期`,
      sched.weekKey
    );
  }
  await miniProgram.screenshot({ path: path.join(OUT_DIR, "devpanel-4-meeting.png") });

  /* ---------- 6. 还原排期 ---------- */
  await comp.callMethod("onRestore");
  await sleep(2500);
  const restored = await readPeriod(activeWeekKey);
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
  const same = keys.every((k) => restored[k] === original[k]);
  check(same, "还原排期：四段时间全部回到原样", {
    diff: keys.filter((k) => restored[k] !== original[k]).map((k) => ({
      k,
      orig: original[k],
      now: restored[k]
    }))
  });

  /* ---------- 7. 账号切换 ---------- */
  await comp.callMethod("onSwitchAccount", {
    currentTarget: { dataset: { phone: PHONE_B, name: "男乙" } }
  });
  await sleep(2800);

  const stored = await miniProgram.evaluate(() => ({
    phone: wx.getStorageSync("coal_app_phone"),
    memberId: wx.getStorageSync("meiqiu_member_id"),
    token: wx.getStorageSync("meiqiu_member_token")
  }));
  check(stored.phone === PHONE_B, "切换账号：本地手机号已改成目标号", stored.phone);
  check(!!stored.memberId, "切换账号：已写入 memberId", stored.memberId);
  check(!!stored.token, "切换账号：已写入 member token", !!stored.token);

  const cd2 = await comp.data();
  check(cd2.currentPhone === PHONE_B, "组件当前账号已更新", cd2.currentPhone);

  await sleep(1500);
  const pd = await page.data();
  check(!!pd.rawData, "切换账号后页面已重新拉数据", !!pd.rawData);
  await miniProgram.screenshot({ path: path.join(OUT_DIR, "devpanel-5-switch.png") });

  /* ---------- 8. 守卫自检 ---------- */
  const guard = await miniProgram.evaluate(() => {
    const wxInfo = wx.getDeviceInfo ? wx.getDeviceInfo() : wx.getSystemInfoSync();
    const acct = wx.getAccountInfoSync();
    const cfg = getApp().globalData && getApp().globalData.__fridayApiBase;
    return {
      platform: wxInfo.platform,
      envVersion: acct.miniProgram.envVersion,
      apiBase: cfg || ""
    };
  });
  check(guard.platform === "devtools", "守卫：当前运行在开发者工具", guard.platform);
  check(
    guard.envVersion === "develop" || guard.envVersion === "trial",
    "守卫：非正式版环境",
    guard.envVersion
  );

  console.log(failed ? `\n${failed} 项未通过` : "\n✅ 测试面板端到端全部通过");
  await safeExit(miniProgram, failed ? 1 : 0);
})().catch((err) => {
  console.error("自动化失败:", err.message);
  console.error(err.stack);
  process.exit(1);
});
