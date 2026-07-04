/**
 * 周二匹配 API 集成测试（默认 https://heimq.cn）
 * 运行：node scripts/test-tuesday-match-api.mjs [phone]
 * 本地：API_BASE=http://127.0.0.1:8080 node scripts/test-tuesday-match-api.mjs
 */
import { execSync } from "child_process";
import { apiRequest, getApiBase } from "./api-base.mjs";

const phone = process.argv[2] || "13900003460";
const TARGET_WEEK = "2026-07-07";

function request(method, path, body) {
  return apiRequest(method, path, body);
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

console.log(`API 集成测试 phone=${phone} @ ${getApiBase()}`);

const before = await request("GET", `/api/tuesday-match/result?phone=${encodeURIComponent(phone)}`);
assert(before.status === 200, `result HTTP ${before.status}`);
assert(before.json.weekKey === TARGET_WEEK, `result weekKey=${before.json.weekKey}`);
console.log(`  ✓ GET result → weekKey ${before.json.weekKey}`);

if (before.json.blocked) {
  console.log(`  · 账号已禁配 (${before.json.blockedReason})，跳过报名写入测试`);
} else {
  const enroll = await request("POST", "/api/tuesday-match/enroll", {
    phone,
    weeklyMood: "这周想认识新朋友",
  });
  if (enroll.json.error && enroll.json.needAssessment) {
    console.log("  · 未完成测评，跳过报名写入");
  } else {
    assert(enroll.status === 200, `enroll HTTP ${enroll.status}: ${enroll.json.error || ""}`);
    assert(enroll.json.weekKey === TARGET_WEEK, `enroll weekKey=${enroll.json.weekKey}`);
    console.log(`  ✓ POST enroll → weekKey ${enroll.json.weekKey}`);
  }

  const prefs = await request("POST", "/api/tuesday-match/preferences", {
    phone,
    autoEnroll: true,
  });
  if (!prefs.json.blocked) {
    assert(prefs.json.weekKey === TARGET_WEEK, `prefs weekKey=${prefs.json.weekKey}`);
    console.log(`  ✓ POST preferences → weekKey ${prefs.json.weekKey}`);
  }
}

const rows = execSync(
  `docker exec meiqiu-db psql -U meiqiu -d meiqiu -t -c "SELECT week_key::text FROM tuesday_match_enrollments e JOIN members m ON m.member_id=e.member_id WHERE m.profile->>'phone'='${phone}' ORDER BY week_key DESC LIMIT 3"`,
  { encoding: "utf8" }
)
  .trim()
  .split(/\s+/)
  .filter(Boolean);

if (rows.length) {
  assert(
    !rows.includes("2026-06-30") || rows[0] === TARGET_WEEK,
    `DB 最新报名不应停留在 6/30，实际: ${rows.join(", ")}`
  );
  console.log(`  ✓ DB 报名记录: ${rows.join(", ")}`);
} else {
  console.log("  · DB 暂无报名记录（可能未满足报名条件）");
}

console.log("API 集成测试完成");
