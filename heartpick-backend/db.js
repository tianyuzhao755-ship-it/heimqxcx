const { Pool } = require('pg');
const { getPgPoolOptions } = require('./pg-pool-config');

const pool = new Pool(getPgPoolOptions({ max: 10 }));

async function query(text, params) {
  return pool.query(text, params);
}

async function waitForDb(maxAttempts = 30) {
  for (let i = 0; i < maxAttempts; i++) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (e) {
      if (i === maxAttempts - 1) throw e;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}

async function initSchema() {
  await query(`
    CREATE TABLE IF NOT EXISTS member_config (
      id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
      membership_days INTEGER NOT NULL DEFAULT 90,
      default_tier TEXT NOT NULL DEFAULT '体验会员',
      admin_pin TEXT NOT NULL DEFAULT '8888',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS members (
      member_id TEXT PRIMARY KEY,
      token TEXT NOT NULL,
      tier TEXT,
      status TEXT,
      registered_at TIMESTAMPTZ,
      expires_at TIMESTAMPTZ,
      profile JSONB DEFAULT '{}',
      values JSONB DEFAULT '{}',
      match JSONB DEFAULT '{}',
      meta JSONB DEFAULT '{}',
      assessment JSONB
    );

    CREATE TABLE IF NOT EXISTS dates (
      date_id TEXT PRIMARY KEY,
      member_a_id TEXT NOT NULL,
      member_b_id TEXT NOT NULL,
      scheduled_at TIMESTAMPTZ NOT NULL,
      location TEXT DEFAULT '',
      status TEXT DEFAULT 'planned',
      notes TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS events (
      event_id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      max_people INTEGER NOT NULL DEFAULT 24,
      max_pick INTEGER NOT NULL DEFAULT 3,
      male_count INTEGER NOT NULL DEFAULT 12,
      status TEXT NOT NULL DEFAULT 'open',
      created_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS event_submissions (
      id SERIAL PRIMARY KEY,
      event_id TEXT NOT NULL REFERENCES events(event_id) ON DELETE CASCADE,
      from_num INTEGER NOT NULL,
      gender TEXT NOT NULL,
      picks JSONB NOT NULL DEFAULT '[]',
      submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(event_id, from_num)
    );

    CREATE TABLE IF NOT EXISTS member_photos (
      photo_id TEXT PRIMARY KEY,
      member_id TEXT NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS date_interviews (
      id SERIAL PRIMARY KEY,
      date_id TEXT NOT NULL REFERENCES dates(date_id) ON DELETE CASCADE,
      member_id TEXT NOT NULL,
      interview_notes TEXT DEFAULT '',
      satisfaction INTEGER,
      follow_up TEXT DEFAULT '',
      interviewed_at TIMESTAMPTZ,
      interviewer TEXT DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(date_id, member_id)
    );

    CREATE INDEX IF NOT EXISTS idx_members_phone ON members ((profile->>'phone'));
    CREATE INDEX IF NOT EXISTS idx_member_photos_member ON member_photos(member_id);
    CREATE INDEX IF NOT EXISTS idx_submissions_event ON event_submissions(event_id);
    CREATE INDEX IF NOT EXISTS idx_dates_scheduled ON dates (scheduled_at);
    CREATE INDEX IF NOT EXISTS idx_date_interviews_date ON date_interviews(date_id);
  `);
  await query(`
    ALTER TABLE member_config
    ADD COLUMN IF NOT EXISTS registration_enabled BOOLEAN NOT NULL DEFAULT true
  `);
  await query(`
    ALTER TABLE dates
    ADD COLUMN IF NOT EXISTS created_by TEXT DEFAULT ''
  `);
  await query(`
    ALTER TABLE event_submissions
    ADD COLUMN IF NOT EXISTS member_id TEXT
  `);
  await query(`
    ALTER TABLE event_submissions
    ADD COLUMN IF NOT EXISTS member_link JSONB
  `);
  await query(`
    ALTER TABLE event_submissions
    ADD COLUMN IF NOT EXISTS vibe_tags JSONB NOT NULL DEFAULT '[]'
  `);
  await query(`
    ALTER TABLE event_submissions
    ADD COLUMN IF NOT EXISTS personality_tags JSONB NOT NULL DEFAULT '[]'
  `);
  await query(`
    ALTER TABLE events
    ADD COLUMN IF NOT EXISTS opened_at TIMESTAMPTZ
  `);
  await query(`
    ALTER TABLE events
    ADD COLUMN IF NOT EXISTS select_duration_hours INTEGER NOT NULL DEFAULT 4
  `);
  await query(`
    ALTER TABLE events
    ADD COLUMN IF NOT EXISTS select_deadline TIMESTAMPTZ
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS assessment_match_interests (
      id SERIAL PRIMARY KEY,
      member_id TEXT NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
      target_member_id TEXT NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
      rank INTEGER NOT NULL CHECK (rank >= 1 AND rank <= 10),
      match_score INTEGER,
      event_id TEXT,
      event_number INTEGER,
      context JSONB NOT NULL DEFAULT '{}',
      clicked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(member_id, target_member_id)
    );

    CREATE INDEX IF NOT EXISTS idx_ami_clicked ON assessment_match_interests (clicked_at DESC);
    CREATE INDEX IF NOT EXISTS idx_ami_member ON assessment_match_interests (member_id);
    CREATE INDEX IF NOT EXISTS idx_ami_target ON assessment_match_interests (target_member_id);
  `);
  await query(`
    ALTER TABLE assessment_match_interests
    ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending'
  `);
  await query(`
    ALTER TABLE assessment_match_interests
    ADD COLUMN IF NOT EXISTS notes TEXT NOT NULL DEFAULT ''
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS event_number_claims (
      event_id TEXT NOT NULL REFERENCES events(event_id) ON DELETE CASCADE,
      from_num INTEGER NOT NULL,
      phone TEXT NOT NULL,
      gender TEXT,
      member_id TEXT,
      claimed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (event_id, from_num)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_event_claims_phone
      ON event_number_claims (event_id, phone);
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS event_number_presets (
      event_id TEXT NOT NULL REFERENCES events(event_id) ON DELETE CASCADE,
      from_num INTEGER NOT NULL,
      phone TEXT NOT NULL,
      gender TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (event_id, from_num)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_event_presets_phone
      ON event_number_presets (event_id, phone);
  `);
  await query(`
    ALTER TABLE assessment_match_interests
    ADD COLUMN IF NOT EXISTS processed_at TIMESTAMPTZ
  `);
  await query(`
    ALTER TABLE assessment_match_interests
    ADD COLUMN IF NOT EXISTS processed_by TEXT NOT NULL DEFAULT ''
  `);
  await query(`
    CREATE INDEX IF NOT EXISTS idx_ami_status ON assessment_match_interests (status)
  `);
  await query(`
    CREATE INDEX IF NOT EXISTS idx_members_meta_plan_type ON members ((meta->>'planType'))
  `);
  await query(`
    UPDATE members
    SET values = values - 'weekendStyle' - 'selfIntro' - 'idealMoment'
    WHERE values ?| array['weekendStyle', 'selfIntro', 'idealMoment']
  `);
  await query(`
    UPDATE members
    SET values = values - 'worldView' - 'lifePhilosophy' - 'loveView'
    WHERE values ?| array['worldView', 'lifePhilosophy', 'loveView']
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS member_verifications (
      verification_id TEXT PRIMARY KEY,
      member_id TEXT NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
      verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      verified_by TEXT NOT NULL DEFAULT 'scan',
      valid BOOLEAN NOT NULL DEFAULT false,
      expired BOOLEAN NOT NULL DEFAULT false,
      reason TEXT NOT NULL DEFAULT '',
      message TEXT NOT NULL DEFAULT ''
    );

    CREATE INDEX IF NOT EXISTS idx_mv_verified_at ON member_verifications (verified_at DESC);
    CREATE INDEX IF NOT EXISTS idx_mv_member ON member_verifications (member_id);
  `);
  await query(`
    ALTER TABLE member_photos
    ADD COLUMN IF NOT EXISTS face_verified BOOLEAN NOT NULL DEFAULT false
  `);
  await query(`
    ALTER TABLE member_photos
    ADD COLUMN IF NOT EXISTS verify_score INTEGER NOT NULL DEFAULT 0
  `);
  await query(`
    ALTER TABLE member_photos
    ADD COLUMN IF NOT EXISTS appearance_type TEXT NOT NULL DEFAULT ''
  `);
  await query(`
    ALTER TABLE member_photos
    ADD COLUMN IF NOT EXISTS verify_note TEXT NOT NULL DEFAULT ''
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS tuesday_match_enrollments (
      id SERIAL PRIMARY KEY,
      member_id TEXT NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
      week_key TEXT NOT NULL,
      enrolled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(member_id, week_key)
    );
    CREATE INDEX IF NOT EXISTS idx_tme_week ON tuesday_match_enrollments (week_key);
  `);
  await query(`
    ALTER TABLE tuesday_match_enrollments
    ADD COLUMN IF NOT EXISTS weekly_mood TEXT NOT NULL DEFAULT '';
  `);
  await query(`
    ALTER TABLE tuesday_match_enrollments
    ADD COLUMN IF NOT EXISTS mood_status TEXT NOT NULL DEFAULT 'ok';
  `);
  await query(`
    ALTER TABLE tuesday_match_enrollments
    ADD COLUMN IF NOT EXISTS mood_status_source TEXT NOT NULL DEFAULT 'auto';
  `);
  await query(`
    ALTER TABLE tuesday_match_enrollments
    ADD COLUMN IF NOT EXISTS mood_status_note TEXT NOT NULL DEFAULT '';
  `);
  await query(`
    ALTER TABLE tuesday_match_enrollments
    ADD COLUMN IF NOT EXISTS mood_status_at TIMESTAMPTZ;
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS tuesday_match_week_exclusions (
      id SERIAL PRIMARY KEY,
      member_id TEXT NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
      week_key TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(member_id, week_key)
    );
    CREATE INDEX IF NOT EXISTS idx_tmwe_week ON tuesday_match_week_exclusions (week_key);
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS tuesday_match_application_logs (
      id SERIAL PRIMARY KEY,
      member_id TEXT NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
      week_key TEXT NOT NULL,
      weekly_mood TEXT NOT NULL DEFAULT '',
      apply_source TEXT NOT NULL DEFAULT 'member',
      outcome TEXT NOT NULL DEFAULT 'pending',
      auto_mood_status TEXT,
      effective_mood_status TEXT,
      message TEXT NOT NULL DEFAULT '',
      auto_enroll BOOLEAN NOT NULL DEFAULT false,
      admin_note TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_tmal_week ON tuesday_match_application_logs (week_key, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_tmal_member ON tuesday_match_application_logs (member_id, created_at DESC);
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS tuesday_match_results (
      id SERIAL PRIMARY KEY,
      week_key TEXT NOT NULL,
      member_a_id TEXT NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
      member_b_id TEXT NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
      score INTEGER NOT NULL DEFAULT 0,
      reasons JSONB NOT NULL DEFAULT '[]',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(week_key, member_a_id),
      UNIQUE(week_key, member_b_id)
    );
    CREATE INDEX IF NOT EXISTS idx_tmr_week ON tuesday_match_results (week_key);
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS tuesday_match_pair_exclusions (
      member_a_id TEXT NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
      member_b_id TEXT NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
      week_key TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL DEFAULT 'no_rematch',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (member_a_id, member_b_id)
    );
    CREATE INDEX IF NOT EXISTS idx_tmpe_week ON tuesday_match_pair_exclusions (week_key);
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS tuesday_match_feedback (
      id SERIAL PRIMARY KEY,
      week_key TEXT NOT NULL,
      member_id TEXT NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
      partner_id TEXT NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
      decision TEXT NOT NULL DEFAULT 'pending',
      overall_score INTEGER,
      continue_interest BOOLEAN NOT NULL DEFAULT false,
      score_appearance INTEGER,
      score_communication INTEGER,
      score_values INTEGER,
      interested_points TEXT NOT NULL DEFAULT '',
      concern_points TEXT NOT NULL DEFAULT '',
      reject_reasons JSONB NOT NULL DEFAULT '[]',
      report_reason TEXT NOT NULL DEFAULT '',
      complaint_status TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(week_key, member_id)
    );
    CREATE INDEX IF NOT EXISTS idx_tmf_week ON tuesday_match_feedback (week_key);
    CREATE INDEX IF NOT EXISTS idx_tmf_complaint ON tuesday_match_feedback (complaint_status)
      WHERE complaint_status IS NOT NULL;
  `);
  await query(`
    ALTER TABLE tuesday_match_feedback
    ADD COLUMN IF NOT EXISTS complaint_admin_note TEXT NOT NULL DEFAULT '';
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS coal_app_users (
      id SERIAL PRIMARY KEY,
      phone VARCHAR(20) UNIQUE,
      name VARCHAR(100) NOT NULL DEFAULT '嘿！煤球君',
      city VARCHAR(50) DEFAULT '成都',
      mbti VARCHAR(10) DEFAULT 'INFJ',
      bio TEXT DEFAULT '',
      age_group VARCHAR(20) DEFAULT '95后',
      custom_color VARCHAR(30) DEFAULT '#D9FF00',
      coal_level INTEGER NOT NULL DEFAULT 1,
      coal_xp INTEGER NOT NULL DEFAULT 0,
      member_id TEXT REFERENCES members(member_id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_coal_app_users_phone ON coal_app_users (phone);
    CREATE INDEX IF NOT EXISTS idx_coal_app_users_member ON coal_app_users (member_id);
  `);
  await query(`
    INSERT INTO coal_app_users (id, name, city, mbti, bio, age_group, custom_color, coal_level, coal_xp)
    SELECT 1, '嘿！煤球君', '成都', 'INFJ', '慢热但真诚，喜欢线下认识新朋友 🖤', '95后', '#D9FF00', 1, 0
    WHERE NOT EXISTS (SELECT 1 FROM coal_app_users WHERE id = 1)
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS social_activities (
      activity_id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL DEFAULT '',
      start_at TIMESTAMPTZ NOT NULL,
      end_at TIMESTAMPTZ,
      max_participants INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'open',
      creator_member_id TEXT REFERENCES members(member_id) ON DELETE SET NULL,
      creator_name TEXT NOT NULL DEFAULT '',
      creator_phone TEXT NOT NULL DEFAULT '',
      contact_info TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_social_activities_start ON social_activities (start_at DESC);
    CREATE INDEX IF NOT EXISTS idx_social_activities_status ON social_activities (status);
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS social_activity_registrations (
      id SERIAL PRIMARY KEY,
      activity_id TEXT NOT NULL REFERENCES social_activities(activity_id) ON DELETE CASCADE,
      member_id TEXT REFERENCES members(member_id) ON DELETE SET NULL,
      member_name TEXT NOT NULL DEFAULT '',
      member_phone TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'registered',
      registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(activity_id, member_phone)
    );
    CREATE INDEX IF NOT EXISTS idx_sar_activity ON social_activity_registrations (activity_id);
    CREATE INDEX IF NOT EXISTS idx_sar_phone ON social_activity_registrations (member_phone);
  `);
}

async function listMemberPhotos(memberId) {
  const { rows } = await query(
    'SELECT * FROM member_photos WHERE member_id = $1 ORDER BY sort_order, created_at',
    [memberId]
  );
  return rows;
}

/** First photo per member (by sort_order, created_at) — single query, no N+1. */
async function listFirstMemberPhotos() {
  const { rows } = await query(`
    SELECT DISTINCT ON (member_id)
      photo_id, member_id, mime_type, face_verified, verify_score, appearance_type, verify_note
    FROM member_photos
    ORDER BY member_id, sort_order, created_at
  `);
  return rows;
}

async function insertMemberVerification(verification) {
  await query(
    `INSERT INTO member_verifications
      (verification_id, member_id, verified_at, verified_by, valid, expired, reason, message)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      verification.verification_id,
      verification.member_id,
      verification.verified_at,
      verification.verified_by,
      verification.valid,
      verification.expired,
      verification.reason,
      verification.message,
    ]
  );
}

async function hasMemberVerificationToday(memberId) {
  const id = String(memberId || '').trim();
  if (!id) return false;
  const { rows } = await query(
    `SELECT 1 FROM member_verifications
     WHERE member_id = $1 AND verified_at >= ${verificationTodayStartSql()}
     LIMIT 1`,
    [id]
  );
  return rows.length > 0;
}

const VERIFICATION_TZ = 'Asia/Shanghai';

function verificationTodayStartSql() {
  return `date_trunc('day', NOW() AT TIME ZONE '${VERIFICATION_TZ}')`;
}

async function purgeMemberVerificationsBeforeToday() {
  const { rowCount } = await query(
    `DELETE FROM member_verifications
     WHERE verified_at < ${verificationTodayStartSql()}`
  );
  return rowCount || 0;
}

/** Per-member verification totals from log table (for one-time backfill). */
async function aggregateMemberVerificationStats() {
  const { rows } = await query(`
    SELECT member_id,
           COUNT(*)::int AS verify_count,
           MAX(verified_at) AS last_verified_at
    FROM member_verifications
    GROUP BY member_id
  `);
  return rows;
}

async function listMemberVerifications(filters = {}) {
  const page = Math.max(1, parseInt(filters.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(filters.pageSize, 10) || 20));
  const offset = (page - 1) * pageSize;
  const q = String(filters.q || '').trim().toLowerCase();
  const todayOnly = filters.todayOnly !== false && filters.todayOnly !== '0';

  const where = ['1=1'];
  const params = [];
  let idx = 1;

  if (todayOnly) {
    where.push(`v.verified_at >= ${verificationTodayStartSql()}`);
  }

  const memberId = String(filters.memberId || '').trim();
  if (memberId) {
    where.push(`v.member_id = $${idx}`);
    params.push(memberId);
    idx += 1;
  }

  if (q) {
    where.push(`(
      LOWER(m.profile->>'name') LIKE $${idx}
      OR LOWER(m.profile->>'phone') LIKE $${idx}
      OR LOWER(v.member_id) LIKE $${idx}
      OR LOWER(COALESCE(m.profile->>'city', '')) LIKE $${idx}
    )`);
    params.push(`%${q}%`);
    idx += 1;
  }

  const whereSql = where.join(' AND ');
  const { rows: countRows } = await query(
    `SELECT COUNT(*)::int AS n
     FROM member_verifications v
     JOIN members m ON m.member_id = v.member_id
     WHERE ${whereSql}`,
    params
  );
  const total = countRows[0]?.n || 0;

  const { rows } = await query(
    `SELECT v.*
     FROM member_verifications v
     JOIN members m ON m.member_id = v.member_id
     WHERE ${whereSql}
     ORDER BY v.verified_at DESC
     LIMIT $${idx} OFFSET $${idx + 1}`,
    [...params, pageSize, offset]
  );
  return { rows, total, page, pageSize };
}

async function getMemberVerificationStats() {
  const todayStart = verificationTodayStartSql();
  const { rows } = await query(`
    SELECT
      COUNT(*)::int AS today,
      COUNT(*) FILTER (WHERE valid = true)::int AS today_valid,
      COUNT(*) FILTER (WHERE expired = true)::int AS today_expired,
      COUNT(*) FILTER (WHERE valid = false AND expired = false)::int AS today_invalid
    FROM member_verifications
    WHERE verified_at >= ${todayStart}
  `);
  const row = rows[0] || {};
  const today = row.today || 0;
  return {
    today,
    todayValid: row.today_valid || 0,
    todayExpired: row.today_expired || 0,
    todayInvalid: row.today_invalid || 0,
  };
}

async function deleteMemberVerification(verificationId) {
  const { rowCount } = await query(
    'DELETE FROM member_verifications WHERE verification_id = $1',
    [verificationId]
  );
  return rowCount > 0;
}

async function findMemberPhoto(memberId, photoId) {
  const { rows } = await query(
    'SELECT * FROM member_photos WHERE member_id = $1 AND photo_id = $2',
    [memberId, photoId]
  );
  return rows[0] || null;
}

async function countMemberPhotos(memberId) {
  const { rows } = await query(
    'SELECT COUNT(*)::int AS n FROM member_photos WHERE member_id = $1',
    [memberId]
  );
  return rows[0]?.n || 0;
}

async function insertMemberPhoto(photo) {
  await query(
    `INSERT INTO member_photos (
       photo_id, member_id, filename, mime_type, size_bytes, sort_order,
       face_verified, verify_score, appearance_type, verify_note
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      photo.photoId,
      photo.memberId,
      photo.filename,
      photo.mimeType,
      photo.sizeBytes,
      photo.sortOrder,
      !!photo.faceVerified,
      parseInt(photo.verifyScore, 10) || 0,
      photo.appearanceType || '',
      photo.verifyNote || '',
    ]
  );
}

async function updateMemberPhotoMeta(memberId, photoId, patch) {
  const fields = [];
  const vals = [memberId, photoId];
  let idx = 3;
  if (patch.appearanceType !== undefined) {
    fields.push(`appearance_type = $${idx++}`);
    vals.push(String(patch.appearanceType || '').slice(0, 32));
  }
  if (patch.faceVerified !== undefined) {
    fields.push(`face_verified = $${idx++}`);
    vals.push(!!patch.faceVerified);
  }
  if (patch.verifyScore !== undefined) {
    fields.push(`verify_score = $${idx++}`);
    vals.push(parseInt(patch.verifyScore, 10) || 0);
  }
  if (patch.verifyNote !== undefined) {
    fields.push(`verify_note = $${idx++}`);
    vals.push(String(patch.verifyNote || '').slice(0, 200));
  }
  if (!fields.length) return null;
  const { rows } = await query(
    `UPDATE member_photos SET ${fields.join(', ')}
     WHERE member_id = $1 AND photo_id = $2
     RETURNING *`,
    vals
  );
  return rows[0] || null;
}

async function deleteMemberPhoto(memberId, photoId) {
  const { rowCount } = await query(
    'DELETE FROM member_photos WHERE member_id = $1 AND photo_id = $2',
    [memberId, photoId]
  );
  return rowCount > 0;
}

async function deleteAllMemberPhotos(memberId) {
  await query('DELETE FROM member_photos WHERE member_id = $1', [memberId]);
}

async function isDbEmpty() {
  const { rows } = await query(`
    SELECT
      (SELECT COUNT(*)::int FROM members) AS members,
      (SELECT COUNT(*)::int FROM events) AS events
  `);
  return rows[0].members === 0 && rows[0].events === 0;
}

const REMOVED_VALUE_FIELDS = ['weekendStyle', 'selfIntro', 'idealMoment', 'worldView', 'lifePhilosophy', 'loveView'];

function stripRemovedValueFields(values) {
  if (!values || typeof values !== 'object') return {};
  const out = { ...values };
  for (const k of REMOVED_VALUE_FIELDS) delete out[k];
  return out;
}

function rowToMember(row) {
  return {
    memberId: row.member_id,
    token: row.token,
    tier: row.tier,
    status: row.status,
    registeredAt: row.registered_at?.toISOString?.() || row.registered_at,
    expiresAt: row.expires_at?.toISOString?.() || row.expires_at,
    profile: row.profile || {},
    values: stripRemovedValueFields(row.values || {}),
    match: row.match || {},
    meta: row.meta || {},
    assessment: row.assessment || undefined,
  };
}

async function getMemberConfig() {
  const { rows } = await query('SELECT * FROM member_config WHERE id = 1');
  if (!rows[0]) return null;
  const r = rows[0];
  return {
    membershipDays: r.membership_days,
    defaultTier: r.default_tier,
    adminPin: r.admin_pin,
    registrationEnabled: r.registration_enabled !== false,
    updatedAt: r.updated_at?.toISOString?.() || r.updated_at,
  };
}

async function upsertMemberConfig(config) {
  const existing = await getMemberConfig();
  const membershipDays = Math.min(3650, Math.max(7, parseInt(config.membershipDays, 10) || 90));
  const defaultTier = String(config.defaultTier || '体验会员').slice(0, 32);
  const adminPin = String(config.adminPin || '8888').slice(0, 16);
  const registrationEnabled = config.registrationEnabled !== undefined
    ? !!config.registrationEnabled
    : (existing?.registrationEnabled !== false);
  await query(
    `INSERT INTO member_config (id, membership_days, default_tier, admin_pin, registration_enabled, updated_at)
     VALUES (1, $1, $2, $3, $4, NOW())
     ON CONFLICT (id) DO UPDATE SET
       membership_days = EXCLUDED.membership_days,
       default_tier = EXCLUDED.default_tier,
       admin_pin = EXCLUDED.admin_pin,
       registration_enabled = EXCLUDED.registration_enabled,
       updated_at = NOW()`,
    [membershipDays, defaultTier, adminPin, registrationEnabled]
  );
  return getMemberConfig();
}

async function setRegistrationEnabled(enabled) {
  await ensureDefaultMemberConfig();
  await query(
    'UPDATE member_config SET registration_enabled = $1, updated_at = NOW() WHERE id = 1',
    [!!enabled]
  );
  return getMemberConfig();
}

async function ensureDefaultMemberConfig() {
  const existing = await getMemberConfig();
  if (existing) return existing;
  return upsertMemberConfig({
    membershipDays: parseInt(process.env.DEFAULT_MEMBERSHIP_DAYS, 10) || 90,
    defaultTier: '体验会员',
    adminPin: process.env.ADMIN_PIN || '8888',
  });
}

async function listMembersRaw() {
  const { rows } = await query('SELECT * FROM members ORDER BY registered_at DESC');
  return rows.map(rowToMember);
}

async function findMemberById(memberId) {
  const { rows } = await query('SELECT * FROM members WHERE member_id = $1', [memberId]);
  return rows[0] ? rowToMember(rows[0]) : null;
}

async function findMemberByPhone(phone) {
  const s = String(phone || '').trim();
  if (!/^1\d{10}$/.test(s)) return null;
  const { rows } = await query(
    `SELECT * FROM members WHERE profile->>'phone' = $1 ORDER BY registered_at DESC LIMIT 1`,
    [s]
  );
  return rows[0] ? rowToMember(rows[0]) : null;
}

async function findMembersByIdSuffix(suffix) {
  const s = String(suffix || '').trim();
  if (s.length !== 5) return [];
  const { rows } = await query(
    `SELECT * FROM members WHERE UPPER(RIGHT(member_id, 5)) = UPPER($1)
     ORDER BY registered_at DESC LIMIT 20`,
    [s]
  );
  return rows.map(rowToMember);
}

async function findMembersByPhoneSuffix(suffix) {
  const s = String(suffix || '').trim();
  if (!/^\d{4}$/.test(s)) return [];
  const { rows } = await query(
    `SELECT * FROM members
     WHERE RIGHT(REPLACE(COALESCE(profile->>'phone', ''), ' ', ''), 4) = $1
     ORDER BY registered_at DESC LIMIT 20`,
    [s]
  );
  return rows.map(rowToMember);
}

async function upsertMember(member) {
  if (member?.values) member.values = stripRemovedValueFields(member.values);
  await query(
    `INSERT INTO members (member_id, token, tier, status, registered_at, expires_at, profile, values, match, meta, assessment)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     ON CONFLICT (member_id) DO UPDATE SET
       token = EXCLUDED.token,
       tier = EXCLUDED.tier,
       status = EXCLUDED.status,
       registered_at = EXCLUDED.registered_at,
       expires_at = EXCLUDED.expires_at,
       profile = EXCLUDED.profile,
       values = EXCLUDED.values,
       match = EXCLUDED.match,
       meta = EXCLUDED.meta,
       assessment = EXCLUDED.assessment`,
    [
      member.memberId,
      member.token,
      member.tier,
      member.status,
      member.registeredAt,
      member.expiresAt,
      JSON.stringify(member.profile || {}),
      JSON.stringify(member.values || {}),
      JSON.stringify(member.match || {}),
      JSON.stringify(member.meta || {}),
      member.assessment ? JSON.stringify(member.assessment) : null,
    ]
  );
}

async function replaceAllMembers(members) {
  await query('DELETE FROM members');
  for (const m of members) {
    await upsertMember(m);
  }
}

async function deleteMemberById(memberId) {
  const { rowCount } = await query('DELETE FROM members WHERE member_id = $1', [memberId]);
  return rowCount > 0;
}

function rowToDate(r) {
  return {
    dateId: r.date_id,
    memberAId: r.member_a_id,
    memberBId: r.member_b_id,
    scheduledAt: r.scheduled_at?.toISOString?.() || r.scheduled_at,
    location: r.location,
    status: r.status,
    notes: r.notes,
    createdBy: r.created_by || '',
    createdAt: r.created_at?.toISOString?.() || r.created_at,
    updatedAt: r.updated_at?.toISOString?.() || r.updated_at,
  };
}

async function listDatesRaw() {
  const { rows } = await query('SELECT * FROM dates ORDER BY scheduled_at DESC, created_at DESC');
  return rows.map(rowToDate);
}

async function findDateById(dateId) {
  const { rows } = await query('SELECT * FROM dates WHERE date_id = $1', [dateId]);
  return rows[0] ? rowToDate(rows[0]) : null;
}

async function listUpcomingDates(windowMinutes = 30) {
  const mins = Math.min(10080, Math.max(1, parseInt(windowMinutes, 10) || 30));
  const { rows } = await query(
    `SELECT * FROM dates
     WHERE status NOT IN ('cancelled', 'completed')
       AND scheduled_at >= NOW()
       AND scheduled_at <= NOW() + make_interval(mins => $1::int)
     ORDER BY scheduled_at ASC`,
    [mins]
  );
  return rows.map(rowToDate);
}

async function upsertDate(d) {
  await query(
    `INSERT INTO dates (date_id, member_a_id, member_b_id, scheduled_at, location, status, notes, created_by, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     ON CONFLICT (date_id) DO UPDATE SET
       member_a_id = EXCLUDED.member_a_id,
       member_b_id = EXCLUDED.member_b_id,
       scheduled_at = EXCLUDED.scheduled_at,
       location = EXCLUDED.location,
       status = EXCLUDED.status,
       notes = EXCLUDED.notes,
       created_by = COALESCE(NULLIF(EXCLUDED.created_by, ''), dates.created_by),
       updated_at = EXCLUDED.updated_at`,
    [
      d.dateId,
      d.memberAId,
      d.memberBId,
      d.scheduledAt,
      d.location || '',
      d.status || 'planned',
      d.notes || '',
      d.createdBy || '',
      d.createdAt || new Date().toISOString(),
      d.updatedAt || new Date().toISOString(),
    ]
  );
}

function rowToDateInterview(r) {
  return {
    id: r.id,
    dateId: r.date_id,
    memberId: r.member_id,
    interviewNotes: r.interview_notes || '',
    satisfaction: r.satisfaction,
    followUp: r.follow_up || '',
    interviewedAt: r.interviewed_at?.toISOString?.() || r.interviewed_at || null,
    interviewer: r.interviewer || '',
    updatedAt: r.updated_at?.toISOString?.() || r.updated_at,
  };
}

async function listDateInterviews(dateId) {
  const { rows } = await query(
    'SELECT * FROM date_interviews WHERE date_id = $1 ORDER BY member_id',
    [dateId]
  );
  return rows.map(rowToDateInterview);
}

async function upsertDateInterview(rec) {
  const satisfaction = rec.satisfaction == null || rec.satisfaction === ''
    ? null
    : Math.min(5, Math.max(1, parseInt(rec.satisfaction, 10)));
  await query(
    `INSERT INTO date_interviews (date_id, member_id, interview_notes, satisfaction, follow_up, interviewed_at, interviewer, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,NOW())
     ON CONFLICT (date_id, member_id) DO UPDATE SET
       interview_notes = EXCLUDED.interview_notes,
       satisfaction = EXCLUDED.satisfaction,
       follow_up = EXCLUDED.follow_up,
       interviewed_at = EXCLUDED.interviewed_at,
       interviewer = EXCLUDED.interviewer,
       updated_at = NOW()`,
    [
      rec.dateId,
      rec.memberId,
      rec.interviewNotes || '',
      satisfaction,
      rec.followUp || '',
      rec.interviewedAt || new Date().toISOString(),
      rec.interviewer || '',
    ]
  );
  const { rows } = await query(
    'SELECT * FROM date_interviews WHERE date_id = $1 AND member_id = $2',
    [rec.dateId, rec.memberId]
  );
  return rows[0] ? rowToDateInterview(rows[0]) : null;
}

async function deleteDateById(dateId) {
  const { rowCount } = await query('DELETE FROM dates WHERE date_id = $1', [dateId]);
  return rowCount > 0;
}

function normalizeEventConfig(row) {
  if (!row) return null;
  const maxPeople = Math.min(40, Math.max(6, parseInt(row.max_people, 10) || 24));
  let maleCount = Math.min(maxPeople - 1, Math.max(1, parseInt(row.male_count, 10) || 12));
  if (maleCount >= maxPeople) maleCount = maxPeople - 1;
  const status = row.status === 'open' || row.status === 'closed' ? row.status : 'open';
  return {
    eventId: row.event_id,
    title: String(row.title || row.event_id).slice(0, 64),
    maxPeople,
    maxPick: Math.min(5, Math.max(1, parseInt(row.max_pick, 10) || 3)),
    maleCount,
    femaleCount: maxPeople - maleCount,
    status,
    active: status === 'open',
    openedAt: row.opened_at?.toISOString?.() || row.opened_at || null,
    selectDurationHours: Math.min(
      24,
      Math.max(1, parseInt(row.select_duration_hours, 10) || 4)
    ),
    selectDeadline: row.select_deadline?.toISOString?.() || row.select_deadline || null,
    createdAt: row.created_at?.toISOString?.() || row.created_at,
    updatedAt: row.updated_at?.toISOString?.() || row.updated_at,
  };
}

async function getEventConfig(eventId) {
  const { rows } = await query('SELECT * FROM events WHERE event_id = $1', [eventId]);
  return normalizeEventConfig(rows[0]);
}

async function hasEventConfig(eventId) {
  const { rows } = await query('SELECT 1 FROM events WHERE event_id = $1', [eventId]);
  return rows.length > 0;
}

async function upsertEventConfig(config) {
  const maxPeople = Math.min(40, Math.max(6, parseInt(config.maxPeople, 10) || 24));
  const maxPick = Math.min(5, Math.max(1, parseInt(config.maxPick, 10) || 3));
  let maleCount = Math.min(maxPeople - 1, Math.max(1, parseInt(config.maleCount, 10) || Math.floor(maxPeople / 2)));
  if (maleCount >= maxPeople) maleCount = maxPeople - 1;
  const status = config.status === 'open' || config.status === 'closed' ? config.status : 'closed';
  const existing = await getEventConfig(config.eventId);
  const reopening = status === 'open' && existing?.status === 'closed';
  const selectDurationHours = config.selectDurationHours !== undefined
    ? Math.min(24, Math.max(1, parseInt(config.selectDurationHours, 10) || 4))
    : (existing?.selectDurationHours || 4);
  let selectDeadline = existing?.selectDeadline ?? null;
  if (config.selectDeadline !== undefined) {
    selectDeadline = config.selectDeadline;
  }
  const deadlineIso = selectDeadline ? new Date(selectDeadline).toISOString() : null;
  const prevDeadlineIso = existing?.selectDeadline
    ? new Date(existing.selectDeadline).toISOString()
    : null;
  const deadlineChanged = config.selectDeadline !== undefined && deadlineIso !== prevDeadlineIso;
  const durationChanged = config.selectDurationHours !== undefined
    && selectDurationHours !== (existing?.selectDurationHours || 4);
  const resetPickWindow = !!config.resetPickWindow
    || (status === 'open' && (deadlineChanged || durationChanged));
  const openedAt = (reopening || resetPickWindow)
    ? new Date().toISOString()
    : (existing?.openedAt || (status === 'open' ? new Date().toISOString() : null));
  await query(
    `INSERT INTO events (event_id, title, max_people, max_pick, male_count, status, opened_at, select_duration_hours, select_deadline, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NOW())
     ON CONFLICT (event_id) DO UPDATE SET
       title = EXCLUDED.title,
       max_people = EXCLUDED.max_people,
       max_pick = EXCLUDED.max_pick,
       male_count = EXCLUDED.male_count,
       status = EXCLUDED.status,
       opened_at = CASE
         WHEN EXCLUDED.opened_at IS NOT NULL
           AND EXCLUDED.opened_at IS DISTINCT FROM events.opened_at THEN EXCLUDED.opened_at
         WHEN EXCLUDED.status = 'open' AND events.opened_at IS NULL THEN EXCLUDED.opened_at
         ELSE events.opened_at
       END,
       select_duration_hours = EXCLUDED.select_duration_hours,
       select_deadline = EXCLUDED.select_deadline,
       updated_at = NOW()`,
    [
      config.eventId,
      String(config.title || config.eventId).slice(0, 64),
      maxPeople,
      maxPick,
      maleCount,
      status,
      openedAt,
      selectDurationHours,
      selectDeadline,
      existing?.createdAt || new Date().toISOString(),
    ]
  );
  return getEventConfig(config.eventId);
}

async function setEventStatus(eventId, status) {
  const next = status === 'open' || status === 'closed' ? status : null;
  if (!next) return null;
  const { rowCount } = await query(
    `UPDATE events SET status = $2,
     opened_at = CASE
       WHEN $2 = 'open' AND status = 'closed' THEN NOW()
       WHEN $2 = 'open' AND opened_at IS NULL THEN NOW()
       ELSE opened_at
     END,
     updated_at = NOW() WHERE event_id = $1`,
    [eventId, next]
  );
  if (!rowCount) return null;
  return getEventConfig(eventId);
}

async function deleteEvent(eventId) {
  await query('DELETE FROM event_submissions WHERE event_id = $1', [eventId]);
  await query('DELETE FROM events WHERE event_id = $1', [eventId]);
}

async function listSubmissions(eventId) {
  const { rows } = await query(
    'SELECT * FROM event_submissions WHERE event_id = $1 ORDER BY from_num',
    [eventId]
  );
  return rows.map((r) => ({
    eventId,
    from: r.from_num,
    gender: r.gender,
    picks: r.picks || [],
    vibeTags: r.vibe_tags || [],
    personalityTags: r.personality_tags || [],
    timestamp: r.submitted_at?.toISOString?.() || r.submitted_at,
    memberId: r.member_id || null,
    memberLink: r.member_link || null,
  }));
}

async function linkSubmissionMember(eventId, fromNum, member) {
  const num = parseInt(fromNum, 10);
  if (isNaN(num) || num < 1) return { error: '无效编号' };
  const list = await listSubmissions(eventId);
  const sub = list.find((s) => s.from === num);
  if (!sub) {
    return { error: `编号 ${num} 尚未提交互选，请先完成心动互选` };
  }
  const profile = member?.profile || {};
  if (sub.gender && profile.gender && sub.gender !== profile.gender) {
    return { error: '资料性别与互选编号不一致，请核对' };
  }
  const memberLink = {
    name: profile.name || '',
    wechat: profile.wechat || '',
    phone: profile.phone || '',
    linkedAt: new Date().toISOString(),
  };
  const { rowCount } = await query(
    `UPDATE event_submissions SET member_id = $3, member_link = $4::jsonb
     WHERE event_id = $1 AND from_num = $2`,
    [eventId, num, member.memberId, JSON.stringify(memberLink)]
  );
  if (!rowCount) return { error: '绑定失败' };
  return {
    ok: true,
    submission: { ...sub, memberId: member.memberId, memberLink },
  };
}

async function linkSubmissionPhoneOnly(eventId, fromNum, phone) {
  const normalized = String(phone || '').replace(/\s/g, '');
  if (!/^1\d{10}$/.test(normalized)) return { error: '请填写正确的手机号' };
  const num = parseInt(fromNum, 10);
  if (isNaN(num) || num < 1) return { error: '无效编号' };
  const list = await listSubmissions(eventId);
  const sub = list.find((s) => s.from === num);
  if (!sub) {
    return { error: `编号 ${num} 尚未提交互选，请先完成心动互选` };
  }
  const memberLink = {
    name: '',
    wechat: '',
    phone: normalized,
    linkedAt: new Date().toISOString(),
    profilePending: true,
  };
  const { rowCount } = await query(
    `UPDATE event_submissions SET member_id = NULL, member_link = $3::jsonb
     WHERE event_id = $1 AND from_num = $2`,
    [eventId, num, JSON.stringify(memberLink)]
  );
  if (!rowCount) return { error: '绑定失败' };
  return { ok: true, submission: { ...sub, memberId: null, memberLink } };
}

function normalizeClaimPhone(phone) {
  return String(phone || '').replace(/\s/g, '');
}

async function getEventNumberClaim(eventId, fromNum) {
  const num = parseInt(fromNum, 10);
  if (isNaN(num) || num < 1) return null;
  const { rows } = await query(
    'SELECT * FROM event_number_claims WHERE event_id = $1 AND from_num = $2',
    [eventId, num]
  );
  const r = rows[0];
  if (!r) return null;
  return {
    eventId,
    from: r.from_num,
    phone: r.phone,
    gender: r.gender || null,
    memberId: r.member_id || null,
    claimedAt: r.claimed_at?.toISOString?.() || r.claimed_at,
  };
}

async function getEventNumberClaimByPhone(eventId, phone) {
  const normalized = normalizeClaimPhone(phone);
  if (!/^1\d{10}$/.test(normalized)) return null;
  const { rows } = await query(
    'SELECT * FROM event_number_claims WHERE event_id = $1 AND phone = $2',
    [eventId, normalized]
  );
  const r = rows[0];
  if (!r) return null;
  return {
    eventId,
    from: r.from_num,
    phone: r.phone,
    gender: r.gender || null,
    memberId: r.member_id || null,
    claimedAt: r.claimed_at?.toISOString?.() || r.claimed_at,
  };
}

async function claimEventNumber(eventId, fromNum, phone, gender) {
  const normalized = normalizeClaimPhone(phone);
  if (!/^1\d{10}$/.test(normalized)) return { error: '请填写正确的 11 位手机号' };
  const num = parseInt(fromNum, 10);
  if (isNaN(num) || num < 1) return { error: '无效编号' };

  const preset = await getEventNumberPreset(eventId, num);
  const presetAuthorized = !!(preset && preset.phone === normalized);

  const phoneClaim = await getEventNumberClaimByPhone(eventId, normalized);
  if (phoneClaim && phoneClaim.from !== num) {
    if (!presetAuthorized) {
      return { error: '该手机号已绑定其他编号' };
    }
    await query(
      'DELETE FROM event_number_claims WHERE event_id = $1 AND from_num = $2',
      [eventId, phoneClaim.from]
    );
  }

  const existing = await getEventNumberClaim(eventId, num);
  if (existing && existing.phone !== normalized && !presetAuthorized) {
    return { error: '该编号已被其他手机号绑定' };
  }

  const list = await listSubmissions(eventId);
  const sub = list.find((s) => s.from === num);
  const boundPhone = normalizeClaimPhone(sub?.memberLink?.phone);
  if (boundPhone && boundPhone !== normalized && !presetAuthorized) {
    return { error: '该编号已绑定其他手机号' };
  }

  const member = await findMemberByPhone(normalized);
  const memberId = member?.memberId || null;

  await query(
    `INSERT INTO event_number_claims (event_id, from_num, phone, gender, member_id, claimed_at)
     VALUES ($1, $2, $3, $4, $5, NOW())
     ON CONFLICT (event_id, from_num) DO UPDATE SET
       phone = EXCLUDED.phone,
       gender = COALESCE(EXCLUDED.gender, event_number_claims.gender),
       member_id = COALESCE(EXCLUDED.member_id, event_number_claims.member_id),
       claimed_at = NOW()`,
    [eventId, num, normalized, gender || null, memberId]
  );

  const claim = await getEventNumberClaim(eventId, num);
  return { ok: true, claim, member: member || null };
}

async function getEventNumberPreset(eventId, fromNum) {
  const num = parseInt(fromNum, 10);
  if (isNaN(num) || num < 1) return null;
  const { rows } = await query(
    'SELECT * FROM event_number_presets WHERE event_id = $1 AND from_num = $2',
    [eventId, num]
  );
  const r = rows[0];
  if (!r) return null;
  return {
    eventId,
    from: r.from_num,
    phone: r.phone,
    gender: r.gender,
    updatedAt: r.updated_at?.toISOString?.() || r.updated_at,
  };
}

async function listEventNumberPresets(eventId) {
  const { rows } = await query(
    'SELECT * FROM event_number_presets WHERE event_id = $1 ORDER BY from_num',
    [eventId]
  );
  return rows.map((r) => ({
    eventId,
    from: r.from_num,
    phone: r.phone,
    gender: r.gender,
    updatedAt: r.updated_at?.toISOString?.() || r.updated_at,
  }));
}

async function replaceEventNumberPresets(eventId, presets) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM event_number_presets WHERE event_id = $1', [eventId]);
    for (const p of presets) {
      await client.query(
        `INSERT INTO event_number_presets (event_id, from_num, phone, gender, updated_at)
         VALUES ($1, $2, $3, $4, NOW())`,
        [eventId, p.from, p.phone, p.gender]
      );
      await client.query(
        `DELETE FROM event_number_claims
         WHERE event_id = $1 AND from_num = $2 AND phone <> $3`,
        [eventId, p.from, p.phone]
      );
      await client.query(
        `DELETE FROM event_number_claims
         WHERE event_id = $1 AND phone = $2 AND from_num <> $3`,
        [eventId, p.phone, p.from]
      );
    }
    await client.query('COMMIT');
    return listEventNumberPresets(eventId);
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

async function verifyEventNumberPhone(eventId, fromNum, phone) {
  const normalized = normalizeClaimPhone(phone);
  if (!/^1\d{10}$/.test(normalized)) {
    return { ok: false, error: '请提供绑定的手机号', code: 'PHONE_REQUIRED' };
  }
  const num = parseInt(fromNum, 10);
  if (isNaN(num) || num < 1) {
    return { ok: false, error: '无效编号' };
  }

  const preset = await getEventNumberPreset(eventId, num);
  if (preset && preset.phone !== normalized) {
    return { ok: false, error: '手机号与编号预设不匹配', code: 'PHONE_MISMATCH' };
  }
  const presetAuthorized = !!(preset && preset.phone === normalized);

  const claim = await getEventNumberClaim(eventId, num);
  if (claim) {
    if (claim.phone !== normalized) {
      if (presetAuthorized) {
        return { ok: true, preset, reclaim: true };
      }
      return { ok: false, error: '手机号与编号不匹配', code: 'PHONE_MISMATCH' };
    }
    return { ok: true, claim, preset: preset || null };
  }

  const list = await listSubmissions(eventId);
  const sub = list.find((s) => s.from === num);
  if (sub) {
    const boundPhone = normalizeClaimPhone(sub.memberLink?.phone);
    if (boundPhone) {
      if (boundPhone !== normalized) {
        if (presetAuthorized) {
          return { ok: true, preset, reclaim: true };
        }
        return { ok: false, error: '手机号与编号不匹配', code: 'PHONE_MISMATCH' };
      }
      return { ok: true, submission: sub, preset: preset || null };
    }
    if (preset) {
      return { ok: true, preset };
    }
    return { ok: false, error: '请先绑定手机号验证身份', code: 'PHONE_REQUIRED' };
  }

  if (preset) {
    return { ok: true, preset };
  }

  return { ok: true, unclaimed: true };
}

async function insertSubmission(sub) {
  await query(
    `INSERT INTO event_submissions (event_id, from_num, gender, picks, vibe_tags, personality_tags, submitted_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [
      sub.eventId,
      sub.from,
      sub.gender,
      JSON.stringify(sub.picks),
      JSON.stringify(sub.vibeTags || []),
      '[]',
      sub.timestamp,
    ]
  );
}

async function updateSubmissionVibeTags(eventId, fromNum, vibeTags) {
  const { rowCount } = await query(
    `UPDATE event_submissions SET vibe_tags = $3::jsonb
     WHERE event_id = $1 AND from_num = $2`,
    [eventId, fromNum, JSON.stringify(vibeTags || [])]
  );
  return rowCount > 0;
}

async function deleteSubmission(eventId, fromNum) {
  const num = parseInt(fromNum, 10);
  if (isNaN(num) || num < 1) return { deleted: false, submissionRemoved: false, claimRemoved: false };
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const subResult = await client.query(
      'DELETE FROM event_submissions WHERE event_id = $1 AND from_num = $2',
      [eventId, num]
    );
    const claimResult = await client.query(
      'DELETE FROM event_number_claims WHERE event_id = $1 AND from_num = $2',
      [eventId, num]
    );
    await client.query('COMMIT');
    const submissionRemoved = subResult.rowCount > 0;
    const claimRemoved = claimResult.rowCount > 0;
    return {
      deleted: submissionRemoved || claimRemoved,
      submissionRemoved,
      claimRemoved,
    };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

async function clearSubmissions(eventId) {
  await query('DELETE FROM event_submissions WHERE event_id = $1', [eventId]);
  await query('DELETE FROM event_number_claims WHERE event_id = $1', [eventId]);
}

async function upsertAssessmentMatchInterest(record) {
  const { rows } = await query(
    `INSERT INTO assessment_match_interests
      (member_id, target_member_id, rank, match_score, event_id, event_number, context, clicked_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, COALESCE($8::timestamptz, NOW()))
     ON CONFLICT (member_id, target_member_id) DO UPDATE SET
       rank = EXCLUDED.rank,
       match_score = EXCLUDED.match_score,
       event_id = EXCLUDED.event_id,
       event_number = EXCLUDED.event_number,
       context = EXCLUDED.context,
       clicked_at = EXCLUDED.clicked_at
     RETURNING *`,
    [
      record.memberId,
      record.targetMemberId,
      record.rank,
      record.matchScore ?? null,
      record.eventId || null,
      record.eventNumber ?? null,
      JSON.stringify(record.context || {}),
      record.clickedAt || null,
    ]
  );
  return rows[0];
}

function buildAssessmentMatchInterestWhere(opts = {}) {
  const params = [];
  const clauses = [];
  if (opts.since) {
    params.push(opts.since);
    clauses.push(`i.clicked_at >= $${params.length}::timestamptz`);
  }
  if (opts.dateFrom) {
    params.push(opts.dateFrom);
    clauses.push(`i.clicked_at >= $${params.length}::date`);
  }
  if (opts.dateTo) {
    params.push(opts.dateTo);
    clauses.push(`i.clicked_at < ($${params.length}::date + interval '1 day')`);
  }
  if (opts.rank != null && opts.rank !== '') {
    const rank = parseInt(opts.rank, 10);
    if (!isNaN(rank)) {
      params.push(rank);
      clauses.push(`i.rank = $${params.length}`);
    }
  }
  if (opts.status) {
    params.push(String(opts.status));
    clauses.push(`i.status = $${params.length}`);
  }
  if (opts.processedOnly) {
    clauses.push(`i.status <> 'pending'`);
  }
  if (opts.todayOnly) {
    clauses.push(`i.clicked_at >= CURRENT_DATE`);
  }
  const q = opts.q != null ? String(opts.q).trim() : '';
  if (q) {
    params.push(`%${q.replace(/[%_\\]/g, '\\$&')}%`);
    const n = params.length;
    clauses.push(`(
      i.member_id ILIKE $${n}
      OR i.target_member_id ILIKE $${n}
      OR COALESCE(i.notes, '') ILIKE $${n}
      OR COALESCE(i.event_id, '') ILIKE $${n}
      OR COALESCE(ma.profile->>'name', '') ILIKE $${n}
      OR COALESCE(ma.profile->>'phone', '') ILIKE $${n}
      OR COALESCE(ma.profile->>'gender', '') ILIKE $${n}
      OR COALESCE(mb.profile->>'name', '') ILIKE $${n}
      OR COALESCE(mb.profile->>'gender', '') ILIKE $${n}
    )`);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  return { where, params };
}

const ASSESSMENT_INTEREST_FROM = `
  FROM assessment_match_interests i
  LEFT JOIN members ma ON ma.member_id = i.member_id
  LEFT JOIN members mb ON mb.member_id = i.target_member_id`;

async function countAssessmentMatchInterests(opts = {}) {
  const { where, params } = buildAssessmentMatchInterestWhere(opts);
  const { rows } = await query(
    `SELECT COUNT(*)::int AS cnt ${ASSESSMENT_INTEREST_FROM} ${where}`,
    params
  );
  return rows[0]?.cnt ?? 0;
}

async function listAssessmentMatchInterests(opts = {}) {
  const page = Math.max(1, parseInt(opts.page, 10) || 1);
  const legacyLimit = parseInt(opts.limit, 10);
  const pageSize = Math.min(
    100,
    Math.max(1, parseInt(opts.pageSize, 10) || (legacyLimit > 0 ? legacyLimit : 20))
  );
  const offset = (page - 1) * pageSize;
  const { where, params } = buildAssessmentMatchInterestWhere(opts);
  const limitIdx = params.length + 1;
  const offsetIdx = params.length + 2;
  const { rows } = await query(
    `SELECT i.*,
            ma.profile AS member_profile,
            mb.profile AS target_profile
     ${ASSESSMENT_INTEREST_FROM}
     ${where}
     ORDER BY i.clicked_at DESC
     LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
    [...params, pageSize, offset]
  );
  return rows;
}

async function listAssessmentMatchInterestsByMember(memberId) {
  const { rows } = await query(
    `SELECT target_member_id, rank, status, clicked_at
     FROM assessment_match_interests
     WHERE member_id = $1
     ORDER BY clicked_at DESC`,
    [memberId]
  );
  return rows;
}

async function findAssessmentMatchInterestById(id) {
  const { rows } = await query(
    `SELECT i.*,
            ma.profile AS member_profile,
            mb.profile AS target_profile
     FROM assessment_match_interests i
     LEFT JOIN members ma ON ma.member_id = i.member_id
     LEFT JOIN members mb ON mb.member_id = i.target_member_id
     WHERE i.id = $1`,
    [id]
  );
  return rows[0] || null;
}

async function updateAssessmentMatchInterest(id, patch) {
  const fields = [];
  const params = [id];
  if (patch.status != null) {
    params.push(String(patch.status));
    fields.push(`status = $${params.length}`);
    if (patch.status !== 'pending') {
      params.push(patch.processedAt || new Date().toISOString());
      fields.push(`processed_at = $${params.length}::timestamptz`);
      params.push(patch.processedBy || 'admin');
      fields.push(`processed_by = $${params.length}`);
    } else {
      fields.push('processed_at = NULL');
      fields.push(`processed_by = ''`);
    }
  }
  if (patch.notes != null) {
    params.push(String(patch.notes));
    fields.push(`notes = $${params.length}`);
  }
  if (!fields.length) return null;
  const { rows } = await query(
    `UPDATE assessment_match_interests SET ${fields.join(', ')} WHERE id = $1 RETURNING *`,
    params
  );
  return rows[0] || null;
}

async function upsertTuesdayMatchEnrollment(memberId, weekKey, opts = {}) {
  const options = typeof opts === 'string' || opts == null
    ? { weeklyMood: opts }
    : opts;
  const mood = options.weeklyMood != null ? String(options.weeklyMood).trim().slice(0, 120) : '';
  const moodStatus = ['ok', 'warn', 'blocked'].includes(options.moodStatus) ? options.moodStatus : 'ok';
  const moodSource = options.moodStatusSource === 'admin' ? 'admin' : 'auto';
  const moodNote = options.moodStatusNote != null ? String(options.moodStatusNote).trim().slice(0, 200) : '';
  const moodAt = options.moodStatusAt || (options.moodStatusSource ? new Date().toISOString() : null);

  await query(
    `INSERT INTO tuesday_match_enrollments (
       member_id, week_key, weekly_mood, mood_status, mood_status_source, mood_status_note, mood_status_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (member_id, week_key) DO UPDATE SET
       enrolled_at = NOW(),
       weekly_mood = CASE WHEN EXCLUDED.weekly_mood <> '' THEN EXCLUDED.weekly_mood ELSE tuesday_match_enrollments.weekly_mood END,
       mood_status = CASE
         WHEN EXCLUDED.mood_status_source = 'admin' THEN EXCLUDED.mood_status
         WHEN tuesday_match_enrollments.mood_status_source = 'admin' THEN tuesday_match_enrollments.mood_status
         ELSE EXCLUDED.mood_status
       END,
       mood_status_source = CASE
         WHEN EXCLUDED.mood_status_source = 'admin' THEN 'admin'
         WHEN tuesday_match_enrollments.mood_status_source = 'admin' THEN 'admin'
         ELSE 'auto'
       END,
       mood_status_note = CASE
         WHEN EXCLUDED.mood_status_source = 'admin' THEN EXCLUDED.mood_status_note
         WHEN tuesday_match_enrollments.mood_status_source = 'admin' THEN tuesday_match_enrollments.mood_status_note
         ELSE EXCLUDED.mood_status_note
       END,
       mood_status_at = CASE
         WHEN EXCLUDED.mood_status_source = 'admin' THEN EXCLUDED.mood_status_at
         WHEN tuesday_match_enrollments.mood_status_source = 'admin' THEN tuesday_match_enrollments.mood_status_at
         ELSE EXCLUDED.mood_status_at
       END`,
    [memberId, weekKey, mood, moodStatus, moodSource, moodNote, moodAt]
  );
}

async function getTuesdayMatchEnrollment(memberId, weekKey) {
  const { rows } = await query(
    'SELECT * FROM tuesday_match_enrollments WHERE member_id = $1 AND week_key = $2 LIMIT 1',
    [memberId, weekKey]
  );
  return rows[0] || null;
}

async function setTuesdayMatchEnrollmentMoodStatus(memberId, weekKey, { moodStatus, moodStatusNote }) {
  const status = ['ok', 'warn', 'blocked'].includes(moodStatus) ? moodStatus : null;
  if (!status) return null;
  const note = moodStatusNote != null ? String(moodStatusNote).trim().slice(0, 200) : '';
  const { rows } = await query(
    `UPDATE tuesday_match_enrollments SET
       mood_status = $3,
       mood_status_source = 'admin',
       mood_status_note = $4,
       mood_status_at = NOW()
     WHERE member_id = $1 AND week_key = $2
     RETURNING *`,
    [memberId, weekKey, status, note]
  );
  return rows[0] || null;
}

async function insertTuesdayMatchApplicationLog(entry) {
  const { rows } = await query(
    `INSERT INTO tuesday_match_application_logs (
       member_id, week_key, weekly_mood, apply_source, outcome,
       auto_mood_status, effective_mood_status, message, auto_enroll, admin_note
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     RETURNING *`,
    [
      entry.memberId,
      entry.weekKey,
      String(entry.weeklyMood || '').slice(0, 120),
      String(entry.applySource || 'member').slice(0, 16),
      String(entry.outcome || 'pending').slice(0, 24),
      entry.autoMoodStatus || null,
      entry.effectiveMoodStatus || null,
      String(entry.message || '').slice(0, 500),
      !!entry.autoEnroll,
      String(entry.adminNote || '').slice(0, 200),
    ]
  );
  return rows[0];
}

async function listTuesdayMatchApplicationLogs(weekKey, limit = 100) {
  const lim = Math.min(200, Math.max(1, parseInt(limit, 10) || 100));
  const { rows } = await query(
    `SELECT * FROM tuesday_match_application_logs
     WHERE week_key = $1
     ORDER BY created_at DESC
     LIMIT $2`,
    [weekKey, lim]
  );
  return rows;
}

async function deleteTuesdayMatchEnrollment(memberId, weekKey) {
  const result = await query(
    'DELETE FROM tuesday_match_enrollments WHERE member_id = $1 AND week_key = $2',
    [memberId, weekKey]
  );
  return (result.rowCount || 0) > 0;
}

async function deleteTuesdayMatchResultForMember(memberId, weekKey) {
  await query(
    `DELETE FROM tuesday_match_results
     WHERE week_key = $1 AND (member_a_id = $2 OR member_b_id = $2)`,
    [weekKey, memberId]
  );
}

async function deleteTuesdayMatchResultsByIds(weekKey, ids) {
  const idList = [...new Set((ids || [])
    .map((id) => parseInt(id, 10))
    .filter((n) => Number.isInteger(n) && n > 0))];
  if (!idList.length) return 0;
  const result = await query(
    'DELETE FROM tuesday_match_results WHERE week_key = $1 AND id = ANY($2::int[])',
    [weekKey, idList]
  );
  return result.rowCount || 0;
}

async function isTuesdayMatchEnrolled(memberId, weekKey) {
  const { rows } = await query(
    'SELECT 1 FROM tuesday_match_enrollments WHERE member_id = $1 AND week_key = $2 LIMIT 1',
    [memberId, weekKey]
  );
  return rows.length > 0;
}

async function listTuesdayMatchEnrollments(weekKey) {
  const { rows } = await query(
    'SELECT * FROM tuesday_match_enrollments WHERE week_key = $1 ORDER BY enrolled_at',
    [weekKey]
  );
  return rows;
}

async function clearTuesdayMatchResults(weekKey) {
  await query('DELETE FROM tuesday_match_results WHERE week_key = $1', [weekKey]);
}

async function deleteTuesdayMatchResultsByIds(weekKey, ids) {
  const numericIds = [...new Set((ids || [])
    .map((id) => parseInt(id, 10))
    .filter((n) => Number.isInteger(n) && n > 0))];
  if (!numericIds.length) return 0;
  const result = await query(
    `DELETE FROM tuesday_match_results
     WHERE week_key = $1 AND id = ANY($2::int[])`,
    [weekKey, numericIds],
  );
  return result.rowCount || 0;
}

async function insertTuesdayMatchResult({ weekKey, memberAId, memberBId, score, reasons }) {
  const { rows } = await query(
    `INSERT INTO tuesday_match_results (week_key, member_a_id, member_b_id, score, reasons)
     VALUES ($1, $2, $3, $4, $5::jsonb)
     RETURNING *`,
    [weekKey, memberAId, memberBId, score, JSON.stringify(reasons || [])]
  );
  return rows[0];
}

async function findTuesdayMatchResultForMember(memberId, weekKey) {
  const { rows } = await query(
    `SELECT * FROM tuesday_match_results
     WHERE week_key = $1 AND (member_a_id = $2 OR member_b_id = $2)
     LIMIT 1`,
    [weekKey, memberId]
  );
  return rows[0] || null;
}

async function listTuesdayMatchResultsForMember(memberId, beforeWeekKey) {
  const id = String(memberId || '').trim();
  if (!id) return [];
  const params = [id];
  let sql = `SELECT * FROM tuesday_match_results
     WHERE (member_a_id = $1 OR member_b_id = $1)`;
  if (beforeWeekKey) {
    params.push(String(beforeWeekKey).slice(0, 16));
    sql += ' AND week_key < $2';
  }
  sql += ' ORDER BY week_key DESC';
  const { rows } = await query(sql, params);
  return rows;
}

async function hasTuesdayMatchResults(weekKey) {
  const { rows } = await query(
    'SELECT 1 FROM tuesday_match_results WHERE week_key = $1 LIMIT 1',
    [weekKey]
  );
  return rows.length > 0;
}

async function listTuesdayMatchResults(weekKey) {
  const { rows } = await query(
    'SELECT * FROM tuesday_match_results WHERE week_key = $1 ORDER BY score DESC, created_at',
    [weekKey]
  );
  return rows;
}

function tuesdayMatchPairKey(memberAId, memberBId) {
  const a = String(memberAId);
  const b = String(memberBId);
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function parseFeedbackRejectReasons(raw) {
  if (Array.isArray(raw)) return raw;
  try {
    return JSON.parse(raw || '[]');
  } catch {
    return [];
  }
}

function isBothOnlyBusyConsentReject(aFb, bFb) {
  if (!aFb || aFb.decision !== 'reject') return false;
  if (!bFb || bFb.decision !== 'reject') return false;
  const aReasons = parseFeedbackRejectReasons(aFb.reject_reasons);
  const bReasons = parseFeedbackRejectReasons(bFb.reject_reasons);
  return aReasons.length === 1 && aReasons[0] === 'consent_busy'
    && bReasons.length === 1 && bReasons[0] === 'consent_busy';
}

async function upsertTuesdayMatchPairExclusion(memberAId, memberBId, weekKey, reason = 'no_rematch') {
  const a = String(memberAId);
  const b = String(memberBId);
  const [small, large] = a < b ? [a, b] : [b, a];
  await query(
    `INSERT INTO tuesday_match_pair_exclusions (member_a_id, member_b_id, week_key, reason)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (member_a_id, member_b_id) DO UPDATE SET
       week_key = EXCLUDED.week_key,
       reason = EXCLUDED.reason,
       updated_at = NOW()`,
    [small, large, String(weekKey || '').slice(0, 16), reason],
  );
}

/** 历史配对键（小id|大id），用于排除曾匹配过的组合 */
async function listTuesdayMatchHistoricalPairKeys(excludeWeekKey = null) {
  let sql = 'SELECT member_a_id, member_b_id FROM tuesday_match_results';
  const params = [];
  if (excludeWeekKey) {
    params.push(String(excludeWeekKey).slice(0, 16));
    sql += ' WHERE week_key <> $1';
  }
  const { rows } = await query(sql, params);
  return rows.map((r) => tuesdayMatchPairKey(r.member_a_id, r.member_b_id));
}

/** 匹配引擎排除键：显式不再匹配 + 历史配对（双方仅「有事无法赴约」时可再次配对） */
async function listTuesdayMatchBlockedPairKeys(excludeWeekKey = null) {
  const keys = new Set();
  const { rows: exRows } = await query(
    'SELECT member_a_id, member_b_id FROM tuesday_match_pair_exclusions',
  );
  for (const r of exRows) {
    keys.add(tuesdayMatchPairKey(r.member_a_id, r.member_b_id));
  }

  let sql = 'SELECT week_key, member_a_id, member_b_id FROM tuesday_match_results';
  const params = [];
  if (excludeWeekKey) {
    params.push(String(excludeWeekKey).slice(0, 16));
    sql += ' WHERE week_key <> $1';
  }
  const { rows: results } = await query(sql, params);
  for (const r of results) {
    const aFb = await getTuesdayMatchFeedback(r.member_a_id, r.week_key);
    const bFb = await getTuesdayMatchFeedback(r.member_b_id, r.week_key);
    if (isBothOnlyBusyConsentReject(aFb, bFb)) continue;
    keys.add(tuesdayMatchPairKey(r.member_a_id, r.member_b_id));
  }
  return [...keys];
}

async function getTuesdayMatchFeedback(memberId, weekKey) {
  const { rows } = await query(
    'SELECT * FROM tuesday_match_feedback WHERE member_id = $1 AND week_key = $2 LIMIT 1',
    [memberId, weekKey]
  );
  return rows[0] || null;
}

async function upsertTuesdayMatchFeedback(entry) {
  const rejectReasons = JSON.stringify(entry.rejectReasons || []);
  const { rows } = await query(
    `INSERT INTO tuesday_match_feedback (
       week_key, member_id, partner_id, decision, overall_score, continue_interest,
       score_appearance, score_communication, score_values,
       interested_points, concern_points, reject_reasons, report_reason, complaint_status
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$14)
     ON CONFLICT (week_key, member_id) DO UPDATE SET
       partner_id = EXCLUDED.partner_id,
       decision = EXCLUDED.decision,
       overall_score = EXCLUDED.overall_score,
       continue_interest = EXCLUDED.continue_interest,
       score_appearance = EXCLUDED.score_appearance,
       score_communication = EXCLUDED.score_communication,
       score_values = EXCLUDED.score_values,
       interested_points = EXCLUDED.interested_points,
       concern_points = EXCLUDED.concern_points,
       reject_reasons = EXCLUDED.reject_reasons,
       report_reason = EXCLUDED.report_reason,
       complaint_status = EXCLUDED.complaint_status,
       updated_at = NOW()
     RETURNING *`,
    [
      entry.weekKey,
      entry.memberId,
      entry.partnerId,
      entry.decision,
      entry.overallScore ?? null,
      !!entry.continueInterest,
      entry.scoreAppearance ?? null,
      entry.scoreCommunication ?? null,
      entry.scoreValues ?? null,
      entry.interestedPoints || '',
      entry.concernPoints || '',
      rejectReasons,
      entry.reportReason || '',
      entry.complaintStatus || null,
    ]
  );
  return rows[0];
}

async function listTuesdayMatchFeedbacks(weekKey) {
  const { rows } = await query(
    'SELECT * FROM tuesday_match_feedback WHERE week_key = $1 ORDER BY updated_at DESC',
    [weekKey]
  );
  return rows;
}

async function getTuesdayMatchFeedbackById(id) {
  const { rows } = await query(
    'SELECT * FROM tuesday_match_feedback WHERE id = $1 LIMIT 1',
    [id]
  );
  return rows[0] || null;
}

async function listTuesdayMatchComplaints(weekKey) {
  const { rows } = await query(
    `SELECT * FROM tuesday_match_feedback
     WHERE week_key = $1
       AND complaint_status IS NOT NULL
     ORDER BY updated_at DESC`,
    [weekKey]
  );
  return rows;
}

/** 被举报人：审核中 / 审核成立 → 禁止参与匹配 */
async function listTuesdayMatchComplaintBlockMap() {
  const { rows } = await query(
    `SELECT DISTINCT ON (partner_id)
       partner_id, member_id, week_key, complaint_status, report_reason, updated_at
     FROM tuesday_match_feedback
     WHERE complaint_status IN ('pending_review', 'reviewed')
     ORDER BY partner_id, updated_at DESC`
  );
  const map = new Map();
  for (const row of rows) {
    map.set(row.partner_id, row);
  }
  return map;
}

async function findComplaintMatchBlockForMember(memberId) {
  const { rows } = await query(
    `SELECT id, member_id, partner_id, week_key, complaint_status, report_reason, updated_at
     FROM tuesday_match_feedback
     WHERE partner_id = $1
       AND complaint_status IN ('pending_review', 'reviewed')
     ORDER BY updated_at DESC
     LIMIT 1`,
    [memberId]
  );
  return rows[0] || null;
}

async function updateTuesdayMatchComplaintStatus(id, status, adminNote) {
  const note = adminNote != null ? String(adminNote).trim().slice(0, 500) : null;
  const { rows } = await query(
    `UPDATE tuesday_match_feedback SET
       complaint_status = $2,
       complaint_admin_note = CASE WHEN $3 IS NOT NULL AND $3 <> '' THEN $3 ELSE complaint_admin_note END,
       updated_at = NOW()
     WHERE id = $1 RETURNING *`,
    [id, status, note]
  );
  return rows[0] || null;
}

async function upsertTuesdayMatchWeekExclusion(memberId, weekKey, reason = '') {
  await query(
    `INSERT INTO tuesday_match_week_exclusions (member_id, week_key, reason)
     VALUES ($1, $2, $3)
     ON CONFLICT (member_id, week_key) DO UPDATE SET
       reason = EXCLUDED.reason,
       created_at = NOW()`,
    [memberId, weekKey, String(reason || '').slice(0, 200)]
  );
}

async function deleteTuesdayMatchWeekExclusion(memberId, weekKey) {
  const result = await query(
    'DELETE FROM tuesday_match_week_exclusions WHERE member_id = $1 AND week_key = $2',
    [memberId, weekKey]
  );
  return (result.rowCount || 0) > 0;
}

async function isTuesdayMatchWeekExcluded(memberId, weekKey) {
  const { rows } = await query(
    'SELECT 1 FROM tuesday_match_week_exclusions WHERE member_id = $1 AND week_key = $2 LIMIT 1',
    [memberId, weekKey]
  );
  return rows.length > 0;
}

async function listTuesdayMatchWeekExclusions(weekKey) {
  const { rows } = await query(
    'SELECT member_id, reason, created_at FROM tuesday_match_week_exclusions WHERE week_key = $1',
    [weekKey]
  );
  return rows;
}

async function listAllTuesdayMatchWeekExclusions() {
  const { rows } = await query(
    'SELECT member_id, week_key, reason, created_at FROM tuesday_match_week_exclusions ORDER BY created_at'
  );
  return rows;
}

async function deleteAllTuesdayMatchWeekExclusionsForMember(memberId) {
  await query(
    'DELETE FROM tuesday_match_week_exclusions WHERE member_id = $1',
    [memberId]
  );
}

async function listTuesdayMatchWeeks(limit = 20) {
  const { rows } = await query(
    `SELECT w.week_key,
            COALESCE(e.cnt, 0)::int AS enroll_count,
            COALESCE(r.cnt, 0)::int AS pair_count,
            GREATEST(COALESCE(e.last_at, '1970-01-01'::timestamptz),
                     COALESCE(r.last_at, '1970-01-01'::timestamptz)) AS last_activity
     FROM (
       SELECT week_key FROM tuesday_match_enrollments
       UNION
       SELECT week_key FROM tuesday_match_results
     ) w(week_key)
     LEFT JOIN (
       SELECT week_key, COUNT(*)::int AS cnt, MAX(enrolled_at) AS last_at
       FROM tuesday_match_enrollments GROUP BY week_key
     ) e ON e.week_key = w.week_key
     LEFT JOIN (
       SELECT week_key, COUNT(*)::int AS cnt, MAX(created_at) AS last_at
       FROM tuesday_match_results GROUP BY week_key
     ) r ON r.week_key = w.week_key
     ORDER BY w.week_key DESC
     LIMIT $1`,
    [Math.min(50, Math.max(1, limit))]
  );
  return rows;
}

function mapSocialActivityRow(row, registrationCount) {
  if (!row) return null;
  const count = registrationCount != null
    ? registrationCount
    : parseInt(row.registration_count, 10) || 0;
  return {
    activityId: row.activity_id,
    title: row.title,
    description: row.description || '',
    location: row.location || '',
    startAt: row.start_at,
    endAt: row.end_at || null,
    maxParticipants: row.max_participants || 0,
    status: row.status || 'open',
    creatorMemberId: row.creator_member_id || null,
    creatorName: row.creator_name || '',
    creatorPhone: row.creator_phone || '',
    contactInfo: row.contact_info || '',
    registrationCount: count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapSocialRegistrationRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    activityId: row.activity_id,
    memberId: row.member_id || null,
    memberName: row.member_name || '',
    memberPhone: row.member_phone || '',
    note: row.note || '',
    status: row.status || 'registered',
    registeredAt: row.registered_at,
  };
}

async function countSocialActivityRegistrations(activityId, activeOnly = true) {
  const statusClause = activeOnly ? " AND status = 'registered'" : '';
  const { rows } = await query(
    `SELECT COUNT(*)::int AS cnt FROM social_activity_registrations
     WHERE activity_id = $1${statusClause}`,
    [activityId]
  );
  return rows[0]?.cnt || 0;
}

async function getSocialActivity(activityId) {
  const id = String(activityId || '').trim();
  if (!id) return null;
  const { rows } = await query(
    `SELECT a.*,
            (SELECT COUNT(*)::int FROM social_activity_registrations r
             WHERE r.activity_id = a.activity_id AND r.status = 'registered') AS registration_count
     FROM social_activities a
     WHERE a.activity_id = $1`,
    [id]
  );
  return mapSocialActivityRow(rows[0]);
}

async function listSocialActivities(opts = {}) {
  const params = [];
  const where = [];
  if (opts.status) {
    params.push(opts.status);
    where.push(`a.status = $${params.length}`);
  }
  if (opts.q) {
    params.push(`%${String(opts.q).trim()}%`);
    where.push(`(a.title ILIKE $${params.length} OR a.location ILIKE $${params.length} OR a.creator_name ILIKE $${params.length})`);
  }
  if (opts.upcomingOnly) {
    where.push(`a.start_at >= NOW()`);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const limit = Math.min(100, Math.max(1, parseInt(opts.limit, 10) || 50));
  const offset = Math.max(0, parseInt(opts.offset, 10) || 0);
  params.push(limit, offset);
  const { rows } = await query(
    `SELECT a.*,
            (SELECT COUNT(*)::int FROM social_activity_registrations r
             WHERE r.activity_id = a.activity_id AND r.status = 'registered') AS registration_count
     FROM social_activities a
     ${whereSql}
     ORDER BY a.start_at DESC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  const countParams = params.slice(0, -2);
  const { rows: countRows } = await query(
    `SELECT COUNT(*)::int AS total FROM social_activities a ${whereSql}`,
    countParams
  );
  return {
    activities: rows.map((r) => mapSocialActivityRow(r)),
    total: countRows[0]?.total || 0,
  };
}

async function insertSocialActivity(activity) {
  await query(
    `INSERT INTO social_activities
      (activity_id, title, description, location, start_at, end_at, max_participants,
       status, creator_member_id, creator_name, creator_phone, contact_info, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW(), NOW())`,
    [
      activity.activity_id,
      activity.title,
      activity.description || '',
      activity.location || '',
      activity.start_at,
      activity.end_at || null,
      activity.max_participants || 0,
      activity.status || 'open',
      activity.creator_member_id || null,
      activity.creator_name || '',
      activity.creator_phone || '',
      activity.contact_info || '',
    ]
  );
  return getSocialActivity(activity.activity_id);
}

async function updateSocialActivity(activityId, patch) {
  const fields = [];
  const params = [];
  const map = {
    title: 'title',
    description: 'description',
    location: 'location',
    start_at: 'start_at',
    end_at: 'end_at',
    max_participants: 'max_participants',
    status: 'status',
    creator_member_id: 'creator_member_id',
    creator_name: 'creator_name',
    creator_phone: 'creator_phone',
    contact_info: 'contact_info',
  };
  Object.entries(map).forEach(([key, col]) => {
    if (patch[key] !== undefined) {
      params.push(patch[key]);
      fields.push(`${col} = $${params.length}`);
    }
  });
  if (!fields.length) return getSocialActivity(activityId);
  params.push(activityId);
  await query(
    `UPDATE social_activities SET ${fields.join(', ')}, updated_at = NOW()
     WHERE activity_id = $${params.length}`,
    params
  );
  return getSocialActivity(activityId);
}

async function deleteSocialActivity(activityId) {
  const { rowCount } = await query(
    'DELETE FROM social_activities WHERE activity_id = $1',
    [activityId]
  );
  return rowCount > 0;
}

async function listSocialActivityRegistrations(activityId, opts = {}) {
  const params = [activityId];
  let statusClause = '';
  if (opts.status) {
    params.push(opts.status);
    statusClause = ` AND status = $${params.length}`;
  }
  const { rows } = await query(
    `SELECT * FROM social_activity_registrations
     WHERE activity_id = $1${statusClause}
     ORDER BY registered_at DESC`,
    params
  );
  return rows.map(mapSocialRegistrationRow);
}

async function getSocialActivityRegistration(activityId, memberPhone) {
  const { rows } = await query(
    `SELECT * FROM social_activity_registrations
     WHERE activity_id = $1 AND member_phone = $2`,
    [activityId, memberPhone]
  );
  return mapSocialRegistrationRow(rows[0]);
}

async function upsertSocialActivityRegistration(entry) {
  const { rows } = await query(
    `INSERT INTO social_activity_registrations
      (activity_id, member_id, member_name, member_phone, note, status, registered_at)
     VALUES ($1, $2, $3, $4, $5, 'registered', NOW())
     ON CONFLICT (activity_id, member_phone)
     DO UPDATE SET
       member_id = EXCLUDED.member_id,
       member_name = EXCLUDED.member_name,
       note = EXCLUDED.note,
       status = 'registered',
       registered_at = NOW()
     RETURNING *`,
    [
      entry.activity_id,
      entry.member_id || null,
      entry.member_name || '',
      entry.member_phone,
      entry.note || '',
    ]
  );
  return mapSocialRegistrationRow(rows[0]);
}

async function cancelSocialActivityRegistration(activityId, memberPhone) {
  const { rows } = await query(
    `UPDATE social_activity_registrations
     SET status = 'cancelled'
     WHERE activity_id = $1 AND member_phone = $2 AND status = 'registered'
     RETURNING *`,
    [activityId, memberPhone]
  );
  return mapSocialRegistrationRow(rows[0]);
}

async function listSocialActivitiesByCreatorPhone(phone) {
  const { rows } = await query(
    `SELECT a.*,
            (SELECT COUNT(*)::int FROM social_activity_registrations r
             WHERE r.activity_id = a.activity_id AND r.status = 'registered') AS registration_count
     FROM social_activities a
     WHERE a.creator_phone = $1
     ORDER BY a.start_at DESC`,
    [phone]
  );
  return rows.map((r) => mapSocialActivityRow(r));
}

async function listSocialActivitiesByCreatorMemberId(memberId) {
  const id = String(memberId || '').trim();
  if (!id) return [];
  const { rows } = await query(
    `SELECT a.*,
            (SELECT COUNT(*)::int FROM social_activity_registrations r
             WHERE r.activity_id = a.activity_id AND r.status = 'registered') AS registration_count
     FROM social_activities a
     WHERE a.creator_member_id = $1
     ORDER BY a.start_at DESC`,
    [id]
  );
  return rows.map((r) => mapSocialActivityRow(r));
}

async function listSocialActivityRegistrationsByPhone(phone) {
  const { rows } = await query(
    `SELECT r.*, a.title, a.start_at, a.location, a.status AS activity_status
     FROM social_activity_registrations r
     JOIN social_activities a ON a.activity_id = r.activity_id
     WHERE r.member_phone = $1 AND r.status = 'registered'
     ORDER BY a.start_at DESC`,
    [phone]
  );
  return rows.map((row) => ({
    ...mapSocialRegistrationRow(row),
    activityTitle: row.title,
    activityStartAt: row.start_at,
    activityLocation: row.location || '',
    activityStatus: row.activity_status,
  }));
}

module.exports = {
  pool,
  query,
  waitForDb,
  initSchema,
  isDbEmpty,
  getMemberConfig,
  upsertMemberConfig,
  setRegistrationEnabled,
  ensureDefaultMemberConfig,
  listMembersRaw,
  findMemberById,
  findMemberByPhone,
  findMembersByPhoneSuffix,
  findMembersByIdSuffix,
  upsertMember,
  replaceAllMembers,
  deleteMemberById,
  listDatesRaw,
  findDateById,
  listUpcomingDates,
  upsertDate,
  deleteDateById,
  listDateInterviews,
  upsertDateInterview,
  getEventConfig,
  hasEventConfig,
  upsertEventConfig,
  setEventStatus,
  deleteEvent,
  listSubmissions,
  insertSubmission,
  updateSubmissionVibeTags,
  deleteSubmission,
  clearSubmissions,
  linkSubmissionMember,
  linkSubmissionPhoneOnly,
  getEventNumberClaim,
  getEventNumberClaimByPhone,
  getEventNumberPreset,
  listEventNumberPresets,
  replaceEventNumberPresets,
  claimEventNumber,
  verifyEventNumberPhone,
  listMemberPhotos,
  listFirstMemberPhotos,
  insertMemberVerification,
  hasMemberVerificationToday,
  listMemberVerifications,
  getMemberVerificationStats,
  purgeMemberVerificationsBeforeToday,
  aggregateMemberVerificationStats,
  deleteMemberVerification,
  findMemberPhoto,
  countMemberPhotos,
  insertMemberPhoto,
  updateMemberPhotoMeta,
  deleteMemberPhoto,
  deleteAllMemberPhotos,
  upsertAssessmentMatchInterest,
  countAssessmentMatchInterests,
  listAssessmentMatchInterests,
  listAssessmentMatchInterestsByMember,
  findAssessmentMatchInterestById,
  updateAssessmentMatchInterest,
  upsertTuesdayMatchEnrollment,
  getTuesdayMatchEnrollment,
  setTuesdayMatchEnrollmentMoodStatus,
  insertTuesdayMatchApplicationLog,
  listTuesdayMatchApplicationLogs,
  deleteTuesdayMatchEnrollment,
  deleteTuesdayMatchResultForMember,
  isTuesdayMatchEnrolled,
  listTuesdayMatchEnrollments,
  clearTuesdayMatchResults,
  deleteTuesdayMatchResultsByIds,
  insertTuesdayMatchResult,
  findTuesdayMatchResultForMember,
  listTuesdayMatchResultsForMember,
  hasTuesdayMatchResults,
  listTuesdayMatchResults,
  listTuesdayMatchHistoricalPairKeys,
  listTuesdayMatchBlockedPairKeys,
  upsertTuesdayMatchPairExclusion,
  tuesdayMatchPairKey,
  getTuesdayMatchFeedback,
  getTuesdayMatchFeedbackById,
  upsertTuesdayMatchFeedback,
  listTuesdayMatchFeedbacks,
  listTuesdayMatchComplaints,
  listTuesdayMatchComplaintBlockMap,
  findComplaintMatchBlockForMember,
  updateTuesdayMatchComplaintStatus,
  upsertTuesdayMatchWeekExclusion,
  deleteTuesdayMatchWeekExclusion,
  isTuesdayMatchWeekExcluded,
  listTuesdayMatchWeekExclusions,
  listAllTuesdayMatchWeekExclusions,
  deleteAllTuesdayMatchWeekExclusionsForMember,
  listTuesdayMatchWeeks,
  getSocialActivity,
  listSocialActivities,
  insertSocialActivity,
  updateSocialActivity,
  deleteSocialActivity,
  listSocialActivityRegistrations,
  getSocialActivityRegistration,
  upsertSocialActivityRegistration,
  cancelSocialActivityRegistration,
  listSocialActivitiesByCreatorPhone,
  listSocialActivitiesByCreatorMemberId,
  listSocialActivityRegistrationsByPhone,
  countSocialActivityRegistrations,
};
