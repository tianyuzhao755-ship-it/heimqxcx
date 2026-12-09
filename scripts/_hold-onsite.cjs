const path = require("path");
const automator = require("miniprogram-automator");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const url = process.argv[2] || "/packageFriday/pages/onsite/onsite?weekKey=2026-12-11";

(async () => {
  const mp = await automator.connect({ wsEndpoint: "ws://127.0.0.1:9420" });
  await mp.reLaunch(url);
  await sleep(4500);
  const page = await mp.currentPage();
  const d = await page.data();
  console.log("page", url);
  console.log(JSON.stringify({
    navStyle: d.navStyle,
    meetingText: d.meetingText,
    seatLabel: d.seatLabel,
    mySeatLabel: d.mySeatLabel,
    seatCount: (d.seatOptions || []).length,
    currentSeat: d.currentSeat,
    seated: d.seated,
    allSeated: d.allSeated,
    waiting: d.waiting,
    waitingHint: d.waitingHint,
    keyword: d.keyword,
    keywordOwnerLabel: d.keywordOwnerLabel,
    keywordOwnerName: d.keywordOwnerName,
    revealed: d.revealed,
    error: d.error
  }, null, 1));

  // 尺寸
  const probe = async (sel) => {
    const el = await page.$(sel);
    return el ? await el.size() : null;
  };
  console.log("header box", JSON.stringify(await probe(".onsite-header")));
  console.log("scroll box", JSON.stringify(await probe(".onsite-scroll")));
  console.log("keyword card", JSON.stringify(await probe(".onsite-keyword-card")));
  console.log("keyword stage", JSON.stringify(await probe(".onsite-keyword-stage")));

  // 打开解读弹框
  const interp = await page.$(".onsite-interpretation");
  console.log("interpretation entry:", !!interp);
  if (interp) {
    await interp.tap();
    await sleep(2500);
    const d2 = await page.data();
    console.log("modal visible:", d2.showInterpretationModal);
    console.log("modal data:", JSON.stringify(d2.interpretationModal));
    const card = await page.$(".onsite-interp-card");
    const mask = await page.$(".match-tip-mask");
    console.log("modal card box", JSON.stringify(card ? await card.size() : null));
    console.log("mask box", JSON.stringify(mask ? await mask.size() : null));
  }

  console.log("READY");
  await sleep(600000);
})().catch((e) => { console.error("ERR", e.message); process.exit(1); });
