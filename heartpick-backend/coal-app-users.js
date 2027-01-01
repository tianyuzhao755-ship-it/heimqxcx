const db = require('./db');

const DEFAULT_COLOR = '#D9FF00';

const COLOR_PRESETS = [
  { color: '#D9FF00', label: '荧光极客' },
  { color: '#FF7E67', label: '蜜桃汽水' },
  { color: '#00F5D4', label: '极光星海' },
  { color: '#C77DFF', label: '薰衣草迷雾' },
];

function normalizeColor(color) {
  if (!color) return DEFAULT_COLOR;
  return String(color).trim().toUpperCase();
}

function normalizePhone(phone) {
  const digits = String(phone || '').replace(/\s/g, '').replace(/\D/g, '');
  return /^1\d{10}$/.test(digits) ? digits : '';
}

function getThemeLabel(color) {
  const accent = normalizeColor(color);
  const preset = COLOR_PRESETS.find((item) => normalizeColor(item.color) === accent);
  return preset ? preset.label : '自定义';
}

function computeProfileComplete(user) {
  const fields = [user.name, user.city, user.mbti, user.bio, user.ageGroup || user.age_group, user.customColor || user.custom_color];
  const filled = fields.filter((v) => v && String(v).trim()).length;
  return Math.round((filled / fields.length) * 100);
}

async function fetchStatsForUser(row) {
  const memberId = row.member_id;
  if (!memberId) {
    return { eventsJoined: 0, matchesSuccess: 0, peopleMet: 0 };
  }
  try {
    const { rows } = await db.query(
      `WITH my_events AS (
         SELECT DISTINCT event_id FROM event_submissions WHERE member_id = $1
       )
       SELECT
         (SELECT COUNT(*) FROM my_events)::int AS events_joined,
         -- 认识的人：同场活动里出现过的其他参与者（按会员去重，不含自己）
         (SELECT COUNT(DISTINCT es.member_id)
            FROM event_submissions es
            JOIN my_events e ON e.event_id = es.event_id
           WHERE es.member_id IS NOT NULL AND es.member_id <> $1)::int AS people_met,
         -- 煤球派对：参加过配对的期数（历史表 + 当前结果集，重跑匹配不丢）
         (SELECT COUNT(DISTINCT week_key)::int FROM (
            SELECT week_key FROM tuesday_match_pair_history
             WHERE member_a_id = $1 OR member_b_id = $1
            UNION
            SELECT week_key FROM tuesday_match_results
             WHERE member_a_id = $1 OR member_b_id = $1
          ) t) AS matches_success`,
      [memberId]
    );
    const stats = rows[0] || {};
    return {
      eventsJoined: Number(stats.events_joined || 0),
      matchesSuccess: Number(stats.matches_success || 0),
      peopleMet: Number(stats.people_met || 0),
    };
  } catch (_) {
    return { eventsJoined: 0, matchesSuccess: 0, peopleMet: 0 };
  }
}

async function formatUser(row, options = {}) {
  const customColor = normalizeColor(row.custom_color);
  const stats = options.withStats ? await fetchStatsForUser(row) : undefined;
  return {
    id: row.id,
    phone: row.phone || '',
    name: row.name,
    city: row.city,
    mbti: row.mbti,
    bio: row.bio || '',
    ageGroup: row.age_group,
    customColor,
    themeLabel: getThemeLabel(customColor),
    coalLevel: row.coal_level,
    coalXp: row.coal_xp,
    memberId: row.member_id || null,
    profileComplete: computeProfileComplete({
      name: row.name,
      city: row.city,
      mbti: row.mbti,
      bio: row.bio,
      ageGroup: row.age_group,
      customColor,
    }),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    stats,
  };
}

async function linkMemberByPhone(phone) {
  const normalized = normalizePhone(phone);
  if (!normalized) return null;
  const { rows } = await db.query(
    `SELECT member_id FROM members WHERE profile->>'phone' = $1 LIMIT 1`,
    [normalized]
  );
  return rows[0]?.member_id || null;
}

async function getUserById(id) {
  const { rows } = await db.query('SELECT * FROM coal_app_users WHERE id = $1', [id]);
  return rows[0] || null;
}

async function getUserByPhone(phone) {
  const normalized = normalizePhone(phone);
  if (!normalized) return null;
  const { rows } = await db.query('SELECT * FROM coal_app_users WHERE phone = $1', [normalized]);
  return rows[0] || null;
}

async function resolveUser({ id, phone }) {
  if (id) {
    const row = await getUserById(parseInt(id, 10));
    if (row) return row;
  }
  if (phone) return getUserByPhone(phone);
  return getUserById(1);
}

async function upsertUser(payload) {
  const phone = normalizePhone(payload.phone);
  const name = String(payload.name || '').trim() || '嘿！煤球君';
  const city = String(payload.city || '成都').trim() || '成都';
  const mbti = String(payload.mbti || 'INFJ').trim().toUpperCase() || 'INFJ';
  const bio = String(payload.bio || '').trim();
  const ageGroup = String(payload.ageGroup || payload.age_group || '95后').trim() || '95后';
  const customColor = normalizeColor(payload.customColor || payload.custom_color);
  const coalLevel = payload.coalLevel != null ? parseInt(payload.coalLevel, 10) : null;
  const coalXp = payload.coalXp != null ? parseInt(payload.coalXp, 10) : null;
  const memberId = phone ? await linkMemberByPhone(phone) : null;

  let existing = null;
  if (payload.id) existing = await getUserById(parseInt(payload.id, 10));
  if (!existing && phone) existing = await getUserByPhone(phone);

  if (existing) {
    const { rows } = await db.query(
      `UPDATE coal_app_users SET
        phone = COALESCE($1, phone),
        name = $2,
        city = $3,
        mbti = $4,
        bio = $5,
        age_group = $6,
        custom_color = $7,
        coal_level = COALESCE($8, coal_level),
        coal_xp = COALESCE($9, coal_xp),
        member_id = COALESCE($10, member_id),
        updated_at = NOW()
      WHERE id = $11 RETURNING *`,
      [
        phone || existing.phone,
        name,
        city,
        mbti,
        bio,
        ageGroup,
        customColor,
        coalLevel,
        coalXp,
        memberId || existing.member_id,
        existing.id,
      ]
    );
    return rows[0];
  }

  const { rows } = await db.query(
    `INSERT INTO coal_app_users
      (phone, name, city, mbti, bio, age_group, custom_color, coal_level, coal_xp, member_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING *`,
    [
      phone || null,
      name,
      city,
      mbti,
      bio,
      ageGroup,
      customColor,
      coalLevel != null && !Number.isNaN(coalLevel) ? coalLevel : 1,
      coalXp != null && !Number.isNaN(coalXp) ? coalXp : 0,
      memberId,
    ]
  );
  return rows[0];
}

async function listUsers({ q } = {}) {
  const keyword = String(q || '').trim();
  let sql = 'SELECT * FROM coal_app_users';
  const params = [];
  if (keyword) {
    sql += ` WHERE name ILIKE $1 OR city ILIKE $1 OR mbti ILIKE $1 OR phone ILIKE $1 OR CAST(id AS TEXT) = $2`;
    params.push(`%${keyword}%`, keyword);
  }
  sql += ' ORDER BY updated_at DESC, id ASC';
  const { rows } = await db.query(sql, params);
  return rows;
}

async function deleteUser(id) {
  if (parseInt(id, 10) === 1) {
    const err = new Error('默认演示账号不可删除');
    err.code = 'FORBIDDEN';
    throw err;
  }
  const { rows } = await db.query('DELETE FROM coal_app_users WHERE id = $1 RETURNING id', [id]);
  return rows[0] || null;
}

module.exports = {
  DEFAULT_COLOR,
  COLOR_PRESETS,
  normalizeColor,
  normalizePhone,
  getThemeLabel,
  computeProfileComplete,
  formatUser,
  getUserById,
  getUserByPhone,
  resolveUser,
  upsertUser,
  listUsers,
  deleteUser,
};
