#!/usr/bin/env node
/**
 * 添加 15 位资料完整的山西（太原居多）真实风格会员，不删除现有数据。
 *
 * 用法：
 *   node backend/seed-taiyuan-members-15.js
 *   node backend/seed-taiyuan-members-15.js --force   # 若已存在同批次则先删后建
 */
require('./load-env');
const crypto = require('crypto');
const db = require('./db');
const members = require('./members');
const manage = require('./member-manage');
const assessment = require('./assessment');
const {
  generateAnswers,
  lifestyleFromAnswers,
  relationFromAnswers,
} = require('./assessment-answer-generator');
const {
  FEMALE_APPEARANCE_TYPES,
  MALE_APPEARANCE_TYPES,
} = require('./appearance-types');

const SEED_MARKER = 'seed-taiyuan-real-v1';
const COUNT = 15;

function pick(arr, i) {
  return arr[((i % arr.length) + arr.length) % arr.length];
}

const TAG_POOLS = [
  ['理性', '幽默', '事业心'],
  ['细腻', '顾家', '慢热'],
  ['外向', '独立', '阳光'],
  ['成熟', '顾家', '理性'],
  ['浪漫', '细腻', '温柔'],
];

const PEOPLE = [
  { name: '张浩宇', gender: '男', age: 29, district: '小店区', occupation: '软件工程师', industry: '私企', school: '太原理工大学', hometown: '太原市', income: '20～30 万', housing: '自有', tags: ['理性', '事业心', '幽默'] },
  { name: '李雨桐', gender: '女', age: 27, district: '迎泽区', occupation: '小学教师', industry: '编制', school: '太原师范学院', hometown: '太原市', income: '10～20 万', housing: '与父母同住', tags: ['细腻', '顾家', '慢热'] },
  { name: '王嘉宁', gender: '男', age: 31, district: '万柏林区', occupation: '银行客户经理', industry: '国企', school: '山西财经大学', hometown: '临汾市', income: '20～30 万', housing: '自有', tags: ['成熟', '理性', '顾家'] },
  { name: '刘思琪', gender: '女', age: 26, district: '晋源区', occupation: 'UI设计师', industry: '私企', school: '山西大学', hometown: '太原市', income: '10～20 万', housing: '租房', tags: ['外向', '细腻', '浪漫'] },
  { name: '陈俊彦', gender: '男', age: 28, district: '杏花岭区', occupation: '建筑师', industry: '私企', school: '太原理工大学', hometown: '晋中市', income: '30～50 万', housing: '自有', tags: ['理性', '独立', '事业心'] },
  { name: '赵婉清', gender: '女', age: 30, district: '尖草坪区', occupation: '护士', industry: '编制', school: '山西医科大学', hometown: '大同市', income: '10～20 万', housing: '自有', tags: ['温柔', '顾家', '细腻'] },
  { name: '孙铭轩', gender: '男', age: 33, district: '小店区', occupation: '销售经理', industry: '私企', school: '中北大学', hometown: '太原市', income: '30～50 万', housing: '自有', tags: ['外向', '幽默', '行动派'] },
  { name: '周若溪', gender: '女', age: 25, district: '迎泽区', occupation: '会计', industry: '私企', school: '山西财经大学', hometown: '运城市', income: '10～20 万', housing: '租房', tags: ['理性', '慢热', '细腻'] },
  { name: '高子墨', gender: '男', age: 27, district: '万柏林区', occupation: '产品经理', industry: '私企', school: '山西大学', hometown: '太原市', income: '20～30 万', housing: '租房', tags: ['幽默', '理性', '独立'] },
  { name: '郭雅琳', gender: '女', age: 28, district: '晋源区', occupation: '人力资源', industry: '外企', school: '山西大学', hometown: '太原市', income: '20～30 万', housing: '自有', tags: ['外向', '细腻', '事业心'] },
  { name: '马文博', gender: '男', age: 30, district: '杏花岭区', occupation: '土木工程师', industry: '国企', school: '太原理工大学', hometown: '吕梁市', income: '20～30 万', housing: '自有', tags: ['理性', '顾家', '成熟'] },
  { name: '韩雪晴', gender: '女', age: 24, district: '尖草坪区', occupation: '市场策划', industry: '私企', school: '山西财经大学', hometown: '太原市', income: '10～20 万', housing: '与父母同住', tags: ['外向', '幽默', '浪漫'] },
  { name: '郑凯文', gender: '男', age: 32, district: '小店区', occupation: '律师', industry: '私企', school: '山西大学', hometown: '长治市', income: '30～50 万', housing: '自有', tags: ['理性', '独立', '成熟'] },
  { name: '梁诗涵', gender: '女', age: 29, district: '迎泽区', occupation: '数据分析师', industry: '私企', school: '太原理工大学', hometown: '太原市', income: '20～30 万', housing: '自有', tags: ['理性', '细腻', '独立'] },
  { name: '宋宇辰', gender: '男', age: 26, district: '万柏林区', occupation: '运营专员', industry: '私企', school: '太原师范学院', hometown: '忻州市', income: '10～20 万', housing: '租房', tags: ['阳光', '幽默', '外向'] },
];

const DISTRICTS_ALT = ['小店区', '迎泽区', '万柏林区', '晋源区', '杏花岭区', '尖草坪区'];
const STREETS = ['长风街', '迎泽大街', '解放路', '亲贤北街', '学府街', '并州路', '建设路', '坞城路', '千峰南路', '南内环街'];
const HOBBY_SETS = [
  '跑步、汾河公园散步、看电影',
  '阅读、瑜伽、烘焙、探店',
  '篮球、健身、自驾周边游',
  '摄影、徒步、太原古县城',
  '咖啡、音乐、逛博物馆',
  '羽毛球、游泳、听播客',
  '书法、茶艺、看展',
  '骑行、露营、山西面食',
];

function phoneForIndex(i, used) {
  const prefixes = ['1380341', '1390351', '1580351', '1860351', '1870351', '1360351'];
  const prefix = prefixes[i % prefixes.length];
  let suffix = String(1000 + i * 137).slice(-4);
  let phone = `${prefix}${suffix}`;
  while (used.has(phone)) {
    suffix = String(parseInt(suffix, 10) + 1).padStart(4, '0');
    phone = `${prefix}${suffix}`;
  }
  used.add(phone);
  return phone;
}

function buildProfile(person, i, phone) {
  const isMale = person.gender === '男';
  const height = isMale ? 172 + (i % 9) : 158 + (i % 8);
  const weight = isMale ? 65 + (i % 12) : 48 + (i % 10);
  const city = '太原市';
  const district = person.district || pick(DISTRICTS_ALT, i);
  const street = pick(STREETS, i);
  const age = person.age;
  return {
    name: person.name,
    gender: person.gender,
    birthYear: String(new Date().getFullYear() - age),
    birthMonth: `${(i % 12) + 1}月`,
    age: String(age),
    phone,
    wechat: `ty_${person.name}_${String(i + 1).padStart(2, '0')}`,
    city,
    district,
    address: `山西省太原市${district}${street}${88 + i * 3}号`,
    hometown: `山西省${person.hometown}`,
    height: String(height),
    weight: String(weight),
    education: age >= 30 ? pick(['本科', '硕士'], i) : '本科',
    school: person.school,
    occupation: person.occupation,
    industry: person.industry,
    income: person.income,
    marital: '未婚',
    children: '无',
    housing: person.housing,
    car: i % 5 === 0 ? '无' : '有',
    smoking: i % 7 === 0 ? '偶尔' : '不吸烟',
    drinking: pick(['不喝', '社交场合', '偶尔小酌'], i),
    sleepSchedule: pick(['早睡早起', '正常作息', '正常作息'], i),
    dietHabit: pick(['均衡饮食', '清淡饮食', '山西面食爱好者'], i),
    fitnessHabit: pick(['经常运动', '偶尔运动', '偶尔运动'], i),
    petAttitude: pick(['喜欢宠物', '可以接受', '可以接受'], i),
    socialHabit: pick(['均衡型', '爱社交', '爱宅家'], i),
    appearanceType: isMale
      ? MALE_APPEARANCE_TYPES[i % MALE_APPEARANCE_TYPES.length]
      : FEMALE_APPEARANCE_TYPES[i % FEMALE_APPEARANCE_TYPES.length],
    mbti: pick(['INTJ', 'ENFP', 'ISFJ', 'ESTJ', 'INFP', 'ENTP', 'ISTJ', 'ESFJ'], i),
  };
}

function buildMatch(profile, i, rel) {
  const age = parseInt(profile.age, 10);
  const isMale = profile.gender === '男';
  const pp = {
    ageMin: age - (isMale ? 4 : 2),
    ageMax: age + (isMale ? 3 : 5),
    heightMin: isMale ? 158 : 170,
    heightMax: isMale ? 172 : 185,
    educationMin: pick(['大专', '本科', '本科'], i),
    incomeMin: pick(['10～20 万', '20～30 万', '不限'], i),
    cityPreference: i % 6 === 0 ? '可异地' : '同城',
    preferredCities: '太原市',
    personalityPrefs: isMale
      ? pick([['温柔体贴', '情绪稳定'], ['知性干练', '顾家型'], ['阳光开朗', '有上进心']], i)
      : pick([['成熟稳重', '理性务实'], ['阳光清爽型', '幽默风趣'], ['有担当', '情绪稳定']], i),
    acceptMarital: '仅未婚',
    acceptPartnerChildren: '不接受',
    smokingTolerance: pick(['不接受', '社交场合可接受', '不限'], i),
    drinkingTolerance: pick(['社交场合可接受', '不限'], i),
    housingPref: pick(['不限', '自有', '皆可'], i),
    carPref: pick(['不限', '有', '皆可'], i),
    occupationPrefs: pick([
      ['不限'],
      ['稳定职业', '体制内'],
      ['技术类', '金融类'],
      ['教育医疗', '不限'],
    ], i),
    niceToHave: pick([
      ['同频三观', '会沟通', '情绪稳定'],
      ['生活方式合拍', '有上进心', '顾家'],
      ['真诚靠谱', '幽默风趣', '会做饭'],
    ], i),
    appearanceTypePrefs: isMale
      ? pick([
        ['温婉淑女型', '知性干练型'],
        ['甜美可爱型', '清纯气质型'],
        ['时尚精致型', '不限'],
      ], i)
      : pick([
        ['成熟稳重型', '阳光清爽型'],
        ['儒雅斯文型', '硬朗有型型'],
        ['运动健硕型', '不限'],
      ], i),
    sleepSchedulePref: '不限',
    dietHabitPref: '不限',
    fitnessHabitPref: '不限',
    petAttitudePref: '不限',
    socialHabitPref: '不限',
  };
  return {
    seekingType: rel.seekingType || '以结婚为前提交往',
    acceptLongDistance: rel.acceptLongDistance || '不接受',
    marriagePlan: pick(['1～2 年内', '2～3 年内', '看缘分'], i),
    wantChildren: pick(['想要', '看情况', '想要'], i),
    ageRange: `${pp.ageMin}～${pp.ageMax}岁`,
    partnerPrefs: pp,
  };
}

function ensureMemberComplete(member, i) {
  const p = member.profile || {};
  const v = member.values || {};
  const match = member.match || {};
  const pp = { ...(match.partnerPrefs || {}) };
  const isMale = p.gender === '男';
  const tags = v.personalityTags?.length ? v.personalityTags : pick(TAG_POOLS, i);

  member.profile = {
    ...p,
    weight: p.weight || String((isMale ? 65 : 48) + (i % 8)),
    school: p.school || pick(['山西大学', '太原理工大学', '山西财经大学'], i),
    industry: p.industry || pick(['私企', '国企', '编制'], i),
    district: p.district || pick(DISTRICTS_ALT, i),
    address: p.address || `山西省太原市${p.district || '小店区'}${pick(STREETS, i)}${88 + i}号`,
    hometown: p.hometown || '山西省太原市',
    mbti: p.mbti || pick(['INTJ', 'ENFP', 'ISFJ', 'ESTJ'], i),
    appearanceType: p.appearanceType || (isMale
      ? MALE_APPEARANCE_TYPES[i % MALE_APPEARANCE_TYPES.length]
      : FEMALE_APPEARANCE_TYPES[i % FEMALE_APPEARANCE_TYPES.length]),
  };

  member.values = {
    ...v,
    personalityTags: tags,
    personalityDesc: v.personalityDesc || `${p.name}：${tags.join('、')}。`,
    hobbies: v.hobbies || pick(HOBBY_SETS, i),
    loveLanguage: v.loveLanguage || '行动照顾',
    conflictStyle: v.conflictStyle || '先冷静再复盘',
    familyBoundary: v.familyBoundary || '尊重父母但保持边界',
    moneyStyle: v.moneyStyle || '重大支出一起商量',
  };

  Object.assign(pp, {
    housingPref: pp.housingPref || '不限',
    carPref: pp.carPref || '不限',
    occupationPrefs: pp.occupationPrefs?.length ? pp.occupationPrefs : ['不限'],
    niceToHave: pp.niceToHave?.length ? pp.niceToHave : ['同频三观', '会沟通', '情绪稳定'],
    appearanceTypePrefs: pp.appearanceTypePrefs?.length ? pp.appearanceTypePrefs : (
      isMale ? ['温婉淑女型', '知性干练型'] : ['成熟稳重型', '阳光清爽型']
    ),
    personalityPrefs: pp.personalityPrefs?.length ? pp.personalityPrefs : ['情绪稳定', '温柔体贴'],
  });

  member.match = {
    ...match,
    seekingType: match.seekingType || '以结婚为前提交往',
    acceptLongDistance: match.acceptLongDistance || '不接受',
    marriagePlan: match.marriagePlan || '1～2 年内',
    wantChildren: match.wantChildren || '想要',
    partnerPrefs: pp,
  };

  return member;
}

function buildAssessmentRecord(member, answers, completedAt) {
  const { dimensions, reliability, itemCounts } = assessment.scoreFromAnswers(answers);
  const partnerPrefs = member.match?.partnerPrefs || null;
  const profileCtx = assessment.extractProfileContext(member);
  return {
    version: assessment.ASSESSMENT_VERSION,
    dimensions,
    reliability,
    itemCounts,
    answers,
    analysis: assessment.generateAnalysis(dimensions, reliability, itemCounts, profileCtx, partnerPrefs),
    report: assessment.buildAssessmentReport(dimensions, reliability, completedAt, partnerPrefs, itemCounts, profileCtx),
    completedAt,
    answeredAt: completedAt,
  };
}

async function removeExistingBatch() {
  const r = await db.pool.query(
    `DELETE FROM members WHERE meta->>'seedBatch' = $1 RETURNING member_id`,
    [SEED_MARKER]
  );
  return r.rowCount || 0;
}

async function main() {
  const force = process.argv.includes('--force');
  await db.waitForDb();
  await db.initSchema();

  const existing = await db.pool.query(
    `SELECT COUNT(*)::int AS n FROM members WHERE meta->>'seedBatch' = $1`,
    [SEED_MARKER]
  );
  const n = existing.rows[0]?.n || 0;
  if (n > 0 && !force) {
    console.log(`[taiyuan-15] 已存在 ${n} 条同批次数据，跳过。加 --force 可重建。`);
    await db.pool.end();
    return;
  }
  if (n > 0 && force) {
    const removed = await removeExistingBatch();
    console.log(`[taiyuan-15] 已删除旧批次 ${removed} 条`);
  }

  const usedPhones = new Set();
  const allExisting = await db.listMembersRaw();
  allExisting.forEach((m) => {
    const p = String(m.profile?.phone || '').replace(/\s/g, '');
    if (p) usedPhones.add(p);
  });

  let created = 0;
  console.log(`[taiyuan-15] 开始创建 ${COUNT} 位太原/山西会员…`);

  for (let i = 0; i < PEOPLE.length; i++) {
    const person = PEOPLE[i];
    const phone = phoneForIndex(i + 50, usedPhones);
    const profile = buildProfile(person, i, phone);
    const answers = generateAnswers(i + 100, person.gender, `${SEED_MARKER}-${i}`);
    const { values, life, rel } = (() => {
      const life = lifestyleFromAnswers(answers);
      const rel = relationFromAnswers(answers);
      const tags = person.tags || pick(TAG_POOLS, i);
      const values = {
        personalityTags: tags,
        personalityDesc: `${person.name}，山西${profile.hometown.replace('山西省', '')}人，现居太原${profile.district}。性格${tags.join('、')}，希望找到三观相合、能一起经营生活的另一半。`,
        hobbies: pick(HOBBY_SETS, i),
        loveLanguage: pick(['陪伴与黏性', '行动照顾', '语言肯定', '尊重空间'], i),
        conflictStyle: pick(['当面沟通说清楚', '先冷静再复盘', '就事论事解决问题'], i),
        familyBoundary: pick(['小家庭自己做决定', '尊重父母但保持边界', '看具体事情沟通'], i),
        moneyStyle: pick(['共同规划大账', '重大支出一起商量', '各自独立管理'], i),
      };
      return { values, life, rel };
    })();
    Object.assign(profile, life);

    const match = buildMatch(profile, i, rel);
    const registeredAt = new Date(Date.now() - (i + 3) * 86400000).toISOString();
    const completedAt = new Date(Date.parse(registeredAt) + 3600000 * 6).toISOString();

    const body = {
      ...profile,
      ...values,
      ...match,
      phone,
      name: person.name,
      gender: person.gender,
      tier: i % 4 === 0 ? 'VIP会员' : '正式会员',
      source: '太原线下活动',
      followStatus: '新登记',
      meta: {
        seedBatch: SEED_MARKER,
        profileReviewStatus: 'approved',
        profileReviewedAt: registeredAt,
        tuesdayMatchMood: pick([
          '这周状态不错，认真找对象',
          '希望遇见聊得来、能一起逛太原的人',
          '周末想去柳巷走走，也期待合适的缘分',
          '最近工作稳定，想认真发展一段感情',
        ], i),
        adminNotes: `山西本地真实资料种子 ${SEED_MARKER}`,
      },
      assessment: null,
    };

    const result = await members.adminImportMember(body);
    if (result.error) {
      console.warn(`  ! ${person.name}: ${result.error}`);
      continue;
    }

    const member = await members.findMember(result.memberId);
    if (member) {
      ensureMemberComplete(member, i);
      member.assessment = buildAssessmentRecord(member, answers, completedAt);
      member.meta = {
        ...(member.meta || {}),
        ...body.meta,
        dateQuotaTotal: member.meta?.dateQuotaTotal ?? (i % 4 === 0 ? 12 : 3),
      };
      member.tier = body.tier;
      member.meta.profileReviewStatus = 'approved';
      await members.saveMemberRow(member);
      const score = manage.profileCompleteness(member);
      if (score < 100) {
        console.warn(`  ! ${person.name} 完整度 ${score}%（预期 100%）`);
      } else {
        console.log(`  ✓ ${person.name} 完整度 100%`);
      }
    }

    created += 1;
    console.log(`  + ${person.name} (${person.gender}, ${profile.age}岁, ${profile.district}) ${phone}`);
  }

  console.log(`[taiyuan-15] 完成，新增/更新 ${created} 位会员（批次 ${SEED_MARKER}）`);
  await db.pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
