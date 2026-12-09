/**
 * 周五专场 · 周期时间（小程序侧）
 *
 * 职责：
 * - 拉取后台配置的「报名 → 匹配 → 结果 → 见面」四个时段并缓存
 * - 提供阶段判定（报名 / 计算 / 公布 / 见面 / 间隙）
 * - 提供各类时间文案（报名窗口、见面时间、结果公布时间…）
 *
 * 关键点：**一切时间以后台自定义为准**。
 * 后台未启用自定义时间时，后端返回内置周历规则（custom=false），
 * 小程序同样按后端返回的文案展示，不在前端另写一套时间。
 */

const WD_NAMES = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

/** 延迟加载 api（避免工具模块在非小程序环境初始化时触发 wx 依赖） */
function getApi() {
  return require("./api");
}

/** 缓存：{ weekKey, data, at } */
let _cache = null;
/** 缓存有效期（与后端 30s 自定义配置缓存对齐） */
const TTL_MS = 60 * 1000;

/* ---------------- 基础格式化 ---------------- */

/**
 * 解析后台时间字符串。
 * 兼容 'YYYY-MM-DD HH:mm' / 'YYYY/MM/DD HH:mm' / 'YYYY-MM-DDTHH:mm'。
 */
function parseDateTime(text) {
  const m = /^(\d{4})[-/](\d{2})[-/](\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(
    String(text || "").trim()
  );
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const hh = Number(m[4] || 0);
  const mm = Number(m[5] || 0);
  const wd = WD_NAMES[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()];
  return { y, m: mo, d, hh, mm, wd };
}

/** 'YYYY-MM-DD HH:mm' → 时间戳（按北京时间解析） */
function toTimestamp(text) {
  const p = parseDateTime(text);
  if (!p) return NaN;
  return Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm) - 8 * 60 * 60 * 1000;
}

/** 时段 → 「12/04 周五 18:00」 */
function formatPoint(text, opts = {}) {
  const p = parseDateTime(text);
  if (!p) return "";
  const time = `${String(p.hh).padStart(2, "0")}:${String(p.mm).padStart(2, "0")}`;
  const day = String(p.d).padStart(2, "0");
  if (opts.withWeekday === false) return `${p.m}/${day} ${time}`;
  return `${p.m}/${day} ${p.wd} ${time}`;
}

/** 时段 → 「12/04 周五 18:00 – 20:00」（结束只显示时间） */
function formatRange(startText, endText, opts = {}) {
  const s = parseDateTime(startText);
  const e = parseDateTime(endText);
  if (!s) return "";
  const sh = `${String(s.hh).padStart(2, "0")}:${String(s.mm).padStart(2, "0")}`;
  if (!e) return formatPoint(startText, opts);
  const eh = `${String(e.hh).padStart(2, "0")}:${String(e.mm).padStart(2, "0")}`;
  const sameDay = s.m === e.m && s.d === e.d;
  if (sameDay) {
    return `${formatPoint(startText, { withWeekday: opts.withWeekday })} – ${eh}`;
  }
  return `${formatPoint(startText, opts)} – ${formatPoint(endText, opts)}`;
}

/* ---------------- 缓存读写 ---------------- */

function getCached() {
  if (!_cache) return null;
  if (Date.now() - _cache.at > TTL_MS) return null;
  return _cache.data;
}

function setCached(weekKey, data) {
  _cache = { weekKey: String(weekKey || ""), data, at: Date.now() };
  return data;
}

/** 清空缓存（后台改时间后调用） */
function clearCache() {
  _cache = null;
}

/**
 * 拉取后台周期时间。
 * @param {string} weekKey
 * @returns {Promise<object|null>} 后端返回的 schedule 数据
 */
function fetchSchedule(weekKey) {
  const wk = String(weekKey || "").slice(0, 10);
  return getApi()
    .tuesdayMatchSchedule(wk)
    .then((data) => {
      if (!data || !data.ok) return null;
      return setCached(wk, data);
    })
    .catch(() => null);
}

/**
 * 从接口响应里吸收 schedule 快照（报名/结果接口都会带上）。
 * 这样即使页面没单独请求 schedule，也能立刻用上后台自定义时间。
 */
function adoptFromResponse(data) {
  if (!data) return null;
  const sch = pickSchedule(data);
  if (!sch) return null;
  const weekKey = String(data.weekKey || sch.weekKey || "").slice(0, 10);
  return setCached(weekKey, {
    ok: true,
    weekKey,
    custom: !!data.scheduleCustom || !!sch.custom,
    phase: data.phase || "",
    schedule: sch
  });
}

/**
 * 读取周期时间：优先用缓存，否则请求后端。
 */
function loadSchedule(weekKey) {
  const cached = getCached();
  if (cached && (!weekKey || cached.weekKey === String(weekKey).slice(0, 10))) {
    return Promise.resolve(cached);
  }
  return fetchSchedule(weekKey);
}

/* ---------------- 阶段判定 ---------------- */

/**
 * 取出「时段本体」。
 * 兼容两种形态：
 * - { schedule: { registration, compute, results, meeting } }（接口响应）
 * - { registration, compute, results, meeting }（时段本体）
 */
function pickSchedule(source) {
  if (!source) return null;
  if (source.registration || source.meeting) return source;
  if (source.schedule && (source.schedule.registration || source.schedule.meeting)) {
    return source.schedule;
  }
  return null;
}

/**
 * 取「意向确认」时段。
 * 后端同时给出 results（结果公布 / 确认窗口）与 confirm（确认时段别名），
 * 这里优先用 confirm，取不到则回退 results。
 */
function pickConfirm(sch) {
  if (!sch) return null;
  if (sch.confirm && (sch.confirm.start || sch.confirm.end)) return sch.confirm;
  if (sch.results && (sch.results.start || sch.results.end)) return sch.results;
  return null;
}

/**
 * 判断当前处于哪个阶段。
 *
 * 严格按后台配置的先后顺序判定：
 *   报名 → 匹配 → 意向确认（结果公布）→ 见面
 * 某段没配时间就跳过该段，最终落在空隙期（idle）。
 *
 * @param {object} schedule 后端 schedule 响应
 * @param {Date} now
 * @returns {"enroll"|"compute"|"results"|"meeting"|"idle"}
 */
function resolvePhase(schedule, now) {
  const sch = pickSchedule(schedule);
  if (!sch) return "idle";
  const t = (now || new Date()).getTime();

  const confirm = pickConfirm(sch);
  const resultsStart = toTimestamp(confirm && confirm.start);
  const resultsEnd = toTimestamp(confirm && confirm.end);
  const meetingStart = toTimestamp(sch.meeting && sch.meeting.start);
  const meetingEnd = toTimestamp(sch.meeting && sch.meeting.end);
  const regStart = toTimestamp(sch.registration && sch.registration.start);
  const regEnd = toTimestamp(sch.registration && sch.registration.end);
  const computeStart = toTimestamp(sch.compute && sch.compute.start);
  const computeEnd = toTimestamp(sch.compute && sch.compute.end);

  if (Number.isFinite(resultsStart) && t >= resultsStart && t < resultsEnd) return "results";
  if (Number.isFinite(meetingStart) && t >= meetingStart && t < meetingEnd) return "meeting";
  if (Number.isFinite(regStart) && t >= regStart && t < regEnd) return "enroll";
  if (Number.isFinite(computeStart) && t >= computeStart && t < computeEnd) return "compute";
  return "idle";
}

/* ---------------- 文案 ---------------- */

/** 报名窗口文案 */
function getEnrollWindowText(schedule) {
  const sch = pickSchedule(schedule);
  if (!sch || !sch.registration) return "";
  return formatRange(sch.registration.start, sch.registration.end);
}

/** 匹配（计算）窗口文案 */
function getComputeWindowText(schedule) {
  const sch = pickSchedule(schedule);
  if (!sch || !sch.compute) return "";
  return formatRange(sch.compute.start, sch.compute.end);
}

/** 结果公布 / 意向确认窗口文案 */
function getResultsWindowText(schedule) {
  const sch = pickSchedule(schedule);
  const confirm = pickConfirm(sch);
  if (!confirm) return "";
  return formatRange(confirm.start, confirm.end);
}

/** 意向确认（双方确认留座）窗口文案 */
function getConfirmWindowText(schedule) {
  return getResultsWindowText(schedule);
}

/** 见面时间文案 */
function getMeetingText(schedule) {
  const sch = pickSchedule(schedule);
  if (!sch || !sch.meeting) return "";
  return formatRange(sch.meeting.start, sch.meeting.end);
}

/** 结果公布时刻文案：「12/04 周五 09:00 公布」 */
function getResultsRevealText(schedule) {
  const sch = pickSchedule(schedule);
  const confirm = pickConfirm(sch);
  if (!confirm) return "";
  const p = parseDateTime(confirm.start);
  if (!p) return "";
  return `${p.m}/${String(p.d).padStart(2, "0")} ${p.wd} ${String(p.hh).padStart(2, "0")}:${String(p.mm).padStart(2, "0")} 公布`;
}

/** 意向确认截止时刻文案：「12/05 周三 09:00 截止」 */
function getConfirmDeadlineText(schedule) {
  const sch = pickSchedule(schedule);
  const confirm = pickConfirm(sch);
  if (!confirm) return "";
  const p = parseDateTime(confirm.end);
  if (!p) return "";
  return `${p.m}/${String(p.d).padStart(2, "0")} ${p.wd} ${String(p.hh).padStart(2, "0")}:${String(p.mm).padStart(2, "0")} 截止`;
}

/** 报名截止倒计时文案 */
function getEnrollCountdownText(schedule, now) {
  const sch = pickSchedule(schedule);
  if (!sch || !sch.registration) return "";
  const end = toTimestamp(sch.registration.end);
  if (!Number.isFinite(end)) return "";
  const diff = end - (now || new Date()).getTime();
  if (diff <= 0) return "报名已截止";
  const minutes = Math.floor(diff / 60000);
  const days = Math.floor(minutes / (60 * 24));
  const hours = Math.floor((minutes % (60 * 24)) / 60);
  const mins = minutes % 60;
  if (days > 0) return `距报名截止 ${days} 天 ${hours} 小时`;
  if (hours > 0) return `距报名截止 ${hours} 小时 ${mins} 分钟`;
  return `距报名截止 ${mins} 分钟`;
}

/**
 * 汇总一份「时间速览」，供页面直接绑定。
 * @param {object} schedule 后端 schedule 响应
 */
function buildScheduleSummary(schedule) {
  const sch = pickSchedule(schedule);
  return {
    custom: !!(schedule && schedule.custom),
    enrollWindow: getEnrollWindowText(schedule),
    computeWindow: getComputeWindowText(schedule),
    resultsWindow: getResultsWindowText(schedule),
    confirmWindow: getConfirmWindowText(schedule),
    confirmDeadline: getConfirmDeadlineText(schedule),
    meetingText: getMeetingText(schedule),
    resultsReveal: getResultsRevealText(schedule),
    hasSchedule: !!sch
  };
}

module.exports = {
  parseDateTime,
  toTimestamp,
  formatPoint,
  formatRange,
  getCached,
  setCached,
  clearCache,
  fetchSchedule,
  adoptFromResponse,
  loadSchedule,
  resolvePhase,
  getEnrollWindowText,
  getComputeWindowText,
  getResultsWindowText,
  getConfirmWindowText,
  getConfirmDeadlineText,
  getMeetingText,
  getResultsRevealText,
  getEnrollCountdownText,
  buildScheduleSummary
};
