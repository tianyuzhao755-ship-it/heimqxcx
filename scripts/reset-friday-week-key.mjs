/**
 * 兜底复位：把煤球派对指定期次的排期恢复成原始值。
 *
 * 用途：测试面板自动化中途失败、或手动改乱了排期时，一条命令复原。
 * 走的是后台已有的管理接口 POST /api/manage/tuesday-match/periods，不改任何代码。
 *
 * 用法：
 *   node scripts/reset-friday-week-key.mjs                    # 复位默认期次 2026-12-11
 *   node scripts/reset-friday-week-key.mjs --week 2026-12-19 # 复位指定期次
 */
const BASE = process.env.FRIDAY_API_BASE || "http://127.0.0.1:8080";
const PIN = process.env.ADMIN_PIN || "8089";

const argv = process.argv.slice(2);
const weekIdx = argv.indexOf("--week");
const WEEK_KEY =
  (weekIdx >= 0 && argv[weekIdx + 1]) || process.env.FRIDAY_WEEK_KEY || "2026-12-11";

/**
 * 原始排期。改动这里的值前请确认后台期次配置，
 * 这份数据对应 2026-12-11 期（见面 12/11 18:00–20:00）。
 */
const ORIGINAL = {
  enrollStart: "2026-12-04 21:00",
  enrollEnd: "2026-12-07 22:00",
  matchStart: "2026-12-07 23:00",
  matchEnd: "2026-12-08 08:00",
  confirmStart: "2026-12-08 09:00",
  confirmEnd: "2026-12-09 09:00",
  meetingStart: "2026-12-11 18:00",
  meetingEnd: "2026-12-11 20:00"
};

(async () => {
  const cur = await fetch(`${BASE}/api/manage/tuesday-match/periods`, {
    headers: { "X-Admin-Pin": PIN }
  }).then((r) => r.json());
  const hit = (cur.periods || []).find((p) => p.weekKey === WEEK_KEY);
  if (!hit) throw new Error(`找不到期次 ${WEEK_KEY}`);

  const payload = {
    periodId: hit.periodId,
    weekKey: hit.weekKey,
    title: hit.title,
    source: hit.source,
    status: hit.status,
    sortOrder: hit.sortOrder,
    config: hit.config,
    note: "",
    ...ORIGINAL
  };

  const res = await fetch(`${BASE}/api/manage/tuesday-match/periods`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Admin-Pin": PIN },
    body: JSON.stringify(payload)
  }).then((r) => r.json());
  console.log("restore →", JSON.stringify(res).slice(0, 300));

  const after = await fetch(`${BASE}/api/manage/tuesday-match/periods`, {
    headers: { "X-Admin-Pin": PIN }
  }).then((r) => r.json());
  const p = (after.periods || []).find((x) => x.weekKey === WEEK_KEY);
  let ok = true;
  for (const k of Object.keys(ORIGINAL)) {
    if (p[k] !== ORIGINAL[k]) {
      ok = false;
      console.log(`  ✗ ${k}: ${p[k]} ≠ ${ORIGINAL[k]}`);
    }
  }
  console.log(ok ? "✅ 排期已完全恢复" : "❌ 仍有偏差");
  // fetch 会留 keep-alive 连接，直接 exit 可能触发 libuv 断言崩溃（Windows 退出码 -1）
  process.exitCode = ok ? 0 : 1;
})().catch((e) => {
  console.error("失败:", e.message);
  process.exitCode = 1;
});
