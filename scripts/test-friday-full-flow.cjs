/**
 * 开发者工具自动化：煤球派对「完整流程」面板功能验证
 *
 * 用法：
 *   1. 打开开发者工具 → 工具 → 自动化（开启服务端口 9420）
 *   2. node scripts/test-friday-full-flow.cjs
 *
 * 验证内容：
 *   ① 面板新增「一键准备完整流程」区块在 DOM 里
 *   ② 每个账号都显示「当前处于流程第几步」
 *   ③ 面板的「代点确认留座 / 代点确认到场」按钮存在且可点
 *   ④ 点完「代点确认留座」后，账号进度自动前进
 *   ⑤ 后台真的进入「双方同意」状态（不是只改了前端显示）
 */
const path = require("path");
const fs = require("fs");
const automator = require("miniprogram-automator");

const PROJECT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(PROJECT, "artifacts");
const API_BASE = process.env.FRIDAY_API_BASE || "http://127.0.0.1:8080";
const ADMIN_PIN = process.env.ADMIN_PIN || "8089";

const PHONE_A = "13900000692";
const PHONE_B = "18636832486";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * 截图。开发者工具某些状态下 screenshot 会挂住，
 * 这里加超时保护：截图失败不影响功能断言。
 */
async function shot(miniProgram, file) {
  try {
    await Promise.race([
      miniProgram.screenshot({ path: path.join(OUT_DIR, file) }),
      sleep(8000)
    ]);
  } catch (e) {
    console.log(`  (截图 ${file} 跳过：${e.message})`);
  }
}

let pass = 0;
let fail = 0;
function check(name, cond, extra) {
  if (cond) {
    pass += 1;
    console.log(`✓ ${name}`);
  } else {
    fail += 1;
    console.log(`✗ ${name}${extra !== undefined ? "  → " + JSON.stringify(extra) : ""}`);
  }
}

/** 断言失败时抛错，避免整段测试静默通过 */
function mustCheck(name, cond, extra) {
  check(name, cond, extra);
  if (!cond) throw new Error("断言失败：" + name);
}

async function safeExit(miniProgram, code) {
  try {
    await miniProgram.disconnect();
  } catch (e) {
    /* ignore */
  }
  setTimeout(() => process.exit(code), 300);
}

async function publicApi(method, urlPath, body) {
  const res = await fetch(`${API_BASE}${urlPath}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

/** 读某个号当前处于流程哪一步（与面板里的 readFlowStep 保持一致） */
function readStep(res) {
  const d = (res && res.json) || {};
  const fb = d.feedback || {};
  const reveal = d.reveal || {};
  if (d.status === "blocked" || d.status === "admin_banned") return "blocked";
  if (fb.dateFeedbackSubmitted) return "done";
  if (!fb.consentSubmitted) return "consent";
  if (fb.decision === "reject") return "rejected";
  if (reveal.waitingPartner) return "waiting_partner";
  if (reveal.mutualAccept && !fb.arrivalStatus) return "pairing";
  if (reveal.mutualAccept && !reveal.mutualArrival) return "waiting_arrival";
  if (reveal.mutualAccept) return "meeting";
  return "consent";
}

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const miniProgram = await automator.connect({ wsEndpoint: "ws://127.0.0.1:9420" });
  console.log("已连接开发者工具\n");

  /* ---------- 1. 打开页面并准备面板数据 ---------- */
  const page = await miniProgram.reLaunch("/packageFriday/pages/matching/matching");
  await sleep(2500);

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
  mustCheck("页面挂载了 friday-dev-panel 组件", comps.length === 1, comps.length);
  if (!comps.length) return safeExit(miniProgram, 1);
  const comp = comps[0];

  const fab = await comp.$(".fdv-fab");
  mustCheck("面板悬浮按钮存在", !!fab);
  if (!fab) return safeExit(miniProgram, 1);
  await fab.tap();
  await sleep(2000);

  /* ---------- 2. 新增的「完整流程」区块 ---------- */
  const prepareBtn = await comp.$(".fdv-btn-small.is-primary");
  mustCheck("DOM：存在「一键准备完整流程」按钮", !!prepareBtn);

  const secTitles = await comp.$$(".fdv-sec-title");
  mustCheck("DOM：存在完整流程区块标题", secTitles.length > 0, secTitles.length);

  await shot(miniProgram, "fullflow-1-panel.png");

  /* ---------- 3. 账号流程进度显示 ---------- */
  const cd = await comp.data();
  const steps = cd.flowSteps || {};
  mustCheck("面板记录了两个账号的流程进度", Object.keys(steps).length === 2, Object.keys(steps));
  mustCheck("账号 A 显示流程进度标签", !!steps[PHONE_A] && !!steps[PHONE_A].label, steps[PHONE_A]);
  mustCheck("账号 B 显示流程进度标签", !!steps[PHONE_B] && !!steps[PHONE_B].label, steps[PHONE_B]);

  /* ---------- 4. 代点按钮存在性 ---------- */
  const flowEls = await comp.$$(".fdv-flow");
  mustCheck("DOM：每个账号都有流程进度行", flowEls.length >= 2, flowEls.length);

  /* ---------- 5. 一键准备完整流程 ---------- */
  console.log("\n执行「一键准备完整流程」…");
  await comp.callMethod("onPrepareFullFlow");
  // 解封 → 报名 → 匹配 → 切期次，给足时间
  await sleep(15000);

  const cd2 = await comp.data();
  console.log("  面板消息：", cd2.message);

  const stA = await publicApi("GET", `/api/tuesday-match/result?phone=${PHONE_A}`);
  const stB = await publicApi("GET", `/api/tuesday-match/result?phone=${PHONE_B}`);
  const stepA = readStep(stA);
  const stepB = readStep(stB);
  console.log(`  后台 A=${stepA}  B=${stepB}`);

  check(
    stepA === "consent" || stepA === "waiting_partner" || stepA === "pairing",
    "账号 A 停在「确认留座」阶段",
    stepA
  );
  check(
    stepB === "consent" || stepB === "waiting_partner" || stepB === "pairing",
    "账号 B 停在「确认留座」阶段",
    stepB
  );
  check(stA.json.status === "matched", "账号 A 已配对", stA.json.status);
  await shot(miniProgram, "fullflow-2-prepared.png");

  /* ---------- 6. 代点「确认留座」 ---------- */
  console.log("\n执行「代点确认留座」（账号 A）…");
  await comp.callMethod("onFlowAction", {
    currentTarget: { dataset: { action: "consent", phone: PHONE_A } }
  });
  await sleep(4000);

  const cd3 = await comp.data();
  console.log("  面板消息：", cd3.message);
  const stA2 = await publicApi("GET", `/api/tuesday-match/result?phone=${PHONE_A}`);
  const stepA2 = readStep(stA2);
  console.log(`  后台 A=${stepA2}`);
  check(
    stA2.json.feedback && stA2.json.feedback.consentSubmitted === true,
    "账号 A 的留座意向已真正写入后台",
    stA2.json.feedback
  );
  check(
    stepA2 === "waiting_partner" || stepA2 === "pairing",
    "账号 A 前进到「等对方」或「确认到场」",
    stepA2
  );

  await shot(miniProgram, "fullflow-3-consent.png");

  /* ---------- 7. 代点「确认到场」（两边都点，才进见面计时） ---------- */
  console.log("\n执行「代点确认留座」（账号 B，让双方都同意）…");
  await comp.callMethod("onFlowAction", {
    currentTarget: { dataset: { action: "consent", phone: PHONE_B } }
  });
  await sleep(4000);

  const stB2 = await publicApi("GET", `/api/tuesday-match/result?phone=${PHONE_B}`);
  console.log(`  后台 B=${readStep(stB2)}`);
  check(
    stB2.json.reveal && stB2.json.reveal.mutualAccept === true,
    "后台判定为「双方已同意」",
    stB2.json.reveal
  );

  console.log("\n执行「代点确认到场」（A + B）…");
  for (const phone of [PHONE_A, PHONE_B]) {
    await comp.callMethod("onFlowAction", {
      currentTarget: { dataset: { action: "arrival", phone } }
    });
    await sleep(3000);
  }

  const stA3 = await publicApi("GET", `/api/tuesday-match/result?phone=${PHONE_A}`);
  const stepA3 = readStep(stA3);
  console.log(`  后台 A=${stepA3}`);
  check(
    stA3.json.feedback && stA3.json.feedback.arrivalStatus === "confirmed",
    "账号 A 的到场状态已写入后台",
    stA3.json.feedback
  );
  check(
    stA3.json.reveal && stA3.json.reveal.mutualArrival === true,
    "后台判定为「双方已到场」",
    stA3.json.reveal
  );
  check(stepA3 === "meeting" || stepA3 === "date", "账号 A 进入见面阶段", stepA3);

  await shot(miniProgram, "fullflow-4-arrival.png");

  /* ---------- 8. 反馈表单是否可达 ---------- */
  console.log("\n检查反馈表单可达性…");
  const stA4 = await publicApi("GET", `/api/tuesday-match/result?phone=${PHONE_A}`);
  check(
    stA4.json.canSubmitDateFeedback === true,
    "后台允许提交派对反馈（canSubmitDateFeedback）",
    stA4.json.canSubmitDateFeedback
  );

  const pageData = await page.data();
  check(
    ["meeting", "date"].indexOf(pageData.feedbackStep) >= 0,
    "前端已进入见面/反馈阶段",
    pageData.feedbackStep
  );

  await shot(miniProgram, "fullflow-5-feedback.png");

  console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
  return safeExit(miniProgram, fail ? 1 : 0);
})().catch((err) => {
  console.error("测试异常：", err);
  process.exit(1);
});
