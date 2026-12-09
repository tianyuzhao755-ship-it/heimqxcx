/**
 * 社交活动主理人白名单（后台授权后可在小程序发起活动）
 */
import { query } from "./db.js";
import * as db from "./memberSocialDb.js";
import type { Member } from "./memberSocialDb.js";

export type ActivityHost = {
  id: number;
  memberId: string | null;
  phone: string;
  displayName: string;
  note: string;
  enabled: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
  activityCount?: number;
};

type HostRow = {
  id: number;
  member_id: string | null;
  phone: string;
  display_name: string;
  note: string;
  enabled: boolean;
  created_at?: unknown;
  updated_at?: unknown;
};

function normalizePhone(raw: unknown): string {
  return String(raw || "")
    .replace(/\s/g, "")
    .replace(/\D/g, "");
}

function memberDisplayName(member: Member | null | undefined): string {
  const profile = (member?.profile || {}) as Record<string, unknown>;
  return (
    String(profile.nickname || profile.name || profile.realName || "").trim() ||
    `会员${String(member?.memberId || "").slice(-4)}`
  );
}

function mapHostRow(row: HostRow | null | undefined): ActivityHost | null {
  if (!row) return null;
  return {
    id: row.id,
    memberId: row.member_id || null,
    phone: row.phone || "",
    displayName: row.display_name || "",
    note: row.note || "",
    enabled: row.enabled !== false,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function ensureHostsTable(): Promise<void> {
  await query(`
    CREATE TABLE IF NOT EXISTS social_activity_hosts (
      id SERIAL PRIMARY KEY,
      member_id TEXT,
      phone TEXT NOT NULL DEFAULT '',
      display_name TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_sah_member
      ON social_activity_hosts (member_id) WHERE member_id IS NOT NULL AND member_id <> '';
    CREATE UNIQUE INDEX IF NOT EXISTS idx_sah_phone
      ON social_activity_hosts (phone) WHERE phone <> '';
    CREATE INDEX IF NOT EXISTS idx_sah_enabled ON social_activity_hosts (enabled);
  `);
}

export async function listHosts(opts: Record<string, unknown> = {}) {
  await ensureHostsTable();
  const q = String(opts.q || "").trim();
  const enabledOnly =
    opts.enabledOnly === true || opts.enabled === "1" || opts.enabled === true;
  const params: unknown[] = [];
  const where: string[] = [];
  if (enabledOnly) where.push("enabled = TRUE");
  if (q) {
    params.push(`%${q}%`);
    const i = params.length;
    where.push(`(
      display_name ILIKE $${i}
      OR phone ILIKE $${i}
      OR COALESCE(member_id, '') ILIKE $${i}
      OR note ILIKE $${i}
    )`);
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const { rows } = await query<HostRow>(
    `SELECT * FROM social_activity_hosts ${whereSql}
     ORDER BY enabled DESC, updated_at DESC, id DESC`,
    params
  );
  const hosts: ActivityHost[] = [];
  for (const row of rows) {
    const host = mapHostRow(row)!;
    const stats = await db.getHostActivityStats(host.memberId || "", host.phone || "");
    hosts.push({ ...host, activityCount: stats.activityCount || 0 });
  }
  return { hosts, total: hosts.length };
}

export async function findEnabledHost({
  memberId,
  phone,
}: {
  memberId?: unknown;
  phone?: unknown;
} = {}): Promise<ActivityHost | null> {
  await ensureHostsTable();
  const mid = String(memberId || "").trim();
  const ph = normalizePhone(phone);
  if (mid) {
    const { rows } = await query<HostRow>(
      `SELECT * FROM social_activity_hosts
       WHERE enabled = TRUE AND member_id = $1
       LIMIT 1`,
      [mid]
    );
    if (rows[0]) return mapHostRow(rows[0]);
  }
  if (/^1\d{10}$/.test(ph)) {
    const { rows } = await query<HostRow>(
      `SELECT * FROM social_activity_hosts
       WHERE enabled = TRUE AND phone = $1
       LIMIT 1`,
      [ph]
    );
    if (rows[0]) return mapHostRow(rows[0]);
  }
  return null;
}

export async function canCreateActivity({
  memberId,
  phone,
}: {
  memberId?: unknown;
  phone?: unknown;
} = {}) {
  const host = await findEnabledHost({ memberId, phone });
  return {
    canCreate: !!host,
    host,
  };
}

export async function addHost(body: Record<string, unknown> = {}) {
  await ensureHostsTable();
  let memberId = String(body.memberId || body.member_id || "").trim() || null;
  let phone = normalizePhone(body.phone);
  let displayName = String(
    body.displayName || body.display_name || body.name || ""
  ).trim();
  const note = String(body.note || "").trim().slice(0, 200);

  let member: Member | null = null;
  if (memberId) {
    member = await db.findMemberById(memberId);
    if (!member) return { error: "未找到该会员编号" };
  } else if (/^1\d{10}$/.test(phone)) {
    member = await db.findMemberByPhone(phone);
    if (!member) return { error: "未找到该手机号对应的会员，请先完成会员登记" };
  } else {
    return { error: "请填写会员编号或 11 位手机号" };
  }

  memberId = member.memberId;
  const profilePhone = normalizePhone(
    (member.profile as Record<string, unknown> | undefined)?.phone
  );
  phone = profilePhone || phone;
  if (!displayName) displayName = memberDisplayName(member);

  const existing = await query<HostRow>(
    `SELECT * FROM social_activity_hosts
     WHERE member_id = $1 OR ($2 <> '' AND phone = $2)
     LIMIT 1`,
    [memberId, phone]
  );
  if (existing.rows[0]) {
    const { rows } = await query<HostRow>(
      `UPDATE social_activity_hosts
       SET member_id = $2,
           phone = $3,
           display_name = $4,
           note = COALESCE(NULLIF($5, ''), note),
           enabled = TRUE,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [existing.rows[0].id, memberId, phone, displayName, note]
    );
    return { host: mapHostRow(rows[0]), updated: true };
  }

  const { rows } = await query<HostRow>(
    `INSERT INTO social_activity_hosts
      (member_id, phone, display_name, note, enabled, created_at, updated_at)
     VALUES ($1, $2, $3, $4, TRUE, NOW(), NOW())
     RETURNING *`,
    [memberId, phone, displayName, note]
  );
  return { host: mapHostRow(rows[0]), created: true };
}

export async function updateHost(id: unknown, body: Record<string, unknown> = {}) {
  await ensureHostsTable();
  const hostId = parseInt(String(id), 10);
  if (!Number.isFinite(hostId) || hostId <= 0) return { error: "无效主理人 ID" };

  const fields: string[] = [];
  const params: unknown[] = [];
  if (
    body.displayName !== undefined ||
    body.display_name !== undefined ||
    body.name !== undefined
  ) {
    params.push(
      String(body.displayName ?? body.display_name ?? body.name ?? "").trim()
    );
    fields.push(`display_name = $${params.length}`);
  }
  if (body.note !== undefined) {
    params.push(String(body.note || "").trim().slice(0, 200));
    fields.push(`note = $${params.length}`);
  }
  if (body.enabled !== undefined) {
    params.push(!!body.enabled);
    fields.push(`enabled = $${params.length}`);
  }
  if (!fields.length) return { error: "没有可更新的字段" };
  fields.push("updated_at = NOW()");
  params.push(hostId);
  const { rows } = await query<HostRow>(
    `UPDATE social_activity_hosts SET ${fields.join(", ")}
     WHERE id = $${params.length}
     RETURNING *`,
    params
  );
  if (!rows[0]) return { error: "主理人不存在", notFound: true as const };
  return { host: mapHostRow(rows[0]) };
}

export async function removeHost(id: unknown) {
  await ensureHostsTable();
  const hostId = parseInt(String(id), 10);
  if (!Number.isFinite(hostId) || hostId <= 0) return { error: "无效主理人 ID" };
  const result = await query(`DELETE FROM social_activity_hosts WHERE id = $1`, [
    hostId,
  ]);
  if (!result.rowCount) return { error: "主理人不存在", notFound: true as const };
  return { ok: true as const };
}
