/** 组局类 App 常见活动分类（粗门 / 千岛 / Meet 等同类目参考） */
const DEFAULT_CATEGORY = '饭搭子';

const CATEGORIES = [
  '饭搭子',
  '微醺酒局',
  '咖啡下午茶',
  '户外露营',
  '运动健身',
  '剧本杀桌游',
  '看展打卡',
  '音乐Live',
  '电影观影',
  'KTV嗨唱',
  'City Walk',
  '宠物社交',
  '读书会',
  '交友脱单',
  '其他',
];

/** 旧版分类：展示兼容，新建时自动映射到新类目 */
const LEGACY_CATEGORIES = [
  '线下聚会',
  '户外运动',
  '咖啡聊天',
  '桌游电竞',
  '兴趣交友',
];

const LEGACY_TO_NEW = {
  线下聚会: '饭搭子',
  户外运动: '户外露营',
  咖啡聊天: '咖啡下午茶',
  桌游电竞: '剧本杀桌游',
  兴趣交友: '交友脱单',
};

const ALL_ALLOWED = new Set([...CATEGORIES, ...LEGACY_CATEGORIES]);

function validateCategory(raw, { keepLegacy = false } = {}) {
  const cat = String(raw || '').trim();
  if (!cat) return DEFAULT_CATEGORY;
  if (CATEGORIES.includes(cat)) return cat;
  if (LEGACY_TO_NEW[cat]) {
    return keepLegacy ? cat : LEGACY_TO_NEW[cat];
  }
  if (LEGACY_CATEGORIES.includes(cat) && keepLegacy) return cat;
  return { error: '活动分类无效' };
}

function listCategoriesPayload() {
  return {
    categories: CATEGORIES.slice(),
    defaultCategory: DEFAULT_CATEGORY,
    legacyCategories: LEGACY_CATEGORIES.slice(),
  };
}

module.exports = {
  DEFAULT_CATEGORY,
  CATEGORIES,
  LEGACY_CATEGORIES,
  LEGACY_TO_NEW,
  ALL_ALLOWED,
  validateCategory,
  listCategoriesPayload,
};
