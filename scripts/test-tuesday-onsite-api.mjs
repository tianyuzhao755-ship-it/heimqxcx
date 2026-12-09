/**
 * 周五专场 · 线下现场接口测试
 *
 * 覆盖：
 * - GET  /api/tuesday-match/onsite/seats        座位清单（含双方落座状态）
 * - POST /api/tuesday-match/onsite/seat         落座 / 离座
 * - GET  /api/tuesday-match/onsite/seat-content 某座位的关键词（双方都落座后才有）
 *
 * 运行：node scripts/test-tuesday-onsite-api.mjs [phone] [weekKey]
 */
import { apiRequest, getApiBase } from "./api-base.mjs";

const phone = process.argv[2] || "18636832486";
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
assert(
  seats.json.seats.every(
    (s) =>
      typeof s.maleSeated === "boolean" &&
      typeof s.femaleSeated === "boolean" &&
      typeof s.allSeated === "boolean"
  ),
  "座位缺少落座状态标记"
);
console.log(
  `  ✓ GET onsite/seats → 座位 ${seats.json.seats.length} 个，我的座位 #${seats.json.mySeatNo || "?"}`
);

/* ---------- 2. 未落座时不返回关键词 ---------- */
const mySeat = Number(seats.json.mySeatNo || 0);
if (mySeat) {
  const before = await apiRequest(
    "GET",
    `/api/tuesday-match/onsite/seat-content?phone=${encodeURIComponent(phone)}&weekKey=${encodeURIComponent(weekKey)}&seatNo=${mySeat}`
  );
  assert(before.status === 200, `seat-content HTTP ${before.status}: ${before.json.error || ""}`);
  assert(before.json.ok === true, "seat-content ok !== true");
  assert(before.json.isMySeat === true, "自己座位 isMySeat 应为 true");
  assert(typeof before.json.allSeated === "boolean", "缺少 allSeated");
  assert(typeof before.json.waiting === "boolean", "缺少 waiting");
  assert(
    before.json.allSeated === before.json.waiting === false ||
      (before.json.allSeated === true && before.json.waiting === false),
    "allSeated / waiting 组合非法"
  );
  if (before.json.waiting) {
    assert(!before.json.keyword, "未到齐时不应返回关键词");
    assert(before.json.entries.length === 0, "未到齐时不应返回归属");
    console.log("  ✓ GET seat-content(未到齐) → waiting 状态，无关键词");
  } else {
    assert(!!before.json.keyword, "已到齐时应返回 1 个关键词");
    console.log(`  ✓ GET seat-content(已到齐) → 关键词「${before.json.keyword}」`);
  }

  /* ---------- 3. 落座 ---------- */
  const sit = await apiRequest(
    "POST",
    `/api/tuesday-match/onsite/seat?phone=${encodeURIComponent(phone)}&weekKey=${encodeURIComponent(weekKey)}&seatNo=${mySeat}&action=sit`
  );
  assert(sit.status === 200, `落座 HTTP ${sit.status}: ${sit.json.error || ""}`);
  assert(sit.json.ok === true, "落座 ok !== true");
  assert(sit.json.status === "on", "落座后 status 应为 on");
  console.log(`  ✓ POST onsite/seat(action=sit) → 落座 #${mySeat}`);

  // 落座后刷新清单，myStatus 应为 on
  const after = await apiRequest(
    "GET",
    `/api/tuesday-match/onsite/seats?phone=${encodeURIComponent(phone)}&weekKey=${encodeURIComponent(weekKey)}`
  );
  assert(after.json.myStatus === "on", "落座后 myStatus 应为 on", after.json.myStatus);
  assert(
    Number(after.json.myCurrentSeat) === mySeat,
    "落座后 myCurrentSeat 应为该座位",
    after.json.myCurrentSeat
  );
  const mySeatRow = after.json.seats.find((s) => Number(s.seatNo) === mySeat);
  assert(mySeatRow && mySeatRow.myStatus === "on", "座位行的 myStatus 应为 on");
  console.log("  ✓ GET onsite/seats(落座后) → myStatus=on");

  /* ---------- 4. 离座 ---------- */
  const leave = await apiRequest(
    "POST",
    `/api/tuesday-match/onsite/seat?phone=${encodeURIComponent(phone)}&weekKey=${encodeURIComponent(weekKey)}&seatNo=${mySeat}&action=leave`
  );
  assert(leave.status === 200, `离座 HTTP ${leave.status}: ${leave.json.error || ""}`);
  assert(leave.json.ok === true, "离座 ok !== true");
  assert(leave.json.status === "off", "离座后 status 应为 off");

  const afterLeave = await apiRequest(
    "GET",
    `/api/tuesday-match/onsite/seats?phone=${encodeURIComponent(phone)}&weekKey=${encodeURIComponent(weekKey)}`
  );
  assert(afterLeave.json.myStatus === "off", "离座后 myStatus 应为 off", afterLeave.json.myStatus);
  assert(
    Number(afterLeave.json.myCurrentSeat) === 0,
    "离座后 myCurrentSeat 应为 0",
    afterLeave.json.myCurrentSeat
  );
  console.log("  ✓ POST onsite/seat(action=leave) → 离座，myStatus=off");
}

/* ---------- 5. 非法座位号 ---------- */
const bad = await apiRequest(
  "GET",
  `/api/tuesday-match/onsite/seat-content?phone=${encodeURIComponent(phone)}&weekKey=${encodeURIComponent(weekKey)}&seatNo=9999`
);
assert(bad.status === 400, `非法座位号应 400，实际 ${bad.status}`);
assert(bad.json.error, "非法座位号缺少 error 文案");
console.log("  ✓ GET seat-content(seatNo=9999) → 400 + 错误提示");

/* ---------- 6. 缺手机号 ---------- */
const noPhone = await apiRequest(
  "GET",
  `/api/tuesday-match/onsite/seats?phone=&weekKey=${encodeURIComponent(weekKey)}`
);
assert(noPhone.status === 400, `缺手机号应 400，实际 ${noPhone.status}`);
console.log("  ✓ GET onsite/seats(无手机号) → 400");

console.log("现场接口测试完成");
