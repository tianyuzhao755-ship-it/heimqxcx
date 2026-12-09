/**
 * 家庭点餐页面截图（菜单 / 点餐 / 历史订单 / 订单反馈）。
 * 用法: node scripts/shot-family-dining.cjs
 */
const path = require("path");
const fs = require("fs");
const automator = require("miniprogram-automator");

const PROJECT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(PROJECT, "artifacts");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const miniProgram = await automator.connect({ wsEndpoint: "ws://127.0.0.1:9420" });
  const page = await miniProgram.reLaunch("/pages/family-dining/family-dining");
  await sleep(3000);

  const shots = [
    ["menu", "fd-1-menu.png"],
    ["order", "fd-2-order.png"],
    ["history", "fd-3-history.png"],
    ["feedback", "fd-4-feedback.png"]
  ];
  for (const [tab, file] of shots) {
    await page.setData({ activeTab: tab });
    await sleep(900);
    await miniProgram.screenshot({ path: path.join(OUT_DIR, file) });
    console.log("shot", tab, "->", file);
  }

  // 点餐 tab：加一道菜并打开口味弹窗
  const d = await page.data();
  await page.setData({ activeTab: "order" });
  await sleep(700);
  const dishId = (d.orderDishes[0] || {}).dishId;
  if (dishId) {
    await page.callMethod("changeQuantity", {
      currentTarget: { dataset: { id: dishId, delta: "1" } }
    });
    await sleep(400);
    await page.callMethod("openTasteDialog", {
      currentTarget: { dataset: { id: dishId } }
    });
    await sleep(400);
    await page.callMethod("pickTaste", { currentTarget: { dataset: { taste: "微辣" } } });
    await sleep(400);
    await miniProgram.screenshot({ path: path.join(OUT_DIR, "fd-5-taste-dialog.png") });
    console.log("shot taste dialog");
  }

  await miniProgram.disconnect();
  setTimeout(() => process.exit(0), 300);
})().catch((e) => {
  console.error("ERR", e.message);
  process.exit(1);
});
