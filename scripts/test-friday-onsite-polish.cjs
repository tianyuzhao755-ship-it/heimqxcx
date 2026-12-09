/**
 * 周五专场 · 本轮三项需求的自动化验证
 *
 * 1. 留座已确认页：不再出现「到场 / 未到场」模块
 * 2. 线下现场页：头部高度与其它页面对齐 / 关键词归属徽章 / 无「他的关键词」模块 / 解读弹框居中
 *
 * 用法: node scripts/test-friday-onsite-polish.cjs
 */
const path = require("path");
const fs = require("fs");
const automator = require("miniprogram-automator");

const PROJECT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(PROJECT, "artifacts");
const PHONE = "18636832486";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failed = 0;
function check(cond, label, extra) {
  if (cond) console.log("✓ " + label);
  else {
    failed += 1;
    console.log("❌ " + label + (extra !== undefined ? " → " + JSON.stringify(extra) : ""));
  }
}

async function safeExit(mp, code) {
  try { await mp.disconnect(); } catch (e) { /* ignore */ }
  await sleep(300);
  process.exit(code);
}

async function login(mp, phone) {
  return mp.evaluate(async (p) => {
    const r = await new Promise((resolve) => {
      wx.request({
        url: "http://127.0.0.1:8080/api/auth/login",
        method: "POST",
        header: { "Content-Type": "application/json" },
        data: { phone: p },
        success: resolve,
        fail: (e) => resolve({ statusCode: 0, data: { error: e.errMsg } })
      });
    });
    const d = r && r.data;
    if (d && d.token) {
      wx.setStorageSync("meiqiu_member_token", d.token);
      wx.setStorageSync("meiqiu_jwt_token", d.token);
      wx.setStorageSync("meiqiu_member_id", (d.member && d.member.memberId) || "");
      wx.setStorageSync("coal_app_phone", p);
    }
    return { ok: !!(d && d.ok), msg: (d && d.error) || "" };
  }, phone);
}

/** 打开页面并等数据落地 */
async function open(mp, url, wait = 4500) {
  const page = await mp.reLaunch(url);
  await sleep(wait);
  return page;
}

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const mp = await automator.connect({ wsEndpoint: "ws://127.0.0.1:9420" });

  const lg = await login(mp, PHONE);
  check(lg.ok, "登录成功", lg);

  /* ================= 1. 留座已确认页 ================= */
  const seat = await open(mp, "/packageFriday/pages/matching/matching", 5000);
  const sd = await seat.data();
  console.log("\n[1] 留座已确认页  view=" + sd.view + " feedbackStep=" + sd.feedbackStep);

  const stageActions = await seat.$(".match-stage-actions");
  const stageText = stageActions ? await stageActions.text() : "";
  check(
    !/未到场|确认到场/.test(stageText || ""),
    "座位卡下方没有「到场 / 未到场」按钮",
    stageText
  );
  const arrivalBtn = await seat.$(".match-stage-actions .btn-secondary");
  check(!arrivalBtn, "没有遗留的「未到场」按钮节点");
  const pageText = await seat.$(".matching-page").then((e) => (e ? e.text() : "")).catch(() => "");
  check(!/未到场/.test(pageText || ""), "整个页面不出现「未到场」字样");

  /* ================= 2a. 头部高度对齐 ================= */
  const fd = await open(mp, "/pages/family-dining/family-dining", 3000);
  const fdHeader = await fd.$(".page-header");
  const fdBox = fdHeader ? await fdHeader.size() : null;

  const weekKey = (sd.rawData && sd.rawData.weekKey) || "2026-12-11";
  const onsite = await open(mp, `/packageFriday/pages/onsite/onsite?weekKey=${weekKey}`, 4500);
  const od = await onsite.data();
  console.log("\n[2] 线下现场页  keyword='" + (od.keyword || "") + "' allSeated=" + od.allSeated);

  const header = await onsite.$(".onsite-header");
  const headerBox = header ? await header.size() : null;
  console.log("   onsite header:", JSON.stringify(headerBox), " family header:", JSON.stringify(fdBox));
  check(
    !!headerBox && !!fdBox && Math.abs(headerBox.height - fdBox.height) <= 2,
    "线下现场头部高度与其它页面对齐",
    { onsite: headerBox && headerBox.height, family: fdBox && fdBox.height }
  );

  /* 2b. 头部只有一行标题 */
  check(!(await onsite.$(".onsite-header-sub")), "头部不再有两行标题（副标题已移除）");
  const heroMeta = await onsite.$(".onsite-hero-meta");
  check(!!heroMeta, "见面时间下移到座位号卡片内");

  /* 2c. 没有「他的关键词」模块 */
  check(!(await onsite.$(".onsite-owner")), "已删除底部「他的关键词」模块");
  check(!(await onsite.$(".onsite-owner-name")), "没有遗留的归属名字节点");

  /* 2d. 关键词归属徽章 */
  const chip = await onsite.$(".onsite-owner-chip");
  check(!!chip, "关键词卡片使用独立的归属徽章（.onsite-owner-chip）");
  if (chip) {
    const chipBox = await chip.size();
    const mark = await onsite.$(".onsite-owner-chip-mark");
    const name = await onsite.$(".onsite-owner-chip-name");
    console.log("   chip:", JSON.stringify(chipBox), " mark:", mark ? JSON.stringify(await mark.size()) : null);
    check(chipBox && chipBox.height > 0 && chipBox.height < 120, "归属徽章高度正常（紧凑单行）", chipBox);
    check(!!mark, "归属徽章有圆形标记（他 / 她 / ?）");
    check(!!name, "归属徽章有归属文案");
  }

  /* 2e. 解读弹框 */
  const interpEntry = await onsite.$(".onsite-interpretation");
  check(!!interpEntry, "解读入口存在");
  if (interpEntry) {
    await interpEntry.tap();
    await sleep(2800);
    const od2 = await onsite.data();
    check(!!od2.showInterpretationModal, "解读弹框可以打开");
    const mask = await onsite.$(".onsite-modal-mask");
    const card = await onsite.$(".onsite-modal-card");
    check(!!mask, "解读弹框有自有遮罩（不再依赖未定义的 .modal-mask）");
    check(!!card, "解读弹框有自有卡片（不再依赖未定义的 .modal-card）");
    if (mask && card) {
      const m = await mask.size();
      const c = await card.size();
      const off = await card.offset();
      const expected = (m.height - c.height) / 2;
      console.log("   mask:", JSON.stringify(m), " card:", JSON.stringify(c), " cardOffset:", JSON.stringify(off));
      check(
        Math.abs(expected - off.top) < 8,
        "解读弹框在遮罩内垂直居中",
        { maskH: m.height, cardH: c.height, expectedTop: expected, actualTop: off.top }
      );
      check(c.width <= m.width, "解读弹框宽度不超出遮罩", { cardW: c.width, maskW: m.width });
      const bodyScroll = await onsite.$(".onsite-modal-body-scroll");
      check(!!bodyScroll, "解读正文有独立滚动区（长文不溢出）");
      const closeBtn = await onsite.$(".onsite-modal-close");
      check(!!closeBtn, "弹框有右上角关闭按钮");
      const btn = await onsite.$(".onsite-modal-btn");
      check(!!btn, "弹框有「知道了」主按钮");
    }
  }

  console.log(failed ? "\n" + failed + " 项未通过" : "\n✅ 全部通过");
  await safeExit(mp, failed ? 1 : 0);
})().catch((e) => {
  console.error("自动化失败:", e.message, e.stack);
  process.exit(1);
});
