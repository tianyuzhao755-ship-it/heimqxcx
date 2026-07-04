/**
 * 周二匹配管理端 restore/ban API 测试
 * 默认 https://heimq.cn；本地 Docker 测试需 API_BASE=http://127.0.0.1:8080
 * 运行：node scripts/test-tuesday-match-admin-api.mjs [memberId]
 */
import { execSync } from "child_process";
import { apiRequest, getApiBase } from "./api-base.mjs";

const ADMIN_PIN = process.env.ADMIN_PIN || "8888";
const WEEK_KEY = "2026-07-07";

function request(method, path, body) {
  return apiRequest(method, path, body, { "X-Admin-Pin": ADMIN_PIN });
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function pickTestMemberId() {
  if (process.argv[2]) return process.argv[2];
  const out = execSync(
    `docker exec meiqiu-db psql -U meiqiu -d meiqiu -t -c "SELECT member_id FROM members WHERE profile->>'gender' IN ('男','女') LIMIT 1"`,
    { encoding: "utf8" }
  ).trim();
  assert(out, "找不到测试会员");
  return out;
}

async function setMetaBlock(memberId) {
  const ts = new Date().toISOString();
  execSync(
    `docker exec meiqiu-db psql -U meiqiu -d meiqiu -c "UPDATE members SET meta = COALESCE(meta, '{}'::jsonb) || '{\\"tuesdayMatchBlocked\\": true, \\"tuesdayMatchBlockedReason\\": \\"consent_timeout\\", \\"tuesdayMatchBlockedAt\\": \\"${ts}\\"}'::jsonb WHERE member_id='${memberId}'"`
  );
}

async function clearMetaBlock(memberId) {
  execSync(
    `docker exec meiqiu-db psql -U meiqiu -d meiqiu -c "UPDATE members SET meta = meta - 'tuesdayMatchBlocked' - 'tuesdayMatchBlockedReason' - 'tuesdayMatchBlockedAt' - 'tuesdayMatchConsecutiveRejects' WHERE member_id='${memberId}'"`
  );
}

const memberId = pickTestMemberId();
console.log(`Admin API 测试 memberId=${memberId} week=${WEEK_KEY} @ ${getApiBase()}`);

// 1) meta block → restore
await setMetaBlock(memberId);
const abnormalBefore = await request(
  "GET",
  `/api/manage/tuesday-match/abnormal-members?weekKey=${WEEK_KEY}&pageSize=100`
);
assert(abnormalBefore.status === 200, `abnormal HTTP ${abnormalBefore.status}`);
const rowBefore = (abnormalBefore.json.members || []).find((m) => m.memberId === memberId);
assert(rowBefore, "meta block 后应出现在异常列表");
assert(rowBefore.canRestoreNormal, "异常会员应可恢复");
console.log(`  ✓ meta block 出现在异常列表 (${rowBefore.statusLabel})`);

const restoreMeta = await request("POST", "/api/manage/tuesday-match/restore-normal", {
  weekKey: WEEK_KEY,
  memberId,
  note: "测试恢复 meta block",
});
assert(restoreMeta.status === 200, `restore HTTP ${restoreMeta.status}`);
assert(restoreMeta.json.restored === true, `restore 应成功: ${restoreMeta.json.message || ""}`);
console.log(`  ✓ restore meta block → restored=${restoreMeta.json.restored}`);

const abnormalAfterMeta = await request(
  "GET",
  `/api/manage/tuesday-match/abnormal-members?weekKey=${WEEK_KEY}&pageSize=100`
);
const rowAfterMeta = (abnormalAfterMeta.json.members || []).find((m) => m.memberId === memberId);
assert(!rowAfterMeta, "恢复后不应仍在异常列表（除非其他原因异常）");
console.log("  ✓ meta block 恢复后离开异常列表");

// 2) admin ban → restore
const ban = await request("POST", "/api/manage/tuesday-match/ban", {
  weekKey: WEEK_KEY,
  memberId,
  note: "测试禁配",
});
assert(ban.status === 200, `ban HTTP ${ban.status}: ${ban.json.error || ""}`);
console.log("  ✓ ban 成功");

const abnormalBanned = await request(
  "GET",
  `/api/manage/tuesday-match/abnormal-members?weekKey=${WEEK_KEY}&pageSize=100`
);
const rowBanned = (abnormalBanned.json.members || []).find((m) => m.memberId === memberId);
assert(rowBanned?.canRestoreNormal, "禁配后应可恢复");
console.log(`  ✓ 禁配出现在异常列表 (${rowBanned.statusLabel})`);

const restoreBan = await request("POST", "/api/manage/tuesday-match/restore-normal", {
  weekKey: WEEK_KEY,
  memberId,
});
assert(restoreBan.status === 200 && restoreBan.json.restored === true, "禁配恢复应成功");
console.log(`  ✓ restore ban → restoreType=${restoreBan.json.restoreType}`);

const abnormalFinal = await request(
  "GET",
  `/api/manage/tuesday-match/abnormal-members?weekKey=${WEEK_KEY}&pageSize=100`
);
const rowFinal = (abnormalFinal.json.members || []).find((m) => m.memberId === memberId);
assert(!rowFinal, "解除禁配后不应仍在异常列表");
console.log("  ✓ 禁配恢复后离开异常列表");

console.log("Admin API 测试完成");
