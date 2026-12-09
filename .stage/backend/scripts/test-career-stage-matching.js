/**
 * 职业阶段字段匹配：工作节奏 / 事业感情优先级 / 近几年轻重心
 */
const assert = require('assert');
const careerStage = require('../career-stage-matching');
const partnerMatching = require('../partner-matching');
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
      occupation: partial.occupation || '产品经理',
      workPace: partial.workPace || '',
      careerLovePriority: partial.careerLovePriority || '',
      nearTermFocus: partial.nearTermFocus || '',
      ...(partial.profile || {}),
    },
    values: {
      personalityTags: ['真诚'],
      sincerityStyle: '坦诚直接，说到做到',
      communicationPace: '适度交流，重要事说清楚',
      ...(partial.values || {}),
    },
    match: {
      seekingType: '认真恋爱',
      acceptLongDistance: '短期可以',
      marriagePlan: '1～2 年内',
      wantChildren: '看情况',
      partnerPrefs: {
        educationMin: '',
        incomeMin: '',
        cityPreference: '',
        acceptMarital: '不限',
        acceptPartnerChildren: '看情况',
        smokingTolerance: '不限',
        drinkingTolerance: '不限',
        ...(partial.partnerPrefs || {}),
      },
    },
  };
}

function ok(cond, msg) {
  assert.ok(cond, msg);
  console.log(`  ✓ ${msg}`);
}

console.log('[test] same career stage = high fit');
{
  const a = member({
    name: '甲',
    workPace: '规律稳定，较少加班',
    careerLovePriority: '两者尽量平衡',
    nearTermFocus: '希望尽快稳定成家',
  });
  const b = member({
    name: '乙',
    gender: '男',
    workPace: '规律稳定，较少加班',
    careerLovePriority: '两者尽量平衡',
    nearTermFocus: '希望尽快稳定成家',
  });
  const fit = careerStage.scoreCareerStageFit(a, b);
  ok(fit.score >= 85, `同频阶段分应高，实际 ${fit.score}`);
  ok(fit.reasons.some((r) => r.includes('同频') || r.includes('一致')), '应有同频/一致理由');
}

console.log('[test] busy + love priority conflict');
{
  const a = member({
    name: '冲刺方',
    workPace: '创业或高波动节奏',
    careerLovePriority: '事业阶段优先',
    nearTermFocus: '创业或事业冲刺期',
  });
  const b = member({
    name: '成家方',
    gender: '男',
    workPace: '规律稳定，较少加班',
    careerLovePriority: '感情与生活优先',
    nearTermFocus: '希望尽快稳定成家',
  });
  const fit = careerStage.scoreCareerStageFit(a, b);
  ok(fit.score <= 55, `冲突阶段分应偏低，实际 ${fit.score}`);
  ok((fit.warnings || []).length > 0, '应有陪伴/成家冲突警告');
}

console.log('[test] nearTermFocus settle vs self');
{
  const a = member({
    nearTermFocus: '希望尽快稳定成家',
    workPace: '偶有加班或出差',
    careerLovePriority: '两者尽量平衡',
  });
  const b = member({
    gender: '男',
    nearTermFocus: '先提升自己，再谈长期',
    workPace: '偶有加班或出差',
    careerLovePriority: '看阶段灵活调整',
  });
  const fit = careerStage.scoreCareerStageFit(a, b);
  ok(fit.score < 70, `成家 vs 先提升应有折损，实际 ${fit.score}`);
  ok(fit.warnings.some((w) => w.includes('成家') || w.includes('冲刺') || w.includes('提升')), '应提示成家节奏冲突');
}

console.log('[test] valuesFit integrates career stage');
{
  const a = member({
    name: '甲',
    gender: '女',
    workPace: '规律稳定，较少加班',
    careerLovePriority: '感情与生活优先',
    nearTermFocus: '深耕本地，稳定发展',
  });
  const b = member({
    name: '乙',
    gender: '男',
    workPace: '经常加班或出差',
    careerLovePriority: '事业阶段优先',
    nearTermFocus: '创业或事业冲刺期',
  });
  const values = partnerMatching.scoreValuesFit(a, b);
  ok(typeof values.score === 'number', `valuesFit 返回分数 ${values.score}`);
  ok(
    values.reasons.some((r) => /工作节奏|事业感情|轻重心|陪伴|成家|冲刺/.test(r)),
    'valuesFit reasons 应包含职业阶段分析'
  );
}

console.log('[test] marriage analysis has careerStage dimension');
{
  const a = member({
    name: '甲',
    workPace: '规律稳定，较少加班',
    careerLovePriority: '两者尽量平衡',
    nearTermFocus: '深耕本地，稳定发展',
  });
  const b = member({
    name: '乙',
    gender: '男',
    workPace: '规律稳定，较少加班',
    careerLovePriority: '两者尽量平衡',
    nearTermFocus: '希望尽快稳定成家',
  });
  const analysis = marriage.buildMarriageMatchAnalysis(a, b, {
    prefsResult: { score: 80, reasons: [], hardFail: false },
    criticalResult: { hardFail: false, warnings: [], reasons: [] },
    pairCompat: null,
  });
  const careerDim = (analysis.valuesDimensions || []).find((d) => d.key === 'careerStage');
  ok(!!careerDim, '应有 careerStage 维度');
  ok(careerDim.score >= 70, `合拍阶段维度分应较高，实际 ${careerDim.score}`);
}

console.log('[test] AI hints');
{
  const m = member({
    workPace: '偶有加班或出差',
    careerLovePriority: '事业阶段优先',
    nearTermFocus: '可能工作调动或城市变化',
  });
  const hints = careerStage.careerStageHintsForAi(m);
  ok(hints.paceLabel === '偶有加班', `paceLabel=${hints.paceLabel}`);
  ok(hints.priorityLabel === '事业优先', `priorityLabel=${hints.priorityLabel}`);
  ok(hints.focusLabel === '可能调动', `focusLabel=${hints.focusLabel}`);
}

console.log('PASS: career stage matching');
