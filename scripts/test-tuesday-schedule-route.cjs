/**
 * 校验 /api/tuesday-match/schedule 路由：结构、weekKey 归一化、与小程序文案一致。
 *
 * 该路由此前在后端缺失（线上 404），
 * 导致小程序 utils/tuesday-schedule.js 永远拿不到后台四段时间。
 *
 * 运行：node scripts/test-tuesday-schedule-route.cjs
 */
const path = require("path");
const fs = require("fs");
const Module = require("module");

const root = path.resolve(__dirname, "..");

// 仓库根 package.json 是 "type": "module"，这里强制按 CJS 编译
Module._extensions[".js"] = function (mod, filename) {
  mod._compile(fs.readFileSync(filename, "utf8"), filename);
};

// ---- 极简 wx 桩（小程序 utils 依赖） ---------------------------------
globalThis.wx = {
  getStorageSync: () => "",
  setStorageSync: () => {},
  showToast: () => {},
  showModal: () => {},
  navigateTo: () => {},
  switchTab: () => {},
  request: () => {},
  createSelectorQuery: () => ({
    in() { return this; },
    select() { return this; },
    boundingClientRect() { return this; },
    exec() {},
  }),
  getSystemInfoSync: () => ({ windowWidth: 375, windowHeight: 667, statusBarHeight: 20 }),
};
globalThis.getApp = () => ({ globalData: {} });

let passed = 0;
let failed = 0;
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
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

const tuesdaySchedule = require(path.join(root, ".stage", "backend", "tuesday-match-schedule.js"));
const scheduleUtil = require(path.join(root, "miniprogram", "utils", "tuesday-schedule.js"));

async function main() {
  console.log("后端 schedule 路由 → 小程序文案");

  await run("buildSchedulePayload 输出四段时间", () => {
    const p = tuesdaySchedule.buildSchedulePayload("2026-12-11");
    assert(p, "payload 为空");
    assert(p.registration && p.registration.start && p.registration.end, "报名时段缺失");
    assert(p.compute && p.compute.start && p.compute.end, "匹配时段缺失");
    assert(p.results && p.results.start && p.results.end, "结果时段缺失");
    assert(p.confirm && p.confirm.start && p.confirm.end, "意向确认时段缺失");
    assert(p.meeting && p.meeting.start && p.meeting.end, "见面时段缺失");
    console.log(`    报名 ${p.registration.start} → ${p.registration.end}`);
    console.log(`    匹配 ${p.compute.start} → ${p.compute.end}`);
    console.log(`    确认 ${p.confirm.start} → ${p.confirm.end}`);
    console.log(`    见面 ${p.meeting.start} → ${p.meeting.end}`);
  });

  await run("weekKey 归一化：周二 / 周五指向同一期", () => {
    const a = tuesdaySchedule.buildSchedulePayload("2026-12-11");
    const b = tuesdaySchedule.buildSchedulePayload("2026-12-08");
    assert(a.weekKey === b.weekKey, `归一化不一致: ${a.weekKey} vs ${b.weekKey}`);
    assert(a.registration.start === b.registration.start, "归一化后时段不一致");
    console.log(`    2026-12-11 与 2026-12-08 均归一到 ${a.weekKey}`);
  });

  await run("小程序能直接消费后端 payload", () => {
    const p = tuesdaySchedule.buildSchedulePayload("2026-12-11");
    const enroll = scheduleUtil.getEnrollWindowText(p);
    const meeting = scheduleUtil.getMeetingText(p);
    const confirm = scheduleUtil.getConfirmWindowText(p);
    const reveal = scheduleUtil.getResultsRevealText(p);
    assert(enroll.includes("21:00") && enroll.includes("22:00"), `报名文案异常: ${enroll}`);
    assert(meeting.includes("18:00"), `见面文案异常: ${meeting}`);
    assert(confirm.includes("09:00"), `确认文案异常: ${confirm}`);
    assert(reveal.includes("公布"), `公布文案异常: ${reveal}`);
    console.log(`    报名文案: ${enroll}`);
    console.log(`    见面文案: ${meeting}`);
    console.log(`    公布文案: ${reveal}`);
  });

  await run("阶段判定与后端时段一致", () => {
    const p = tuesdaySchedule.buildSchedulePayload("2026-12-11");
    const mid = (scheduleUtil.toTimestamp(p.registration.start) + scheduleUtil.toTimestamp(p.registration.end)) / 2;
    assert(scheduleUtil.resolvePhase(p, new Date(mid)) === "enroll", "报名时段应为 enroll");
    const mid2 = (scheduleUtil.toTimestamp(p.meeting.start) + scheduleUtil.toTimestamp(p.meeting.end)) / 2;
    assert(scheduleUtil.resolvePhase(p, new Date(mid2)) === "meeting", "见面时段应为 meeting");
    const mid3 = (scheduleUtil.toTimestamp(p.confirm.start) + scheduleUtil.toTimestamp(p.confirm.end)) / 2;
    assert(scheduleUtil.resolvePhase(p, new Date(mid3)) === "results", "意向确认时段应为 results");
    console.log("    报名中点 → enroll，确认中点 → results，见面中点 → meeting");
  });

  await run("无效 weekKey 返回 null", () => {
    assert(tuesdaySchedule.buildSchedulePayload("") === null, "空 weekKey 应为 null");
    assert(tuesdaySchedule.buildSchedulePayload("abc") === null, "非法 weekKey 应为 null");
  });

  console.log(`\n结果: ${passed}/${passed + failed} 通过`);
  if (failed > 0) process.exit(1);
}

main();
