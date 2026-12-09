const db = require('./db');

const WECHAT_TEST_MEMBER = {
  memberId: 'MQ20260611MP0101A4',
  name: '煤球体验官',
  phone: '13900000519',
  city: '成都市',
  bio: '喜欢线下小局，慢热但好相处。',
  followStatus: '体验会员',
};

const TODAY_CHECKIN_ACTIVITY = {
  activityId: 'SA-TODAY-CHECKIN',
  title: '我的活动测试局 · 进行中',
  description: '今天已开始的活动，用于测试「我的活动」列表、报名成员展示与验票签到。',
  location: '成都市 · 天府广场地铁站 A 口集合',
  category: '饭搭子',
  registrationGroups: [
    { id: 'default', name: '全员', maxParticipants: 0, description: '' },
    { id: 'newbie', name: '新手席', maxParticipants: 6, description: '零基础友好' },
    { id: 'regular', name: '常规局', maxParticipants: 6, description: '' },
  ],
};

const TARGET_REGISTRANT_COUNT = 5;

async function ensureDemoMember(member) {
  const existing = await db.findMemberById(member.memberId);
  if (existing) return;
  const now = new Date().toISOString();
  const expires = new Date(Date.now() + 365 * 86400000).toISOString();
  await db.upsertMember({
    memberId: member.memberId,
    token: `demo-${member.memberId}`,
    tier: '体验会员',
    status: 'active',
    registeredAt: now,
    expiresAt: expires,
    profile: {
      name: member.name,
      nickname: member.name,
      phone: member.phone,
      city: member.city || '成都市',
    },
    values: { city: member.city || '成都市', personalityDesc: member.bio || '' },
    match: {},
    meta: { planType: 'demo', followStatus: member.followStatus || '演示会员' },
  });
}

async function pickRealRegistrants(creatorMemberId, needCount) {
  const { rows } = await db.query(
    `SELECT member_id, profile
     FROM members
     WHERE status = 'active'
       AND member_id <> $1
       AND member_id NOT LIKE 'MQ-DEMO-HOST-%'
       AND COALESCE(profile->>'phone', '') ~ '^1[0-9]{10}$'
     ORDER BY registered_at DESC
     LIMIT $2`,
    [creatorMemberId, needCount]
  );
  return rows.map((row) => {
    const profile = row.profile || {};
    const name = String(profile.name || profile.nickname || '煤球会员').trim();
    const phone = String(profile.phone || '').trim();
    return { memberId: row.member_id, name, phone };
  });
}

async function syncActivityRegistrants(activityId, registrants, groups) {
  await db.query(`DELETE FROM social_activity_registrations WHERE activity_id = $1`, [activityId]);
  for (let i = 0; i < registrants.length; i += 1) {
    const member = registrants[i];
    const group = groups[i % groups.length];
    await db.upsertSocialActivityRegistration({
      activity_id: activityId,
      member_id: member.memberId,
      member_name: member.name,
      member_phone: member.phone,
      note: '我的活动测试报名',
      group_id: group.id,
      group_name: group.name,
    });
    await db.query(
      `UPDATE social_activity_registrations
       SET checked_in_at = NULL, status = 'registered'
       WHERE activity_id = $1 AND member_phone = $2`,
      [activityId, member.phone]
    );
  }
}

async function ensureTodayOngoingActivity() {
  await ensureDemoMember(WECHAT_TEST_MEMBER);

  const start = new Date();
  start.setHours(start.getHours() - 2, 0, 0, 0);
  const end = new Date();
  end.setHours(end.getHours() + 6, 0, 0, 0);

  const { rows } = await db.query(
    `SELECT activity_id FROM social_activities WHERE activity_id = $1`,
    [TODAY_CHECKIN_ACTIVITY.activityId]
  );

  if (!rows.length) {
    await db.query(
      `INSERT INTO social_activities (
        activity_id, title, description, location, category,
        start_at, end_at, max_participants, status,
        creator_member_id, creator_name, creator_phone, contact_info,
        registration_groups
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb)`,
      [
        TODAY_CHECKIN_ACTIVITY.activityId,
        TODAY_CHECKIN_ACTIVITY.title,
        TODAY_CHECKIN_ACTIVITY.description,
        TODAY_CHECKIN_ACTIVITY.location,
        TODAY_CHECKIN_ACTIVITY.category,
        start.toISOString(),
        end.toISOString(),
        12,
        'ongoing',
        WECHAT_TEST_MEMBER.memberId,
        WECHAT_TEST_MEMBER.name,
        WECHAT_TEST_MEMBER.phone,
        `微信：${WECHAT_TEST_MEMBER.phone}`,
        JSON.stringify(TODAY_CHECKIN_ACTIVITY.registrationGroups),
      ]
    );
  } else {
    await db.query(
      `UPDATE social_activities
       SET title = $2, description = $3, location = $4, category = $5,
           start_at = $6, end_at = $7, status = 'ongoing',
           creator_member_id = $8, creator_name = $9, creator_phone = $10,
           contact_info = $11, registration_groups = $12::jsonb, updated_at = NOW()
       WHERE activity_id = $1`,
      [
        TODAY_CHECKIN_ACTIVITY.activityId,
        TODAY_CHECKIN_ACTIVITY.title,
        TODAY_CHECKIN_ACTIVITY.description,
        TODAY_CHECKIN_ACTIVITY.location,
        TODAY_CHECKIN_ACTIVITY.category,
        start.toISOString(),
        end.toISOString(),
        WECHAT_TEST_MEMBER.memberId,
        WECHAT_TEST_MEMBER.name,
        WECHAT_TEST_MEMBER.phone,
        `微信：${WECHAT_TEST_MEMBER.phone}`,
        JSON.stringify(TODAY_CHECKIN_ACTIVITY.registrationGroups),
      ]
    );
  }

  const others = await pickRealRegistrants(
    WECHAT_TEST_MEMBER.memberId,
    TARGET_REGISTRANT_COUNT - 1
  );
  const registrants = [WECHAT_TEST_MEMBER, ...others];
  await syncActivityRegistrants(
    TODAY_CHECKIN_ACTIVITY.activityId,
    registrants,
    TODAY_CHECKIN_ACTIVITY.registrationGroups
  );

  return { registrantCount: registrants.length, realOthers: others.length };
}

async function seedSocialDemo() {
  try {
    const result = await ensureTodayOngoingActivity();
    console.log(
      `[Seed] SA-TODAY-CHECKIN 进行中，${result.registrantCount} 人报名（真实会员 ${result.realOthers + 1} 人）`
    );
  } catch (err) {
    console.warn('[Seed] social demo skipped:', err.message || err);
  }
}

module.exports = { seedSocialDemo };
