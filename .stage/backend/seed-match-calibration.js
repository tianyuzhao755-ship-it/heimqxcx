#!/usr/bin/env node
/**
 * 清空全部会员数据，生成 40 条资料完整、匹配度分层的测试会员（20 对）
 *
 * 高合拍 P01-P07 / 中等 P08-P14 / 低合拍 P15-P20
 *
 * 用法：
 *   node backend/seed-match-calibration.js
 *
 * Docker：
 *   docker compose exec backend node seed-match-calibration.js
 */

const crypto = require('crypto');
const db = require('./db');
const assessment = require('./assessment');
const partnerMatching = require('./partner-matching');
const marriageMatchLogic = require('./marriage-match-logic');
const { resetAllMemberData } = require('./seed-test-data');
const {
  FEMALE_APPEARANCE_TYPES,
  MALE_APPEARANCE_TYPES,
} = require('./appearance-types');
const { generateAnswers } = require('./assessment-answer-generator');

const SEED_MARKER = 'seed-match-calib-v1';
const COUNT = 40;
const PAIR_COUNT = 20;

const NICE_TO_HAVE = [
  '同频三观', '生活方式合拍', '会做饭', '爱运动', '有幽默感', '顾家', '会沟通', '爱旅行',
];

const TAG_TO_PARTNER = {
  顾家: '顾家型', 理性: '理性务实', 幽默: '幽默风趣', 细腻: '温柔体贴',
  外向: '阳光开朗', 独立: '独立自主', 慢热: '慢热内敛', 事业心: '有上进心',
  浪漫: '浪漫型', 直球: '直球型', 佛系: '慢热内敛', 行动派: '有上进心',
};

const VALUES_PRESETS = {
  high: {
    seekingType: '以结婚为前提交往',
    acceptLongDistance: '不接受',
    marriagePlan: '1～2 年内',
    wantChildren: '想要',
    loveLanguage: '行动照顾',
    conflictStyle: '先冷静再复盘',
    familyBoundary: '尊重父母但保持边界',
    moneyStyle: '重大支出一起商量',
  },
  medium: {
    seekingType: '认真恋爱',
    acceptLongDistance: '短期可以',
    marriagePlan: '2～3 年内',
    wantChildren: '看情况',
    loveLanguage: '尊重空间',
    conflictStyle: '就事论事解决问题',
    familyBoundary: '看具体事情沟通',
    moneyStyle: '各自独立管理',
  },
  low: {
    seekingType: '以结婚为前提交往',
    acceptLongDistance: '不接受',
    marriagePlan: '1 年内',
    wantChildren: '想要',
    loveLanguage: '陪伴与黏性',
    conflictStyle: '当面沟通说清楚',
    familyBoundary: '小家庭自己做决定',
    moneyStyle: '共同规划大账',
  },
};

const LOW_FEMALE_VALUES = {
  seekingType: '先交朋友，自然发展',
  acceptLongDistance: '不接受',
  marriagePlan: '暂不考虑',
  wantChildren: '不想要',
  loveLanguage: '尊重空间',
  conflictStyle: '不喜欢反复争论',
  familyBoundary: '边界越清晰越好',
  moneyStyle: '各自独立管理',
};

/** 20 对：姓名均不重复 */
const PAIRS = [
  { id: 'P01', tier: 'high', male: '王泽宁', female: '林语棠' },
  { id: 'P02', tier: 'high', male: '李浩然', female: '何清妍' },
  { id: 'P03', tier: 'high', male: '张慕晨', female: '郭若溪' },
  { id: 'P04', tier: 'high', male: '刘子谦', female: '马书瑶' },
  { id: 'P05', tier: 'high', male: '陈逸轩', female: '罗雅静' },
  { id: 'P06', tier: 'high', male: '杨景行', female: '徐婉清' },
  { id: 'P07', tier: 'high', male: '赵文博', female: '孙知夏' },
  { id: 'P08', tier: 'medium', male: '黄思远', female: '胡映雪' },
  { id: 'P09', tier: 'medium', male: '周嘉木', female: '朱乐怡' },
  { id: 'P10', tier: 'medium', male: '吴承言', female: '高舒涵' },
  { id: 'P11', tier: 'medium', male: '孙锦程', female: '王晴雨' },
  { id: 'P12', tier: 'medium', male: '胡景天', female: '李念慈' },
  { id: 'P13', tier: 'medium', male: '朱启辰', female: '张语桐' },
  { id: 'P14', tier: 'medium', male: '高峻峰', female: '刘沐晴' },
  { id: 'P15', tier: 'low', male: '林墨阳', female: '陈婉宁' },
  { id: 'P16', tier: 'low', male: '何远航', female: '杨思玥' },
  { id: 'P17', tier: 'low', male: '郭峻熙', female: '赵雨萱' },
  { id: 'P18', tier: 'low', male: '马彦霖', female: '黄诗涵' },
  { id: 'P19', tier: 'low', male: '罗峻豪', female: '周静雯' },
  { id: 'P20', tier: 'low', male: '徐景尧', female: '吴清韵' },
];

const DISTRICTS = ['小店区', '迎泽区', '万柏林区', '晋源区', '杏花岭区', '尖草坪区'];
const SCHOOLS = ['山西大学', '太原理工大学', '中北大学', '山西财经大学', '山西医科大学', '太原师范学院'];
const OCCUPATIONS_M = ['产品经理', '软件工程师', '金融分析师', '建筑师', '律师', '土木工程师', '销售经理', '银行客户经理'];
const OCCUPATIONS_F = ['UI设计师', '小学教师', '会计', '护士', '运营专员', '人力资源', '市场策划', '数据分析师'];
const INDUSTRIES = ['私企', '国企', '编制', '外企', '自主创业'];

function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
function pick(arr, i) { return arr[i % arr.length]; }

function generateMemberId(pairId, gender, idx) {
  const now = new Date();
  const ymd = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('');
  const g = gender === '男' ? 'M' : 'F';
  return `MQ${ymd}${g}${pairId}${String(idx).padStart(2, '0')}${crypto.randomBytes(1).toString('hex').toUpperCase()}`;
}

function generatePhone(used, idx) {
  let phone = String(13900000000 + idx * 173);
  while (used.has(phone)) phone = String(parseInt(phone, 10) + 1);
  used.add(phone);
  return phone;
}

function personalityTagsFor(tier, slot) {
  const pools = {
    high: [['理性', '幽默', '事业心'], ['细腻', '顾家', '慢热'], ['外向', '幽默', '独立'], ['顾家', '细腻', '浪漫']],
    medium: [['独立', '理性', '事业心'], ['外向', '爱折腾', '幽默'], ['慢热', '佛系', '细腻'], ['直球', '行动派', '理性']],
    low: [['事业心', '直球', '独立'], ['理性', '独立', '慢热'], ['外向', '爱折腾', '社交达人'], ['宅系', '佛系', '细腻']],
  };
  return pick(pools[tier], slot);
}

function partnerPersonalityFromTags(tags) {
  const out = [];
  for (const t of tags) {
    const mapped = TAG_TO_PARTNER[t];
    if (mapped && !out.includes(mapped)) out.push(mapped);
  }
  const fallback = ['情绪稳定', '成熟稳重', '温柔体贴', '有上进心'];
  for (const f of fallback) {
    if (out.length >= 3) break;
    if (!out.includes(f)) out.push(f);
  }
  return out.slice(0, 4);
}

function buildDimensions(base, spread, seed) {
  const dims = {};
  assessment.DIMENSIONS.forEach((k, i) => {
    const jitter = ((seed * 7 + i * 13) % (spread * 2 + 1)) - spread;
    dims[k] = clamp(base + jitter, 22, 88);
  });
  return dims;
}

function buildAssessment(dims, partnerPrefs, completedAt, answers) {
  const scored = answers ? assessment.scoreFromAnswers(answers) : null;
  const dimensions = scored?.dimensions || dims;
  const reliability = scored?.reliability || {};
  const itemCounts = scored?.itemCounts || {};
  if (!Object.keys(reliability).length) {
    assessment.DIMENSIONS.forEach((k) => { reliability[k] = 95; });
  }
  if (!Object.keys(itemCounts).length) {
    assessment.DIMENSIONS.forEach((k) => { itemCounts[k] = 4; });
  }
  return {
    version: assessment.ASSESSMENT_VERSION,
    dimensions,
    reliability,
    itemCounts,
    answers: answers || {},
    analysis: assessment.generateAnalysis(dimensions, reliability, itemCounts, null, partnerPrefs),
    report: assessment.buildAssessmentReport(dimensions, reliability, completedAt, partnerPrefs, itemCounts, null),
    completedAt,
    answeredAt: completedAt,
  };
}

function buildPrefsForTarget(target, targetTags, tier, seekerGender) {
  const age = parseInt(target.age, 10);
  const height = parseInt(target.height, 10);
  const base = {
    acceptMarital: '不限',
    acceptPartnerChildren: '看情况',
    drinkingTolerance: '社交可',
    housingPref: '不限',
    carPref: '不限',
    occupationPref: '不限',
    niceToHave: tier === 'high'
      ? ['同频三观', '会沟通', '生活方式合拍']
      : tier === 'medium'
        ? ['爱旅行', '会做饭', '有幽默感']
        : ['会做饭', '爱运动'],
    appearanceTypePrefs: tier === 'high' && target.appearanceType
      ? [target.appearanceType]
      : tier === 'medium'
        ? [seekerGender === '男' ? '时尚精致型' : '硬朗有型型']
        : [seekerGender === '男' ? '运动活力型' : '文艺清新型'],
    sleepSchedulePref: tier === 'high' ? '正常作息' : '不限',
    dietHabitPref: '不限',
    fitnessHabitPref: tier === 'medium' ? '经常运动' : '不限',
    petAttitudePref: '不限',
    socialHabitPref: '不限',
  };

  if (tier === 'high') {
    return {
      ...base,
      ageMin: age - 2,
      ageMax: age + 2,
      heightMin: height - 6,
      heightMax: height + 6,
      educationMin: '本科',
      incomeMin: '10～20 万',
      cityPreference: '同城',
      preferredCities: '太原市',
      smokingTolerance: '偶尔可',
      personalityPrefs: partnerPersonalityFromTags(targetTags),
    };
  }
  if (tier === 'medium') {
    return {
      ...base,
      ageMin: age - 1,
      ageMax: age + 3,
      heightMin: seekerGender === '男' ? height + 5 : height - 15,
      heightMax: seekerGender === '男' ? height + 18 : height - 2,
      educationMin: '本科',
      incomeMin: '50～80 万',
      cityPreference: '同城',
      preferredCities: '太原市',
      smokingTolerance: '不接受',
      personalityPrefs: ['成熟稳重', '独立自主', '理性务实'],
    };
  }
  return {
    ...base,
    ageMin: 22,
    ageMax: 26,
    heightMin: seekerGender === '男' ? 172 : 180,
    heightMax: seekerGender === '男' ? 190 : 200,
    educationMin: '硕士',
    incomeMin: '50～80 万',
    cityPreference: '同城',
    preferredCities: '太原市',
    smokingTolerance: '不接受',
    personalityPrefs: ['文艺气质', '爱运动', '事业型'],
  };
}

function profileForPerson(gender, name, pairId, tier, slot) {
  const isMale = gender === '男';
  const age = tier === 'high'
    ? 28 + (slot % 4)
    : tier === 'medium'
      ? 27 + (slot % 6)
      : 30 + (slot % 5);
  const height = isMale
    ? (tier === 'low' ? 176 : 178) + (slot % 4)
    : (tier === 'low' ? 160 : 163) + (slot % 5);
  const weight = isMale ? 68 + (slot % 10) : 48 + (slot % 8);
  const district = pick(DISTRICTS, slot);
  const streetNo = 10 + slot * 7;
  const city = tier === 'low' && !isMale ? '大同市' : '太原市';
  const districtName = tier === 'low' && !isMale ? '平城区' : district;

  return {
    name,
    gender,
    birthYear: String(new Date().getFullYear() - age),
    birthMonth: `${(slot % 12) + 1}月`,
    age: String(age),
    city,
    district: districtName,
    address: `山西省${city}${districtName}测试路${streetNo}号`,
    hometown: `山西省${isMale ? '太原市' : pick(['太原市', '临汾市', '运城市'], slot)}`,
    height: String(height),
    weight: String(weight),
    education: tier === 'low' && !isMale ? '大专' : '本科',
    school: pick(SCHOOLS, slot),
    occupation: pick(isMale ? OCCUPATIONS_M : OCCUPATIONS_F, slot),
    industry: pick(INDUSTRIES, slot),
    income: tier === 'high' ? '20～30 万' : tier === 'medium' ? '20～30 万' : (isMale ? '30～50 万' : '10～20 万'),
    marital: '未婚',
    children: '无',
    housing: tier === 'high' ? '自有' : tier === 'medium' ? '租房' : '与父母同住',
    car: tier === 'low' && !isMale ? '无' : '有',
    smoking: tier === 'medium' ? '偶尔' : '不吸烟',
    drinking: '社交场合',
    sleepSchedule: pick(['早睡早起', '正常作息', '夜猫子'], slot),
    dietHabit: pick(['清淡饮食', '均衡饮食', '重口味', '偏素食'], slot),
    fitnessHabit: pick(['经常运动', '偶尔运动', '很少运动'], slot),
    petAttitude: pick(['喜欢宠物', '可以接受', '不喜欢'], slot),
    socialHabit: pick(['爱宅家', '爱社交', '均衡型'], slot),
    appearanceType: isMale ? MALE_APPEARANCE_TYPES[slot % MALE_APPEARANCE_TYPES.length]
      : FEMALE_APPEARANCE_TYPES[slot % FEMALE_APPEARANCE_TYPES.length],
  };
}

function buildPerson(gender, name, pairId, tier, slot, partnerProfile, partnerTags, usedPhones, phoneIdx) {
  const profile = profileForPerson(gender, name, pairId, tier, slot);
  const tags = personalityTagsFor(tier, slot);
  const valuesPreset = tier === 'low' && gender === '女' ? LOW_FEMALE_VALUES : VALUES_PRESETS[tier];
  const pp = buildPrefsForTarget(partnerProfile, partnerTags, tier, gender);

  const now = new Date();
  now.setDate(now.getDate() - slot);
  const registeredAt = now.toISOString();
  const expires = new Date(now);
  expires.setDate(expires.getDate() + 365);
  const completedAt = new Date(now.getTime() + 86400000).toISOString();

  const dimBase = tier === 'high' ? 54 : tier === 'medium' ? (gender === '男' ? 46 : 60) : (gender === '男' ? 32 : 76);
  const dimSpread = tier === 'high' ? 5 : tier === 'medium' ? 8 : 6;
  const dims = buildDimensions(dimBase, dimSpread, slot + (gender === '男' ? 0 : 100));

  const tierLabel = tier === 'high' ? '高合拍' : tier === 'medium' ? '中等' : '低合拍';
  const memberId = generateMemberId(pairId, gender, slot);

  return {
    memberId,
    token: crypto.randomBytes(16).toString('hex'),
    tier: slot % 3 === 0 ? 'VIP会员' : '正式会员',
    status: 'active',
    registeredAt,
    expiresAt: expires.toISOString(),
    profile: {
      ...profile,
      phone: generatePhone(usedPhones, phoneIdx),
      wechat: `wx_${name}_${pairId}`,
    },
    values: {
      personalityTags: tags,
      personalityDesc: `${name}：${tags.join('、')}，期待${tierLabel}测试配对 ${pairId}。`,
      hobbies: pick(['跑步、探店、电影', '阅读、瑜伽、烘焙', '徒步、摄影、旅行', '健身、咖啡、音乐'], slot),
      loveLanguage: valuesPreset.loveLanguage,
      conflictStyle: valuesPreset.conflictStyle,
      familyBoundary: valuesPreset.familyBoundary,
      moneyStyle: valuesPreset.moneyStyle,
    },
    match: {
      seekingType: valuesPreset.seekingType,
      acceptLongDistance: valuesPreset.acceptLongDistance,
      marriagePlan: valuesPreset.marriagePlan,
      wantChildren: valuesPreset.wantChildren,
      ageRange: `${pp.ageMin}～${pp.ageMax}岁`,
      partnerPrefs: pp,
    },
    meta: {
      source: 'seed-match-calibration',
      followStatus: '匹配中',
      adminNotes: `匹配测算·${tierLabel} ${pairId}`,
      seedBatch: SEED_MARKER,
      matchPairId: pairId,
      matchTier: tier,
      updatedAt: registeredAt,
    },
    assessment: buildAssessment(dims, pp, completedAt, generateAnswers(slot, gender, memberId)),
  };
}

function buildPair(pairDef, slot, usedPhones) {
  const maleProfile = profileForPerson('男', pairDef.male, pairDef.id, pairDef.tier, slot);
  const femaleProfile = profileForPerson('女', pairDef.female, pairDef.id, pairDef.tier, slot);
  const maleTags = personalityTagsFor(pairDef.tier, slot);
  const femaleTags = personalityTagsFor(pairDef.tier, slot + 7);

  const male = buildPerson('男', pairDef.male, pairDef.id, pairDef.tier, slot, femaleProfile, femaleTags, usedPhones, slot * 2 + 1);
  const female = buildPerson('女', pairDef.female, pairDef.id, pairDef.tier, slot, maleProfile, maleTags, usedPhones, slot * 2 + 2);
  return [male, female];
}

function scorePairFull(a, b) {
  const prefs = partnerMatching.scoreBidirectional(a, b);
  const pairCompat = assessment.buildPairCompatibility(
    a.assessment?.dimensions,
    b.assessment?.dimensions,
    {
      nameA: a.profile?.name,
      nameB: b.profile?.name,
      answersA: a.assessment?.answers,
      answersB: b.assessment?.answers,
    }
  );
  const marriage = marriageMatchLogic.buildMarriageMatchAnalysis(a, b, {
    prefsResult: prefs,
    pairCompat,
  });
  return {
    nameA: a.profile?.name,
    nameB: b.profile?.name,
    prefScore: prefs.score,
    assessmentScore: pairCompat?.score ?? null,
    finalScore: marriage.finalScore,
    level: marriage.recommendationLevel,
    hardPass: prefs.hardPass,
  };
}

async function main() {
  if (PAIRS.length !== PAIR_COUNT) {
    throw new Error(`配对数量 ${PAIRS.length} 应为 ${PAIR_COUNT}`);
  }
  const allNames = PAIRS.flatMap((p) => [p.male, p.female]);
  if (new Set(allNames).size !== allNames.length) {
    throw new Error('存在重复姓名');
  }

  await db.waitForDb();
  await db.initSchema();

  console.log('[match-calib] 清空现有会员及相关数据…');
  await resetAllMemberData();

  const usedPhones = new Set();
  const members = [];

  console.log(`[match-calib] 生成 ${COUNT} 条资料完整测试会员（${PAIR_COUNT} 对）…`);
  for (let i = 0; i < PAIRS.length; i++) {
    const [male, female] = buildPair(PAIRS[i], i + 1, usedPhones);
    members.push(male, female);
  }

  for (const m of members) {
    await db.upsertMember(m);
  }

  const byPair = {};
  for (const m of members) {
    const pid = m.meta.matchPairId;
    if (!byPair[pid]) byPair[pid] = {};
    byPair[pid][m.profile.gender] = m;
  }

  console.log('\n[match-calib] 设计配对得分（双向综合）：');
  const tierScores = { high: [], medium: [], low: [] };
  for (const p of PAIRS) {
    const male = byPair[p.id]['男'];
    const female = byPair[p.id]['女'];
    const s = scorePairFull(male, female);
    tierScores[p.tier].push(s.finalScore);
    console.log(
      `  ${p.id} [${p.tier}] ${s.nameA} ↔ ${s.nameB}  综合 ${s.finalScore}  择偶 ${s.prefScore}  测评 ${s.assessmentScore}  ${s.level}`
    );
  }

  const avg = (arr) => (arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : 0);
  console.log('\n[match-calib] 分层均分：');
  console.log(`  高合拍 (P01-P07): 均分 ${avg(tierScores.high)}`);
  console.log(`  中等   (P08-P14): 均分 ${avg(tierScores.medium)}`);
  console.log(`  低合拍 (P15-P20): 均分 ${avg(tierScores.low)}`);

  const { rows: stats } = await db.query(`
    SELECT
      COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE profile->>'gender' = '男')::int AS male,
      COUNT(*) FILTER (WHERE profile->>'gender' = '女')::int AS female,
      COUNT(*) FILTER (WHERE assessment IS NOT NULL)::int AS assessed
    FROM members WHERE meta->>'seedBatch' = $1
  `, [SEED_MARKER]);

  console.log(`\n[match-calib] 完成！共 ${stats[0].total} 条（男 ${stats[0].male} / 女 ${stats[0].female}，测评 ${stats[0].assessed}）`);
  console.log(`[match-calib] 批次 seedBatch=${SEED_MARKER}，配对字段 meta.matchPairId / meta.matchTier`);
  console.log('[match-calib] 管理平台可用 王泽宁↔林语棠(高) / 黄思远↔胡映雪(中) / 林墨阳↔陈婉宁(低) 验证匹配');

  await db.pool.end();
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

module.exports = { main, SEED_MARKER, PAIRS, buildPair, scorePairFull, buildPerson, profileForPerson };
