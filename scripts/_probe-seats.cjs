const path = require("path");
const automator = require("miniprogram-automator");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const mp = await automator.connect({ wsEndpoint: "ws://127.0.0.1:9420" });
  await mp.reLaunch("/packageFriday/pages/onsite/onsite?weekKey=2026-12-11");
  await sleep(4000);
  const page = await mp.currentPage();
  const d = await page.data();
  console.log("seatOptions:", JSON.stringify(d.seatOptions, null, 1));
  console.log("scene:", JSON.stringify(d.scene));
  console.log("waiting:", d.waiting, "allSeated:", d.allSeated, "male:", d.maleSeated, "female:", d.femaleSeated);
  await mp.disconnect();
  process.exit(0);
})().catch((e) => { console.error("ERR", e.message); process.exit(1); });
