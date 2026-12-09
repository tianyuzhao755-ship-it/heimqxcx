/**
 * 今日运势 — CloudBase 大模型 + 模板兜底，入库供后台查看
 */
const db = require('./db');
const coalAiChat = require('./coal-ai-chat');
const chatHistory = require('./coal-chat-history');
const coalUsageLimits = require('./coal-usage-limits');

const TEMPLATES = [
  {
    title: '大吉 · 抖毛翻滚日',
    luckRate: 98,
    suggestion: '今天适合去喝一杯暖呼呼的奶茶，或者和有趣的人主动 say hi！',
    description:
      '今天的小煤球超级蓬松！你的好运就像蒲公英一样飘散，会把快乐带给身边的每个人。勇敢去匹配新朋友吧，他们都准备好拥抱你了！',
  },
  {
    title: '中吉 · 晒太阳慵懒日',
    luckRate: 85,
    suggestion: '今天适合在午后伸个懒腰，听首轻音乐，不慌不忙地做自己。',
    description:
      '慢热也是一种超能力！今天不需要勉强自己表现得很积极，像小煤球一样静静晒太阳，好运自然会落在你毛茸茸的头顶上哦。',
  },
  {
    title: '小吉 · 暖洋洋奶茶日',
    luckRate: 72,
    suggestion: '适合在发现活动里浏览有趣的桌游或户外局，哪怕只围观也很棒！',
    description:
      '有些细微的美好正在发生。今天你可能会在角落里发现一颗好看的花草，或者得到陌生人一个暖心的微笑。小煤球为你加油！',
  },
];

function pickTemplate() {
  return TEMPLATES[Math.floor(Math.random() * TEMPLATES.length)];
}

function parseFortuneJson(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch (e) {
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) return null;
    try {
      return JSON.parse(m[0]);
    } catch (e2) {
      return null;
    }
  }
}

function normalizeFortune(data, mood) {
  const tpl = pickTemplate();
  if (!data || typeof data !== 'object') {
    return { ...tpl, mood };
  }
  const luckRate = parseInt(data.luckRate, 10);
  return {
    mood,
    title: String(data.title || tpl.title).trim() || tpl.title,
    luckRate: Number.isNaN(luckRate) ? tpl.luckRate : Math.max(1, Math.min(100, luckRate)),
    suggestion: String(data.suggestion || tpl.suggestion).trim() || tpl.suggestion,
    description: String(data.description || tpl.description).trim() || tpl.description,
  };
}

async function generateFortune(mood) {
  const moodText = String(mood || '平和').trim() || '平和';
  const prompt =
    `根据用户当前的心情："${moodText}"，为他定制今天专属的「煤球运势」。\n` +
    '只输出一个 JSON 对象，不要 markdown，字段：\n' +
    '- title: 运势标题（如「中吉 · 温暖贴贴日」）\n' +
    '- luckRate: 1-100 整数好运指数\n' +
    '- suggestion: 一句治愈具体的小建议\n' +
    '- description: 2-3 句温柔运势解读，符合小煤球 IP';

  try {
    const raw = await coalAiChat.callCloudBaseChat(
      [
        { role: 'system', content: '你只输出合法 JSON，不要任何解释。' },
        { role: 'user', content: prompt },
      ],
      { temperature: 0.9, maxTokens: 320 }
    );
    const parsed = parseFortuneJson(raw);
    if (parsed) return { ...normalizeFortune(parsed, moodText), aiGenerated: true };
  } catch (err) {
    console.warn('[coal-fortune] LLM failed:', err.message || err);
  }

  return { ...normalizeFortune(null, moodText), fallback: true };
}

async function draw(opts = {}) {
  const mood = String(opts.mood || '平和').trim() || '平和';
  const phone = opts.phone ? String(opts.phone).trim() : '';
  const memberId = await chatHistory.resolveMemberId(opts.memberId, phone);

  const gate = await coalUsageLimits.assertFortuneAllowed({ memberId, phone });
  if (!gate.ok) {
    if (gate.alreadyDrawn && gate.fortune) {
      return {
        ok: true,
        alreadyDrawn: true,
        id: gate.fortune.id,
        title: gate.fortune.title,
        luckRate: gate.fortune.luckRate,
        description: gate.fortune.description,
        suggestion: gate.fortune.suggestion,
        mood: gate.fortune.mood,
        createdAt: gate.fortune.createdAt,
      };
    }
    return { error: gate.message || gate.error, code: gate.error };
  }

  const fortune = await generateFortune(mood);

  let row = null;
  if (memberId || phone) {
    try {
      row = await db.insertFortuneLog({
        memberId: memberId || null,
        phone,
        mood,
        title: fortune.title,
        luckRate: fortune.luckRate,
        description: fortune.description,
        suggestion: fortune.suggestion,
      });
    } catch (err) {
      console.warn('[coal-fortune] insert failed:', err.message || err);
    }
  }

  return {
    ok: true,
    id: row && row.id,
    title: fortune.title,
    luckRate: fortune.luckRate,
    description: fortune.description,
    suggestion: fortune.suggestion,
    createdAt: row && row.createdAt,
    fallback: !!fortune.fallback,
    aiGenerated: !!fortune.aiGenerated,
  };
}

module.exports = {
  draw,
  generateFortune,
  TEMPLATES,
};
