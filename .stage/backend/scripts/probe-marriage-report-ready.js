/**
 * 检测一位会员资料是否足以支撑完整婚恋分析，并试跑报告。
 */
require('../load-env');
const members = require('../members');
const manage = require('../member-manage');
const careerStage = require('../career-stage-matching');
const softNeed = require('../soft-need-matching');

const HIGH_IMPACT = [
  ['seekingType', (m) => m.match?.seekingType],
  ['acceptLongDistance', (m) => m.match?.acceptLongDistance],
  ['marriagePlan', (m) => m.match?.marriagePlan],
  ['wantChildren', (m) => m.match?.wantChildren],
  ['workPace', (m) => m.profile?.workPace],
  ['careerLovePriority', (m) => m.profile?.careerLovePriority],
  ['nearTermFocus', (m) => m.profile?.nearTermFocus],
  ['marital', (m) => m.profile?.marital],
  ['children', (m) => m.profile?.children],
  ['appearanceType', (m) => m.profile?.appearanceType],
  ['address', (m) => m.profile?.address],
  ['personalityDesc', (m) => m.values?.personalityDesc],
  ['loveExperience', (m) => m.values?.loveExperience],
  ['sincerityStyle', (m) => m.values?.sincerityStyle],
  ['idealRelationship', (m) => m.values?.idealRelationship],
  ['feelsLovedDesc', (m) => m.values?.feelsLovedDesc],
  ['loveLanguage', (m) => m.values?.loveLanguage],
  ['conflictStyle', (m) => m.values?.conflictStyle],
  ['communicationPace', (m) => m.values?.communicationPace],
  ['familyBoundary', (m) => m.values?.familyBoundary],
  ['moneyStyle', (m) => m.values?.moneyStyle],
];

const PROFILE_KEYS = [
  'name', 'gender', 'birthYear', 'city', 'address', 'hometown', 'height', 'education',
  'occupation', 'industry', 'income', 'workPace', 'careerLovePriority', 'nearTermFocus',
  'marital', 'children', 'housing', 'car', 'smoking', 'drinking',
  'sleepSchedule', 'dietHabit', 'fitnessHabit', 'petAttitude', 'socialHabit',
  'appearanceType', 'mbti',
];

const VALUE_KEYS = [
  'personalityTags', 'personalityDesc', 'feelsLovedDesc', 'feelsInsecureDesc',
  'loveExperience', 'sincerityStyle', 'relationshipInsight', 'idealRelationship',
  'hobbies', 'loveLanguage', 'conflictStyle', 'communicationPace', 'familyBoundary', 'moneyStyle',
];

const MATCH_KEYS = ['seekingType', 'acceptLongDistance', 'marriagePlan', 'wantChildren'];

function filled(v) {
  if (Array.isArray(v)) return v.filter(Boolean).length > 0;
  if (v == null) return false;
  return String(v).trim() !== '';
}

function coverage(member) {
  const p = member.profile || {};
  const v = member.values || {};
  const m = member.match || {};
  const pp = m.partnerPrefs || {};
  const missProfile = PROFILE_KEYS.filter((k) => !filled(p[k]));
  const missValues = VALUE_KEYS.filter((k) => !filled(v[k]));
  const missMatch = MATCH_KEYS.filter((k) => !filled(m[k]));
  const missImpact = HIGH_IMPACT.filter(([, pick]) => !filled(pick(member))).map(([k]) => k);
  const hasAssessment = !!(member.assessment?.dimensions || member.assessment?.completedAt);
  const prefBits = [
    pp.ageMin || pp.ageMax, pp.educationMin, pp.incomeMin, pp.cityPreference || pp.preferredCities,
    pp.acceptMarital, (pp.personalityPrefs || []).length, (pp.niceToHave || []).length,
    (pp.appearanceTypePrefs || []).length, (pp.occupationPrefs || []).length,
  ].filter(Boolean).length;
  return {
    completeness: manage.profileCompleteness(member),
    missProfile,
    missValues,
    missMatch,
    missImpact,
    hasAssessment,
    prefBits,
    profileFilled: PROFILE_KEYS.length - missProfile.length,
    profileTotal: PROFILE_KEYS.length,
    valuesFilled: VALUE_KEYS.length - missValues.length,
    valuesTotal: VALUE_KEYS.length,
  };
}

function scoreMember(member) {
  const c = coverage(member);
  let score = c.completeness;
  if (c.hasAssessment) score += 20;
  score += Math.min(10, c.prefBits);
  score -= c.missImpact.length * 2;
  return { member, c, score };
}

async function main() {
  const all = await members.listMembers();
  const list = (all || []).filter((m) => !m.meta?.archived);
  console.log(`会员总数(未归档): ${list.length}`);

  const ranked = list.map(scoreMember).sort((a, b) => b.score - a.score);
  const pick = ranked.find((x) => x.c.hasAssessment && x.c.completeness >= 60)
    || ranked.find((x) => x.c.hasAssessment)
    || ranked[0];

  if (!pick) {
    console.log('无可用会员');
    process.exit(1);
  }

  const m = pick.member;
  const c = pick.c;
  const name = m.profile?.name || m.memberId;
  console.log('\n======= 试分析会员 =======');
  console.log(`${name} (${m.memberId}) · ${m.profile?.gender || '?'} · 完成度 ${c.completeness}%`);
  console.log(`测评: ${c.hasAssessment ? '已完成' : '未完成'} · 择偶偏好项约 ${c.prefBits}`);
  console.log(`资料覆盖: profile ${c.profileFilled}/${c.profileTotal} · values ${c.valuesFilled}/${c.valuesTotal}`);

  console.log('\n--- 高影响字段缺失 ---');
  console.log(c.missImpact.length ? c.missImpact.join('、') : '无（高影响字段齐全）');
  console.log('\n--- 其他缺失 ---');
  console.log('profile:', c.missProfile.join('、') || '无');
  console.log('values:', c.missValues.join('、') || '无');
  console.log('match:', c.missMatch.join('、') || '无');

  const career = careerStage.extractCareerStage(m);
  const soft = softNeed.extractSoftProfile(m);
  console.log('\n--- 职业阶段提取 ---');
  console.log({
    workPace: career.workPace || '未填',
    priority: career.careerLovePriority || '未填',
    focus: career.nearTermFocus || '未填',
  });
  console.log('--- 软性叙事提取 ---');
  console.log({
    hasNarrative: soft.hasNarrative,
    needs: soft.needs,
    insecure: soft.insecure,
    topRoles: Object.entries(soft.roles || {})
      .filter(([, s]) => s >= 28)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([k]) => k),
  });

  const tips = [];
  try {
    const insights = await manage.getMemberAdminInsights(m.memberId);
    if (insights?.profileTips?.length) tips.push(...insights.profileTips);
    else if (insights?.gaps?.length) tips.push(...insights.gaps);
    else if (insights?.tips?.length) tips.push(...insights.tips);
  } catch (e) {
    tips.push(`insights: ${e.message}`);
  }
  console.log('\n--- 主理人资料提示 ---');
  (tips.length ? tips : ['（无额外提示）']).forEach((t) => console.log(' ·', t));

  let assessmentReport = null;
  try {
    assessmentReport = await manage.getMemberAssessmentReport(m.memberId);
  } catch (e) {
    console.log('assessment report error', e.message);
  }
  if (assessmentReport && !assessmentReport.error) {
    console.log('\n--- 测评报告摘要 ---');
    const dims = assessmentReport.dimensions
      || assessmentReport.assessment?.dimensions
      || assessmentReport.report?.dimensions
      || {};
    const top = Object.entries(dims).sort((a, b) => Number(b[1]) - Number(a[1])).slice(0, 6);
    console.log(top.map(([k, v]) => `${k}:${v}`).join(' · ') || '(无维度分数字段)');
    const title = assessmentReport.title || assessmentReport.reportTitle;
    if (title) console.log('title:', title);
    const modules = assessmentReport.modules || assessmentReport.report?.modules;
    if (Array.isArray(modules) && modules.length) {
      console.log('modules:', modules.slice(0, 4).map((x) => x.title || x.name || x.key).join(' · '));
    }
  }

  const gender = m.profile?.gender;
  const opposite = gender === '男' ? '女' : gender === '女' ? '男' : null;
  let partner = null;
  if (opposite) {
    partner = ranked
      .map((x) => x.member)
      .find((o) => o.memberId !== m.memberId && o.profile?.gender === opposite && (o.assessment?.dimensions || o.assessment?.completedAt));
    if (!partner) {
      partner = ranked
        .map((x) => x.member)
        .find((o) => o.memberId !== m.memberId && o.profile?.gender === opposite);
    }
  }

  const readySolo = c.hasAssessment && c.missImpact.length <= 4 && c.completeness >= 70;
  console.log('\n======= 完整婚恋报告可行性 =======');
  console.log('单人画像/测评报告:', c.hasAssessment ? '可生成' : '资料可生成弱画像，缺测评则深度不足');
  console.log('完整双人婚恋分析报告:', readySolo
    ? '本会员侧资料基本够用，需再配一位异性会员'
    : `本会员侧仍有缺口（高影响缺失 ${c.missImpact.length} 项，完成度 ${c.completeness}%）`);

  if (partner) {
    console.log(`\n试配对对象: ${partner.profile?.name || partner.memberId} (${partner.memberId})`);
    const scored = manage.scorePairRuleOnly(m, partner);
    const analysis = scored.marriageAnalysis || scored.analysis || {};
    const dims = analysis.valuesDimensions || scored.valuesDimensions || [];
    const report = scored.matchSuggestion?.standardReport || scored.standardReport || {};
    console.log('\n--- 双人婚恋分析试跑 ---');
    console.log({
      score: scored.score ?? analysis.finalScore,
      level: scored.recommendationLevel || analysis.recommendationLevel || report.scoreLevel,
      confidence: analysis.confidence || scored.confidence || report.confidence,
      hard: analysis.hardScreen?.status || report.hardStatus,
      grade: report.matchGrade || scored.matchGrade,
    });
    const careerDim = dims.find((d) => d.key === 'careerStage');
    const softDim = dims.find((d) => d.key === 'softNeed');
    if (careerDim) console.log('职业阶段维度:', careerDim.score, '|', careerDim.conclusion, '|', careerDim.evidence);
    if (softDim) console.log('软性需求维度:', softDim.score, '|', softDim.conclusion);
    console.log('\n维度一览:');
    dims.slice(0, 12).forEach((d) => {
      console.log(` · ${d.label || d.key}: ${d.score} — ${d.conclusion || ''}`);
    });
    const advantages = report.advantages || scored.advantages || analysis.advantages;
    const risks = report.risks || scored.risks || analysis.risks;
    if (advantages?.length) {
      console.log('\n优势:');
      advantages.slice(0, 5).forEach((x) => console.log(' +', typeof x === 'string' ? x : x.text || JSON.stringify(x)));
    }
    if (risks?.length) {
      console.log('\n风险:');
      risks.slice(0, 5).forEach((x) => console.log(' !', typeof x === 'string' ? x : x.text || JSON.stringify(x)));
    }
    const md = report.markdown || analysis.reportMarkdown || scored.reportMarkdown;
    if (md) {
      console.log('\n======= 报告 Markdown（节选） =======');
      console.log(String(md).slice(0, 2200));
    } else {
      console.log('\n(无 markdown，keys=', Object.keys(scored).join(','), ')');
      if (scored.matchSuggestion) console.log('matchSuggestion keys', Object.keys(scored.matchSuggestion));
    }
  } else {
    console.log('\n未找到异性候选，仅完成单人侧可行性检测');
  }

  console.log('\nDONE');
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
