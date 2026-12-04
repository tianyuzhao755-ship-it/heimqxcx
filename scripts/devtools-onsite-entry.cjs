/**
 * 微信开发者工具自动化：验证「进入现场」入口在已确认留座时出现，点击后跳转到独立页
 *
 * 用法：node scripts/devtools-onsite-entry.cjs
 */
const path = require("path");
const automator = require("miniprogram-automator");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failed = 0;
function check(cond, label, extra) {
  if (cond) console.log("✓ " + label);
  else { failed += 1; console.log("❌ " + label + (extra !== undefined ? " → " + JSON.stringify(extra) : "")); }
}

(async () => {
  const miniProgram = await automator.connect({ wsEndpoint: "ws://127.0.0.1:9420" });
  const page = await miniProgram.reLaunch("/packageFriday/pages/matching/matching?weekKey=2026-12-04");
  await sleep(2200);

  /* --- 未确认留座：不应出现按钮 --- */
  await page.setData({
    orbitKey: "result",
    feedbackStep: "consent",
    consentStatus: "pending",
    showOnsiteEntry: false
  });
  await sleep(600);
  let btn = await page.$(".match-onsite-entry-btn");
  check(!btn, "未确认留座：不显示「进入现场」按钮");

  /* --- 已确认留座：应出现按钮 --- */
  await page.setData({
    consentStatus: "accepted",
    showOnsiteEntry: true,
    confirmedMarkPlay: true
  });
  await sleep(600);
  btn = await page.$(".match-onsite-entry-btn");
  check(!!btn, "已确认留座：显示「进入现场」按钮");
  if (btn) {
    const t = await btn.text();
    check(/进入现场/.test(t || ""), "按钮文案", t);
  }

  /* --- 点击按钮 → 跳转独立页 --- */
  if (btn) {
    await btn.tap();
    await sleep(2500);
    const stack = await miniProgram.evaluate(() => ({
      routes: getCurrentPages().map((p) => p.route)
    }));
    const routes = stack.routes || [];
    check(
      routes[routes.length - 1] === "packageFriday/pages/onsite/onsite",
      "点击「进入现场」→ 跳转到 onsite 独立页",
      routes
    );
    check(routes.length >= 2, "页面栈保留匹配页（可返回）", routes.length);

    const onsite = await miniProgram.currentPage();
    const d = await onsite.data();
    check(d.loading === false, "现场页加载完成");
    check(!!d.seatLabel, "现场页：背景常驻座位号", d.seatLabel);
    await miniProgram.screenshot({
      path: path.join(__dirname, "..", "artifacts", "onsite-5-entry.png")
    });
  }

  await miniProgram.disconnect();
  console.log(failed ? `\n${failed} 项未通过` : "\n✅ 进入现场入口验证通过");
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error("失败:", e.message); process.exit(1); });
