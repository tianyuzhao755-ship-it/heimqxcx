/** 组局类 App 常见活动分类（与 miniprogram/utils/social-activity.js 保持一致） */
export const DEFAULT_CATEGORY = "饭搭子";

export const CATEGORIES = [
  "饭搭子",
  "微醺酒局",
  "咖啡下午茶",
  "户外露营",
  "运动健身",
  "剧本杀桌游",
  "看展打卡",
  "音乐Live",
  "电影观影",
  "KTV嗨唱",
  "City Walk",
  "宠物社交",
  "读书会",
  "交友脱单",
  "其他",
] as const;

const LEGACY_CATEGORIES = ["线下聚会", "户外运动", "咖啡聊天", "桌游电竞", "兴趣交友"];

const LEGACY_TO_NEW: Record<string, string> = {
  线下聚会: "饭搭子",
  户外运动: "户外露营",
  咖啡聊天: "咖啡下午茶",
  桌游电竞: "剧本杀桌游",
  兴趣交友: "交友脱单",
};

export function validateCategory(
  raw: unknown,
  opts: { keepLegacy?: boolean } = {}
): string | { error: string } {
  const cat = String(raw || "").trim();
  if (!cat) return DEFAULT_CATEGORY;
  if ((CATEGORIES as readonly string[]).includes(cat)) return cat;
  if (LEGACY_TO_NEW[cat]) {
    return opts.keepLegacy ? cat : LEGACY_TO_NEW[cat];
  }
  if (LEGACY_CATEGORIES.includes(cat) && opts.keepLegacy) return cat;
  return { error: "活动分类无效" };
}

export function listCategoriesPayload() {
  return {
    categories: CATEGORIES.slice(),
    defaultCategory: DEFAULT_CATEGORY,
    legacyCategories: LEGACY_CATEGORIES.slice(),
  };
}
