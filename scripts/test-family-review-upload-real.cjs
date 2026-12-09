/**
 * 验证：真实上传成品图 → 提交点评 全链路（不 mock uploadFile）。
 * 用法: node scripts/test-family-review-upload-real.cjs
 */
const path = require("path");
const fs = require("fs");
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
  console.log("order =", order.orderId, "dish =", line.dishName);

  await miniProgram.evaluate(() => {
    wx.__fdToasts = [];
    const orig = wx.showToast;
    wx.showToast = function (o) {
      wx.__fdToasts.push(o && o.title);
      return orig.call(wx, o);
    };
  });

  // 用小程序端 wx.downloadFile + wx.uploadFile 真实走一遍上传链路。
  // 注意：automator 的 evaluate 不会 await 返回的 Promise，
  // 所以把结果挂到 wx 上再轮询读取。
  await miniProgram.evaluate(
    (cfg) => {
      wx.__fdUp = { status: -2, data: "" };
      wx.downloadFile({
        url: cfg.filePath,
        success: (dl) => {
          if (!dl || !dl.tempFilePath) {
            wx.__fdUp = { status: -1, data: "download failed" };
            return;
          }
          wx.uploadFile({
            url: `http://127.0.0.1:8080/api/family-dining/reviews/${cfg.orderId}/${cfg.dishId}/images`,
            filePath: dl.tempFilePath,
            name: "image",
            formData: { memberId: "MQ20261204A75A3F", phone: "18636832486" },
            success: (r) => {
              wx.__fdUp = { status: r.statusCode, data: r.data };
            },
            fail: (e) => {
              wx.__fdUp = { status: -1, data: e.errMsg || "" };
            }
          });
        },
        fail: (e) => {
          wx.__fdUp = { status: -1, data: e.errMsg || "" };
        }
      });
    },
    {
      orderId: order.orderId,
      dishId: line.dishId,
      filePath:
        "http://127.0.0.1:8080/api/family-dining/files/dishes/Dmxcyb6bgc7a7c079/1796628649661-270d2572.jpg"
    }
  );

  let up = { status: -2, data: "" };
  for (let i = 0; i < 20; i++) {
    await sleep(500);
    up = await miniProgram.evaluate(() => {
      return wx.__fdUp || { status: -2, data: "" };
    });
    if (up && up.status !== -2) break;
  }
  console.log("真实 wx.uploadFile status =", up.status);
  console.log("body =", String(up.data).slice(0, 300));
  check(up.status >= 200 && up.status < 300, "真实上传成品图成功", up);

  await page.setData({
    reviewDialog: {
      visible: true,
      orderId: order.orderId,
      dishId: line.dishId,
      dishName: line.dishName,
      rating: "优质",
      content: "真实带图点评",
      imagePaths: []
    }
  });
  await sleep(400);
  await page.callMethod("submitReview");
  await sleep(2500);
  const toasts = await miniProgram.evaluate(() => wx.__fdToasts || []);
  console.log("toasts =", JSON.stringify(toasts));
  check(!toasts.some((t) => /api is not defined/.test(t || "")), "无 api is not defined", toasts);
  check(toasts.some((t) => /点评已提交/.test(t || "")), "真实带图点评提交成功", toasts);

  await miniProgram.disconnect();
  console.log(failed ? `\n${failed} 项未通过` : "\n✅ 真实上传 + 提交点评 全链路通过");
  setTimeout(() => process.exit(failed ? 1 : 0), 300);
})().catch((e) => {
  console.error("失败:", e.message);
  process.exit(1);
});
