const automator = require("miniprogram-automator");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const mp = await automator.connect({ wsEndpoint: "ws://127.0.0.1:9420" });
  const page = await mp.reLaunch("/packageFriday/pages/onsite/onsite?weekKey=2026-12-11");
  await sleep(4500);
  const d = await page.data();
  console.log("keyword:", d.keyword, "revealed:", d.revealed, "keywordReveal:", d.keywordReveal, "allSeated:", d.allSeated);
  const sels = [".onsite-keyword-stage", ".onsite-owner-chip", ".onsite-owner-chip-mark", ".onsite-owner-chip-name", ".onsite-reveal", ".onsite-interpretation", ".onsite-card"];
  for (const s of sels) {
    const el = await page.$(s);
    console.log(s, "->", el ? JSON.stringify(await el.size()) : "NOT FOUND");
  }
  const kc = await page.$(".onsite-keyword-stage");
  if (kc) console.log("stage html:", (await kc.attribute("class")));
  // 尝试 class 包含匹配
  const all = await page.$$(".onsite-keyword-stage *");
  console.log("children count:", all.length);
  for (const c of all) {
    const cls = await c.attribute("class");
    console.log("  child class:", cls);
  }
  await mp.disconnect();
  process.exit(0);
})().catch((e) => { console.error("ERR", e.message); process.exit(1); });
