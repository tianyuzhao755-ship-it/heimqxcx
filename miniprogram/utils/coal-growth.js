/**
 * 煤球成长 — 与煤球乐园等级统一（100 XP / 级）
 *
 * 成长来源（服务端 award，客户端只读展示）：
 * - cabin_chat      煤球小屋每轮对话 +8（日上限 64，与 8 次聊天配额对齐）
 * - activity_join   报名活动 +15（每活动一次）
 * - activity_create 发起活动 +25（每活动一次）
 * - activity_checkin 活动签到 +12（每活动一次）
 * - tuesday_enroll  周二匹配报名 +20（每周一次）
 * - tuesday_matched 周二匹配成功 +30（每次结果一次）
 */
const XP_PER_LEVEL = 100;

const LEVEL_TITLES = [
  { min: 1, max: 1, title: "刚出生的小煤团", short: "小煤团", emoji: "🌱" },
  { min: 2, max: 2, title: "会打滚的煤球", short: "打滚中", emoji: "🐾" },
  { min: 3, max: 3, title: "暖呼呼团子", short: "暖团子", emoji: "🔥" },
  { min: 4, max: 4, title: "人间小太阳", short: "小太阳", emoji: "☀️" },
  { min: 5, max: 99, title: "煤球星球长", short: "星球长", emoji: "👑" }
];

function normalizeLevel(level) {
  const n = parseInt(level, 10);
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

function normalizeXp(xp) {
  const n = parseInt(xp, 10);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(n, XP_PER_LEVEL - 1);
}

function getLevelTitle(level) {
  const lv = normalizeLevel(level);
  const row = LEVEL_TITLES.find((item) => lv >= item.min && lv <= item.max);
  return row ? `${row.title} ${row.emoji}` : LEVEL_TITLES[0].title + " " + LEVEL_TITLES[0].emoji;
}

function getLevelTitleShort(level) {
  const lv = normalizeLevel(level);
  const row = LEVEL_TITLES.find((item) => lv >= item.min && lv <= item.max);
  return row ? row.short : "小煤团";
}

function getLevelEmoji(level) {
  const lv = normalizeLevel(level);
  const row = LEVEL_TITLES.find((item) => lv >= item.min && lv <= item.max);
  return row ? row.emoji : "🌱";
}

function getLevelTier(level) {
  const lv = normalizeLevel(level);
  if (lv >= 5) return 5;
  if (lv >= 4) return 4;
  if (lv >= 3) return 3;
  if (lv >= 2) return 2;
  return 1;
}

function applyXpDelta(level, xp, gained) {
  let coalLevel = normalizeLevel(level);
  let coalXp = normalizeXp(xp) + Math.max(0, parseInt(gained, 10) || 0);
  let leveledUp = 0;
  while (coalXp >= XP_PER_LEVEL) {
    coalXp -= XP_PER_LEVEL;
    coalLevel += 1;
    leveledUp += 1;
  }
  return { coalLevel, coalXp, leveledUp };
}

function formatGrowthPayload(raw) {
  if (!raw) {
    return {
      coalLevel: 1,
      coalXp: 0,
      xpPerLevel: XP_PER_LEVEL,
      levelTitle: getLevelTitle(1),
      levelTitleShort: getLevelTitleShort(1),
      levelEmoji: getLevelEmoji(1),
      levelTier: 1,
      xpToNext: XP_PER_LEVEL
    };
  }
  const coalLevel = normalizeLevel(raw.coalLevel);
  const coalXp = normalizeXp(raw.coalXp);
  return {
    coalLevel,
    coalXp,
    xpPerLevel: XP_PER_LEVEL,
    levelTitle: raw.levelTitle || getLevelTitle(coalLevel),
    levelTitleShort: raw.levelTitleShort || getLevelTitleShort(coalLevel),
    levelEmoji: raw.levelEmoji || getLevelEmoji(coalLevel),
    levelTier: raw.levelTier || getLevelTier(coalLevel),
    xpToNext: XP_PER_LEVEL - coalXp,
    leveledUp: raw.leveledUp || 0,
    xpGained: raw.xpGained || 0
  };
}

function syncToApp(app, growth) {
  if (!app || !growth) return growth;
  const payload = formatGrowthPayload(growth);
  if (typeof app.setCoalStats === "function") {
    app.setCoalStats(payload.coalLevel, payload.coalXp);
  } else {
    app.globalData.coalLevel = payload.coalLevel;
    app.globalData.coalXp = payload.coalXp;
  }
  return payload;
}

function avatarFrameStyle(color) {
  const accent = String(color || "#D9FF00").trim();
  return `inset 0 0 0 3rpx ${accent}55`;
}

module.exports = {
  XP_PER_LEVEL,
  normalizeLevel,
  normalizeXp,
  getLevelTitle,
  getLevelTitleShort,
  getLevelEmoji,
  getLevelTier,
  applyXpDelta,
  formatGrowthPayload,
  syncToApp,
  avatarFrameStyle
};
