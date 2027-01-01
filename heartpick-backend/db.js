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
    CREATE TABLE IF NOT EXISTS activity_ideas (
      id SERIAL PRIMARY KEY, member_id TEXT NOT NULL, author_name TEXT NOT NULL,
      content TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE activity_ideas ADD COLUMN IF NOT EXISTS show_on_home BOOLEAN NOT NULL DEFAULT FALSE;
    CREATE TABLE IF NOT EXISTS activity_idea_likes (
      idea_id INTEGER NOT NULL REFERENCES activity_ideas(id) ON DELETE CASCADE,
      member_id TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY (idea_id, member_id)
    );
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
    ALTER TABLE member_config
    ADD COLUMN IF NOT EXISTS ui_theme TEXT NOT NULL DEFAULT 'yellow'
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
    ALTER TABLE members
    ADD COLUMN IF NOT EXISTS member_no BIGINT
  `);
  await query(`
    CREATE SEQUENCE IF NOT EXISTS members_member_no_seq
  `);
  await query(`
    WITH numbered AS (
      SELECT member_id,
        COALESCE((SELECT MAX(member_no) FROM members), 0)
          + ROW_NUMBER() OVER (ORDER BY registered_at ASC NULLS LAST, member_id ASC) AS rn
      FROM members
      WHERE member_no IS NULL
    )
    UPDATE members m
    SET member_no = n.rn
    FROM numbered n
    WHERE m.member_id = n.member_id
  `);
  await query(`
    SELECT setval(
      'members_member_no_seq',
      GREATEST(COALESCE((SELECT MAX(member_no) FROM members), 1), 1)
    )
  `);
  await query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_members_member_no ON members (member_no)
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
  await query(`CREATE TABLE IF NOT EXISTS tuesday_match_week_limits (week_key TEXT PRIMARY KEY, max_participants INTEGER NOT NULL DEFAULT 0 CHECK (max_participants >= 0))`);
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
  // 兼容旧表（曾用 member_phone / submitted_at，缺 id / updated_at / decision）
  await query(`
    ALTER TABLE tuesday_match_feedback
      ADD COLUMN IF NOT EXISTS decision TEXT NOT NULL DEFAULT 'pending',
      ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
  `);
  await query(`
    DO $$ BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'tuesday_match_feedback' AND column_name = 'id'
      ) THEN
        ALTER TABLE tuesday_match_feedback ADD COLUMN id SERIAL;
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.table_constraints
          WHERE table_schema = 'public' AND table_name = 'tuesday_match_feedback' AND constraint_type = 'PRIMARY KEY'
        ) THEN
          ALTER TABLE tuesday_match_feedback ADD PRIMARY KEY (id);
        END IF;
      END IF;
    END $$;
  `);
  await query(`
    DO $$ BEGIN
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'tuesday_match_feedback' AND column_name = 'submitted_at'
      ) THEN
        UPDATE tuesday_match_feedback
        SET updated_at = COALESCE(updated_at, submitted_at, NOW())
        WHERE updated_at IS NULL;
      END IF;
    END $$;
  `);
  await query(`
    DO $$ BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'tuesday_match_feedback_week_member_uidx'
      ) THEN
        BEGIN
          ALTER TABLE tuesday_match_feedback
            ADD CONSTRAINT tuesday_match_feedback_week_member_uidx UNIQUE (week_key, member_id);
        EXCEPTION WHEN others THEN
          RAISE NOTICE 'skip tuesday_match_feedback unique(week_key, member_id): %', SQLERRM;
        END;
      END IF;
    END $$;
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
    ALTER TABLE coal_app_users ADD COLUMN IF NOT EXISTS user_id TEXT;
    ALTER TABLE coal_app_users ADD COLUMN IF NOT EXISTS wechat_openid TEXT;
    ALTER TABLE coal_app_users ADD COLUMN IF NOT EXISTS wechat_unionid TEXT;
    ALTER TABLE coal_app_users ADD COLUMN IF NOT EXISTS nickname TEXT;
    ALTER TABLE coal_app_users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;
  `);
  await query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_coal_app_users_user_id
      ON coal_app_users (user_id) WHERE user_id IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_coal_app_users_wechat_openid
      ON coal_app_users (wechat_openid) WHERE wechat_openid IS NOT NULL;
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS member_chat_insights (
      id SERIAL PRIMARY KEY,
      member_id TEXT NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
      session_id TEXT,
      source TEXT NOT NULL DEFAULT 'coal_chat',
      summary TEXT NOT NULL DEFAULT '',
      tags JSONB NOT NULL DEFAULT '[]',
      mood_themes JSONB NOT NULL DEFAULT '[]',
      mood_sentiment REAL,
      partner_hints JSONB NOT NULL DEFAULT '[]',
      social_prefs JSONB NOT NULL DEFAULT '[]',
      raw_excerpt TEXT NOT NULL DEFAULT '',
      confidence REAL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_mci_member ON member_chat_insights (member_id, created_at DESC);
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS app_suggestions (
      id SERIAL PRIMARY KEY,
      member_id TEXT REFERENCES members(member_id) ON DELETE SET NULL,
      phone TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL,
      ai_response TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'new',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_app_suggestions_status ON app_suggestions (status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_app_suggestions_member ON app_suggestions (member_id, created_at DESC);
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS coal_chat_messages (
      id SERIAL PRIMARY KEY,
      member_id TEXT REFERENCES members(member_id) ON DELETE CASCADE,
      phone TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
      content TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_coal_chat_msg_member ON coal_chat_messages (member_id, created_at ASC);
    CREATE INDEX IF NOT EXISTS idx_coal_chat_msg_phone ON coal_chat_messages (phone, created_at ASC);
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS coal_chat_prompt_usage (
      id SERIAL PRIMARY KEY,
      member_id TEXT REFERENCES members(member_id) ON DELETE CASCADE,
      phone TEXT NOT NULL DEFAULT '',
      day_key TEXT NOT NULL,
      used_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_ccpu_member_day ON coal_chat_prompt_usage (member_id, day_key);
    CREATE INDEX IF NOT EXISTS idx_ccpu_phone_day ON coal_chat_prompt_usage (phone, day_key);
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS coal_xp_logs (
      id SERIAL PRIMARY KEY,
      member_id TEXT,
      phone TEXT NOT NULL DEFAULT '',
      event_type TEXT NOT NULL,
      ref_id TEXT NOT NULL DEFAULT '',
      xp INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_cxl_member_event ON coal_xp_logs (member_id, event_type, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_cxl_phone_event ON coal_xp_logs (phone, event_type, created_at DESC);
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS member_fortune_logs (
      id SERIAL PRIMARY KEY,
      member_id TEXT REFERENCES members(member_id) ON DELETE CASCADE,
      phone TEXT NOT NULL DEFAULT '',
      mood TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL DEFAULT '',
      luck_rate INTEGER NOT NULL DEFAULT 0,
      description TEXT NOT NULL DEFAULT '',
      suggestion TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_mfl_member ON member_fortune_logs (member_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_mfl_phone ON member_fortune_logs (phone, created_at DESC);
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
  await query(`
    ALTER TABLE social_activities
      ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT '饭搭子',
      ADD COLUMN IF NOT EXISTS cover_image TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS cover_mime TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS registration_groups JSONB NOT NULL DEFAULT '[]';
  `);
  await query(`
    ALTER TABLE social_activity_registrations
      ADD COLUMN IF NOT EXISTS checked_in_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS group_id TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS group_name TEXT NOT NULL DEFAULT '';
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS social_activity_images (
      id SERIAL PRIMARY KEY,
      activity_id TEXT NOT NULL REFERENCES social_activities(activity_id) ON DELETE CASCADE,
      image_index INT NOT NULL,
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(activity_id, image_index)
    );
    CREATE INDEX IF NOT EXISTS idx_sai_activity ON social_activity_images (activity_id);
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

/** First photo per member for a subset of member IDs (list view). */
async function listFirstMemberPhotosForIds(memberIds) {
  const ids = [...new Set((memberIds || []).map((id) => String(id || '').trim()).filter(Boolean))];
  if (!ids.length) return [];
  const { rows } = await query(`
    SELECT DISTINCT ON (member_id)
      photo_id, member_id, mime_type, face_verified, verify_score, appearance_type, verify_note
    FROM member_photos
    WHERE member_id = ANY($1::text[])
    ORDER BY member_id, sort_order, created_at
  `, [ids]);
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
  const memberNoRaw = row.member_no;
  const memberNo =
    memberNoRaw == null || memberNoRaw === ''
      ? null
      : Number(memberNoRaw);
  return {
    memberId: row.member_id,
    memberNo: Number.isFinite(memberNo) && memberNo > 0 ? memberNo : null,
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

async function allocateMemberNo() {
  const { rows } = await query(
    `SELECT nextval('members_member_no_seq')::bigint AS n`
  );
  const n = Number(rows[0]?.n);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function normalizeUiTheme(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'dark' || s === 'black') return 'dark';
  return 'yellow';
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
    uiTheme: normalizeUiTheme(r.ui_theme),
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
  const uiTheme = config.uiTheme !== undefined
    ? normalizeUiTheme(config.uiTheme)
    : normalizeUiTheme(existing?.uiTheme);
  await query(
    `INSERT INTO member_config (id, membership_days, default_tier, admin_pin, registration_enabled, ui_theme, updated_at)
     VALUES (1, $1, $2, $3, $4, $5, NOW())
     ON CONFLICT (id) DO UPDATE SET
       membership_days = EXCLUDED.membership_days,
       default_tier = EXCLUDED.default_tier,
       admin_pin = EXCLUDED.admin_pin,
       registration_enabled = EXCLUDED.registration_enabled,
       ui_theme = EXCLUDED.ui_theme,
       updated_at = NOW()`,
    [membershipDays, defaultTier, adminPin, registrationEnabled, uiTheme]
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

async function findMemberByWechatOpenid(openid) {
  const o = String(openid || '').trim();
  if (!o) return null;
  const { rows } = await query(
    `SELECT * FROM members WHERE meta->>'wechatOpenid' = $1 ORDER BY registered_at DESC LIMIT 1`,
    [o]
  );
  return rows[0] ? rowToMember(rows[0]) : null;
}

function mapAppUserRow(row) {
  if (!row) return null;
  return {
    userId: row.user_id || (row.id != null ? String(row.id) : ''),
    dbId: row.id,
    memberId: row.member_id || '',
    phone: row.phone || '',
    openid: row.wechat_openid || '',
    unionid: row.wechat_unionid || '',
    nickname: row.nickname || row.name || '',
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at || row.updated_at,
  };
}

async function findAppUserByUserId(userId) {
  const uid = String(userId || '').trim();
  if (!uid) return null;
  const { rows } = await query(
    `SELECT * FROM coal_app_users WHERE user_id = $1 LIMIT 1`,
    [uid]
  );
  return mapAppUserRow(rows[0]);
}

async function findAppUserByMemberId(memberId) {
  const id = String(memberId || '').trim();
  if (!id) return null;
  const { rows } = await query(
    `SELECT * FROM coal_app_users WHERE member_id = $1 ORDER BY updated_at DESC LIMIT 1`,
    [id]
  );
  return mapAppUserRow(rows[0]);
}

async function findAppUserByOpenid(openid) {
  const o = String(openid || '').trim();
  if (!o) return null;
  const { rows } = await query(
    `SELECT * FROM coal_app_users WHERE wechat_openid = $1 LIMIT 1`,
    [o]
  );
  return mapAppUserRow(rows[0]);
}

async function findAppUserByPhone(phone) {
  const s = String(phone || '').trim();
  if (!/^1\d{10}$/.test(s)) return null;
  const { rows } = await query(
    `SELECT * FROM coal_app_users WHERE phone = $1 ORDER BY updated_at DESC LIMIT 1`,
    [s]
  );
  return mapAppUserRow(rows[0]);
}

async function upsertAppUser(appUser) {
  const now = new Date();
  const userId = String(appUser?.userId || '').trim();
  const memberId = String(appUser?.memberId || '').trim() || null;
  const phone = String(appUser?.phone || '').trim() || null;
  const openid = String(appUser?.openid || '').trim() || null;
  const unionid = String(appUser?.unionid || '').trim() || null;
  const nickname = String(appUser?.nickname || '').trim() || '嘿！煤球君';
  const lastLogin = appUser?.lastLoginAt ? new Date(appUser.lastLoginAt) : now;

  let existing = null;
  if (userId) existing = await findAppUserByUserId(userId);
  if (!existing && openid) existing = await findAppUserByOpenid(openid);
  if (!existing && phone) existing = await findAppUserByPhone(phone);
  if (!existing && memberId) existing = await findAppUserByMemberId(memberId);

  if (existing && existing.dbId) {
    const nick = String(nickname || existing.nickname || '嘿！煤球君').trim() || '嘿！煤球君';
    const { rows } = await query(
      `UPDATE coal_app_users SET
        user_id = COALESCE($1::text, user_id),
        member_id = COALESCE($2::text, member_id),
        phone = COALESCE($3::text, phone),
        wechat_openid = COALESCE($4::text, wechat_openid),
        wechat_unionid = COALESCE($5::text, wechat_unionid),
        nickname = COALESCE($6::text, nickname),
        last_login_at = $7::timestamptz,
        updated_at = NOW()
      WHERE id = $8 RETURNING *`,
      [
        userId || existing.userId || null,
        memberId || existing.memberId || null,
        phone || existing.phone || null,
        openid || existing.openid || null,
        unionid || existing.unionid || null,
        nick,
        lastLogin,
        existing.dbId,
      ]
    );
    return mapAppUserRow(rows[0]);
  }

  const { rows } = await query(
    `INSERT INTO coal_app_users
      (user_id, member_id, phone, wechat_openid, wechat_unionid, nickname, last_login_at, name)
     VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::timestamptz, $6::text)
     RETURNING *`,
    [userId || null, memberId, phone, openid, unionid, nickname, lastLogin]
  );
  return mapAppUserRow(rows[0]);
}

async function touchAppUserLogin(userId) {
  const uid = String(userId || '').trim();
  if (!uid) return null;
  const byUser = await findAppUserByUserId(uid);
  if (!byUser?.dbId) return null;
  await query(
    `UPDATE coal_app_users SET last_login_at = NOW(), updated_at = NOW() WHERE id = $1`,
    [byUser.dbId]
  );
  return findAppUserByUserId(uid);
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
  const memberNo =
    member.memberNo == null || member.memberNo === ''
      ? null
      : Number(member.memberNo);
  await query(
    `INSERT INTO members (member_id, token, tier, status, registered_at, expires_at, profile, values, match, meta, assessment, member_no)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, COALESCE($12, nextval('members_member_no_seq')))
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
       assessment = EXCLUDED.assessment,
       member_no = COALESCE(members.member_no, EXCLUDED.member_no)`,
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
      Number.isFinite(memberNo) && memberNo > 0 ? memberNo : null,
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
  const id = String(eventId || '').trim();
  if (!id) return null;
  let { rows } = await query('SELECT * FROM events WHERE event_id = $1', [id]);
  if (!rows[0]) {
    // 小程序曾强制转大写，历史活动 ID 可能大小写不一致
    ({ rows } = await query(
      'SELECT * FROM events WHERE LOWER(event_id) = LOWER($1) ORDER BY updated_at DESC NULLS LAST LIMIT 1',
      [id]
    ));
  }
  return normalizeEventConfig(rows[0]);
}

async function hasEventConfig(eventId) {
  const id = String(eventId || '').trim();
  if (!id) return false;
  let { rows } = await query('SELECT 1 FROM events WHERE event_id = $1', [id]);
  if (!rows.length) {
    ({ rows } = await query(
      'SELECT 1 FROM events WHERE LOWER(event_id) = LOWER($1) LIMIT 1',
      [id]
    ));
  }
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
    return { error: `编号 ${num} 尚未提交选择，请先完成煤球伙伴选择` };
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
    return { error: `编号 ${num} 尚未提交选择，请先完成煤球伙伴选择` };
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

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['tuesday-match:' + weekKey]);
    const { rows } = await client.query(`SELECT COALESCE((SELECT max_participants FROM tuesday_match_week_limits WHERE week_key = $1), 0) AS max_participants,
      (SELECT COUNT(*)::int FROM tuesday_match_enrollments WHERE week_key = $1) AS enrolled,
      EXISTS(SELECT 1 FROM tuesday_match_enrollments WHERE week_key = $1 AND member_id = $2) AS existing`, [weekKey, memberId]);
    if (!rows[0].existing && rows[0].max_participants > 0 && rows[0].enrolled >= rows[0].max_participants) {
      await client.query('ROLLBACK');
      return false;
    }
    await client.query(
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
    await client.query('COMMIT');
    return true;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally { client.release(); }
}

async function getTuesdayMatchCapacity(weekKey) {
  const { rows } = await query(`SELECT COALESCE((SELECT max_participants FROM tuesday_match_week_limits WHERE week_key = $1), 0) AS max_participants,
    (SELECT COUNT(*)::int FROM tuesday_match_enrollments WHERE week_key = $1) AS enrolled`, [weekKey]);
  return { maxParticipants: rows[0].max_participants, enrollmentCount: rows[0].enrolled,
    isFull: rows[0].max_participants > 0 && rows[0].enrolled >= rows[0].max_participants };
}
async function setTuesdayMatchCapacity(weekKey, maxParticipants) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['tuesday-match:' + weekKey]);
    await client.query(`INSERT INTO tuesday_match_week_limits (week_key, max_participants) VALUES ($1, $2)
      ON CONFLICT (week_key) DO UPDATE SET max_participants = EXCLUDED.max_participants`, [weekKey, maxParticipants]);
    await client.query('COMMIT');
  } catch (err) { await client.query('ROLLBACK'); throw err; }
  finally { client.release(); }
  return getTuesdayMatchCapacity(weekKey);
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

/** 煤球同频编号窗口：分数高→低，同分按创建时间、id（后台与小程序必须同一套） */
const TUESDAY_MATCH_MEET_NO_WINDOW =
  'ORDER BY score DESC, created_at ASC NULLS LAST, id ASC';

async function findTuesdayMatchResultForMember(memberId, weekKey) {
  const { rows } = await query(
    `SELECT r.*, ranked.meet_no::int AS meet_no
     FROM tuesday_match_results r
     INNER JOIN (
       SELECT id,
              ROW_NUMBER() OVER (${TUESDAY_MATCH_MEET_NO_WINDOW}) AS meet_no
       FROM tuesday_match_results
       WHERE week_key = $1
     ) ranked ON ranked.id = r.id
     WHERE r.week_key = $1 AND (r.member_a_id = $2 OR r.member_b_id = $2)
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
    `SELECT r.*, ranked.meet_no::int AS meet_no
     FROM tuesday_match_results r
     INNER JOIN (
       SELECT id,
              ROW_NUMBER() OVER (${TUESDAY_MATCH_MEET_NO_WINDOW}) AS meet_no
       FROM tuesday_match_results
       WHERE week_key = $1
     ) ranked ON ranked.id = r.id
     WHERE r.week_key = $1
     ORDER BY ranked.meet_no ASC`,
    [weekKey]
  );
  return rows;
}

/** 本周煤球同频编号（1 起，与后台匹配记录编号一致） */
async function getTuesdayMatchPairRank(weekKey, resultId) {
  const id = Number(resultId);
  if (!weekKey || !Number.isFinite(id) || id < 1) return null;
  const { rows } = await query(
    `SELECT meet_no FROM (
       SELECT id,
              ROW_NUMBER() OVER (${TUESDAY_MATCH_MEET_NO_WINDOW}) AS meet_no
       FROM tuesday_match_results
       WHERE week_key = $1
     ) ranked
     WHERE id = $2`,
    [weekKey, id]
  );
  const rank = Number(rows[0]?.meet_no);
  return Number.isFinite(rank) && rank >= 1 ? rank : null;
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

/**
 * 清掉某期某些会员的意向/到场/反馈记录（仅测试模式使用）。
 *
 * 背景：tuesday_match_feedback 上有 UNIQUE(week_key, member_id)。
 * 线上「24 小时未处理自动拒绝」会留下一行 decision='reject'，
 * 导致该会员这一期再也点不了「确认留座」（后台返回「您已提交意向，不可重复操作」）。
 * 手动测试需要重置到干净起点，所以提供一个受限的清理接口。
 *
 * ⚠️ 仅在 TUESDAY_MATCH_TEST_MODE=1 时才应被路由暴露。
 *
 * @param {string} weekKey
 * @param {string[]} memberIds
 * @returns {Promise<{removed:number, memberIds:string[]}>}
 */
async function deleteTuesdayMatchFeedbacks(weekKey, memberIds) {
  const wk = String(weekKey || '').trim();
  const ids = (Array.isArray(memberIds) ? memberIds : [memberIds])
    .map((v) => String(v || '').trim())
    .filter(Boolean);
  if (!wk || !ids.length) return { removed: 0, memberIds: [] };
  const result = await query(
    'DELETE FROM tuesday_match_feedback WHERE week_key = $1 AND member_id = ANY($2::text[])',
    [wk, ids]
  );
  return { removed: result.rowCount || 0, memberIds: ids };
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
       UNION
       SELECT week_key FROM tuesday_match_week_limits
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
    category: row.category || '饭搭子',
    coverImage: row.cover_image || '',
    startAt: row.start_at,
    endAt: row.end_at || null,
    maxParticipants: row.max_participants || 0,
    status: row.status || 'open',
    creatorMemberId: row.creator_member_id || null,
    creatorName: row.creator_name || '',
    creatorPhone: row.creator_phone || '',
    contactInfo: row.contact_info || '',
    registrationGroups: row.registration_groups || [],
    registrationCount: count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapSocialRegistrationRow(row) {
  if (!row) return null;
  const feeFen = row.fee_fen != null ? parseInt(row.fee_fen, 10) : 0;
  return {
    id: row.id,
    activityId: row.activity_id,
    memberId: row.member_id || null,
    memberName: row.member_name || '',
    memberPhone: row.member_phone || '',
    note: row.note || '',
    groupId: row.group_id || '',
    groupName: row.group_name || '',
    status: row.status || 'registered',
    feeFen: Number.isFinite(feeFen) ? feeFen : 0,
    feeYuan: Number.isFinite(feeFen) ? feeFen / 100 : 0,
    paymentStatus: row.payment_status || (feeFen > 0 ? 'pending' : 'none'),
    paymentNote: row.payment_note || '',
    paidAt: row.paid_at || null,
    registeredAt: row.registered_at,
    checkedInAt: row.checked_in_at || null,
    checkedIn: !!row.checked_in_at,
  };
}

async function ensureSocialRegistrationColumns() {
  await query(`
    ALTER TABLE social_activity_registrations
      ADD COLUMN IF NOT EXISTS checked_in_at TIMESTAMPTZ;
  `);
  await query(`
    ALTER TABLE social_activity_registrations
      ADD COLUMN IF NOT EXISTS group_id TEXT NOT NULL DEFAULT '';
  `);
  await query(`
    ALTER TABLE social_activity_registrations
      ADD COLUMN IF NOT EXISTS group_name TEXT NOT NULL DEFAULT '';
  `);
  await query(`
    ALTER TABLE social_activities
      ADD COLUMN IF NOT EXISTS registration_groups JSONB NOT NULL DEFAULT '[]';
  `);
  await query(`
    ALTER TABLE social_activity_registrations
      ADD COLUMN IF NOT EXISTS fee_fen INTEGER NOT NULL DEFAULT 0;
  `);
  await query(`
    ALTER TABLE social_activity_registrations
      ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'none';
  `);
  await query(`
    ALTER TABLE social_activity_registrations
      ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ;
  `);
  await query(`
    ALTER TABLE social_activity_registrations
      ADD COLUMN IF NOT EXISTS payment_note TEXT NOT NULL DEFAULT '';
  `);
}

async function countRegistrationsByGroup(activityId) {
  await ensureSocialRegistrationColumns();
  const { rows } = await query(
    `SELECT COALESCE(NULLIF(group_id, ''), 'default') AS gid, COUNT(*)::int AS cnt
     FROM social_activity_registrations
     WHERE activity_id = $1 AND status IN ('registered', 'pending_payment')
     GROUP BY gid`,
    [activityId]
  );
  const map = {};
  rows.forEach((row) => {
    map[String(row.gid)] = row.cnt || 0;
  });
  return map;
}

async function listRegistrationMembersByGroup(activityId, limitPerGroup = 20) {
  await ensureSocialRegistrationColumns();
  const { rows } = await query(
    `SELECT r.*,
            m.profile AS member_profile,
            m.match AS member_match,
            m.values AS member_values,
            m.meta AS member_meta
     FROM social_activity_registrations r
     LEFT JOIN members m ON m.member_id = r.member_id
     WHERE r.activity_id = $1 AND r.status IN ('registered', 'pending_payment')
     ORDER BY r.registered_at ASC`,
    [activityId]
  );
  const map = {};
  const cap = Math.min(30, Math.max(1, limitPerGroup));
  rows.forEach((row) => {
    const reg = mapSocialRegistrationRow(row);
    if (!reg) return;
    const profile = row.member_profile || {};
    const match = row.member_match || {};
    const values = row.member_values || {};
    const meta = row.member_meta || {};
    const gid = String(reg.groupId || '').trim() || 'default';
    if (!map[gid]) map[gid] = [];
    if (map[gid].length >= cap) return;
    const avatarColor = String(
      match.customColor || values.customColor || profile.customColor || profile.themeColor || ''
    ).trim();
    const displayName = String(reg.memberName || profile.name || profile.nickname || profile.realName || '').trim()
      || '煤球会员';
    const avatarUrl = [profile.avatarUrl, profile.avatar_url, profile.photoUrl, values.avatarUrl, meta.avatarUrl]
      .map((v) => String(v || '').trim())
      .find((v) => v) || '';
    map[gid].push({
      memberId: String(reg.memberId || ''),
      memberName: displayName,
      avatarColor,
      avatarUrl,
      groupId: gid,
      groupName: String(reg.groupName || ''),
      checkedIn: !!reg.checkedIn,
    });
  });
  return map;
}

async function countSocialActivityRegistrations(activityId, activeOnly = true) {
  const statusClause = activeOnly
    ? " AND status IN ('registered', 'pending_payment')"
    : '';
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
  const status = opts.status ? String(opts.status) : '';
  if (status === 'upcoming') {
    where.push(`a.start_at > NOW()`);
    where.push(`a.status NOT IN ('draft', 'cancelled', 'pending_review')`);
  } else if (status === 'ongoing') {
    where.push(`a.start_at <= NOW()`);
    where.push(`(a.end_at IS NULL OR a.end_at > NOW())`);
    where.push(`a.status NOT IN ('draft', 'cancelled', 'pending_review')`);
  } else if (status === 'ended') {
    where.push(`a.end_at IS NOT NULL AND a.end_at <= NOW()`);
    where.push(`a.status NOT IN ('cancelled', 'draft', 'pending_review')`);
  } else if (status) {
    params.push(status);
    where.push(`a.status = $${params.length}`);
  }
  if (opts.category) {
    params.push(opts.category);
    where.push(`a.category = $${params.length}`);
  }
  if (opts.excludeDraftCancelled) {
    where.push(`a.status NOT IN ('draft', 'cancelled', 'pending_review')`);
  }
  if (opts.q) {
    params.push(`%${String(opts.q).trim()}%`);
    where.push(`(a.title ILIKE $${params.length} OR a.location ILIKE $${params.length} OR a.creator_name ILIKE $${params.length})`);
  }
  if (opts.upcomingOnly) {
    where.push(`a.start_at >= NOW()`);
  }
  if (opts.excludeEnded) {
    where.push(`(a.end_at IS NULL OR a.end_at > NOW())`);
  }
  if (opts.overlapAfter) {
    params.push(opts.overlapAfter);
    where.push(`(a.end_at IS NULL OR a.end_at > $${params.length})`);
  }
  if (opts.overlapBefore) {
    params.push(opts.overlapBefore);
    where.push(`a.start_at < $${params.length}`);
  }
  const orderBy = opts.sort === 'latest' ? 'a.created_at DESC' : 'a.start_at ASC';
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const limit = Math.min(100, Math.max(1, parseInt(opts.limit, 10) || 50));
  const offset = Math.max(0, parseInt(opts.offset, 10) || 0);
  params.push(limit, offset);
  const { rows } = await query(
    `SELECT a.*,
            (SELECT COUNT(*)::int FROM social_activity_registrations r
             WHERE r.activity_id = a.activity_id AND r.status IN ('registered', 'pending_payment')) AS registration_count
     FROM social_activities a
     ${whereSql}
     ORDER BY ${orderBy}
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
  await ensureSocialRegistrationColumns();
  const groupsJson = JSON.stringify(activity.registration_groups || activity.registrationGroups || []);
  await query(
    `INSERT INTO social_activities
      (activity_id, title, description, location, start_at, end_at, max_participants,
       status, creator_member_id, creator_name, creator_phone, contact_info,
       category, registration_groups, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, NOW(), NOW())`,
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
      activity.category || '饭搭子',
      groupsJson,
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
    cover_image: 'cover_image',
    cover_mime: 'cover_mime',
    category: 'category',
  };
  Object.entries(map).forEach(([key, col]) => {
    if (patch[key] !== undefined) {
      params.push(patch[key]);
      fields.push(`${col} = $${params.length}`);
    }
  });
  if (patch.registration_groups !== undefined || patch.registrationGroups !== undefined) {
    const groups = patch.registration_groups ?? patch.registrationGroups;
    params.push(JSON.stringify(groups || []));
    fields.push(`registration_groups = $${params.length}::jsonb`);
  }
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

async function ensureSocialImagesTable() {
  await query(`
    CREATE TABLE IF NOT EXISTS social_activity_images (
      id SERIAL PRIMARY KEY,
      activity_id TEXT NOT NULL REFERENCES social_activities(activity_id) ON DELETE CASCADE,
      image_index INT NOT NULL,
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(activity_id, image_index)
    );
    CREATE INDEX IF NOT EXISTS idx_sai_activity ON social_activity_images (activity_id);
  `);
}

function mapSocialActivityImageRow(row) {
  if (!row) return null;
  return {
    id: parseInt(row.id, 10),
    activityId: row.activity_id,
    imageIndex: parseInt(row.image_index, 10),
    fileName: row.file_name || '',
    mimeType: row.mime_type || 'image/jpeg',
    createdAt: row.created_at,
  };
}

async function listSocialActivityImages(activityId) {
  await ensureSocialImagesTable();
  const id = String(activityId || '').trim();
  if (!id) return [];
  const { rows } = await query(
    `SELECT * FROM social_activity_images
     WHERE activity_id = $1
     ORDER BY image_index ASC`,
    [id]
  );
  return rows.map(mapSocialActivityImageRow);
}

async function reorderSocialActivityImages(activityId, orderedIndices) {
  await ensureSocialImagesTable();
  const id = String(activityId || '').trim();
  if (!id) throw new Error('活动无效');
  const indices = (orderedIndices || [])
    .map((n) => parseInt(String(n), 10))
    .filter((n) => Number.isFinite(n) && n >= 1);
  const existing = await listSocialActivityImages(id);
  if (!indices.length || indices.length !== existing.length) {
    throw new Error('图片顺序无效');
  }
  const existingSet = new Set(existing.map((img) => img.imageIndex));
  for (const idx of indices) {
    if (!existingSet.has(idx)) throw new Error('图片顺序无效');
  }
  const tempBase = 100000;
  for (let i = 0; i < indices.length; i++) {
    await query(
      `UPDATE social_activity_images SET image_index = $1
       WHERE activity_id = $2 AND image_index = $3`,
      [tempBase + i, id, indices[i]]
    );
  }
  for (let i = 0; i < indices.length; i++) {
    await query(
      `UPDATE social_activity_images SET image_index = $1
       WHERE activity_id = $2 AND image_index = $3`,
      [i + 1, id, tempBase + i]
    );
  }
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
  await ensureSocialRegistrationColumns();
  const feeFen = Math.max(0, parseInt(entry.fee_fen ?? entry.feeFen ?? 0, 10) || 0);
  const paymentStatus = String(entry.payment_status ?? entry.paymentStatus ?? (feeFen > 0 ? 'pending' : 'none')).slice(0, 24);
  const regStatus = String(entry.status ?? (feeFen > 0 && paymentStatus === 'pending' ? 'pending_payment' : 'registered')).slice(0, 24);
  const { rows } = await query(
    `INSERT INTO social_activity_registrations
      (activity_id, member_id, member_name, member_phone, note, group_id, group_name,
       fee_fen, payment_status, payment_note, status, registered_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW())
     ON CONFLICT (activity_id, member_phone)
     DO UPDATE SET
       member_id = EXCLUDED.member_id,
       member_name = EXCLUDED.member_name,
       note = EXCLUDED.note,
       group_id = EXCLUDED.group_id,
       group_name = EXCLUDED.group_name,
       fee_fen = EXCLUDED.fee_fen,
       payment_status = CASE
         WHEN social_activity_registrations.payment_status = 'paid' THEN social_activity_registrations.payment_status
         ELSE EXCLUDED.payment_status
       END,
       status = CASE
         WHEN social_activity_registrations.payment_status = 'paid' THEN 'registered'
         ELSE EXCLUDED.status
       END,
       registered_at = NOW()
     RETURNING *`,
    [
      entry.activity_id,
      entry.member_id || null,
      entry.member_name || '',
      entry.member_phone,
      entry.note || '',
      entry.group_id || entry.groupId || '',
      entry.group_name || entry.groupName || '',
      feeFen,
      paymentStatus,
      entry.payment_note || entry.paymentNote || '',
      regStatus,
    ]
  );
  return mapSocialRegistrationRow(rows[0]);
}

async function markSocialRegistrationPaid(activityId, registrationId, note = '') {
  await ensureSocialRegistrationColumns();
  const { rows } = await query(
    `UPDATE social_activity_registrations
     SET status = 'registered',
         payment_status = 'paid',
         paid_at = NOW(),
         payment_note = COALESCE(NULLIF($3, ''), payment_note)
     WHERE activity_id = $1 AND id = $2
       AND status IN ('pending_payment', 'registered')
     RETURNING *`,
    [activityId, registrationId, String(note || '').slice(0, 200)]
  );
  return mapSocialRegistrationRow(rows[0]);
}

async function getSocialActivityRegistrationById(registrationId) {
  const id = parseInt(registrationId, 10);
  if (!Number.isFinite(id) || id <= 0) return null;
  await ensureSocialRegistrationColumns();
  const { rows } = await query(
    `SELECT * FROM social_activity_registrations WHERE id = $1`,
    [id]
  );
  return mapSocialRegistrationRow(rows[0]);
}

async function ensureSocialActivityPayOrdersTable() {
  await query(`
    CREATE TABLE IF NOT EXISTS social_activity_pay_orders (
      out_trade_no TEXT PRIMARY KEY,
      activity_id TEXT NOT NULL REFERENCES social_activities(activity_id) ON DELETE CASCADE,
      registration_id INTEGER NOT NULL REFERENCES social_activity_registrations(id) ON DELETE CASCADE,
      member_id TEXT,
      member_phone TEXT NOT NULL DEFAULT '',
      openid TEXT NOT NULL DEFAULT '',
      fee_fen INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'created',
      prepay_id TEXT NOT NULL DEFAULT '',
      transaction_id TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      raw_notify JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      paid_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS idx_sapo_registration ON social_activity_pay_orders (registration_id);
    CREATE INDEX IF NOT EXISTS idx_sapo_activity ON social_activity_pay_orders (activity_id);
    CREATE INDEX IF NOT EXISTS idx_sapo_status ON social_activity_pay_orders (status);
  `);
  await query(`
    ALTER TABLE social_activity_pay_orders
      ADD COLUMN IF NOT EXISTS out_refund_no TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS refund_id TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS refund_fen INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS platform_fen INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS host_fen INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS settlement_status TEXT NOT NULL DEFAULT 'none',
      ADD COLUMN IF NOT EXISTS profit_sharing_no TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS profit_sharing_id TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS settled_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS host_openid TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS profit_sharing BOOLEAN NOT NULL DEFAULT FALSE;
  `);
}

function mapPayOrderRow(row) {
  if (!row) return null;
  return {
    outTradeNo: row.out_trade_no,
    activityId: row.activity_id,
    registrationId: row.registration_id,
    memberId: row.member_id || null,
    memberPhone: row.member_phone || '',
    openid: row.openid || '',
    feeFen: row.fee_fen != null ? parseInt(row.fee_fen, 10) || 0 : 0,
    status: row.status || 'created',
    prepayId: row.prepay_id || '',
    transactionId: row.transaction_id || '',
    description: row.description || '',
    rawNotify: row.raw_notify || null,
    createdAt: row.created_at,
    paidAt: row.paid_at || null,
    outRefundNo: row.out_refund_no || '',
    refundId: row.refund_id || '',
    refundFen: row.refund_fen != null ? parseInt(row.refund_fen, 10) || 0 : 0,
    refundedAt: row.refunded_at || null,
    platformFen: row.platform_fen != null ? parseInt(row.platform_fen, 10) || 0 : 0,
    hostFen: row.host_fen != null ? parseInt(row.host_fen, 10) || 0 : 0,
    settlementStatus: row.settlement_status || 'none',
    profitSharingNo: row.profit_sharing_no || '',
    profitSharingId: row.profit_sharing_id || '',
    settledAt: row.settled_at || null,
    hostOpenid: row.host_openid || '',
    profitSharing: !!row.profit_sharing,
  };
}

async function createSocialActivityPayOrder(entry) {
  await ensureSocialActivityPayOrdersTable();
  const { rows } = await query(
    `INSERT INTO social_activity_pay_orders
      (out_trade_no, activity_id, registration_id, member_id, member_phone, openid,
       fee_fen, status, description, platform_fen, host_fen, profit_sharing, host_openid, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'created', $8, $9, $10, $11, $12, NOW())
     RETURNING *`,
    [
      entry.outTradeNo || entry.out_trade_no,
      entry.activityId || entry.activity_id,
      entry.registrationId || entry.registration_id,
      entry.memberId || entry.member_id || null,
      entry.memberPhone || entry.member_phone || '',
      entry.openid || '',
      Math.max(0, parseInt(entry.feeFen ?? entry.fee_fen ?? 0, 10) || 0),
      String(entry.description || '').slice(0, 120),
      Math.max(0, parseInt(entry.platformFen ?? entry.platform_fen ?? 0, 10) || 0),
      Math.max(0, parseInt(entry.hostFen ?? entry.host_fen ?? 0, 10) || 0),
      !!(entry.profitSharing ?? entry.profit_sharing),
      entry.hostOpenid || entry.host_openid || '',
    ]
  );
  return mapPayOrderRow(rows[0]);
}

async function updateSocialActivityPayOrder(outTradeNo, patch = {}) {
  await ensureSocialActivityPayOrdersTable();
  const fields = [];
  const params = [];
  const map = {
    prepayId: 'prepay_id',
    prepay_id: 'prepay_id',
    status: 'status',
    openid: 'openid',
    transactionId: 'transaction_id',
    transaction_id: 'transaction_id',
  };
  Object.entries(map).forEach(([key, col]) => {
    if (patch[key] !== undefined) {
      params.push(patch[key]);
      fields.push(`${col} = $${params.length}`);
    }
  });
  if (!fields.length) return getSocialActivityPayOrder(outTradeNo);
  params.push(outTradeNo);
  const { rows } = await query(
    `UPDATE social_activity_pay_orders SET ${fields.join(', ')}
     WHERE out_trade_no = $${params.length}
     RETURNING *`,
    params
  );
  return mapPayOrderRow(rows[0]);
}

async function getSocialActivityPayOrder(outTradeNo) {
  const no = String(outTradeNo || '').trim();
  if (!no) return null;
  await ensureSocialActivityPayOrdersTable();
  const { rows } = await query(
    `SELECT * FROM social_activity_pay_orders WHERE out_trade_no = $1`,
    [no]
  );
  return mapPayOrderRow(rows[0]);
}

async function findOpenPayOrderForRegistration(registrationId) {
  const id = parseInt(registrationId, 10);
  if (!Number.isFinite(id) || id <= 0) return null;
  await ensureSocialActivityPayOrdersTable();
  const { rows } = await query(
    `SELECT * FROM social_activity_pay_orders
     WHERE registration_id = $1 AND status IN ('created', 'paying')
     ORDER BY created_at DESC LIMIT 1`,
    [id]
  );
  return mapPayOrderRow(rows[0]);
}

async function markSocialActivityPayOrderPaid(outTradeNo, extras = {}) {
  await ensureSocialActivityPayOrdersTable();
  const { rows } = await query(
    `UPDATE social_activity_pay_orders
     SET status = 'paid',
         paid_at = COALESCE(paid_at, NOW()),
         transaction_id = COALESCE(NULLIF($2, ''), transaction_id),
         raw_notify = COALESCE($3::jsonb, raw_notify),
         settlement_status = CASE
           WHEN settlement_status = 'none' AND host_fen > 0 THEN 'pending'
           ELSE settlement_status
         END
     WHERE out_trade_no = $1
     RETURNING *`,
    [
      outTradeNo,
      String(extras.transactionId || extras.transaction_id || ''),
      extras.rawNotify ? JSON.stringify(extras.rawNotify) : null,
    ]
  );
  return mapPayOrderRow(rows[0]);
}

async function findPaidPayOrderForRegistration(registrationId) {
  const id = parseInt(registrationId, 10);
  if (!Number.isFinite(id) || id <= 0) return null;
  await ensureSocialActivityPayOrdersTable();
  const { rows } = await query(
    `SELECT * FROM social_activity_pay_orders
     WHERE registration_id = $1 AND status = 'paid'
     ORDER BY paid_at DESC NULLS LAST, created_at DESC
     LIMIT 1`,
    [id]
  );
  return mapPayOrderRow(rows[0]);
}

async function markSocialActivityPayOrderRefunding(outTradeNo, patch = {}) {
  await ensureSocialActivityPayOrdersTable();
  const { rows } = await query(
    `UPDATE social_activity_pay_orders
     SET status = 'refunding',
         out_refund_no = COALESCE(NULLIF($2, ''), out_refund_no),
         refund_fen = COALESCE($3, refund_fen),
         settlement_status = CASE
           WHEN settlement_status IN ('pending', 'processing') THEN 'cancelled'
           ELSE settlement_status
         END
     WHERE out_trade_no = $1 AND status IN ('paid', 'refunding')
     RETURNING *`,
    [
      outTradeNo,
      String(patch.outRefundNo || patch.out_refund_no || ''),
      patch.refundFen != null ? parseInt(patch.refundFen, 10) || 0 : null,
    ]
  );
  return mapPayOrderRow(rows[0]);
}

async function markSocialActivityPayOrderRefunded(outTradeNo, extras = {}) {
  await ensureSocialActivityPayOrdersTable();
  const { rows } = await query(
    `UPDATE social_activity_pay_orders
     SET status = 'refunded',
         refunded_at = COALESCE(refunded_at, NOW()),
         refund_id = COALESCE(NULLIF($2, ''), refund_id),
         out_refund_no = COALESCE(NULLIF($3, ''), out_refund_no),
         refund_fen = COALESCE($4, refund_fen),
         settlement_status = 'cancelled'
     WHERE out_trade_no = $1
     RETURNING *`,
    [
      outTradeNo,
      String(extras.refundId || extras.refund_id || ''),
      String(extras.outRefundNo || extras.out_refund_no || ''),
      extras.refundFen != null ? parseInt(extras.refundFen, 10) || 0 : null,
    ]
  );
  return mapPayOrderRow(rows[0]);
}

async function closeSocialActivityPayOrder(outTradeNo) {
  await ensureSocialActivityPayOrdersTable();
  const { rows } = await query(
    `UPDATE social_activity_pay_orders
     SET status = 'closed'
     WHERE out_trade_no = $1 AND status IN ('created', 'paying')
     RETURNING *`,
    [outTradeNo]
  );
  return mapPayOrderRow(rows[0]);
}

async function getSocialActivityPayOrderByRefundNo(outRefundNo) {
  const no = String(outRefundNo || '').trim();
  if (!no) return null;
  await ensureSocialActivityPayOrdersTable();
  const { rows } = await query(
    `SELECT * FROM social_activity_pay_orders WHERE out_refund_no = $1 LIMIT 1`,
    [no]
  );
  return mapPayOrderRow(rows[0]);
}

async function listPaidPayOrdersForSettlement(activityId) {
  await ensureSocialActivityPayOrdersTable();
  const { rows } = await query(
    `SELECT * FROM social_activity_pay_orders
     WHERE activity_id = $1
       AND status = 'paid'
       AND settlement_status IN ('pending', 'failed')
       AND host_fen > 0
     ORDER BY paid_at ASC NULLS LAST, created_at ASC`,
    [activityId]
  );
  return rows.map(mapPayOrderRow);
}

async function listPayOrdersByActivity(activityId) {
  await ensureSocialActivityPayOrdersTable();
  const { rows } = await query(
    `SELECT * FROM social_activity_pay_orders
     WHERE activity_id = $1
     ORDER BY created_at DESC`,
    [activityId]
  );
  return rows.map(mapPayOrderRow);
}

async function markSocialActivityPayOrderSettling(outTradeNo, patch = {}) {
  await ensureSocialActivityPayOrdersTable();
  const { rows } = await query(
    `UPDATE social_activity_pay_orders
     SET settlement_status = 'processing',
         profit_sharing_no = COALESCE(NULLIF($2, ''), profit_sharing_no),
         host_openid = COALESCE(NULLIF($3, ''), host_openid)
     WHERE out_trade_no = $1 AND status = 'paid'
     RETURNING *`,
    [
      outTradeNo,
      String(patch.profitSharingNo || patch.profit_sharing_no || ''),
      String(patch.hostOpenid || patch.host_openid || ''),
    ]
  );
  return mapPayOrderRow(rows[0]);
}

async function markSocialActivityPayOrderSettled(outTradeNo, extras = {}) {
  await ensureSocialActivityPayOrdersTable();
  const { rows } = await query(
    `UPDATE social_activity_pay_orders
     SET settlement_status = 'settled',
         settled_at = COALESCE(settled_at, NOW()),
         profit_sharing_id = COALESCE(NULLIF($2, ''), profit_sharing_id),
         profit_sharing_no = COALESCE(NULLIF($3, ''), profit_sharing_no)
     WHERE out_trade_no = $1
     RETURNING *`,
    [
      outTradeNo,
      String(extras.profitSharingId || extras.profit_sharing_id || ''),
      String(extras.profitSharingNo || extras.profit_sharing_no || ''),
    ]
  );
  return mapPayOrderRow(rows[0]);
}

async function markSocialActivityPayOrderSettleFailed(outTradeNo, note = '') {
  await ensureSocialActivityPayOrdersTable();
  const { rows } = await query(
    `UPDATE social_activity_pay_orders
     SET settlement_status = 'failed',
         description = CASE
           WHEN $2 <> '' THEN LEFT(description || ' |结算失败:' || $2, 200)
           ELSE description
         END
     WHERE out_trade_no = $1
     RETURNING *`,
    [outTradeNo, String(note || '').slice(0, 80)]
  );
  return mapPayOrderRow(rows[0]);
}

async function markSocialRegistrationRefunded(activityId, registrationId, note = '') {
  await ensureSocialRegistrationColumns();
  const { rows } = await query(
    `UPDATE social_activity_registrations
     SET status = 'cancelled',
         payment_status = 'refunded',
         payment_note = COALESCE(NULLIF($3, ''), payment_note)
     WHERE activity_id = $1 AND id = $2
     RETURNING *`,
    [activityId, registrationId, String(note || '').slice(0, 200)]
  );
  return mapSocialRegistrationRow(rows[0]);
}

async function getActivitySettlementSummary(activityId) {
  await ensureSocialActivityPayOrdersTable();
  const { rows } = await query(
    `SELECT
       COUNT(*) FILTER (WHERE status = 'paid')::int AS paid_count,
       COALESCE(SUM(fee_fen) FILTER (WHERE status = 'paid'), 0)::int AS paid_fen,
       COALESCE(SUM(host_fen) FILTER (WHERE status = 'paid' AND settlement_status IN ('pending','failed')), 0)::int AS pending_host_fen,
       COALESCE(SUM(host_fen) FILTER (WHERE settlement_status = 'settled'), 0)::int AS settled_host_fen,
       COALESCE(SUM(platform_fen) FILTER (WHERE status = 'paid'), 0)::int AS platform_fen,
       COALESCE(SUM(refund_fen) FILTER (WHERE status = 'refunded'), 0)::int AS refunded_fen,
       COUNT(*) FILTER (WHERE settlement_status = 'pending')::int AS pending_count
     FROM social_activity_pay_orders
     WHERE activity_id = $1`,
    [activityId]
  );
  const row = rows[0] || {};
  return {
    paidCount: row.paid_count || 0,
    paidFen: row.paid_fen || 0,
    pendingHostFen: row.pending_host_fen || 0,
    settledHostFen: row.settled_host_fen || 0,
    platformFen: row.platform_fen || 0,
    refundedFen: row.refunded_fen || 0,
    pendingCount: row.pending_count || 0,
  };
}

async function cancelSocialActivityRegistration(activityId, memberPhone) {
  const { rows } = await query(
    `UPDATE social_activity_registrations
     SET status = 'cancelled'
     WHERE activity_id = $1 AND member_phone = $2 AND status IN ('registered', 'pending_payment')
     RETURNING *`,
    [activityId, memberPhone]
  );
  return mapSocialRegistrationRow(rows[0]);
}

async function getSocialActivityRegistrationByMemberId(activityId, memberId) {
  const id = String(memberId || '').trim();
  if (!id) return null;
  const { rows } = await query(
    `SELECT * FROM social_activity_registrations
     WHERE activity_id = $1 AND member_id = $2 AND status IN ('registered', 'pending_payment')
     ORDER BY registered_at DESC LIMIT 1`,
    [activityId, id]
  );
  return mapSocialRegistrationRow(rows[0]);
}

async function cancelSocialActivityRegistrationByMemberId(activityId, memberId) {
  const id = String(memberId || '').trim();
  if (!id) return null;
  const { rows } = await query(
    `UPDATE social_activity_registrations
     SET status = 'cancelled'
     WHERE activity_id = $1 AND member_id = $2 AND status IN ('registered', 'pending_payment')
     RETURNING *`,
    [activityId, id]
  );
  return mapSocialRegistrationRow(rows[0]);
}

async function confirmSocialActivityCheckIn(activityId, { memberId, memberPhone } = {}) {
  const id = String(memberId || '').trim();
  const phone = String(memberPhone || '').trim();
  let rows;
  if (id) {
    ({ rows } = await query(
      `UPDATE social_activity_registrations
       SET checked_in_at = COALESCE(checked_in_at, NOW())
       WHERE activity_id = $1 AND member_id = $2 AND status = 'registered'
       RETURNING *`,
      [activityId, id]
    ));
  } else if (phone) {
    ({ rows } = await query(
      `UPDATE social_activity_registrations
       SET checked_in_at = COALESCE(checked_in_at, NOW())
       WHERE activity_id = $1 AND member_phone = $2 AND status = 'registered'
       RETURNING *`,
      [activityId, phone]
    ));
  } else {
    return null;
  }
  return mapSocialRegistrationRow(rows[0]);
}

async function listSocialActivityRegistrationsByMemberId(memberId) {
  const id = String(memberId || '').trim();
  if (!id) return [];
  const { rows } = await query(
    `SELECT r.*,
            a.title,
            a.start_at,
            a.end_at,
            a.location,
            a.category,
            a.description,
            a.cover_image,
            a.max_participants,
            a.status AS activity_status,
            (SELECT COUNT(*)::int FROM social_activity_registrations r2
             WHERE r2.activity_id = a.activity_id AND r2.status IN ('registered', 'pending_payment')) AS registration_count
     FROM social_activity_registrations r
     JOIN social_activities a ON a.activity_id = r.activity_id
     WHERE r.member_id = $1 AND r.status IN ('registered', 'pending_payment')
     ORDER BY a.start_at DESC`,
    [id]
  );
  return rows.map((row) => ({
    ...mapSocialRegistrationRow(row),
    activityTitle: row.title,
    activityStartAt: row.start_at,
    activityEndAt: row.end_at || null,
    activityLocation: row.location || '',
    activityCategory: row.category || '',
    activityDescription: row.description || '',
    activityCoverImage: row.cover_image || '',
    activityMaxParticipants: row.max_participants || 0,
    activityStatus: row.activity_status || '',
    registrationCount: row.registration_count || 0,
  }));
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
    `SELECT r.*,
            a.title,
            a.start_at,
            a.end_at,
            a.location,
            a.category,
            a.description,
            a.cover_image,
            a.max_participants,
            a.status AS activity_status,
            (SELECT COUNT(*)::int FROM social_activity_registrations r2
             WHERE r2.activity_id = a.activity_id AND r2.status IN ('registered', 'pending_payment')) AS registration_count
     FROM social_activity_registrations r
     JOIN social_activities a ON a.activity_id = r.activity_id
     WHERE r.member_phone = $1 AND r.status IN ('registered', 'pending_payment')
     ORDER BY a.start_at DESC`,
    [phone]
  );
  return rows.map((row) => ({
    ...mapSocialRegistrationRow(row),
    activityTitle: row.title,
    activityStartAt: row.start_at,
    activityEndAt: row.end_at || null,
    activityLocation: row.location || '',
    activityCategory: row.category || '',
    activityDescription: row.description || '',
    activityCoverImage: row.cover_image || '',
    activityMaxParticipants: row.max_participants || 0,
    activityStatus: row.activity_status || '',
    registrationCount: row.registration_count || 0,
  }));
}

/**
 * 「认识的人」：我参加过的活动里出现过的其他参与者（按会员去重，不含自己）。
 * 与「参与活动」用同一批报名记录（registered / pending_payment），
 * 与旧版煤球资料接口 fetchStatsForUser 的口径一致。
 */
async function countOtherParticipantsForMember(memberId) {
  const id = String(memberId || '').trim();
  if (!id) return 0;
  const { rows } = await query(
    `WITH my_activities AS (
       SELECT DISTINCT activity_id
         FROM social_activity_registrations
        WHERE member_id = $1 AND status IN ('registered', 'pending_payment')
     )
     SELECT COUNT(DISTINCT r.member_id)::int AS n
       FROM social_activity_registrations r
       JOIN my_activities a ON a.activity_id = r.activity_id
      WHERE r.member_id IS NOT NULL AND r.member_id <> $1`,
    [id]
  );
  return Number(rows[0]?.n || 0);
}

/**
 * 「煤球派对」：报名过并且匹配成功的期数（按周去重）。
 * 报名表 + 结果表取交集 → 只要报名后匹配成功就算参与。
 */
async function countMatchedTuesdayWeeks(memberId) {
  const id = String(memberId || '').trim();
  if (!id) return 0;
  const { rows } = await query(
    `SELECT COUNT(DISTINCT r.week_key)::int AS n
       FROM tuesday_match_results r
       JOIN tuesday_match_enrollments e
         ON e.week_key = r.week_key AND e.member_id = $1
      WHERE r.member_a_id = $1 OR r.member_b_id = $1`,
    [id]
  );
  return Number(rows[0]?.n || 0);
}

async function insertMemberChatInsight(row) {
  const {
    memberId,
    sessionId,
    source,
    summary,
    tags,
    moodThemes,
    moodSentiment,
    partnerHints,
    socialPrefs,
    rawExcerpt,
    confidence,
  } = row || {};

  const { rows } = await query(
    `INSERT INTO member_chat_insights (
      member_id, session_id, source, summary, tags, mood_themes, mood_sentiment,
      partner_hints, social_prefs, raw_excerpt, confidence
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
    RETURNING *`,
    [
      memberId,
      sessionId || null,
      source || 'coal_chat',
      summary || '',
      JSON.stringify(tags || []),
      JSON.stringify(moodThemes || []),
      moodSentiment == null ? null : Number(moodSentiment),
      JSON.stringify(partnerHints || []),
      JSON.stringify(socialPrefs || []),
      rawExcerpt || '',
      confidence == null ? null : Number(confidence),
    ]
  );
  return mapChatInsightRow(rows[0]);
}

function mapChatInsightRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    memberId: row.member_id,
    sessionId: row.session_id,
    source: row.source,
    summary: row.summary,
    tags: row.tags || [],
    moodThemes: row.mood_themes || [],
    moodSentiment: row.mood_sentiment,
    partnerHints: row.partner_hints || [],
    socialPrefs: row.social_prefs || [],
    rawExcerpt: row.raw_excerpt,
    confidence: row.confidence,
    createdAt: row.created_at,
  };
}

async function listRecentChatInsights(memberId, limit = 3) {
  const lim = Math.min(10, Math.max(1, parseInt(limit, 10) || 3));
  const { rows } = await query(
    `SELECT * FROM member_chat_insights
     WHERE member_id = $1
     ORDER BY created_at DESC
     LIMIT $2`,
    [memberId, lim]
  );
  return rows.map(mapChatInsightRow);
}

async function listMemberChatInsights(memberId, limit = 20) {
  return listRecentChatInsights(memberId, limit);
}

function mapCoalChatMessageRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    memberId: row.member_id,
    phone: row.phone || '',
    role: row.role,
    content: row.content,
    createdAt: row.created_at,
  };
}

async function insertCoalChatMessage(row) {
  const { memberId, phone, role, content } = row || {};
  const normalizedRole = role === 'user' ? 'user' : 'assistant';
  const { rows } = await query(
    `INSERT INTO coal_chat_messages (member_id, phone, role, content)
     VALUES ($1,$2,$3,$4)
     RETURNING *`,
    [memberId || null, phone || '', normalizedRole, String(content || '').trim()]
  );
  return mapCoalChatMessageRow(rows[0]);
}

async function listCoalChatMessages(opts = {}) {
  const memberId = opts.memberId ? String(opts.memberId).trim() : '';
  const phone = opts.phone ? String(opts.phone).trim() : '';
  const limit = Math.min(300, Math.max(1, parseInt(opts.limit, 10) || 80));
  const since = opts.since ? new Date(opts.since) : null;
  if (!memberId && !phone) return [];

  let where = '';
  const params = [];
  if (memberId) {
    params.push(memberId);
    where += `(member_id = $${params.length}`;
    if (phone) {
      params.push(phone);
      where += ` OR phone = $${params.length}`;
    }
    where += ')';
  } else {
    params.push(phone);
    where += `phone = $${params.length}`;
  }
  if (since && !Number.isNaN(since.getTime())) {
    params.push(since);
    where += ` AND created_at >= $${params.length}`;
  }

  params.push(limit);
  const sql = `
    SELECT * FROM (
      SELECT * FROM coal_chat_messages
      WHERE ${where}
      ORDER BY created_at DESC
      LIMIT $${params.length}
    ) recent
    ORDER BY created_at ASC`;

  const { rows } = await query(sql, params);
  return rows.map(mapCoalChatMessageRow);
}

async function countCoalChatUserMessagesSince(opts = {}) {
  const memberId = opts.memberId ? String(opts.memberId).trim() : '';
  const phone = opts.phone ? String(opts.phone).trim() : '';
  const since = opts.since ? new Date(opts.since) : null;
  if (!memberId && !phone) return 0;
  if (!since || Number.isNaN(since.getTime())) return 0;

  let sql = `SELECT COUNT(*)::int AS cnt FROM coal_chat_messages WHERE role = 'user' AND created_at >= $1 AND (`;
  const params = [since];
  if (memberId) {
    params.push(memberId);
    sql += `member_id = $${params.length}`;
    if (phone) {
      params.push(phone);
      sql += ` OR phone = $${params.length}`;
    }
  } else {
    params.push(phone);
    sql += `phone = $${params.length}`;
  }
  sql += ')';

  const { rows } = await query(sql, params);
  return rows[0] && rows[0].cnt != null ? parseInt(rows[0].cnt, 10) : 0;
}

function mapChatPromptUsageRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    memberId: row.member_id || '',
    phone: row.phone || '',
    dayKey: row.day_key,
    usedAt: row.used_at,
  };
}

async function getChatPromptUsage(opts = {}) {
  const memberId = opts.memberId ? String(opts.memberId).trim() : '';
  const phone = opts.phone ? String(opts.phone).trim() : '';
  const dayKey = opts.dayKey ? String(opts.dayKey).trim() : '';
  if (!dayKey || (!memberId && !phone)) return null;

  let sql = `SELECT * FROM coal_chat_prompt_usage WHERE day_key = $1 AND (`;
  const params = [dayKey];
  if (memberId) {
    params.push(memberId);
    sql += `member_id = $${params.length}`;
    if (phone) {
      params.push(phone);
      sql += ` OR phone = $${params.length}`;
    }
  } else {
    params.push(phone);
    sql += `phone = $${params.length}`;
  }
  sql += ') ORDER BY used_at DESC LIMIT 1';

  const { rows } = await query(sql, params);
  return mapChatPromptUsageRow(rows[0]);
}

async function markChatPromptUsed(opts = {}) {
  const memberIdRaw = opts.memberId ? String(opts.memberId).trim() : '';
  const phone = opts.phone ? String(opts.phone).trim() : '';
  const dayKey = opts.dayKey ? String(opts.dayKey).trim() : '';
  if (!dayKey || (!memberIdRaw && !phone)) {
    return { error: '缺少用户身份或周期标识' };
  }

  let memberId = memberIdRaw || '';
  if (memberId) {
    const member = await findMemberById(memberId);
    if (!member) memberId = '';
  }
  if (!memberId && !phone) {
    return { error: '缺少有效用户身份' };
  }

  const existing = await getChatPromptUsage({ memberId, phone, dayKey });
  if (existing) {
    return { ok: true, used: true, alreadyUsed: true, usage: existing };
  }

  const { rows } = await query(
    `INSERT INTO coal_chat_prompt_usage (member_id, phone, day_key)
     VALUES ($1,$2,$3)
     RETURNING *`,
    [memberId || null, phone || '', dayKey]
  );
  return { ok: true, used: true, alreadyUsed: false, usage: mapChatPromptUsageRow(rows[0]) };
}

async function findCoalAppUserRow(opts = {}) {
  const memberId = opts.memberId ? String(opts.memberId).trim() : '';
  const phone = opts.phone ? String(opts.phone).trim() : '';
  if (!memberId && !phone) return null;
  if (memberId) {
    const { rows } = await query(
      `SELECT * FROM coal_app_users WHERE member_id = $1 ORDER BY updated_at DESC LIMIT 1`,
      [memberId]
    );
    if (rows[0]) return rows[0];
  }
  if (phone) {
    const { rows } = await query(
      `SELECT * FROM coal_app_users WHERE phone = $1 ORDER BY updated_at DESC LIMIT 1`,
      [phone]
    );
    return rows[0] || null;
  }
  return null;
}

async function linkCoalAppUserMember(userId, memberId) {
  const id = parseInt(userId, 10);
  const mid = String(memberId || '').trim();
  if (!id || !mid) return null;
  const { rows } = await query(
    `UPDATE coal_app_users SET member_id = $2, updated_at = NOW() WHERE id = $1 RETURNING *`,
    [id, mid]
  );
  return rows[0] || null;
}

async function updateCoalAppUserGrowth(userId, coalLevel, coalXp) {
  const id = parseInt(userId, 10);
  if (!id) return null;
  const level = Math.max(1, parseInt(coalLevel, 10) || 1);
  const xp = Math.max(0, Math.min(99, parseInt(coalXp, 10) || 0));
  const { rows } = await query(
    `UPDATE coal_app_users SET coal_level = $2, coal_xp = $3, updated_at = NOW() WHERE id = $1 RETURNING *`,
    [id, level, xp]
  );
  return rows[0] || null;
}

async function insertCoalXpLog(row) {
  const memberId = row?.memberId ? String(row.memberId).trim() : '';
  const phone = row?.phone ? String(row.phone).trim() : '';
  const eventType = String(row?.eventType || '').trim();
  const refId = String(row?.refId || '').trim() || 'default';
  const xp = Math.max(0, parseInt(row?.xp, 10) || 0);
  if (!eventType) return null;
  const { rows } = await query(
    `INSERT INTO coal_xp_logs (member_id, phone, event_type, ref_id, xp)
     VALUES ($1,$2,$3,$4,$5)
     RETURNING *`,
    [memberId || null, phone || '', eventType, refId, xp]
  );
  return rows[0] || null;
}

async function findCoalXpLog(opts = {}) {
  const memberId = opts.memberId ? String(opts.memberId).trim() : '';
  const phone = opts.phone ? String(opts.phone).trim() : '';
  const eventType = String(opts.eventType || '').trim();
  const refId = String(opts.refId || '').trim();
  if (!eventType || !refId || (!memberId && !phone)) return null;

  let sql = `SELECT * FROM coal_xp_logs WHERE event_type = $1 AND ref_id = $2 AND (`;
  const params = [eventType, refId];
  if (memberId) {
    params.push(memberId);
    sql += `member_id = $${params.length}`;
    if (phone) {
      params.push(phone);
      sql += ` OR phone = $${params.length}`;
    }
  } else {
    params.push(phone);
    sql += `phone = $${params.length}`;
  }
  sql += ') ORDER BY created_at DESC LIMIT 1';
  const { rows } = await query(sql, params);
  return rows[0] || null;
}

async function sumCoalXpSince(opts = {}) {
  const memberId = opts.memberId ? String(opts.memberId).trim() : '';
  const phone = opts.phone ? String(opts.phone).trim() : '';
  const eventType = String(opts.eventType || '').trim();
  const since = opts.since ? new Date(opts.since) : null;
  if (!eventType || (!memberId && !phone) || !since || Number.isNaN(since.getTime())) return 0;

  let sql = `SELECT COALESCE(SUM(xp), 0)::int AS total FROM coal_xp_logs
    WHERE event_type = $1 AND created_at >= $2 AND (`;
  const params = [eventType, since];
  if (memberId) {
    params.push(memberId);
    sql += `member_id = $${params.length}`;
    if (phone) {
      params.push(phone);
      sql += ` OR phone = $${params.length}`;
    }
  } else {
    params.push(phone);
    sql += `phone = $${params.length}`;
  }
  sql += ')';
  const { rows } = await query(sql, params);
  return rows[0]?.total ?? 0;
}

function mapFortuneLogRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    memberId: row.member_id,
    phone: row.phone || '',
    mood: row.mood || '',
    title: row.title || '',
    luckRate: row.luck_rate,
    description: row.description || '',
    suggestion: row.suggestion || '',
    createdAt: row.created_at,
  };
}

async function insertFortuneLog(row) {
  const { memberId, phone, mood, title, luckRate, description, suggestion } = row || {};
  const { rows } = await query(
    `INSERT INTO member_fortune_logs
      (member_id, phone, mood, title, luck_rate, description, suggestion)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     RETURNING *`,
    [
      memberId || null,
      phone || '',
      mood || '',
      title || '',
      Math.max(0, Math.min(100, parseInt(luckRate, 10) || 0)),
      description || '',
      suggestion || '',
    ]
  );
  return mapFortuneLogRow(rows[0]);
}

async function getFortuneLogSince(opts = {}) {
  const memberId = opts.memberId ? String(opts.memberId).trim() : '';
  const phone = opts.phone ? String(opts.phone).trim() : '';
  const since = opts.since ? new Date(opts.since) : null;
  if (!memberId && !phone) return null;
  if (!since || Number.isNaN(since.getTime())) return null;

  let sql = `SELECT * FROM member_fortune_logs WHERE created_at >= $1 AND (`;
  const params = [since];
  if (memberId) {
    params.push(memberId);
    sql += `member_id = $${params.length}`;
    if (phone) {
      params.push(phone);
      sql += ` OR phone = $${params.length}`;
    }
  } else {
    params.push(phone);
    sql += `phone = $${params.length}`;
  }
  sql += ') ORDER BY created_at DESC LIMIT 1';

  const { rows } = await query(sql, params);
  return mapFortuneLogRow(rows[0]);
}

async function listMemberFortuneLogs(opts = {}) {
  const memberId = opts.memberId ? String(opts.memberId).trim() : '';
  const phone = opts.phone ? String(opts.phone).trim() : '';
  const limit = Math.min(100, Math.max(1, parseInt(opts.limit, 10) || 30));
  if (!memberId && !phone) return [];

  let sql = `SELECT * FROM member_fortune_logs WHERE `;
  const params = [];
  if (memberId) {
    params.push(memberId);
    sql += `(member_id = $${params.length}`;
    if (phone) {
      params.push(phone);
      sql += ` OR phone = $${params.length}`;
    }
    sql += ')';
  } else {
    params.push(phone);
    sql += `phone = $${params.length}`;
  }
  params.push(limit);
  sql += ` ORDER BY created_at DESC LIMIT $${params.length}`;

  const { rows } = await query(sql, params);
  return rows.map(mapFortuneLogRow);
}

function mapAppSuggestionRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    memberId: row.member_id,
    memberName: row.member_name || '',
    phone: row.phone || '',
    content: row.content,
    aiResponse: row.ai_response,
    status: row.status,
    createdAt: row.created_at,
  };
}

async function insertAppSuggestion(row) {
  const { memberId, phone, content, aiResponse, status } = row || {};
  const { rows } = await query(
    `INSERT INTO app_suggestions (member_id, phone, content, ai_response, status)
     VALUES ($1,$2,$3,$4,$5)
     RETURNING *`,
    [
      memberId || null,
      phone || '',
      content,
      aiResponse || '',
      status || 'new',
    ]
  );
  return mapAppSuggestionRow(rows[0]);
}

async function listAppSuggestions(opts = {}) {
  const { memberId, status, since, limit = 20, offset = 0 } = opts;
  const params = [];
  const conds = [];
  if (memberId) {
    params.push(memberId);
    conds.push(`s.member_id = $${params.length}`);
  }
  if (status) {
    params.push(status);
    conds.push(`s.status = $${params.length}`);
  }
  if (since) {
    params.push(since);
    conds.push(`s.created_at >= $${params.length}::timestamptz`);
  }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const lim = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
  const off = Math.max(0, parseInt(offset, 10) || 0);

  const countSql = `SELECT COUNT(*)::int AS c FROM app_suggestions s ${where}`;
  const { rows: countRows } = await query(countSql, params);
  const total = countRows[0]?.c ?? 0;

  params.push(lim, off);
  const { rows } = await query(
    `SELECT s.*, m.profile->>'name' AS member_name
     FROM app_suggestions s
     LEFT JOIN members m ON m.member_id = s.member_id
     ${where}
     ORDER BY s.created_at DESC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return { items: rows.map(mapAppSuggestionRow), total };
}

async function countAppSuggestions(opts = {}) {
  const { status, since } = opts;
  const params = [];
  const conds = [];
  if (status) {
    params.push(status);
    conds.push(`status = $${params.length}`);
  }
  if (since) {
    params.push(since);
    conds.push(`created_at >= $${params.length}::timestamptz`);
  }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const { rows } = await query(`SELECT COUNT(*)::int AS c FROM app_suggestions ${where}`, params);
  return rows[0]?.c ?? 0;
}

async function updateAppSuggestionStatus(id, status) {
  const { rows } = await query(
    `UPDATE app_suggestions SET status = $2 WHERE id = $1 RETURNING *`,
    [id, status]
  );
  return mapAppSuggestionRow(rows[0]);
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
  findMemberByWechatOpenid,
  findAppUserByUserId,
  findAppUserByMemberId,
  findAppUserByOpenid,
  findAppUserByPhone,
  upsertAppUser,
  touchAppUserLogin,
  findMembersByPhoneSuffix,
  findMembersByIdSuffix,
  upsertMember,
  allocateMemberNo,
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
  listFirstMemberPhotosForIds,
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
  getTuesdayMatchCapacity,
  setTuesdayMatchCapacity,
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
  getTuesdayMatchPairRank,
  listTuesdayMatchHistoricalPairKeys,
  listTuesdayMatchBlockedPairKeys,
  upsertTuesdayMatchPairExclusion,
  tuesdayMatchPairKey,
  getTuesdayMatchFeedback,
  getTuesdayMatchFeedbackById,
  deleteTuesdayMatchFeedbacks,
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
  countOtherParticipantsForMember,
  countMatchedTuesdayWeeks,
  ensureSocialRegistrationColumns,
  countRegistrationsByGroup,
  listRegistrationMembersByGroup,
  markSocialRegistrationPaid,
  getSocialActivityRegistrationById,
  ensureSocialActivityPayOrdersTable,
  createSocialActivityPayOrder,
  updateSocialActivityPayOrder,
  getSocialActivityPayOrder,
  findOpenPayOrderForRegistration,
  markSocialActivityPayOrderPaid,
  findPaidPayOrderForRegistration,
  markSocialActivityPayOrderRefunding,
  markSocialActivityPayOrderRefunded,
  closeSocialActivityPayOrder,
  getSocialActivityPayOrderByRefundNo,
  listPaidPayOrdersForSettlement,
  listPayOrdersByActivity,
  markSocialActivityPayOrderSettling,
  markSocialActivityPayOrderSettled,
  markSocialActivityPayOrderSettleFailed,
  markSocialRegistrationRefunded,
  getActivitySettlementSummary,
  getSocialActivityRegistrationByMemberId,
  cancelSocialActivityRegistrationByMemberId,
  confirmSocialActivityCheckIn,
  listSocialActivityRegistrationsByMemberId,
  listSocialActivityImages,
  reorderSocialActivityImages,
  insertMemberChatInsight,
  listRecentChatInsights,
  listMemberChatInsights,
  insertCoalChatMessage,
  listCoalChatMessages,
  countCoalChatUserMessagesSince,
  getChatPromptUsage,
  markChatPromptUsed,
  findCoalAppUserRow,
  linkCoalAppUserMember,
  updateCoalAppUserGrowth,
  insertCoalXpLog,
  findCoalXpLog,
  sumCoalXpSince,
  insertFortuneLog,
  getFortuneLogSince,
  listMemberFortuneLogs,
  insertAppSuggestion,
  listAppSuggestions,
  countAppSuggestions,
  updateAppSuggestionStatus,
};
