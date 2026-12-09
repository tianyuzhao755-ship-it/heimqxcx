/**
 * 周五专场周期时间同步（小程序侧）— 严格业务逻辑测试
 * 运行：node scripts/test-tuesday-schedule-sync.mjs
 *
 * 覆盖：
 * - utils/tuesday-schedule.js 的解析 / 文案 / 阶段判定
 * - utils/tuesday-match.js 在后台自定义时间下的阶段与文案
 * - 后台未自定义时的内置周历回退
 *
 * 说明：仓库根 package.json 是 "type": "module"，
 * 而 miniprogram/ 下是 CommonJS，因此这里用迷你 CJS 加载器读取。
 */
import { createRequire } from "module";
import Module from "module";
import path from "path";
import { fileURLToPath } from "url";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MINI_ROOT = path.resolve(__dirname, "..", "miniprogram");

/** 迷你 CJS 加载器：绕过 "type": "module" 的限制 */
const cache = new Map();
function miniRequire(request, fromDir) {
  if (!request.startsWith(".")) return require(request);
  const target = path.resolve(fromDir, request);
  const file = [target, `${target}.js`, path.join(target, "index.js")].find(
    (p) => {
      try {
        return require("fs").statSync(p).isFile();
      } catch {
        return false;
      }
    }
  );
  if (!file) return require(request);
  if (cache.has(file)) return cache.get(file).exports;

  const mod = new Module(file, null);
  mod.filename = file;
  mod.paths = Module._nodeModulePaths(path.dirname(file));
  const dir = path.dirname(file);
  mod.require = (req) => miniRequire(req, dir);
  cache.set(file, mod);
  const src = require("fs").readFileSync(file, "utf8");
  mod._compile(src, file);
  return mod.exports;
}

const scheduleUtil = miniRequire("./utils/tuesday-schedule.js", MINI_ROOT);
const tuesdayMatch = miniRequire("./utils/tuesday-match.js", MINI_ROOT);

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

/** 后台自定义时间样例：报名 → 匹配 → 结果 → 见面 */
const CUSTOM_SCHEDULE = {
  weekKey: "2026-12-11",
  custom: true,
  registration: { start: "2026/12/04 14:05", end: "2026/12/04 14:09" },
  compute: { start: "2026/12/04 14:10", end: "2026/12/04 14:19" },
  results: { start: "2026/12/04 14:19", end: "2026/12/04 14:23" },
  meeting: { start: "2026/12/04 14:23", end: "2026/12/04 14:35" }
};

/** 构造带 schedule 的接口响应 */
function makeData(overrides = {}) {
  return Object.assign(
    {
      ok: true,
      weekKey: "2026-12-11",
      weekLabel: "12月11日（周五）",
      enrolled: false,
      phase: "results",
      schedule: CUSTOM_SCHEDULE,
      scheduleCustom: true
    },
    overrides
  );
}

console.log("周五专场周期时间同步测试");

await run("解析后台时间字符串", () => {
  const p = scheduleUtil.parseDateTime("2026-12-04 14:05");
  assert(p && p.y === 2026 && p.m === 12 && p.d === 4, "年月日解析");
  assert(p.hh === 14 && p.mm === 5, "时分解析");
  assert(p.wd === "周五", `星期解析: ${p && p.wd}`);
});

await run("时间戳按北京时间解析", () => {
  const ts = scheduleUtil.toTimestamp("2026-12-04 14:05");
  const d = new Date(ts);
  // UTC 06:05 == 北京时间 14:05
  assert(d.getUTCHours() === 6 && d.getUTCMinutes() === 5, `UTC 偏移错误: ${d.toISOString()}`);
});

await run("报名窗口文案来自后台配置", () => {
  const text = scheduleUtil.getEnrollWindowText({ schedule: CUSTOM_SCHEDULE });
  assert(text.includes("12/04") && text.includes("14:05"), `报名文案: ${text}`);
  assert(text.includes("14:09"), `报名结束时间缺失: ${text}`);
});

await run("见面时间文案来自后台配置", () => {
  const text = scheduleUtil.getMeetingText({ schedule: CUSTOM_SCHEDULE });
  assert(text.includes("14:23") && text.includes("14:35"), `见面文案: ${text}`);
});

await run("结果公布文案来自后台配置", () => {
  const text = scheduleUtil.getResultsRevealText({ schedule: CUSTOM_SCHEDULE });
  assert(text.includes("14:19") && text.includes("公布"), `公布文案: ${text}`);
});

await run("阶段判定：报名时段", () => {
  const phase = scheduleUtil.resolvePhase(
    { schedule: CUSTOM_SCHEDULE },
    new Date(scheduleUtil.toTimestamp("2026-12-04 14:07"))
  );
  assert(phase === "enroll", `应为 enroll，实际 ${phase}`);
});

await run("阶段判定：匹配时段", () => {
  const phase = scheduleUtil.resolvePhase(
    { schedule: CUSTOM_SCHEDULE },
    new Date(scheduleUtil.toTimestamp("2026-12-04 14:15"))
  );
  assert(phase === "compute", `应为 compute，实际 ${phase}`);
});

await run("阶段判定：结果时段", () => {
  const phase = scheduleUtil.resolvePhase(
    { schedule: CUSTOM_SCHEDULE },
    new Date(scheduleUtil.toTimestamp("2026-12-04 14:21"))
  );
  assert(phase === "results", `应为 results，实际 ${phase}`);
});

await run("阶段判定：见面时段", () => {
  const phase = scheduleUtil.resolvePhase(
    { schedule: CUSTOM_SCHEDULE },
    new Date(scheduleUtil.toTimestamp("2026-12-04 14:30"))
  );
  assert(phase === "meeting", `应为 meeting，实际 ${phase}`);
});

await run("阶段判定：间隙期", () => {
  const phase = scheduleUtil.resolvePhase(
    { schedule: CUSTOM_SCHEDULE },
    new Date(scheduleUtil.toTimestamp("2026-12-04 15:00"))
  );
  assert(phase === "idle", `应为 idle，实际 ${phase}`);
});

await run("tuesday-match 阶段优先采用后台自定义时间", () => {
  const data = makeData();
  const now = new Date(scheduleUtil.toTimestamp("2026-12-04 14:30"));
  const phase = tuesdayMatch.resolveDisplayPhase(data, now);
  assert(phase === "meeting", `应为 meeting，实际 ${phase}`);
});

await run("tuesday-match 报名文案使用后台时间", () => {
  const data = makeData();
  const text = tuesdayMatch.resolveEnrollWindowText(data);
  assert(text.includes("14:05"), `报名文案未使用后台时间: ${text}`);
});

await run("tuesday-match 见面文案使用后台时间", () => {
  const data = makeData();
  const text = tuesdayMatch.resolveMeetingText(data);
  assert(text.includes("14:23") && text.includes("14:35"), `见面文案未使用后台时间: ${text}`);
});

await run("tuesday-match 结果公布文案使用后台时间", () => {
  const data = makeData();
  const text = tuesdayMatch.resolveResultsRevealText(data);
  assert(text.includes("14:19"), `公布文案未使用后台时间: ${text}`);
});

await run("tuesday-match 规则文案整体走后台时间", () => {
  const data = makeData();
  const lines = tuesdayMatch.getMatchRuleLines(data);
  assert(lines[0].includes("14:10") && lines[0].includes("14:19"), `匹配行: ${lines[0]}`);
  assert(lines[1].includes("14:19"), `结果行: ${lines[1]}`);
  assert(lines[2].includes("14:23"), `见面行: ${lines[2]}`);
  assert(lines[3].includes("14:05"), `报名行: ${lines[3]}`);
});

await run("tuesday-match 报名阶段提示使用后台时间", () => {
  const data = makeData({ phase: "enroll", enrolled: true, previewPhase: "enroll" });
  const hint = tuesdayMatch.phaseEnrollHint(data);
  assert(hint.includes("14:05"), `报名提示未使用后台时间: ${hint}`);
  assert(hint.includes("14:19"), `报名提示缺少公布时间: ${hint}`);
});

await run("未自定义时回退内置周历", () => {
  scheduleUtil.clearCache();
  const data = { ok: true, weekKey: "2026-12-11", phase: "results" };
  const text = tuesdayMatch.resolveEnrollWindowText(data);
  assert(text.includes("21:00") && text.includes("22:00"), `回退报名文案异常: ${text}`);
});

await run("周期进度按后台报名开始→见面结束推进", () => {
  const ratio = tuesdayMatch.computeCycleProgress(
    "2026-12-11",
    "meeting",
    new Date(scheduleUtil.toTimestamp("2026-12-04 14:29")),
    CUSTOM_SCHEDULE
  );
  // 14:05 → 14:35 共 30 分钟，14:29 为 24/30 = 0.8
  assert(ratio > 0.75 && ratio < 0.85, `进度应约 0.8，实际 ${ratio}`);
});

await run("接口快照可被吸收进本地缓存", () => {
  scheduleUtil.clearCache();
  const data = makeData();
  const adopted = scheduleUtil.adoptFromResponse(data);
  assert(adopted && adopted.schedule, "未吸收快照");
  const cached = scheduleUtil.getCached();
  assert(cached && cached.weekKey === "2026-12-11", "缓存周次错误");
  assert(cached.custom === true, "缓存 custom 标记错误");
  scheduleUtil.clearCache();
});

// ── 回归：公布文案无限递归（曾让整个煤球派对页面白屏） ────────────────
await run("公布文案不会无限递归（无后台自定义时间）", () => {
  scheduleUtil.clearCache();
  // 线上真实返回体：后端未下发 schedule 字段
  const live = {
    ok: true,
    status: "not_enrolled",
    weekKey: "2026-12-11",
    weekLabel: "12月11日（周五）",
    memberId: "MQ_TEST",
    enrolled: false,
    autoEnroll: false,
    phase: "registration",
    canEnroll: true,
    canManageEnrollment: true,
    manualCancelThisWeek: false,
    message: "报名开放中",
  };
  // resolveResultsRevealText ↔ formatResultsRevealLabel 曾互相调用 → 爆栈
  const text = tuesdayMatch.resolveResultsRevealText(live);
  assert(typeof text === "string" && text.length > 0, "公布文案为空");
  assert(text.includes("公布"), `公布文案异常: ${text}`);
  // 页面渲染主路径也必须不爆栈
  const state = tuesdayMatch.buildPageState(live);
  assert(state && state.view, "buildPageState 失败");
  const actions = tuesdayMatch.resolveEnrollActions(live, state, {});
  assert(actions.showAutoSwitch === true, "自动报名开关应可见");
});

await run("公布文案不会无限递归（有后台自定义时间）", () => {
  const data = makeData();
  const text = tuesdayMatch.resolveResultsRevealText(data);
  assert(text.includes("14:19"), `公布文案未使用后台时间: ${text}`);
  const label = tuesdayMatch.formatResultsRevealLabel(data);
  assert(label === text, "formatResultsRevealLabel 与 resolveResultsRevealText 不一致");
});

console.log(`\n结果: ${passed}/${passed + failed} 通过`);
if (failed > 0) {
  process.exit(1);
}
