const path = require("path");
const fs = require("fs");
const automator = require("miniprogram-automator");

const PROJECT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(PROJECT, "artifacts");
const PHONE = process.argv[2] || "13900000692";
const TAG = process.argv[3] || "seat";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const mp = await automator.connect({ wsEndpoint: "ws://127.0.0.1:9420" });

  const login = await mp.evaluate(async (phone) => {
    const r = await new Promise((resolve) => {
      wx.request({
        url: "http://127.0.0.1:8080/api/auth/login",
        method: "POST",
        header: { "Content-Type": "application/json" },
        data: { phone },
        success: resolve,
        fail: (e) => resolve({ statusCode: 0, data: { error: e.errMsg } })
      });
    });
    const data = r && r.data;
    if (data && data.token) {
      wx.setStorageSync("meiqiu_member_token", data.token);
      wx.setStorageSync("meiqiu_jwt_token", data.token);
      wx.setStorageSync("meiqiu_member_id", (data.member && data.member.memberId) || "");
      wx.setStorageSync("coal_app_phone", phone);
    }
    return { ok: !!(data && data.ok), msg: (data && data.error) || "" };
  }, PHONE);
  console.log("login:", JSON.stringify(login));

  const page = await mp.reLaunch("/packageFriday/pages/matching/matching");
  await sleep(5000);
  const d = await page.data();
  console.log("view", d.view, "feedbackStep", d.feedbackStep, "consentStatus", d.consentStatus, "orbitKey", d.orbitKey, "showSeatCard", d.showSeatCard, "showOnsiteEntry", d.showOnsiteEntry);
  await mp.screenshot({ path: path.join(OUT_DIR, `${TAG}-step1.png`) });

  const hasArrival = await page.$(".match-stage-actions");
  console.log("stage-actions exists:", !!hasArrival);
  const arrivalBtns = await page.$$(".match-stage-actions .btn-primary");
  console.log("stage primary buttons:", arrivalBtns.length);

  const primaries = await page.$$(".match-success-primary");
  console.log("success-primary count:", primaries.length);
  for (const p of primaries) console.log("  text:", await p.text());

  await mp.disconnect();
  await sleep(400);
  process.exit(0);
})().catch((e) => { console.error("ERR", e.message, e.stack); process.exit(1); });
