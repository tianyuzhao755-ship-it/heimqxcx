/**
 * 煤球小屋 — 用量查询（聊天已取消每日次数上限；运势仍为每日 1 次）
 * 聊天：按自然日 0:00（Asia/Shanghai）统计 used，仅作展示，不再拦截
 * 运势：每日 9:00 刷新，9:00 前仍算上一周期
 */
const db = require('./db');
const chatHistory = require('./coal-chat-history');

/** 0 / 负数 = 不限制聊天次数 */
const CHAT_DAILY_LIMIT = 0;
const FORTUNE_DAILY_LIMIT = 1;
const UNLIMITED_CHAT = Number.MAX_SAFE_INTEGER;
const TZ = 'Asia/Shanghai';

function getChinaDayStart(now = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = fmt.formatToParts(now);
  const y = parts.find((p) => p.type === 'year').value;
  const m = parts.find((p) => p.type === 'month').value;
  const d = parts.find((p) => p.type === 'day').value;
  return new Date(`${y}-${m}-${d}T00:00:00+08:00`);
}

function getChinaDayKey(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(now);
}

function getChinaDateParts(now = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = fmt.formatToParts(now);
  return {
    y: parts.find((p) => p.type === 'year').value,
    m: parts.find((p) => p.type === 'month').value,
    d: parts.find((p) => p.type === 'day').value,
  };
}

function getChinaHour(now = new Date()) {
  return parseInt(
    new Intl.DateTimeFormat('en-US', {
      timeZone: TZ,
      hour: 'numeric',
      hour12: false,
    }).format(now),
    10
  );
}

function shiftChinaDateParts(y, m, d, deltaDays) {
  const anchor = new Date(`${y}-${m}-${d}T12:00:00+08:00`);
  anchor.setUTCDate(anchor.getUTCDate() + deltaDays);
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = fmt.formatToParts(anchor);
  return {
    y: parts.find((p) => p.type === 'year').value,
    m: parts.find((p) => p.type === 'month').value,
    d: parts.find((p) => p.type === 'day').value,
  };
}

/** 煤球小屋周期日键：聊天与运势共用，每日 9:00 刷新 */
function getFortuneDayKey(now = new Date()) {
  const { y, m, d } = getChinaDateParts(now);
  const hour = getChinaHour(now);
  const base = hour < 9 ? shiftChinaDateParts(y, m, d, -1) : { y, m, d };
  return `${base.y}-${base.m}-${base.d}`;
}

function getFortunePeriodStart(now = new Date()) {
  const key = getFortuneDayKey(now);
  const [y, m, d] = key.split('-');
  return new Date(`${y}-${m}-${d}T09:00:00+08:00`);
}

async function resolveIdentity(memberId, phone) {
  const phoneNorm = phone ? String(phone).trim() : '';
  const memberIdNorm = await chatHistory.resolveMemberId(memberId, phoneNorm);
  return {
    memberId: memberIdNorm || '',
    phone: phoneNorm,
    hasIdentity: !!(memberIdNorm || phoneNorm),
  };
}

async function getChatQuota(opts = {}) {
  const identity = await resolveIdentity(opts.memberId, opts.phone);
  // 与小程序本地扣次、chat_turn 经验日上限同一时钟：自然日 0:00
  const dayKey = getChinaDayKey();
  const periodStart = getChinaDayStart();
  if (!identity.hasIdentity) {
    return {
      ok: true,
      limit: 0,
      used: 0,
      remaining: UNLIMITED_CHAT,
      allowed: false,
      unlimited: true,
      dayKey,
      needsIdentity: true,
    };
  }
  const used = await db.countCoalChatUserMessagesSince({
    memberId: identity.memberId || undefined,
    phone: identity.phone || undefined,
    since: periodStart,
  });
  // 聊天不再设每日上限；used 仅供统计展示
  return {
    ok: true,
    limit: 0,
    used,
    remaining: UNLIMITED_CHAT,
    allowed: true,
    unlimited: true,
    dayKey,
    needsIdentity: false,
  };
}

async function assertChatAllowed(opts = {}) {
  const quota = await getChatQuota(opts);
  if (quota.needsIdentity) {
    return {
      ...quota,
      ok: false,
      error: 'IDENTITY_REQUIRED',
      message: '请先完成手机号授权后再和煤球聊天',
    };
  }
  // 已取消 CHAT_DAILY_LIMIT 拦截
  return { ok: true, ...quota };
}

function mapFortunePayload(row) {
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    luckRate: row.luckRate,
    description: row.description,
    suggestion: row.suggestion,
    mood: row.mood,
    createdAt: row.createdAt,
  };
}

async function getTodayFortune(opts = {}) {
  const identity = await resolveIdentity(opts.memberId, opts.phone);
  const dayKey = getFortuneDayKey();
  const periodStart = getFortunePeriodStart();
  if (!identity.hasIdentity) {
    return {
      ok: true,
      drawn: false,
      allowed: false,
      dayKey,
      periodStart: periodStart.toISOString(),
      needsIdentity: true,
      fortune: null,
    };
  }
  const row = await db.getFortuneLogSince({
    memberId: identity.memberId || undefined,
    phone: identity.phone || undefined,
    since: periodStart,
  });
  if (!row) {
    return {
      ok: true,
      drawn: false,
      allowed: true,
      dayKey,
      needsIdentity: false,
      fortune: null,
    };
  }
  return {
    ok: true,
    drawn: true,
    allowed: false,
    alreadyDrawn: true,
    dayKey,
    needsIdentity: false,
    fortune: mapFortunePayload(row),
  };
}

async function assertFortuneAllowed(opts = {}) {
  const today = await getTodayFortune(opts);
  if (today.needsIdentity) {
    return {
      ...today,
      ok: false,
      error: 'IDENTITY_REQUIRED',
      message: '请先完成手机号授权后再占卜',
    };
  }
  if (today.drawn) {
    return {
      ...today,
      ok: false,
      error: 'FORTUNE_ALREADY_DRAWN',
      message: '今日已占卜，明日早上9点再来吧',
      alreadyDrawn: true,
    };
  }
  return { ok: true, ...today };
}

async function getChatPromptStatus(opts = {}) {
  const identity = await resolveIdentity(opts.memberId, opts.phone);
  const dayKey = getFortuneDayKey();
  if (!identity.hasIdentity) {
    return {
      ok: true,
      used: false,
      dayKey,
      needsIdentity: true,
      allowed: true,
    };
  }
  const usage = await db.getChatPromptUsage({
    memberId: identity.memberId || undefined,
    phone: identity.phone || undefined,
    dayKey,
  });
  return {
    ok: true,
    used: !!usage,
    dayKey,
    needsIdentity: false,
    allowed: !usage,
    usedAt: usage?.usedAt || null,
  };
}

async function getUsageSummary(opts = {}) {
  const [chat, fortune, chatPrompt] = await Promise.all([
    getChatQuota(opts),
    getTodayFortune(opts),
    getChatPromptStatus(opts),
  ]);
  return {
    ok: true,
    dayKey: chat.dayKey || fortune.dayKey,
    fortuneDayKey: fortune.dayKey,
    chat,
    fortune,
    chatPrompt,
  };
}

module.exports = {
  CHAT_DAILY_LIMIT,
  FORTUNE_DAILY_LIMIT,
  getChinaDayStart,
  getChinaDayKey,
  getFortuneDayKey,
  getFortunePeriodStart,
  getChatQuota,
  assertChatAllowed,
  getTodayFortune,
  assertFortuneAllowed,
  getUsageSummary,
  getChatPromptStatus,
  mapFortunePayload,
};
