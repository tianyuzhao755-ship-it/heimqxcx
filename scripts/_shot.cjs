const path = require("path");
const fs = require("fs");
const automator = require("miniprogram-automator");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const url = process.argv[2] || "/packageFriday/pages/onsite/onsite?weekKey=2026-12-11";
const out = process.argv[3] || "artifacts/shot.png";

(async () => {
  const mp = await automator.connect({ wsEndpoint: "ws://127.0.0.1:9420" });
  await mp.reLaunch(url);
  await sleep(4000);
  const page = await mp.currentPage();
  const shot = await Promise.race([
    page.screenshot({ path: out }),
    sleep(15000).then(() => null)
  ]);
  console.log("shot result:", shot ? "ok" : "TIMEOUT");
  if (shot) console.log("saved", out, fs.existsSync(out));
  await mp.disconnect();
  process.exit(0);
})().catch((e) => { console.error("ERR", e.message); process.exit(1); });
