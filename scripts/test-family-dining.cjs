/**
 * 家庭点餐：端到端验证
 *  1) 下单带口味 / 备注
 *  2) 历史订单长按删除（DELETE /orders/:orderId）
 *  3) 点评只针对订单 + 菜可点赞/差评
 *  4) 点评提交不报错（含成品图）
 * 用法: node scripts/test-family-dining.cjs
 */
const path = require("path");
const fs = require("fs");
const automator = require("miniprogram-automator");

const PROJECT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(PROJECT, "artifacts");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failed = 0;
function check(cond, label, extra) {
  if (cond) console.log("✓ " + label);
  else {
    failed += 1;
    console.log("❌ " + label + (extra !== undefined ? " → " + JSON.stringify(extra) : ""));
  }
}

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const miniProgram = await automator.connect({ wsEndpoint: "ws://127.0.0.1:9420" });
  const page = await miniProgram.reLaunch("/pages/family-dining/family-dining");
  await sleep(3000);

  const d0 = await page.data();
  const menuId = (d0.orderMenus[0] || {}).menuId;
  check(!!menuId, "菜单已加载", d0.orderMenus.length);
  const dishId = (d0.orderDishes[0] || {}).dishId;
  check(!!dishId, "菜品已加载", d0.orderDishes.length);

  /* ---------- 1) 口味 / 备注 ---------- */
  await page.setData({ activeTab: "order" });
  await sleep(600);
  await page.callMethod("changeQuantity", { currentTarget: { dataset: { id: dishId, delta: "1" } } });
  await sleep(400);
  let d = await page.data();
  check((d.cart[dishId] || 0) === 1, "数量 +1 生效", d.cart);

  await page.callMethod("openTasteDialog", { currentTarget: { dataset: { id: dishId } } });
  await sleep(400);
  await page.callMethod("pickTaste", { currentTarget: { dataset: { taste: "微辣" } } });
  await page.callMethod("onTasteRemarkInput", { detail: { value: "少盐不要葱" } });
  await sleep(300);
  await page.callMethod("saveTaste");
  await sleep(400);
  d = await page.data();
  check(d.cartMeta[dishId] && d.cartMeta[dishId].taste === "微辣", "口味已保存", d.cartMeta);
  check(d.cartMeta[dishId] && d.cartMeta[dishId].remark === "少盐不要葱", "备注已保存", d.cartMeta);

  /* ---------- 下单（带口味 / 备注） ---------- */
  const before = (await page.data()).orders.length;
  await miniProgram.evaluate(() => {
    wx.__fdToasts = [];
    const orig = wx.showToast;
    wx.showToast = function (o) {
      wx.__fdToasts.push(o && o.title);
      return orig.call(wx, o);
    };
    // 自动确认弹窗：直接接管 success 回调，不要再调用原生 showModal，
    // 否则会同时「弹窗 + 自动确认」触发两次提交。
    wx.showModal = function (o) {
      o.success = o.success || function () {};
      setTimeout(() => o.success({ confirm: true, cancel: false }), 50);
      return {};
    };
  });
  await page.callMethod("submitOrder");
  await sleep(3500);
  d = await page.data();
  const toasts = await miniProgram.evaluate(() => wx.__fdToasts || []);
  check(toasts.some((t) => /下单成功/.test(t || "")), "下单成功", toasts);
  check(d.orders.length === before + 1, "订单数 +1", { before, after: d.orders.length });
  const newOrder = d.orders[0];
  const newLine = newOrder.items.find((i) => i.dishId === dishId);
  check(newLine && newLine.taste === "微辣", "订单里口味已落库", newLine);
  check(newLine && newLine.remark === "少盐不要葱", "订单里备注已落库", newLine);

  /* ---------- 2) 长按删除历史订单 ---------- */
  await page.setData({ activeTab: "history" });
  await sleep(700);
  const orderCards = await page.$$(".fd-order-card");
  check(orderCards.length > 0, "历史订单卡渲染", orderCards.length);

  await miniProgram.evaluate(() => {
    wx.__fdToasts = [];
    wx.showModal = function (o) {
      o.success = o.success || function () {};
      setTimeout(() => o.success({ confirm: true, cancel: false }), 50);
      return {};
    };
  });
  // 长按订单卡 → 自定义删除弹框（不再用原生 wx.showModal）
  await page.callMethod("confirmDeleteOrder", {
    currentTarget: { dataset: { id: (await page.data()).orders[0].orderId } }
  });
  await sleep(700);
  const dlg = await page.$(".fd-dialog");
  check(!!dlg, "长按弹出自定义删除弹框");
  if (dlg) {
    await page.callMethod("confirmDeleteOrderFromDialog");
    await sleep(3000);
    const d2 = await page.data();
    const t2 = await miniProgram.evaluate(() => wx.__fdToasts || []);
    check(t2.some((t) => /已删除/.test(t || "")), "删除订单成功", t2);
    check(d2.orders.length === before, "订单数 -1", { before, after: d2.orders.length });
  }

  /* ---------- 3) 点赞 / 差评（订单与点评合并后的 👍/👎 小图标） ---------- */
  await page.setData({ activeTab: "history" });
  await sleep(900);
  const likeBtns = await page.$$(".fd-like-icon");
  check(likeBtns.length > 0, "👍/👎 小图标渲染", likeBtns.length);
  if (likeBtns.length) {
    await likeBtns[0].tap();
    await sleep(2500);
    const d3 = await page.data();
    const anyLiked = d3.orders.some((o) => (o.items || []).some((i) => i.like === 1));
    check(anyLiked, "点「👍」后已标记 like=1", d3.orders[0].items.map((i) => i.like));
    const t3 = await miniProgram.evaluate(() => wx.__fdToasts || []);
    check(!t3.some((t) => /not defined|失败/.test(t || "")), "点赞无报错", t3);
  }

  /* ---------- 4) 点评提交不报错（订单级） ---------- */
  await miniProgram.evaluate(() => {
    wx.__fdToasts = [];
  });
  const order0 = (await page.data()).orders[0];
  await page.setData({
    reviewDialog: {
      visible: true,
      orderId: order0.orderId,
      menuName: order0.menuName,
      rating: "优质",
      content: "带图提交",
      imagePaths: []
    }
  });
  await sleep(400);
  await page.callMethod("submitReview");
  await sleep(2500);
  const t4 = await miniProgram.evaluate(() => wx.__fdToasts || []);
  check(t4.some((t) => /点评已提交/.test(t || "")), "点评提交成功（无图）", t4);
  check(!t4.some((t) => /not defined|失败/.test(t || "")), "无 " + '"api is not defined"' + " 报错", t4);

  // 评级高亮检查
  await page.setData({
    "reviewDialog.visible": true,
    "reviewDialog.rating": "拉完了"
  });
  await sleep(500);
  const chips = await page.$$(".fd-rating-chip");
  let activeText = "";
  for (const c of chips) {
    const cls = await c.attribute("class");
    if (cls && cls.indexOf("active") >= 0) activeText = (await c.text()).trim();
  }
  check(activeText === "拉完了", "选中的评级高亮", activeText);

  await miniProgram.screenshot({ path: path.join(OUT_DIR, "family-dining-after.png") });
  await miniProgram.disconnect();
  console.log(failed ? `\n${failed} 项未通过` : "\n✅ 家庭点餐验证全部通过");
  setTimeout(() => process.exit(failed ? 1 : 0), 300);
})().catch((e) => {
  console.error("失败:", e.message);
  process.exit(1);
});
