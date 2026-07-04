/**
 * 自动报名 API：开启开关不应即时写入本期报名
 * 默认 https://heimq.cn；本地 Docker 测试需 API_BASE=http://127.0.0.1:8080
 * 运行：node scripts/test-tuesday-match-auto-enroll-api.mjs [phone]
 */
import { execSync } from "child_process";
import { apiRequest, getApiBase } from "./api-base.mjs";

const phone = process.argv[2] || "13900003460";
const ADMIN_PIN = process.env.ADMIN_PIN || "8888";

function request(method, path, body, admin = false) {
  return apiRequest(method, path, body, admin ? { "X-Admin-Pin": ADMIN_PIN } : {});
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const memberRow = execSync(
  `docker exec meiqiu-db psql -U meiqiu -d meiqiu -t -c "SELECT member_id FROM members WHERE profile->>'phone'='${phone}' LIMIT 1"`,
  { encoding: "utf8" }
).trim();
assert(memberRow, "找不到测试会员");

console.log(`自动报名 API 测试 phone=${phone} @ ${getApiBase()}`);

// 清理本期报名，保留测评
execSync(
  `docker exec meiqiu-db psql -U meiqiu -d meiqiu -c "DELETE FROM tuesday_match_enrollments e USING members m WHERE e.member_id=m.member_id AND m.profile->>'phone'='${phone}'"`
);

const before = await request("GET", `/api/tuesday-match/result?phone=${encodeURIComponent(phone)}`);
assert(before.status === 200, `result HTTP ${before.status}`);
const weekKey = before.json.weekKey;
console.log(`  · 当前 weekKey=${weekKey} enrolled=${before.json.enrolled}`);

const prefs = await request("POST", "/api/tuesday-match/preferences", {
  phone,
  autoEnroll: true,
});
assert(prefs.status === 200, `preferences HTTP ${prefs.status}: ${prefs.json.error || ""}`);
assert(prefs.json.autoEnroll === true, "autoEnroll flag on");
assert(prefs.json.enrolled === false, "开启自动报名后本期仍应未报名");
console.log("  ✓ 开启自动报名 → 未即时写入本期报名");

const enrolledRow = execSync(
  `docker exec meiqiu-db psql -U meiqiu -d meiqiu -t -c "SELECT COUNT(*) FROM tuesday_match_enrollments e JOIN members m ON m.member_id=e.member_id WHERE m.profile->>'phone'='${phone}' AND e.week_key='${weekKey}'"`,
  { encoding: "utf8" }
).trim();
assert(enrolledRow === "0", `DB 不应有本期报名，实际 count=${enrolledRow}`);
console.log("  ✓ DB 无本期报名记录");

const manual = await request("POST", "/api/tuesday-match/enroll", {
  phone,
  weeklyMood: "这周想认识新朋友",
});
if (manual.json.needAssessment) {
  console.log("  · 未完成测评，跳过手动报名测试");
} else {
  assert(manual.status === 200, `enroll HTTP ${manual.status}: ${manual.json.error || ""}`);
  assert(manual.json.enrolled === true, "手动报名应成功");
  console.log("  ✓ 开启自动报名后仍可手动立即报名");

  const cancel = await request("POST", "/api/tuesday-match/cancel-enrollment", { phone });
  assert(cancel.status === 200, `cancel HTTP ${cancel.status}: ${cancel.json.error || ""}`);
  assert(cancel.json.enrolled === false, "取消后应未报名");
  assert(cancel.json.manualCancelThisWeek === true, "应标记本期手动取消");
  console.log("  ✓ 取消报名后 manualCancelThisWeek=true");

  const afterCancel = await request("GET", `/api/tuesday-match/result?phone=${encodeURIComponent(phone)}`);
  assert(afterCancel.json.autoEnroll === true, "取消不应关闭自动报名");
  console.log("  ✓ 取消报名不影响自动参加开关");
}

await request("POST", "/api/tuesday-match/preferences", { phone, autoEnroll: false });
console.log("自动报名 API 测试完成");
