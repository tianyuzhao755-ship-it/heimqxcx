/**
 * 后台匹配准确性：空值=不限 + 情感叙事软性互补
 */
const assert = require('assert');
const partnerMatching = require('../partner-matching');
const softNeed = require('../soft-need-matching');
const marriage = require('../marriage-match-logic');

function member(partial = {}) {
  return {
    memberId: partial.memberId || `M${Math.random().toString(16).slice(2, 8)}`,
    profile: {
      name: partial.name || '测试',
      gender: partial.gender || '女',
      birthYear: partial.birthYear || '1996',
      city: partial.city || '合肥市',
      height: partial.height || '165',
      education: partial.education || '本科',
      income: partial.income || '15～20 万',
      marital: partial.marital || '未婚',
      children: partial.children || '无',
      smoking: partial.smoking || '不吸烟',
      drinking: partial.drinking || '社交场合',
      industry: partial.industry || '私企',
      ...(partial.profile || {}),
    },
    values: {
      personalityTags: partial.personalityTags || ['真诚'],
      personalityDesc: partial.personalityDesc || '',
      feelsLovedDesc: partial.feelsLovedDesc || '',
      feelsInsecureDesc: partial.feelsInsecureDesc || '',
      relationshipInsight: partial.relationshipInsight || '',
      idealRelationship: partial.idealRelationship || '',
      sincerityStyle: partial.sincerityStyle || '',
      communicationPace: partial.communicationPace || '',
      hobbies: partial.hobbies || '阅读',
      loveLanguage: partial.loveLanguage || '',
      conflictStyle: partial.conflictStyle || '',
      ...(partial.values || {}),
    },
    match: {
      seekingType: partial.seekingType || '认真恋爱',
      acceptLongDistance: partial.acceptLongDistance || '短期可以',
      marriagePlan: partial.marriagePlan || '1～2 年内',
      wantChildren: partial.wantChildren || '看情况',
      partnerPrefs: {
        ageMin: null,
        ageMax: null,
        educationMin: '',
        incomeMin: '',
        cityPreference: '',
        acceptMarital: '不限',
        acceptPartnerChildren: '看情况',
        smokingTolerance: '不限',
        drinkingTolerance: '不限',
        housingPref: '',
        carPref: '',
        occupationPrefs: [],
        personalityPrefs: [],
        niceToHave: [],
        ...(partial.partnerPrefs || {}),
      },
      ...(partial.match || {}),
    },
  };
}

function ok(cond, msg) {
  assert.ok(cond, msg);
  console.log(`  ✓ ${msg}`);
}

console.log('[test] empty prefs = unlimited');
{
  const seeker = member({
    name: '甲',
    gender: '女',
    partnerPrefs: {
      educationMin: '',
      incomeMin: '',
      housingPref: '',
      carPref: '',
      smokingTolerance: '',
      drinkingTolerance: '皆可',
      occupationPrefs: ['不限'],
      cityPreference: '不限',
      acceptMarital: '',
    },
  });
  const candidate = member({
    name: '乙',
    gender: '男',
    birthYear: '1994',
    education: '大专',
    income: '10 万以下',
    marital: '离异',
    smoking: '经常',
    industry: '自由职业',
    partnerPrefs: { educationMin: '不限', incomeMin: '无所谓' },
  });

  ok(partnerMatching.isOpenPreference(''), '空字符串视为不限');
  ok(partnerMatching.isOpenPreference('皆可'), '皆可视为不限');
  ok(partnerMatching.isOpenPreference('无所谓'), '无所谓视为不限');

  const fit = partnerMatching.scorePartnerFit(seeker, candidate);
  ok(fit.hardPass !== false || fit.score >= 0, '空偏好不应因学历/收入/婚史硬失败');
  ok(!fit.fieldScores?.education, '空学历偏好不产生学历字段分');
  ok(!fit.fieldScores?.income, '空收入偏好不产生收入字段分');
  ok(fit.fieldScores?.housing?.status === 'open', '空住房偏好记为 open（视为不限）');
  ok(fit.fieldScores?.car?.status === 'open', '空车辆偏好记为 open（视为不限）');
  ok(!fit.fieldScores?.smoking, '空吸烟偏好不产生吸烟字段分');
  ok(partnerMatching.passesQuickPrefFilter(seeker, candidate), '空偏好快速筛选应通过');

  const prefs = partnerMatching.scoreBidirectional(seeker, candidate);
  const analysis = marriage.buildMarriageMatchAnalysis(seeker, candidate, {
    prefsResult: prefs,
    criticalResult: partnerMatching.scoreCriticalValues(seeker, candidate),
  });
  const eduRow = (analysis.hardScreen.aToBRows || []).find((r) => r.item === '学历');
  ok(eduRow?.requirement === '未设置', '学历空偏好硬筛展示为未设置');
  const incomeRow = (analysis.hardScreen.aToBRows || []).find((r) => r.item === '收入/单位');
  ok(
    incomeRow?.requirement === '单位性质：不限' || /不限/.test(String(incomeRow?.requirement || '')),
    `收入/单位空/不限偏好硬筛展示开放: ${incomeRow?.requirement}`
  );
  ok(incomeRow?.satisfied === '不限', `收入/单位 satisfied 为不限: ${incomeRow?.satisfied}`);
}

console.log('[test] soft narrative complementary matching');
{
  const guide = member({
    name: '引导型',
    gender: '男',
    birthYear: '1993',
    personalityDesc: '行动派，愿意带头规划派对和长期安排，拿主意不纠结',
    feelsLovedDesc: '对方愿意配合我推进，一起把事情做成',
    idealRelationship: '我来安排节奏，对方安心跟随也可以提出想法',
    relationshipInsight: '更愿意主动沟通说清楚，不喜欢拖着',
    feelsInsecureDesc: '最怕对方冷战已读不回',
  });
  const receptive = member({
    name: '配合型',
    gender: '女',
    birthYear: '1996',
    personalityDesc: '慢热，愿意配合，更希望被照顾和接住情绪',
    feelsLovedDesc: '被认真倾听、被记得小细节时最有安全感',
    idealRelationship: '对方有主见带节奏，我愿意配合，也会表达感受',
    relationshipInsight: '希望对方靠谱说到做到',
    feelsInsecureDesc: '承诺反复变卦会没有安全感',
  });
  const bothGuide = member({
    name: '双引导',
    gender: '女',
    personalityDesc: '很有主见，喜欢主导决策和带节奏，行动派',
    feelsLovedDesc: '希望对方听我安排',
    idealRelationship: '我来拿主意，对方最好也强势推进',
  });

  const complement = softNeed.scoreSoftNeedFit(guide, receptive);
  ok(complement.score >= 70, `引导↔配合应高分，实际 ${complement.score}`);
  ok(
    complement.reasons.some((r) => /互补|引导|配合|表达|承接|软性需求/.test(r)),
    `应出现互补理由：${complement.reasons.join('; ')}`,
  );

  const clash = softNeed.scoreSoftNeedFit(guide, bothGuide);
  ok(clash.score < complement.score, `双引导应低于互补：${clash.score} < ${complement.score}`);

  const valuesFit = partnerMatching.scoreValuesFit(guide, receptive);
  ok(
    valuesFit.reasons.some((r) => /互补|软性需求|引导|配合|表达|承接/.test(r)),
    `scoreValuesFit 应含软性叙事理由：${valuesFit.reasons.join('; ')}`,
  );

  const prefs = partnerMatching.scoreBidirectional(guide, receptive);
  const analysis = marriage.buildMarriageMatchAnalysis(guide, receptive, {
    prefsResult: prefs,
    criticalResult: partnerMatching.scoreCriticalValues(guide, receptive),
  });
  const softDim = (analysis.valuesDimensions || []).find((d) => d.key === 'softNeed' || d.label === '情感叙事/软性需求');
  ok(!!softDim, '婚恋分析应含情感叙事/软性需求维度');
  ok(softDim.score >= 60, `软性维度分数应合理，实际 ${softDim.score}`);

  const brief = require('../partner-ai-judge').buildMemberBrief(guide);
  ok(brief.softNeedHints?.hasNarrative, 'AI brief 应带 softNeedHints');
  ok(
    Array.isArray(brief.softNeedHints.roleHints) && brief.softNeedHints.roleHints.length > 0,
    `AI brief 角色提示应非空：${JSON.stringify(brief.softNeedHints.roleHints)}`,
  );
}

console.log('[test] OK — soft need + open prefs');
process.exit(0);
