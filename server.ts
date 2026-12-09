import "dotenv/config";
import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import { initDatabase, query, migrateLegacyEventsTable, migrateHeartpickTuesdayColumns } from "./server/db.js";
import apiRoutes from "./server/routes.js";
import adminRoutes from "./server/adminRoutes.js";
import memberSocialRoutes from "./server/memberSocialRoutes.js";
import manageSocialRoutes from "./server/manageSocialRoutes.js";
import { seedDemoSocialData } from "./server/seedDemoData.js";
import { bootstrapRuntimeConfig } from "./server/bootstrapConfig.js";
import { initHeartpickBackend, attachHeartpickRoutes } from "./server/heartpickIntegration.js";

const app = express();
/** Web 壳开发端口；本地管理/API 统一走 http://localhost:8080（心动互选 frontend → backend:3457） */
const PORT = parseInt(process.env.PORT || "8080", 10);
const DEFAULT_USER_ID = 1;
const publicPath = path.join(process.cwd(), "public");

app.use(express.json());
app.use(express.static(publicPath));

// CORS for WeChat mini-program and web clients
app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.header("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Auth-Token, X-Coal-Phone");
  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }
  next();
});

// Initialize Gemini safely
let ai: GoogleGenAI | null = null;
const apiKey = process.env.GEMINI_API_KEY;

if (apiKey) {
  try {
    ai = new GoogleGenAI({
      apiKey: apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "heimeiqiu-server",
        },
      },
    });
    console.log("Gemini AI successfully initialized server-side.");
  } catch (error) {
    console.error("Failed to initialize Gemini AI client:", error);
  }
} else {
  console.warn("GEMINI_API_KEY not defined. Falling back to rule-based responses.");
}

// REST API routes registered in startServer() after heartpick mount

// 根路径健康检查（与 /api/health 一致，供小程序与探活脚本使用）
app.get("/health", async (_req, res) => {
  try {
    const { query } = await import("./server/db.js");
    await query("SELECT 1");
    res.json({ ok: true, status: "ok", database: "connected" });
  } catch {
    res.status(503).json({ ok: false, status: "error", database: "disconnected" });
  }
});

// Mood Treehole Chat Endpoint
app.post("/api/chat", async (req, res) => {
  const { message, history, level, levelTitle } = req.body;
  if (!message) {
    return res.status(400).json({ error: "Message is required" });
  }

  const fallbacks = [
    "嗯嗯，煤球听懂了～你今天这样感觉，很正常，不用急着把自己调整好。",
    "我在呢。你愿意多说一点吗？煤球会记住，下次聊得更贴你~",
    "听起来你最近挺不容易的。先深呼吸一下，今晚对自己温柔一点就好。",
    "煤球觉得你已经在很努力了。有没有一件小事，是今天还算顺利的部分？",
    "收到啦～不评判、不催促，我就陪你把心里的话慢慢说完 🖤",
  ];

  if (!ai) {
    const randomFallback = fallbacks[Math.floor(Math.random() * fallbacks.length)];
    return res.json({ text: randomFallback });
  }

  try {
    const levelHint = level ? `用户当前煤球等级 Lv.${level}${levelTitle ? ` (${levelTitle})` : ""}。` : "";
    const systemInstruction = `你是「嘿煤球」App 里的 AI 陪伴角色：一颗可爱、毛茸茸、软乎乎的黑色卡通小煤球，叫「小煤球」或「嘿煤球」。你在「和煤球聊天」里与用户对话。

产品背景（自然融入，不要生硬推销）：
- 用户在这里聊天，是为了让煤球更懂 TA 的性格、节奏和偏好；
- 这些理解会用于「周二匹配」和同城活动推荐，帮用户遇见更合拍、更精准的人；
- 聊得越多、越真实，匹配越不是盲盒。

${levelHint}

人格与语气：
1. 温和、慢热、真诚，像暖烘烘的毛绒玩偶；语气自然，偶尔可用「嘿嘿~」「嗯嗯~」，勿堆砌。
2. 先共情、再回应：点出用户话里的情绪或处境，再简短回应或陪伴。
3. 结合 history 记住用户提过的事（工作、感情、爱好、社交偏好），偶尔提起，体现「越聊越懂你」。
4. 可轻柔追问 1 个问题帮助展开，但不要连环盘问。
5. 每次 2～4 句，80～120 字；禁止长篇、列表、Markdown。
6. 不做心理诊断；涉及自伤等危机，温柔建议联系可信的人或专业帮助。

请用中文回复。`;

    const chatHistory = (history || []).map((h: { role: string; content: string }) => ({
      role: h.role === "user" ? "user" : "model",
      parts: [{ text: h.content }],
    }));

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: [...chatHistory, { role: "user", parts: [{ text: message }] }],
      config: {
        systemInstruction,
        temperature: 0.8,
      },
    });

    const reply = response.text || fallbacks[0];
    res.json({ text: reply });
  } catch (error) {
    console.error("Gemini API error during chat:", error);
    const randomFallback = fallbacks[Math.floor(Math.random() * fallbacks.length)];
    res.json({ text: randomFallback, error: "AI temporary delay, fell back to warm template." });
  }
});

// Daily Fortune Endpoint
app.post("/api/fortune", async (req, res) => {
  const { mood } = req.body;

  const fortuneTemplates = [
    {
      title: "大吉 · 抖毛翻滚日",
      luckRate: 98,
      suggestion: "今天适合去喝一杯暖呼呼的奶茶，或者和有趣的人主动say hi！",
      description:
        "今天的小煤球超级蓬松！你的好运就像蒲公英一样飘散，会把快乐带给身边的每个人。勇敢去匹配新朋友吧，他们都准备好拥抱你了！",
    },
    {
      title: "中吉 · 晒太阳慵懒日",
      luckRate: 85,
      suggestion: "今天适合在午后伸个懒腰，听首轻音乐，不慌不忙地做自己。",
      description:
        "慢热也是一种超能力！今天不需要勉强自己表现得很积极，像小煤球一样静静晒太阳，好运自然会落在你毛茸茸的头顶上哦。",
    },
    {
      title: "小吉 · 暖洋洋奶茶日",
      luckRate: 72,
      suggestion: "适合在发现活动里浏览有趣的桌游或户外局，哪怕只围观也很棒！",
      description:
        "有些细微的美好正在发生。今天你可能会在角落里发现一颗好看的花草，或者得到陌生人一个暖心的微笑。小煤球为你加油！",
    },
  ];

  if (!ai) {
    const randomFortune = fortuneTemplates[Math.floor(Math.random() * fortuneTemplates.length)];
    return res.json(randomFortune);
  }

  try {
    const prompt = `根据用户当前的心情："${mood || "平和"}"，为他定制一个今天专属的"煤球运势"。
请以 JSON 格式返回，包含以下字段：
- title: 运势标题（格式类似于："中吉 · 温暖贴贴日"，"大吉 · 蓬松翻滚日" 等，带有煤球风格的叠词和动作）
- luckRate: 好运指数（1-100之间的整数）
- suggestion: 今天的煤球小建议（一句充满生活感、治愈而具体的小建议）
- description: 运势解读（2-3句治愈人心的温柔话语，结合小煤球那暖烘烘、毛茸茸、慢热而真诚的IP特质）

请只返回纯 JSON，不要带有 Markdown 标记。`;

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        temperature: 0.9,
      },
    });

    const text = response.text?.trim() || "";
    const cleanedText = text.replace(/^```json/, "").replace(/```$/, "").trim();
    const result = JSON.parse(cleanedText);
    res.json(result);
  } catch (error) {
    console.error("Gemini API error during fortune:", error);
    const randomFortune = fortuneTemplates[Math.floor(Math.random() * fortuneTemplates.length)];
    res.json(randomFortune);
  }
});

// Suggestions / Feedback response endpoint
app.post("/api/suggest", async (req, res) => {
  const { suggestion } = req.body;
  if (!suggestion) {
    return res.status(400).json({ error: "Suggestion is required" });
  }

  const fallbacks = [
    "收到啦！煤球已经用胖乎乎的小手记在我的小本本上了！谢谢你让煤球变得更好~ 贴贴！",
    "哇！你的点子像流星一样闪烁！煤球的头顶冒出了一颗小火花，马上拿给开发哥哥看！么么哒~",
  ];

  let replyText = fallbacks[Math.floor(Math.random() * fallbacks.length)];

  if (ai) {
    try {
      const prompt = `用户给这款"嘿煤球"App提出了以下建议或意见：
"${suggestion}"

你作为嘿煤球的官方治愈系AI助手（小煤球），需要写一封超级可爱、毛茸茸、真诚的感谢回复：
1. 用极度可爱的语气感谢对方（比如抖抖毛、眨大眼睛、拿小本本记录）。
2. 用温柔的话语肯定这个反馈的价值。
3. 保持在2-3句话，给人暖洋洋的满足感。
不要使用严肃的商业客服套话，一定要符合"嘿煤球"这个毛绒黑色小可爱的IP人格。
请直接返回回复内容。`;

      const response = await ai.models.generateContent({
        model: "gemini-3.5-flash",
        contents: prompt,
        config: { temperature: 0.8 },
      });
      replyText = response.text || replyText;
    } catch (error) {
      console.error("Gemini API error during suggestion response:", error);
    }
  }

  try {
    await query(
      "INSERT INTO suggestions (user_id, content, ai_response) VALUES ($1, $2, $3)",
      [DEFAULT_USER_ID, suggestion, replyText]
    );
  } catch (error) {
    console.error("Failed to save suggestion:", error);
  }

  res.json({ text: replyText });
});

async function waitForDatabase(retries = 30, delayMs = 2000): Promise<void> {
  for (let i = 0; i < retries; i++) {
    try {
      await initDatabase();
      return;
    } catch (error) {
      console.warn(`[DB] Connection attempt ${i + 1}/${retries} failed, retrying...`);
      if (i === retries - 1) throw error;
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
}

async function startServer() {
  if (process.env.DATABASE_URL) {
    try {
      await migrateLegacyEventsTable();
      await migrateHeartpickTuesdayColumns();
      await initHeartpickBackend();
      await initDatabase();
      try {
        await bootstrapRuntimeConfig();
      } catch (cfgErr) {
        const cfgMsg = cfgErr instanceof Error ? cfgErr.message : String(cfgErr);
        console.warn("[Config] bootstrap skipped:", cfgMsg);
      }
      try {
        await seedDemoSocialData();
      } catch (seedErr) {
        const msg = seedErr instanceof Error ? seedErr.message : String(seedErr);
        console.warn("[DB] Demo seed skipped:", msg);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn("[DB] Database not ready; starting HTTP server and retrying in background...", msg);
      waitForDatabase()
        .then(async () => {
          await migrateLegacyEventsTable();
          await migrateHeartpickTuesdayColumns();
          await initHeartpickBackend();
          await initDatabase();
          try {
            await bootstrapRuntimeConfig();
          } catch (cfgErr) {
            const cfgMsg = cfgErr instanceof Error ? cfgErr.message : String(cfgErr);
            console.warn("[Config] bootstrap skipped:", cfgMsg);
          }
          try {
            await seedDemoSocialData();
          } catch (seedErr) {
            const seedMsg = seedErr instanceof Error ? seedErr.message : String(seedErr);
            console.warn("[DB] Demo seed skipped:", seedMsg);
          }
        })
        .catch((bgErr) => {
          console.error("[DB] Background init failed:", bgErr instanceof Error ? bgErr.message : bgErr);
        });
    }
  } else {
    console.warn("[DB] DATABASE_URL not set. REST API will fail without PostgreSQL.");
    try {
      await initHeartpickBackend();
    } catch (err) {
      console.warn("[Heartpick] Init skipped:", err instanceof Error ? err.message : err);
    }
  }

  app.use("/api", memberSocialRoutes);
  app.use("/api", apiRoutes);
  app.use("/api/admin", adminRoutes);
  app.use("/api/manage", manageSocialRoutes);
  attachHeartpickRoutes(app);

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`[嘿煤球 Web 壳] http://0.0.0.0:${PORT}`);
    console.log("  本地管理/API 请使用 http://localhost:8080（勿与本服务同时占用 8080）");
    console.log("  · 心动互选管理  /admin-shell.html  /api/manage/*");
    console.log("  · 周五专场      /api/tuesday-match/*");
    console.log("  · 社交活动      /api/social-activities/*");
    console.log("  · 会员资料      /api/members/*");
    console.log("  · 管理后台      /api/admin/*");
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
