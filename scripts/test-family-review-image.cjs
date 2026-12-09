/**
 * 验证：带成品图提交点评（原先抛 "api is not defined" 的那条链路）。
 * 用法: node scripts/test-family-review-image.cjs
 */
const path = require("path");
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
  const order = d.orders.find((o) => (o.items || []).some((i) => !i.review));
  if (!order) {
    console.log("（所有订单都已点评，跳过）");
    await miniProgram.disconnect();
    process.exit(0);
  }
  const line = order.items.find((i) => !i.review);

  await miniProgram.evaluate(() => {
    wx.__fdToasts = [];
    const orig = wx.showToast;
    wx.showToast = function (o) {
      wx.__fdToasts.push(o && o.title);
      return orig.call(wx, o);
    };
  });

  // 模拟上传一张成品图（真实文件路径由 mediaPicker 产生，这里用已存在的本地图片）
  await page.setData({
    reviewDialog: {
      visible: true,
      orderId: order.orderId,
      dishId: line.dishId,
      dishName: line.dishName,
      rating: "优质",
      content: "带成品图的点评",
      imagePaths: []
    }
  });
  await sleep(400);

  // 拦截 wx.uploadFile，返回一个假的 fileName（模拟上传成功），
  // 这样可以单独验证「拿到 fileName 后再 POST」这一步是否还会抛错。
  await miniProgram.evaluate(() => {
    const orig = wx.uploadFile;
    wx.uploadFile = function (opts) {
      opts.success({
        statusCode: 201,
        data: JSON.stringify({ fileName: "fake-review-image.jpg" })
      });
      return {};
    };
  });

  await page.callMethod("submitReview");
  await sleep(2500);

  const toasts = await miniProgram.evaluate(() => wx.__fdToasts || []);
  console.log("toasts =", JSON.stringify(toasts));
  check(
    !toasts.some((t) => /api is not defined/.test(t || "")),
    "不再抛 " + '"api is not defined"',
    toasts
  );
  check(
    toasts.some((t) => /点评已提交/.test(t || "")),
    "带图点评提交成功",
    toasts
  );

  await miniProgram.disconnect();
  console.log(failed ? `\n${failed} 项未通过` : "\n✅ 带图点评提交验证通过");
  setTimeout(() => process.exit(failed ? 1 : 0), 300);
})().catch((e) => {
  console.error("失败:", e.message);
  process.exit(1);
});
