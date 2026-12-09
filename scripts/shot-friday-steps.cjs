/**
 * 截图工具：把煤球派对结果页在「确认留座」「确认到场」「见面计时」三个
 * 中间态各截一张图，用于人工核对 UI 是否真的渲染出来了。
 *
 * 用法: node scripts/shot-friday-steps.cjs
 *
 * 依赖：后台 TUESDAY_MATCH_TEST_MODE=1；小程序 config.TUESDAY_MATCH_TEST_MODE=true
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

async function api(method, urlPath, body) {
  const res = await fetch(`${API_BASE}${urlPath}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Admin-Pin": ADMIN_PIN
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.json().catch(() => ({}));
}

async function shot(miniProgram, name) {
  try {
    await Promise.race([
      miniProgram.screenshot({ path: path.join(OUT_DIR, `${name}.png`) }),
      sleep(8000)
    ]);
    console.log("  📸", name);
  } catch (e) {
    console.log("  (截图跳过)", e.message);
  }
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const miniProgram = await automator.connect({ wsEndpoint: "ws://127.0.0.1:9420" });
  console.log("已连接开发者工具\n");

  // 用后台接口把状态重置到干净起点
  const ids = [];
  for (const phone of [PHONE_A, PHONE_B]) {
    const info = await api("POST", "/api/members/lookup-by-phone", { phone });
    if (info && info.memberId) ids.push(info.memberId);
  }
  const cleared = await api("POST", "/api/manage/tuesday-match/reset-feedbacks", {
    weekKey: "2026-12-11",
    memberIds: ids
  });
  console.log(`已重置：${JSON.stringify(cleared)}`);

  // 清掉排期干扰，回到「报名中」，再跑匹配 + 切结果
  await api("POST", "/api/manage/tuesday-match/enroll", {
    weekKey: "2026-12-11",
    memberIds: ids
  });
  await api("POST", "/api/manage/tuesday-match/run", { weekKey: "2026-12-11" });

  // 切期次到「结果公布」
  const periods = await api("GET", "/api/manage/tuesday-match/periods");
  const hit = (periods.periods || []).find((p) => p.weekKey === "2026-12-11");
  if (hit) {
    const HOUR = 3600 * 1000;
    const now = Date.now();
    await api("POST", "/api/manage/tuesday-match/periods", {
      ...hit,
      enrollStart: new Date(now - 3 * HOUR).toISOString().slice(0, 19).replace("T", " "),
      enrollEnd: new Date(now - 2 * HOUR).toISOString().slice(0, 19).replace("T", " "),
      matchStart: new Date(now - 2 * HOUR).toISOString().slice(0, 19).replace("T", " "),
      matchEnd: new Date(now - 1 * HOUR).toISOString().slice(0, 19).replace("T", " "),
      confirmStart: new Date(now - 1 * HOUR).toISOString().slice(0, 19).replace("T", " "),
      confirmEnd: new Date(now + 1 * HOUR).toISOString().slice(0, 19).replace("T", " "),
      meetingStart: new Date(now + 1 * HOUR).toISOString().slice(0, 19).replace("T", " "),
      meetingEnd: hit.meetingEnd,
      note: "[截图脚本] 切到结果公布"
    });
  }

  const page = await miniProgram.reLaunch("/packageFriday/pages/matching/matching");
  await sleep(3000);

  const pd = await page.data();
  console.log(`初始：view=${pd.view} orbitKey=${pd.orbitKey} step=${pd.feedbackStep}\n`);
  await shot(miniProgram, "step-1-consent");

  // A 同意
  await api("POST", "/api/tuesday-match/consent", {
    phone: PHONE_A,
    weekKey: "2026-12-11",
    decision: "accept"
  });
  await page.callMethod("loadResult");
  await sleep(2500);
  const pd2 = await page.data();
  console.log(`A同意后：step=${pd2.feedbackStep}`);
  await shot(miniProgram, "step-2-waiting-partner");

  // B 也同意 → 进入「确认到场」
  await api("POST", "/api/tuesday-match/consent", {
    phone: PHONE_B,
    weekKey: "2026-12-11",
    decision: "accept"
  });
  await page.callMethod("loadResult");
  await sleep(2500);
  const pd3 = await page.data();
  console.log(`双方同意后：step=${pd3.feedbackStep}`);
  await shot(miniProgram, "step-3-pairing");

  // A 到场 → 等对方
  await api("POST", "/api/tuesday-match/arrival", {
    phone: PHONE_A,
    weekKey: "2026-12-11",
    arrival: "confirmed"
  });
  await page.callMethod("loadResult");
  await sleep(2500);
  const pd4 = await page.data();
  console.log(`A到场后：step=${pd4.feedbackStep}`);
  await shot(miniProgram, "step-4-waiting-arrival");

  // B 到场 → 见面计时
  await api("POST", "/api/tuesday-match/arrival", {
    phone: PHONE_B,
    weekKey: "2026-12-11",
    arrival: "confirmed"
  });
  await page.callMethod("loadResult");
  await sleep(2500);
  const pd5 = await page.data();
  console.log(`双方到场后：step=${pd5.feedbackStep}`);
  await shot(miniProgram, "step-5-meeting");

  // 见面计时结束（测试模式下 10 秒）→ 反馈表单
  await sleep(12000);
  await page.callMethod("loadResult");
  await sleep(2500);
  const pd6 = await page.data();
  console.log(`计时结束后：step=${pd6.feedbackStep}`);
  await shot(miniProgram, "step-6-date");

  await miniProgram.disconnect();
  setTimeout(() => process.exit(0), 300);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
