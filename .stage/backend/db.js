require('./load-env');
const { Pool } = require('pg');
const { getPgPoolOptions } = require('./pg-pool-config');
const dbExtensions = require('./db-ext-missing');

const pool = new Pool(getPgPoolOptions({
  max: parseInt(process.env.PG_POOL_MAX, 10) || 10,
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 30000,
}));
pool.on('error', (err) => {
  console.error('[db] idle client error:', err.message);
});

async function query(text, params) {
  return pool.query(text, params);
}

async function writeQuery(text, params) {
  // 复用连接池：每次 new Client 需要约 50ms 建连，池内取连接约 0.1ms
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(text, params);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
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
    CREATE INDEX IF NOT EXISTS idx_members_registered_at ON members (registered_at DESC);
    /* 后台会员列表高频筛选/排序：到期时间、性别、城市、姓名 */
    CREATE INDEX IF NOT EXISTS idx_members_expires_at ON members (expires_at);
    CREATE INDEX IF NOT EXISTS idx_members_gender ON members ((profile->>'gender'));
    CREATE INDEX IF NOT EXISTS idx_members_city ON members ((profile->>'city'));
    CREATE INDEX IF NOT EXISTS idx_members_name ON members ((lower(profile->>'name')));
    CREATE INDEX IF NOT EXISTS idx_member_photos_member ON member_photos(member_id);

    /* 星盘参考：只存后台补充的出生信息，不进入公开会员资料 */
    CREATE TABLE IF NOT EXISTS member_astrology_profiles (
      member_id TEXT PRIMARY KEY REFERENCES members(member_id) ON DELETE CASCADE,
      birth_date DATE NOT NULL,
      birth_time TEXT NOT NULL DEFAULT '',
      birth_place TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS member_materials (
      member_id TEXT NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('id_card', 'education', 'social_security')),
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      uploaded_by TEXT DEFAULT 'admin',
      PRIMARY KEY (member_id, kind)
    );
    CREATE INDEX IF NOT EXISTS idx_member_materials_member ON member_materials(member_id);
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
    ADD COLUMN IF NOT EXISTS tier_definitions JSONB NOT NULL DEFAULT '[]'::jsonb
  `);
  await query(`
    ALTER TABLE member_config
    ADD COLUMN IF NOT EXISTS match_policy JSONB NOT NULL DEFAULT '{"seekerMin":55,"candidateMin":45,"requireAssessment":false,"adminOverride":true}'::jsonb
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
    ALTER TABLE member_photos
    ADD COLUMN IF NOT EXISTS upload_source TEXT NOT NULL DEFAULT 'client'
  `);
  await query(`
    ALTER TABLE member_photos
    ADD COLUMN IF NOT EXISTS appearance_score INTEGER NOT NULL DEFAULT 0
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS photo_beauty_analysis (
      photo_id TEXT PRIMARY KEY REFERENCES member_photos(photo_id) ON DELETE CASCADE,
      member_id TEXT NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
      image_hash TEXT NOT NULL,
      beauty_score NUMERIC(4,1) NOT NULL DEFAULT 0,
      details JSONB NOT NULL DEFAULT '{}',
      portrait_ok BOOLEAN NOT NULL DEFAULT false,
      provider TEXT NOT NULL DEFAULT 'beauty-score-v1',
      analyzed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_pba_image_hash ON photo_beauty_analysis (image_hash);
    CREATE INDEX IF NOT EXISTS idx_pba_member ON photo_beauty_analysis (member_id);
    CREATE INDEX IF NOT EXISTS idx_pba_score ON photo_beauty_analysis (member_id, beauty_score DESC);
  `);
  await query(`
    ALTER TABLE member_photos
    ADD COLUMN IF NOT EXISTS appearance_score_source TEXT NOT NULL DEFAULT 'ai'
  `);
  await query(`
    ALTER TABLE photo_beauty_analysis
    ADD COLUMN IF NOT EXISTS beauty_confidence NUMERIC(5,2) NOT NULL DEFAULT 0
  `);
  await query(`
    ALTER TABLE photo_beauty_analysis
    ADD COLUMN IF NOT EXISTS photo_quality_score NUMERIC(5,2) NOT NULL DEFAULT 0
  `);
  await query(`
    ALTER TABLE photo_beauty_analysis
    ADD COLUMN IF NOT EXISTS appearance_impression_score NUMERIC(5,2) NOT NULL DEFAULT 0
  `);
  await query(`
    ALTER TABLE photo_beauty_analysis
    ADD COLUMN IF NOT EXISTS style_score NUMERIC(5,2) NOT NULL DEFAULT 0
  `);
  await query(`
    ALTER TABLE photo_beauty_analysis
    ADD COLUMN IF NOT EXISTS facial_score NUMERIC(5,2) NOT NULL DEFAULT 0
  `);
  await query(`
    ALTER TABLE photo_beauty_analysis
    ADD COLUMN IF NOT EXISTS analysis_version TEXT NOT NULL DEFAULT 'beauty-engine-v2.0.0'
  `);
  await query(`
    ALTER TABLE photo_beauty_analysis
    ADD COLUMN IF NOT EXISTS raw_analysis_json JSONB NOT NULL DEFAULT '{}'
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS member_beauty_summary (
      member_id TEXT PRIMARY KEY REFERENCES members(member_id) ON DELETE CASCADE,
      final_beauty_score NUMERIC(4,1) NOT NULL DEFAULT 0,
      beauty_confidence NUMERIC(5,2) NOT NULL DEFAULT 0,
      photo_count INTEGER NOT NULL DEFAULT 0,
      aggregate_method TEXT NOT NULL DEFAULT 'trimmed_mean',
      per_photo_scores JSONB NOT NULL DEFAULT '[]',
      analysis_version TEXT NOT NULL DEFAULT 'beauty-engine-v2.0.0',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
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
    /* 按会员查匹配历史使用 OR(member_a_id, member_b_id)，周索引无法覆盖单列条件 */
    CREATE INDEX IF NOT EXISTS idx_tmr_member_a ON tuesday_match_results (member_a_id);
    CREATE INDEX IF NOT EXISTS idx_tmr_member_b ON tuesday_match_results (member_b_id);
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
    ALTER TABLE tuesday_match_feedback
    ADD COLUMN IF NOT EXISTS arrival_status TEXT,
    ADD COLUMN IF NOT EXISTS arrival_confirmed_at TIMESTAMPTZ;
  `);
  await query(`
    ALTER TABLE tuesday_match_results
    ADD COLUMN IF NOT EXISTS meeting_started_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS score_breakdown_snapshot JSONB;
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS user_learning_profile (
      member_id TEXT PRIMARY KEY REFERENCES members(member_id) ON DELETE CASCADE,
      profile_json JSONB NOT NULL DEFAULT '{}',
      completeness_score DOUBLE PRECISION,
      confidence_level TEXT NOT NULL DEFAULT 'low',
      micro_answer_count INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_ulp_updated ON user_learning_profile (updated_at DESC);
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS ai_match_intelligence_results (
      id SERIAL PRIMARY KEY,
      week_key TEXT NOT NULL,
      pair_key TEXT NOT NULL,
      json_result JSONB NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(week_key, pair_key)
    );
    CREATE INDEX IF NOT EXISTS idx_amir_week ON ai_match_intelligence_results (week_key);
    CREATE INDEX IF NOT EXISTS idx_amir_pair ON ai_match_intelligence_results (pair_key);
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS ai_match_learning_results (
      id SERIAL PRIMARY KEY,
      week_key TEXT NOT NULL,
      pair_key TEXT NOT NULL,
      json_result JSONB NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(week_key, pair_key)
    );
    CREATE INDEX IF NOT EXISTS idx_amlr_week ON ai_match_learning_results (week_key);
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
    CREATE INDEX IF NOT EXISTS idx_sar_member ON social_activity_registrations (member_id, status);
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
  // 现场玩法：活动类型 / 现场码 / 投票配置 + 进场与投票记录
  await query(`
    ALTER TABLE social_activities
      ADD COLUMN IF NOT EXISTS participation_type TEXT NOT NULL DEFAULT 'voting',
      ADD COLUMN IF NOT EXISTS entry_code TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS entry_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      ADD COLUMN IF NOT EXISTS vote_config JSONB NOT NULL DEFAULT '{}'::jsonb;
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS social_activity_participants (
      id SERIAL PRIMARY KEY,
      activity_id TEXT NOT NULL REFERENCES social_activities(activity_id) ON DELETE CASCADE,
      member_id TEXT NOT NULL,
      member_name TEXT NOT NULL DEFAULT '',
      member_phone TEXT NOT NULL DEFAULT '',
      entry_code_used TEXT NOT NULL DEFAULT '',
      entered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_entered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(activity_id, member_id)
    );
    CREATE INDEX IF NOT EXISTS idx_sap_activity ON social_activity_participants (activity_id, entered_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sap_member ON social_activity_participants (member_id);
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS social_activity_votes (
      id SERIAL PRIMARY KEY,
      activity_id TEXT NOT NULL REFERENCES social_activities(activity_id) ON DELETE CASCADE,
      option_id TEXT NOT NULL,
      member_id TEXT NOT NULL,
      member_name TEXT NOT NULL DEFAULT '',
      member_phone TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(activity_id, member_id, option_id)
    );
    CREATE INDEX IF NOT EXISTS idx_sav_activity ON social_activity_votes (activity_id, option_id);
    CREATE INDEX IF NOT EXISTS idx_sav_member ON social_activity_votes (activity_id, member_id);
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
  await query(`
    CREATE TABLE IF NOT EXISTS admin_users (
      admin_id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      display_name TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'staff',
      status TEXT NOT NULL DEFAULT 'active',
      must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
      failed_login_count INTEGER NOT NULL DEFAULT 0,
      locked_until TIMESTAMPTZ,
      last_login_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_admin_users_username ON admin_users (username);
    CREATE TABLE IF NOT EXISTS admin_audit_log (
      id BIGSERIAL PRIMARY KEY,
      admin_id TEXT,
      username TEXT,
      action TEXT NOT NULL,
      resource TEXT NOT NULL DEFAULT '',
      ip_address TEXT,
      user_agent TEXT,
      details JSONB NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON admin_audit_log (created_at DESC);
  `);
  await query(`
    ALTER TABLE admin_users
    ADD COLUMN IF NOT EXISTS registration_enabled BOOLEAN NOT NULL DEFAULT false
  `);
  await query(`
    ALTER TABLE admin_users
    ADD COLUMN IF NOT EXISTS member_scope TEXT NOT NULL DEFAULT 'all'
  `);
  await query(`
    ALTER TABLE admin_users
    ADD COLUMN IF NOT EXISTS permissions JSONB NOT NULL DEFAULT '{}'
  `);
  await query(`
    UPDATE admin_users
    SET member_scope = 'own'
    WHERE role IN ('staff', 'readonly')
      AND (member_scope IS NULL OR member_scope = 'all')
      AND permissions = '{}'::jsonb
  `);
  await query(`
    ALTER TABLE admin_users
    ADD COLUMN IF NOT EXISTS default_tier TEXT
  `);
  await dbExtensions.initExtensionSchema(query);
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
      photo_id, member_id, mime_type, face_verified, verify_score,
      appearance_type, verify_note, upload_source, appearance_score
    FROM member_photos
    WHERE member_id = ANY($1::text[])
    ORDER BY member_id, sort_order, created_at
  `, [ids]);
  return rows;
}

/** Max appearance_score per member (for list / filter). */
async function listMaxAppearanceScoresForIds(memberIds) {
  const ids = [...new Set((memberIds || []).map((id) => String(id || '').trim()).filter(Boolean))];
  if (!ids.length) return [];
  const { rows } = await query(`
    SELECT member_id, COALESCE(MAX(appearance_score), 0)::int AS max_appearance_score
    FROM member_photos
    WHERE member_id = ANY($1::text[])
    GROUP BY member_id
  `, [ids]);
  return rows;
}

async function listMemberMaterials(memberId) {
  const { rows } = await query(
    'SELECT * FROM member_materials WHERE member_id = $1 ORDER BY kind',
    [memberId]
  );
  return rows;
}

async function listMemberMaterialsForIds(memberIds) {
  const ids = [...new Set((memberIds || []).map((id) => String(id || '').trim()).filter(Boolean))];
  if (!ids.length) return [];
  const { rows } = await query(
    'SELECT * FROM member_materials WHERE member_id = ANY($1::text[]) ORDER BY member_id, kind',
    [ids]
  );
  return rows;
}

async function findMemberMaterial(memberId, kind) {
  const { rows } = await query(
    'SELECT * FROM member_materials WHERE member_id = $1 AND kind = $2',
    [memberId, kind]
  );
  return rows[0] || null;
}

async function upsertMemberMaterial(row) {
  const { rows } = await query(
    `INSERT INTO member_materials (member_id, kind, filename, mime_type, size_bytes, uploaded_by)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (member_id, kind) DO UPDATE SET
       filename = EXCLUDED.filename,
       mime_type = EXCLUDED.mime_type,
       size_bytes = EXCLUDED.size_bytes,
       uploaded_at = NOW(),
       uploaded_by = EXCLUDED.uploaded_by
     RETURNING *`,
    [
      row.member_id,
      row.kind,
      row.filename,
      row.mime_type,
      row.size_bytes || 0,
      row.uploaded_by || 'admin',
    ]
  );
  return rows[0];
}

async function deleteMemberMaterial(memberId, kind) {
  await query('DELETE FROM member_materials WHERE member_id = $1 AND kind = $2', [memberId, kind]);
}

async function deleteAllMemberMaterials(memberId) {
  await query('DELETE FROM member_materials WHERE member_id = $1', [memberId]);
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
       face_verified, verify_score, appearance_type, verify_note,
       upload_source, appearance_score, appearance_score_source
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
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
      photo.uploadSource || 'client',
      parseInt(photo.appearanceScore, 10) || 0,
      String(photo.appearanceScoreSource || 'ai').slice(0, 16),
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
  if (patch.uploadSource !== undefined) {
    fields.push(`upload_source = $${idx++}`);
    vals.push(String(patch.uploadSource || 'client').slice(0, 16));
  }
  if (patch.appearanceScore !== undefined) {
    fields.push(`appearance_score = $${idx++}`);
    vals.push(Math.max(0, Math.min(100, parseInt(patch.appearanceScore, 10) || 0)));
  }
  if (patch.appearanceScoreSource !== undefined) {
    fields.push(`appearance_score_source = $${idx++}`);
    vals.push(String(patch.appearanceScoreSource || 'ai').slice(0, 16));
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

async function upsertPhotoBeautyAnalysis(row) {
  const { rows } = await query(
    `INSERT INTO photo_beauty_analysis (
       photo_id, member_id, image_hash, beauty_score, beauty_confidence,
       photo_quality_score, appearance_impression_score, style_score, facial_score,
       details, raw_analysis_json, portrait_ok, provider, analysis_version, analyzed_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb, $12, $13, $14, NOW())
     ON CONFLICT (photo_id) DO UPDATE SET
       image_hash = EXCLUDED.image_hash,
       beauty_score = EXCLUDED.beauty_score,
       beauty_confidence = EXCLUDED.beauty_confidence,
       photo_quality_score = EXCLUDED.photo_quality_score,
       appearance_impression_score = EXCLUDED.appearance_impression_score,
       style_score = EXCLUDED.style_score,
       facial_score = EXCLUDED.facial_score,
       details = EXCLUDED.details,
       raw_analysis_json = EXCLUDED.raw_analysis_json,
       portrait_ok = EXCLUDED.portrait_ok,
       provider = EXCLUDED.provider,
       analysis_version = EXCLUDED.analysis_version,
       analyzed_at = NOW()
     RETURNING *`,
    [
      row.photoId,
      row.memberId,
      row.imageHash,
      Number(row.beautyScore) || 0,
      Number(row.beautyConfidence) || 0,
      Number(row.photoQualityScore) || 0,
      Number(row.appearanceImpressionScore) || 0,
      Number(row.styleScore) || 0,
      Number(row.facialScore) || 0,
      JSON.stringify(row.details || {}),
      JSON.stringify(row.rawAnalysisJson || row.rawAnalysis || {}),
      !!row.portraitOk,
      String(row.provider || 'beauty-engine-v2').slice(0, 48),
      String(row.analysisVersion || 'beauty-engine-v2.0.0').slice(0, 48),
    ]
  );
  return rows[0] || null;
}

async function findBeautyAnalysisByPhotoId(photoId) {
  const { rows } = await query(
    'SELECT * FROM photo_beauty_analysis WHERE photo_id = $1',
    [photoId]
  );
  return rows[0] || null;
}

async function findBeautyAnalysisByImageHash(imageHash) {
  const { rows } = await query(
    `SELECT * FROM photo_beauty_analysis
     WHERE image_hash = $1
     ORDER BY analyzed_at DESC
     LIMIT 1`,
    [imageHash]
  );
  return rows[0] || null;
}

async function findBestBeautyAnalysisForMember(memberId) {
  const { rows } = await query(
    `SELECT * FROM photo_beauty_analysis
     WHERE member_id = $1
     ORDER BY beauty_score DESC, analyzed_at DESC
     LIMIT 1`,
    [memberId]
  );
  return rows[0] || null;
}

async function listBeautyAnalysisForMember(memberId) {
  const { rows } = await query(
    `SELECT pba.*, mp.sort_order
     FROM photo_beauty_analysis pba
     JOIN member_photos mp ON mp.photo_id = pba.photo_id
     WHERE pba.member_id = $1
     ORDER BY pba.beauty_score DESC, mp.sort_order ASC`,
    [memberId]
  );
  return rows;
}

async function listMaxBeautyScoresForIds(memberIds = []) {
  if (!memberIds.length) return [];
  const { rows } = await query(
    `SELECT member_id, COALESCE(MAX(beauty_score), 0)::numeric AS max_beauty_score
     FROM photo_beauty_analysis
     WHERE member_id = ANY($1::text[])
     GROUP BY member_id`,
    [memberIds]
  );
  return rows;
}

async function listBestBeautyAnalysisForIds(memberIds = []) {
  if (!memberIds.length) return [];
  const { rows } = await query(
    `SELECT DISTINCT ON (member_id) *
     FROM photo_beauty_analysis
     WHERE member_id = ANY($1::text[])
     ORDER BY member_id, beauty_score DESC, analyzed_at DESC`,
    [memberIds]
  );
  return rows;
}

async function upsertMemberBeautySummary(row) {
  const { rows } = await query(
    `INSERT INTO member_beauty_summary (
       member_id, final_beauty_score, beauty_confidence, photo_count,
       aggregate_method, per_photo_scores, analysis_version, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, NOW())
     ON CONFLICT (member_id) DO UPDATE SET
       final_beauty_score = EXCLUDED.final_beauty_score,
       beauty_confidence = EXCLUDED.beauty_confidence,
       photo_count = EXCLUDED.photo_count,
       aggregate_method = EXCLUDED.aggregate_method,
       per_photo_scores = EXCLUDED.per_photo_scores,
       analysis_version = EXCLUDED.analysis_version,
       updated_at = NOW()
     RETURNING *`,
    [
      row.memberId,
      Number(row.finalBeautyScore) || 0,
      Number(row.beautyConfidence) || 0,
      parseInt(row.photoCount, 10) || 0,
      String(row.aggregateMethod || 'trimmed_mean').slice(0, 24),
      JSON.stringify(row.perPhotoScores || []),
      String(row.analysisVersion || 'beauty-engine-v2.0.0').slice(0, 48),
    ]
  );
  return rows[0] || null;
}

async function findMemberBeautySummary(memberId) {
  const { rows } = await query(
    'SELECT * FROM member_beauty_summary WHERE member_id = $1',
    [memberId]
  );
  return rows[0] || null;
}

async function deleteMemberBeautySummary(memberId) {
  await query('DELETE FROM member_beauty_summary WHERE member_id = $1', [memberId]);
}

async function listMemberBeautySummariesForIds(memberIds = []) {
  if (!memberIds.length) return [];
  const { rows } = await query(
    'SELECT * FROM member_beauty_summary WHERE member_id = ANY($1::text[])',
    [memberIds]
  );
  return rows;
}

async function isDbEmpty() {
  const { rows } = await query(`
    SELECT
      (SELECT COUNT(*)::int FROM members) AS members,
      (SELECT COUNT(*)::int FROM events) AS events
  `);
  return rows[0].members === 0 && rows[0].events === 0;
}

const REMOVED_VALUE_FIELDS = ['weekendStyle', 'selfIntro', 'idealMoment', 'worldView', 'lifePhilosophy', 'loveView', 'redLines'];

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

function cloneTierDefinitions(raw) {
  if (!raw) return [];
  try {
    return JSON.parse(JSON.stringify(raw));
  } catch {
    return Array.isArray(raw) ? raw.map((d) => ({ ...d })) : [];
  }
}

async function getMemberConfig() {
  const { rows } = await query(
    `SELECT membership_days, default_tier, admin_pin, registration_enabled, updated_at,
            tier_definitions::text AS tier_definitions_json,
            match_policy::text AS match_policy_json
     FROM member_config WHERE id = 1`,
  );
  if (!rows[0]) return null;
  const r = rows[0];
  let tierDefinitions = [];
  let matchPolicy = null;
  try {
    tierDefinitions = r.tier_definitions_json
      ? JSON.parse(r.tier_definitions_json)
      : [];
  } catch {
    tierDefinitions = [];
  }
  try {
    matchPolicy = r.match_policy_json ? JSON.parse(r.match_policy_json) : null;
  } catch {
    matchPolicy = null;
  }
  return {
    membershipDays: r.membership_days,
    defaultTier: r.default_tier,
    adminPin: r.admin_pin,
    registrationEnabled: r.registration_enabled !== false,
    tierDefinitions: cloneTierDefinitions(tierDefinitions),
    matchPolicy,
    updatedAt: r.updated_at?.toISOString?.() || r.updated_at,
  };
}

async function upsertMemberConfig(config) {
  const existing = await getMemberConfig();
  const membershipDays = config.membershipDays != null
    ? Math.min(3650, Math.max(7, parseInt(config.membershipDays, 10) || 90))
    : (existing?.membershipDays ?? 90);
  const defaultTier = config.defaultTier != null
    ? String(config.defaultTier || '体验会员').slice(0, 32)
    : String(existing?.defaultTier || '体验会员').slice(0, 32);
  const adminPin = config.adminPin != null
    ? String(config.adminPin || '8888').slice(0, 16)
    : String(existing?.adminPin || '8888').slice(0, 16);
  const registrationEnabled = config.registrationEnabled !== undefined
    ? !!config.registrationEnabled
    : (existing?.registrationEnabled !== false);
  const hasTierPatch = config.tierDefinitions !== undefined;
  const tierPayload = hasTierPatch ? JSON.stringify(config.tierDefinitions || []) : null;

  if (hasTierPatch) {
    const result = await writeQuery(
      `INSERT INTO member_config (id, membership_days, default_tier, admin_pin, registration_enabled, tier_definitions, updated_at)
       VALUES (1, $1, $2, $3, $4, $5::jsonb, NOW())
       ON CONFLICT (id) DO UPDATE SET
         membership_days = EXCLUDED.membership_days,
         default_tier = EXCLUDED.default_tier,
         admin_pin = EXCLUDED.admin_pin,
         registration_enabled = EXCLUDED.registration_enabled,
         tier_definitions = EXCLUDED.tier_definitions,
         updated_at = NOW()
       RETURNING tier_definitions::text AS t`,
      [membershipDays, defaultTier, adminPin, registrationEnabled, tierPayload],
    );
    if (result.rows[0]?.t) {
      const saved = JSON.parse(result.rows[0].t);
      const sent = config.tierDefinitions || [];
      if (sent[0]?.dateQuota != null && saved[0]?.dateQuota !== sent[0].dateQuota) {
        throw new Error(`tier_definitions 写入校验失败：期望 ${sent[0].dateQuota}，实际 ${saved[0]?.dateQuota}`);
      }
    }
  } else {
    await writeQuery(
      `INSERT INTO member_config (id, membership_days, default_tier, admin_pin, registration_enabled, updated_at)
       VALUES (1, $1, $2, $3, $4, NOW())
       ON CONFLICT (id) DO UPDATE SET
         membership_days = EXCLUDED.membership_days,
         default_tier = EXCLUDED.default_tier,
         admin_pin = EXCLUDED.admin_pin,
         registration_enabled = EXCLUDED.registration_enabled,
         updated_at = NOW()`,
      [membershipDays, defaultTier, adminPin, registrationEnabled],
    );
  }
  return getMemberConfig();
}

async function updateMemberConfigMatchPolicy(matchPolicy) {
  await ensureDefaultMemberConfig();
  const payload = JSON.stringify(matchPolicy || {});
  const result = await writeQuery(
    'UPDATE member_config SET match_policy = $1::jsonb, updated_at = NOW() WHERE id = 1',
    [payload],
  );
  if (!result.rowCount) {
    throw new Error('member_config 不存在，无法保存匹配门槛');
  }
  return getMemberConfig();
}

async function upsertTierDefinitions(tierDefinitions) {
  const { rows } = await query('SELECT id FROM member_config WHERE id = 1');
  if (!rows[0]) {
    await ensureDefaultMemberConfig();
  }
  const result = await writeQuery(
    'UPDATE member_config SET tier_definitions = $1::jsonb, updated_at = NOW() WHERE id = 1 RETURNING tier_definitions::text AS t',
    [JSON.stringify(tierDefinitions || [])],
  );
  if (!result.rowCount) {
    throw new Error('member_config 不存在，无法保存会员等级');
  }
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
  const { rows } = await query(
    'SELECT tier_definitions::text AS tier_definitions_json FROM member_config WHERE id = 1',
  );
  const memberSystem = require('./member-system');
  if (rows[0]) {
    let defs = [];
    try {
      defs = rows[0].tier_definitions_json ? JSON.parse(rows[0].tier_definitions_json) : [];
    } catch {
      defs = [];
    }
    if (!Array.isArray(defs) || !defs.length) {
      await upsertTierDefinitions(memberSystem.DEFAULT_TIER_DEFINITIONS);
    }
    return getMemberConfig();
  }
  return upsertMemberConfig({
    membershipDays: parseInt(process.env.DEFAULT_MEMBERSHIP_DAYS, 10) || 90,
    defaultTier: '体验会员',
    adminPin: process.env.ADMIN_PIN || '8888',
    tierDefinitions: memberSystem.DEFAULT_TIER_DEFINITIONS,
  });
}

async function listMembersRaw() {
  const { rows } = await query('SELECT * FROM members ORDER BY registered_at DESC');
  return rows.map(rowToMember);
}

async function countMembers(opts = {}) {
  const excludeArchived = opts.excludeArchived !== false;
  const where = excludeArchived ? "WHERE COALESCE(meta->>'archived', 'false') <> 'true'" : '';
  const { rows } = await query(`SELECT COUNT(*)::int AS n FROM members ${where}`);
  return rows[0]?.n || 0;
}

const MEMBER_BIRTH_YEAR_SQL = "NULLIF(NULLIF(trim(COALESCE(profile->>'birthYear', '')), ''), '0')::int";
const MEMBER_AGE_SQL = `(EXTRACT(YEAR FROM CURRENT_DATE)::int - ${MEMBER_BIRTH_YEAR_SQL})`;

const MEMBER_LIST_SORT_SQL = {
  newest: 'registered_at DESC',
  oldest: 'registered_at ASC',
  expire: 'expires_at ASC',
  expire_desc: 'expires_at DESC',
  name: "profile->>'name' ASC NULLS LAST",
  name_desc: "profile->>'name' DESC NULLS LAST",
  city: "profile->>'city' ASC NULLS LAST",
  city_desc: "profile->>'city' DESC NULLS LAST",
  hometown: "profile->>'hometown' ASC NULLS LAST",
  hometown_desc: "profile->>'hometown' DESC NULLS LAST",
  address: "profile->>'address' ASC NULLS LAST",
  address_desc: "profile->>'address' DESC NULLS LAST",
  age: `${MEMBER_AGE_SQL} DESC NULLS LAST`,
  age_asc: `${MEMBER_AGE_SQL} ASC NULLS LAST`,
  height: "NULLIF((profile->>'height')::int, 0) DESC NULLS LAST",
  height_asc: "NULLIF((profile->>'height')::int, 0) ASC NULLS LAST",
  phone: "profile->>'phone' ASC NULLS LAST",
  phone_desc: "profile->>'phone' DESC NULLS LAST",
  wechat: "profile->>'wechat' ASC NULLS LAST",
  wechat_desc: "profile->>'wechat' DESC NULLS LAST",
  education: "profile->>'education' ASC NULLS LAST",
  education_desc: "profile->>'education' DESC NULLS LAST",
  occupation: "profile->>'occupation' ASC NULLS LAST",
  occupation_desc: "profile->>'occupation' DESC NULLS LAST",
  income: "profile->>'income' ASC NULLS LAST",
  income_desc: "profile->>'income' DESC NULLS LAST",
  mbti: "profile->>'mbti' ASC NULLS LAST",
  mbti_desc: "profile->>'mbti' DESC NULLS LAST",
  marital: "profile->>'marital' ASC NULLS LAST",
  marital_desc: "profile->>'marital' DESC NULLS LAST",
  seeking: "match->>'seekingType' ASC NULLS LAST",
  seeking_desc: "match->>'seekingType' DESC NULLS LAST",
  source: "meta->>'source' ASC NULLS LAST",
  source_desc: "meta->>'source' DESC NULLS LAST",
  tier: 'tier ASC NULLS LAST',
  tier_desc: 'tier DESC NULLS LAST',
  status: 'expires_at DESC NULLS LAST',
  status_desc: 'expires_at ASC NULLS LAST',
  profileReview: "COALESCE(NULLIF(meta->>'profileReviewStatus', ''), 'pending') ASC NULLS LAST",
  profileReview_desc: "COALESCE(NULLIF(meta->>'profileReviewStatus', ''), 'pending') DESC NULLS LAST",
  assessment: "assessment->>'completedAt' DESC NULLS LAST",
  assessment_asc: "assessment->>'completedAt' ASC NULLS LAST",
  follow: "meta->>'lastFollowAt' DESC NULLS LAST",
  follow_asc: "meta->>'lastFollowAt' ASC NULLS LAST",
  servicePriority: "COALESCE(NULLIF(meta->'servicePriority'->>'totalScore', '')::int, NULLIF(meta->'servicePriority'->>'starCount', '')::int, 0) DESC, registered_at DESC",
  servicePriority_asc: "COALESCE(NULLIF(meta->'servicePriority'->>'totalScore', '')::int, NULLIF(meta->'servicePriority'->>'starCount', '')::int, 0) ASC, registered_at DESC",
};

async function listMembersPaginated({ page = 1, pageSize = 20, sort = 'newest', excludeArchived = true } = {}) {
  const limit = Math.min(100, Math.max(1, parseInt(pageSize, 10) || 20));
  const pg = Math.max(1, parseInt(page, 10) || 1);
  const offset = (pg - 1) * limit;
  const orderBy = MEMBER_LIST_SORT_SQL[sort] || MEMBER_LIST_SORT_SQL.newest;
  const where = excludeArchived ? "WHERE COALESCE(meta->>'archived', 'false') <> 'true'" : '';
  const { rows } = await query(
    `SELECT * FROM members ${where} ORDER BY ${orderBy} LIMIT $1 OFFSET $2`,
    [limit, offset]
  );
  return rows.map(rowToMember);
}

function parseMemberFilterList(val) {
  if (val == null || val === '') return [];
  return String(val).split(/[,，]/).map((s) => s.trim()).filter(Boolean);
}

const SQL_MEMBER_CHIPS = new Set(['active', 'pending', 'expiring', 'today', 'tier-vip', 'tier-trial', 'noAssessment']);

function memberFiltersNeedMemoryPostProcess(filters = {}) {
  const memorySorts = [
    'complete', 'complete_asc', 'appearance', 'appearance_asc', 'appearance_desc',
    'servicePriority', 'servicePriority_asc',
  ];
  if (memorySorts.includes(filters.sort)) return true;
  const memoryKeys = ['complete', 'materials', 'appearanceScoreMin', 'appearanceScoreMax', 'planType'];
  for (const k of memoryKeys) {
    if (filters[k] != null && filters[k] !== '') return true;
  }
  const chips = parseMemberFilterList(filters.chips || filters.chip);
  if (chips.some((c) => c && c !== 'all' && !SQL_MEMBER_CHIPS.has(c))) return true;
  return false;
}

function canUseSqlMemberList(filters = {}) {
  return !memberFiltersNeedMemoryPostProcess(filters);
}

function buildMemberFilterSql(filters = {}) {
  const conditions = [];
  const params = [];
  let idx = 1;

  const viewArchived = filters.archived === 'true' || filters.archived === true || filters.archived === '1';
  if (viewArchived) {
    conditions.push("COALESCE(meta->>'archived', 'false') = 'true'");
  } else {
    conditions.push("COALESCE(meta->>'archived', 'false') <> 'true'");
  }

  const addEq = (sql, val) => {
    conditions.push(sql.replace(/\$\?/g, `$${idx}`));
    params.push(val);
    idx += 1;
  };

  const adminId = String(filters.registeredByAdminId || '').trim();
  if (adminId) addEq("meta->>'registeredByAdminId' = $?", adminId);

  const reviewList = parseMemberFilterList(filters.profileReview);
  if (reviewList.length) {
    addEq("COALESCE(NULLIF(meta->>'profileReviewStatus', ''), 'pending') = ANY($?::text[])", reviewList);
  }

  const sourceList = parseMemberFilterList(filters.source);
  if (sourceList.length) addEq("meta->>'source' = ANY($?::text[])", sourceList);

  const genderList = parseMemberFilterList(filters.gender);
  if (genderList.length) addEq("profile->>'gender' = ANY($?::text[])", genderList);

  const tierList = parseMemberFilterList(filters.tier);
  if (tierList.length) addEq('tier = ANY($?::text[])', tierList);

  const followList = parseMemberFilterList(filters.follow);
  if (followList.length) addEq("COALESCE(meta->>'followStatus', '新登记') = ANY($?::text[])", followList);

  const educationList = parseMemberFilterList(filters.education);
  if (educationList.length) addEq("profile->>'education' = ANY($?::text[])", educationList);

  const incomeList = parseMemberFilterList(filters.income);
  if (incomeList.length) addEq("profile->>'income' = ANY($?::text[])", incomeList);

  const maritalList = parseMemberFilterList(filters.marital);
  if (maritalList.length) addEq("profile->>'marital' = ANY($?::text[])", maritalList);

  const childrenList = parseMemberFilterList(filters.children);
  if (childrenList.length) addEq("profile->>'children' = ANY($?::text[])", childrenList);

  const housingList = parseMemberFilterList(filters.housing);
  if (housingList.length) addEq("profile->>'housing' = ANY($?::text[])", housingList);

  const seekingList = parseMemberFilterList(filters.seeking);
  if (seekingList.length) addEq("match->>'seekingType' = ANY($?::text[])", seekingList);

  const appearanceList = parseMemberFilterList(filters.appearanceType);
  if (appearanceList.length) addEq("profile->>'appearanceType' = ANY($?::text[])", appearanceList);

  const status = String(filters.status || '').trim();
  if (status === 'active') conditions.push('expires_at >= NOW()');
  else if (status === 'expired') conditions.push('expires_at < NOW()');

  const city = String(filters.city || '').trim();
  if (city) {
    const cities = parseMemberFilterList(city);
    if (cities.length > 1) addEq("profile->>'city' = ANY($?::text[])", cities);
    else addEq("profile->>'city' ILIKE $?", `%${city}%`);
  }

  const hometown = String(filters.hometown || '').trim();
  if (hometown) {
    const towns = parseMemberFilterList(hometown);
    if (towns.length > 1) addEq("profile->>'hometown' = ANY($?::text[])", towns);
    else addEq("profile->>'hometown' ILIKE $?", `%${hometown}%`);
  }

  const occupation = String(filters.occupation || '').trim();
  if (occupation) addEq("profile->>'occupation' ILIKE $?", `%${occupation}%`);

  const address = String(filters.address || '').trim();
  if (address) addEq("profile->>'address' ILIKE $?", `%${address}%`);

  const phone = String(filters.phone || '').trim();
  if (phone) addEq("profile->>'phone' ILIKE $?", `%${phone}%`);

  const wechat = String(filters.wechat || '').trim();
  if (wechat) addEq("profile->>'wechat' ILIKE $?", `%${wechat}%`);

  const mbtiRaw = String(filters.mbti || '').trim();
  if (mbtiRaw) {
    const mbtiList = parseMemberFilterList(mbtiRaw).map((s) => s.toUpperCase());
    if (mbtiList.length > 1) {
      addEq("UPPER(COALESCE(profile->>'mbti', '')) = ANY($?::text[])", mbtiList);
    } else {
      addEq("UPPER(COALESCE(profile->>'mbti', '')) LIKE $?", `%${mbtiRaw.toUpperCase()}%`);
    }
  }

  const q = String(filters.q || '').trim().toLowerCase();
  if (q) {
    const like = `%${q}%`;
    conditions.push(`(
      LOWER(COALESCE(profile->>'name', '')) LIKE $${idx}
      OR LOWER(COALESCE(profile->>'phone', '')) LIKE $${idx}
      OR LOWER(COALESCE(profile->>'wechat', '')) LIKE $${idx}
      OR LOWER(member_id) LIKE $${idx}
      OR LOWER(COALESCE(profile->>'city', '')) LIKE $${idx}
      OR LOWER(COALESCE(profile->>'occupation', '')) LIKE $${idx}
    )`);
    params.push(like);
    idx += 1;
  }

  const assessed = filters.assessed;
  if (assessed === 'true' || assessed === true || assessed === '1') {
    conditions.push(`(
      assessment IS NOT NULL AND (
        (assessment ? 'completedAt' AND btrim(assessment->>'completedAt') <> '')
        OR (assessment ? 'dimensions')
      )
    )`);
  } else if (assessed === 'false' || assessed === false || assessed === '0') {
    conditions.push(`NOT (
      assessment IS NOT NULL AND (
        (assessment ? 'completedAt' AND btrim(assessment->>'completedAt') <> '')
        OR (assessment ? 'dimensions')
      )
    )`);
  }

  const ageMin = parseInt(filters.ageMin, 10);
  const ageMax = parseInt(filters.ageMax, 10);
  const ageExpr = `(EXTRACT(YEAR FROM CURRENT_DATE)::int - ${MEMBER_BIRTH_YEAR_SQL})`;
  if (!isNaN(ageMin)) conditions.push(`${ageExpr} >= ${ageMin}`);
  if (!isNaN(ageMax)) conditions.push(`${ageExpr} <= ${ageMax}`);

  const heightMin = parseInt(filters.heightMin, 10);
  const heightMax = parseInt(filters.heightMax, 10);
  const heightExpr = `NULLIF(regexp_replace(COALESCE(profile->>'height', ''), '[^0-9]', '', 'g'), '')::int`;
  if (!isNaN(heightMin)) conditions.push(`${heightExpr} >= ${heightMin}`);
  if (!isNaN(heightMax)) conditions.push(`${heightExpr} <= ${heightMax}`);

  const chips = parseMemberFilterList(filters.chips || filters.chip);
  for (const chip of chips) {
    if (!chip || chip === 'all') continue;
    if (chip === 'active') conditions.push('expires_at >= NOW()');
    else if (chip === 'expiring') {
      conditions.push('expires_at >= NOW()');
      conditions.push("expires_at <= NOW() + INTERVAL '7 days'");
    } else if (chip === 'today') conditions.push('registered_at >= CURRENT_DATE');
    else if (chip === 'pending') addEq("COALESCE(meta->>'followStatus', '新登记') = $?", '新登记');
    else if (chip === 'tier-vip') addEq('tier = $?', 'VIP会员');
    else if (chip === 'tier-trial') addEq('tier = $?', '体验会员');
    else if (chip === 'noAssessment') {
      conditions.push(`NOT (
        assessment IS NOT NULL AND (
          (assessment ? 'completedAt' AND btrim(assessment->>'completedAt') <> '')
          OR (assessment ? 'dimensions')
        )
      )`);
    }
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  return { where, params };
}

async function countMembersFiltered(filters = {}) {
  const { where, params } = buildMemberFilterSql(filters);
  const { rows } = await query(`SELECT COUNT(*)::int AS n FROM members ${where}`, params);
  return rows[0]?.n || 0;
}

async function listMembersFiltered({ page = 1, pageSize = 20, sort = 'newest', filters = {} } = {}) {
  const limit = Math.min(100, Math.max(1, parseInt(pageSize, 10) || 20));
  const pg = Math.max(1, parseInt(page, 10) || 1);
  const offset = (pg - 1) * limit;
  const orderBy = MEMBER_LIST_SORT_SQL[sort] || MEMBER_LIST_SORT_SQL.newest;
  const { where, params } = buildMemberFilterSql(filters);
  const limitIdx = params.length + 1;
  const offsetIdx = params.length + 2;
  const { rows } = await query(
    `SELECT * FROM members ${where} ORDER BY ${orderBy} LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
    [...params, limit, offset]
  );
  return rows.map(rowToMember);
}

async function listRecentMembers({ since, limit = 20, registeredByAdminId } = {}) {
  const conditions = ["COALESCE(meta->>'archived', 'false') <> 'true'"];
  const params = [];
  let idx = 1;
  const adminId = String(registeredByAdminId || '').trim();
  if (adminId) {
    conditions.push(`meta->>'registeredByAdminId' = $${idx++}`);
    params.push(adminId);
  }
  if (since) {
    conditions.push(`registered_at >= $${idx++}::timestamptz`);
    params.push(since);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  params.push(Math.min(100, Math.max(1, parseInt(limit, 10) || 20)));
  const { rows } = await query(
    `SELECT * FROM members ${where} ORDER BY registered_at DESC LIMIT $${idx}`,
    params
  );
  return rows.map(rowToMember);
}

function buildRecentMembersWhere({ since, registeredByAdminId } = {}) {
  const conditions = ["COALESCE(meta->>'archived', 'false') <> 'true'"];
  const params = [];
  let idx = 1;
  const adminId = String(registeredByAdminId || '').trim();
  if (adminId) {
    conditions.push(`meta->>'registeredByAdminId' = $${idx++}`);
    params.push(adminId);
  }
  if (since) {
    conditions.push(`registered_at >= $${idx++}::timestamptz`);
    params.push(since);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  return { where, params };
}

async function getRecentMembersStats({ since, registeredByAdminId } = {}) {
  const { where, params } = buildRecentMembersWhere({ since, registeredByAdminId });
  const { rows } = await query(
    `SELECT
       COUNT(*)::int AS total,
       COUNT(*) FILTER (WHERE profile->>'gender' = '男')::int AS male,
       COUNT(*) FILTER (WHERE profile->>'gender' = '女')::int AS female,
       COUNT(*) FILTER (
         WHERE COALESCE(profile->>'gender', '') NOT IN ('男', '女')
       )::int AS unknown_gender,
       COUNT(*) FILTER (WHERE meta->>'source' = '现场录入')::int AS onsite,
       COUNT(*) FILTER (
         WHERE COALESCE(meta->>'source', '') IN ('线上登记', '互选联动', '小程序快速登记')
       )::int AS online_scan,
       COUNT(*) FILTER (WHERE registered_at >= date_trunc('day', NOW()))::int AS today
     FROM members ${where}`,
    params
  );
  const r = rows[0] || {};
  return {
    total: r.total || 0,
    male: r.male || 0,
    female: r.female || 0,
    unknownGender: r.unknown_gender || 0,
    onsite: r.onsite || 0,
    onlineScan: r.online_scan || 0,
    today: r.today || 0,
  };
}

async function findMemberById(memberId) {
  const { rows } = await query('SELECT * FROM members WHERE member_id = $1', [memberId]);
  return rows[0] ? rowToMember(rows[0]) : null;
}

async function findMembersByIds(memberIds) {
  const ids = [...new Set((memberIds || []).map((id) => String(id || '').trim()).filter(Boolean))];
  if (!ids.length) return new Map();
  const { rows } = await query(
    'SELECT * FROM members WHERE member_id = ANY($1::text[])',
    [ids],
  );
  const map = new Map();
  for (const row of rows) {
    const m = rowToMember(row);
    if (m?.memberId) map.set(m.memberId, m);
  }
  return map;
}

function mapAstrologyProfileRow(row) {
  if (!row) return null;
  return {
    memberId: row.member_id,
    birthDate: row.birth_date_text || row.birth_date || '',
    birthTime: row.birth_time || '',
    birthPlace: row.birth_place || '',
    updatedAt: row.updated_at?.toISOString?.() || row.updated_at || null,
    updatedBy: row.updated_by || '',
  };
}

async function getAstrologyProfile(memberId) {
  const id = String(memberId || '').trim();
  if (!id) return null;
  const { rows } = await query(
    `SELECT member_id,
            to_char(birth_date, 'YYYY-MM-DD') AS birth_date_text,
            birth_time, birth_place, updated_at, updated_by
     FROM member_astrology_profiles WHERE member_id = $1`,
    [id],
  );
  return mapAstrologyProfileRow(rows[0]);
}

async function listAstrologyProfiles(memberIds) {
  const ids = [...new Set((memberIds || []).map((id) => String(id || '').trim()).filter(Boolean))];
  if (!ids.length) return new Map();
  const { rows } = await query(
    `SELECT member_id,
            to_char(birth_date, 'YYYY-MM-DD') AS birth_date_text,
            birth_time, birth_place, updated_at, updated_by
     FROM member_astrology_profiles WHERE member_id = ANY($1::text[])`,
    [ids],
  );
  const map = new Map();
  for (const row of rows) map.set(row.member_id, mapAstrologyProfileRow(row));
  return map;
}

async function upsertAstrologyProfile(memberId, data = {}) {
  const id = String(memberId || '').trim();
  if (!id) return null;
  const { rows } = await query(
    `INSERT INTO member_astrology_profiles
       (member_id, birth_date, birth_time, birth_place, updated_at, updated_by)
     VALUES ($1, $2::date, $3, $4, NOW(), $5)
     ON CONFLICT (member_id) DO UPDATE SET
       birth_date = EXCLUDED.birth_date,
       birth_time = EXCLUDED.birth_time,
       birth_place = EXCLUDED.birth_place,
       updated_at = NOW(),
       updated_by = EXCLUDED.updated_by
     RETURNING member_id,
               to_char(birth_date, 'YYYY-MM-DD') AS birth_date_text,
               birth_time, birth_place, updated_at, updated_by`,
    [
      id,
      data.birthDate,
      String(data.birthTime || '').slice(0, 5),
      String(data.birthPlace || '').trim().slice(0, 64),
      String(data.updatedBy || '').slice(0, 64),
    ],
  );
  return mapAstrologyProfileRow(rows[0]);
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

async function listDatesByMemberId(memberId, limit = 50) {
  const id = String(memberId || '').trim();
  if (!id) return [];
  const lim = Math.min(100, Math.max(1, parseInt(limit, 10) || 50));
  const { rows } = await query(
    `SELECT * FROM dates
     WHERE member_a_id = $1 OR member_b_id = $1
     ORDER BY scheduled_at DESC, created_at DESC
     LIMIT $2`,
    [id, lim],
  );
  return rows.map(rowToDate);
}

async function countDatesByMemberId(memberId) {
  const id = String(memberId || '').trim();
  if (!id) return 0;
  const { rows } = await query(
    `SELECT COUNT(*)::int AS n FROM dates WHERE member_a_id = $1 OR member_b_id = $1`,
    [id],
  );
  return rows[0]?.n || 0;
}

/** 会员库统计 — 聚合查询，避免全表加载 */
async function getMemberManageStats(bounds = {}) {
  const todayStart = bounds.todayStart || new Date(new Date().setHours(0, 0, 0, 0)).toISOString();
  const weekStart = bounds.weekStart || new Date(Date.now() - 7 * 86400000).toISOString();
  const adminId = String(bounds.registeredByAdminId || '').trim();
  const adminCond = adminId ? ` WHERE meta->>'registeredByAdminId' = $3` : '';
  const params = adminId ? [todayStart, weekStart, adminId] : [todayStart, weekStart];
  const { rows } = await query(
    `SELECT
       COUNT(*)::int AS total,
       COUNT(*) FILTER (WHERE expires_at >= NOW())::int AS active,
       COUNT(*) FILTER (WHERE expires_at < NOW())::int AS expired,
       COUNT(*) FILTER (WHERE registered_at >= $1::timestamptz)::int AS new_today,
       COUNT(*) FILTER (WHERE registered_at >= $2::timestamptz)::int AS new_week,
       COUNT(*) FILTER (
         WHERE expires_at >= NOW()
           AND expires_at <= NOW() + INTERVAL '7 days'
       )::int AS expiring_soon,
       COUNT(*) FILTER (
         WHERE assessment IS NOT NULL
           AND (
             (assessment ? 'completedAt' AND btrim(assessment->>'completedAt') <> '')
             OR (assessment ? 'dimensions')
           )
       )::int AS assessed,
       COUNT(*) FILTER (
         WHERE COALESCE(meta->>'profileReviewStatus', '') = 'pending'
       )::int AS pending_profile_reviews
     FROM members${adminCond}`,
    params
  );
  return rows[0] || {
    total: 0,
    active: 0,
    expired: 0,
    new_today: 0,
    new_week: 0,
    expiring_soon: 0,
    assessed: 0,
    pending_profile_reviews: 0,
  };
}

async function getMemberTierCounts() {
  const { rows } = await query(
    `SELECT tier, COUNT(*)::int AS cnt FROM members GROUP BY tier`
  );
  return rows;
}

/** 派对统计 — 聚合查询 */
async function getDateManageStats(bounds = {}) {
  const nowIso = bounds.now || new Date().toISOString();
  const weekEndIso = bounds.weekEnd || new Date(Date.now() + 7 * 86400000).toISOString();
  const { rows } = await query(
    `SELECT
       COUNT(*)::int AS total,
       COUNT(*) FILTER (WHERE status = 'completed')::int AS completed,
       COUNT(*) FILTER (
         WHERE status NOT IN ('cancelled', 'completed') AND status = 'planned'
       )::int AS planned,
       COUNT(*) FILTER (
         WHERE status NOT IN ('cancelled', 'completed') AND status = 'confirmed'
       )::int AS confirmed,
       COUNT(*) FILTER (
         WHERE status NOT IN ('cancelled', 'completed')
           AND scheduled_at >= $1::timestamptz
           AND scheduled_at <= $2::timestamptz
       )::int AS upcoming,
       COUNT(*) FILTER (
         WHERE status NOT IN ('cancelled', 'completed')
           AND scheduled_at > $1::timestamptz
           AND scheduled_at <= $1::timestamptz + INTERVAL '30 minutes'
       )::int AS urgent
     FROM dates`,
    [nowIso, weekEndIso]
  );
  return rows[0] || {
    total: 0,
    completed: 0,
    planned: 0,
    confirmed: 0,
    upcoming: 0,
    urgent: 0,
  };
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

async function insertTuesdayMatchResult({ weekKey, memberAId, memberBId, score, reasons, scoreBreakdownSnapshot }) {
  const breakdown = scoreBreakdownSnapshot != null ? JSON.stringify(scoreBreakdownSnapshot) : null;
  const { rows } = await query(
    `INSERT INTO tuesday_match_results (
       week_key, member_a_id, member_b_id, score, reasons, score_breakdown_snapshot
     ) VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb)
     RETURNING *`,
    [weekKey, memberAId, memberBId, score, JSON.stringify(reasons || []), breakdown],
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

function buildTuesdayAiMatchPairKey(memberAId, memberBId, _weekKey) {
  return tuesdayMatchPairKey(memberAId, memberBId);
}

function mapUserLearningRow(row) {
  if (!row) return null;
  let profileJson = row.profile_json;
  if (typeof profileJson === 'string') {
    try { profileJson = JSON.parse(profileJson); } catch { profileJson = {}; }
  }
  return {
    memberId: row.member_id,
    profileJson: profileJson || {},
    completenessScore: row.completeness_score,
    confidenceLevel: row.confidence_level,
    microAnswerCount: row.micro_answer_count,
    createdAt: row.created_at?.toISOString?.() || row.created_at,
    updatedAt: row.updated_at?.toISOString?.() || row.updated_at,
  };
}

async function getUserLearningProfile(memberId) {
  const id = String(memberId || '').trim();
  if (!id) return null;
  const { rows } = await query(
    'SELECT * FROM user_learning_profile WHERE member_id = $1 LIMIT 1',
    [id],
  );
  return mapUserLearningRow(rows[0]);
}

async function upsertUserLearningProfile(memberId, data = {}) {
  const id = String(memberId || '').trim();
  if (!id) return null;
  const existing = await getUserLearningProfile(id);
  const profileJson = data.profileJson != null
    ? data.profileJson
    : (existing?.profileJson || {});
  const completenessScore = data.completenessScore != null
    ? data.completenessScore
    : (existing?.completenessScore ?? null);
  const confidenceLevel = data.confidenceLevel != null
    ? String(data.confidenceLevel)
    : (existing?.confidenceLevel || 'low');
  const microAnswerCount = data.microAnswerCount != null
    ? Math.max(0, parseInt(data.microAnswerCount, 10) || 0)
    : (existing?.microAnswerCount || 0);
  const { rows } = await query(
    `INSERT INTO user_learning_profile (
       member_id, profile_json, completeness_score, confidence_level, micro_answer_count
     ) VALUES ($1, $2::jsonb, $3, $4, $5)
     ON CONFLICT (member_id) DO UPDATE SET
       profile_json = EXCLUDED.profile_json,
       completeness_score = COALESCE(EXCLUDED.completeness_score, user_learning_profile.completeness_score),
       confidence_level = COALESCE(NULLIF(EXCLUDED.confidence_level, ''), user_learning_profile.confidence_level),
       micro_answer_count = CASE
         WHEN EXCLUDED.micro_answer_count > 0 THEN EXCLUDED.micro_answer_count
         ELSE user_learning_profile.micro_answer_count
       END,
       updated_at = NOW()
     RETURNING *`,
    [id, JSON.stringify(profileJson || {}), completenessScore, confidenceLevel, microAnswerCount],
  );
  return mapUserLearningRow(rows[0]);
}

function mapAiMatchIntelligenceRow(row) {
  if (!row) return null;
  let jsonResult = row.json_result;
  if (typeof jsonResult === 'string') {
    try { jsonResult = JSON.parse(jsonResult); } catch { jsonResult = {}; }
  }
  return {
    id: row.id,
    weekKey: row.week_key,
    pairKey: row.pair_key,
    jsonResult: jsonResult || {},
    createdAt: row.created_at?.toISOString?.() || row.created_at,
    updatedAt: row.updated_at?.toISOString?.() || row.updated_at,
  };
}

function mapAiMatchLearningRow(row) {
  if (!row) return null;
  let jsonResult = row.json_result;
  if (typeof jsonResult === 'string') {
    try { jsonResult = JSON.parse(jsonResult); } catch { jsonResult = {}; }
  }
  return {
    id: row.id,
    weekKey: row.week_key,
    pairKey: row.pair_key,
    jsonResult: jsonResult || {},
    createdAt: row.created_at?.toISOString?.() || row.created_at,
    updatedAt: row.updated_at?.toISOString?.() || row.updated_at,
  };
}

async function upsertAiMatchIntelligenceResult(weekKey, pairKey, jsonResult) {
  const wk = String(weekKey || '').trim().slice(0, 16);
  const pk = String(pairKey || '').trim();
  if (!wk || !pk) return null;
  const payload = jsonResult && typeof jsonResult === 'object' ? jsonResult : {};
  const { rows } = await query(
    `INSERT INTO ai_match_intelligence_results (week_key, pair_key, json_result)
     VALUES ($1, $2, $3::jsonb)
     ON CONFLICT (week_key, pair_key) DO UPDATE SET
       json_result = EXCLUDED.json_result,
       updated_at = NOW()
     RETURNING *`,
    [wk, pk, JSON.stringify(payload)],
  );
  return mapAiMatchIntelligenceRow(rows[0]);
}

async function getAiMatchIntelligenceResult(weekKey, pairKey) {
  const wk = String(weekKey || '').trim().slice(0, 16);
  const pk = String(pairKey || '').trim();
  if (!wk || !pk) return null;
  const { rows } = await query(
    'SELECT * FROM ai_match_intelligence_results WHERE week_key = $1 AND pair_key = $2 LIMIT 1',
    [wk, pk],
  );
  return mapAiMatchIntelligenceRow(rows[0]);
}

async function getAiMatchIntelligenceResultForPair(memberAId, memberBId, weekKey) {
  const pk = buildTuesdayAiMatchPairKey(memberAId, memberBId, weekKey);
  return getAiMatchIntelligenceResult(weekKey, pk);
}

async function listAiMatchIntelligenceResultsByWeek(weekKey) {
  const wk = String(weekKey || '').trim().slice(0, 16);
  if (!wk) return [];
  const { rows } = await query(
    'SELECT * FROM ai_match_intelligence_results WHERE week_key = $1 ORDER BY updated_at DESC',
    [wk],
  );
  return rows.map(mapAiMatchIntelligenceRow);
}

async function listAiMatchIntelligenceAdminByWeek(weekKey) {
  return listAiMatchIntelligenceResultsByWeek(weekKey);
}

async function upsertAiMatchLearningResult(weekKey, pairKey, jsonResult) {
  const wk = String(weekKey || '').trim().slice(0, 16);
  const pk = String(pairKey || '').trim();
  if (!wk || !pk) return null;
  const payload = jsonResult && typeof jsonResult === 'object' ? jsonResult : {};
  const { rows } = await query(
    `INSERT INTO ai_match_learning_results (week_key, pair_key, json_result)
     VALUES ($1, $2, $3::jsonb)
     ON CONFLICT (week_key, pair_key) DO UPDATE SET
       json_result = EXCLUDED.json_result,
       updated_at = NOW()
     RETURNING *`,
    [wk, pk, JSON.stringify(payload)],
  );
  return mapAiMatchLearningRow(rows[0]);
}

async function getAiMatchLearningResult(weekKey, pairKey) {
  const wk = String(weekKey || '').trim().slice(0, 16);
  const pk = String(pairKey || '').trim();
  if (!wk || !pk) return null;
  const { rows } = await query(
    'SELECT * FROM ai_match_learning_results WHERE week_key = $1 AND pair_key = $2 LIMIT 1',
    [wk, pk],
  );
  return mapAiMatchLearningRow(rows[0]);
}

async function getAiMatchLearningResultForPair(memberAId, memberBId, weekKey) {
  const pk = buildTuesdayAiMatchPairKey(memberAId, memberBId, weekKey);
  return getAiMatchLearningResult(weekKey, pk);
}

async function listAiMatchLearningResultsByWeek(weekKey) {
  const wk = String(weekKey || '').trim().slice(0, 16);
  if (!wk) return [];
  const { rows } = await query(
    'SELECT * FROM ai_match_learning_results WHERE week_key = $1 ORDER BY updated_at DESC',
    [wk],
  );
  return rows.map(mapAiMatchLearningRow);
}

async function setTuesdayMatchMeetingStarted(resultId, startIso) {
  const id = parseInt(resultId, 10);
  if (!Number.isFinite(id)) return null;
  const startedAt = startIso || new Date().toISOString();
  const { rows } = await query(
    `UPDATE tuesday_match_results SET
       meeting_started_at = COALESCE(meeting_started_at, $2::timestamptz)
     WHERE id = $1
     RETURNING *`,
    [id, startedAt],
  );
  return rows[0] || null;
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
       interested_points, concern_points, reject_reasons, report_reason, complaint_status,
       arrival_status, arrival_confirmed_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$14,$15,$16)
     ON CONFLICT (week_key, member_id) DO UPDATE SET
       partner_id = COALESCE(NULLIF(EXCLUDED.partner_id, ''), tuesday_match_feedback.partner_id),
       decision = COALESCE(NULLIF(EXCLUDED.decision, ''), tuesday_match_feedback.decision),
       overall_score = COALESCE(EXCLUDED.overall_score, tuesday_match_feedback.overall_score),
       continue_interest = CASE
         WHEN EXCLUDED.continue_interest IS TRUE THEN TRUE
         ELSE tuesday_match_feedback.continue_interest
       END,
       score_appearance = COALESCE(EXCLUDED.score_appearance, tuesday_match_feedback.score_appearance),
       score_communication = COALESCE(EXCLUDED.score_communication, tuesday_match_feedback.score_communication),
       score_values = COALESCE(EXCLUDED.score_values, tuesday_match_feedback.score_values),
       interested_points = COALESCE(NULLIF(EXCLUDED.interested_points, ''), tuesday_match_feedback.interested_points),
       concern_points = COALESCE(NULLIF(EXCLUDED.concern_points, ''), tuesday_match_feedback.concern_points),
       reject_reasons = CASE
         WHEN EXCLUDED.reject_reasons::text <> '[]' THEN EXCLUDED.reject_reasons
         ELSE tuesday_match_feedback.reject_reasons
       END,
       report_reason = COALESCE(NULLIF(EXCLUDED.report_reason, ''), tuesday_match_feedback.report_reason),
       complaint_status = COALESCE(EXCLUDED.complaint_status, tuesday_match_feedback.complaint_status),
       arrival_status = COALESCE(EXCLUDED.arrival_status, tuesday_match_feedback.arrival_status),
       arrival_confirmed_at = COALESCE(EXCLUDED.arrival_confirmed_at, tuesday_match_feedback.arrival_confirmed_at),
       updated_at = NOW()
     RETURNING *`,
    [
      entry.weekKey,
      entry.memberId,
      entry.partnerId,
      entry.decision || 'pending',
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
      entry.arrivalStatus || null,
      entry.arrivalConfirmedAt || null,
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
    participationType: row.participation_type || 'voting',
    entryEnabled: row.entry_enabled !== false,
    voteConfig: row.vote_config || {},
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

/**
 * 社交报名列补齐。原实现每次调用都执行 8 条 ALTER TABLE，而活动列表会对
 * 每个活动调用 3 次（enrich + 计数 + 明细），20 个活动就是 480 条 DDL。
 * 这里按进程只执行一次；失败时清空 Promise 允许下次重试。
 */
let socialRegistrationColumnsPromise = null;

async function ensureSocialRegistrationColumns() {
  if (!socialRegistrationColumnsPromise) {
    socialRegistrationColumnsPromise = (async () => {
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
    })().catch((err) => {
      socialRegistrationColumnsPromise = null;
      throw err;
    });
  }
  return socialRegistrationColumnsPromise;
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
  const cap = Math.min(30, Math.max(1, limitPerGroup));
  // 先按组在 SQL 里截断，避免把整场报名（含 4 个会员 JSONB）全部传到 Node 再丢弃
  const { rows } = await query(
    `SELECT * FROM (
       SELECT r.*,
              m.profile AS member_profile,
              m.match AS member_match,
              m.values AS member_values,
              m.meta AS member_meta,
              ROW_NUMBER() OVER (
                PARTITION BY COALESCE(NULLIF(r.group_id, ''), 'default')
                ORDER BY r.registered_at ASC
              ) AS rn
       FROM social_activity_registrations r
       LEFT JOIN members m ON m.member_id = r.member_id
       WHERE r.activity_id = $1 AND r.status IN ('registered', 'pending_payment')
     ) t
     WHERE t.rn <= $2
     ORDER BY t.registered_at ASC`,
    [activityId, cap]
  );
  const map = {};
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
  if (opts.excludePendingReview) {
    where.push(`a.status != 'pending_review'`);
  }
  if (opts.q) {
    params.push(`%${String(opts.q).trim()}%`);
    where.push(`(a.title ILIKE $${params.length} OR a.location ILIKE $${params.length} OR a.creator_name ILIKE $${params.length} OR a.creator_phone ILIKE $${params.length} OR a.description ILIKE $${params.length} OR a.activity_id ILIKE $${params.length})`);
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
  const orderBy =
    opts.sort === 'latest'
      ? 'a.created_at DESC'
      : opts.sort === 'ended'
        ? 'a.start_at DESC'
        : 'a.start_at ASC';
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
  const groupsJson = JSON.stringify(
    activity.registration_groups || activity.registrationGroups || []
  );
  const voteConfigJson = JSON.stringify(
    activity.vote_config || activity.voteConfig || {}
  );
  await query(
    `INSERT INTO social_activities
      (activity_id, title, description, location, start_at, end_at, max_participants,
       status, creator_member_id, creator_name, creator_phone, contact_info,
       category, registration_groups, participation_type, entry_code, entry_enabled,
       vote_config, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb,
             $15, $16, $17, $18::jsonb, NOW(), NOW())`,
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
      activity.participation_type || 'voting',
      activity.entry_code || '',
      activity.entry_enabled !== false,
      voteConfigJson,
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
    participation_type: 'participation_type',
    entry_code: 'entry_code',
    entry_enabled: 'entry_enabled',
  };
  Object.entries(map).forEach(([key, col]) => {
    if (patch[key] !== undefined) {
      params.push(patch[key]);
      fields.push(`${col} = $${params.length}`);
    }
  });
  if (patch.vote_config !== undefined || patch.voteConfig !== undefined) {
    const config = patch.vote_config ?? patch.voteConfig;
    params.push(JSON.stringify(config || {}));
    fields.push(`vote_config = $${params.length}::jsonb`);
  }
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

async function findAdminUserByUsername(username) {
  const { rows } = await query('SELECT * FROM admin_users WHERE username = $1 LIMIT 1', [username]);
  return rows[0] || null;
}

async function findAdminUserById(adminId) {
  const { rows } = await query('SELECT * FROM admin_users WHERE admin_id = $1 LIMIT 1', [adminId]);
  return rows[0] || null;
}

async function listAdminUsers() {
  const { rows } = await query(
    'SELECT * FROM admin_users ORDER BY created_at ASC'
  );
  return rows;
}

async function countAdminUsers() {
  const { rows } = await query('SELECT COUNT(*)::int AS c FROM admin_users');
  return rows[0]?.c ?? 0;
}

async function insertAdminUser({
  adminId, username, passwordHash, displayName, role, mustChangePassword,
  memberScope, permissions,
}) {
  const { rows } = await query(
    `INSERT INTO admin_users (
      admin_id, username, password_hash, display_name, role, must_change_password,
      member_scope, permissions
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
    RETURNING *`,
    [
      adminId,
      username,
      passwordHash,
      displayName || username,
      role || 'staff',
      !!mustChangePassword,
      memberScope || 'all',
      JSON.stringify(permissions || {}),
    ]
  );
  return rows[0];
}

async function updateAdminUser(adminId, patch) {
  const fields = [];
  const vals = [adminId];
  let idx = 2;
  if (patch.displayName != null) {
    fields.push(`display_name = $${idx++}`);
    vals.push(String(patch.displayName).slice(0, 64));
  }
  if (patch.role != null) {
    fields.push(`role = $${idx++}`);
    vals.push(String(patch.role).slice(0, 32));
  }
  if (patch.status != null) {
    fields.push(`status = $${idx++}`);
    vals.push(String(patch.status).slice(0, 16));
  }
  if (patch.passwordHash != null) {
    fields.push(`password_hash = $${idx++}`);
    vals.push(patch.passwordHash);
  }
  if (patch.mustChangePassword != null) {
    fields.push(`must_change_password = $${idx++}`);
    vals.push(!!patch.mustChangePassword);
  }
  if (patch.memberScope != null) {
    fields.push(`member_scope = $${idx++}`);
    vals.push(String(patch.memberScope).slice(0, 16));
  }
  if (patch.permissions != null) {
    fields.push(`permissions = $${idx++}::jsonb`);
    vals.push(JSON.stringify(patch.permissions));
  }
  if (!fields.length) return findAdminUserById(adminId);
  fields.push('updated_at = NOW()');
  const { rows } = await query(
    `UPDATE admin_users SET ${fields.join(', ')} WHERE admin_id = $1 RETURNING *`,
    vals
  );
  return rows[0] || null;
}

async function setAdminRegistrationEnabled(adminId, enabled) {
  const { rows } = await query(
    `UPDATE admin_users SET registration_enabled = $2, updated_at = NOW()
     WHERE admin_id = $1 AND status = 'active'
     RETURNING admin_id, registration_enabled, updated_at`,
    [adminId, !!enabled]
  );
  return rows[0] || null;
}

async function getAdminDefaultTier(adminId) {
  const id = String(adminId || '').trim();
  if (!id) return null;
  const { rows } = await query(
    'SELECT default_tier FROM admin_users WHERE admin_id = $1 AND status = $2 LIMIT 1',
    [id, 'active']
  );
  const tier = String(rows[0]?.default_tier || '').trim();
  return tier || null;
}

async function setAdminDefaultTier(adminId, tier) {
  const id = String(adminId || '').trim();
  if (!id) return null;
  const tierVal = tier != null && String(tier).trim() ? String(tier).trim().slice(0, 32) : null;
  const { rows } = await query(
    `UPDATE admin_users SET default_tier = $2, updated_at = NOW()
     WHERE admin_id = $1 AND status = 'active'
     RETURNING admin_id, default_tier, updated_at`,
    [id, tierVal]
  );
  return rows[0] || null;
}

async function isAdminRegistrationEnabled(adminId) {
  const id = String(adminId || '').trim();
  if (!id) return false;
  const { rows } = await query(
    'SELECT registration_enabled FROM admin_users WHERE admin_id = $1 AND status = $2 LIMIT 1',
    [id, 'active']
  );
  if (!rows[0]) return false;
  return rows[0].registration_enabled !== false;
}

async function updateAdminUserLoginState(adminId, { failedLoginCount, lockedUntil, lastLoginAt }) {
  const fields = ['failed_login_count = $2', 'locked_until = $3', 'updated_at = NOW()'];
  const vals = [adminId, failedLoginCount ?? 0, lockedUntil || null];
  if (lastLoginAt) {
    fields.push('last_login_at = $4');
    vals.push(lastLoginAt);
  }
  await query(`UPDATE admin_users SET ${fields.join(', ')} WHERE admin_id = $1`, vals);
}

async function insertAdminAuditLog({
  adminId, username, action, resource, ipAddress, userAgent, details,
}) {
  await query(
    `INSERT INTO admin_audit_log (
      admin_id, username, action, resource, ip_address, user_agent, details
    ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
    [
      adminId || null,
      username || '',
      action,
      resource || '',
      ipAddress || '',
      userAgent || '',
      JSON.stringify(details || {}),
    ]
  );
}

async function countAdminAuditLog(filters = {}) {
  const { where, params } = buildAdminAuditLogWhere(filters);
  const { rows } = await query(
    `SELECT COUNT(*)::int AS n FROM admin_audit_log ${where}`,
    params
  );
  return rows[0]?.n || 0;
}

function buildAdminAuditLogWhere(filters = {}) {
  const conditions = [];
  const params = [];
  let idx = 1;

  const action = String(filters.action || '').trim();
  if (action) {
    conditions.push(`action = $${idx++}`);
    params.push(action);
  }

  const q = String(filters.q || '').trim();
  if (q) {
    const like = `%${q.toLowerCase()}%`;
    conditions.push(`(
      LOWER(username) LIKE $${idx}
      OR LOWER(action) LIKE $${idx}
      OR LOWER(resource) LIKE $${idx}
    )`);
    params.push(like);
    idx += 1;
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  return { where, params, nextIdx: idx };
}

async function listAdminAuditLog(filters = {}) {
  const pageSize = Math.min(50, Math.max(1, parseInt(filters.pageSize, 10) || 10));
  const page = Math.max(1, parseInt(filters.page, 10) || 1);
  const offset = (page - 1) * pageSize;
  const { where, params, nextIdx } = buildAdminAuditLogWhere(filters);
  params.push(pageSize, offset);
  const { rows } = await query(
    `SELECT id, admin_id, username, action, resource, ip_address, created_at, details
     FROM admin_audit_log
     ${where}
     ORDER BY created_at DESC
     LIMIT $${nextIdx} OFFSET $${nextIdx + 1}`,
    params
  );
  return rows.map((r) => ({
    id: r.id,
    adminId: r.admin_id,
    username: r.username,
    action: r.action,
    resource: r.resource,
    ipAddress: r.ip_address,
    createdAt: r.created_at?.toISOString?.() || r.created_at,
    details: r.details,
  }));
}

const extensionApi = dbExtensions.createExtensionApi({
  query,
  tuesdayMatchPairKey,
});

module.exports = {
  pool,
  query,
  writeQuery,
  waitForDb,
  initSchema,
  isDbEmpty,
  getMemberConfig,
  upsertMemberConfig,
  updateMemberConfigMatchPolicy,
  upsertTierDefinitions,
  setRegistrationEnabled,
  ensureDefaultMemberConfig,
  listMembersRaw,
  countMembers,
  listMembersPaginated,
  canUseSqlMemberList,
  countMembersFiltered,
  listMembersFiltered,
  listRecentMembers,
  getRecentMembersStats,
  findMemberById,
  findMembersByIds,
  getAstrologyProfile,
  listAstrologyProfiles,
  upsertAstrologyProfile,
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
  replaceAllMembers,
  deleteMemberById,
  listDatesRaw,
  listDatesByMemberId,
  countDatesByMemberId,
  getMemberManageStats,
  getMemberTierCounts,
  getDateManageStats,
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
  listMaxAppearanceScoresForIds,
  listMemberMaterials,
  listMemberMaterialsForIds,
  findMemberMaterial,
  upsertMemberMaterial,
  deleteMemberMaterial,
  deleteAllMemberMaterials,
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
  upsertPhotoBeautyAnalysis,
  findBeautyAnalysisByPhotoId,
  findBeautyAnalysisByImageHash,
  findBestBeautyAnalysisForMember,
  listBeautyAnalysisForMember,
  listMaxBeautyScoresForIds,
  listBestBeautyAnalysisForIds,
  upsertMemberBeautySummary,
  findMemberBeautySummary,
  deleteMemberBeautySummary,
  listMemberBeautySummariesForIds,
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
  buildTuesdayAiMatchPairKey,
  getUserLearningProfile,
  upsertUserLearningProfile,
  upsertAiMatchIntelligenceResult,
  getAiMatchIntelligenceResult,
  getAiMatchIntelligenceResultForPair,
  listAiMatchIntelligenceResultsByWeek,
  listAiMatchIntelligenceAdminByWeek,
  upsertAiMatchLearningResult,
  getAiMatchLearningResult,
  getAiMatchLearningResultForPair,
  listAiMatchLearningResultsByWeek,
  setTuesdayMatchMeetingStarted,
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
  ensureSocialRegistrationColumns,
  countRegistrationsByGroup,
  listRegistrationMembersByGroup,
  markSocialRegistrationPaid,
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
  findAdminUserByUsername,
  findAdminUserById,
  listAdminUsers,
  countAdminUsers,
  insertAdminUser,
  updateAdminUser,
  setAdminRegistrationEnabled,
  getAdminDefaultTier,
  setAdminDefaultTier,
  isAdminRegistrationEnabled,
  updateAdminUserLoginState,
  insertAdminAuditLog,
  listAdminAuditLog,
  countAdminAuditLog,
  ...extensionApi,
};
