/**
 * 煤球派对 · 本地手动测试工具（开发者工具专用）
 *
 * ⚠️ 安全边界（务必保持）：
 * 1. 本模块所有能力默认**关闭**。关闭时，`matching.js` 的代码路径与改造前逐字节一致。
 * 2. 入口守卫：`isDevPanelEnabled()` 同时要求
 *    - 配置开关 `FRIDAY_MATCH_DEV_PANEL` 为 true
 *    - 运行环境是「开发者工具」或「develop/trial 体验版」
 *    - API 指向本地（不是 https://heimq.cn）
 *    三者同时满足才允许出现「测试面板」。任一不满足 → 面板入口消失，功能等同没开。
 * 3. 本模块只调用**已存在的后台管理接口**与**会员公开接口**，
 *    不新增任何生产接口，不改变任何生产数据写入路径。
 * 4. 切换期次时间前必须先备份（backupPeriod），测完 restore 还原，
 *    避免把正式排期改坏。
 *
 * 配套脚本：scripts/friday-match-devkit.mjs（命令行版，可无小程序直接跑）
 */

/** 本地联调 API 根（与 config.js 的 DEV_BASE 一致） */
const LOCAL_API_MARKERS = ["127.0.0.1", "localhost", "192.168."];

/** 开发者工具面板的 Storage key（存开关状态，便于临时开关而不改代码） */
const DEV_PANEL_STORAGE_KEY = "coal_friday_match_dev_panel";

/** 账号列表缓存 key */
const DEV_ACCOUNTS_STORAGE_KEY = "coal_friday_match_dev_accounts";

/** 当前测试期次（默认 2026-12-11，与本地库当前 activeWeekKey 一致） */
const DEFAULT_TEST_WEEK_KEY = "2026-12-11";

/**
 * 见面时段尾巴长度（小时）。
 * 后台规定「见面时段结束即锁死该期」，测试期要留够返工时间。
 */
const MEETING_TAIL_HOURS = 12;

/** 一小时的毫秒数 */
const HOUR_MS = 3600 * 1000;

/**
 * 可切换的四个阶段。
 * 每个阶段给出一个「让现在落在该时段内」的时间窗生成器。
 */
const PHASES = [
  { key: "enroll", label: "报名中", desc: "可报名 / 可取消 / 可开自动报名" },
  { key: "compute", label: "匹配中", desc: "系统算匹配，页面显示等待" },
  { key: "results", label: "结果公布", desc: "可查看配对结果、意向确认" },
  { key: "meeting", label: "见面时段", desc: "可进入现场页" }
];

/* ------------------------------------------------------------------ */
/* 环境守卫                                                             */
/* ------------------------------------------------------------------ */

function readStorage(key) {
  try {
    return wx.getStorageSync(key);
  } catch (e) {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    wx.setStorageSync(key, value);
  } catch (e) {}
}

function removeStorage(key) {
  try {
    wx.removeStorageSync(key);
  } catch (e) {}
}

/** 是否运行在微信开发者工具 */
function isDevtools() {
  try {
    if (typeof wx === "undefined") return false;
    if (typeof wx.getDeviceInfo === "function") {
      const info = wx.getDeviceInfo();
      if (info && info.platform === "devtools") return true;
    }
    if (typeof wx.getSystemInfoSync === "function") {
      const info = wx.getSystemInfoSync();
      if (info && info.platform === "devtools") return true;
    }
  } catch (e) {}
  return false;
}

/** 是否是 develop/trial（体验版）运行环境 */
function isDevEnvVersion() {
  try {
    if (typeof wx === "undefined") return false;
    const info = wx.getAccountInfoSync();
    const env = info && info.miniProgram && info.miniProgram.envVersion;
    return env === "develop" || env === "trial";
  } catch (e) {
    return false;
  }
}

/** 当前 API 根地址 */
function getApiBase() {
  try {
    return require("./config").getApiBase();
  } catch (e) {
    return "";
  }
}

/** 当前 API 是否指向本地 */
function isLocalApi() {
  const base = String(getApiBase() || "").toLowerCase();
  if (!base) return false;
  if (base.includes("heimq.cn")) return false;
  return LOCAL_API_MARKERS.some((m) => base.includes(m));
}

/**
 * 开发面板总开关。
 *
 * 条件全部满足才为 true：
 * - config.FRIDAY_MATCH_DEV_PANEL === true
 * - 开发者工具 或 develop/trial
 * - API 指向本地
 */
function isDevPanelEnabled() {
  let config;
  try {
    config = require("./config");
  } catch (e) {
    return false;
  }
  if (!config || config.FRIDAY_MATCH_DEV_PANEL !== true) return false;
  if (!isDevtools() && !isDevEnvVersion()) return false;
  if (!isLocalApi()) return false;
  return true;
}

/** 面板内的运行时开关（可在开发者工具里临时开关，不必改代码） */
function isRuntimePanelOn() {
  if (!isDevPanelEnabled()) return false;
  const v = readStorage(DEV_PANEL_STORAGE_KEY);
  return v !== false && v !== "false" && v !== 0 && v !== "0";
}

function setRuntimePanelOn(on) {
  if (!isDevPanelEnabled()) return false;
  if (on) writeStorage(DEV_PANEL_STORAGE_KEY, true);
  else removeStorage(DEV_PANEL_STORAGE_KEY);
  return true;
}

/* ------------------------------------------------------------------ */
/* 期次时间窗生成                                                       */
/* ------------------------------------------------------------------ */

/** 北京时间 'YYYY-MM-DD HH:mm'（输入为 Date，内部按 UTC+8 换算） */
function beijingStamp(date) {
  const bj = new Date(date.getTime() + 8 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, "0");
  return (
    bj.getUTCFullYear() +
    "-" +
    p(bj.getUTCMonth() + 1) +
    "-" +
    p(bj.getUTCDate()) +
    " " +
    p(bj.getUTCHours()) +
    ":" +
    p(bj.getUTCMinutes())
  );
}

/**
 * 取当前北京时间的「今天 00:00」，返回 Date（UTC 基准） */
function todayBeijingMidnight(now) {
  const t = now || new Date();
  const bj = new Date(t.getTime() + 8 * 3600 * 1000);
  return new Date(
    Date.UTC(bj.getUTCFullYear(), bj.getUTCMonth(), bj.getUTCDate())
  );
}

/**
 * 解析 'YYYY-MM-DD' → 该北京日期 00:00 的 Date。
 */
function parseWeekKeyDate(weekKey) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(weekKey || "").trim());
  if (!m) return null;
  return new Date(
    Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - 8 * 3600 * 1000
  );
}

/** 'YYYY-MM-DD HH:mm'（北京时间）→ 毫秒 */
function parseChinaMs(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(
    String(text || "").trim()
  );
  if (!m) return NaN;
  return (
    Date.UTC(
      Number(m[1]),
      Number(m[2]) - 1,
      Number(m[3]),
      Number(m[4]),
      Number(m[5])
    ) -
    8 * HOUR_MS
  );
}

/**
 * 为指定阶段生成一组「现在正好落在该阶段」的时间窗。
 *
 * ── 关键约束 ──
 * 1. **现在必须落在目标阶段**，且不能同时落在其它阶段
 *    （后台 resolvePhase 的判定顺序是 结果 → 见面 → 报名 → 匹配）。
 * 2. **期次标识（weekKey = 该期见面日）必须落在「报名开始日 ~ 见面结束日」之间**。
 *    后台 normalizeDateToPeriod() 就是按这个日期区间归一 weekKey 的，
 *    脱离这个区间会把 weekKey 归一到**别的期次**去，小程序和后台立刻对不上。
 *    → 所以「见面」段始终保留在期次原本的见面日（options.meetingEnd），
 *      只把「报名 / 匹配 / 确认」三段挪到「现在」附近。
 *
 * 例如期次 2026-12-11（见面 12/11 18:00–20:00），现在 12/06 18:20，phase='results'：
 *   报名   12/06 16:08 → 17:08
 *   匹配   12/06 17:08 → 18:08
 *   确认   12/06 18:08 → 19:08   ← 现在落在这里
 *   见面   12/11 18:00 → 20:00   ← 保持在期次原见面日（保证 weekKey 归一正确）
 *
 * @param {string} phase enroll|compute|results|meeting
 * @param {Date} [now]
 * @param {object} [options] { meetingEnd } 期次原本的见面结束时间（必传，用于锚定）
 * @returns {{enrollStart,enrollEnd,matchStart,matchEnd,confirmStart,confirmEnd,meetingStart,meetingEnd}}
 */
function buildPhaseWindows(phase, now, options) {
  const opts = options || {};
  const t = now || new Date();
  const order = ["enroll", "compute", "results", "meeting"];
  // 非法阶段一律回退到第一个阶段（不能把 out[phase] 写成未知 key，
  // 否则 out.enroll 等会变成 undefined）
  const rawIdx = order.indexOf(phase);
  const idx = rawIdx >= 0 ? rawIdx : 0;
  const HOUR = HOUR_MS;
  const SPAN = 1; // 每段 1 小时
  const PAD = 0.5; // 目标段前后各留 30 分钟，保证 now 落在中间

  const nowMs = t.getTime();

  // 见面段终点：优先用期次原本的见面结束时间（保证 weekKey 归一正确）
  let meetingEndMs = parseChinaMs(opts.meetingEnd);
  if (!Number.isFinite(meetingEndMs) || meetingEndMs <= nowMs) {
    // 原本的见面时段已经过去 → 退到「现在 + 12 小时」，留出返工时间
    meetingEndMs = nowMs + MEETING_TAIL_HOURS * HOUR;
  }

  // 先按「现在」排布四段的相对位置（目标段包住 now）
  const out = {};
  const target = {
    start: new Date(nowMs - PAD * HOUR),
    end: new Date(nowMs + PAD * HOUR)
  };
  const before = order.slice(0, idx);
  const after = order.slice(idx + 1);

  before.forEach((k, i) => {
    const s = new Date(target.start.getTime() - (before.length - i) * SPAN * HOUR);
    out[k] = { start: s, end: new Date(s.getTime() + SPAN * HOUR) };
  });
  out[order[idx]] = target;
  after.forEach((k, i) => {
    const s = new Date(target.end.getTime() + i * SPAN * HOUR);
    out[k] = { start: s, end: new Date(s.getTime() + SPAN * HOUR) };
  });

  // 见面段（最后一段）：起点 = 上一段结束，终点 = 期次原本的见面结束
  const meet = out.meeting;
  const prevEnd = out.results.end.getTime();
  meet.start = new Date(Math.max(prevEnd, meet.start.getTime()));
  meet.end = new Date(meetingEndMs);
  if (meet.end.getTime() <= meet.start.getTime()) {
    meet.end = new Date(meet.start.getTime() + HOUR);
  }

  return {
    enrollStart: beijingStamp(out.enroll.start),
    enrollEnd: beijingStamp(out.enroll.end),
    matchStart: beijingStamp(out.compute.start),
    matchEnd: beijingStamp(out.compute.end),
    confirmStart: beijingStamp(out.results.start),
    confirmEnd: beijingStamp(out.results.end),
    meetingStart: beijingStamp(out.meeting.start),
    meetingEnd: beijingStamp(out.meeting.end)
  };
}

/* ------------------------------------------------------------------ */
/* 账号列表（本地缓存）                                                 */
/* ------------------------------------------------------------------ */

function loadDevAccounts() {
  const raw = readStorage(DEV_ACCOUNTS_STORAGE_KEY);
  if (!raw) return [];
  const list = typeof raw === "string" ? JSON.parse(raw || "[]") : raw;
  return Array.isArray(list) ? list : [];
}

function saveDevAccounts(list) {
  writeStorage(DEV_ACCOUNTS_STORAGE_KEY, Array.isArray(list) ? list : []);
}

function addDevAccount(phone, name) {
  const p = String(phone || "").replace(/\D/g, "");
  if (!/^1\d{10}$/.test(p)) return { ok: false, error: "手机号格式不正确" };
  const list = loadDevAccounts();
  if (list.some((a) => a.phone === p)) {
    return { ok: false, error: "该账号已在列表中" };
  }
  list.unshift({ phone: p, name: String(name || "").trim() || p.slice(-4) });
  saveDevAccounts(list);
  return { ok: true, accounts: list };
}

function removeDevAccount(phone) {
  const p = String(phone || "").replace(/\D/g, "");
  saveDevAccounts(loadDevAccounts().filter((a) => a.phone !== p));
  return loadDevAccounts();
}

module.exports = {
  DEV_PANEL_STORAGE_KEY,
  DEV_ACCOUNTS_STORAGE_KEY,
  DEFAULT_TEST_WEEK_KEY,
  MEETING_TAIL_HOURS,
  PHASES,
  isDevtools,
  isDevEnvVersion,
  isLocalApi,
  isDevPanelEnabled,
  isRuntimePanelOn,
  setRuntimePanelOn,
  buildPhaseWindows,
  beijingStamp,
  parseChinaMs,
  loadDevAccounts,
  saveDevAccounts,
  addDevAccount,
  removeDevAccount
};
