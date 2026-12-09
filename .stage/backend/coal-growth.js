/**
 * 煤球小屋成长经验 — 写入 coal_app_users + coal_xp_logs，并同步 members.meta.experience
 */
const db = require('./db');
const coalAppUsers = require('./coal-app-users');
const chatHistory = require('./coal-chat-history');
const coalUsageLimits = require('./coal-usage-limits');
const memberExperience = require('./member-experience');

const XP_PER_LEVEL = 100;
const MAX_LEVEL = 99;

const LEVEL_TITLES = [
  '初识',
  '熟悉',
  '亲近',
  '默契',
  '知己',
  '挚友',
  '铁杆',
  '灵魂搭子',
  '煤球搭子',
  '终身好友',
];

/** 事件默认经验与周期上限（与每日聊天 8 / 运势 1 对齐） */
const EVENT_RULES = {
  chat_turn: { xp: 8, dailyCap: 64 },
  fortune_draw: { xp: 20, dailyCap: 20 },
  daily_checkin: { xp: 10, dailyCap: 10 },
  profile_complete: { xp: 30, once: true },
  suggest: { xp: 5, dailyCap: 15 },
  custom: { xp: 0 },
};

function levelTitle(level) {
  const lv = Math.max(1, parseInt(level, 10) || 1);
  return LEVEL_TITLES[Math.min(lv, LEVEL_TITLES.length) - 1] || `Lv.${lv}`;
}

function clampAwardXp(raw) {
  const n = parseInt(raw, 10);
  if (Number.isNaN(n) || n < 0) return null;
  return Math.min(n, 500);
}

function toTotalXp(level, xp) {
  const lv = Math.max(1, parseInt(level, 10) || 1);
  const bar = Math.max(0, Math.min(XP_PER_LEVEL - 1, parseInt(xp, 10) || 0));
  return (lv - 1) * XP_PER_LEVEL + bar;
}

function fromTotalXp(total) {
  const t = Math.max(0, parseInt(total, 10) || 0);
  const level = Math.min(MAX_LEVEL, Math.floor(t / XP_PER_LEVEL) + 1);
  const xp = level >= MAX_LEVEL ? Math.min(XP_PER_LEVEL - 1, t % XP_PER_LEVEL) : t % XP_PER_LEVEL;
  return { level, xp, totalXp: toTotalXp(level, xp) };
}

function formatGrowth(row, extra = {}) {
  const level = Math.max(1, parseInt(row?.coal_level, 10) || 1);
  const xp = Math.max(0, Math.min(XP_PER_LEVEL - 1, parseInt(row?.coal_xp, 10) || 0));
  return {
    ok: true,
    coalLevel: level,
    coalXp: xp,
    level,
    xp,
    totalXp: toTotalXp(level, xp),
    xpToNext: level >= MAX_LEVEL ? 0 : XP_PER_LEVEL - xp,
    levelTitle: levelTitle(level),
    memberId: row?.member_id || null,
    phone: row?.phone || '',
    userId: row?.id || null,
    ...extra,
  };
}

async function ensureCoalUser({ memberId, phone }) {
  let mid = memberId ? String(memberId).trim() : '';
  const phoneRaw = phone ? String(phone).trim() : '';
  let ph = coalAppUsers.normalizePhone(phoneRaw) || '';

  // Drop stale memberId that is not in members (avoids FK 500)
  if (mid) {
    try {
      const member = await db.findMemberById(mid);
      if (!member?.memberId) mid = '';
      else {
        mid = member.memberId;
        if (!ph && member.profile?.phone) {
          ph = coalAppUsers.normalizePhone(member.profile.phone) || '';
        }
      }
    } catch (_) {
      mid = '';
    }
  }

  // 仅有手机号时，尽量解析到真实 memberId，便于与已有档案合并
  if (!mid && ph) {
    try {
      const byPhone = await db.findMemberByPhone(ph);
      if (byPhone?.memberId) mid = byPhone.memberId;
    } catch (_) {}
  }

  let row = await db.findCoalAppUserRow({
    memberId: mid || undefined,
    phone: ph || phoneRaw || undefined,
  });
  if (row) {
    if (mid && !row.member_id) {
      try {
        row = (await db.linkCoalAppUserMember(row.id, mid)) || row;
      } catch (err) {
        console.warn('[coal-growth] link member_id skipped:', err.message || err);
      }
    }
    return row;
  }

  if (ph) {
    await coalAppUsers.upsertUser({
      phone: ph,
      name: '嘿！煤球君',
    });
    row = await db.findCoalAppUserRow({ memberId: mid || undefined, phone: ph });
    if (row && mid && !row.member_id) {
      try {
        row = (await db.linkCoalAppUserMember(row.id, mid)) || row;
      } catch (err) {
        console.warn('[coal-growth] link member_id skipped:', err.message || err);
      }
    }
    if (row) return row;
  }

  if (mid) {
    try {
      const { rows } = await db.query(
        `INSERT INTO coal_app_users (name, member_id, phone, coal_level, coal_xp)
         VALUES ('嘿！煤球君', $1, $2, 1, 0)
         RETURNING *`,
        [mid, ph || null]
      );
      return rows[0] || null;
    } catch (err) {
      console.warn('[coal-growth] insert by memberId failed:', err.message || err);
      return null;
    }
  }

  return null;
}

async function syncMemberExperience(memberId, level, xpBar) {
  const id = String(memberId || '').trim();
  if (!id) return;
  try {
    await memberExperience.updateMemberExperience(
      id,
      { level, xp: toTotalXp(level, xpBar) },
      { source: 'coal_growth' }
    );
  } catch (err) {
    console.warn('[coal-growth] sync member experience failed:', err.message || err);
  }
}

async function getGrowth(opts = {}) {
  const phone = opts.phone ? String(opts.phone).trim() : '';
  const memberId = await chatHistory.resolveMemberId(opts.memberId, phone);
  if (!memberId && !phone) {
    return { error: '缺少 memberId 或 phone', status: 400 };
  }
  try {
    const row = await ensureCoalUser({ memberId, phone });
    if (row) return formatGrowth(row);
  } catch (err) {
    console.warn('[coal-growth] getGrowth ensure failed:', err.message || err);
  }
  // 无效/过期 memberId 或建档失败时不 500，「我的」仍可展示默认成长
  return formatGrowth(
    { coal_level: 1, coal_xp: 0, member_id: memberId || null, phone: phone || '' },
    { provisional: true }
  );
}

/**
 * 发放经验
 * @param {object} opts
 * @param {string} [opts.memberId]
 * @param {string} [opts.phone]
 * @param {string} opts.eventType — chat_turn | fortune_draw | daily_checkin | profile_complete | suggest | custom
 * @param {string} [opts.refId] — 去重键；once 类事件必填
 * @param {number} [opts.xp] — 覆盖默认经验（custom 必填）
 */
async function award(opts = {}) {
  const phoneRaw = opts.phone ? String(opts.phone).trim() : '';
  const phone = coalAppUsers.normalizePhone(phoneRaw) || phoneRaw;
  const memberId = await chatHistory.resolveMemberId(opts.memberId, phone);
  if (!memberId && !phone) {
    return { error: '缺少 memberId 或 phone', status: 400 };
  }

  const eventType = String(opts.eventType || opts.type || '').trim();
  if (!eventType) {
    return { error: '缺少 eventType', status: 400 };
  }
  const rule = EVENT_RULES[eventType] || (opts.xp != null ? EVENT_RULES.custom : null);
  if (!rule) {
    return {
      error: `未知 eventType：${eventType}`,
      status: 400,
      allowed: Object.keys(EVENT_RULES),
    };
  }

  let awardXp = opts.xp != null ? clampAwardXp(opts.xp) : rule.xp;
  if (awardXp == null) {
    return { error: '经验值无效', status: 400 };
  }
  if (eventType === 'custom' && awardXp <= 0) {
    return { error: 'custom 事件须提供正整数 xp', status: 400 };
  }

  const dayKey = coalUsageLimits.getFortuneDayKey();
  const refId = String(opts.refId || opts.ref || '').trim()
    || (rule.once ? `${eventType}:once` : `${eventType}:${dayKey}:${Date.now()}`);

  const dup = await db.findCoalXpLog({
    memberId: memberId || undefined,
    phone: phone || undefined,
    eventType,
    refId,
  });
  if (dup) {
    const row = await ensureCoalUser({ memberId, phone });
    return formatGrowth(row, {
      awarded: false,
      xpAwarded: 0,
      leveledUp: false,
      reason: 'duplicate',
      refId,
      eventType,
    });
  }

  if (rule.dailyCap != null && rule.dailyCap > 0) {
    // chat_turn：与小程序本地次数同一自然日 0:00；其余仍按运势周期（早 9:00）
    // 小屋聊天次数由本地扣减，此处日上限仅防刷，不作为入库闸门
    const periodStart = eventType === 'chat_turn'
      ? coalUsageLimits.getChinaDayStart()
      : coalUsageLimits.getFortunePeriodStart();
    const used = await db.sumCoalXpSince({
      memberId: memberId || undefined,
      phone: phone || undefined,
      eventType,
      since: periodStart,
    });
    const room = Math.max(0, rule.dailyCap - used);
    if (room <= 0) {
      const row = await ensureCoalUser({ memberId, phone });
      return formatGrowth(row || { coal_level: 1, coal_xp: 0, member_id: memberId || null, phone }, {
        awarded: false,
        xpAwarded: 0,
        leveledUp: false,
        reason: 'daily_cap',
        dailyCap: rule.dailyCap,
        dailyUsed: used,
        refId,
        eventType,
      });
    }
    awardXp = Math.min(awardXp, room);
  }

  let row;
  try {
    row = await ensureCoalUser({ memberId, phone });
  } catch (err) {
    console.warn('[coal-growth] ensureCoalUser failed:', err.message || err);
    row = null;
  }
  if (!row) {
    return { error: '无法创建成长档案', status: 400 };
  }

  const before = fromTotalXp(toTotalXp(row.coal_level, row.coal_xp));
  const after = fromTotalXp(before.totalXp + awardXp);

  try {
    await db.insertCoalXpLog({
      memberId: row.member_id || memberId || null,
      phone: row.phone || phone || '',
      eventType,
      refId,
      xp: awardXp,
    });
  } catch (err) {
    // coal_xp_logs 无 FK；若未来加约束，降级为 phone-only 再试
    console.warn('[coal-growth] insert xp log failed, retry phone-only:', err.message || err);
    await db.insertCoalXpLog({
      memberId: null,
      phone: row.phone || phone || '',
      eventType,
      refId,
      xp: awardXp,
    });
  }

  const updated = await db.updateCoalAppUserGrowth(row.id, after.level, after.xp);
  if (!updated) return { error: '更新成长失败', status: 500 };

  const linkedMemberId = updated.member_id || memberId;
  if (linkedMemberId) {
    await syncMemberExperience(linkedMemberId, after.level, after.xp);
  }

  return formatGrowth(updated, {
    awarded: true,
    xpAwarded: awardXp,
    leveledUp: after.level > before.level,
    previousLevel: before.level,
    previousXp: before.xp,
    refId,
    eventType,
  });
}

/**
 * 客户端本地发经验后，同步绝对值（只升不降）
 */
async function syncFromClient(opts = {}) {
  const phoneRaw = opts.phone ? String(opts.phone).trim() : '';
  const phone = coalAppUsers.normalizePhone(phoneRaw) || phoneRaw;
  const memberId = await chatHistory.resolveMemberId(opts.memberId, phone);
  if (!memberId && !phone) {
    return { error: '缺少 memberId 或 phone', status: 400 };
  }

  const clientLevel = Math.max(1, parseInt(opts.coalLevel != null ? opts.coalLevel : opts.level, 10) || 1);
  const clientXp = Math.max(0, Math.min(XP_PER_LEVEL - 1, parseInt(opts.coalXp != null ? opts.coalXp : opts.xp, 10) || 0));
  const clientTotal = toTotalXp(clientLevel, clientXp);

  let row;
  try {
    row = await ensureCoalUser({ memberId, phone });
  } catch (err) {
    console.warn('[coal-growth] sync ensureCoalUser failed:', err.message || err);
    row = null;
  }
  if (!row) {
    return { error: '无法创建成长档案', status: 400 };
  }

  const serverTotal = toTotalXp(row.coal_level, row.coal_xp);
  if (clientTotal <= serverTotal) {
    return formatGrowth(row, { synced: false, reason: 'server_ahead_or_equal' });
  }

  const after = fromTotalXp(clientTotal);
  const updated = await db.updateCoalAppUserGrowth(row.id, after.level, after.xp);
  if (!updated) return { error: '更新成长失败', status: 500 };

  const delta = clientTotal - serverTotal;
  if (delta > 0) {
    try {
      await db.insertCoalXpLog({
        memberId: updated.member_id || memberId || null,
        phone: updated.phone || phone || '',
        eventType: 'client_sync',
        refId: `sync:${Date.now()}`,
        xp: delta,
      });
    } catch (err) {
      console.warn('[coal-growth] client_sync log skipped:', err.message || err);
    }
  }

  const linkedMemberId = updated.member_id || memberId;
  if (linkedMemberId) {
    await syncMemberExperience(linkedMemberId, after.level, after.xp);
  }

  return formatGrowth(updated, {
    synced: true,
    xpAwarded: delta,
    previousLevel: fromTotalXp(serverTotal).level,
    previousXp: fromTotalXp(serverTotal).xp,
  });
}

module.exports = {
  XP_PER_LEVEL,
  EVENT_RULES,
  LEVEL_TITLES,
  levelTitle,
  toTotalXp,
  fromTotalXp,
  getGrowth,
  award,
  syncFromClient,
  ensureCoalUser,
};
