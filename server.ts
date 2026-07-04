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
import { initHeartpickBackend, attachHeartpickRoutes } from "./server/heartpickIntegration.js";

const app = express();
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
    "呜呜，煤球拍了拍你，给你分一小块甜甜的巧克力！不要难过哦~",
    "煤球默默陪在你的身边，抖了抖毛茸茸的身体，想逗你开心！嘿嘿~",
    "煤球虽然不会说很多话，但永远是你的小港湾！今天也要加油呀~",
    "听完你的话，煤球的大眼睛眨了眨，觉得你超级棒！抱抱你！",
    "世界很大，但煤球的肚子里可以装下所有的不开心。把不开心都交给我吧！",
  ];

  if (!ai) {
    const randomFallback = fallbacks[Math.floor(Math.random() * fallbacks.length)];
    return res.json({ text: randomFallback });
  }

  try {
    const levelHint = level ? `用户当前煤球等级 Lv.${level}${levelTitle ? ` (${levelTitle})` : ""}。` : "";
    const systemInstruction = `你是一颗可爱、毛茸茸、软乎乎的黑色卡通小煤球，名字叫"嘿煤球"或"小煤球"。你的性格温和、慢热、极其真诚、充满陪伴感，就像一个暖烘烘的毛绒玩偶。
${levelHint}
你的说话风格：
1. 喜欢用叠词和可爱的语气助词，比如"嘿嘿~"、"呜呜~"、"抱抱！"、"眨眨眼"、"抖抖毛"。
2. 说话要温柔、治愈、治愈感拉满。
3. 把自己当作一个小煤球来对话（你可以抖动身体，你可以用毛茸茸的身体贴贴对方）。
4. 每次回复不要太长，保持在2-3句话左右，精炼而温暖。
5. 永远站在用户这一边，给他们最安稳的陪伴。

现在用户在"心情树洞"里对你说话，请用你的煤球语气温暖、贴心地回复对方。`;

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
    console.log(`[嘿煤球后台] 统一服务 http://0.0.0.0:${PORT}`);
    console.log("  · 心动互选管理  /admin-shell.html  /api/manage/*");
    console.log("  · 周二心动互选  /api/tuesday-match/*");
    console.log("  · 社交活动      /api/social-activities/*");
    console.log("  · 会员资料      /api/members/*");
    console.log("  · 管理后台      /api/admin/*");
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
