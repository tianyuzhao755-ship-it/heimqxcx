/**
 * 资料完整度：对方单位性质 / 学历 / 收入 等选「不限」应计为已填（100%）
 */
const { profileCompleteness } = require('../member-manage');
const prefCompleteness = require('../partner-pref-completeness');

function baseMember(partnerPrefsExtra = {}) {
  return {
    memberId: 'test-complete',
    profile: {
      name: '测试',
      phone: '13800138000',
      gender: '男',
      birthYear: '1995',
      city: '太原',
      wechat: 'wx_test',
      height: '175',
      education: '本科',
      occupation: '工程师',
      income: '15-20万',
      marital: '未婚',
      children: '无',
      workPace: '节奏稳定',
      careerLovePriority: '平衡',
      nearTermFocus: '稳定发展',
      housing: '有房',
      car: '有车',
      smoking: '不吸烟',
      drinking: '偶尔',
      mbti: 'INTJ',
      appearanceType: '阳光清爽型',
    },
    values: {
      personalityTags: ['理性'],
      personalityDesc: '自我描述',
      feelsLovedDesc: '被爱',
      feelsInsecureDesc: '不安',
      loveExperience: '有过稳定恋爱',
      sincerityStyle: '坦诚直接，说到做到',
      relationshipInsight: '更愿意及时沟通',
      idealRelationship: '周末一起散步做饭',
      hobbies: '阅读',
      loveLanguage: '陪伴',
      conflictStyle: '沟通',
      communicationPace: '适度交流，看感觉与双方状态',
      familyBoundary: '小家庭优先',
      moneyStyle: '共同账户',
    },
    match: {
      seekingType: '以结婚为目标',
      acceptLongDistance: '不接受',
      marriagePlan: '1-2年内',
      wantChildren: '想要',
      partnerPrefs: {
        ageMin: 25,
        ageMax: 32,
        heightMin: 160,
        heightMax: 170,
        educationMin: '本科',
        incomeMin: '10万',
        cityPreference: '同城',
        preferredCities: '太原',
        acceptMarital: '未婚',
        acceptPartnerChildren: '接受',
        smokingTolerance: '不接受',
        drinkingTolerance: '偶尔可接受',
        housingPref: '有房',
        carPref: '有车',
        occupationPrefs: [],
        personalityPrefs: ['温柔'],
        niceToHave: ['上进'],
        appearanceTypePrefs: ['甜美可爱型'],
        ...partnerPrefsExtra,
      },
    },
  };
}

function assert(cond, msg) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
}

// 未选单位性质 → 少 1 项
const withoutOcc = baseMember();
const pctWithout = profileCompleteness(withoutOcc);
assert(pctWithout === 98, `无单位性质偏好应为 98%，实际 ${pctWithout}%`);

// 显式「不限」标记 → 100%
const withOpen = baseMember({ occupationPrefOpen: true });
const pctOpen = profileCompleteness(withOpen);
assert(pctOpen === 100, `occupationPrefOpen 应为 100%，实际 ${pctOpen}%`);

// 列表含「不限」→ 100%（兼容旧数据 / 展示用存储）
const withListUnlimited = baseMember({ occupationPrefs: ['不限'] });
assert(profileCompleteness(withListUnlimited) === 100, 'occupationPrefs:[不限] 应为 100%');

// 具体单位性质偏好 → 100%
const withTypes = baseMember({ occupationPrefs: ['编制'] });
assert(profileCompleteness(withTypes) === 100, '有具体单位性质偏好应为 100%');

// 学历 / 收入空值或「不限」→ 不扣分
const withEduBlank = baseMember({ occupationPrefOpen: true, educationMin: '', incomeMin: '不限' });
assert(profileCompleteness(withEduBlank) === 100, '学历空/收入不限 应为 100%');

// 地域「不限」时可不填具体城市
const withCityOpen = baseMember({
  occupationPrefOpen: true,
  cityPreference: '不限',
  preferredCities: '',
});
assert(profileCompleteness(withCityOpen) === 100, '地域不限且无具体城市 应为 100%');

assert(prefCompleteness.isOccupationPrefFilled({ occupationPrefs: ['不限'] }), 'list 不限 filled');
assert(prefCompleteness.isOccupationPrefFilled({ occupationPrefOpen: 1, occupationPrefs: [] }), 'open flag 1 filled');
assert(prefCompleteness.isOpenOrBlankPartnerPrefFilled('') === true, 'blank education filled');
assert(prefCompleteness.isOpenOrBlankPartnerPrefFilled(undefined) === false, 'missing education not filled');

console.log('PASS: profile completeness open prefs (occupation/education/income/city)');
process.exit(0);
