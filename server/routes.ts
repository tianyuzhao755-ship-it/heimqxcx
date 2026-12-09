import { Router, Request, Response } from "express";
import { query } from "./db.js";
import {
  bindPhoneByToken,
  bindPhoneByWechatCode,
  getAuthStatus,
  getWechatAuthConfig,
  loginWithCode,
} from "./wechatAuth.js";

const router = Router();
const DEFAULT_USER_ID = 1;

function readAuthToken(req: Request): string {
  const headerToken = req.headers["x-auth-token"];
  if (typeof headerToken === "string" && headerToken) return headerToken;
  const auth = req.headers.authorization;
  if (typeof auth === "string" && auth.startsWith("Bearer ")) {
    return auth.slice(7);
  }
  return "";
}

async function checkAdminPin(req: Request): Promise<boolean> {
  const pin = String(req.headers["x-admin-pin"] || req.query.pin || "").trim();
  if (!pin) return false;
  const { rows } = await query<{ admin_pin: string }>(
    "SELECT admin_pin FROM member_config WHERE id = 1"
  );
  const expected = rows[0]?.admin_pin || process.env.ADMIN_PIN || "8888";
  return pin === expected;
}

const MATCH_POOL = [
  {
    name: "微风不燥",
    avatar: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=150&h=150&q=80",
    matchRate: 92,
    ageGroup: "95后",
    mbti: "ENFP",
    city: "成都",
    bio: "慢热但真诚，喜欢静静地玩本，露营听爵士。周末喜欢到户外放空 🏕️",
    commonInterests: ["户外活动", "音乐", "桌游"],
  },
  {
    name: "焦糖布丁",
    avatar: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=150&h=150&q=80",
    matchRate: 88,
    ageGroup: "95后",
    mbti: "INFP",
    city: "成都",
    bio: "平时喜欢抱着吉他唱歌，周末固定露营爱好者！",
    commonInterests: ["户外篝火", "爵士乐", "猫咖撸猫"],
  },
  {
    name: "抹茶大福",
    avatar: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=150&h=150&q=80",
    matchRate: 86,
    ageGroup: "00后",
    mbti: "ISFP",
    city: "成都",
    bio: "轻度社恐患者，但一玩起桌游就超级快乐~",
    commonInterests: ["剧本杀", "桌游", "潮玩手办"],
  },
];

const FRIEND_REPLIES = [
  "太赞了！我们要不这周末一起去那个露营局？正好都在成都呢！",
  "哇，我也觉得！嘿嘿，跟小煤球一样可可爱爱~",
  "好呀好呀！一言为定，等下我们把微信也加上！",
  "真的假的！这也太巧了，我也最讨厌社交废话，喜欢真心贴贴。",
  "哈哈，煤球说我们也很有缘分呢！下次活动一起？",
];

function formatEvent(row: Record<string, unknown>, joined: boolean) {
  return {
    id: String(row.id),
    title: row.title,
    category: row.category,
    date: row.event_date,
    location: row.location,
    distance: row.distance,
    capacity: `${row.current_count}/${row.max_count}`,
    currentCount: row.current_count,
    maxCount: row.max_count,
    image: row.image_url,
    creator: { name: row.creator_name, avatar: row.creator_avatar },
    participants: [],
    joined,
  };
}

function formatMatch(row: Record<string, unknown>) {
  return {
    id: row.id,
    name: row.match_name,
    avatar: row.match_avatar,
    matchRate: row.match_rate,
    ageGroup: row.age_group,
    mbti: row.mbti,
    city: row.city,
    bio: row.bio,
    commonInterests: row.common_interests || [],
    matchType: row.match_type,
    status: row.status,
    createdAt: row.created_at,
  };
}

// --- WeChat Auth ---
router.get("/auth/wechat/config", (_req: Request, res: Response) => {
  res.json(getWechatAuthConfig());
});

router.get("/system/runtime-config", async (req: Request, res: Response) => {
  if (!(await checkAdminPin(req))) {
    return res.status(401).json({ error: "PIN 不正确" });
  }
  const wx = getWechatAuthConfig();
  res.json({
    adminPinConfigured: true,
    wechatAppId: wx.appId,
    wechatReady: wx.wechatReady,
    phoneBindViaWechat: wx.phoneBindViaWechat,
    wechatSecretConfigured: !!String(process.env.WECHAT_APP_SECRET || "").trim(),
    allowManualPhone: wx.allowManualPhone,
  });
});

router.post("/auth/wechat/login", async (req: Request, res: Response) => {
  try {
    const { code } = req.body;
    if (!code) {
      return res.status(400).json({ error: "code is required" });
    }
    const result = await loginWithCode(String(code));
    res.json(result);
  } catch (error) {
    console.error("POST /auth/wechat/login error:", error);
    res.status(500).json({ error: error instanceof Error ? error.message : "微信登录失败" });
  }
});

router.get("/auth/wechat/status", async (req: Request, res: Response) => {
  try {
    const status = await getAuthStatus(readAuthToken(req));
    res.json(status);
  } catch (error) {
    console.error("GET /auth/wechat/status error:", error);
    res.status(500).json({ error: "Failed to fetch auth status" });
  }
});

router.post("/auth/wechat/bind-phone", async (req: Request, res: Response) => {
  try {
    if (process.env.WECHAT_ALLOW_MANUAL_PHONE !== "1") {
      return res.status(403).json({ error: "请使用微信授权绑定手机号" });
    }
    const token = readAuthToken(req);
    const { phone } = req.body;
    if (!token) {
      return res.status(401).json({ error: "未登录" });
    }
    const user = await bindPhoneByToken(token, phone);
    res.json({
      ok: true,
      userId: user.id,
      phone: user.phone,
    });
  } catch (error) {
    console.error("POST /auth/wechat/bind-phone error:", error);
    res.status(400).json({ error: error instanceof Error ? error.message : "绑定失败" });
  }
});

router.post("/auth/wechat/bind-phone-code", async (req: Request, res: Response) => {
  try {
    const token = readAuthToken(req);
    const { code } = req.body;
    if (!token) {
      return res.status(401).json({ error: "未登录" });
    }
    if (!code) {
      return res.status(400).json({ error: "code is required" });
    }
    const user = await bindPhoneByWechatCode(token, String(code));
    res.json({
      ok: true,
      userId: user.id,
      phone: user.phone,
    });
  } catch (error) {
    console.error("POST /auth/wechat/bind-phone-code error:", error);
    res.status(400).json({ error: error instanceof Error ? error.message : "绑定失败" });
  }
});

// --- User ---
router.get("/user", async (_req: Request, res: Response) => {
  try {
    const userResult = await query("SELECT * FROM users WHERE id = $1", [DEFAULT_USER_ID]);
    if (userResult.rows.length === 0) {
      return res.status(404).json({ error: "User not found" });
    }
    const user = userResult.rows[0];

    const statsResult = await query(
      `SELECT
        (SELECT COUNT(*) FROM legacy_event_participants WHERE user_id = $1) AS events_joined,
        (SELECT COUNT(*) FROM matches WHERE user_id = $1 AND status = 'accepted') AS matches_success,
        (SELECT COUNT(*) FROM matches WHERE user_id = $1) AS matches_total`,
      [DEFAULT_USER_ID]
    );
    const stats = statsResult.rows[0];

    res.json({
      id: user.id,
      name: user.name,
      city: user.city,
      mbti: user.mbti,
      bio: user.bio,
      ageGroup: user.age_group,
      avatarUrl: user.avatar_url,
      customColor: user.custom_color,
      coalLevel: user.coal_level,
      coalXp: user.coal_xp,
      stats: {
        eventsJoined: Number(stats.events_joined),
        matchesSuccess: Number(stats.matches_success),
        peopleMet: Number(stats.events_joined) * 3 + Number(stats.matches_success) * 5,
      },
    });
  } catch (error) {
    console.error("GET /user error:", error);
    res.status(500).json({ error: "Failed to fetch user" });
  }
});

router.put("/user", async (req: Request, res: Response) => {
  try {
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
      [name, city, mbti, bio, ageGroup, customColor, coalLevel, coalXp, DEFAULT_USER_ID]
    );
    const user = result.rows[0];
    res.json({
      id: user.id,
      name: user.name,
      city: user.city,
      mbti: user.mbti,
      bio: user.bio,
      ageGroup: user.age_group,
      customColor: user.custom_color,
      coalLevel: user.coal_level,
      coalXp: user.coal_xp,
    });
  } catch (error) {
    console.error("PUT /user error:", error);
    res.status(500).json({ error: "Failed to update user" });
  }
});

// --- Events ---
router.get("/events", async (_req: Request, res: Response) => {
  try {
    const eventsResult = await query("SELECT * FROM legacy_events ORDER BY created_at DESC");
    const joinedResult = await query(
      "SELECT event_id FROM legacy_event_participants WHERE user_id = $1",
      [DEFAULT_USER_ID]
    );
    const joinedIds = new Set(joinedResult.rows.map((r) => r.event_id));
    res.json(eventsResult.rows.map((row) => formatEvent(row, joinedIds.has(row.id))));
  } catch (error) {
    console.error("GET /events error:", error);
    res.status(500).json({ error: "Failed to fetch events" });
  }
});

router.post("/events", async (req: Request, res: Response) => {
  try {
    const { title, category, date, location, maxCount, image } = req.body;
    if (!title || !category) {
      return res.status(400).json({ error: "Title and category are required" });
    }

    const userResult = await query("SELECT name FROM users WHERE id = $1", [DEFAULT_USER_ID]);
    const userName = userResult.rows[0]?.name || "嘿煤球君";

    const imageMap: Record<string, string> = {
      户外: "https://images.unsplash.com/photo-1478131143081-5f537f947934?auto=format&fit=crop&w=800&q=80",
      桌游: "https://images.unsplash.com/photo-1611195974226-ef8750a8c090?auto=format&fit=crop&w=800&q=80",
      音乐: "https://images.unsplash.com/photo-1415201364774-f6d0ffd5f081?auto=format&fit=crop&w=800&q=80",
      展览: "https://images.unsplash.com/photo-1460661414717-efaf8727591e?auto=format&fit=crop&w=800&q=80",
    };

    const result = await query(
      `INSERT INTO legacy_events (title, category, event_date, location, distance, max_count, current_count, image_url, creator_name, creator_avatar)
       VALUES ($1, $2, $3, $4, '1.2km', $5, 1, $6, $7, $8) RETURNING *`,
      [
        title,
        category,
        date || "待定",
        location || "成都",
        maxCount || 10,
        image || imageMap[category] || imageMap["户外"],
        userName,
        "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=150&h=150&q=80",
      ]
    );

    await query(
      "INSERT INTO legacy_event_participants (event_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
      [result.rows[0].id, DEFAULT_USER_ID]
    );

    res.status(201).json(formatEvent(result.rows[0], true));
  } catch (error) {
    console.error("POST /events error:", error);
    res.status(500).json({ error: "Failed to create event" });
  }
});

router.post("/events/:id/join", async (req: Request, res: Response) => {
  try {
    const eventId = parseInt(req.params.id, 10);
    const eventResult = await query("SELECT * FROM legacy_events WHERE id = $1", [eventId]);
    if (eventResult.rows.length === 0) {
      return res.status(404).json({ error: "Event not found" });
    }
    const event = eventResult.rows[0];
    if (event.current_count >= event.max_count) {
      return res.status(400).json({ error: "Event is full" });
    }

    await query(
      "INSERT INTO legacy_event_participants (event_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
      [eventId, DEFAULT_USER_ID]
    );
    await query("UPDATE legacy_events SET current_count = current_count + 1 WHERE id = $1 AND current_count < max_count", [eventId]);

    const updated = await query("SELECT * FROM legacy_events WHERE id = $1", [eventId]);
    res.json(formatEvent(updated.rows[0], true));
  } catch (error) {
    console.error("POST /events/:id/join error:", error);
    res.status(500).json({ error: "Failed to join event" });
  }
});

router.post("/events/:id/leave", async (req: Request, res: Response) => {
  try {
    const eventId = parseInt(req.params.id, 10);
    const deleteResult = await query(
      "DELETE FROM legacy_event_participants WHERE event_id = $1 AND user_id = $2 RETURNING event_id",
      [eventId, DEFAULT_USER_ID]
    );
    if (deleteResult.rowCount === 0) {
      return res.status(400).json({ error: "Not joined" });
    }
    await query("UPDATE legacy_events SET current_count = GREATEST(current_count - 1, 0) WHERE id = $1", [eventId]);

    const updated = await query("SELECT * FROM legacy_events WHERE id = $1", [eventId]);
    res.json(formatEvent(updated.rows[0], false));
  } catch (error) {
    console.error("POST /events/:id/leave error:", error);
    res.status(500).json({ error: "Failed to leave event" });
  }
});

// --- Matches ---
router.get("/matches", async (_req: Request, res: Response) => {
  try {
    const result = await query(
      "SELECT * FROM matches WHERE user_id = $1 ORDER BY created_at DESC",
      [DEFAULT_USER_ID]
    );
    res.json(result.rows.map(formatMatch));
  } catch (error) {
    console.error("GET /matches error:", error);
    res.status(500).json({ error: "Failed to fetch matches" });
  }
});

router.get("/matches/tuesday", async (_req: Request, res: Response) => {
  try {
    const result = await query(
      `SELECT * FROM matches WHERE user_id = $1 AND match_type = 'tuesday'
       ORDER BY created_at DESC LIMIT 1`,
      [DEFAULT_USER_ID]
    );
    if (result.rows.length === 0) {
      return res.json(null);
    }
    res.json(formatMatch(result.rows[0]));
  } catch (error) {
    console.error("GET /matches/tuesday error:", error);
    res.status(500).json({ error: "Failed to fetch tuesday match" });
  }
});

router.post("/matches/tuesday", async (_req: Request, res: Response) => {
  try {
    const existing = await query(
      `SELECT * FROM matches WHERE user_id = $1 AND match_type = 'tuesday' AND status = 'pending'
       ORDER BY created_at DESC LIMIT 1`,
      [DEFAULT_USER_ID]
    );
    if (existing.rows.length > 0) {
      return res.json(formatMatch(existing.rows[0]));
    }

    const profile = MATCH_POOL[0];
    const result = await query(
      `INSERT INTO matches (user_id, match_name, match_avatar, match_rate, age_group, mbti, city, bio, common_interests, match_type, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'tuesday', 'pending') RETURNING *`,
      [
        DEFAULT_USER_ID,
        profile.name,
        profile.avatar,
        profile.matchRate,
        profile.ageGroup,
        profile.mbti,
        profile.city,
        profile.bio,
        profile.commonInterests,
      ]
    );

    await query(
      `INSERT INTO friend_messages (match_id, role, content) VALUES
       ($1, 'friend', '嘿！看到匹配结果了，我们也太有默契了吧！'),
       ($1, 'friend', '你也喜欢玩桌游和周末露营吗？')`,
      [result.rows[0].id]
    );

    res.status(201).json(formatMatch(result.rows[0]));
  } catch (error) {
    console.error("POST /matches/tuesday error:", error);
    res.status(500).json({ error: "Failed to create tuesday match" });
  }
});

router.post("/matches/random", async (_req: Request, res: Response) => {
  try {
    const profile = MATCH_POOL[Math.floor(Math.random() * MATCH_POOL.length)];
    const matchRate = Math.floor(Math.random() * 15) + 80;

    const result = await query(
      `INSERT INTO matches (user_id, match_name, match_avatar, match_rate, age_group, mbti, city, bio, common_interests, match_type, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'random', 'pending') RETURNING *`,
      [
        DEFAULT_USER_ID,
        profile.name,
        profile.avatar,
        matchRate,
        profile.ageGroup,
        profile.mbti,
        profile.city,
        profile.bio,
        profile.commonInterests,
      ]
    );

    res.status(201).json(formatMatch(result.rows[0]));
  } catch (error) {
    console.error("POST /matches/random error:", error);
    res.status(500).json({ error: "Failed to create random match" });
  }
});

router.put("/matches/:id/status", async (req: Request, res: Response) => {
  try {
    const matchId = parseInt(req.params.id, 10);
    const { status } = req.body;
    if (!["accepted", "rejected", "pending"].includes(status)) {
      return res.status(400).json({ error: "Invalid status" });
    }

    const result = await query(
      "UPDATE matches SET status = $1 WHERE id = $2 AND user_id = $3 RETURNING *",
      [status, matchId, DEFAULT_USER_ID]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Match not found" });
    }
    res.json(formatMatch(result.rows[0]));
  } catch (error) {
    console.error("PUT /matches/:id/status error:", error);
    res.status(500).json({ error: "Failed to update match status" });
  }
});

// --- Friend Chat ---
router.get("/matches/:id/messages", async (req: Request, res: Response) => {
  try {
    const matchId = parseInt(req.params.id, 10);
    const result = await query(
      "SELECT id, role, content, created_at FROM friend_messages WHERE match_id = $1 ORDER BY created_at ASC",
      [matchId]
    );
    res.json(
      result.rows.map((row) => ({
        id: String(row.id),
        role: row.role,
        content: row.content,
        timestamp: new Date(row.created_at).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" }),
      }))
    );
  } catch (error) {
    console.error("GET /matches/:id/messages error:", error);
    res.status(500).json({ error: "Failed to fetch messages" });
  }
});

router.post("/matches/:id/messages", async (req: Request, res: Response) => {
  try {
    const matchId = parseInt(req.params.id, 10);
    const { content } = req.body;
    if (!content) {
      return res.status(400).json({ error: "Content is required" });
    }

    const userMsg = await query(
      "INSERT INTO friend_messages (match_id, role, content) VALUES ($1, 'user', $2) RETURNING *",
      [matchId, content]
    );

    const reply = FRIEND_REPLIES[Math.floor(Math.random() * FRIEND_REPLIES.length)];
    const friendMsg = await query(
      "INSERT INTO friend_messages (match_id, role, content) VALUES ($1, 'friend', $2) RETURNING *",
      [matchId, reply]
    );

    res.status(201).json({
      userMessage: {
        id: String(userMsg.rows[0].id),
        role: "user",
        content: userMsg.rows[0].content,
        timestamp: new Date(userMsg.rows[0].created_at).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" }),
      },
      friendMessage: {
        id: String(friendMsg.rows[0].id),
        role: "friend",
        content: friendMsg.rows[0].content,
        timestamp: new Date(friendMsg.rows[0].created_at).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" }),
      },
    });
  } catch (error) {
    console.error("POST /matches/:id/messages error:", error);
    res.status(500).json({ error: "Failed to send message" });
  }
});

// --- Feed (Coal Ball feeding game) ---
router.post("/feed", async (req: Request, res: Response) => {
  try {
    const { message } = req.body;
    if (!message) {
      return res.status(400).json({ error: "Message is required" });
    }

    const xpGained = 10;
    await query(
      "INSERT INTO feed_records (user_id, message, xp_gained) VALUES ($1, $2, $3)",
      [DEFAULT_USER_ID, message, xpGained]
    );

    const userResult = await query("SELECT coal_level, coal_xp FROM users WHERE id = $1", [DEFAULT_USER_ID]);
    let { coal_level: coalLevel, coal_xp: coalXp } = userResult.rows[0];
    coalXp += xpGained;
    if (coalXp >= 100) {
      coalXp -= 100;
      coalLevel += 1;
    }

    await query(
      "UPDATE users SET coal_level = $1, coal_xp = $2, updated_at = NOW() WHERE id = $3",
      [coalLevel, coalXp, DEFAULT_USER_ID]
    );

    const feedResponses = [
      "唔唔~ 煤球开心地滚了一圈，把你投喂的心情全部吸收啦！嘿嘿~ 🖤",
      "（小煤球吧唧吧唧）好好吃！这是今天最暖的一口能量了！✨",
      "煤球的肚子变得圆滚滚的，它用毛茸茸的脑袋蹭了蹭你表示感谢！🥰",
      "（抖抖毛）收到你的心意啦！煤球感觉浑身都充满了 fluffy 能量！🔋",
    ];

    res.json({
      text: feedResponses[Math.floor(Math.random() * feedResponses.length)],
      coalLevel,
      coalXp,
      xpGained,
    });
  } catch (error) {
    console.error("POST /feed error:", error);
    res.status(500).json({ error: "Failed to feed coal ball" });
  }
});

// --- Health check ---
router.get("/health", async (_req: Request, res: Response) => {
  try {
    await query("SELECT 1");
    res.json({ ok: true, status: "ok", database: "connected" });
  } catch {
    res.status(503).json({ ok: false, status: "error", database: "disconnected" });
  }
});

export default router;
