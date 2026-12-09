import { query } from "./db.js";
import { getUserByToken } from "./wechatAuth.js";
import type { Member } from "./memberSocialDb.js";

function birthYearToAgeGroup(birthYear: unknown): string {
  const y = parseInt(String(birthYear || ""), 10);
  if (!y || y < 1950) return "95后";
  return `${String(y).slice(-2)}后`;
}

/** 会员登记成功后，同步微信 users 与 coal_app_users（若存在） */
export async function syncUserProfilesFromMemberRegistration(opts: {
  authToken?: string;
  member: Member;
}): Promise<{ userId: number | null }> {
  const profile = (opts.member.profile || {}) as Record<string, unknown>;
  const phone = String(profile.phone || "")
    .replace(/\D/g, "");
  const name = String(profile.name || "").trim();
  const ageGroup = birthYearToAgeGroup(profile.birthYear);
  const memberId = opts.member.memberId;

  let userId: number | null = null;

  if (opts.authToken) {
    const user = await getUserByToken(opts.authToken);
    if (user) {
      await query(
        `UPDATE users SET
          name = COALESCE(NULLIF($1, ''), name),
          phone = COALESCE(NULLIF($2, ''), phone),
          age_group = COALESCE(NULLIF($3, ''), age_group),
          updated_at = NOW()
        WHERE id = $4`,
        [name, phone, ageGroup, user.id]
      );
      userId = Number(user.id);
    }
  }

  if (!userId && phone) {
    const byPhone = await query("SELECT id FROM users WHERE phone = $1 LIMIT 1", [phone]);
    const row = byPhone.rows[0] as { id: number } | undefined;
    if (row) {
      await query(
        `UPDATE users SET
          name = COALESCE(NULLIF($1, ''), name),
          age_group = COALESCE(NULLIF($2, ''), age_group),
          updated_at = NOW()
        WHERE id = $3`,
        [name, ageGroup, row.id]
      );
      userId = row.id;
    }
  }

  if (phone) {
    try {
      const existing = await query("SELECT id FROM coal_app_users WHERE phone = $1 LIMIT 1", [
        phone,
      ]);
      const coalRow = existing.rows[0] as { id: number } | undefined;
      const displayName = name || "嘿！煤球君";
      if (coalRow) {
        await query(
          `UPDATE coal_app_users SET
            name = $1,
            age_group = $2,
            member_id = COALESCE($3, member_id),
            updated_at = NOW()
          WHERE id = $4`,
          [displayName, ageGroup, memberId, coalRow.id]
        );
      } else {
        await query(
          `INSERT INTO coal_app_users (phone, name, age_group, member_id)
           VALUES ($1, $2, $3, $4)`,
          [phone, displayName, ageGroup, memberId]
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/coal_app_users|does not exist/i.test(msg)) {
        console.warn("[memberProfileSync] coal_app_users sync skipped:", msg);
      }
    }
  }

  return { userId };
}
