/**
 * 验证：口味弹窗的 chip 高亮（对应「拉完了等选择无法选择」的同类问题）。
 * 用法: node scripts/test-family-taste-chip.cjs
 */
const automator = require("miniprogram-automator");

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
  const miniProgram = await automator.connect({ wsEndpoint: "ws://127.0.0.1:9420" });
  const page = await miniProgram.reLaunch("/pages/family-dining/family-dining");
  await sleep(3000);

  const d = await page.data();
  const dishId = (d.orderDishes[0] || {}).dishId;
  await page.setData({ activeTab: "order" });
  await sleep(700);
  await page.callMethod("changeQuantity", {
    currentTarget: { dataset: { id: dishId, delta: "1" } }
  });
  await sleep(400);
  await page.callMethod("openTasteDialog", { currentTarget: { dataset: { id: dishId } } });
  await sleep(500);

  const chips = await page.$$(".fd-rating-chip");
  check(chips.length > 0, "口味 chip 渲染", chips.length);

  await page.callMethod("pickTaste", { currentTarget: { dataset: { taste: "微辣" } } });
  await sleep(600);

  const d2 = await page.data();
  check(d2.tasteDialog.taste === "微辣", "口味已选中", d2.tasteDialog.taste);

  const chips2 = await page.$$(".fd-rating-chip");
  let activeText = "";
  for (const c of chips2) {
    const cls = await c.attribute("class");
    if (cls && cls.indexOf("active") >= 0) activeText = (await c.text()).trim();
  }
  check(activeText === "微辣", "选中的口味高亮", activeText);

  // 再点一次 = 取消
  await page.callMethod("pickTaste", { currentTarget: { dataset: { taste: "微辣" } } });
  await sleep(500);
  const d3 = await page.data();
  check(d3.tasteDialog.taste === "", "再点一次取消选择", d3.tasteDialog.taste);

  await miniProgram.disconnect();
  console.log(failed ? `\n${failed} 项未通过` : "\n✅ 口味选择验证通过");
  setTimeout(() => process.exit(failed ? 1 : 0), 300);
})().catch((e) => {
  console.error("ERR", e.message);
  process.exit(1);
});
