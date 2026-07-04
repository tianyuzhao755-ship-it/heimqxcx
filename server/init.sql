-- 嘿煤球 PostgreSQL 初始化脚本

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL DEFAULT '嘿煤球君',
  city VARCHAR(50) DEFAULT '成都',
  mbti VARCHAR(10) DEFAULT 'INFJ',
  bio TEXT DEFAULT '慢热但真诚，喜欢线下认识新朋友 🖤',
  age_group VARCHAR(20) DEFAULT '95后',
  avatar_url TEXT,
  custom_color VARCHAR(30) DEFAULT '#D9FF00',
  coal_level INT DEFAULT 1,
  coal_xp INT DEFAULT 0,
  openid VARCHAR(64) UNIQUE,
  phone VARCHAR(20),
  auth_token VARCHAR(64),
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS openid VARCHAR(64);
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone VARCHAR(20);
ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_token VARCHAR(64);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_openid ON users(openid) WHERE openid IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_users_auth_token ON users(auth_token) WHERE auth_token IS NOT NULL;

-- 旧版 React 发现页活动（与心动互选 events(event_id) 分表，避免冲突）
CREATE TABLE IF NOT EXISTS legacy_events (
  id SERIAL PRIMARY KEY,
  title VARCHAR(200) NOT NULL,
  category VARCHAR(20) NOT NULL,
  event_date VARCHAR(50),
  location VARCHAR(200),
  distance VARCHAR(20) DEFAULT '3.0km',
  max_count INT DEFAULT 10,
  current_count INT DEFAULT 0,
  image_url TEXT,
  creator_name VARCHAR(100),
  creator_avatar TEXT,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS legacy_event_participants (
  event_id INT REFERENCES legacy_events(id) ON DELETE CASCADE,
  user_id INT REFERENCES users(id) ON DELETE CASCADE,
  joined_at TIMESTAMP DEFAULT NOW(),
  PRIMARY KEY (event_id, user_id)
);

CREATE TABLE IF NOT EXISTS matches (
  id SERIAL PRIMARY KEY,
  user_id INT REFERENCES users(id),
  match_name VARCHAR(100) NOT NULL,
  match_avatar TEXT,
  match_rate INT DEFAULT 85,
  age_group VARCHAR(20) DEFAULT '95后',
  mbti VARCHAR(10),
  city VARCHAR(50) DEFAULT '成都',
  bio TEXT,
  common_interests TEXT[] DEFAULT '{}',
  match_type VARCHAR(20) DEFAULT 'tuesday',
  status VARCHAR(20) DEFAULT 'pending',
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS friend_messages (
  id SERIAL PRIMARY KEY,
  match_id INT REFERENCES matches(id) ON DELETE CASCADE,
  role VARCHAR(20) NOT NULL,
  content TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS feed_records (
  id SERIAL PRIMARY KEY,
  user_id INT REFERENCES users(id),
  message TEXT,
  xp_gained INT DEFAULT 10,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS suggestions (
  id SERIAL PRIMARY KEY,
  user_id INT REFERENCES users(id),
  content TEXT,
  ai_response TEXT,
  created_at TIMESTAMP DEFAULT NOW()
);

-- 种子数据（仅首次初始化）
INSERT INTO users (id, name, city, mbti, bio, coal_level, coal_xp)
SELECT 1, '嘿煤球君', '成都', 'INFJ', '慢热但真诚，喜欢线下认识新朋友 🖤', 1, 0
WHERE NOT EXISTS (SELECT 1 FROM users WHERE id = 1);

INSERT INTO legacy_events (title, category, event_date, location, distance, max_count, current_count, image_url, creator_name, creator_avatar)
SELECT * FROM (VALUES
  ('星空露营夜 · 篝火音乐局', '户外', '06.25 周六 19:00', '龙泉山露营基地', '8.2km', 20, 12,
   'https://images.unsplash.com/photo-1478131143081-5f537f947934?auto=format&fit=crop&w=800&q=80',
   '星空猎人', 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=150&h=150&q=80'),
  ('周末不孤单：一起玩桌游吧', '桌游', '06.26 周日 14:00', '人民公园附近 · 遇见桌游吧', '3.1km', 12, 6,
   'https://images.unsplash.com/photo-1611195974226-ef8750a8c090?auto=format&fit=crop&w=800&q=80',
   '草莓软糖', 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=150&h=150&q=80'),
  ('微醺爵士之夜 Livehouse', '音乐', '06.26 周日 20:00', '九眼桥 · 贰麻酒馆旁', '5.4km', 15, 9,
   'https://images.unsplash.com/photo-1415201364774-f6d0ffd5f081?auto=format&fit=crop&w=800&q=80',
   'JazzCat', 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=150&h=150&q=80')
) AS v(title, category, event_date, location, distance, max_count, current_count, image_url, creator_name, creator_avatar)
WHERE NOT EXISTS (SELECT 1 FROM legacy_events LIMIT 1);

-- 默认加入第二个活动
INSERT INTO legacy_event_participants (event_id, user_id)
SELECT e.id, 1 FROM legacy_events e WHERE e.title LIKE '%桌游%'
AND NOT EXISTS (SELECT 1 FROM legacy_event_participants WHERE user_id = 1);

-- 会员与社交活动（小程序活动列表 API）
CREATE TABLE IF NOT EXISTS member_config (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  membership_days INTEGER NOT NULL DEFAULT 90,
  default_tier TEXT NOT NULL DEFAULT '体验会员',
  admin_pin TEXT NOT NULL DEFAULT '8888',
  registration_enabled BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO member_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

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

CREATE TABLE IF NOT EXISTS social_activities (
  activity_id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '饭搭子',
  cover_image TEXT NOT NULL DEFAULT '',
  cover_mime TEXT NOT NULL DEFAULT '',
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ,
  max_participants INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'upcoming',
  creator_member_id TEXT REFERENCES members(member_id) ON DELETE SET NULL,
  creator_name TEXT NOT NULL DEFAULT '',
  creator_phone TEXT NOT NULL DEFAULT '',
  contact_info TEXT NOT NULL DEFAULT '',
  registration_groups JSONB NOT NULL DEFAULT '[]',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_social_activities_start ON social_activities (start_at DESC);
CREATE INDEX IF NOT EXISTS idx_social_activities_status ON social_activities (status);

CREATE TABLE IF NOT EXISTS social_activity_registrations (
  id SERIAL PRIMARY KEY,
  activity_id TEXT NOT NULL REFERENCES social_activities(activity_id) ON DELETE CASCADE,
  member_id TEXT REFERENCES members(member_id) ON DELETE SET NULL,
  member_name TEXT NOT NULL DEFAULT '',
  member_phone TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  group_id TEXT NOT NULL DEFAULT '',
  group_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'registered',
  registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  checked_in_at TIMESTAMPTZ,
  UNIQUE(activity_id, member_phone)
);

CREATE INDEX IF NOT EXISTS idx_sar_activity ON social_activity_registrations (activity_id);
CREATE INDEX IF NOT EXISTS idx_sar_phone ON social_activity_registrations (member_phone);

CREATE TABLE IF NOT EXISTS social_activity_images (
  id SERIAL PRIMARY KEY,
  activity_id TEXT NOT NULL REFERENCES social_activities(activity_id) ON DELETE CASCADE,
  image_index INTEGER NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(activity_id, image_index)
);

CREATE INDEX IF NOT EXISTS idx_sai_activity ON social_activity_images (activity_id);

CREATE TABLE IF NOT EXISTS social_activity_feed (
  id SERIAL PRIMARY KEY,
  activity_id TEXT NOT NULL REFERENCES social_activities(activity_id) ON DELETE CASCADE,
  member_id TEXT REFERENCES members(member_id) ON DELETE SET NULL,
  member_name TEXT NOT NULL DEFAULT '',
  member_phone TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_saf_activity ON social_activity_feed (activity_id, created_at DESC);

CREATE TABLE IF NOT EXISTS social_activity_album (
  id SERIAL PRIMARY KEY,
  activity_id TEXT NOT NULL REFERENCES social_activities(activity_id) ON DELETE CASCADE,
  member_id TEXT REFERENCES members(member_id) ON DELETE SET NULL,
  member_name TEXT NOT NULL DEFAULT '',
  member_phone TEXT NOT NULL DEFAULT '',
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
  caption TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_saa_activity ON social_activity_album (activity_id, created_at DESC);

-- 示例社交活动（未来 7–14 天内，供浏览列表展示）
INSERT INTO social_activities (
  activity_id, title, description, location, category,
  start_at, end_at, max_participants, status,
  creator_name, creator_phone, contact_info
)
SELECT * FROM (VALUES
  (
    'SA20260629-101',
    '周末火锅局 · 认识新朋友',
    '慢热友好，6人小桌，AA制，欢迎第一次来的煤球君～',
    '春熙路附近 · 蜀大侠',
    '饭搭子',
    NOW() + INTERVAL '3 days',
    NOW() + INTERVAL '3 days' + INTERVAL '3 hours',
    8,
    'upcoming',
    '煤球小厨',
    '13800001001',
    '微信：meiqiu-hotpot'
  ),
  (
    'SA20260629-102',
    '龙泉山轻露营 · 看日落',
    '自带零食可分享，提供天幕和折叠椅，新手友好',
    '龙泉山城市森林公园',
    '户外露营',
    NOW() + INTERVAL '5 days',
    NOW() + INTERVAL '5 days' + INTERVAL '5 hours',
    12,
    'upcoming',
    '星空猎人',
    '13800001002',
    '微信：camp-meiqiu'
  ),
  (
    'SA20260629-103',
    '剧本杀新手局 · 欢乐本',
    '无需经验，主持人带本，适合社交破冰',
    '建设路 · 谜圈剧本杀',
    '剧本杀桌游',
    NOW() + INTERVAL '7 days',
    NOW() + INTERVAL '7 days' + INTERVAL '4 hours',
    6,
    'upcoming',
    '草莓软糖',
    '13800001003',
    '微信：jubensha-new'
  ),
  (
    'SA20260629-104',
    '爵士 Live · 微醺夜',
    '先听歌后小酌，不劝酒，轻松聊天',
    '九眼桥 · 小酒馆',
    '微醺酒局',
    NOW() + INTERVAL '10 days',
    NOW() + INTERVAL '10 days' + INTERVAL '3 hours',
    10,
    'upcoming',
    'JazzCat',
    '13800001004',
    '微信：jazz-night'
  )
) AS v(activity_id, title, description, location, category, start_at, end_at, max_participants, status, creator_name, creator_phone, contact_info)
WHERE NOT EXISTS (SELECT 1 FROM social_activities LIMIT 1);

-- 周二匹配（小程序 /api/tuesday-match/*）
CREATE TABLE IF NOT EXISTS tuesday_match_prefs (
  member_phone TEXT PRIMARY KEY,
  auto_enroll BOOLEAN NOT NULL DEFAULT FALSE,
  blocked BOOLEAN NOT NULL DEFAULT FALSE,
  blocked_reason TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tuesday_match_enrollments (
  id SERIAL PRIMARY KEY,
  week_key DATE NOT NULL,
  member_phone TEXT NOT NULL,
  member_id TEXT,
  weekly_mood TEXT NOT NULL DEFAULT '',
  enrolled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (week_key, member_phone)
);

CREATE INDEX IF NOT EXISTS idx_tme_week ON tuesday_match_enrollments (week_key);
CREATE INDEX IF NOT EXISTS idx_tme_phone ON tuesday_match_enrollments (member_phone);

CREATE TABLE IF NOT EXISTS tuesday_match_pairings (
  id SERIAL PRIMARY KEY,
  week_key DATE NOT NULL,
  member_phone TEXT NOT NULL,
  partner_phone TEXT NOT NULL DEFAULT '',
  partner_name TEXT NOT NULL DEFAULT '',
  partner_mood TEXT NOT NULL DEFAULT '',
  score INT NOT NULL DEFAULT 85,
  partner_color TEXT NOT NULL DEFAULT '#00F5D4',
  common_interests JSONB NOT NULL DEFAULT '[]',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (week_key, member_phone)
);

CREATE TABLE IF NOT EXISTS tuesday_match_consent (
  week_key DATE NOT NULL,
  member_phone TEXT NOT NULL,
  decision TEXT NOT NULL DEFAULT '',
  reject_type TEXT NOT NULL DEFAULT '',
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (week_key, member_phone)
);

CREATE TABLE IF NOT EXISTS tuesday_match_feedback (
  week_key DATE NOT NULL,
  member_phone TEXT NOT NULL,
  overall_score INT,
  continue_interest BOOLEAN NOT NULL DEFAULT FALSE,
  score_appearance INT,
  score_communication INT,
  score_values INT,
  interested_points TEXT NOT NULL DEFAULT '',
  concern_points TEXT NOT NULL DEFAULT '',
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (week_key, member_phone)
);
