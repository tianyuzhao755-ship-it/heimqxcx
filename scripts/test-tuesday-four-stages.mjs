/**
 * 周五专场四段时间（报名 → 匹配 → 意向确认 → 见面）+ weekKey 口径统一
 * 运行：node scripts/test-tuesday-four-stages.mjs
 *
 * 覆盖：
 * 1. 后端 tuesday-week-key.js：weekKey 统一归一到「周五锚点」
 * 2. 小程序 tuesday-schedule.js：四段文案 + 阶段判定（含 confirm 段）
 * 3. 小程序 tuesday-match.js：weekKey 不再被改写成周二（关键回归）
 * 4. 内置周历兜底与后端 getWeekSchedule 严格一致
 */
import { createRequire } from "module";
import Module from "module";
import path from "path";
import { fileURLToPath } from "url";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MINI_ROOT = path.resolve(__dirname, "..", "miniprogram");
const BACKEND_DIR = process.env.BACKEND_DIR || "D:\\dp开发\\心动互选匹配\\backend";

/** 迷你 CJS 加载器：绕过仓库根 "type": "module" 的限制 */
const cache = new Map();
function miniRequire(request, fromDir) {
  if (!request.startsWith(".")) return require(request);
  const target = path.resolve(fromDir, request);
  const file = [target, `${target}.js`, path.join(target, "index.js")].find((p) => {
    try {
      return require("fs").statSync(p).isFile();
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
  mod._compile(require("fs").readFileSync(file, "utf8"), file);
  return mod.exports;
}

const scheduleUtil = miniRequire("./utils/tuesday-schedule.js", MINI_ROOT);
const tuesdayMatch = miniRequire("./utils/tuesday-match.js", MINI_ROOT);
const weekKeyUtil = require(path.join(BACKEND_DIR, "tuesday-week-key.js"));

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

/**
 * 后台真实配置（slots 模式）：
 *   报名   = 周五 21:00 → 周一 22:00
 *   匹配   = 周一 23:00 → 周二 08:00
 *   意向确认 = 周二 09:00 → 周三 09:00
 *   见面   = 周五 18:00 → 周五 20:00
 * 该期锚点 = 2026-12-11（周五）
 */
const FOUR_STAGE_SCHEDULE = {
  weekKey: "2026-12-11",
  custom: true,
  registration: { start: "2026/12/04 21:00", end: "2026/12/07 22:00" },
  compute: { start: "2026/12/07 23:00", end: "2026/12/08 08:00" },
  results: { start: "2026/12/08 09:00", end: "2026/12/09 09:00" },
  confirm: { start: "2026/12/08 09:00", end: "2026/12/09 09:00" },
  confirmUsed: true,
  meeting: { start: "2026/12/11 18:00", end: "2026/12/11 20:00" }
};

console.log("周五专场 · 四段时间 + weekKey 口径统一测试");

/* ============ 1. 后端 weekKey 归一化 ============ */

await run("weekKey 归一到周五锚点", () => {
  assert(weekKeyUtil.normalizeWeekKey("2026-12-11") === "2026-12-11", "周五应原样返回");
  assert(weekKeyUtil.normalizeWeekKey("2026-12-08") === "2026-12-11", "周二 → 本周五");
  assert(weekKeyUtil.normalizeWeekKey("2026-12-06") === "2026-12-11", "周日 → 本周五");
  assert(weekKeyUtil.normalizeWeekKey("2026-12-07") === "2026-12-11", "周一 → 本周五");
  assert(weekKeyUtil.normalizeWeekKey("2026-12-12") === "2026-12-18", "周六 → 下周五");
  assert(weekKeyUtil.normalizeWeekKey("2026-12-13") === "2026-12-18", "周日 → 下周五");
  assert(weekKeyUtil.normalizeWeekKey("") === "", "空值 → 空串");
  assert(weekKeyUtil.normalizeWeekKey("abc") === "", "非法值 → 空串");
});

await run("weekKey 归一化幂等", () => {
  const once = weekKeyUtil.normalizeWeekKey("2026-12-08");
  assert(weekKeyUtil.normalizeWeekKey(once) === once, "二次归一化应不变");
  const twice = weekKeyUtil.normalizeWeekKey("2026-12-12");
  assert(weekKeyUtil.normalizeWeekKey(twice) === twice, "跨周后二次归一化应不变");
});

await run("normalizeWeekKeyOr 回退到默认周", () => {
  assert(
    weekKeyUtil.normalizeWeekKeyOr("", "2026-12-11") === "2026-12-11",
    "空值应回退默认周"
  );
  assert(
    weekKeyUtil.normalizeWeekKeyOr("2026-12-08", "2026-12-11") === "2026-12-11",
    "周二应归一到本周五"
  );
});

/* ============ 2. 小程序四段文案 ============ */

await run("四段文案全部取自后台配置", () => {
  const src = { schedule: FOUR_STAGE_SCHEDULE };
  const enroll = scheduleUtil.getEnrollWindowText(src);
  const compute = scheduleUtil.getComputeWindowText(src);
  const confirm = scheduleUtil.getConfirmWindowText(src);
  const meeting = scheduleUtil.getMeetingText(src);

  assert(enroll.includes("21:00") && enroll.includes("22:00"), `报名文案: ${enroll}`);
  assert(compute.includes("23:00") && compute.includes("08:00"), `匹配文案: ${compute}`);
  assert(confirm.includes("09:00"), `意向确认文案: ${confirm}`);
  assert(meeting.includes("18:00") && meeting.includes("20:00"), `见面文案: ${meeting}`);
  console.log(`    报名 ${enroll}`);
  console.log(`    匹配 ${compute}`);
  console.log(`    确认 ${confirm}`);
  console.log(`    见面 ${meeting}`);
});

await run("意向确认优先取 confirm 段，缺失时回退 results", () => {
  const withConfirm = {
    schedule: Object.assign({}, FOUR_STAGE_SCHEDULE, {
      results: { start: "2026/12/08 09:00", end: "2026/12/09 09:00" }
    })
  };
  const onlyResults = {
    schedule: Object.assign({}, FOUR_STAGE_SCHEDULE, { confirm: undefined })
  };
  const a = scheduleUtil.getConfirmWindowText(withConfirm);
  const b = scheduleUtil.getConfirmWindowText(onlyResults);
  assert(a === b, "confirm 缺失时应回退 results");
  assert(a.includes("09:00"), `确认文案: ${a}`);
});

await run("意向确认截止时刻文案", () => {
  const text = scheduleUtil.getConfirmDeadlineText({ schedule: FOUR_STAGE_SCHEDULE });
  assert(text.includes("12/09") && text.includes("截止"), `截止文案: ${text}`);
  console.log(`    ${text}`);
});

/* ============ 3. 四段阶段判定 ============ */

await run("四段时段中点分别判为 enroll/compute/results/meeting", () => {
  const src = { schedule: FOUR_STAGE_SCHEDULE };
  const at = (key, edge) =>
    new Date(scheduleUtil.toTimestamp(FOUR_STAGE_SCHEDULE[key][edge]));

  assert(scheduleUtil.resolvePhase(src, at("registration", "start")) === "enroll", "报名起点");
  assert(scheduleUtil.resolvePhase(src, at("compute", "start")) === "compute", "匹配起点");
  assert(scheduleUtil.resolvePhase(src, at("results", "start")) === "results", "确认起点");
  assert(scheduleUtil.resolvePhase(src, at("meeting", "start")) === "meeting", "见面起点");
});

await run("时段之间的空隙判为 idle", () => {
  const src = { schedule: FOUR_STAGE_SCHEDULE };
  // 报名结束 22:00 → 匹配开始 23:00
  const gap = new Date(scheduleUtil.toTimestamp("2026/12/07 22:30"));
  assert(scheduleUtil.resolvePhase(src, gap) === "idle", "报名与匹配之间应为空隙");
  // 匹配结束 08:00 → 确认开始 09:00
  const gap2 = new Date(scheduleUtil.toTimestamp("2026/12/08 08:30"));
  assert(scheduleUtil.resolvePhase(src, gap2) === "idle", "匹配与确认之间应为空隙");
});

/* ============ 4. 小程序 weekKey 不再被改写（关键回归） ============ */

await run("小程序 normalizeMatchData 保留周五 weekKey", () => {
  const data = tuesdayMatch.normalizeMatchData({
    ok: true,
    weekKey: "2026-12-11",
    weekLabel: "12月11日（周五）",
    enrolled: false,
    phase: "enroll",
    schedule: FOUR_STAGE_SCHEDULE
  });
  assert(
    data.weekKey === "2026-12-11",
    `weekKey 被改写成了 ${data.weekKey}（应为 2026-12-11）`
  );
});

await run("小程序 weekKey 归一化与后端一致", () => {
  // 用内置周历推导，验证与后端 normalizeWeekKey 结果一致
  const cases = ["2026-12-08", "2026-12-11", "2026-12-12", "2026-12-06"];
  for (const c of cases) {
    const mini = tuesdayMatch.normalizeMatchData({
      ok: true,
      weekKey: c,
      enrolled: false,
      phase: "enroll"
    });
    assert(
      mini.weekKey === weekKeyUtil.normalizeWeekKey(c),
      `${c}: 小程序 ${mini.weekKey} ≠ 后端 ${weekKeyUtil.normalizeWeekKey(c)}`
    );
  }
});

await run("小程序回传的 weekKey 能命中后端库里的周五记录", () => {
  // 模拟：后端库里存 2026-12-11（周五），小程序拿到后回传
  const stored = "2026-12-11";
  const mini = tuesdayMatch.normalizeMatchData({
    ok: true,
    weekKey: stored,
    enrolled: true,
    phase: "results",
    schedule: FOUR_STAGE_SCHEDULE
  });
  // 后端归一化客户端回传值后应仍然命中库里那条
  const backendNormalized = weekKeyUtil.normalizeWeekKey(mini.weekKey);
  assert(
    backendNormalized === stored,
    `回传 ${mini.weekKey} → 后端归一化 ${backendNormalized}，与库中 ${stored} 不一致`
  );
});

/* ============ 5. 内置周历兜底与后端一致 ============ */

await run("内置周历兜底与后端 getWeekSchedule 一致", () => {
  const backendSchedule = require(path.join(BACKEND_DIR, "tuesday-match-schedule.js"));
  const wk = "2026-12-11";
  const built = backendSchedule.getWeekSchedule(wk);

  const bj = (ms) => {
    const d = new Date(ms + 8 * 60 * 60 * 1000);
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getUTCFullYear()}/${p(d.getUTCMonth() + 1)}/${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
  };

  // 小程序内置周历各阶段判定点（取自 getWeekPhaseAt）
  const cases = [
    ["报名", built.regStart, "enroll"],
    ["匹配", built.computeStart, "compute"],
    ["结果", built.resultsStart, "results"],
    ["见面", built.meetingStart, "meeting"]
  ];
  for (const [label, ms, expect] of cases) {
    const phase = tuesdayMatch.getWeekPhaseAt(wk, new Date(ms));
    assert(phase === expect, `${label} 起点应为 ${expect}，实际 ${phase}（${bj(ms)}）`);
  }
  console.log(`    报名 ${bj(built.regStart)} → ${bj(built.regEnd)}`);
  console.log(`    匹配 ${bj(built.computeStart)} → ${bj(built.computeEnd)}`);
  console.log(`    结果 ${bj(built.resultsStart)} → ${bj(built.resultsEnd)}`);
  console.log(`    见面 ${bj(built.meetingStart)} → ${bj(built.meetingEnd)}`);
});

await run("内置周历报名窗口文案与后端一致", () => {
  const backendSchedule = require(path.join(BACKEND_DIR, "tuesday-match-schedule.js"));
  const wk = "2026-12-11";
  const built = backendSchedule.getWeekSchedule(wk);
  const bj = (ms) => {
    const d = new Date(ms + 8 * 60 * 60 * 1000);
    const p = (n) => String(n).padStart(2, "0");
    return `${p(d.getUTCMonth() + 1)}/${p(d.getUTCDate())}`;
  };
  const text = tuesdayMatch.formatEnrollWindowLabel(wk);
  assert(
    text.includes(bj(built.regStart)) && text.includes(bj(built.regEnd)),
    `报名文案 ${text} 与后端 ${bj(built.regStart)}–${bj(built.regEnd)} 不一致`
  );
});

/* ============ 6. 阶段文案走后台时间 ============ */

await run("阶段文案全部使用后台四段时间", () => {
  const data = {
    ok: true,
    weekKey: "2026-12-11",
    enrolled: false,
    phase: "enroll",
    schedule: FOUR_STAGE_SCHEDULE,
    scheduleCustom: true
  };
  const lines = tuesdayMatch.getMatchRuleLines(data);
  assert(lines[0].includes("23:00"), `匹配行: ${lines[0]}`);
  assert(lines[1].includes("09:00"), `确认行: ${lines[1]}`);
  assert(lines[2].includes("18:00"), `见面行: ${lines[2]}`);
  assert(lines[3].includes("21:00"), `报名行: ${lines[3]}`);
  console.log(`    ${lines[0]}`);
  console.log(`    ${lines[1]}`);
  console.log(`    ${lines[2]}`);
  console.log(`    ${lines[3]}`);
});

await run("下期报名开放文案取后台报名起点", () => {
  const data = {
    ok: true,
    weekKey: "2026-12-11",
    enrolled: false,
    phase: "results",
    schedule: FOUR_STAGE_SCHEDULE,
    scheduleCustom: true
  };
  const text = tuesdayMatch.resolveNextEnrollOpenText(data);
  assert(text.includes("21:00"), `开放文案: ${text}`);
  console.log(`    ${text}`);
});

await run("无后台配置时不出现硬编码的旧时间文案", () => {
  const lines = tuesdayMatch.getMatchRuleLines({ ok: true, weekKey: "2026-12-11" });
  assert(!lines.some((l) => /周五 21:00 – 下周一 22:00/.test(l)), `仍含旧报名文案: ${lines[3]}`);
  assert(!lines.some((l) => /24h 处理/.test(l)), `仍含旧结果文案: ${lines[1]}`);
});

await run("未留座卡片使用下期时间而非本期见面日", () => {
  const nextSchedule = {
    registration: { start: "2026-12-11 21:00", end: "2026-12-14 22:00" },
    results: { start: "2026-12-15 09:00", end: "2026-12-16 09:00" }
  };
  const data = { ok: true, weekKey: "2026-12-11", phase: "results", enrolled: true,
    status: "unmatched", schedule: FOUR_STAGE_SCHEDULE, nextSchedule };
  const card = tuesdayMatch.buildUnmatchedCard(data);
  assert(card.lines[0].includes("12/11") && card.lines[0].includes("21:00"), card.lines[0]);
  assert(card.lines[1].includes("12/15") && card.lines[1].includes("09:00"), card.lines[1]);
  const fallback = tuesdayMatch.buildUnmatchedCard({ ...data, nextSchedule: null });
  assert(fallback.lines[0].includes("待公布") && fallback.lines[1].includes("待公布"), fallback.lines.join(" / "));
});

console.log(`\n结果: ${passed}/${passed + failed} 通过`);
if (failed > 0) process.exit(1);
