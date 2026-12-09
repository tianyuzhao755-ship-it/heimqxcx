/**
 * 煤球聊天历史 — 按会员/手机号独立存储，供小程序加载与后台时间轴展示
 */
const db = require('./db');
const persona = require('./coal-ai-persona');

const WELCOME =
  '嗨，我是小煤球 🖤 随便聊——今天的心情、最近在忙什么、想认识什么样的人… 聊得越多，我越懂你~';

async function resolveMemberId(memberId, phone) {
  let id = memberId ? String(memberId).trim() : '';
  if (id) {
    try {
      const member = await db.findMemberById(id);
      if (member?.memberId) return member.memberId;
    } catch (_) {}
    id = '';
  }
  const p = phone ? String(phone).trim() : '';
  if (!p) return '';
  const member = await db.findMemberByPhone(p);
  return member ? member.memberId : '';
}

async function getHistory(opts = {}) {
  const memberId = await resolveMemberId(opts.memberId, opts.phone);
  const phone = opts.phone ? String(opts.phone).trim() : '';
  const limit = opts.limit || 80;
  let since = opts.since != null ? new Date(opts.since) : null;
  if (!since && !opts.allPeriods) {
    const coalUsageLimits = require('./coal-usage-limits');
    since = coalUsageLimits.getFortunePeriodStart();
  }

  const rows = await db.listCoalChatMessages({
    memberId: memberId || undefined,
    phone: phone || undefined,
    limit,
    since: since && !Number.isNaN(since.getTime()) ? since : undefined,
  });

  return {
    ok: true,
    memberId: memberId || null,
    phone,
    messages: rows.map((m) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      createdAt: m.createdAt,
    })),
    welcome: WELCOME,
  };
}

function toClientMessages(rows) {
  return (rows || []).map((m) => ({
    id: String(m.id),
    role: m.role === 'user' ? 'user' : 'coal',
    content: m.content,
    createdAt: m.createdAt,
  }));
}

function toApiHistoryFromRows(rows) {
  return (rows || [])
    .filter((m) => String(m.content || '').trim())
    .map((m) => ({
      role: m.role === 'user' ? 'user' : 'assistant',
      content: String(m.content).trim(),
    }));
}

async function appendTurn(opts = {}) {
  const {
    memberId: rawMemberId,
    phone: rawPhone,
    userMessage,
    assistantMessage,
    sessionId,
  } = opts || {};

  const userText = String(userMessage || '').trim();
  const assistantText = String(assistantMessage || '').trim();
  if (!userText || !assistantText) {
    return { error: 'userMessage and assistantMessage required' };
  }

  const phone = rawPhone ? String(rawPhone).trim() : '';
  const memberId = await resolveMemberId(rawMemberId, phone);
  if (!memberId && !phone) {
    return { error: 'memberId or phone required' };
  }

  await db.insertCoalChatMessage({
    memberId: memberId || null,
    phone,
    role: 'user',
    content: userText,
  });
  const assistantRow = await db.insertCoalChatMessage({
    memberId: memberId || null,
    phone,
    role: 'assistant',
    content: assistantText,
  });

  const historyRows = await db.listCoalChatMessages({
    memberId: memberId || undefined,
    phone: phone || undefined,
    limit: 40,
  });

  return {
    ok: true,
    memberId: memberId || null,
    phone,
    sessionId: sessionId || null,
    assistantMessageId: assistantRow && assistantRow.id,
    historyForExtract: toApiHistoryFromRows(historyRows).map((m) => ({
      role: m.role === 'user' ? 'user' : 'coal',
      content: m.content,
    })),
  };
}

async function getApiHistory(memberId, phone, limit = 8) {
  const lim = Math.min(16, Math.max(4, parseInt(limit, 10) || 8));
  const rows = await db.listCoalChatMessages({
    memberId: memberId || undefined,
    phone: phone || undefined,
    limit: lim * 2,
  });
  return persona.trimHistory(toApiHistoryFromRows(rows));
}

module.exports = {
  WELCOME,
  resolveMemberId,
  getHistory,
  appendTurn,
  getApiHistory,
  toClientMessages,
  toApiHistoryFromRows,
};
