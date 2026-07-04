/**
 * 周二匹配周期与 weekKey 解析 — 严格业务逻辑测试
 * 运行：node scripts/test-tuesday-match-schedule.mjs
 */
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const schedule = require("../heartpick-backend/tuesday-match-schedule.js");
const dd = require("../heartpick-backend/date-drop-match.js");

const RESULT_TUE = "2026-07-07";

function bj(y, m, d, h, min = 0) {
  return new Date(
    `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}T${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}:00+08:00`
  );
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

let passed = 0;
let failed = 0;

async function run(name, fn) {
  console.log(`\n${name}`);
  try {
    await fn();
    console.log(`  ✓ ${name}`);
    passed += 1;
  } catch (e) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${e.message}`);
    failed += 1;
  }
}

console.log("周二匹配业务逻辑测试（北京时间）");
console.log(`RELAXED = ${schedule.TUESDAY_MATCH_TIME_LIMIT_RELAXED}`);

await run("周三 10:00 报名目标周应为 7/7 而非 6/30", () => {
  const now = bj(2026, 7, 1, 10);
  assert(dd.getWeekKey(now) === "2026-06-30", "calendar weekKey 仍为 6/30");
  assert(dd.resolveEnrollmentWeekKey(now) === RESULT_TUE, "enrollment weekKey");
  assert(dd.resolveMemberStatusWeekKey(now) === RESULT_TUE, "status weekKey");
  const phase = schedule.getWeekPhase(RESULT_TUE, now);
  assert(phase.canEnroll === true, "canEnroll");
  assert(phase.canRunMatch === false, "canRunMatch");
  assert(phase.canViewResults === false, "canViewResults");
});

await run("周一 23:30 处于 7/7 计算期，状态周应为 7/7", () => {
  const now = bj(2026, 7, 6, 23, 30);
  assert(dd.getWeekKey(now) === "2026-06-30", "calendar weekKey");
  assert(dd.resolveMemberStatusWeekKey(now) === RESULT_TUE, "status weekKey");
  assert(dd.resolveComputeWeekKey(now) === RESULT_TUE, "compute weekKey");
  const phase = schedule.getWeekPhase(RESULT_TUE, now);
  assert(phase.phase === "compute", "phase");
  assert(phase.canEnroll === false, "canEnroll");
});

await run("周二 10:00 处于 7/7 结果期", () => {
  const now = bj(2026, 7, 7, 10);
  assert(dd.resolveMemberStatusWeekKey(now) === RESULT_TUE, "status weekKey");
  const phase = schedule.getWeekPhase(RESULT_TUE, now);
  assert(phase.phase === "results", "phase");
  assert(phase.canViewResults === true, "canViewResults");
  assert(phase.canEnroll === false, "canEnroll");
});

await run("周三 10:00（7/8）进入下一期报名，目标周 7/14", () => {
  const now = bj(2026, 7, 8, 10);
  assert(dd.resolveEnrollmentWeekKey(now) === "2026-07-14", "next enrollment week");
  const prev = schedule.getWeekPhase(RESULT_TUE, now);
  assert(prev.phase === "idle", "7/7 closed");
});

await run("6/30 周在 7/1 不可报名，ensureAutoEnrollments 应跳过", async () => {
  const now = bj(2026, 7, 1, 10);
  const out = await dd.ensureAutoEnrollments("2026-06-30", now);
  assert(out?.skipped === true, "skipped wrong week");
  assert(out?.phase !== "registration", "not registration phase");
});

await run("管理后台默认 weekKey 应为 7/7 而非 6/30", () => {
  const now = bj(2026, 7, 1, 10);
  assert(dd.resolveDefaultWeekKey(now) === RESULT_TUE, "default admin weekKey");
  assert(dd.resolveDefaultWeekKey(now) !== dd.getWeekKey(now), "must differ from calendar");
});

await run("周一 23:30 自动匹配应指向 7/7", () => {
  const now = bj(2026, 7, 6, 23, 30);
  assert(dd.resolveComputeWeekKey(now) === RESULT_TUE, "auto match week");
  assert(dd.resolveComputeWeekKey(bj(2026, 7, 1, 10)) === null, "no compute mid registration");
});

await run("24h 同意截止不超过周三 9:00", () => {
  const created = bj(2026, 7, 7, 9, 5).toISOString();
  const deadline = schedule.getConsentDeadlineMs(created, RESULT_TUE);
  const resultsEnd = schedule.getWeekSchedule(RESULT_TUE).resultsEnd;
  assert(deadline <= resultsEnd, "deadline capped at Wed 9:00");
  assert(schedule.isConsentPastDeadline(created, RESULT_TUE, bj(2026, 7, 8, 9, 1)), "past Wed 9");
});

await run("报名时段内开启自动报名 → 生效周为下一期", () => {
  const now = bj(2026, 7, 1, 10);
  assert(dd.resolveAutoEnrollEffectiveWeekKey(now) === "2026-07-14", "skip current 7/7 reg");
});

await run("结果公布期开启自动报名 → 生效周为 upcoming 报名周", () => {
  const now = bj(2026, 7, 7, 10);
  assert(dd.resolveEnrollmentWeekKey(now) === "2026-07-14", "upcoming enroll week");
  assert(dd.resolveAutoEnrollEffectiveWeekKey(now) === "2026-07-14", "effective from 7/14 reg");
});

await run("canAutoEnrollMemberForWeek 尊重生效周与手动取消", () => {
  const member = {
    memberId: "M1",
    meta: {
      tuesdayMatchAutoEnroll: true,
      tuesdayMatchAutoEnrollFromWeekKey: "2026-07-14",
    },
  };
  assert(!dd.canAutoEnrollMemberForWeek(member, "2026-07-07"), "skip before effective");
  assert(dd.canAutoEnrollMemberForWeek(member, "2026-07-14"), "allow at effective week");
  member.meta.tuesdayMatchManualCancelWeekKey = "2026-07-14";
  assert(!dd.canAutoEnrollMemberForWeek(member, "2026-07-14"), "skip manual cancel week");
});


console.log(`\n${"=".repeat(40)}`);
console.log(`通过 ${passed} / ${passed + failed}`);
if (failed > 0) {
  process.exit(1);
}
console.log("全部通过");
