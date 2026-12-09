/**
 * 截图：煤球派对结果页（留座成功）当前形态。
 * 用法: node scripts/shot-matched.cjs [输出名]
 */
const path = require("path");
const fs = require("fs");
const automator = require("miniprogram-automator");

const PROJECT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(PROJECT, "artifacts");
const NAME = process.argv[2] || "matched-now";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const miniProgram = await automator.connect({ wsEndpoint: "ws://127.0.0.1:9420" });
  const page = await miniProgram.reLaunch("/packageFriday/pages/matching/matching");
  await sleep(3000);
  const d = await page.data();
  console.log("view        =", d.view);
  console.log("orbitKey    =", d.orbitKey);
  console.log("consent     =", d.consentStatus);
  console.log("feedbackStep=", d.feedbackStep);
  console.log("showSeatCard=", d.showSeatCard);
  console.log("showCheers  =", d.showCheers);
  console.log("trioPlay    =", d.trioPlay);
  await miniProgram.screenshot({ path: path.join(OUT_DIR, `${NAME}.png`) });
  console.log("saved:", path.join(OUT_DIR, `${NAME}.png`));
  await miniProgram.disconnect();
  setTimeout(() => process.exit(0), 300);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
