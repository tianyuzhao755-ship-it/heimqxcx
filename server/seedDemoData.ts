import { query } from "./db.js";
import * as db from "./memberSocialDb.js";

const DEMO_HOSTS = [
  {
    memberId: "MQ-DEMO-HOST-001",
    name: "煤球小厨",
    phone: "13800001001",
    city: "成都市",
    bio: "热爱组局吃火锅，慢热友好局常客。",
  },
  {
    memberId: "MQ-DEMO-HOST-002",
    name: "星空猎人",
    phone: "13800001002",
    city: "成都市",
    bio: "周末露营、看日落，新手友好。",
  },
  {
    memberId: "MQ-DEMO-HOST-003",
    name: "草莓软糖",
    phone: "13800001003",
    city: "成都市",
    bio: "剧本杀主持人，擅长欢乐破冰本。",
  },
  {
    memberId: "MQ-DEMO-HOST-004",
    name: "JazzCat",
    phone: "13800001004",
    city: "成都市",
    bio: "爵士乐爱好者，微醺不劝酒。",
  },
];

type DemoMemberSeed = {
  memberId: string;
  name: string;
  phone: string;
  city: string;
  bio?: string;
  followStatus?: string;
};

async function ensureDemoMember(member: DemoMemberSeed) {
  const existing = await db.findMemberById(member.memberId);
  if (existing) return;
  const now = new Date().toISOString();
  const expires = new Date(Date.now() + 365 * 86400000).toISOString();
  await db.upsertMember({
    memberId: member.memberId,
    token: `demo-${member.memberId}`,
    tier: "体验会员",
    status: "active",
    registeredAt: now,
    expiresAt: expires,
    profile: {
      name: member.name,
      nickname: member.name,
      phone: member.phone,
      city: member.city,
    },
    values: {
      city: member.city,
      personalityDesc: member.bio || "",
    },
    match: {},
    meta: {
      planType: "demo",
      followStatus: member.followStatus || "演示会员",
    },
  });
}

const WECHAT_TEST_MEMBER: DemoMemberSeed = {
  memberId: "MQ20260611MP0101A4",
  name: "煤球体验官",
  phone: "13900000519",
  city: "成都市",
  bio: "喜欢线下小局，慢热但好相处。",
  followStatus: "体验会员",
};

const WECHAT_TEST_ACTIVITY = {
  activityId: "SA20260630-360",
  title: "周末火锅小聚 · 开发者测试局",
  description: "演示活动详情、动态与主理人主页，欢迎报名体验。",
  location: "春熙路附近 · 火锅店",
  category: "饭搭子",
};

const TODAY_CHECKIN_ACTIVITY = {
  activityId: "SA-TODAY-CHECKIN",
  title: "我的活动测试局 · 进行中",
  description:
    "今天已开始的活动，用于测试「我的活动」列表、报名成员展示与验票签到。",
  location: "成都市 · 天府广场地铁站 A 口集合",
  category: "饭搭子",
  registrationGroups: [
    { id: "default", name: "全员", maxParticipants: 0, description: "" },
    { id: "newbie", name: "新手席", maxParticipants: 6, description: "零基础友好" },
    { id: "regular", name: "常规局", maxParticipants: 6, description: "" },
  ],
};

const TODAY_ONGOING_REGISTRANTS: DemoMemberSeed[] = [
  WECHAT_TEST_MEMBER,
  DEMO_HOSTS[0],
  DEMO_HOSTS[1],
  DEMO_HOSTS[2],
  DEMO_HOSTS[3],
];

async function pickRealRegistrants(
  creatorMemberId: string,
  needCount: number
): Promise<DemoMemberSeed[]> {
  const { rows } = await query<{ member_id: string; profile: Record<string, string> }>(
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
    const name = String(profile.name || profile.nickname || "煤球会员").trim();
    const phone = String(profile.phone || "").trim();
    return {
      memberId: row.member_id,
      name,
      phone,
      city: String(profile.city || "成都市"),
    };
  });
}

async function ensureActivityFeed(
  activityId: string,
  rows: Array<{
    member_id: string;
    member_name: string;
    member_phone: string;
    content: string;
  }>
) {
  const { rows: existing } = await query<{ total: number }>(
    `SELECT COUNT(*)::int AS total FROM social_activity_feed WHERE activity_id = $1`,
    [activityId]
  );
  if ((existing[0]?.total || 0) > 0) return;
  for (const row of rows) {
    await db.insertSocialActivityFeed({ activity_id: activityId, ...row });
  }
}

async function ensureWechatTestActivity() {
  await ensureDemoMember(WECHAT_TEST_MEMBER);

  const { rows } = await query(
    `SELECT activity_id FROM social_activities WHERE activity_id = $1`,
    [WECHAT_TEST_ACTIVITY.activityId]
  );
  if (!rows.length) {
    const start = new Date(Date.now() + 2 * 86400000);
    const end = new Date(start.getTime() + 3 * 3600000);
    await query(
      `INSERT INTO social_activities (
        activity_id, title, description, location, category,
        start_at, end_at, max_participants, status,
        creator_member_id, creator_name, creator_phone, contact_info
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        WECHAT_TEST_ACTIVITY.activityId,
        WECHAT_TEST_ACTIVITY.title,
        WECHAT_TEST_ACTIVITY.description,
        WECHAT_TEST_ACTIVITY.location,
        WECHAT_TEST_ACTIVITY.category,
        start.toISOString(),
        end.toISOString(),
        8,
        "upcoming",
        WECHAT_TEST_MEMBER.memberId,
        WECHAT_TEST_MEMBER.name,
        WECHAT_TEST_MEMBER.phone,
        `微信：${WECHAT_TEST_MEMBER.phone}`,
      ]
    );
  } else {
    await query(
      `UPDATE social_activities
       SET creator_member_id = $2, creator_name = $3, creator_phone = $4
       WHERE activity_id = $1`,
      [
        WECHAT_TEST_ACTIVITY.activityId,
        WECHAT_TEST_MEMBER.memberId,
        WECHAT_TEST_MEMBER.name,
        WECHAT_TEST_MEMBER.phone,
      ]
    );
  }

  await ensureActivityFeed(WECHAT_TEST_ACTIVITY.activityId, [
    {
      member_id: WECHAT_TEST_MEMBER.memberId,
      member_name: WECHAT_TEST_MEMBER.name,
      member_phone: WECHAT_TEST_MEMBER.phone,
      content: "这局火锅局还差几位，欢迎慢热的新朋友～",
    },
    {
      member_id: WECHAT_TEST_MEMBER.memberId,
      member_name: WECHAT_TEST_MEMBER.name,
      member_phone: WECHAT_TEST_MEMBER.phone,
      content: "地点在春熙路附近，地铁很方便，AA 制哦",
    },
  ]);
}

/** 今天已开始的活动，预置测试会员报名，供验票/签到联调 */
async function ensureTodayCheckInActivity() {
  await ensureDemoMember(WECHAT_TEST_MEMBER);

  const start = new Date();
  start.setHours(start.getHours() - 2, 0, 0, 0);
  const end = new Date();
  end.setHours(end.getHours() + 6, 0, 0, 0);

  const { rows } = await query(
    `SELECT activity_id FROM social_activities WHERE activity_id = $1`,
    [TODAY_CHECKIN_ACTIVITY.activityId]
  );

  if (!rows.length) {
    await query(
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
        "ongoing",
        WECHAT_TEST_MEMBER.memberId,
        WECHAT_TEST_MEMBER.name,
        WECHAT_TEST_MEMBER.phone,
        `微信：${WECHAT_TEST_MEMBER.phone}`,
        JSON.stringify(TODAY_CHECKIN_ACTIVITY.registrationGroups),
      ]
    );
  } else {
    await query(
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

  const realOthers = await pickRealRegistrants(WECHAT_TEST_MEMBER.memberId, 4);
  const registrants =
    realOthers.length >= 4
      ? [WECHAT_TEST_MEMBER, ...realOthers.slice(0, 4)]
      : [WECHAT_TEST_MEMBER, ...realOthers, ...TODAY_ONGOING_REGISTRANTS.slice(1)].slice(
          0,
          5
        );

  await query(`DELETE FROM social_activity_registrations WHERE activity_id = $1`, [
    TODAY_CHECKIN_ACTIVITY.activityId,
  ]);

  for (let i = 0; i < registrants.length; i += 1) {
    const member = registrants[i];
    const group =
      TODAY_CHECKIN_ACTIVITY.registrationGroups[i % TODAY_CHECKIN_ACTIVITY.registrationGroups.length];
    if (member.memberId.startsWith("MQ-DEMO-HOST-")) {
      await ensureDemoMember(member);
    }
    await db.upsertSocialActivityRegistration({
      activity_id: TODAY_CHECKIN_ACTIVITY.activityId,
      member_id: member.memberId,
      member_name: member.name,
      member_phone: member.phone,
      note: "我的活动测试报名",
      group_id: group.id,
      group_name: group.name,
    });
    await query(
      `UPDATE social_activity_registrations
       SET checked_in_at = NULL, status = 'registered'
       WHERE activity_id = $1 AND member_phone = $2`,
      [TODAY_CHECKIN_ACTIVITY.activityId, member.phone]
    );
  }

  await ensureActivityFeed(TODAY_CHECKIN_ACTIVITY.activityId, [
    {
      member_id: WECHAT_TEST_MEMBER.memberId,
      member_name: WECHAT_TEST_MEMBER.name,
      member_phone: WECHAT_TEST_MEMBER.phone,
      content: "活动已开始，到场后点「确认到场」完成验票～",
    },
  ]);
}

export async function seedDemoSocialData(): Promise<void> {
  await db.ensureSocialCommunityTables();

  for (const host of DEMO_HOSTS) {
    await ensureDemoMember(host);
    await query(
      `UPDATE social_activities
       SET creator_member_id = $1, creator_name = $2, creator_phone = $3
       WHERE creator_phone = $3 AND (creator_member_id IS NULL OR creator_member_id = '')`,
      [host.memberId, host.name, host.phone]
    );
  }

  await ensureActivityFeed("SA20260629-101", [
    {
      member_id: "MQ-DEMO-HOST-001",
      member_name: "煤球小厨",
      member_phone: "13800001001",
      content: "这周六火锅局还差几位，欢迎慢热的新朋友～",
    },
    {
      member_id: "MQ-DEMO-HOST-001",
      member_name: "煤球小厨",
      member_phone: "13800001001",
      content: "地点在春熙路附近，地铁很方便，AA 制哦",
    },
  ]);
  await ensureActivityFeed("SA20260629-102", [
    {
      member_id: "MQ-DEMO-HOST-002",
      member_name: "星空猎人",
      member_phone: "13800001002",
      content: "露营装备我都准备好了，记得带件外套，山上晚上有点凉",
    },
  ]);
  await ensureWechatTestActivity();
  await ensureTodayCheckInActivity();

  const ongoingId = "SA-DEMO-ONGOING";
  const ongoingStart = new Date(Date.now() - 3600000);
  const ongoingEnd = new Date(Date.now() + 3 * 3600000);
  const { rows: ongoingRows } = await query(
    `SELECT activity_id FROM social_activities WHERE activity_id = $1`,
    [ongoingId]
  );
  if (!ongoingRows.length) {
    await query(
      `INSERT INTO social_activities (
        activity_id, title, description, location, category,
        start_at, end_at, max_participants, status,
        creator_member_id, creator_name, creator_phone, contact_info
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        ongoingId,
        "煤球下午茶 · 进行中可测影集",
        "演示用进行中活动，可测试影集上传与动态互动。",
        "太古里 · 某咖啡馆",
        "咖啡下午茶",
        ongoingStart.toISOString(),
        ongoingEnd.toISOString(),
        6,
        "ongoing",
        "MQ-DEMO-HOST-003",
        "草莓软糖",
        "13800001003",
        "微信：demo-ongoing",
      ]
    );
    await db.insertSocialActivityFeed({
      activity_id: ongoingId,
      member_id: "MQ-DEMO-HOST-003",
      member_name: "草莓软糖",
      member_phone: "13800001003",
      content: "活动已开始，现场氛围超好，欢迎大家上传影集～",
    });
  } else {
    await query(
      `UPDATE social_activities
       SET start_at = $2, end_at = $3, status = 'ongoing', updated_at = NOW()
       WHERE activity_id = $1`,
      [ongoingId, ongoingStart.toISOString(), ongoingEnd.toISOString()]
    );
  }

  console.log("[Seed] Demo social data ready (hosts, feed, ongoing + today check-in).");
}
