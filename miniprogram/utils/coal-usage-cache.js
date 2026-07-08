const CACHE_PREFIX = "coal_fortune_v1_";
const PROMPT_USED_PREFIX = "coal_chat_prompt_used_v1_";
const CHAT_HISTORY_PREFIX = "coal_chat_history_v1_";
const FORTUNE_TZ = "Asia/Shanghai";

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

/** 煤球小屋周期是否已开启（每日 9:00 后） */
function isFortunePeriodUnlocked(now = new Date()) {
  return getChinaHour(now) >= 9;
}

function identityKey(memberId, phone) {
  return String(memberId || phone || "anon").trim();
}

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

module.exports = {
  getFortuneDayKey,
  getChinaHour,
  isFortunePeriodUnlocked,
  saveTodayFortune,
  loadTodayFortune,
  markChatPromptUsed,
  isChatPromptUsed,
  saveTodayChatHistory,
  loadTodayChatHistory
};
