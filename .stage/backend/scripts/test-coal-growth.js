/**
 * 煤球成长经验接口回归测试
 * 用法：在 backend 目录、数据库可用时执行
 *   node scripts/test-coal-growth.js
 */
const members = require('../members');
const coalGrowth = require('../coal-growth');
const memberExperience = require('../member-experience');
const chatHistory = require('../coal-chat-history');
const coalUsageLimits = require('../coal-usage-limits');
const db = require('../db');

function assert(cond, msg) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
}

async function main() {
  const memberId = `MQTEST${Date.now().toString(36).toUpperCase()}`;
  const phoneSuffix = String(Date.now()).slice(-10);
  const phone = `1${phoneSuffix}`.slice(0, 11);
  if (phone.length !== 11) {
    throw new Error(`bad test phone: ${phone}`);
  }
  const staleMemberId = `MQSTALE${Date.now().toString(36).toUpperCase()}`;
  const member = {
    memberId,
    token: members.generateToken(),
    tier: '普通',
    status: 'active',
    registeredAt: new Date().toISOString(),
    expiresAt: members.addDays(new Date(), 90),
    profile: { name: '成长测试', phone, gender: '男' },
    values: {},
    match: {},
    meta: {},
  };
  await members.saveMemberRow(member);

  try {
    const empty = await coalGrowth.getGrowth({ memberId, phone });
    assert(empty.ok && empty.level === 1 && empty.xp === 0, '默认等级 1 / 经验 0');

    const first = await coalGrowth.award({
      memberId,
      phone,
      eventType: 'chat_turn',
      refId: `test-chat-1-${memberId}`,
    });
    assert(first.ok && first.awarded && first.xpAwarded === 8, `聊天加经验: ${JSON.stringify(first)}`);
    assert(first.xp === 8 && first.level === 1, '聊天后条内经验 8');

    const dup = await coalGrowth.award({
      memberId,
      phone,
      eventType: 'chat_turn',
      refId: `test-chat-1-${memberId}`,
    });
    assert(dup.ok && !dup.awarded && dup.reason === 'duplicate', '同 refId 去重');

    const fortune = await coalGrowth.award({
      memberId,
      phone,
      eventType: 'fortune_draw',
      refId: `test-fortune-${memberId}`,
    });
    assert(fortune.ok && fortune.awarded && fortune.xpAwarded === 20, '运势加经验');
    assert(fortune.xp === 28, `累计条内经验 28，实际 ${fortune.xp}`);

    // 推到升级：再加 80 → total 108 → Lv2 / xp 8
    const levelUp = await coalGrowth.award({
      memberId,
      phone,
      eventType: 'custom',
      refId: `test-levelup-${memberId}`,
      xp: 80,
    });
    assert(levelUp.ok && levelUp.leveledUp && levelUp.level === 2 && levelUp.xp === 8, `升级: ${JSON.stringify(levelUp)}`);

    const synced = await memberExperience.getMemberExperience(memberId);
    assert(
      synced.ok && synced.experience.level === 2 && synced.experience.xp === coalGrowth.toTotalXp(2, 8),
      `同步 meta.experience: ${JSON.stringify(synced.experience)}`
    );

    // 无效 / 过期 memberId：查成长不 500
    const staleGrowth = await coalGrowth.getGrowth({ memberId: staleMemberId, phone });
    assert(staleGrowth.ok && staleGrowth.level >= 1, `无效 memberId 查成长: ${JSON.stringify(staleGrowth)}`);
    assert(!staleGrowth.error, '无效 memberId 不应返回 error');

    // 无效 memberId + 手机号仍可发经验
    const staleAward = await coalGrowth.award({
      memberId: staleMemberId,
      phone,
      eventType: 'chat_turn',
      refId: `test-stale-chat-${memberId}`,
    });
    assert(staleAward.ok && staleAward.awarded, `无效 memberId 发经验: ${JSON.stringify(staleAward)}`);

    // 入库：无效 memberId 不触发外键 500
    const turn = await chatHistory.appendTurn({
      memberId: staleMemberId,
      phone,
      userMessage: '你好煤球',
      assistantMessage: '嗨，我在呢',
    });
    assert(turn.ok && turn.assistantMessageId, `无效 memberId 入库: ${JSON.stringify(turn)}`);
    assert(!turn.error, '入库不应失败');

    // 聊天额度按自然日（与本地次数对齐），非运势 9:00 周期
    const chatQuota = await coalUsageLimits.getChatQuota({ memberId, phone });
    assert(chatQuota.ok && chatQuota.dayKey === coalUsageLimits.getChinaDayKey(), '聊天 dayKey 为自然日');
    assert(
      chatQuota.dayKey !== undefined,
      'chat quota dayKey present'
    );

    console.log('PASS: coal growth API + stale memberId + chat day key');
  } finally {
    const row = await db.findCoalAppUserRow({ memberId, phone });
    if (row?.id) {
      await db.query('DELETE FROM coal_xp_logs WHERE member_id = $1 OR phone = $2', [memberId, phone]);
      await db.query('DELETE FROM coal_app_users WHERE id = $1', [row.id]);
    }
    await db.query('DELETE FROM coal_chat_messages WHERE phone = $1', [phone]);
    await members.deleteMember(memberId);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
