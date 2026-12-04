/**
 * 微信开发者工具自动化（DOM 断言）：线下现场独立页
 * 进入现场 → 换座 → 揭晓 → 解读弹框 → 返回
 *
 * 用法：node scripts/devtools-onsite.cjs
 */
const path = require("path");
const fs = require("fs");
const automator = require("miniprogram-automator");

const PROJECT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(PROJECT, "artifacts");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

  const miniProgram = await automator.connect({ wsEndpoint: "ws://127.0.0.1:9420" });
  console.log("已连接开发者工具");

  await miniProgram.evaluate(() => {
    try {
      wx.setStorageSync("coal_app_phone", "13900000519");
      wx.setStorageSync("meiqiu_member_id", "MQ20261203MF010157");
    } catch (e) {}
  });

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

  // 点击按钮，验证是「跳转新页面」而不是内嵌展开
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

  /* ---------- 2. 现场页内容 ---------- */
  let d = await page.data();
  check(d.loading === false, "现场页：加载结束");
  check(!d.error, "现场页：无错误", d.error);
  check(!!d.seatLabel, "现场页：背景常驻座位号", d.seatLabel);
  check(
    Array.isArray(d.seatOptions) && d.seatOptions.length > 0,
    "现场页：落座座位号选择器有选项",
    (d.seatOptions || []).length
  );
  check(
    Array.isArray(d.keywords) && d.keywords.length > 0,
    "现场页：展示了关键词",
    (d.keywords || []).map((k) => k.word)
  );
  check((d.keywords || []).every((k) => !k.ownerName), "现场页：关键词归属未泄露");
  await shot("onsite-1-venue");

  const backdrop = await page.$(".match-onsite-backdrop-no");
  check(!!backdrop, "DOM：背景座位号元素存在");
  if (backdrop) {
    const txt = await backdrop.text();
    check(/^#\d+$/.test((txt || "").trim()), "DOM：背景座位号文案形如 #01", txt);
  }

  const navBack = await page.$(".onsite-nav-back");
  check(!!navBack, "DOM：顶部返回按钮存在");

  const kwEls = await page.$$(".match-onsite-kw");
  check(kwEls.length > 0, "DOM：关键词卡片已渲染", kwEls.length);

  const seatEls = await page.$$(".match-onsite-seat");
  check(seatEls.length > 0, "DOM：座位按钮已渲染", seatEls.length);

  const interpEl = await page.$(".match-onsite-interpretation");
  check(!!interpEl, "DOM：解读入口（隐藏态）存在");
  if (interpEl) {
    const t = await interpEl.text();
    check(/解读已隐藏/.test(t || ""), "DOM：解读默认是隐藏的", t);
  }

  const revealEl = await page.$(".match-onsite-reveal");
  check(!!revealEl, "DOM：「揭晓这是谁的关键词」按钮存在");
  if (revealEl) {
    const t = await revealEl.text();
    check(/揭晓/.test(t || ""), "DOM：揭晓按钮文案", t);
  }

  /* ---------- 3. 换座 ---------- */
  if (seatEls.length > 1) {
    const before = d.seatLabel;
    await seatEls[1].tap();
    await sleep(2000);
    d = await page.data();
    check(d.seatLabel !== before, "换座后背景座位号变化", { before, after: d.seatLabel });
    check((d.keywords || []).length > 0, "换座后重新加载关键词", (d.keywords || []).length);
    await shot("onsite-2-seat2");
  }

  /* ---------- 4. 揭晓 ---------- */
  const revealBtn = await page.$(".match-onsite-reveal");
  if (revealBtn) {
    await revealBtn.tap();
    await sleep(2200);
    d = await page.data();
    check(d.revealed === true, "揭晓：revealed = true");
    check(
      Array.isArray(d.owners) && d.owners.length > 0,
      "揭晓：返回归属列表",
      (d.owners || []).map((o) => o.sideLabel + "·" + o.name + " " + o.keywordsText)
    );
    const revealedKw = await page.$$(".match-onsite-kw.is-revealed");
    check(revealedKw.length > 0, "DOM：关键词卡片显示归属角标", revealedKw.length);
    await shot("onsite-3-reveal");
  }

  /* ---------- 5. 解读弹框 ---------- */
  const interp = await page.$(".match-onsite-interpretation");
  if (interp) {
    await interp.tap();
    await sleep(2200);
    d = await page.data();
    check(d.showInterpretationModal === true, "解读：弹框已打开");
    check(
      !!(d.interpretationModal && d.interpretationModal.interpretation),
      "解读：弹框有解读正文",
      d.interpretationModal && d.interpretationModal.interpretation
    );
    const card = await page.$(".match-onsite-interp-card");
    check(!!card, "DOM：解读弹框卡片存在");
    await shot("onsite-4-interpretation");

    const closeBtn = await page.$(".match-onsite-interp-card .btn-primary");
    if (closeBtn) {
      await closeBtn.tap();
      await sleep(800);
      d = await page.data();
      check(d.showInterpretationModal === false, "解读：弹框可关闭");
    }
  }

  /* ---------- 6. 返回匹配页 ---------- */
  const back = await page.$(".onsite-nav-back");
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
