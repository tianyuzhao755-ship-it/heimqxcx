const automator = require("miniprogram-automator");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const mp = await automator.connect({ wsEndpoint: "ws://127.0.0.1:9420" });
  const page = await mp.reLaunch("/packageFriday/pages/matching/matching");
  await sleep(6000);
  const d = await page.data();
  console.log("view", d.view, "orbitKey", d.orbitKey, "feedbackStep", d.feedbackStep);
  console.log("rawData keys", d.rawData ? Object.keys(d.rawData).join(",") : null);
  console.log("rawData.status", d.rawData && d.rawData.status);
  console.log("rawData.match", d.rawData && !!d.rawData.match);
  console.log("rawData.phase", d.rawData && d.rawData.phase);
  console.log("rawData.enrolled", d.rawData && d.rawData.enrolled);
  console.log("rawData.blocked", d.rawData && d.rawData.blocked);
  console.log("rawData.error", d.rawData && d.rawData.error);
  console.log("consentStatus", d.consentStatus, "feedbackStep", d.feedbackStep);
  console.log("hasPhone", d.hasPhone);
  await mp.disconnect();
  process.exit(0);
})().catch((e) => { console.error("ERR", e.message); process.exit(1); });
