/**
 * 验证：测试开关关闭后，煤球派对页面回到「正常形态」。
 *
 * 检查项：
 *   ① 测试面板组件整体不渲染（visible=false）
 *   ② 页面 devPanelEnabled = false
 *   ③ 见面时长恢复为 15 分钟（不是 10 秒）
 *   ④ 后台 reset-feedbacks 接口已屏蔽（404）
 *
 * 用法: node scripts/verify-friday-normal.cjs
 */
const path = require("path");
const fs = require("fs");
const automator = require("miniprogram-automator");

const PROJECT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(PROJECT, "artifacts");
const API_BASE = process.env.FRIDAY_API_BASE || "http://127.0.0.1:8080";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  /* ---------- 后台：测试接口应已屏蔽 ---------- */
  console.log("=== 后台 ===");
  try {
    const res = await fetch(`${API_BASE}/api/manage/tuesday-match/reset-feedbacks`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Admin-Pin": process.env.ADMIN_PIN || "8089" },
      body: JSON.stringify({ weekKey: "2026-12-11", memberIds: ["MQ20261206FF0101F4"] })
    });
    check("reset-feedbacks 接口已屏蔽（404）", res.status === 404, res.status);
  } catch (e) {
    check("reset-feedbacks 接口已屏蔽（404）", false, e.message);
  }

  /* ---------- 小程序：面板不应出现 ---------- */
  console.log("\n=== 小程序 ===");
  const miniProgram = await automator.connect({ wsEndpoint: "ws://127.0.0.1:9420" });
  const page = await miniProgram.reLaunch("/packageFriday/pages/matching/matching");
  await sleep(3000);

  const pd = await page.data();
  check("页面 devPanelEnabled = false", pd.devPanelEnabled === false, pd.devPanelEnabled);
  check("没有测试模式标记", pd.testMode !== true, pd.testMode);

  const comps = await page.$$("friday-dev-panel");
  if (comps.length) {
    const cd = await comps[0].data();
    check("测试面板组件 visible = false", cd.visible === false, cd.visible);
    const fab = await comps[0].$(".fdv-fab");
    check("测试面板悬浮按钮不渲染", !fab);
  } else {
    check("测试面板组件未挂载", true);
  }

  /* ---------- 见面时长恢复 ---------- */
  const configSrc = fs.readFileSync(path.join(PROJECT, "miniprogram", "utils", "config.js"), "utf8");
  check(
    "config.TUESDAY_MATCH_TEST_MODE = false",
    /const TUESDAY_MATCH_TEST_MODE = false;/.test(configSrc)
  );
  check(
    "config.FRIDAY_MATCH_DEV_PANEL = false",
    /const FRIDAY_MATCH_DEV_PANEL = false;/.test(configSrc)
  );
  check(
    "config.FRIDAY_MATCH_CANCEL_LIMIT_DISABLED = false",
    /const FRIDAY_MATCH_CANCEL_LIMIT_DISABLED = false;/.test(configSrc)
  );

  try {
    await Promise.race([
      miniProgram.screenshot({ path: path.join(OUT_DIR, "friday-normal.png") }),
      sleep(8000)
    ]);
    console.log("  📸 friday-normal.png");
  } catch (e) {
    console.log("  (截图跳过)");
  }

  console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
  try {
    await miniProgram.disconnect();
  } catch (e) {
    /* ignore */
  }
  setTimeout(() => process.exit(fail ? 1 : 0), 300);
})().catch((err) => {
  console.error("测试异常：", err);
  process.exit(1);
});
