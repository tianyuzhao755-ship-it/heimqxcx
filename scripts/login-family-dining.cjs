/**
 * 在开发者工具里登录并进入家庭点餐页，便于自动化验证。
 * 用法: node scripts/login-family-dining.cjs
 */
const automator = require("miniprogram-automator");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PHONE = process.argv[2] || "18636832486";

(async () => {
  const miniProgram = await automator.connect({ wsEndpoint: "ws://127.0.0.1:9420" });

  const res = await miniProgram.evaluate(async (phone) => {
    const base = "http://127.0.0.1:8080";
    const r = await new Promise((resolve, reject) => {
      wx.request({
        url: `${base}/api/auth/login`,
        method: "POST",
        header: { "Content-Type": "application/json" },
        data: { phone },
        success: (x) => resolve(x),
        fail: (e) => reject(new Error(e.errMsg || "request failed"))
      });
    });
    const data = r && r.data;
    if (data && data.token) {
      wx.setStorageSync("meiqiu_member_token", data.token);
      wx.setStorageSync("meiqiu_jwt_token", data.token);
      wx.setStorageSync("meiqiu_member_id", (data.member && data.member.memberId) || "");
      wx.setStorageSync("coal_app_phone", phone);
    }
    return {
      status: r && r.statusCode,
      ok: data && data.ok,
      memberId: (data && data.member && data.member.memberId) || "",
      msg: (data && (data.error || data.message)) || ""
    };
  }, PHONE);
  console.log("login:", JSON.stringify(res));

  const page = await miniProgram.reLaunch("/pages/family-dining/family-dining");
  await sleep(3000);
  const d = await page.data();
  console.log("menus  =", (d.menus || []).length);
  console.log("orders =", (d.orders || []).length);
  console.log("orderDishes =", (d.orderDishes || []).length);

  await miniProgram.disconnect();
  setTimeout(() => process.exit(0), 300);
})().catch((e) => {
  console.error("ERR", e.message);
  process.exit(1);
});
