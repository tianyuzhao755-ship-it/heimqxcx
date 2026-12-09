/**
 * 端到端验证：后端 schedule 接口 → 小程序 utils → 文案
 * 运行：node scripts/verify-schedule-e2e.mjs
 */
import { createRequire } from "module";
import Module from "module";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MINI_ROOT = path.resolve(__dirname, "..", "miniprogram");

const cache = new Map();
function miniRequire(request, fromDir) {
  if (!request.startsWith(".")) return require(request);
  const target = path.resolve(fromDir, request);
  const file = [target, `${target}.js`, path.join(target, "index.js")].find((p) => {
    try {
      return fs.statSync(p).isFile();
    } catch {
      return false;
    }
  });
  if (!file) return require(request);
  if (cache.has(file)) return cache.get(file).exports;
  const mod = new Module(file, null);
  mod.filename = file;
  mod.paths = Module._nodeModulePaths(path.dirname(file));
  const dir = path.dirname(file);
  mod.require = (req) => miniRequire(req, dir);
  cache.set(file, mod);
  mod._compile(fs.readFileSync(file, "utf8"), file);
  return mod.exports;
}

const scheduleUtil = miniRequire("./utils/tuesday-schedule.js", MINI_ROOT);
const tuesdayMatch = miniRequire("./utils/tuesday-match.js", MINI_ROOT);

const API = process.env.API_BASE || "http://127.0.0.1:8080";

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

console.log("后台自定义周期时间 → 小程序文案 端到端验证");
console.log(`API: ${API}`);

/** 后台时间 '2026/12/04 14:05' → '14:05'（只比时刻，避免日期格式差异） */
function pick(s) {
  const m = String(s).match(/(\d{2}:\d{2})/);
  return m ? m[1] : "";
}

await run("GET /api/tuesday-match/schedule 返回四段时间", async () => {
  const res = await fetch(`${API}/api/tuesday-match/schedule?weekKey=2026-12-11`);
  const data = await res.json();
  assert(data.ok === true, `接口未成功: ${JSON.stringify(data).slice(0, 200)}`);
  const sch = data.schedule;
  assert(sch && sch.registration && sch.compute && sch.results && sch.meeting, "四段时间不完整");
  assert(sch.confirm && sch.confirm.start && sch.confirm.end, "意向确认时段缺失");
  console.log(`    报名 ${sch.registration.start} → ${sch.registration.end}`);
  console.log(`    匹配 ${sch.compute.start} → ${sch.compute.end}`);
  console.log(`    确认 ${sch.confirm.start} → ${sch.confirm.end}`);
  console.log(`    见面 ${sch.meeting.start} → ${sch.meeting.end}`);
});

await run("小程序文案与后台时间完全一致", async () => {
  const data = await (await fetch(`${API}/api/tuesday-match/schedule?weekKey=2026-12-11`)).json();
  const enroll = scheduleUtil.getEnrollWindowText(data);
  const meeting = scheduleUtil.getMeetingText(data);
  const confirm = scheduleUtil.getConfirmWindowText(data);
  const reveal = scheduleUtil.getResultsRevealText(data);
  const sch = data.schedule;

  assert(enroll.includes(pick(sch.registration.start)), `报名文案未含后台时间: ${enroll}`);
  assert(meeting.includes(pick(sch.meeting.start)), `见面文案未含后台时间: ${meeting}`);
  assert(confirm.includes(pick(sch.confirm.start)), `确认文案未含后台时间: ${confirm}`);
  assert(reveal.includes(pick(sch.confirm.start)), `公布文案未含后台时间: ${reveal}`);
  console.log(`    报名文案: ${enroll}`);
  console.log(`    见面文案: ${meeting}`);
  console.log(`    确认文案: ${confirm}`);
  console.log(`    公布文案: ${reveal}`);
});

await run("报名/结果接口附带 schedule 快照", async () => {
  const res = await fetch(`${API}/api/tuesday-match/result?phone=13900000519`);
  const data = await res.json();
  if (data.error) {
    console.log(`    跳过（${data.error}）`);
    return;
  }
  assert(data.schedule && data.schedule.registration, "结果接口未带 schedule");
  assert(data.scheduleCustom === true, "scheduleCustom 标记缺失");
  console.log(`    weekKey=${data.weekKey} phase=${data.phase} custom=${data.scheduleCustom}`);
});

await run("阶段判定与后台时间一致", async () => {
  const data = await (await fetch(`${API}/api/tuesday-match/schedule?weekKey=2026-12-11`)).json();
  const sch = data.schedule;
  const mid = (scheduleUtil.toTimestamp(sch.registration.start) + scheduleUtil.toTimestamp(sch.registration.end)) / 2;
  const phase = scheduleUtil.resolvePhase(data, new Date(mid));
  assert(phase === "enroll", `报名时段中点应为 enroll，实际 ${phase}`);

  const mid2 = (scheduleUtil.toTimestamp(sch.meeting.start) + scheduleUtil.toTimestamp(sch.meeting.end)) / 2;
  const phase2 = scheduleUtil.resolvePhase(data, new Date(mid2));
  assert(phase2 === "meeting", `见面时段中点应为 meeting，实际 ${phase2}`);

  const mid3 = (scheduleUtil.toTimestamp(sch.confirm.start) + scheduleUtil.toTimestamp(sch.confirm.end)) / 2;
  const phase3 = scheduleUtil.resolvePhase(data, new Date(mid3));
  assert(phase3 === "results", `意向确认时段中点应为 results，实际 ${phase3}`);
  console.log(`    报名中点 → ${phase}，确认中点 → ${phase3}，见面中点 → ${phase2}`);
});

await run("tuesday-match 阶段/文案消费后台快照", async () => {
  const data = await (await fetch(`${API}/api/tuesday-match/schedule?weekKey=2026-12-11`)).json();
  const sch = data.schedule;
  const mid = (scheduleUtil.toTimestamp(sch.registration.start) + scheduleUtil.toTimestamp(sch.registration.end)) / 2;
  const payload = { ok: true, weekKey: "2026-12-11", phase: "results", schedule: sch };
  const phase = tuesdayMatch.resolveDisplayPhase(payload, new Date(mid));
  assert(phase === "enroll", `应为 enroll，实际 ${phase}`);
  const hint = tuesdayMatch.phaseEnrollHint(
    Object.assign({}, payload, { previewPhase: "enroll" })
  );
  console.log(`    报名提示: ${hint}`);
  assert(hint.includes(pick(sch.registration.start)), `提示未含后台报名时间: ${hint}`);
});

await run("weekKey 归一化：周二 / 周五指向同一期", async () => {
  const a = await (await fetch(`${API}/api/tuesday-match/schedule?weekKey=2026-12-11`)).json();
  const b = await (await fetch(`${API}/api/tuesday-match/schedule?weekKey=2026-12-08`)).json();
  assert(a.weekKey === b.weekKey, `归一化结果不一致: ${a.weekKey} vs ${b.weekKey}`);
  assert(a.schedule.registration.start === b.schedule.registration.start, "归一化后时段不一致");
  console.log(`    2026-12-11 与 2026-12-08 均归一到 ${a.weekKey}`);
});

console.log(`\n结果: ${passed}/${passed + failed} 通过`);
if (failed > 0) process.exit(1);
