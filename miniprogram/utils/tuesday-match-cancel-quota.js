/**
 * 煤球派对 · 取消报名次数（仅小程序本地缓存）
 * 按北京时间自然日统计，每天最多 3 次。
 * 次数用尽后：不可再取消，且不可再报名（打断报名↔取消循环）。
 */
const session = require("./session");
const config = require("./config");

const STORAGE_KEY_PREFIX = "tuesday_match_cancel_logs_";
const DAILY_LIMIT = 3;
/** 取消次数用尽后，报名/取消相关按钮提示 */
const LIMIT_EXCEEDED_BTN_TEXT = "当天报名次数已超过限制";

function isCancelLimitDisabled() {
  return !!config.FRIDAY_MATCH_CANCEL_LIMIT_DISABLED;
}

function normalizePhone(phone) {
  return session.normalizePhone(phone || session.getPhone());
}

function storageKey(phone) {
  const p = normalizePhone(phone);
  return p ? STORAGE_KEY_PREFIX + p : "";
}

/** 北京时间 YYYY-MM-DD */
function getChinaDateKey(now) {
  now = now || new Date();
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(now);
  } catch (e) {
    const d = new Date(now.getTime() + 8 * 60 * 60 * 1000);
    return d.toISOString().slice(0, 10);
  }
}

function dayKeyOfIso(iso) {
  if (!iso) return "";
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return "";
  return getChinaDateKey(t);
}

function loadLogs(phone) {
  const key = storageKey(phone);
  if (!key) return [];
  try {
    const raw = wx.getStorageSync(key);
    if (!raw) return [];
    const list = typeof raw === "string" ? JSON.parse(raw) : raw;
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return [];
  }
}

function saveLogs(phone, logs) {
  const key = storageKey(phone);
  if (!key) return;
  try {
    wx.setStorageSync(key, (logs || []).slice(0, 60));
  } catch (e) {}
}

/** 统计今日取消次数（自然日，不按 weekKey 过滤） */
function countCancelledToday(phone, _weekKey, now) {
  const dayKey = getChinaDateKey(now);
  const logs = loadLogs(phone);
  let used = 0;
  for (let i = 0; i < logs.length; i++) {
    const row = logs[i];
    if (!row || row.outcome !== "cancelled") continue;
    const rowDay = row.dayKey || dayKeyOfIso(row.createdAt);
    if (rowDay !== dayKey) continue;
    used += 1;
  }
  return used;
}

/**
 * @returns {{ limit: number, used: number, remaining: number, dayKey: string, exhausted: boolean, disabled?: boolean }}
 */
function getQuota(phone, weekKey, now) {
  now = now || new Date();
  const dayKey = getChinaDateKey(now);
  if (isCancelLimitDisabled()) {
    return {
      limit: DAILY_LIMIT,
      used: 0,
      remaining: DAILY_LIMIT,
      dayKey,
      exhausted: false,
      disabled: true
    };
  }
  const used = Math.min(DAILY_LIMIT, countCancelledToday(phone, weekKey, now));
  const remaining = Math.max(0, DAILY_LIMIT - used);
  return {
    limit: DAILY_LIMIT,
    used,
    remaining,
    dayKey,
    exhausted: remaining <= 0
  };
}

/** 取消成功后写入一条本地日志 */
function recordCancel(phone, weekKey, now) {
  now = now || new Date();
  const p = normalizePhone(phone);
  if (!p) return getQuota(p, weekKey, now);
  const dayKey = getChinaDateKey(now);
  const logs = loadLogs(p);
  logs.unshift({
    weekKey: String(weekKey || "").slice(0, 10),
    outcome: "cancelled",
    applySource: "member",
    message: "会员退出本期配对",
    dayKey,
    createdAt: now.toISOString()
  });
  saveLogs(p, logs);
  return getQuota(p, weekKey, now);
}

function isExhausted(quotaOrRemaining) {
  if (isCancelLimitDisabled()) return false;
  if (quotaOrRemaining && typeof quotaOrRemaining === "object") {
    if (quotaOrRemaining.disabled) return false;
    if (quotaOrRemaining.exhausted != null) return !!quotaOrRemaining.exhausted;
    return Math.max(0, Number(quotaOrRemaining.remaining) || 0) <= 0;
  }
  return Math.max(0, Number(quotaOrRemaining) || 0) <= 0;
}

function hasDayRolled(prevDayKey, now) {
  const today = getChinaDateKey(now);
  if (!prevDayKey) return false;
  return String(prevDayKey).slice(0, 10) !== today;
}

module.exports = {
  DAILY_LIMIT,
  LIMIT_EXCEEDED_BTN_TEXT,
  isCancelLimitDisabled,
  getChinaDateKey,
  getQuota,
  recordCancel,
  countCancelledToday,
  isExhausted,
  hasDayRolled
};
