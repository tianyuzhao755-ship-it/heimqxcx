/** 与 miniprogram/utils/social-activity.js、server/socialActivityCategories.ts 保持一致 */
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

function listCategoriesPayload() {
  return {
    categories: CATEGORIES.slice(),
    defaultCategory: DEFAULT_CATEGORY,
  };
}

module.exports = {
  DEFAULT_CATEGORY,
  CATEGORIES,
  listCategoriesPayload,
};
