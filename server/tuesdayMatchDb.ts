import { query } from "./db.js";
import { findMemberByPhone, type Member } from "./memberSocialDb.js";

export interface TuesdayEnrollment {
  weekKey: string;
  memberPhone: string;
  memberId: string | null;
  weeklyMood: string;
  enrolledAt: string;
}

export interface TuesdayPrefs {
  memberPhone: string;
  autoEnroll: boolean;
  blocked: boolean;
  blockedReason: string;
}

export async function ensureTuesdayMatchTables(): Promise<void> {
  await query(`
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
      arrival_status TEXT NOT NULL DEFAULT '',
      arrival_at TIMESTAMPTZ,
      submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (week_key, member_phone)
    );

    ALTER TABLE tuesday_match_consent
      ADD COLUMN IF NOT EXISTS arrival_status TEXT NOT NULL DEFAULT '';
    ALTER TABLE tuesday_match_consent
      ADD COLUMN IF NOT EXISTS arrival_at TIMESTAMPTZ;

    ALTER TABLE tuesday_match_pairings
      ADD COLUMN IF NOT EXISTS meeting_started_at TIMESTAMPTZ;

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
  `);
}

function sanitizePhone(raw: unknown): string {
  return String(raw || "")
    .replace(/\s/g, "")
    .replace(/\D/g, "");
}

function sanitizeMood(raw: unknown): string {
  return String(raw || "")
    .trim()
    .slice(0, 80);
}

export async function getPrefs(phone: string): Promise<TuesdayPrefs> {
  const res = await query(
    `SELECT member_phone, auto_enroll, blocked, blocked_reason FROM tuesday_match_prefs WHERE member_phone = $1`,
    [phone]
  );
  const row = res.rows[0];
  if (!row) {
    return { memberPhone: phone, autoEnroll: false, blocked: false, blockedReason: "" };
  }
  return {
    memberPhone: String(row.member_phone),
    autoEnroll: !!row.auto_enroll,
    blocked: !!row.blocked,
    blockedReason: String(row.blocked_reason || ""),
  };
}

export async function setAutoEnroll(phone: string, autoEnroll: boolean): Promise<void> {
  await query(
    `INSERT INTO tuesday_match_prefs (member_phone, auto_enroll, updated_at)
     VALUES ($1, $2, NOW())
     ON CONFLICT (member_phone) DO UPDATE SET auto_enroll = EXCLUDED.auto_enroll, updated_at = NOW()`,
    [phone, autoEnroll]
  );
}

export async function setBlocked(phone: string, reason: string): Promise<void> {
  await query(
    `INSERT INTO tuesday_match_prefs (member_phone, blocked, blocked_reason, updated_at)
     VALUES ($1, TRUE, $2, NOW())
     ON CONFLICT (member_phone) DO UPDATE SET
       blocked = TRUE,
       blocked_reason = EXCLUDED.blocked_reason,
       updated_at = NOW()`,
    [phone, reason]
  );
}

export async function findUnconsentedEnrollmentWeeks(phone: string): Promise<string[]> {
  const res = await query(
    `SELECT e.week_key::text AS week_key
     FROM tuesday_match_enrollments e
     LEFT JOIN tuesday_match_consent c
       ON c.week_key = e.week_key AND c.member_phone = e.member_phone
     WHERE e.member_phone = $1 AND c.member_phone IS NULL
     ORDER BY e.week_key DESC`,
    [phone]
  );
  return res.rows.map((row) => String(row.week_key).slice(0, 10));
}

export async function getEnrollment(weekKey: string, phone: string): Promise<TuesdayEnrollment | null> {
  const res = await query(
    `SELECT week_key, member_phone, member_id, weekly_mood, enrolled_at
     FROM tuesday_match_enrollments WHERE week_key = $1::date AND member_phone = $2`,
    [weekKey, phone]
  );
  const row = res.rows[0];
  if (!row) return null;
  const enrolledAt = row.enrolled_at;
  return {
    weekKey: String(row.week_key).slice(0, 10),
    memberPhone: String(row.member_phone),
    memberId: row.member_id ? String(row.member_id) : null,
    weeklyMood: String(row.weekly_mood || ""),
    enrolledAt: enrolledAt instanceof Date ? enrolledAt.toISOString() : String(enrolledAt),
  };
}

export async function countEnrollments(weekKey: string): Promise<number> {
  const res = await query(
    `SELECT COUNT(*)::int AS c FROM tuesday_match_enrollments WHERE week_key = $1::date`,
    [weekKey]
  );
  return parseInt(String(res.rows[0]?.c), 10) || 0;
}

export async function upsertEnrollment(
  weekKey: string,
  phone: string,
  memberId: string | null,
  weeklyMood: string
): Promise<void> {
  await query(
    `INSERT INTO tuesday_match_enrollments (week_key, member_phone, member_id, weekly_mood, enrolled_at)
     VALUES ($1::date, $2, $3, $4, NOW())
     ON CONFLICT (week_key, member_phone) DO UPDATE SET
       weekly_mood = EXCLUDED.weekly_mood,
       member_id = COALESCE(EXCLUDED.member_id, tuesday_match_enrollments.member_id)`,
    [weekKey, phone, memberId, weeklyMood]
  );
}

export async function deleteEnrollment(weekKey: string, phone: string): Promise<boolean> {
  const res = await query(
    `DELETE FROM tuesday_match_enrollments WHERE week_key = $1::date AND member_phone = $2`,
    [weekKey, phone]
  );
  return (res.rowCount || 0) > 0;
}

export async function getPairing(weekKey: string, phone: string) {
  const res = await query(
    `SELECT * FROM tuesday_match_pairings WHERE week_key = $1::date AND member_phone = $2`,
    [weekKey, phone]
  );
  return res.rows[0] || null;
}

export async function upsertPairing(
  weekKey: string,
  phone: string,
  data: {
    partnerPhone: string;
    partnerName: string;
    partnerMood: string;
    score: number;
    partnerColor: string;
    commonInterests: string[];
  }
): Promise<void> {
  await query(
    `INSERT INTO tuesday_match_pairings
      (week_key, member_phone, partner_phone, partner_name, partner_mood, score, partner_color, common_interests)
     VALUES ($1::date, $2, $3, $4, $5, $6, $7, $8::jsonb)
     ON CONFLICT (week_key, member_phone) DO UPDATE SET
       partner_name = EXCLUDED.partner_name,
       partner_mood = EXCLUDED.partner_mood,
       score = EXCLUDED.score,
       partner_color = EXCLUDED.partner_color,
       common_interests = EXCLUDED.common_interests`,
    [
      weekKey,
      phone,
      data.partnerPhone,
      data.partnerName,
      data.partnerMood,
      data.score,
      data.partnerColor,
      JSON.stringify(data.commonInterests),
    ]
  );
}

export async function getConsent(weekKey: string, phone: string) {
  const res = await query(
    `SELECT * FROM tuesday_match_consent WHERE week_key = $1::date AND member_phone = $2`,
    [weekKey, phone]
  );
  return res.rows[0] || null;
}

export async function upsertConsent(
  weekKey: string,
  phone: string,
  decision: string,
  rejectType: string
): Promise<void> {
  await query(
    `INSERT INTO tuesday_match_consent (week_key, member_phone, decision, reject_type, submitted_at)
     VALUES ($1::date, $2, $3, $4, NOW())
     ON CONFLICT (week_key, member_phone) DO UPDATE SET
       decision = EXCLUDED.decision,
       reject_type = EXCLUDED.reject_type,
       submitted_at = NOW()`,
    [weekKey, phone, decision, rejectType]
  );
}

export async function upsertArrival(
  weekKey: string,
  phone: string,
  arrivalStatus: string
): Promise<boolean> {
  const res = await query(
    `UPDATE tuesday_match_consent
     SET arrival_status = $3, arrival_at = NOW()
     WHERE week_key = $1::date AND member_phone = $2`,
    [weekKey, phone, arrivalStatus]
  );
  return (res.rowCount || 0) > 0;
}

export async function setPairingMeetingStarted(
  weekKey: string,
  phoneA: string,
  phoneB: string
): Promise<string | null> {
  const startedAt = new Date().toISOString();
  await query(
    `UPDATE tuesday_match_pairings
     SET meeting_started_at = COALESCE(meeting_started_at, $4::timestamptz)
     WHERE week_key = $1::date
       AND (member_phone = $2 OR member_phone = $3)`,
    [weekKey, phoneA, phoneB, startedAt]
  );
  const res = await query(
    `SELECT meeting_started_at FROM tuesday_match_pairings
     WHERE week_key = $1::date AND member_phone = $2`,
    [weekKey, phoneA]
  );
  const row = res.rows[0] as { meeting_started_at?: string } | undefined;
  return row?.meeting_started_at ? String(row.meeting_started_at) : startedAt;
}

export async function getPartnerConsent(weekKey: string, partnerPhone: string) {
  if (!partnerPhone) return null;
  return getConsent(weekKey, partnerPhone);
}

export async function getFeedback(weekKey: string, phone: string) {
  const res = await query(
    `SELECT * FROM tuesday_match_feedback WHERE week_key = $1::date AND member_phone = $2`,
    [weekKey, phone]
  );
  return res.rows[0] || null;
}

export async function upsertFeedback(weekKey: string, phone: string, body: Record<string, unknown>): Promise<void> {
  await query(
    `INSERT INTO tuesday_match_feedback
      (week_key, member_phone, overall_score, continue_interest,
       score_appearance, score_communication, score_values,
       interested_points, concern_points, submitted_at)
     VALUES ($1::date, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
     ON CONFLICT (week_key, member_phone) DO UPDATE SET
       overall_score = EXCLUDED.overall_score,
       continue_interest = EXCLUDED.continue_interest,
       score_appearance = EXCLUDED.score_appearance,
       score_communication = EXCLUDED.score_communication,
       score_values = EXCLUDED.score_values,
       interested_points = EXCLUDED.interested_points,
       concern_points = EXCLUDED.concern_points,
       submitted_at = NOW()`,
    [
      weekKey,
      phone,
      body.overallScore ?? null,
      !!body.continueInterest,
      body.scoreAppearance ?? null,
      body.scoreCommunication ?? null,
      body.scoreValues ?? null,
      String(body.interestedPoints || "").slice(0, 500),
      String(body.concernPoints || "").slice(0, 500),
    ]
  );
}

export async function findPendingDateFeedbackWeek(phone: string): Promise<string | null> {
  const res = await query(
    `SELECT c.week_key::text AS week_key
     FROM tuesday_match_consent c
     LEFT JOIN tuesday_match_feedback f
       ON f.week_key = c.week_key AND f.member_phone = c.member_phone
     WHERE c.member_phone = $1 AND c.decision = 'accept' AND f.week_key IS NULL
     ORDER BY c.submitted_at DESC LIMIT 1`,
    [phone]
  );
  const row = res.rows[0];
  return row ? String(row.week_key).slice(0, 10) : null;
}

export async function resolveMember(phone: string): Promise<Member | null> {
  return findMemberByPhone(phone);
}

export { sanitizePhone, sanitizeMood };
