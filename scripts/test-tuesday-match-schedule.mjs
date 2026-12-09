/**
 * 周五匹配周期与 weekKey 解析 — 严格业务逻辑测试
 * 运行：node scripts/test-tuesday-match-schedule.mjs
 *
 * 周期（weekKey = 结果公布周五）：
 * - 周五 9:00 – 周六 9:00：结果 + 24h 处理
 * - 周六 14:00 – 周六 16:00：见面
 * - 周六 17:00 – 下周四 22:00：报名
 * - 下周四 23:00 – 下周五 9:00：计算
 */
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const schedule = require("../heartpick-backend/tuesday-match-schedule.js");
const dd = require("../heartpick-backend/date-drop-match.js");

/** 2026-07-10 为周五 */
const RESULT_FRI = "2026-07-10";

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

console.log("周五匹配业务逻辑测试（北京时间）");
console.log(`RELAXED = ${schedule.TUESDAY_MATCH_TIME_LIMIT_RELAXED}`);

await run("周六 10:00 尚未开放报名（17:00 起）", () => {
  const now = bj(2026, 7, 4, 10);
  assert(dd.getWeekKey(now) === "2026-07-03", "calendar weekKey 仍为 7/3");
  const phase = schedule.getWeekPhase(RESULT_FRI, now);
  assert(phase.canEnroll === false, "canEnroll false before 17:00");
  assert(phase.phase === "idle", "idle before enroll");
});

await run("周六 18:00 报名目标周应为 7/10", () => {
  const now = bj(2026, 7, 4, 18);
  assert(dd.resolveEnrollmentWeekKey(now) === RESULT_FRI, "enrollment weekKey");
  assert(dd.resolveMemberStatusWeekKey(now) === RESULT_FRI, "status weekKey");
  const phase = schedule.getWeekPhase(RESULT_FRI, now);
  assert(phase.canEnroll === true, "canEnroll");
  assert(phase.canRunMatch === false, "canRunMatch");
  assert(phase.canViewResults === false, "canViewResults");
});

await run("周四 22:30 报名已截止、计算未开始（间隙）", () => {
  const now = bj(2026, 7, 9, 22, 30);
  const phase = schedule.getWeekPhase(RESULT_FRI, now);
  assert(phase.phase === "idle", "idle gap 22:00-23:00");
  assert(phase.canEnroll === false, "canEnroll");
  assert(dd.resolveComputeWeekKey(now) === null, "no compute yet");
});

await run("周四 23:30 处于 7/10 计算期", () => {
  const now = bj(2026, 7, 9, 23, 30);
  assert(dd.getWeekKey(now) === "2026-07-03", "calendar weekKey");
  assert(dd.resolveMemberStatusWeekKey(now) === RESULT_FRI, "status weekKey");
  assert(dd.resolveComputeWeekKey(now) === RESULT_FRI, "compute weekKey");
  const phase = schedule.getWeekPhase(RESULT_FRI, now);
  assert(phase.phase === "compute", "phase");
  assert(phase.canEnroll === false, "canEnroll");
});

await run("周五 10:00 处于 7/10 结果期", () => {
  const now = bj(2026, 7, 10, 10);
  assert(dd.resolveMemberStatusWeekKey(now) === RESULT_FRI, "status weekKey");
  const phase = schedule.getWeekPhase(RESULT_FRI, now);
  assert(phase.phase === "results", "phase");
  assert(phase.canViewResults === true, "canViewResults");
  assert(phase.canEnroll === false, "canEnroll");
});

await run("周六 15:00 处于见面时段", () => {
  const now = bj(2026, 7, 11, 15);
  const phase = schedule.getWeekPhase(RESULT_FRI, now);
  assert(phase.phase === "meeting", "meeting phase");
  const feedback = schedule.canSubmitDateFeedback(RESULT_FRI, now);
  assert(feedback.allowed === false, "feedback after meeting");
});

await run("周六 17:30（7/11）进入下一期报名，目标周 7/17", () => {
  const now = bj(2026, 7, 11, 17, 30);
  assert(dd.resolveEnrollmentWeekKey(now) === "2026-07-17", "next enrollment week");
  const prev = schedule.getWeekPhase(RESULT_FRI, now);
  assert(prev.phase === "idle", "7/10 closed");
});

await run("7/3 周在 7/4 18:00 不可报名，ensureAutoEnrollments 应跳过", async () => {
  const now = bj(2026, 7, 4, 18);
  const out = await dd.ensureAutoEnrollments("2026-07-03", now);
  assert(out?.skipped === true, "skipped wrong week");
  assert(out?.phase !== "registration", "not registration phase");
});

await run("管理后台默认 weekKey 应为 7/10（报名时段内）", () => {
  const now = bj(2026, 7, 4, 18);
  assert(dd.resolveDefaultWeekKey(now) === RESULT_FRI, "default admin weekKey");
  assert(dd.resolveDefaultWeekKey(now) !== dd.getWeekKey(now), "must differ from calendar");
});

await run("24h 同意截止不超过周六 9:00", () => {
  const created = bj(2026, 7, 10, 9, 5).toISOString();
  const deadline = schedule.getConsentDeadlineMs(created, RESULT_FRI);
  const resultsEnd = schedule.getWeekSchedule(RESULT_FRI).resultsEnd;
  assert(deadline <= resultsEnd, "deadline capped at Sat 9:00");
  assert(schedule.isConsentPastDeadline(created, RESULT_FRI, bj(2026, 7, 11, 9, 1)), "past Sat 9");
});

await run("派对反馈周六 16:00 后开放", () => {
  const before = schedule.canSubmitDateFeedback(RESULT_FRI, bj(2026, 7, 11, 15, 59));
  const after = schedule.canSubmitDateFeedback(RESULT_FRI, bj(2026, 7, 11, 16, 0));
  assert(before.allowed === false, "before meeting end");
  assert(after.allowed === true, "after meeting end");
});

await run("报名时段内开启自动报名 → 生效周为下一期", () => {
  const now = bj(2026, 7, 4, 18);
  assert(dd.resolveAutoEnrollEffectiveWeekKey(now) === "2026-07-17", "skip current 7/10 reg");
});

await run("结果公布期开启自动报名 → 生效周为 upcoming 报名周", () => {
  const now = bj(2026, 7, 10, 10);
  assert(dd.resolveEnrollmentWeekKey(now) === "2026-07-17", "upcoming enroll week");
  assert(dd.resolveAutoEnrollEffectiveWeekKey(now) === "2026-07-17", "effective from 7/17 reg");
});

await run("canAutoEnrollMemberForWeek 尊重生效周与手动取消", () => {
  const member = {
    memberId: "M1",
    meta: {
      tuesdayMatchAutoEnroll: true,
      tuesdayMatchAutoEnrollFromWeekKey: "2026-07-17",
    },
  };
  assert(!dd.canAutoEnrollMemberForWeek(member, "2026-07-10"), "skip before effective");
  assert(dd.canAutoEnrollMemberForWeek(member, "2026-07-17"), "allow at effective week");
  member.meta.tuesdayMatchManualCancelWeekKey = "2026-07-17";
  assert(!dd.canAutoEnrollMemberForWeek(member, "2026-07-17"), "skip manual cancel week");
});


console.log(`\n${"=".repeat(40)}`);
console.log(`通过 ${passed} / ${passed + failed}`);
if (failed > 0) {
  process.exit(1);
}
console.log("全部通过");
