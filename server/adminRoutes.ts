import { Router, Request, Response, NextFunction } from "express";
import { query } from "./db.js";
import * as socialActivities from "./socialActivitiesService.js";

const router = Router();

const COLOR_LABELS: Record<string, string> = {
  "#D9FF00": "荧光极客",
  "#FF7E67": "蜜桃汽水",
  "#00F5D4": "极光星海",
  "#C77DFF": "薰衣草迷雾",
};

function computeProfileComplete(user: Record<string, unknown>) {
  const fields = [
    user.name,
    user.city,
    user.mbti,
    user.bio,
    user.age_group ?? user.ageGroup,
    user.custom_color ?? user.customColor,
  ];
  const filled = fields.filter((v) => v && String(v).trim()).length;
  return Math.round((filled / fields.length) * 100);
}

function formatAdminUser(row: Record<string, unknown>, stats?: Record<string, unknown>) {
  const customColor = String(row.custom_color || "#D9FF00").toUpperCase();
  return {
    id: row.id,
    name: row.name,
    city: row.city,
    mbti: row.mbti,
    bio: row.bio,
    ageGroup: row.age_group,
    avatarUrl: row.avatar_url,
    customColor,
    themeLabel: COLOR_LABELS[customColor] || "自定义",
    coalLevel: row.coal_level,
    coalXp: row.coal_xp,
    profileComplete: computeProfileComplete(row),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    stats: stats
      ? {
          eventsJoined: Number(stats.events_joined || 0),
          matchesSuccess: Number(stats.matches_success || 0),
          peopleMet:
            Number(stats.events_joined || 0) * 3 + Number(stats.matches_success || 0) * 5,
        }
      : undefined,
  };
}

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization || "";
  const token =
    (typeof header === "string" ? header.replace(/^Bearer\s+/i, "") : "") ||
    (req.headers["x-admin-token"] as string) ||
    "";
  const expected = process.env.ADMIN_TOKEN || "heimeiqiu_admin";
  if (token !== expected) {
    return res.status(401).json({ error: "未授权，请提供有效的管理令牌" });
  }
  next();
}

router.use(requireAdmin);

router.get("/users", async (req: Request, res: Response) => {
  try {
    const q = String(req.query.q || "").trim();
    let sql = `
      SELECT u.*,
        (SELECT COUNT(*) FROM legacy_event_participants ep WHERE ep.user_id = u.id) AS events_joined,
        (SELECT COUNT(*) FROM matches m WHERE m.user_id = u.id AND m.status = 'accepted') AS matches_success
      FROM users u
    `;
    const params: string[] = [];
    if (q) {
      sql += ` WHERE u.name ILIKE $1 OR u.city ILIKE $1 OR u.mbti ILIKE $1 OR CAST(u.id AS TEXT) = $2`;
      params.push(`%${q}%`, q);
    }
    sql += " ORDER BY u.updated_at DESC, u.id ASC";
    const result = await query(sql, params);
    const users = result.rows.map((row) =>
      formatAdminUser(row, {
        events_joined: row.events_joined,
        matches_success: row.matches_success,
      })
    );
    res.json({ total: users.length, users });
  } catch (error) {
    console.error("GET /admin/users error:", error);
    res.status(500).json({ error: "获取客户列表失败" });
  }
});

router.get("/users/:id", async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const userResult = await query("SELECT * FROM users WHERE id = $1", [id]);
    if (userResult.rows.length === 0) {
      return res.status(404).json({ error: "客户不存在" });
    }
    const statsResult = await query(
      `SELECT
        (SELECT COUNT(*) FROM legacy_event_participants WHERE user_id = $1) AS events_joined,
        (SELECT COUNT(*) FROM matches WHERE user_id = $1 AND status = 'accepted') AS matches_success`,
      [id]
    );
    res.json(formatAdminUser(userResult.rows[0], statsResult.rows[0]));
  } catch (error) {
    console.error("GET /admin/users/:id error:", error);
    res.status(500).json({ error: "获取客户详情失败" });
  }
});

router.put("/users/:id", async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const { name, city, mbti, bio, ageGroup, customColor, coalLevel, coalXp } = req.body;
    const result = await query(
      `UPDATE users SET
        name = COALESCE($1, name),
        city = COALESCE($2, city),
        mbti = COALESCE($3, mbti),
        bio = COALESCE($4, bio),
        age_group = COALESCE($5, age_group),
        custom_color = COALESCE($6, custom_color),
        coal_level = COALESCE($7, coal_level),
        coal_xp = COALESCE($8, coal_xp),
        updated_at = NOW()
      WHERE id = $9 RETURNING *`,
      [name, city, mbti, bio, ageGroup, customColor, coalLevel, coalXp, id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "客户不存在" });
    }
    res.json(formatAdminUser(result.rows[0]));
  } catch (error) {
    console.error("PUT /admin/users/:id error:", error);
    res.status(500).json({ error: "更新客户资料失败" });
  }
});

router.post("/users", async (req: Request, res: Response) => {
  try {
    const { name, city, mbti, bio, ageGroup, customColor } = req.body;
    if (!name || !String(name).trim()) {
      return res.status(400).json({ error: "昵称不能为空" });
    }
    const result = await query(
      `INSERT INTO users (name, city, mbti, bio, age_group, custom_color)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [
        String(name).trim(),
        city || "成都",
        mbti || "INFJ",
        bio || "",
        ageGroup || "95后",
        customColor || "#D9FF00",
      ]
    );
    res.status(201).json(formatAdminUser(result.rows[0]));
  } catch (error) {
    console.error("POST /admin/users error:", error);
    res.status(500).json({ error: "创建客户失败" });
  }
});

router.delete("/users/:id", async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (id === 1) {
      return res.status(400).json({ error: "默认演示账号不可删除" });
    }
    const result = await query("DELETE FROM users WHERE id = $1 RETURNING id", [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "客户不存在" });
    }
    res.json({ ok: true, id });
  } catch (error) {
    console.error("DELETE /admin/users/:id error:", error);
    res.status(500).json({ error: "删除客户失败" });
  }
});

router.get("/social-activities/pending", async (_req: Request, res: Response) => {
  try {
    res.json(await socialActivities.listPendingReviewActivities());
  } catch (error) {
    console.error("GET /admin/social-activities/pending error:", error);
    res.status(500).json({ error: "获取待审核活动失败" });
  }
});

router.post("/social-activities/:activityId/approve", async (req: Request, res: Response) => {
  try {
    const result = await socialActivities.approveActivityReview(req.params.activityId, req);
    if ("error" in result) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (error) {
    console.error("POST /admin/social-activities/:id/approve error:", error);
    res.status(500).json({ error: "审核通过失败" });
  }
});

router.post("/social-activities/:activityId/reject", async (req: Request, res: Response) => {
  try {
    const result = await socialActivities.rejectActivityReview(req.params.activityId, req);
    if ("error" in result) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (error) {
    console.error("POST /admin/social-activities/:id/reject error:", error);
    res.status(500).json({ error: "审核拒绝失败" });
  }
});

export default router;
