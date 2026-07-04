/**
 * 生活习惯字段枚举与相似度匹配
 */

const LIFESTYLE_FIELDS = {
  sleepSchedule: {
    label: '作息习惯',
    options: ['早睡早起', '正常作息', '夜猫子'],
    partnerPrefKey: 'sleepSchedulePref',
    partnerPrefOptions: ['不限', '早睡早起', '正常作息', '夜猫子可接受'],
  },
  dietHabit: {
    label: '饮食习惯',
    options: ['清淡饮食', '均衡饮食', '重口味', '偏素食'],
    partnerPrefKey: 'dietHabitPref',
    partnerPrefOptions: ['不限', '清淡饮食', '均衡饮食', '重口味可接受'],
  },
  fitnessHabit: {
    label: '运动习惯',
    options: ['经常运动', '偶尔运动', '很少运动'],
    partnerPrefKey: 'fitnessHabitPref',
    partnerPrefOptions: ['不限', '经常运动', '偶尔运动', '很少运动也可'],
  },
  petAttitude: {
    label: '宠物态度',
    options: ['喜欢宠物', '可以接受', '不喜欢'],
    partnerPrefKey: 'petAttitudePref',
    partnerPrefOptions: ['不限', '喜欢宠物', '可以接受', '不喜欢宠物'],
  },
  socialHabit: {
    label: '社交习惯',
    options: ['爱宅家', '爱社交', '均衡型'],
    partnerPrefKey: 'socialHabitPref',
    partnerPrefOptions: ['不限', '爱宅家', '爱社交', '均衡型'],
  },
};

const LIFESTYLE_SIMILARITY = {
  sleepSchedule: {
    早睡早起: { 早睡早起: 100, 正常作息: 72, 夜猫子: 28 },
    正常作息: { 早睡早起: 72, 正常作息: 100, 夜猫子: 55 },
    夜猫子: { 早睡早起: 28, 正常作息: 55, 夜猫子: 100 },
  },
  dietHabit: {
    清淡饮食: { 清淡饮食: 100, 均衡饮食: 78, 重口味: 32, 偏素食: 85 },
    均衡饮食: { 清淡饮食: 78, 均衡饮食: 100, 重口味: 52, 偏素食: 72 },
    重口味: { 清淡饮食: 32, 均衡饮食: 52, 重口味: 100, 偏素食: 38 },
    偏素食: { 清淡饮食: 85, 均衡饮食: 72, 重口味: 38, 偏素食: 100 },
  },
  fitnessHabit: {
    经常运动: { 经常运动: 100, 偶尔运动: 68, 很少运动: 35 },
    偶尔运动: { 经常运动: 68, 偶尔运动: 100, 很少运动: 62 },
    很少运动: { 经常运动: 35, 偶尔运动: 62, 很少运动: 100 },
  },
  petAttitude: {
    喜欢宠物: { 喜欢宠物: 100, 可以接受: 72, 不喜欢: 22 },
    可以接受: { 喜欢宠物: 72, 可以接受: 100, 不喜欢: 48 },
    不喜欢: { 喜欢宠物: 22, 可以接受: 48, 不喜欢: 100 },
  },
  socialHabit: {
    爱宅家: { 爱宅家: 100, 爱社交: 38, 均衡型: 72 },
    爱社交: { 爱宅家: 38, 爱社交: 100, 均衡型: 72 },
    均衡型: { 爱宅家: 72, 爱社交: 72, 均衡型: 100 },
  },
};

function lifestyleSimilarity(key, a, b) {
  const va = String(a || '').trim();
  const vb = String(b || '').trim();
  if (!va || !vb) return null;
  const table = LIFESTYLE_SIMILARITY[key];
  if (!table?.[va]) return va === vb ? 100 : 50;
  return table[va][vb] ?? (va === vb ? 100 : 45);
}

function lifestylePrefMatches(candidateVal, pref, key) {
  const val = String(candidateVal || '').trim();
  const p = String(pref || '').trim();
  if (!p || p === '不限') return null;
  if (!val) return false;

  const relaxMap = {
    夜猫子可接受: '夜猫子',
    重口味可接受: '重口味',
    很少运动也可: '很少运动',
    不喜欢宠物: '不喜欢',
  };
  const target = relaxMap[p] || p;
  if (val === target) return true;

  const sim = lifestyleSimilarity(key, val, target);
  return sim != null && sim >= 62;
}

function scoreLifestylePair(profileA, profileB) {
  const keys = Object.keys(LIFESTYLE_FIELDS);
  let sum = 0;
  let count = 0;
  const hits = [];
  for (const key of keys) {
    const sim = lifestyleSimilarity(key, profileA?.[key], profileB?.[key]);
    if (sim == null) continue;
    sum += sim;
    count += 1;
    if (sim >= 72) hits.push(LIFESTYLE_FIELDS[key].label);
  }
  return {
    score: count ? Math.round(sum / count) : null,
    hits,
    count,
  };
}

module.exports = {
  LIFESTYLE_FIELDS,
  lifestyleSimilarity,
  lifestylePrefMatches,
  scoreLifestylePair,
};
