/**
 * 煤球成长 — 服务端 XP 发放与等级持久化（coal_app_users）
 */
const db = require('./db');
const coalAppUsers = require('./coal-app-users');
const coalUsageLimits = require('./coal-usage-limits');

const XP_PER_LEVEL = 100;

const EVENTS = {
  cabin_chat: { xp: 8, dailyCap: 64 },
  chat_turn: { xp: 8, dailyCap: 64 }, // 生产别名，与项目4一致
  activity_join: { xp: 15, onceRef: true },
  activity_create: { xp: 25, onceRef: true },
  activity_checkin: { xp: 12, onceRef: true },
  tuesday_enroll: { xp: 20, onceRef: true },
  tuesday_matched: { xp: 30, onceRef: true },
};

const LEVEL_TITLES = [
  { min: 1, max: 1, title: '刚出生的小煤团', short: '小煤团', emoji: '🌱' },
  { min: 2, max: 2, title: '会打滚的煤球', short: '打滚中', emoji: '🐾' },
  { min: 3, max: 3, title: '暖呼呼团子', short: '暖团子', emoji: '🔥' },
  { min: 4, max: 4, title: '人间小太阳', short: '小太阳', emoji: '☀️' },
  { min: 5, max: 99, title: '煤球星球长', short: '星球长', emoji: '👑' },
];

function normalizeLevel(level) {
  const n = parseInt(level, 10);
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

function normalizeXp(xp) {
  const n = parseInt(xp, 10);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(n, XP_PER_LEVEL - 1);
}

function getLevelTitle(level) {
  const lv = normalizeLevel(level);
  const row = LEVEL_TITLES.find((item) => lv >= item.min && lv <= item.max);
  return row ? `${row.title} ${row.emoji}` : `${LEVEL_TITLES[0].title} ${LEVEL_TITLES[0].emoji}`;
}

function getLevelTitleShort(level) {
  const lv = normalizeLevel(level);
  const row = LEVEL_TITLES.find((item) => lv >= item.min && lv <= item.max);
  return row ? row.short : '小煤团';
}

function getLevelTier(level) {
  const lv = normalizeLevel(level);
  if (lv >= 5) return 5;
  if (lv >= 4) return 4;
  if (lv >= 3) return 3;
  if (lv >= 2) return 2;
  return 1;
}

function applyXpDelta(level, xp, gained) {
  let coalLevel = normalizeLevel(level);
  let coalXp = normalizeXp(xp) + Math.max(0, parseInt(gained, 10) || 0);
  let leveledUp = 0;
  while (coalXp >= XP_PER_LEVEL) {
    coalXp -= XP_PER_LEVEL;
    coalLevel += 1;
    leveledUp += 1;
  }
  return { coalLevel, coalXp, leveledUp };
}

function formatStatus(row) {
  const coalLevel = normalizeLevel(row?.coal_level ?? row?.coalLevel ?? 1);
  const coalXp = normalizeXp(row?.coal_xp ?? row?.coalXp ?? 0);
  return {
    ok: true,
    coalLevel,
    coalXp,
    xpPerLevel: XP_PER_LEVEL,
    levelTitle: getLevelTitle(coalLevel),
    levelTitleShort: getLevelTitleShort(coalLevel),
    levelTier: getLevelTier(coalLevel),
    xpToNext: XP_PER_LEVEL - coalXp,
  };
}

async function resolveIdentity(memberId, phone) {
  const phoneNorm = coalAppUsers.normalizePhone(phone);
  let memberIdNorm = memberId ? String(memberId).trim() : '';
  if (memberIdNorm) {
    try {
      const member = await db.findMemberById(memberIdNorm);
      if (!member?.memberId) memberIdNorm = '';
    } catch (_) {
      memberIdNorm = '';
    }
  }
  if (!memberIdNorm && phoneNorm) {
    const member = await db.findMemberByPhone(phoneNorm);
    memberIdNorm = member?.memberId || '';
  }
  return { memberId: memberIdNorm, phone: phoneNorm };
}

async function ensureCoalUser(identity, memberHint) {
  const { memberId, phone } = identity;
  if (!memberId && !phone) return null;

  let row = null;
  if (memberId) {
    row = await db.findCoalAppUserRow({ memberId });
  }
  if (!row && phone) {
    row = await db.findCoalAppUserRow({ phone });
  }

  if (!row && phone) {
    let name = '嘿！煤球君';
    if (memberHint?.profile?.name) name = memberHint.profile.name;
    else if (memberId) {
      const member = await db.findMemberById(memberId);
      if (member?.profile?.name) name = member.profile.name;
    }
    row = await coalAppUsers.upsertUser({ phone, name, memberId: memberId || undefined });
  }

  // Only link when memberId exists in members (avoid FK 500 on stale session ids)
  if (row && memberId && !row.member_id) {
    try {
      const member = memberHint?.memberId === memberId
        ? memberHint
        : await db.findMemberById(memberId);
      if (member?.memberId) {
        await db.linkCoalAppUserMember(row.id, memberId);
        row = (await db.findCoalAppUserRow({ memberId })) || row;
      }
    } catch (err) {
      console.warn('[coal-growth] link member_id skipped:', err.message || err);
    }
  }
  return row;
}

async function getStatus(opts = {}) {
  const identity = await resolveIdentity(opts.memberId, opts.phone);
  if (!identity.memberId && !identity.phone) {
    return formatStatus({ coal_level: 1, coal_xp: 0 });
  }
  const member = identity.memberId
    ? await db.findMemberById(identity.memberId)
    : identity.phone
      ? await db.findMemberByPhone(identity.phone)
      : null;
  const row = await ensureCoalUser(identity, member);
  if (!row) return formatStatus({ coal_level: 1, coal_xp: 0 });
  return formatStatus(row);
}

async function award(opts = {}) {
  const eventType = String(opts.eventType || '').trim();
  const rule = EVENTS[eventType];
  if (!rule) {
    return { ok: false, skipped: true, reason: 'unknown_event' };
  }

  const identity = await resolveIdentity(opts.memberId, opts.phone);
  if (!identity.memberId && !identity.phone) {
    return { ok: false, skipped: true, reason: 'no_identity' };
  }

  const refId = String(opts.refId || opts.ref || '').trim() || 'default';
  const member = identity.memberId
    ? await db.findMemberById(identity.memberId)
    : identity.phone
      ? await db.findMemberByPhone(identity.phone)
      : null;
  const userRow = await ensureCoalUser(identity, member);
  if (!userRow) {
    return { ok: false, skipped: true, reason: 'no_user' };
  }

  const memberId = identity.memberId || userRow.member_id || '';
  const phone = identity.phone || userRow.phone || '';

  if (rule.onceRef) {
    const exists = await db.findCoalXpLog({ memberId, phone, eventType, refId });
    if (exists) {
      return {
        ok: true,
        skipped: true,
        alreadyAwarded: true,
        ...formatStatus(userRow),
      };
    }
  }

  let xpGain = rule.xp;
  if (rule.dailyCap) {
    const since = (eventType === 'cabin_chat' || eventType === 'chat_turn')
      ? coalUsageLimits.getChinaDayStart()
      : coalUsageLimits.getFortunePeriodStart();
    const earned = await db.sumCoalXpSince({ memberId, phone, eventType, since });
    if (earned >= rule.dailyCap) {
      return {
        ok: true,
        skipped: true,
        capReached: true,
        ...formatStatus(userRow),
      };
    }
    xpGain = Math.min(rule.xp, rule.dailyCap - earned);
  }
  if (xpGain <= 0) {
    return { ok: true, skipped: true, capReached: true, ...formatStatus(userRow) };
  }

  const before = formatStatus(userRow);
  const after = applyXpDelta(before.coalLevel, before.coalXp, xpGain);

  await db.insertCoalXpLog({
    memberId,
    phone,
    eventType,
    refId,
    xp: xpGain,
  });
  await db.updateCoalAppUserGrowth(userRow.id, after.coalLevel, after.coalXp);

  return {
    ok: true,
    xpGained: xpGain,
    leveledUp: after.leveledUp,
    ...formatStatus({ coal_level: after.coalLevel, coal_xp: after.coalXp }),
  };
}

function toTotalXp(level, xp) {
  return (normalizeLevel(level) - 1) * XP_PER_LEVEL + normalizeXp(xp);
}

/**
 * 客户端本地发经验后同步绝对值（只升不降）
 */
async function syncFromClient(opts = {}) {
  const identity = await resolveIdentity(opts.memberId, opts.phone);
  if (!identity.memberId && !identity.phone) {
    return { ok: false, skipped: true, reason: 'no_identity' };
  }

  const clientLevel = normalizeLevel(opts.coalLevel != null ? opts.coalLevel : opts.level);
  const clientXp = normalizeXp(opts.coalXp != null ? opts.coalXp : opts.xp);
  const clientTotal = toTotalXp(clientLevel, clientXp);

  const member = identity.memberId
    ? await db.findMemberById(identity.memberId)
    : identity.phone
      ? await db.findMemberByPhone(identity.phone)
      : null;
  const userRow = await ensureCoalUser(identity, member);
  if (!userRow) {
    return { ok: false, skipped: true, reason: 'no_user' };
  }

  const serverTotal = toTotalXp(userRow.coal_level, userRow.coal_xp);
  if (clientTotal <= serverTotal) {
    return {
      ok: true,
      synced: false,
      reason: 'server_ahead_or_equal',
      ...formatStatus(userRow),
    };
  }

  const after = applyXpDelta(1, 0, clientTotal);
  await db.updateCoalAppUserGrowth(userRow.id, after.coalLevel, after.coalXp);
  const delta = clientTotal - serverTotal;
  try {
    await db.insertCoalXpLog({
      memberId: identity.memberId || userRow.member_id || '',
      phone: identity.phone || userRow.phone || '',
      eventType: 'client_sync',
      refId: `sync:${Date.now()}`,
      xp: delta,
    });
  } catch (err) {
    console.warn('[coal-growth] client_sync log skipped:', err.message || err);
  }

  return {
    ok: true,
    synced: true,
    xpGained: delta,
    ...formatStatus({ coal_level: after.coalLevel, coal_xp: after.coalXp }),
  };
}

module.exports = {
  XP_PER_LEVEL,
  EVENTS,
  getLevelTitle,
  getLevelTitleShort,
  getLevelTier,
  formatStatus,
  getStatus,
  award,
  syncFromClient,
  toTotalXp,
};
