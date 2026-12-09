/**
 * 开发者工具自动化：账号 × 阶段 矩阵验证
 *
 * 验证「切到某个账号后，页面真的能看到并操作该阶段的界面」。
 *
 * 用法：node scripts/test-friday-account-phases.cjs
 *
 * 页面视图语义（见 miniprogram/utils/tuesday-match.js buildPageState）：
 *   form      = 没报名 → 报名表单
 *   waiting   = 报名了但还没出结果 → 「位子已留好」
 *   matched   = 已配对 → 结果页
 *   unmatched = 报名了但没配上 → 「本期没配上」
 *   missed    = 没报名且已过报名期
 */
const path = require("path");
const fs = require("fs");
const automator = require("miniprogram-automator");

const PROJECT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(PROJECT, "artifacts");
const API_BASE = "http://127.0.0.1:8080";
const ADMIN_PIN = process.env.ADMIN_PIN || "8089";

const PHONE_A = "13900000692"; // 女甲
const PHONE_B = "18636832486"; // 男乙

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * 安全退出。
 * 直接调 process.exit() 会在 websocket 还没完全关闭时触发
 * libuv 的 "Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)"（Windows 上退出码 -1），
 * 即使所有断言都通过了也会被判定为失败。
 * 这里先 disconnect 并等一小会儿，让底层句柄自己收尾。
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

async function readResult(phone) {
  return fetch(`${API_BASE}/api/tuesday-match/result?phone=${phone}`).then((r) => r.json());
}

async function readPeriods() {
  return fetch(`${API_BASE}/api/manage/tuesday-match/periods`, {
    headers: { "X-Admin-Pin": ADMIN_PIN }
  }).then((r) => r.json());
}

/** 页面当前真正显示的视图与可操作状态 */
async function pageState(page) {
  const d = await page.data();
  return {
    view: d.view,
    phase: d.rawData && d.rawData.phase,
    canEnroll: d.canEnroll,
    enrolled: d.enrolled,
    blocked: !!(d.rawData && (d.rawData.blocked || d.rawData.adminBanned)),
    hasPhone: d.hasPhone,
    title: d.title || "",
    sub: d.sub || "",
    // 结果页关键标记
    hasPair: !!(d.rawData && d.rawData.match),
    meetNo: d.meetNo || "",
    feedbackStep: d.feedbackStep || "",
    // 报名页关键标记
    enrollButtonText: d.enrollButtonText || ""
  };
}

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const mp = await automator.connect({ wsEndpoint: "ws://127.0.0.1:9420" });
  console.log("已连接开发者工具\n");

  const page = await mp.reLaunch("/packageFriday/pages/matching/matching");
  await sleep(2500);

  await mp.evaluate(
    (info) => {
      wx.setStorageSync("coal_friday_match_dev_admin_pin", info.pin);
      wx.setStorageSync(
        "coal_friday_match_dev_accounts",
        JSON.stringify([
          { phone: info.a, name: "女甲" },
          { phone: info.b, name: "男乙" }
        ])
      );
    },
    { pin: ADMIN_PIN, a: PHONE_A, b: PHONE_B }
  );

  const comp = (await page.$$("friday-dev-panel"))[0];
  await (await comp.$(".fdv-fab")).tap();
  await sleep(2000);

  const periodsRes = await readPeriods();
  const weekKey = periodsRes.activeWeekKey || (periodsRes.periods[0] || {}).weekKey;
  const original = (periodsRes.periods || []).find((p) => p.weekKey === weekKey);

  /* ---------- 1. 面板能读到账号状态 ---------- */
  let cd = await comp.data();
  check(!!cd.accountStatus, "面板拉到了账号状态表");
  check(
    Object.keys(cd.accountStatus || {}).length >= 2,
    "两个测试号都有状态",
    Object.keys(cd.accountStatus || {})
  );

  /* ---------- 2. 被禁配的号 → 面板显示「被禁配」+ 能解封 ---------- */
  const aId = (await fetch(`${API_BASE}/api/members/lookup-by-phone`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone: PHONE_A })
  }).then((x) => x.json())).memberId;

  await fetch(`${API_BASE}/api/manage/tuesday-match/ban`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Admin-Pin": ADMIN_PIN },
    body: JSON.stringify({ weekKey, memberId: aId, note: "自动化测试：验证面板能解封" })
  }).then((x) => x.json());

  await comp.callMethod("_loadAccountStatus");
  await sleep(1500);
  cd = await comp.data();
  const aStatus = (cd.accountStatus || {})[PHONE_A];
  check(!!aStatus, "禁配后仍能读到 A 号状态", aStatus);
  check(
    !!(aStatus && (aStatus.blocked || aStatus.adminBanned)),
    "面板识别出 A 号被禁配",
    aStatus && { blocked: aStatus.blocked, adminBanned: aStatus.adminBanned }
  );
  check(
    !!(aStatus && aStatus.blockedMessage),
    "面板显示了禁配原因文案",
    aStatus && aStatus.blockedMessage
  );

  await comp.callMethod("onRestoreNormal", {
    currentTarget: { dataset: { phone: PHONE_A } }
  });
  await sleep(2500);
  const afterRestore = await readResult(PHONE_A);
  check(afterRestore.blocked !== true, "解封后 A 号不再被禁配", afterRestore.blockedReason);
  check(afterRestore.canEnroll === true, "解封后 A 号 canEnroll = true", afterRestore.canEnroll);

  /* ---------- 3. 切到「报名中」，把两个号都代报名 ---------- */
  await comp.callMethod("onPickPhase", {
    currentTarget: { dataset: { phase: "enroll" } }
  });
  await sleep(2400);
  let sched = await readSchedule(weekKey);
  check(sched.phase === "registration", "阶段 enrollment：后台 phase = registration", sched.phase);

  for (const phone of [PHONE_A, PHONE_B]) {
    await comp.callMethod("onEnroll", { currentTarget: { dataset: { phone } } });
    await sleep(1800);
  }
  for (const phone of [PHONE_A, PHONE_B]) {
    const r = await readResult(phone);
    check(r.enrolled === true, `${phone} 已代报名（enrolled=true）`, r.status);
  }

  /* ---------- 4. 账号 × 阶段矩阵 ---------- */
  // 后台 phase 名 → 页面期望视图
  const expectView = {
    registration: "waiting",
    compute: "waiting",
    results: "matched",
    meeting: "matched"
  };
  const phases = ["enroll", "compute", "results", "meeting"];

  for (const phase of phases) {
    await comp.callMethod("onPickPhase", {
      currentTarget: { dataset: { phase } }
    });
    await sleep(2400);

    sched = await readSchedule(weekKey);
    const backendPhase = sched.phase;
    check(
      backendPhase === (phase === "enroll" ? "registration" : phase),
      `阶段 ${phase}：后台 phase = ${phase === "enroll" ? "registration" : phase}`,
      backendPhase
    );

    // results 阶段先跑一次匹配，才有配对结果可看
    if (phase === "results") {
      await comp.callMethod("onRunMatch");
      await sleep(3000);
    }

    for (const phone of [PHONE_A, PHONE_B]) {
      await comp.callMethod("onSwitchAccount", {
        currentTarget: {
          dataset: { phone, name: phone === PHONE_A ? "女甲" : "男乙" }
        }
      });
      await sleep(2400);

      const st = await pageState(page);
      const label = `${backendPhase} / ${phone}`;
      const expected = expectView[backendPhase];

      check(st.view === expected, `${label}：页面视图 = ${expected}`, st.view);
      check(st.hasPhone === true, `${label}：登录态有效（hasPhone）`, st.hasPhone);
      check(st.blocked !== true, `${label}：没有被禁配挡住`, st.blocked);
      check(st.phase === backendPhase, `${label}：页面 phase 与后台一致`, st.phase);

      if (backendPhase === "results" || backendPhase === "meeting") {
        check(st.hasPair === true, `${label}：能看到配对结果`, st.hasPair);
        check(!!st.meetNo, `${label}：显示了座位号`, st.meetNo);
      }

      await mp.screenshot({
        path: path.join(OUT_DIR, `matrix-${backendPhase}-${phone}.png`)
      });
    }
  }

  /* ---------- 5. 还原排期 ---------- */
  await comp.callMethod("onRestore");
  await sleep(2500);
  const restored = await readPeriods();
  const rp = (restored.periods || []).find((p) => p.weekKey === weekKey);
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
  const diff = keys.filter((k) => rp[k] !== original[k]);
  check(diff.length === 0, "排期已还原到原始值", diff.map((k) => ({ k, now: rp[k], orig: original[k] })));

  console.log(failed ? "\n" + failed + " 项未通过" : "\n✅ 账号 × 阶段矩阵全部通过");
  await safeExit(mp, failed ? 1 : 0);
})().catch((e) => {
  console.error("自动化失败:", e.message);
  console.error(e.stack);
  process.exit(1);
});
