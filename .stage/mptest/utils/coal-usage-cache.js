const CACHE_PREFIX = "coal_fortune_v1_";
const PROMPT_USED_PREFIX = "coal_chat_prompt_used_v1_";
const CHAT_HISTORY_PREFIX = "coal_chat_history_v1_";
const CHAT_USAGE_PREFIX = "coal_chat_usage_v1_";
const FORTUNE_TZ = "Asia/Shanghai";
const DEFAULT_CHAT_DAILY_LIMIT = 8;

function getChinaHour(now = new Date()) {
  return parseInt(
    new Intl.DateTimeFormat("en-US", {
      timeZone: FORTUNE_TZ,
      hour: "numeric",
      hour12: false
    }).format(now),
    10
  );
}

/** 煤球小屋周期是否已开启（每日 9:00 后，运势用） */
function isFortunePeriodUnlocked(now = new Date()) {
  return getChinaHour(now) >= 9;
}

/** 日历日键（Asia/Shanghai），每日 0:00 切换 */
function getCalendarDayKey(now = new Date()) {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: FORTUNE_TZ,
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(now);
  } catch (e) {
    // 部分基础库无 Intl 时回退：UTC+8 日历日
    const shifted = new Date(now.getTime() + 8 * 3600 * 1000);
    return shifted.toISOString().slice(0, 10);
  }
}

function identityKey(memberId, phone) {
  return String(memberId || phone || "anon").trim();
}

/** 煤球小屋周期日键：聊天与运势共用，每日 9:00 刷新 */
function getFortuneDayKey(now = new Date()) {
  const dateFmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: FORTUNE_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  });
  const hour = parseInt(
    new Intl.DateTimeFormat("en-US", {
      timeZone: FORTUNE_TZ,
      hour: "numeric",
      hour12: false
    }).format(now),
    10
  );
  const parts = dateFmt.formatToParts(now);
  let y = parts.find((p) => p.type === "year").value;
  let m = parts.find((p) => p.type === "month").value;
  let d = parts.find((p) => p.type === "day").value;
  if (hour < 9) {
    const anchor = new Date(`${y}-${m}-${d}T12:00:00+08:00`);
    anchor.setUTCDate(anchor.getUTCDate() - 1);
    const prev = dateFmt.formatToParts(anchor);
    y = prev.find((p) => p.type === "year").value;
    m = prev.find((p) => p.type === "month").value;
    d = prev.find((p) => p.type === "day").value;
  }
  return `${y}-${m}-${d}`;
}

function saveTodayFortune(memberId, phone, dayKey, fortune) {
  if (!fortune || !dayKey) return;
  try {
    wx.setStorageSync(`${CACHE_PREFIX}${identityKey(memberId, phone)}`, {
      dayKey,
      fortune,
      savedAt: Date.now()
    });
  } catch (e) {}
}

function loadTodayFortune(memberId, phone, dayKey) {
  const currentKey = dayKey || getFortuneDayKey();
  if (!currentKey) return null;
  try {
    const raw = wx.getStorageSync(`${CACHE_PREFIX}${identityKey(memberId, phone)}`);
    if (!raw || raw.dayKey !== currentKey || !raw.fortune) return null;
    return raw.fortune;
  } catch (e) {
    return null;
  }
}

function markChatPromptUsed(memberId, phone, dayKey) {
  const key = dayKey || getFortuneDayKey();
  if (!key) return;
  try {
    wx.setStorageSync(`${PROMPT_USED_PREFIX}${identityKey(memberId, phone)}`, {
      dayKey: key,
      usedAt: Date.now()
    });
  } catch (e) {}
}

function isChatPromptUsed(memberId, phone, dayKey) {
  const currentKey = dayKey || getFortuneDayKey();
  if (!currentKey) return false;
  try {
    const raw = wx.getStorageSync(`${PROMPT_USED_PREFIX}${identityKey(memberId, phone)}`);
    return !!(raw && raw.dayKey === currentKey);
  } catch (e) {
    return false;
  }
}

function saveTodayChatHistory(memberId, phone, dayKey, messages) {
  const key = dayKey || getFortuneDayKey();
  if (!key || !Array.isArray(messages)) return;
  try {
    wx.setStorageSync(`${CHAT_HISTORY_PREFIX}${identityKey(memberId, phone)}`, {
      dayKey: key,
      messages: messages.slice(-80),
      savedAt: Date.now()
    });
  } catch (e) {}
}

function loadTodayChatHistory(memberId, phone, dayKey) {
  const currentKey = dayKey || getFortuneDayKey();
  if (!currentKey) return null;
  try {
    const raw = wx.getStorageSync(`${CHAT_HISTORY_PREFIX}${identityKey(memberId, phone)}`);
    if (!raw || raw.dayKey !== currentKey || !Array.isArray(raw.messages)) return null;
    return raw.messages;
  } catch (e) {
    return null;
  }
}

function readChatUsageRaw(memberId, phone) {
  try {
    return wx.getStorageSync(`${CHAT_USAGE_PREFIX}${identityKey(memberId, phone)}`) || null;
  } catch (e) {
    return null;
  }
}

/** 本地聊天次数：按日历日，每晚 0:00 自动清零（不与服务端对账） */
function getChatUsage(memberId, phone, limit = DEFAULT_CHAT_DAILY_LIMIT) {
  const dayKey = getCalendarDayKey();
  const raw = readChatUsageRaw(memberId, phone);
  const used = raw && raw.dayKey === dayKey ? Math.max(0, parseInt(raw.used, 10) || 0) : 0;
  const safeLimit = Math.max(1, parseInt(limit, 10) || DEFAULT_CHAT_DAILY_LIMIT);
  const remaining = Math.max(0, safeLimit - used);
  return {
    dayKey,
    limit: safeLimit,
    used,
    remaining,
    limitReached: remaining <= 0
  };
}

function setChatUsage(memberId, phone, used, dayKey) {
  const key = dayKey || getCalendarDayKey();
  try {
    wx.setStorageSync(`${CHAT_USAGE_PREFIX}${identityKey(memberId, phone)}`, {
      dayKey: key,
      used: Math.max(0, parseInt(used, 10) || 0),
      savedAt: Date.now()
    });
  } catch (e) {}
}

function consumeChatUsage(memberId, phone, limit = DEFAULT_CHAT_DAILY_LIMIT) {
  const current = getChatUsage(memberId, phone, limit);
  if (current.limitReached) return current;
  const nextUsed = current.used + 1;
  setChatUsage(memberId, phone, nextUsed, current.dayKey);
  return getChatUsage(memberId, phone, limit);
}

/** 重置今日本地聊天次数 */
function resetChatUsage(memberId, phone, limit = DEFAULT_CHAT_DAILY_LIMIT) {
  const dayKey = getCalendarDayKey();
  setChatUsage(memberId, phone, 0, dayKey);
  return getChatUsage(memberId, phone, limit);
}

module.exports = {
  getFortuneDayKey,
  getCalendarDayKey,
  getChinaHour,
  isFortunePeriodUnlocked,
  saveTodayFortune,
  loadTodayFortune,
  markChatPromptUsed,
  isChatPromptUsed,
  saveTodayChatHistory,
  loadTodayChatHistory,
  getChatUsage,
  setChatUsage,
  consumeChatUsage,
  resetChatUsage,
  DEFAULT_CHAT_DAILY_LIMIT
};
