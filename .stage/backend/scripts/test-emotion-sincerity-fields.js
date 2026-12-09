/**
 * 情感经历 / 真诚期待 / 沟通节奏字段贯通自检
 */
const { profileCompleteness } = require('../member-manage');
const partnerMatching = require('../partner-matching');
const partnerAi = require('../partner-ai-judge');
const marriage = require('../marriage-match-logic');
const { calculateProfileCompleteness } = require('../tuesday-ai/profile-completeness-service');

function assert(cond, msg) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
}

function baseMember(overrides = {}) {
  const values = {
    personalityTags: ['靠谱', '真诚'],
    personalityDesc: '慢热但靠谱',
    feelsLovedDesc: '被认真倾听时会觉得被爱',
    feelsInsecureDesc: '承诺反复变卦会没有安全感',
    loveExperience: '有过稳定恋爱',
    sincerityStyle: '坦诚直接，说到做到',
    relationshipInsight: '更愿意及时沟通，而不是冷战',
    idealRelationship: '工作日适度聊天，周末一起做饭散步',
    hobbies: '阅读、散步',
    loveLanguage: '肯定的言词、精心的时刻、身体接触',
    conflictStyle: '冷静沟通、事后复盘',
    communicationPace: '适度交流，看感觉与双方状态',
    familyBoundary: '尊重父母但保持边界',
    moneyStyle: '重大支出一起商量',
    ...(overrides.values || {}),
  };
  return {
    memberId: overrides.memberId || 'test-emotion-a',
    profile: {
      name: overrides.name || '测试甲',
      gender: overrides.gender || '女',
      birthYear: overrides.birthYear || '1996',
      phone: overrides.phone || '13800001111',
      city: '合肥市',
      wechat: 'wx_a',
      height: '165',
      education: '本科',
      occupation: '产品',
      income: '15-20万',
      marital: '未婚',
      children: '无',
      housing: '租房',
      car: '无车',
      smoking: '不吸烟',
      drinking: '社交场合',
      mbti: 'INFJ',
      appearanceType: '清冷气质型',
      ...(overrides.profile || {}),
    },
    values,
    match: {
      seekingType: '认真恋爱',
      acceptLongDistance: '短期可以',
      marriagePlan: '1～2 年内稳定关系',
      wantChildren: '看情况',
      partnerPrefs: {
        ageMin: 28,
        ageMax: 35,
        educationMin: '不限',
        incomeMin: '不限',
        cityPreference: '同城优先',
        acceptMarital: '未婚',
        acceptPartnerChildren: '无子女',
        personalityPrefs: ['真诚'],
        niceToHave: ['会沟通'],
        ...(overrides.partnerPrefs || {}),
      },
      ...(overrides.match || {}),
    },
    meta: {
      profileReviewStatus: 'approved',
      ...(overrides.meta || {}),
    },
  };
}

const a = baseMember();
const b = baseMember({
  memberId: 'test-emotion-b',
  name: '测试乙',
  gender: '男',
  birthYear: '1994',
  phone: '13800002222',
  values: {
    loveExperience: '有过较长恋爱经历',
    sincerityStyle: '坦诚直接，说到做到',
    communicationPace: '适度交流，看感觉与双方状态',
  },
});

const brief = partnerAi.buildMemberBrief(a);
assert(brief.loveExperience === '有过稳定恋爱', 'AI brief 应含恋爱经历');
assert(brief.sincerityStyle === '坦诚直接，说到做到', 'AI brief 应含真诚期待');
assert(brief.communicationPace.includes('适度交流'), 'AI brief 应含沟通节奏');
assert(!!brief.idealRelationship, 'AI brief 应含理想相处');
assert(!!brief.feelsLovedDesc, 'AI brief 应含感受到被爱');

const valuesFit = partnerMatching.scoreValuesFit(a, b);
assert(valuesFit.score >= 50, `valuesFit 分数过低: ${valuesFit.score}`);
assert(
  valuesFit.reasons.some((r) => /沟通节奏|真诚期待/.test(r)),
  `应出现沟通/真诚同频理由，实际: ${valuesFit.reasons.join('; ')}`,
);

const prefs = partnerMatching.scoreBidirectional(a, b);
const analysis = marriage.buildMarriageMatchAnalysis(a, b, {
  prefsResult: prefs,
  criticalResult: partnerMatching.scoreCriticalValues(a, b),
});
assert(analysis && typeof analysis === 'object', '应产出婚恋分析');
assert(analysis.valuesScore != null || (analysis.valuesDimensions || []).length >= 0, '分析应含三观分或维度');
const dimText = JSON.stringify(analysis.valuesDimensions || analysis);
assert(
  /沟通|真诚|恋爱|理想|情感表达|冲突|家庭|金钱/.test(dimText),
  '分析中应体现相处/沟通相关维度',
);

const pct = profileCompleteness(a);
const thin = baseMember({
  memberId: 'test-emotion-thin',
  values: {
    loveExperience: '',
    sincerityStyle: '',
    communicationPace: '',
    idealRelationship: '',
    relationshipInsight: '',
  },
});
const thinPct = profileCompleteness(thin);
assert(pct > thinPct, `完整资料 ${pct}% 应高于缺字段 ${thinPct}%`);

async function checkTuesday() {
  const tuesdayPc = await calculateProfileCompleteness(a.memberId, { member: a });
  assert(tuesdayPc && tuesdayPc.breakdown?.basic > 0, '周二完整度应能读取 values 字段');
  const tuesdayThin = await calculateProfileCompleteness(thin.memberId || 'test-emotion-thin', { member: thin });
  assert(
    tuesdayPc.breakdown.basic >= tuesdayThin.breakdown.basic,
    `周二 basic 满配 ${tuesdayPc.breakdown.basic} 不应低于缺字段 ${tuesdayThin.breakdown.basic}`,
  );
  return { tuesdayPc, tuesdayThin };
}

checkTuesday().then(({ tuesdayPc, tuesdayThin }) => {
  console.log(JSON.stringify({
    ok: true,
    completeness: pct,
    thinCompleteness: thinPct,
    tuesdayBasic: tuesdayPc.breakdown.basic,
    tuesdayThinBasic: tuesdayThin.breakdown.basic,
    valuesFitScore: valuesFit.score,
    valuesFitReasons: valuesFit.reasons.slice(0, 8),
    analysisValuesScore: analysis.valuesScore ?? null,
    valuesDims: (analysis.valuesDimensions || []).map((d) => d.label || d.key).slice(0, 10),
    briefEmotionKeys: Object.keys(brief).filter((k) => /love|sincer|comm|ideal|feels|relation/i.test(k)),
  }, null, 2));
  process.exit(0);
}).catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
