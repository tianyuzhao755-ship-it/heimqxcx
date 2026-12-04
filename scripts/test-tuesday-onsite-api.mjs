/**
 * 周五专场 · 线下现场接口测试
 *
 * 覆盖：
 * - GET /api/tuesday-match/onsite/seats        座位清单（留座座位号 + 可选落座座位号）
 * - GET /api/tuesday-match/onsite/seat-content 某座位的关键词（解读 / 揭晓按需附带）
 *
 * 运行：node scripts/test-tuesday-onsite-api.mjs [phone] [weekKey]
 */
import { apiRequest, getApiBase } from "./api-base.mjs";

const phone = process.argv[2] || "13900000519";
const weekKey = process.argv[3] || "2026-12-04";

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

console.log(`现场接口测试 phone=${phone} week=${weekKey} @ ${getApiBase()}`);

/* ---------- 1. 座位清单 ---------- */
const seats = await apiRequest(
  "GET",
  `/api/tuesday-match/onsite/seats?phone=${encodeURIComponent(phone)}&weekKey=${encodeURIComponent(weekKey)}`
);
assert(seats.status === 200, `seats HTTP ${seats.status}: ${seats.json.error || ""}`);
assert(seats.json.ok === true, "seats ok !== true");
assert(Array.isArray(seats.json.seats), "seats 缺少 seats 数组");
assert(seats.json.seats.length > 0, "seats 为空（本期没有配对？）");
assert(
  seats.json.seats.every((s) => Number(s.seatNo) > 0),
  "存在无效座位号"
);
assert(
  seats.json.seats.every((s) => typeof s.isMine === "boolean"),
  "座位缺少 isMine 标记"
);
console.log(
  `  ✓ GET onsite/seats → 座位 ${seats.json.seats.length} 个，我的座位 #${seats.json.mySeatNo || "?"}`
);

/* ---------- 2. 自己座位的关键词：只展示对方 ---------- */
const mySeat = Number(seats.json.mySeatNo || 0);
if (mySeat) {
  const mine = await apiRequest(
    "GET",
    `/api/tuesday-match/onsite/seat-content?phone=${encodeURIComponent(phone)}&weekKey=${encodeURIComponent(weekKey)}&seatNo=${mySeat}`
  );
  assert(mine.status === 200, `seat-content HTTP ${mine.status}: ${mine.json.error || ""}`);
  assert(mine.json.ok === true, "seat-content ok !== true");
  assert(mine.json.isMySeat === true, "自己座位 isMySeat 应为 true");
  assert(
    Array.isArray(mine.json.keywords) && mine.json.keywords.length > 0,
    "自己座位没有关键词"
  );
  assert(
    mine.json.entries.length === 1,
    `自己座位应只展示同座的 1 位，实际 ${mine.json.entries.length} 位`
  );
  assert(
    !mine.json.entries[0].interpretation,
    "解读默认不应随列表返回"
  );
  console.log(
    `  ✓ GET seat-content(自己座位 #${mySeat}) → ${mine.json.keywords.length} 个关键词`
  );

  /* ---------- 3. 带解读 ---------- */
  const withInterp = await apiRequest(
    "GET",
    `/api/tuesday-match/onsite/seat-content?phone=${encodeURIComponent(phone)}&weekKey=${encodeURIComponent(weekKey)}&seatNo=${mySeat}&withInterpretation=1`
  );
  assert(withInterp.status === 200, "withInterpretation HTTP 失败");
  assert(
    withInterp.json.entries[0].interpretation,
    "withInterpretation=1 未返回解读"
  );
  console.log("  ✓ GET seat-content(withInterpretation=1) → 返回解读");

  /* ---------- 4. 揭晓归属 ---------- */
  const reveal = await apiRequest(
    "GET",
    `/api/tuesday-match/onsite/seat-content?phone=${encodeURIComponent(phone)}&weekKey=${encodeURIComponent(weekKey)}&seatNo=${mySeat}&withReveal=1`
  );
  assert(reveal.status === 200, "withReveal HTTP 失败");
  assert(Array.isArray(reveal.json.owners), "withReveal=1 未返回 owners");
  assert(reveal.json.owners.length >= 1, "owners 为空");
  assert(
    reveal.json.owners.every((o) => Array.isArray(o.keywords) && o.keywords.length > 0),
    "owners 缺少关键词归属"
  );
  console.log(
    `  ✓ GET seat-content(withReveal=1) → 揭晓 ${reveal.json.owners.length} 位归属`
  );
}

/* ---------- 5. 别的座位：混排两人关键词 ---------- */
const otherSeat = seats.json.seats.find((s) => !s.isMine);
if (otherSeat) {
  const other = await apiRequest(
    "GET",
    `/api/tuesday-match/onsite/seat-content?phone=${encodeURIComponent(phone)}&weekKey=${encodeURIComponent(weekKey)}&seatNo=${otherSeat.seatNo}`
  );
  assert(other.status === 200, "别的座位 seat-content HTTP 失败");
  assert(other.json.isMySeat === false, "别的座位 isMySeat 应为 false");
  assert(
    other.json.entries.length === 2,
    `别的座位应展示同桌 2 位，实际 ${other.json.entries.length} 位`
  );
  const mixed = other.json.keywords.length;
  const owned = other.json.entries.reduce((n, e) => n + e.keywords.length, 0);
  assert(mixed === owned, `混排关键词数 ${mixed} ≠ 归属关键词数 ${owned}`);
  console.log(
    `  ✓ GET seat-content(座位 #${otherSeat.seatNo}) → 混排 ${mixed} 个关键词（2 人）`
  );
}

/* ---------- 6. 非法座位号 ---------- */
const bad = await apiRequest(
  "GET",
  `/api/tuesday-match/onsite/seat-content?phone=${encodeURIComponent(phone)}&weekKey=${encodeURIComponent(weekKey)}&seatNo=9999`
);
assert(bad.status === 400, `非法座位号应 400，实际 ${bad.status}`);
assert(bad.json.error, "非法座位号缺少 error 文案");
console.log("  ✓ GET seat-content(seatNo=9999) → 400 + 错误提示");

/* ---------- 7. 缺手机号 ---------- */
const noPhone = await apiRequest(
  "GET",
  `/api/tuesday-match/onsite/seats?phone=&weekKey=${encodeURIComponent(weekKey)}`
);
assert(noPhone.status === 400, `缺手机号应 400，实际 ${noPhone.status}`);
console.log("  ✓ GET onsite/seats(无手机号) → 400");

console.log("现场接口测试完成");
