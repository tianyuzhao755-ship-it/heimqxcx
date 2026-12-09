import crypto from "crypto";
import { query } from "./db.js";
import {
  parseStoredRegistrationGroups,
  type RegistrationGroup,
} from "./registrationGroups.js";

export interface Member {
  memberId: string;
  token: string;
  tier: string;
  status: string;
  registeredAt: string;
  expiresAt: string;
  profile: Record<string, unknown>;
  values: Record<string, unknown>;
  match: Record<string, unknown>;
  meta: Record<string, unknown>;
  assessment?: Record<string, unknown>;
}

export interface SocialActivity {
  activityId: string;
  title: string;
  description: string;
  location: string;
  category: string;
  coverImage: string;
  coverMime: string;
  startAt: string;
  endAt: string | null;
  maxParticipants: number;
  status: string;
  creatorMemberId: string | null;
  creatorName: string;
  creatorPhone: string;
  contactInfo: string;
  registrationGroups: RegistrationGroup[];
  registrationCount: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface SocialActivityImage {
  id: number;
  activityId: string;
  imageIndex: number;
  fileName: string;
  mimeType: string;
  createdAt: string;
}

export interface SocialRegistration {
  id: number;
  activityId: string;
  memberId: string | null;
  memberName: string;
  memberPhone: string;
  note: string;
  groupId: string;
  groupName: string;
  status: string;
  registeredAt: string;
  checkedInAt: string | null;
}

function rowToMember(row: Record<string, unknown>): Member {
  const registeredAt = row.registered_at;
  const expiresAt = row.expires_at;
  return {
    memberId: String(row.member_id),
    token: String(row.token),
    tier: String(row.tier || ""),
    status: String(row.status || ""),
    registeredAt:
      registeredAt instanceof Date ? registeredAt.toISOString() : String(registeredAt || ""),
    expiresAt: expiresAt instanceof Date ? expiresAt.toISOString() : String(expiresAt || ""),
    profile: (row.profile as Record<string, unknown>) || {},
    values: (row.values as Record<string, unknown>) || {},
    match: (row.match as Record<string, unknown>) || {},
    meta: (row.meta as Record<string, unknown>) || {},
    assessment: (row.assessment as Record<string, unknown>) || undefined,
  };
}

function mapSocialActivityRow(
  row: Record<string, unknown> | undefined,
  registrationCount?: number
): SocialActivity | null {
  if (!row) return null;
  const count =
    registrationCount != null
      ? registrationCount
      : parseInt(String(row.registration_count), 10) || 0;
  const startAt = row.start_at;
  const endAt = row.end_at;
  const createdAt = row.created_at;
  const updatedAt = row.updated_at;
  return {
    activityId: String(row.activity_id),
    title: String(row.title),
    description: String(row.description || ""),
    location: String(row.location || ""),
    category: String(row.category || "饭搭子"),
    coverImage: String(row.cover_image || ""),
    coverMime: String(row.cover_mime || ""),
    startAt: startAt instanceof Date ? startAt.toISOString() : String(startAt),
    endAt: endAt instanceof Date ? endAt.toISOString() : endAt ? String(endAt) : null,
    maxParticipants: parseInt(String(row.max_participants), 10) || 0,
    status: String(row.status || "upcoming"),
    creatorMemberId: row.creator_member_id ? String(row.creator_member_id) : null,
    creatorName: String(row.creator_name || ""),
    creatorPhone: String(row.creator_phone || ""),
    contactInfo: String(row.contact_info || ""),
    registrationGroups: parseStoredRegistrationGroups(
      row.registration_groups,
      row.description
    ),
    registrationCount: count,
    createdAt: createdAt instanceof Date ? createdAt.toISOString() : String(createdAt || ""),
    updatedAt: updatedAt instanceof Date ? updatedAt.toISOString() : String(updatedAt || ""),
  };
}

function mapSocialRegistrationRow(row: Record<string, unknown> | undefined): SocialRegistration | null {
  if (!row) return null;
  const registeredAt = row.registered_at;
  const checkedInAt = row.checked_in_at;
  return {
    id: parseInt(String(row.id), 10),
    activityId: String(row.activity_id),
    memberId: row.member_id ? String(row.member_id) : null,
    memberName: String(row.member_name || ""),
    memberPhone: String(row.member_phone || ""),
    note: String(row.note || ""),
    groupId: String(row.group_id || ""),
    groupName: String(row.group_name || ""),
    status: String(row.status || "registered"),
    registeredAt:
      registeredAt instanceof Date ? registeredAt.toISOString() : String(registeredAt || ""),
    checkedInAt:
      checkedInAt instanceof Date
        ? checkedInAt.toISOString()
        : checkedInAt
          ? String(checkedInAt)
          : null,
  };
}

export async function ensureSocialRegistrationColumns(): Promise<void> {
  await query(`
    ALTER TABLE social_activities
      ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT '饭搭子',
      ADD COLUMN IF NOT EXISTS cover_image TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS cover_mime TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS registration_groups JSONB NOT NULL DEFAULT '[]';
  `);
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
}

export async function countRegistrationsByGroup(
  activityId: string
): Promise<Record<string, number>> {
  await ensureSocialRegistrationColumns();
  const { rows } = await query<{ gid: string; cnt: number }>(
    `SELECT COALESCE(NULLIF(group_id, ''), 'default') AS gid, COUNT(*)::int AS cnt
     FROM social_activity_registrations
     WHERE activity_id = $1 AND status = 'registered'
     GROUP BY gid`,
    [activityId]
  );
  const map: Record<string, number> = {};
  for (const row of rows) {
    map[String(row.gid)] = row.cnt || 0;
  }
  return map;
}

export async function listRegistrationMembersByGroup(
  activityId: string,
  limitPerGroup = 20
): Promise<
  Record<
    string,
    Array<{
      memberId: string;
      memberName: string;
      avatarColor: string;
      avatarUrl: string;
      groupId: string;
      groupName: string;
      checkedIn: boolean;
    }>
  >
> {
  await ensureSocialRegistrationColumns();
  const { rows } = await query(
    `SELECT r.*,
            m.profile AS member_profile,
            m.match AS member_match,
            m.values AS member_values,
            m.meta AS member_meta
     FROM social_activity_registrations r
     LEFT JOIN members m ON m.member_id = r.member_id
     WHERE r.activity_id = $1 AND r.status = 'registered'
     ORDER BY r.registered_at ASC`,
    [activityId]
  );
  const map: Record<
    string,
    Array<{
      memberId: string;
      memberName: string;
      avatarColor: string;
      avatarUrl: string;
      groupId: string;
      groupName: string;
      checkedIn: boolean;
    }>
  > = {};
  const cap = Math.min(30, Math.max(1, limitPerGroup));
  for (const row of rows) {
    const reg = mapSocialRegistrationRow(row as Record<string, unknown>)!;
    const profile = (row as Record<string, unknown>).member_profile as Record<string, unknown> || {};
    const match = (row as Record<string, unknown>).member_match as Record<string, unknown> || {};
    const values = (row as Record<string, unknown>).member_values as Record<string, unknown> || {};
    const meta = (row as Record<string, unknown>).member_meta as Record<string, unknown> || {};
    const gid = String(reg.groupId || "").trim() || "default";
    if (!map[gid]) map[gid] = [];
    if (map[gid].length >= cap) continue;
    const avatarColor = String(
      match.customColor ||
        values.customColor ||
        profile.customColor ||
        profile.themeColor ||
        ""
    ).trim();
    const displayName =
      String(reg.memberName || "").trim() ||
      String(profile.name || profile.nickname || profile.realName || "").trim() ||
      "煤球会员";
    map[gid].push({
      memberId: String(reg.memberId || ""),
      memberName: displayName,
      avatarColor,
      avatarUrl: pickMemberAvatarUrl(meta, profile, values),
      groupId: gid,
      groupName: String(reg.groupName || ""),
      checkedIn: !!reg.checkedInAt,
    });
  }
  return map;
}

export function generateMemberId(): string {
  const date = new Date();
  const ymd = [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("");
  const rand = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `MQ${ymd}${rand}`;
}

export function generateToken(): string {
  return crypto.randomBytes(16).toString("hex");
}

export async function getMemberConfig() {
  const { rows } = await query<{
    membership_days: number;
    default_tier: string;
    registration_enabled: boolean;
  }>("SELECT * FROM member_config WHERE id = 1");
  const r = rows[0];
  if (!r) {
    return {
      membershipDays: 90,
      defaultTier: "体验会员",
      registrationEnabled: true,
    };
  }
  return {
    membershipDays: Math.min(3650, Math.max(7, parseInt(String(r.membership_days), 10) || 90)),
    defaultTier: String(r.default_tier || "体验会员").slice(0, 32),
    registrationEnabled: r.registration_enabled !== false,
  };
}

export async function findMemberById(memberId: string): Promise<Member | null> {
  const { rows } = await query("SELECT * FROM members WHERE member_id = $1", [memberId]);
  return rows[0] ? rowToMember(rows[0] as Record<string, unknown>) : null;
}

export async function findMemberByPhone(phone: string): Promise<Member | null> {
  const s = String(phone || "").trim();
  if (!/^1\d{10}$/.test(s)) return null;
  const { rows } = await query(
    `SELECT * FROM members WHERE profile->>'phone' = $1 ORDER BY registered_at DESC LIMIT 1`,
    [s]
  );
  return rows[0] ? rowToMember(rows[0] as Record<string, unknown>) : null;
}

export async function upsertMember(member: Member): Promise<void> {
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

export async function getSocialActivity(activityId: string): Promise<SocialActivity | null> {
  const id = String(activityId || "").trim();
  if (!id) return null;
  const { rows } = await query(
    `SELECT a.*,
            (SELECT COUNT(*)::int FROM social_activity_registrations r
             WHERE r.activity_id = a.activity_id AND r.status = 'registered') AS registration_count
     FROM social_activities a
     WHERE a.activity_id = $1`,
    [id]
  );
  return mapSocialActivityRow(rows[0] as Record<string, unknown>);
}

export async function listSocialActivities(opts: {
  status?: string;
  category?: string;
  excludeDraftCancelled?: boolean;
  excludeEnded?: boolean;
  q?: string;
  startAfter?: string;
  startBefore?: string;
  overlapAfter?: string;
  overlapBefore?: string;
  sort?: "soon" | "latest";
  limit?: number;
  offset?: number;
} = {}) {
  await ensureSocialRegistrationColumns();
  const params: unknown[] = [];
  const where: string[] = [];
  const status = opts.status ? String(opts.status) : "";
  if (status === "upcoming") {
    where.push(`a.start_at > NOW()`);
    where.push(`a.status NOT IN ('draft', 'cancelled', 'pending_review')`);
  } else if (status === "ongoing") {
    where.push(`a.start_at <= NOW()`);
    where.push(`(a.end_at IS NULL OR a.end_at > NOW())`);
    where.push(`a.status NOT IN ('draft', 'cancelled', 'pending_review')`);
  } else if (status === "ended") {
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
  if (opts.excludeEnded) {
    where.push(`(a.end_at IS NULL OR a.end_at > NOW())`);
  }
  if (opts.q) {
    params.push(`%${String(opts.q).trim()}%`);
    where.push(
      `(a.title ILIKE $${params.length} OR a.location ILIKE $${params.length} OR a.creator_name ILIKE $${params.length})`
    );
  }
  if (opts.startAfter) {
    params.push(opts.startAfter);
    where.push(`a.start_at >= $${params.length}`);
  }
  if (opts.startBefore) {
    params.push(opts.startBefore);
    where.push(`a.start_at < $${params.length}`);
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
    opts.sort === "latest" ? "a.created_at DESC" : "a.start_at ASC";
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const limit = Math.min(100, Math.max(1, parseInt(String(opts.limit), 10) || 50));
  const offset = Math.max(0, parseInt(String(opts.offset), 10) || 0);
  params.push(limit, offset);
  const { rows } = await query(
    `SELECT a.*,
            (SELECT COUNT(*)::int FROM social_activity_registrations r
             WHERE r.activity_id = a.activity_id AND r.status = 'registered') AS registration_count
     FROM social_activities a
     ${whereSql}
     ORDER BY ${orderBy}
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  const countParams = params.slice(0, -2);
  const { rows: countRows } = await query<{ total: number }>(
    `SELECT COUNT(*)::int AS total FROM social_activities a ${whereSql}`,
    countParams
  );
  return {
    activities: rows.map((r) => mapSocialActivityRow(r as Record<string, unknown>)!),
    total: countRows[0]?.total || 0,
  };
}

export async function insertSocialActivity(activity: Record<string, unknown>): Promise<SocialActivity | null> {
  await query(
    `INSERT INTO social_activities
      (activity_id, title, description, location, category, cover_image, cover_mime,
       start_at, end_at, max_participants,
       status, creator_member_id, creator_name, creator_phone, contact_info,
       registration_groups, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16::jsonb, NOW(), NOW())`,
    [
      activity.activity_id,
      activity.title,
      activity.description || "",
      activity.location || "",
      activity.category || "饭搭子",
      activity.cover_image || "",
      activity.cover_mime || "",
      activity.start_at,
      activity.end_at || null,
      activity.max_participants || 0,
      activity.status || "upcoming",
      activity.creator_member_id || null,
      activity.creator_name || "",
      activity.creator_phone || "",
      activity.contact_info || "",
      JSON.stringify(activity.registration_groups || []),
    ]
  );
  return getSocialActivity(String(activity.activity_id));
}

export async function updateSocialActivity(
  activityId: string,
  patch: Record<string, unknown>
): Promise<SocialActivity | null> {
  const fields: string[] = [];
  const params: unknown[] = [];
  const map: Record<string, string> = {
    title: "title",
    description: "description",
    location: "location",
    category: "category",
    cover_image: "cover_image",
    cover_mime: "cover_mime",
    start_at: "start_at",
    end_at: "end_at",
    max_participants: "max_participants",
    status: "status",
    creator_member_id: "creator_member_id",
    creator_name: "creator_name",
    creator_phone: "creator_phone",
    contact_info: "contact_info",
    registration_groups: "registration_groups",
  };
  for (const [key, col] of Object.entries(map)) {
    if (patch[key] !== undefined) {
      const value =
        key === "registration_groups"
          ? JSON.stringify(patch[key] || [])
          : patch[key];
      params.push(value);
      fields.push(`${col} = $${params.length}${key === "registration_groups" ? "::jsonb" : ""}`);
    }
  }
  if (!fields.length) return getSocialActivity(activityId);
  params.push(activityId);
  await query(
    `UPDATE social_activities SET ${fields.join(", ")}, updated_at = NOW()
     WHERE activity_id = $${params.length}`,
    params
  );
  return getSocialActivity(activityId);
}

export async function deleteSocialActivity(activityId: string): Promise<boolean> {
  await query(`DELETE FROM social_activity_registrations WHERE activity_id = $1`, [activityId]);
  await query(`DELETE FROM social_activity_feed WHERE activity_id = $1`, [activityId]);
  await query(`DELETE FROM social_activity_album WHERE activity_id = $1`, [activityId]);
  await query(`DELETE FROM social_activity_images WHERE activity_id = $1`, [activityId]);
  const result = await query(`DELETE FROM social_activities WHERE activity_id = $1`, [activityId]);
  return (result.rowCount ?? 0) > 0;
}

export async function upsertSocialActivityRegistration(entry: {
  activity_id: string;
  member_id?: string | null;
  member_name?: string;
  member_phone: string;
  note?: string;
  group_id?: string;
  group_name?: string;
}): Promise<SocialRegistration | null> {
  await ensureSocialRegistrationColumns();
  const { rows } = await query(
    `INSERT INTO social_activity_registrations
      (activity_id, member_id, member_name, member_phone, note, group_id, group_name, status, registered_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'registered', NOW())
     ON CONFLICT (activity_id, member_phone)
     DO UPDATE SET
       member_id = EXCLUDED.member_id,
       member_name = EXCLUDED.member_name,
       note = EXCLUDED.note,
       group_id = EXCLUDED.group_id,
       group_name = EXCLUDED.group_name,
       status = 'registered',
       registered_at = NOW()
     RETURNING *`,
    [
      entry.activity_id,
      entry.member_id || null,
      entry.member_name || "",
      entry.member_phone,
      entry.note || "",
      entry.group_id || "",
      entry.group_name || "",
    ]
  );
  return mapSocialRegistrationRow(rows[0] as Record<string, unknown>);
}

export async function cancelSocialActivityRegistrationByMemberId(
  activityId: string,
  memberId: string
): Promise<SocialRegistration | null> {
  const id = String(memberId || "").trim();
  if (!id) return null;
  const { rows } = await query(
    `UPDATE social_activity_registrations
     SET status = 'cancelled'
     WHERE activity_id = $1 AND member_id = $2 AND status = 'registered'
     RETURNING *`,
    [activityId, id]
  );
  return mapSocialRegistrationRow(rows[0] as Record<string, unknown>);
}

export async function listRegistrationPreviewsByActivityIds(
  activityIds: string[],
  limitPerActivity = 3
) {
  const ids = (activityIds || []).filter(Boolean);
  if (!ids.length) return new Map<string, ReturnType<typeof mapRegistrationPreviewRow>[]>();

  await ensureSocialRegistrationColumns();
  const cap = Math.min(5, Math.max(1, limitPerActivity));
  const { rows } = await query(
    `SELECT * FROM (
       SELECT r.*,
              m.profile AS member_profile,
              m.match AS member_match,
              m.values AS member_values,
              m.meta AS member_meta,
              ROW_NUMBER() OVER (
                PARTITION BY r.activity_id
                ORDER BY r.registered_at ASC
              ) AS preview_rank
       FROM social_activity_registrations r
       LEFT JOIN members m ON m.member_id = r.member_id
       WHERE r.activity_id = ANY($1::text[]) AND r.status = 'registered'
     ) ranked
     WHERE preview_rank <= $2
     ORDER BY activity_id, preview_rank`,
    [ids, cap]
  );

  const map = new Map<string, ReturnType<typeof mapRegistrationPreviewRow>[]>();
  for (const row of rows) {
    const activityId = String((row as Record<string, unknown>).activity_id || "");
    if (!activityId) continue;
    const item = mapRegistrationPreviewRow(row as Record<string, unknown>);
    if (!map.has(activityId)) map.set(activityId, []);
    map.get(activityId)!.push(item);
  }
  return map;
}

function mapRegistrationPreviewRow(row: Record<string, unknown>) {
  const reg = mapSocialRegistrationRow(row)!;
  const profile = (row.member_profile as Record<string, unknown>) || {};
  const match = (row.member_match as Record<string, unknown>) || {};
  const values = (row.member_values as Record<string, unknown>) || {};
  const meta = (row.member_meta as Record<string, unknown>) || {};
  const avatarColor = String(
    match.customColor ||
      values.customColor ||
      profile.customColor ||
      profile.themeColor ||
      ""
  ).trim();
  const displayName =
    String(reg.memberName || "").trim() ||
    String(profile.name || profile.nickname || profile.realName || "").trim() ||
    "煤球会员";
  return {
    memberId: reg.memberId,
    memberName: displayName,
    avatarColor,
    avatarUrl: pickMemberAvatarUrl(meta, profile, values),
  };
}

export async function listActivityRegistrations(activityId: string) {
  await ensureSocialRegistrationColumns();
  const { rows } = await query(
    `SELECT r.*,
            m.profile AS member_profile,
            m.match AS member_match,
            m.values AS member_values,
            m.meta AS member_meta
     FROM social_activity_registrations r
     LEFT JOIN members m ON m.member_id = r.member_id
     WHERE r.activity_id = $1 AND r.status = 'registered'
     ORDER BY r.checked_in_at DESC NULLS LAST, r.registered_at ASC`,
    [activityId]
  );
  return rows.map((row) => {
    const reg = mapSocialRegistrationRow(row as Record<string, unknown>)!;
    const profile = (row.member_profile as Record<string, unknown>) || {};
    const match = (row.member_match as Record<string, unknown>) || {};
    const values = (row.member_values as Record<string, unknown>) || {};
    const meta = (row.member_meta as Record<string, unknown>) || {};
    const avatarColor = String(
      match.customColor ||
        values.customColor ||
        profile.customColor ||
        profile.themeColor ||
        ""
    ).trim();
    const displayName =
      String(reg.memberName || "").trim() ||
      String(profile.name || profile.nickname || profile.realName || "").trim() ||
      "煤球会员";
    const avatarUrl = pickMemberAvatarUrl(meta, profile, values);
    return {
      ...reg,
      memberName: displayName,
      avatarColor,
      avatarUrl,
    };
  });
}

function pickMemberAvatarUrl(
  meta: Record<string, unknown>,
  profile: Record<string, unknown>,
  values: Record<string, unknown>
): string {
  const candidates: unknown[] = [
    profile.avatarUrl,
    profile.avatar_url,
    profile.photoUrl,
    values.avatarUrl,
    meta.avatarUrl,
  ];
  const photoLists = [meta.photos, profile.photos, values.photos];
  for (const list of photoLists) {
    if (!Array.isArray(list) || !list.length) continue;
    const first = list[0];
    if (typeof first === "string" && first.trim()) {
      candidates.unshift(first.trim());
      break;
    }
    if (first && typeof first === "object") {
      const url = String((first as Record<string, unknown>).url || "").trim();
      if (url) {
        candidates.unshift(url);
        break;
      }
    }
  }
  for (const item of candidates) {
    const url = String(item || "").trim();
    if (url) return url;
  }
  return "";
}

export async function getActivityRegistrationForMember(
  activityId: string,
  memberId: string,
  memberPhone: string
) {
  await ensureSocialRegistrationColumns();
  const id = String(memberId || "").trim();
  const phone = String(memberPhone || "").trim();
  let row;
  if (id) {
    const res = await query(
      `SELECT * FROM social_activity_registrations
       WHERE activity_id = $1 AND member_id = $2 AND status = 'registered'`,
      [activityId, id]
    );
    row = res.rows[0];
  }
  if (!row && phone) {
    const res = await query(
      `SELECT * FROM social_activity_registrations
       WHERE activity_id = $1 AND member_phone = $2 AND status = 'registered'`,
      [activityId, phone]
    );
    row = res.rows[0];
  }
  return mapSocialRegistrationRow(row as Record<string, unknown> | undefined);
}

export async function confirmActivityCheckIn(
  activityId: string,
  memberId: string,
  memberPhone: string
): Promise<SocialRegistration | null> {
  await ensureSocialRegistrationColumns();
  const reg = await getActivityRegistrationForMember(activityId, memberId, memberPhone);
  if (!reg) return null;
  const { rows } = await query(
    `UPDATE social_activity_registrations
     SET checked_in_at = COALESCE(checked_in_at, NOW())
     WHERE id = $1
     RETURNING *`,
    [reg.id]
  );
  return mapSocialRegistrationRow(rows[0] as Record<string, unknown>);
}

export async function cancelSocialActivityRegistration(
  activityId: string,
  memberPhone: string
): Promise<SocialRegistration | null> {
  const { rows } = await query(
    `UPDATE social_activity_registrations
     SET status = 'cancelled'
     WHERE activity_id = $1 AND member_phone = $2 AND status = 'registered'
     RETURNING *`,
    [activityId, memberPhone]
  );
  return mapSocialRegistrationRow(rows[0] as Record<string, unknown>);
}

function mapJoinedRegistrationRow(row: Record<string, unknown>) {
  const reg = mapSocialRegistrationRow(row)!;
  return {
    ...reg,
    activityTitle: row.title,
    activityStartAt: row.start_at,
    activityEndAt: row.end_at || null,
    activityLocation: row.location || "",
    activityCategory: row.category || "",
    activityDescription: row.description || "",
    activityCoverImage: row.cover_image || "",
    activityMaxParticipants: row.max_participants || 0,
    activityStatus: row.activity_status,
    registrationCount: row.registration_count || 0,
    creatorMemberId: row.creator_member_id ? String(row.creator_member_id) : "",
    creatorName: row.creator_name ? String(row.creator_name) : "",
    creatorPhone: row.creator_phone ? String(row.creator_phone) : "",
  };
}

export async function listSocialActivityRegistrationsByMemberId(memberId: string) {
  await ensureSocialRegistrationColumns();
  const id = String(memberId || "").trim();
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
            a.creator_member_id,
            a.creator_name,
            a.creator_phone,
            (SELECT COUNT(*)::int FROM social_activity_registrations r2
             WHERE r2.activity_id = a.activity_id AND r2.status = 'registered') AS registration_count
     FROM social_activity_registrations r
     JOIN social_activities a ON a.activity_id = r.activity_id
     WHERE r.member_id = $1 AND r.status = 'registered'
     ORDER BY a.start_at DESC`,
    [id]
  );
  return rows.map((row) => mapJoinedRegistrationRow(row as Record<string, unknown>));
}

export async function listSocialActivityRegistrationsByPhone(phone: string) {
  await ensureSocialRegistrationColumns();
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
            a.creator_member_id,
            a.creator_name,
            a.creator_phone,
            (SELECT COUNT(*)::int FROM social_activity_registrations r2
             WHERE r2.activity_id = a.activity_id AND r2.status = 'registered') AS registration_count
     FROM social_activity_registrations r
     JOIN social_activities a ON a.activity_id = r.activity_id
     WHERE r.member_phone = $1 AND r.status = 'registered'
     ORDER BY a.start_at DESC`,
    [phone]
  );
  return rows.map((row) => mapJoinedRegistrationRow(row as Record<string, unknown>));
}

export async function listSocialActivitiesByCreatorMemberId(memberId: string) {
  const id = String(memberId || "").trim();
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
  return rows.map((r) => mapSocialActivityRow(r as Record<string, unknown>)!);
}

export async function listSocialActivitiesByCreatorPhone(phone: string) {
  const { rows } = await query(
    `SELECT a.*,
            (SELECT COUNT(*)::int FROM social_activity_registrations r
             WHERE r.activity_id = a.activity_id AND r.status = 'registered') AS registration_count
     FROM social_activities a
     WHERE a.creator_phone = $1
     ORDER BY a.start_at DESC`,
    [phone]
  );
  return rows.map((r) => mapSocialActivityRow(r as Record<string, unknown>)!);
}

export async function ensureSocialImagesTable(): Promise<void> {
  await query(`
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
  `);
}

function mapSocialActivityImageRow(row: Record<string, unknown>): SocialActivityImage {
  const createdAt = row.created_at;
  return {
    id: parseInt(String(row.id), 10),
    activityId: String(row.activity_id),
    imageIndex: parseInt(String(row.image_index), 10),
    fileName: String(row.file_name || ""),
    mimeType: String(row.mime_type || "image/jpeg"),
    createdAt:
      createdAt instanceof Date ? createdAt.toISOString() : String(createdAt || ""),
  };
}

export async function listSocialActivityImages(activityId: string): Promise<SocialActivityImage[]> {
  await ensureSocialImagesTable();
  const id = String(activityId || "").trim();
  if (!id) return [];
  const { rows } = await query(
    `SELECT * FROM social_activity_images
     WHERE activity_id = $1
     ORDER BY image_index ASC`,
    [id]
  );
  return rows.map((r) => mapSocialActivityImageRow(r as Record<string, unknown>));
}

export async function getSocialActivityImage(
  activityId: string,
  imageIndex: number
): Promise<SocialActivityImage | null> {
  await ensureSocialImagesTable();
  const { rows } = await query(
    `SELECT * FROM social_activity_images
     WHERE activity_id = $1 AND image_index = $2`,
    [activityId, imageIndex]
  );
  return rows[0] ? mapSocialActivityImageRow(rows[0] as Record<string, unknown>) : null;
}

export async function countSocialActivityImages(activityId: string): Promise<number> {
  await ensureSocialImagesTable();
  const { rows } = await query<{ total: number }>(
    `SELECT COUNT(*)::int AS total FROM social_activity_images WHERE activity_id = $1`,
    [activityId]
  );
  return rows[0]?.total || 0;
}

export async function getNextSocialActivityImageIndex(activityId: string): Promise<number> {
  await ensureSocialImagesTable();
  const { rows } = await query<{ next_index: number }>(
    `SELECT COALESCE(MAX(image_index), 0) + 1 AS next_index
     FROM social_activity_images WHERE activity_id = $1`,
    [activityId]
  );
  return rows[0]?.next_index || 1;
}

export async function insertSocialActivityImage(entry: {
  activity_id: string;
  image_index: number;
  file_name: string;
  mime_type: string;
}): Promise<SocialActivityImage | null> {
  await ensureSocialImagesTable();
  const { rows } = await query(
    `INSERT INTO social_activity_images
      (activity_id, image_index, file_name, mime_type, created_at)
     VALUES ($1, $2, $3, $4, NOW())
     RETURNING *`,
    [entry.activity_id, entry.image_index, entry.file_name, entry.mime_type]
  );
  return rows[0] ? mapSocialActivityImageRow(rows[0] as Record<string, unknown>) : null;
}

export async function deleteSocialActivityImage(
  activityId: string,
  imageIndex: number
): Promise<SocialActivityImage | null> {
  await ensureSocialImagesTable();
  const { rows } = await query(
    `DELETE FROM social_activity_images
     WHERE activity_id = $1 AND image_index = $2
     RETURNING *`,
    [activityId, imageIndex]
  );
  return rows[0] ? mapSocialActivityImageRow(rows[0] as Record<string, unknown>) : null;
}

/** 按给定 image_index 顺序重排（indices 为当前库中 index 的新顺序） */
export async function reorderSocialActivityImages(
  activityId: string,
  orderedIndices: number[]
): Promise<void> {
  await ensureSocialImagesTable();
  const id = String(activityId || "").trim();
  if (!id) throw new Error("活动无效");

  const indices = (orderedIndices || [])
    .map((n) => parseInt(String(n), 10))
    .filter((n) => Number.isFinite(n) && n >= 1);
  const existing = await listSocialActivityImages(id);
  if (!indices.length || indices.length !== existing.length) {
    throw new Error("图片顺序无效");
  }
  const existingSet = new Set(existing.map((img) => img.imageIndex));
  for (const idx of indices) {
    if (!existingSet.has(idx)) throw new Error("图片顺序无效");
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

export interface SocialActivityFeedItem {
  id: number;
  activityId: string;
  memberId: string | null;
  memberName: string;
  memberPhone: string;
  content: string;
  createdAt: string;
}

export interface SocialActivityAlbumItem {
  id: number;
  activityId: string;
  memberId: string | null;
  memberName: string;
  memberPhone: string;
  fileName: string;
  mimeType: string;
  caption: string;
  createdAt: string;
}

export async function ensureSocialCommunityTables(): Promise<void> {
  await query(`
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
  `);
}

function mapFeedRow(row: Record<string, unknown>): SocialActivityFeedItem {
  const createdAt = row.created_at;
  return {
    id: parseInt(String(row.id), 10),
    activityId: String(row.activity_id),
    memberId: row.member_id ? String(row.member_id) : null,
    memberName: String(row.member_name || ""),
    memberPhone: String(row.member_phone || ""),
    content: String(row.content || ""),
    createdAt:
      createdAt instanceof Date ? createdAt.toISOString() : String(createdAt || ""),
  };
}

function mapAlbumRow(row: Record<string, unknown>): SocialActivityAlbumItem {
  const createdAt = row.created_at;
  return {
    id: parseInt(String(row.id), 10),
    activityId: String(row.activity_id),
    memberId: row.member_id ? String(row.member_id) : null,
    memberName: String(row.member_name || ""),
    memberPhone: String(row.member_phone || ""),
    fileName: String(row.file_name || ""),
    mimeType: String(row.mime_type || "image/jpeg"),
    caption: String(row.caption || ""),
    createdAt:
      createdAt instanceof Date ? createdAt.toISOString() : String(createdAt || ""),
  };
}

export async function listSocialActivityFeed(activityId: string, limit = 50): Promise<SocialActivityFeedItem[]> {
  await ensureSocialCommunityTables();
  const id = String(activityId || "").trim();
  if (!id) return [];
  const { rows } = await query(
    `SELECT * FROM social_activity_feed
     WHERE activity_id = $1
     ORDER BY created_at DESC
     LIMIT $2`,
    [id, Math.min(Math.max(limit, 1), 100)]
  );
  return rows.map((r) => mapFeedRow(r as Record<string, unknown>));
}

export async function insertSocialActivityFeed(entry: {
  activity_id: string;
  member_id?: string | null;
  member_name: string;
  member_phone: string;
  content: string;
}): Promise<SocialActivityFeedItem | null> {
  await ensureSocialCommunityTables();
  const { rows } = await query(
    `INSERT INTO social_activity_feed
      (activity_id, member_id, member_name, member_phone, content, created_at)
     VALUES ($1, $2, $3, $4, $5, NOW())
     RETURNING *`,
    [
      entry.activity_id,
      entry.member_id || null,
      entry.member_name,
      entry.member_phone,
      entry.content,
    ]
  );
  return rows[0] ? mapFeedRow(rows[0] as Record<string, unknown>) : null;
}

export async function deleteSocialActivityFeed(
  activityId: string,
  feedId: number
): Promise<SocialActivityFeedItem | null> {
  await ensureSocialCommunityTables();
  const { rows } = await query(
    `DELETE FROM social_activity_feed
     WHERE activity_id = $1 AND id = $2
     RETURNING *`,
    [activityId, feedId]
  );
  return rows[0] ? mapFeedRow(rows[0] as Record<string, unknown>) : null;
}

export async function getSocialActivityFeedItem(
  activityId: string,
  feedId: number
): Promise<SocialActivityFeedItem | null> {
  await ensureSocialCommunityTables();
  const { rows } = await query(
    `SELECT * FROM social_activity_feed WHERE activity_id = $1 AND id = $2`,
    [activityId, feedId]
  );
  return rows[0] ? mapFeedRow(rows[0] as Record<string, unknown>) : null;
}

export async function listSocialActivityAlbum(activityId: string, limit = 60): Promise<SocialActivityAlbumItem[]> {
  await ensureSocialCommunityTables();
  const id = String(activityId || "").trim();
  if (!id) return [];
  const { rows } = await query(
    `SELECT * FROM social_activity_album
     WHERE activity_id = $1
     ORDER BY created_at DESC
     LIMIT $2`,
    [id, Math.min(Math.max(limit, 1), 100)]
  );
  return rows.map((r) => mapAlbumRow(r as Record<string, unknown>));
}

export async function countSocialActivityAlbum(activityId: string): Promise<number> {
  await ensureSocialCommunityTables();
  const { rows } = await query<{ total: number }>(
    `SELECT COUNT(*)::int AS total FROM social_activity_album WHERE activity_id = $1`,
    [activityId]
  );
  return rows[0]?.total || 0;
}

export async function insertSocialActivityAlbum(entry: {
  activity_id: string;
  member_id?: string | null;
  member_name: string;
  member_phone: string;
  file_name: string;
  mime_type: string;
  caption?: string;
}): Promise<SocialActivityAlbumItem | null> {
  await ensureSocialCommunityTables();
  const { rows } = await query(
    `INSERT INTO social_activity_album
      (activity_id, member_id, member_name, member_phone, file_name, mime_type, caption, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
     RETURNING *`,
    [
      entry.activity_id,
      entry.member_id || null,
      entry.member_name,
      entry.member_phone,
      entry.file_name,
      entry.mime_type,
      entry.caption || "",
    ]
  );
  return rows[0] ? mapAlbumRow(rows[0] as Record<string, unknown>) : null;
}

export async function deleteSocialActivityAlbum(
  activityId: string,
  albumId: number
): Promise<SocialActivityAlbumItem | null> {
  await ensureSocialCommunityTables();
  const { rows } = await query(
    `DELETE FROM social_activity_album
     WHERE activity_id = $1 AND id = $2
     RETURNING *`,
    [activityId, albumId]
  );
  return rows[0] ? mapAlbumRow(rows[0] as Record<string, unknown>) : null;
}

export async function getSocialActivityAlbumItem(
  activityId: string,
  albumId: number
): Promise<SocialActivityAlbumItem | null> {
  await ensureSocialCommunityTables();
  const { rows } = await query(
    `SELECT * FROM social_activity_album WHERE activity_id = $1 AND id = $2`,
    [activityId, albumId]
  );
  return rows[0] ? mapAlbumRow(rows[0] as Record<string, unknown>) : null;
}

export async function getHostActivityStats(memberId: string, phone: string) {
  const id = String(memberId || "").trim();
  const ph = String(phone || "").trim();
  let activities: SocialActivity[] = [];
  if (id) {
    activities = await listSocialActivitiesByCreatorMemberId(id);
  } else if (ph) {
    activities = await listSocialActivitiesByCreatorPhone(ph);
  }
  const publicActivities = activities.filter((a) => {
    const s = String(a.status || "");
    return s !== "draft" && s !== "cancelled";
  });
  const totalParticipants = publicActivities.reduce(
    (sum, a) => sum + (a.registrationCount || 0),
    0
  );
  return {
    activityCount: publicActivities.length,
    totalParticipants,
    activities: publicActivities,
  };
}
