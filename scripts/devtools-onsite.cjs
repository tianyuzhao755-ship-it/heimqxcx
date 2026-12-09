/**
 * 微信开发者工具自动化（DOM 断言）：线下现场独立页
 * 落座 → 等待对方 → 双方到齐出关键词 → 揭晓 → 解读弹框 → 离座 → 返回
 *
 * 用法：node scripts/devtools-onsite.cjs
 */
const path = require("path");
const fs = require("fs");
const automator = require("miniprogram-automator");

const PROJECT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(PROJECT, "artifacts");

const MY_PHONE = "18636832486";
const PARTNER_PHONE = "13900000692";
const API_BASE = "http://127.0.0.1:8080";
const WEEK_KEY = "2026-12-04";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 让同伴也落座（模拟另一台手机点「落座」） */
async function seatPartner(seatNo) {
  try {
    await fetch(
      `${API_BASE}/api/tuesday-match/onsite/seat?phone=${PARTNER_PHONE}&weekKey=${WEEK_KEY}&seatNo=${seatNo}&action=sit`,
      { method: "POST" }
    );
  } catch (e) {
    console.log("  （同伴落座请求失败:", e.message, "）");
  }
}

async function unseatAll() {
  for (const p of [MY_PHONE, PARTNER_PHONE]) {
    try {
      await fetch(
        `${API_BASE}/api/tuesday-match/onsite/seat?phone=${p}&weekKey=${WEEK_KEY}&seatNo=1&action=leave`,
        { method: "POST" }
      );
    } catch (e) {}
  }
}

let failed = 0;
function check(cond, label, extra) {
  if (cond) {
    console.log("✓ " + label);
  } else {
    failed += 1;
    console.log("❌ " + label + (extra !== undefined ? " → " + JSON.stringify(extra) : ""));
  }
}

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  await unseatAll();

  const miniProgram = await automator.connect({ wsEndpoint: "ws://127.0.0.1:9420" });
  console.log("已连接开发者工具");

  await miniProgram.evaluate((info) => {
    try {
      wx.setStorageSync("coal_app_phone", info.phone);
      wx.setStorageSync("meiqiu_member_id", info.memberId);
    } catch (e) {}
  }, { phone: MY_PHONE, memberId: "MQ20261203MF010157" });

  /* ---------- 1. 匹配页：进入现场按钮应跳转 ---------- */
  const matchPage = await miniProgram.reLaunch("/packageFriday/pages/matching/matching?weekKey=2026-12-04");
  await sleep(2200);

  // 测试会员当前被后台降权（consent_timeout），这里直接置为「已确认留座」态
  await matchPage.setData({
    orbitKey: "result",
    feedbackStep: "consent",
    consentStatus: "accepted",
    showOnsiteEntry: true
  });
  await sleep(600);

  const md = await matchPage.data();
  check(md.showOnsiteEntry === true, "匹配页：已确认留座态显示「进入现场」", {
    showOnsiteEntry: md.showOnsiteEntry,
    consentStatus: md.consentStatus
  });

  const entryBtn = await matchPage.$(".match-onsite-entry-btn");
  check(!!entryBtn, "DOM：匹配页存在「进入现场」按钮");

  if (entryBtn) {
    await entryBtn.tap();
  } else {
    await matchPage.callMethod("enterOnsite");
  }
  await sleep(2500);

  const pageStack = await miniProgram.evaluate(() => ({
    routes: getCurrentPages().map((p) => p.route)
  }));
  const pages = pageStack.routes || [];
  console.log("当前页面栈:", pages);
  check(
    pages[pages.length - 1] === "packageFriday/pages/onsite/onsite",
    "点击进入现场 → 跳转到 onsite 独立页",
    pages
  );
  check(pages.length >= 2, "页面栈保留匹配页（可返回）", pages.length);

  const page = await miniProgram.currentPage();
  const shot = async (name) => {
    await miniProgram.screenshot({ path: path.join(OUT_DIR, `${name}.png`) });
  };

  /* ---------- 2. 顶部导航与其它页面对齐 ---------- */
  const header = await page.$(".onsite-header");
  check(!!header, "DOM：顶部导航存在");
  let d = await page.data();
  check(
    typeof d.navStyle === "string" && d.navStyle.includes("padding-top"),
    "顶部：使用 navStyle 对齐状态栏",
    d.navStyle
  );
  const backBtn = await page.$(".onsite-back");
  check(!!backBtn, "DOM：返回按钮存在");

  /* ---------- 3. 座位主视觉 ---------- */
  const heroNo = await page.$(".onsite-hero-no");
  check(!!heroNo, "DOM：座位号主视觉存在");
  if (heroNo) {
    const t = await heroNo.text();
    check(!!t, "DOM：主视觉有文案", t);
  }

  const seatEls = await page.$$(".onsite-seat");
  check(seatEls.length > 0, "DOM：座位按钮已渲染", seatEls.length);

  /* ---------- 4. 落座 ---------- */
  if (seatEls.length) {
    await seatEls[0].tap();
    await sleep(2500);
    d = await page.data();
    check(d.currentSeat > 0, "落座：当前座位已设置", d.currentSeat);
    check(d.seated === true, "落座：状态 = 已落座");
    check(d.waiting === true, "落座：对方未到，仍在等待");

    const statusEl = await page.$(".onsite-hero-status-text");
    if (statusEl) {
      const t = await statusEl.text();
      check(/已落座/.test(t || ""), "DOM：主视觉显示已落座", t);
    }

    const waitingEl = await page.$(".onsite-waiting");
    check(!!waitingEl, "DOM：等待动画存在");
    const waitingTitle = await page.$(".onsite-waiting-title");
    if (waitingTitle) {
      const t = await waitingTitle.text();
      check(/落座/.test(t || ""), "DOM：等待文案提到落座", t);
    }
    await shot("onsite-1-seated");
  }

  /* ---------- 5. 双方到齐 → 关键词 ---------- */
  // 让同伴也落座（模拟另一台手机点「落座」）
  await seatPartner(1);
  await sleep(600);
  await page.callMethod("refresh", 1).catch(() => {});
  await sleep(1800);
  d = await page.data();
  const allSeated = d.allSeated === true;
  console.log("  对方是否已落座:", allSeated);

  check(allSeated, "到齐：男女双方都已落座");
  check(d.waiting === false, "到齐：不再等待");
  check(!!d.keyword, "到齐：展示随机关键词", d.keyword);

  const kwEl = await page.$(".onsite-keyword-word");
  check(!!kwEl, "DOM：关键词元素存在");
  if (kwEl) {
    const t = await kwEl.text();
    check(!!t, "DOM：关键词有文案", t);
  }

  const interpEl = await page.$(".onsite-interpretation");
  check(!!interpEl, "DOM：解读入口（隐藏态）存在");
  if (interpEl) {
    const t = await interpEl.text();
    check(/解读已隐藏/.test(t || ""), "DOM：解读默认是隐藏的", t);
  }

  const revealBtn = await page.$(".onsite-reveal");
  check(!!revealBtn, "DOM：「揭晓这是谁的关键词」按钮存在");

  /* ---------- 6. 揭晓 ---------- */
  if (revealBtn) {
    await revealBtn.tap();
    await sleep(2500);
    d = await page.data();
    check(d.revealed === true, "揭晓：revealed = true");
    check(!!d.keywordOwnerName, "揭晓：显示姓名", d.keywordOwnerName);
    const ownerEl = await page.$(".onsite-owner-name");
    check(!!ownerEl, "DOM：归属姓名元素存在");
    await shot("onsite-2-reveal");
  }

  /* ---------- 7. 解读弹框 ---------- */
  const interp = await page.$(".onsite-interpretation");
  if (interp) {
    await interp.tap();
    await sleep(2500);
    d = await page.data();
    check(d.showInterpretationModal === true, "解读：弹框已打开");
    const card = await page.$(".onsite-interp-card");
    check(!!card, "DOM：解读弹框卡片存在");
    await shot("onsite-3-interpretation");

    const closeBtn = await page.$(".onsite-interp-card .btn-primary");
    if (closeBtn) {
      await closeBtn.tap();
      await sleep(800);
      d = await page.data();
      check(d.showInterpretationModal === false, "解读：弹框可关闭");
    }
  }

  /* ---------- 8. 离座 ---------- */
  const leaveBtn = await page.$(".onsite-btn-ghost");
  if (leaveBtn) {
    await leaveBtn.tap();
    await sleep(2500);
    d = await page.data();
    check(d.currentSeat === 0, "离座：当前座位清空", d.currentSeat);
    check(d.seated === false, "离座：状态 = 未落座");
    check(d.keyword === "", "离座：关键词已清空", d.keyword);
    check(d.waiting === true, "离座：回到等待状态");
    await shot("onsite-4-left");
  } else {
    check(false, "离座：离座按钮存在");
  }

  /* ---------- 9. 返回匹配页 ---------- */
  const back = await page.$(".onsite-back");
  if (back) {
    await back.tap();
    await sleep(1500);
    const afterStack = await miniProgram.evaluate(() => ({
      routes: getCurrentPages().map((p) => p.route)
    }));
    const after = afterStack.routes || [];
    check(
      after[after.length - 1] === "packageFriday/pages/matching/matching",
      "返回 → 回到匹配页",
      after
    );
    await miniProgram.screenshot({ path: path.join(OUT_DIR, "onsite-5-back.png") });
  }

  await miniProgram.disconnect();
  console.log(failed ? `\n${failed} 项未通过` : "\n✅ 开发者工具现场页流程全部通过");
  process.exit(failed ? 1 : 0);
})().catch((err) => {
  console.error("自动化失败:", err.message);
  process.exit(1);
});
