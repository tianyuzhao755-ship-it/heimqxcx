#!/usr/bin/env node
/**
 * 为现有会员补全差异化资料 + 66 题完整测评答卷
 *
 * 用法：
 *   node backend/seed-fill-complete-members.js
 *   docker compose exec backend node seed-fill-complete-members.js
 */
const crypto = require('crypto');
const db = require('./db');
const assessment = require('./assessment');
const {
  generateAnswers,
  lifestyleFromAnswers,
  relationFromAnswers,
  pick,
  HOBBIES,
  TAG_POOLS,
} = require('./assessment-answer-generator');

const DISTRICTS = ['小店区', '迎泽区', '万柏林区', '晋源区', '杏花岭区', '尖草坪区'];
const SCHOOLS = ['山西大学', '太原理工大学', '中北大学', '山西财经大学', '山西医科大学', '太原师范学院'];
const OCC_M = ['产品经理', '软件工程师', '金融分析师', '建筑师', '律师', '土木工程师', '销售经理', '银行客户经理'];
const OCC_F = ['UI设计师', '小学教师', '会计', '护士', '运营专员', '人力资源', '市场策划', '数据分析师'];
const MARRIAGE_PLANS = ['1 年内', '1～2 年内', '2～3 年内', '3～5 年内', '看缘分'];
const WEEKLY_MOODS = [
  '这周心情不错，期待认识同频的人',
  '想慢慢了解一个聊得来的对象',
  '周末想放松，也期待一点小惊喜',
  '最近状态稳定，认真找对象',
  '希望遇见真诚、情绪稳定的另一半',
  '这周有点忙，但愿意为对的人留时间',
  '想找一个能一起分享日常的人',
  '今天阳光很好，心情也跟着亮起来',
  '期待一次舒服自然的初见',
  '愿意主动一点，遇见有趣灵魂',
];

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

function slotFromMember(m, idx) {
  const h = crypto.createHash('md5').update(m.memberId || String(idx)).digest();
  return (h[0] + h[1] * 3 + idx * 5) % 20;
}

function ensurePhone(profile, slot, used) {
  if (/^1\d{10}$/.test(String(profile.phone || '').replace(/\s/g, ''))) {
    used.add(profile.phone.replace(/\s/g, ''));
    return profile.phone;
  }
  let phone = String(13900000000 + slot * 173 + (profile.gender === '女' ? 11 : 0));
  while (used.has(phone)) phone = String(parseInt(phone, 10) + 17);
  used.add(phone);
  return phone;
}

function fillProfile(member, slot) {
  const p = { ...(member.profile || {}) };
  const isMale = p.gender === '男';
  const isFemale = p.gender === '女';
  if (!isMale && !isFemale) p.gender = slot % 2 === 0 ? '男' : '女';

  const age = 26 + (slot % 9);
  const height = (isMale || p.gender === '男') ? 172 + (slot % 10) : 158 + (slot % 9);
  const weight = (isMale || p.gender === '男') ? 62 + (slot % 14) : 46 + (slot % 12);
  const city = slot % 7 === 0 ? '大同市' : '太原市';
  const district = pick(DISTRICTS, slot);

  if (!p.name) p.name = (p.gender === '男' ? '测男' : '测女') + String(slot + 1).padStart(2, '0');
  if (!p.age) p.age = String(age);
  if (!p.birthYear) p.birthYear = String(new Date().getFullYear() - age);
  if (!p.birthMonth) p.birthMonth = `${(slot % 12) + 1}月`;
  if (!p.height) p.height = String(height);
  if (!p.weight) p.weight = String(weight);
  if (!p.city) p.city = city;
  if (!p.district) p.district = district;
  if (!p.address) p.address = `山西省${city}${district}测试路${10 + slot * 3}号`;
  if (!p.hometown) p.hometown = `山西省${pick(['太原市', '临汾市', '运城市', '晋中市'], slot)}`;
  if (!p.education) p.education = pick(['大专', '本科', '硕士'], slot);
  if (!p.school) p.school = pick(SCHOOLS, slot);
  if (!p.occupation) p.occupation = pick(p.gender === '男' ? OCC_M : OCC_F, slot);
  if (!p.industry) p.industry = pick(['私企', '国企', '编制', '外企', '自主创业'], slot);
  if (!p.income) p.income = pick(['10～20 万', '20～30 万', '30～50 万', '50～80 万'], slot);
  if (!p.marital) p.marital = '未婚';
  if (!p.children) p.children = '无';
  if (!p.housing) p.housing = pick(['自有', '租房', '与父母同住'], slot);
  if (!p.car) p.car = slot % 4 === 0 ? '无' : '有';
  if (!p.smoking) p.smoking = pick(['不吸烟', '偶尔', '已戒'], slot);
  if (!p.drinking) p.drinking = pick(['不喝', '社交场合', '偶尔小酌'], slot);
  if (!p.wechat) p.wechat = `wx_${p.name}_${slot}`;

  return p;
}

function fillValues(member, slot, answers) {
  const life = lifestyleFromAnswers(answers);
  const rel = relationFromAnswers(answers);
  const v = { ...(member.values || {}) };
  if (!v.personalityTags?.length) v.personalityTags = pick(TAG_POOLS, slot);
  if (!v.personalityDesc) v.personalityDesc = `${member.profile?.name || '会员'}：${v.personalityTags.join('、')}。`;
  if (!v.hobbies) v.hobbies = pick(HOBBIES, slot);
  if (!v.loveLanguage) v.loveLanguage = pick(['陪伴与黏性', '行动照顾', '语言肯定', '仪式感与惊喜', '尊重空间'], slot);
  if (!v.conflictStyle) v.conflictStyle = pick(['当面沟通说清楚', '先冷静再复盘', '先安抚情绪再讲道理', '就事论事解决问题', '不喜欢反复争论'], slot + 1);
  if (!v.familyBoundary) v.familyBoundary = pick(['小家庭自己做决定', '尊重父母但保持边界', '愿意多听父母意见', '边界越清晰越好', '看具体事情沟通'], slot);
  if (!v.moneyStyle) v.moneyStyle = pick(['共同规划大账', '各自独立管理', '重大支出一起商量', '谁擅长谁多负责', '舒服开心更重要'], slot + 2);
  return { values: v, life, rel };
}

function fillMatch(member, slot, rel) {
  const m = { ...(member.match || {}) };
  const age = parseInt(member.profile?.age, 10) || 28;
  const isMale = member.profile?.gender === '男';
  if (!m.seekingType) m.seekingType = rel.seekingType;
  if (!m.acceptLongDistance) m.acceptLongDistance = rel.acceptLongDistance;
  if (!m.wantChildren) m.wantChildren = rel.wantChildren;
  if (!m.marriagePlan) m.marriagePlan = pick(MARRIAGE_PLANS, slot);
  if (!m.ageRange) m.ageRange = `${age - 3}～${age + 4}岁`;
  const pp = { ...(m.partnerPrefs || {}) };
  if (!pp.ageMin) pp.ageMin = age - (isMale ? 4 : 1);
  if (!pp.ageMax) pp.ageMax = age + (isMale ? 3 : 6);
  if (!pp.heightMin) pp.heightMin = isMale ? 158 : 172;
  if (!pp.heightMax) pp.heightMax = isMale ? 175 : 190;
  if (!pp.educationMin) pp.educationMin = pick(['大专', '本科', '硕士'], slot);
  if (!pp.incomeMin) pp.incomeMin = pick(['10～20 万', '20～30 万', '不限'], slot);
  if (!pp.cityPreference) pp.cityPreference = slot % 5 === 0 ? '可异地' : '同城';
  if (!pp.preferredCities) pp.preferredCities = member.profile?.city || '太原市';
  if (!pp.personalityPrefs?.length) pp.personalityPrefs = pick([['温柔体贴', '情绪稳定'], ['理性务实', '有上进心'], ['阳光开朗', '幽默风趣'], ['顾家型', '成熟稳重']], slot);
  if (!pp.acceptMarital) pp.acceptMarital = pick(['仅未婚', '未婚或离异', '不限'], slot);
  if (!pp.acceptPartnerChildren) pp.acceptPartnerChildren = pick(['不接受', '看情况', '接受'], slot);
  if (!pp.smokingTolerance) pp.smokingTolerance = pick(['不接受', '社交场合可接受', '不限'], slot);
  if (!pp.drinkingTolerance) pp.drinkingTolerance = pick(['不接受', '社交场合可接受', '不限'], slot);
  if (!pp.sleepSchedulePref) pp.sleepSchedulePref = pick(['早睡早起', '正常作息', '夜猫子', '不限'], slot);
  if (!pp.dietHabitPref) pp.dietHabitPref = pick(['清淡饮食', '均衡饮食', '不限'], slot);
  if (!pp.fitnessHabitPref) pp.fitnessHabitPref = pick(['经常运动', '偶尔运动', '不限'], slot);
  if (!pp.petAttitudePref) pp.petAttitudePref = pick(['喜欢宠物', '可以接受', '不限'], slot);
  if (!pp.socialHabitPref) pp.socialHabitPref = pick(['爱宅家', '爱社交', '均衡型', '不限'], slot);
  m.partnerPrefs = pp;
  return m;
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

async function main() {
  await db.waitForDb();
  await db.initSchema();

  const members = await db.listMembersRaw();
  if (!members.length) {
    console.log('[fill] 无会员数据，请先运行 seed-match-calibration.js');
    await db.pool.end();
    return;
  }

  const usedPhones = new Set();
  let updated = 0;

  console.log(`[fill] 开始补全 ${members.length} 位会员（66 题答卷 + 完整资料）…`);

  for (let i = 0; i < members.length; i++) {
    const m = members[i];
    const slot = slotFromMember(m, i);
    const gender = m.profile?.gender || (slot % 2 === 0 ? '男' : '女');

    m.profile = fillProfile(m, slot);
    m.profile.phone = ensurePhone(m.profile, slot, usedPhones);

    const answers = generateAnswers(slot, gender, m.memberId);
    const { values, life, rel } = fillValues(m, slot, answers);
    Object.assign(m.profile, life);
    m.values = values;
    m.match = fillMatch(m, slot, rel);

    const completedAt = m.assessment?.completedAt || new Date(Date.now() - slot * 3600000).toISOString();
    m.assessment = buildAssessmentRecord(m, answers, completedAt);

    m.meta = {
      ...(m.meta || {}),
      tuesdayMatchMood: pick(WEEKLY_MOODS, slot),
      fillBatch: 'seed-fill-v11',
      fillSlot: slot,
      updatedAt: new Date().toISOString(),
    };
    if (!m.tier) m.tier = slot % 3 === 0 ? 'VIP会员' : '正式会员';
    if (!m.status) m.status = 'active';
    if (!m.registeredAt) m.registeredAt = new Date().toISOString();
    if (!m.expiresAt) {
      const exp = new Date();
      exp.setDate(exp.getDate() + 365);
      m.expiresAt = exp.toISOString();
    }
    if (!m.token) m.token = crypto.randomBytes(16).toString('hex');

    await db.upsertMember(m);
    updated += 1;
    if (updated % 10 === 0 || updated === members.length) {
      console.log(`[fill] 已处理 ${updated}/${members.length} · ${m.profile.name} (${gender}) 答卷 ${Object.keys(answers).length} 题`);
    }
  }

  const { rows: stats } = await db.query(`
    SELECT
      COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE assessment->'answers' IS NOT NULL
        AND (SELECT COUNT(*) FROM jsonb_object_keys(assessment->'answers')) >= 53)::int AS full_answers
    FROM members
  `);

  console.log(`\n[fill] 完成！共更新 ${updated} 人`);
  console.log(`[fill] 库内 ${stats[0].total} 人，完整答卷(≥53题) ${stats[0].full_answers} 人`);
  console.log(`[fill] 测评版本 v${assessment.ASSESSMENT_VERSION}，共 ${assessment.QUESTIONS.length} 题`);

  await db.pool.end();
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

module.exports = { main };
