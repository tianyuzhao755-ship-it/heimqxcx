/**
 * 按人格原型生成差异化测评答卷（66 题 · v6 题库）
 */
const { QUESTIONS } = require('./assessment');

const ARCHETYPES = [
  { key: 'steady', likert: 4, choiceStrict: 0, strictBias: 0 },
  { key: 'romantic', likert: 5, choiceStrict: 1, strictBias: 1 },
  { key: 'independent', likert: 3, choiceStrict: 1, strictBias: 0 },
  { key: 'social', likert: 4, choiceStrict: 1, strictBias: 0 },
  { key: 'pragmatic', likert: 4, choiceStrict: 0, strictBias: 0 },
  { key: 'adventurous', likert: 3, choiceStrict: 1, strictBias: 0 },
  { key: 'traditional', likert: 5, choiceStrict: 0, strictBias: 2 },
  { key: 'lowkey', likert: 2, choiceStrict: 1, strictBias: 0 },
  { key: 'career', likert: 4, choiceStrict: 0, strictBias: 0 },
  { key: 'empathy', likert: 4, choiceStrict: 1, strictBias: 1 },
];

const TAG_POOLS = [
  ['理性', '幽默', '事业心'], ['细腻', '顾家', '慢热'], ['外向', '幽默', '独立'],
  ['顾家', '细腻', '浪漫'], ['独立', '理性', '佛系'], ['直球', '行动派', '成熟'],
  ['文艺', '宅系', '细腻'], ['阳光', '开朗', '爱运动'], ['稳重', '靠谱', '传统'],
  ['随性', '乐观', '爱折腾'],
];

const HOBBIES = [
  '跑步、探店、电影', '阅读、瑜伽、烘焙', '徒步、摄影、旅行', '健身、咖啡、音乐',
  '骑行、露营、美食', '绘画、展览、咖啡', '游泳、网球、追剧', '书法、茶艺、养花',
];

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

function pick(arr, i) {
  return arr[((i % arr.length) + arr.length) % arr.length];
}

function hashSeed(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return h;
}

function archetypeFor(slot, gender) {
  const idx = (slot + (gender === '女' ? 3 : 0)) % ARCHETYPES.length;
  return { ...ARCHETYPES[idx], slot, gender };
}

function likertForQuestion(q, arch, qIndex) {
  let base = arch.likert;
  if (q.reversed) base = 6 - base;
  const jitter = ((arch.slot + qIndex * 7) % 3) - 1;
  return clamp(base + jitter, 1, 5);
}

function choiceForQuestion(q, arch, qIndex) {
  const n = (q.options || []).length;
  if (!n) return 0;
  if (q.module === 'bottomline') {
    const strict = ((arch.slot + arch.strictBias + qIndex) % 3) !== 1;
    return strict ? 0 : 1;
  }
  return (arch.choiceStrict + Math.floor(qIndex / 7) + arch.slot) % n;
}

function generateAnswers(slot, gender, memberId = '') {
  const arch = archetypeFor(slot, gender);
  const seed = hashSeed(`${memberId}-${slot}-${gender}`);
  const answers = {};
  QUESTIONS.forEach((q, qIndex) => {
    if (q.type === 'likert') {
      answers[q.id] = likertForQuestion(q, arch, qIndex + seed % 3);
    } else if (q.type === 'choice') {
      answers[q.id] = choiceForQuestion(q, arch, qIndex + seed % 7);
    }
  });
  return answers;
}

function lifestyleFromAnswers(answers) {
  const likertLabel = (id, low, mid, high) => {
    const v = parseInt(answers[id], 10);
    if (v >= 4) return high;
    if (v <= 2) return low;
    return mid;
  };
  return {
    sleepSchedule: likertLabel('q63', '夜猫子', '正常作息', '早睡早起'),
    dietHabit: '均衡饮食',
    fitnessHabit: '偶尔运动',
    petAttitude: '可以接受',
    socialHabit: likertLabel('q64', '爱社交', '均衡型', '爱宅家'),
  };
}

function relationFromAnswers(answers) {
  const wantChildren = parseInt(answers.q47, 10) >= 4 ? '想要' : parseInt(answers.q41, 10) >= 4 ? '看情况' : '不想要';
  const seeking = parseInt(answers.q20, 10) >= 4 ? '以结婚为前提交往' : '认真恋爱';
  const distance = parseInt(answers.q25, 10) >= 4 ? '可以' : '短期可以';
  return { seekingType: seeking, wantChildren, acceptLongDistance: distance };
}

function valuesBundle(slot, gender, answers) {
  const rel = relationFromAnswers(answers);
  const life = lifestyleFromAnswers(answers);
  return {
    personalityTags: pick(TAG_POOLS, slot + (gender === '女' ? 2 : 0)),
    personalityDesc: `人格原型 ${archetypeFor(slot, gender).key}，资料由系统补全。`,
    hobbies: pick(HOBBIES, slot + 1),
    loveLanguage: parseInt(answers.q10, 10) >= 4 ? '陪伴与黏性' : '尊重空间',
    conflictStyle: parseInt(answers.q05, 10) >= 4 ? '主动沟通说清楚' : '先冷静再复盘',
    familyBoundary: parseInt(answers.q51, 10) >= 4 ? '小家庭自己做决定' : '看具体事情沟通',
    moneyStyle: parseInt(answers.q29, 10) >= 4 ? '共同规划大账' : '各自独立管理',
    ...life,
    _relSeeking: rel.seekingType,
    _relChildren: rel.wantChildren,
    _relDistance: rel.acceptLongDistance,
  };
}

module.exports = {
  ARCHETYPES,
  generateAnswers,
  valuesBundle,
  lifestyleFromAnswers,
  relationFromAnswers,
};
