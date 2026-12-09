/**
 * 截图工具：把煤球派对结果页在当前后端状态下截一张图。
 * 用法: node scripts/shot-friday.cjs [输出名]
 */
const path = require("path");
const fs = require("fs");
const automator = require("miniprogram-automator");

const PROJECT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(PROJECT, "artifacts");
const NAME = process.argv[2] || "friday-now";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const miniProgram = await automator.connect({ wsEndpoint: "ws://127.0.0.1:9420" });
  const page = await miniProgram.currentPage();
  await sleep(800);
  const data = await page.data();
  console.log("view       =", data.view);
  console.log("orbitKey   =", data.orbitKey);
  console.log("feedbackStep=", data.feedbackStep);
  console.log("consent    =", data.consentStatus);
  console.log("showSeatCard=", data.showSeatCard);
  await miniProgram.screenshot({ path: path.join(OUT_DIR, `${NAME}.png`) });
  console.log("saved:", path.join(OUT_DIR, `${NAME}.png`));
  await miniProgram.disconnect();
  setTimeout(() => process.exit(0), 300);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
