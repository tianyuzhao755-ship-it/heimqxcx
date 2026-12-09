/**
 * 婚恋匹配逻辑：先硬筛，再按长期关系适配度加权评分。
 * 该模块只使用资料中能找到的证据；字段缺失时标记不确定并降低可信度。
 */

const partnerMatching = require('./partner-matching');
const prefCompleteness = require('./partner-pref-completeness');
const assessment = require('./assessment');
const lifestyleFields = require('./lifestyle-fields');

const MATCH_WEIGHTS = {
  hard: 0.18,
  partnerSatisfaction: 0.18,
  assessment: 0.18,
  values: 0.16,
  relationshipGoal: 0.10,
  personality: 0.08,
  lifestyle: 0.06,
  softTags: 0.04,
  interests: 0.02,
};

const HIGH_IMPACT_FIELDS = [
  { key: 'seekingType', label: '是否以结婚/长期关系为目标', pick: (m) => m.match?.seekingType },
  { key: 'acceptLongDistance', label: '是否接受异地', pick: (m) => m.match?.acceptLongDistance },
  { key: 'marriagePlan', label: '婚姻推进计划', pick: (m) => m.match?.marriagePlan },
  { key: 'wantChildren', label: '是否要孩子', pick: (m) => m.match?.wantChildren },
  { key: 'workPace', label: '工作节奏', pick: (m) => m.profile?.workPace },
  { key: 'careerLovePriority', label: '事业与感情优先级', pick: (m) => m.profile?.careerLovePriority },
  { key: 'nearTermFocus', label: '近几年轻重心', pick: (m) => m.profile?.nearTermFocus },
  { key: 'marital', label: '婚史', pick: (m) => m.profile?.marital },
  { key: 'children', label: '子女情况', pick: (m) => m.profile?.children },
  { key: 'personalityDesc', label: '自我描述', pick: (m) => m.values?.personalityDesc },
  { key: 'loveExperience', label: '恋爱经历', pick: (m) => m.values?.loveExperience },
  { key: 'sincerityStyle', label: '真诚相处期待', pick: (m) => m.values?.sincerityStyle },
  { key: 'idealRelationship', label: '理想相处', pick: (m) => m.values?.idealRelationship },
  { key: 'feelsLovedDesc', label: '感受到被爱', pick: (m) => m.values?.feelsLovedDesc },
  { key: 'loveLanguage', label: '情感表达方式', pick: (m) => m.values?.loveLanguage },
  { key: 'conflictStyle', label: '冲突处理方式', pick: (m) => m.values?.conflictStyle },
  { key: 'communicationPace', label: '沟通与相处节奏', pick: (m) => m.values?.communicationPace },
  { key: 'familyBoundary', label: '家庭边界偏好', pick: (m) => m.values?.familyBoundary },
  { key: 'moneyStyle', label: '金钱安排偏好', pick: (m) => m.values?.moneyStyle },
];

/**
 * 核心匹配字段：决定“这场匹配有没有足够依据”，缺失才真正影响可信度。
 * 叙述类字段（恋爱经历、理想相处等）是加分证据，不是匹配前提。
 */
const CORE_MATCH_FIELDS = [
  { key: 'gender', label: '性别', pick: (m) => m.profile?.gender },
  { key: 'age', label: '年龄', pick: (m) => partnerMatching.getAge(m) },
  { key: 'city', label: '城市', pick: (m) => m.profile?.city },
  { key: 'marital', label: '婚史', pick: (m) => m.profile?.marital },
  { key: 'children', label: '子女情况', pick: (m) => m.profile?.children },
  { key: 'seekingType', label: '交往目标', pick: (m) => m.match?.seekingType },
  { key: 'marriagePlan', label: '婚姻计划', pick: (m) => m.match?.marriagePlan },
  { key: 'wantChildren', label: '生育意愿', pick: (m) => m.match?.wantChildren },
  {
    key: 'agePref',
    label: '择偶年龄',
    pick: (m) => {
      const p = getPrefs(m);
      return p.ageMin != null || p.ageMax != null;
    },
  },
  {
    key: 'heightPref',
    label: '择偶身高',
    pick: (m) => {
      const p = getPrefs(m);
      return p.heightMin != null || p.heightMax != null;
    },
  },
  {
    key: 'cityPref',
    label: '地域偏好',
    pick: (m) => {
      const p = getPrefs(m);
      return !!(p.cityPreference || p.preferredCities);
    },
  },
];

/** 缺少即真正降低可信度的硬信息（不包含叙述类字段） */
const CRITICAL_CORE_KEYS = new Set(['marital', 'children', 'seekingType', 'marriagePlan', 'wantChildren']);
/** 影响匹配精度、但不应把候选一票压到低分的深度信息 */
const IMPORTANT_DEPTH_KEYS = new Set([
  'workPace', 'careerLovePriority', 'nearTermFocus',
  'conflictStyle', 'communicationPace', 'personalityDesc',
]);

const DOMAIN_KEYWORDS = {
  relationship: ['长期', '稳定', '结婚', '婚姻', '认真', '忠诚', '信任', '陪伴', '成长', '边界', '平等', '真诚', '承诺'],
  family: ['家庭', '父母', '小家庭', '边界', '顾家', '原生家庭', '婚后', '家务', '照顾'],
  money: ['钱', '消费', '储蓄', '存钱', 'AA', '财务', '共同账户', '投资', '理财', '买房', '经济', '收入'],
  career: ['事业', '工作', '职业', '上进', '规划', '稳定', '忙碌', '加班', '创业', '成长'],
  life: ['作息', '周末', '宅家', '户外', '社交', '运动', '旅行', '生活', '自律', '健康', '朋友', '家务'],
  conflict: ['沟通', '冷战', '冷暴力', '争吵', '情绪', '复盘', '道歉', '解决', '尊重', '边界'],
  intimacy: ['陪伴', '安全感', '亲密', '表达', '仪式感', '空间', '分享', '依赖', '黏', '边界', '被爱', '不安'],
  communication: ['聊天', '消息', '文字', '见面', '分享', '慢热', '高频', '回复', '沟通', '交流'],
};

const CONFLICT_PAIRS = {
  relationship: [['结婚', '随缘'], ['长期', '不设限'], ['稳定', '同频社交'], ['坦诚', '先做朋友']],
  family: [['小家庭', '父母参与'], ['边界', '妈宝'], ['顾家', '高自由']],
  money: [['AA', '共同财务'], ['节俭', '高消费'], ['储蓄', '及时行乐']],
  career: [
    ['事业优先', '陪伴优先'],
    ['事业阶段优先', '感情与生活优先'],
    ['稳定', '创业'],
    ['忙碌', '不能接受忙'],
    ['经常加班', '规律稳定'],
    ['创业', '稳定成家'],
    ['事业冲刺', '感情与生活优先'],
    ['可能工作调动', '深耕本地'],
    ['先提升自己', '希望尽快稳定成家'],
  ],
  life: [['宅家', '社交达人'], ['规律', '夜猫'], ['户外', '宅家']],
  conflict: [['沟通', '冷战'], ['复盘', '逃避'], ['情绪稳定', '冷暴力']],
  intimacy: [['高陪伴', '独立空间'], ['黏', '不粘人'], ['表达', '慢热']],
  communication: [['高频聊天', '见面为主'], ['文字慢热', '有事没事都想分享'], ['适度交流', '高频']],
};

function clamp(n, min = 0, max = 100) {
  const x = Number.isFinite(n) ? n : min;
  return Math.max(min, Math.min(max, Math.round(x)));
}

function getPrefs(member) {
  return partnerMatching.getPartnerPrefs(member || {});
}

function getName(member, fallback) {
  return member?.profile?.name || member?.memberId || fallback;
}

function cleanText(value) {
  if (value == null) return '';
  if (Array.isArray(value)) return value.map(cleanText).filter(Boolean).join('、');
  return String(value).trim();
}

function joinDefined(...parts) {
  return parts.map(cleanText).filter(Boolean).join('；');
}

function listFromText(value) {
  if (Array.isArray(value)) return value.map(cleanText).filter(Boolean);
  return cleanText(value)
    .split(/[、，,；;\n/|]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function quote(value, max = 44) {
  const s = cleanText(value);
  if (!s) return '';
  return s.length > max ? `${s.slice(0, max)}...` : s;
}

function normalizeText(value) {
  return partnerMatching.semantic.normalizeText(value);
}

function positiveKeywords(text, keywords) {
  return (keywords || []).filter((kw) => termPresent(text, kw));
}

function includesAny(text, keywords) {
  const n = normalizeText(text);
  return (keywords || []).filter((kw) => n.includes(normalizeText(kw)));
}

function hasLocalNegation(text, term) {
  const n = normalizeText(text);
  const t = normalizeText(term);
  const idx = n.indexOf(t);
  if (idx < 0) return false;
  const before = n.slice(Math.max(0, idx - 6), idx);
  return /不|无|没|未|拒|勿|讨厌|忌|反感|不能接受|不接受/.test(before);
}

function termPresent(text, term) {
  const n = normalizeText(text);
  const t = normalizeText(term);
  if (!t || !n.includes(t)) return false;
  return !hasLocalNegation(text, term);
}

function pickDomainText(member, domains) {
  const v = member?.values || {};
  const m = member?.match || {};
  const p = member?.profile || {};
  const sources = [];
  if (domains.includes('relationship')) sources.push(m.seekingType, m.marriagePlan, v.loveExperience, v.sincerityStyle, v.relationshipInsight, v.idealRelationship);
  if (domains.includes('family')) sources.push(v.familyBoundary);
  if (domains.includes('money')) sources.push(v.moneyStyle);
  if (domains.includes('career')) {
    sources.push(p.occupation, p.industry, p.workPace, p.careerLovePriority, p.nearTermFocus);
  }
  if (domains.includes('life')) sources.push(v.hobbies, p.smoking, p.drinking);
  if (domains.includes('conflict')) sources.push(v.conflictStyle);
  if (domains.includes('intimacy')) sources.push(v.loveLanguage, v.feelsLovedDesc, v.feelsInsecureDesc);
  if (domains.includes('communication')) sources.push(v.communicationPace, v.idealRelationship, v.personalityDesc);

  const keywords = domains.flatMap((d) => DOMAIN_KEYWORDS[d] || []);
  return sources
    .map(cleanText)
    .filter((s) => s && (!keywords.length || includesAny(s, keywords).length))
    .join('；');
}

function evidenceLine(member, label, value) {
  const v = quote(value);
  return v ? `${getName(member, '一方')}「${label}：${v}」` : '';
}

function scoreLabel(score) {
  if (score >= 90) return '高度一致';
  if (score >= 80) return '基本同频';
  if (score >= 70) return '部分匹配';
  if (score >= 60) return '存在差异，需确认';
  if (score >= 40) return '冲突较大';
  return '严重冲突';
}

function hasAssessment(member) {
  return !!member?.assessment?.dimensions;
}

function avgAssessmentReliability(member) {
  const rel = member?.assessment?.reliability || {};
  const vals = Object.values(rel).map(Number).filter(Number.isFinite);
  return vals.length ? avg(vals, 40) : 0;
}

function assessmentReadiness(a, b) {
  const aDone = hasAssessment(a);
  const bDone = hasAssessment(b);
  const relA = avgAssessmentReliability(a);
  const relB = avgAssessmentReliability(b);
  const lowReliability = (aDone && relA < 70) || (bDone && relB < 70);
  let status = 'none';
  if (aDone && bDone) status = lowReliability ? 'lowReliability' : 'complete';
  else if (aDone || bDone) status = 'partial';
  return {
    status,
    aDone,
    bDone,
    relA,
    relB,
    missing: [
      !aDone ? `${getName(a, '甲方')}未完成煤球测评` : '',
      !bDone ? `${getName(b, '乙方')}未完成煤球测评` : '',
      lowReliability ? '测评题量/信度不足，建议补测新版题库' : '',
    ].filter(Boolean),
  };
}

function displayValue(value, fallback = '未填写') {
  const s = cleanText(value);
  return s || fallback;
}

function formatMemberFact(member) {
  const p = member?.profile || {};
  const m = member?.match || {};
  return [
    p.age || partnerMatching.getAge(member) ? `${p.age || partnerMatching.getAge(member)}岁` : '',
    p.city,
    p.marital ? `婚史${p.marital}` : '',
    p.children ? `子女${p.children}` : '',
    p.smoking ? `吸烟${p.smoking}` : '',
    p.drinking ? `饮酒${p.drinking}` : '',
    m.seekingType ? `寻找${m.seekingType}` : '',
    m.wantChildren ? `生育意愿${m.wantChildren}` : '',
  ].filter(Boolean).join('，') || '基础资料较少';
}

function buildRequirementBrief(member) {
  const prefs = getPrefs(member);
  const match = member?.match || {};
  const values = member?.values || {};
  const hard = [];
  const soft = [];

  if (prefs.ageMin != null || prefs.ageMax != null) hard.push(`年龄${prefs.ageMin ?? '?'}-${prefs.ageMax ?? '?'}岁`);
  if (prefs.heightMin != null || prefs.heightMax != null) hard.push(`身高${prefs.heightMin ?? '?'}-${prefs.heightMax ?? '?'}cm`);
  if (prefs.educationMin && !partnerMatching.isOpenPreference(prefs.educationMin)) {
    hard.push(`学历${prefs.educationMin}及以上`);
  }
  if (prefs.incomeMin && !partnerMatching.isOpenPreference(prefs.incomeMin)) {
    hard.push(`收入${prefs.incomeMin}及以上`);
  }
  if (prefs.cityPreference || prefs.preferredCities || match.acceptLongDistance) {
    const cityBits = [
      partnerMatching.isOpenPreference(prefs.cityPreference) ? '' : prefs.cityPreference,
      prefs.preferredCities,
      match.acceptLongDistance ? `异地${match.acceptLongDistance}` : '',
    ].filter(Boolean);
    if (cityBits.length) hard.push(`地域${cityBits.join(' / ')}`);
  }
  if (prefs.acceptMarital && !partnerMatching.isOpenPreference(prefs.acceptMarital)) {
    hard.push(`婚史${prefs.acceptMarital}`);
  }
  if (prefs.acceptPartnerChildren && prefs.acceptPartnerChildren !== '看情况') {
    hard.push(`子女${prefs.acceptPartnerChildren}`);
  }
  if (prefs.smokingTolerance && !partnerMatching.isOpenPreference(prefs.smokingTolerance)) {
    hard.push(`吸烟${prefs.smokingTolerance}`);
  }
  if (prefs.drinkingTolerance && !partnerMatching.isOpenPreference(prefs.drinkingTolerance)) {
    hard.push(`饮酒${prefs.drinkingTolerance}`);
  }
  if (prefs.housingPref && !partnerMatching.isOpenPreference(prefs.housingPref)) {
    hard.push(`住房${prefs.housingPref}`);
  }
  if (prefs.carPref && !partnerMatching.isOpenPreference(prefs.carPref)) {
    hard.push(`车辆${prefs.carPref}`);
  }
  if (match.seekingType) soft.push(`关系目标：${match.seekingType}`);
  if (match.marriagePlan) soft.push(`婚姻规划：${match.marriagePlan}`);
  if (match.wantChildren) soft.push(`生育意愿：${match.wantChildren}`);
  if (prefs.personalityPrefs?.length) soft.push(`性格偏好：${prefs.personalityPrefs.join('、')}`);
  if (values.hobbies) soft.push(`兴趣爱好：${values.hobbies}`);
  const softKeywords = partnerMatching.softNeedMatching?.softNeedKeywordsForAi?.(member);
  if (softKeywords?.roleHints?.length) soft.push(`情感角色：${softKeywords.roleHints.join('、')}`);
  if (softKeywords?.narrativeSnippets?.length) soft.push(`叙事线索：${softKeywords.narrativeSnippets.slice(0, 2).join(' / ')}`);
  if (partnerMatching.filterActivePrefs(prefs.occupationPrefs || []).length) {
    soft.push(`单位性质偏好：${partnerMatching.filterActivePrefs(prefs.occupationPrefs).join('、')}`);
  }
  if ((prefs.niceToHave || []).length) soft.push(`加分项：${prefs.niceToHave.join('、')}`);

  return {
    hard: [...new Set(hard)],
    soft: [...new Set(soft)],
    dealBreakers: [],
  };
}

function buildMemberLanguageProfile(member) {
  const values = member?.values || {};
  const match = member?.match || {};
  const req = buildRequirementBrief(member);
  return {
    name: getName(member, '会员'),
    factSummary: formatMemberFact(member),
    hardRequirements: req.hard,
    softPreferences: req.soft,
    dealBreakers: req.dealBreakers,
    relationshipText: joinDefined(match.seekingType, match.marriagePlan, match.wantChildren, values.loveExperience, values.sincerityStyle),
    valuesText: joinDefined(values.personalityDesc, values.idealRelationship, values.relationshipInsight, values.feelsLovedDesc, values.feelsInsecureDesc),
    personalityText: joinDefined(values.personalityTags, values.personalityDesc),
    lifestyleText: joinDefined(values.hobbies, values.communicationPace),
    introText: joinDefined(values.personalityDesc, values.idealRelationship),
  };
}

function rowNarrative(seekerName, candidateName, row) {
  const req = displayValue(row.requirement, '未明确要求');
  const actual = displayValue(row.actual, '对方未填写');
  const status = displayValue(row.satisfied, '不确定');
  const note = row.note ? `；说明：${row.note}` : '';
  return `${seekerName}对${candidateName}的${row.item}要求是「${req}」，${candidateName}实际情况是「${actual}」，判断为「${status}」${note}`;
}

function hardRowsToNarratives(hardScreen, a, b) {
  const nameA = getName(a, 'A');
  const nameB = getName(b, 'B');
  const important = (row) => row.satisfied && row.satisfied !== '未设置';
  const aToB = (hardScreen.aToBRows || []).filter(important).map((row) => rowNarrative(nameA, nameB, row));
  const bToA = (hardScreen.bToARows || []).filter(important).map((row) => rowNarrative(nameB, nameA, row));
  return { aToB, bToA };
}

function buildValueClientLine(dim) {
  const evidence = dim.evidence || (dim.optional ? '该项为用户文字参考，当前不作为三观缺失判断' : '资料不足');
  const risk = dim.score < 70 || dim.confidence === '低'
    ? `需要注意：${dim.optional && !dim.hasEvidence ? '未发现明确冲突，仅建议面谈时顺带确认' : dim.risk}`
    : `可转述为：双方在${dim.label}上${dim.conclusion}。`;
  return `${dim.label}${dim.score}分，结论为「${dim.conclusion}」。双方实际表达：${evidence}。${risk}`;
}

function formatListOrUnset(list, fallback = '未明确设置') {
  return (list || []).filter(Boolean).join('、') || fallback;
}

function buildRelationshipClientLine(label, dim) {
  if (!dim) return '';
  const prefix = dim.confidence === '低'
    ? `${label}资料还不完整`
    : `${label}${dim.score}分`;
  return `${prefix}，结论为「${dim.conclusion}」。双方实际表达：${dim.evidence || '资料不足'}。需要红娘说明的是：${dim.risk}`;
}

function isHardConflict(row) {
  return ['不满足', '部分冲突'].includes(row?.satisfied);
}

function isHardUncertain(row) {
  return row?.satisfied === '不确定';
}

function buildSoftPreferenceLine(nameA, profileA, nameB, profileB) {
  const aSoft = formatListOrUnset(profileA.softPreferences, '未填写更多软性偏好');
  const bSoft = formatListOrUnset(profileB.softPreferences, '未填写更多软性偏好');
  return `关系、性格与兴趣偏好方面：${nameA}表达的是「${aSoft}」；${nameB}表达的是「${bSoft}」。这些内容作为推进节奏、相处期待和日常话题参考，不替代基础门槛核对。`;
}

function buildClientFacingAnalysis(a, b, analysis) {
  const nameA = getName(a, 'A');
  const nameB = getName(b, 'B');
  const profileA = buildMemberLanguageProfile(a);
  const profileB = buildMemberLanguageProfile(b);
  const hardNarratives = hardRowsToNarratives(analysis.hardScreen, a, b);
  const strongDims = (analysis.valuesDimensions || [])
    .filter((d) => d.score >= 80 && d.confidence !== '低')
    .slice(0, 3);
  const weakDims = (analysis.valuesDimensions || [])
    .filter((d) => d.score < 60 || (!d.optional && (d.score < 70 || d.confidence === '低')))
    .slice(0, 4);

  const recommendationCopy = [];
  recommendationCopy.push(`可以这样介绍：${nameA}和${nameB}的综合匹配分为${analysis.finalScore}分，推荐等级是「${analysis.recommendationLevel}」。${analysis.summary}`);
  recommendationCopy.push(`硬性条件方面：${nameA}的主要要求是「${formatListOrUnset(profileA.hardRequirements)}」，${nameB}的实际情况是「${profileB.factSummary}」；${nameB}的主要要求是「${formatListOrUnset(profileB.hardRequirements)}」，${nameA}的实际情况是「${profileA.factSummary}」。当前硬筛结论为「${analysis.hardScreen.status}」。`);
  recommendationCopy.push(buildSoftPreferenceLine(nameA, profileA, nameB, profileB));
  if (analysis.relationshipGoal) recommendationCopy.push(buildRelationshipClientLine('关系目标/婚恋观', analysis.relationshipGoal));
  if (analysis.childbearing && analysis.childbearing.confidence !== '低') recommendationCopy.push(buildRelationshipClientLine('生育观', analysis.childbearing));
  for (const dim of strongDims) {
    recommendationCopy.push(buildValueClientLine(dim));
  }
  if (analysis.personality?.score >= 70) {
    recommendationCopy.push(`相处模式方面：系统评估为${analysis.personality.score}分。依据是${analysis.personality.evidence}。这说明双方在情绪稳定、沟通或边界感上有一定适配基础。`);
  }
  const pref = analysis.preferenceFit || {};
  const personalityHits = formatSemanticHits(pref.personalityHits || [], 4);
  const softHits = formatSemanticHits(pref.softHits || [], 4);
  if (personalityHits.length || softHits.length) {
    recommendationCopy.push(`双向软偏好方面：${personalityHits.length ? `性格期待命中「${personalityHits.join('、')}」` : '性格期待资料较少'}；${softHits.length ? `加分项/兴趣命中「${softHits.join('、')}」` : '加分项暂未形成明显命中'}。这些点适合作为红娘介绍时的沟通亮点。`);
  }
  if (analysis.lifestyle?.score >= 70) {
    recommendationCopy.push(`生活方式方面：系统评估为${analysis.lifestyle.score}分。依据是${(analysis.lifestyle.evidence || []).join('；')}。兴趣爱好只作为日常话题辅助，不单独推导三观一致。`);
  }

  const riskCopy = [];
  const hardRows = [...(analysis.hardScreen.aToBRows || []), ...(analysis.hardScreen.bToARows || [])];
  const hardRiskRows = hardRows.filter(isHardConflict);
  const hardUncertainRows = hardRows.filter(isHardUncertain);
  for (const row of hardRiskRows) {
    const direction = (analysis.hardScreen.aToBRows || []).includes(row)
      ? [nameA, nameB]
      : [nameB, nameA];
    riskCopy.push(`硬性要求未完全满足：${rowNarrative(direction[0], direction[1], row)}`);
  }
  for (const row of hardUncertainRows.slice(0, 3)) {
    const direction = (analysis.hardScreen.aToBRows || []).includes(row)
      ? [nameA, nameB]
      : [nameB, nameA];
    riskCopy.push(`资料待确认：${rowNarrative(direction[0], direction[1], row)}`);
  }
  for (const dim of weakDims) {
    if (dim.optional && dim.source !== 'assessment') continue;
    riskCopy.push(dim.confidence === '低'
      ? `资料待确认｜${buildValueClientLine(dim)}`
      : `三观/长期关系风险｜${buildValueClientLine(dim)}`);
  }
  for (const risk of (analysis.risks || []).filter((r) => r.level !== '低').slice(0, 5)) {
    riskCopy.push(`${risk.level}风险｜${risk.dimension}：${risk.manifestation}。影响：${risk.impact}。建议：${risk.advice}。`);
  }
  if (pref.missing?.length && (pref.personalityHits || []).length === 0 && (pref.softHits || []).length === 0) {
    riskCopy.push(`软偏好待确认：${pref.missing.slice(0, 4).join('、')}，当前资料中未找到明显对应，不作为扣分硬伤，但建议介绍前问清是否介意。`);
  }
  for (const cap of analysis.caps || []) {
    riskCopy.push(`因为${cap.reason}，系统把综合分上限控制在${cap.cap}分以内，避免被兴趣、城市或学历等表层信息拉高。`);
  }
  if (!riskCopy.length) {
    riskCopy.push('现有资料暂未识别出高风险冲突，但仍建议见面前确认关系目标、生育意愿和硬性择偶条件。');
  }

  return {
    memberA: profileA,
    memberB: profileB,
    hardRequirementNarratives: hardNarratives,
    recommendationCopy: [...new Set(recommendationCopy)].slice(0, 8),
    riskCopy: [...new Set(riskCopy)].slice(0, 10),
    valueCopy: (analysis.valuesDimensions || []).map(buildValueClientLine),
    preferenceCopy: {
      personalityHits,
      softHits,
      missing: pref.missing || [],
    },
    customerIntro: `${nameA}：${profileA.factSummary}。${nameB}：${profileB.factSummary}。本次匹配重点看长期关系目标、硬性要求、三观表达、相处模式和生活方式，不用兴趣或学历直接推导三观一致。`,
  };
}

function confidenceByEvidence(aKnown, bKnown, score) {
  if (aKnown && bKnown && score >= 80) return '高';
  if (aKnown && bKnown) return '中';
  if (aKnown || bKnown) return '低';
  return '低';
}

function scoreDomainText(label, a, b, domains, opts = {}) {
  const nameA = getName(a, 'A');
  const nameB = getName(b, 'B');
  const textA = opts.textA != null ? cleanText(opts.textA) : pickDomainText(a, domains);
  const textB = opts.textB != null ? cleanText(opts.textB) : pickDomainText(b, domains);
  const keywords = domains.flatMap((d) => DOMAIN_KEYWORDS[d] || []);
  const conflictPairs = domains.flatMap((d) => CONFLICT_PAIRS[d] || []);

  if (!textA && !textB) {
    return {
      key: opts.key,
      label,
      score: opts.emptyScore ?? 58,
      conclusion: '现有字段未形成明确判断',
      evidence: '现有三观/自述字段中未识别到该维度的明确表达',
      risk: '资料不足，不能据此推导双方同频，建议红娘面谈补充确认',
      confidence: '低',
      hasEvidence: false,
      optional: opts.optional !== false,
    };
  }
  if (!textA || !textB) {
    const missing = !textA ? nameA : nameB;
    const known = textA || textB;
    return {
      key: opts.key,
      label,
      score: opts.oneMissingScore ?? 62,
      conclusion: '单方表达较少',
      evidence: `${missing}未提供明确表达；已知：${quote(known, 70)}`,
      risk: `现有字段只有单方提到${label}，需要补齐后再判断是否同频`,
      confidence: '低',
      hasEvidence: true,
      optional: opts.optional !== false,
    };
  }

  const hitsA = positiveKeywords(textA, keywords);
  const hitsB = positiveKeywords(textB, keywords);
  const shared = hitsA.filter((k) => hitsB.includes(k));
  const conflicts = conflictPairs.filter(([left, right]) => {
    const aLeft = termPresent(textA, left);
    const aRight = termPresent(textA, right);
    const bLeft = termPresent(textB, left);
    const bRight = termPresent(textB, right);
    return (aLeft && bRight) || (aRight && bLeft);
  });

  let score = 70;
  let conclusion = '有资料但仍需面谈校准';
  let risk = '现有表达能对照，但缺少足够细节，不宜过度推断';

  if (conflicts.length) {
    score = 52;
    conclusion = '存在明确差异';
    risk = `可能冲突点：${conflicts.map((p) => p.join(' vs ')).join('、')}`;
  } else if (shared.length >= 2) {
    score = 86;
    conclusion = '基本同频';
    risk = '暂无明显冲突，仍建议用具体场景确认';
  } else if (shared.length === 1) {
    score = 78;
    conclusion = `围绕「${shared[0]}」有交集`;
    risk = '同频点较单一，需要更多场景验证';
  }

  return {
    key: opts.key,
    label,
    score,
    conclusion,
    evidence: `${nameA}：${quote(textA, 72)}；${nameB}：${quote(textB, 72)}`,
    risk,
    confidence: confidenceByEvidence(true, true, score),
    hasEvidence: true,
    optional: opts.optional !== false,
  };
}

function getAssessmentValueProfile(member) {
  const latest = assessment.enrichAssessment(member?.assessment, { member, admin: true });
  return latest?.valueProfile || latest?.report?.valueProfile || latest?.analysis?.valueProfile || null;
}

function getAssessmentDomain(member, key) {
  const profile = getAssessmentValueProfile(member);
  return (profile?.domains || []).find((d) => d.key === key) || null;
}

function scoreAssessmentDomain(label, key, a, b) {
  const da = getAssessmentDomain(a, key);
  const db = getAssessmentDomain(b, key);
  if (!da && !db) return null;
  const nameA = getName(a, 'A');
  const nameB = getName(b, 'B');
  if (!da || !db) {
    const missing = !da ? nameA : nameB;
    const known = da || db;
    return {
      key,
      label,
      score: 56,
      conclusion: '仅单方有测评结论',
      evidence: `${missing}未完成该项测评结论；已知：${known?.label || label}「${known?.conclusion || '待生成'}」`,
      risk: '需要先补齐测评后再判断该维度是否同频',
      confidence: '低',
      hasEvidence: true,
      optional: false,
      source: 'assessment',
    };
  }
  const diff = Math.abs((da.score || 50) - (db.score || 50));
  const sharedTags = (da.tags || []).filter((t) => (db.tags || []).includes(t));
  const score = clamp(96 - diff * 1.2 + sharedTags.length * 4, 35, 96);
  let conclusion = '测评结论基本可磨合';
  if (diff <= 12 || sharedTags.length >= 2) conclusion = '测评结论同频';
  else if (diff >= 30) conclusion = '测评结论差异明显';
  const risk = diff >= 30
    ? `${label}差异${diff}分：${nameA}「${da.conclusion}」，${nameB}「${db.conclusion}」`
    : sharedTags.length
      ? `同频标签：${sharedTags.join('、')}`
      : '无明显冲突，建议结合具体生活场景确认';
  return {
    key,
    label,
    score,
    conclusion,
    evidence: `${nameA}测评：${da.conclusion}（${da.score}分）；${nameB}测评：${db.conclusion}（${db.score}分）`,
    risk,
    confidence: (da.reliability >= 70 && db.reliability >= 70) ? '高' : '中',
    hasEvidence: true,
    optional: false,
    source: 'assessment',
    memberA: da,
    memberB: db,
  };
}

function classifySeeking(raw) {
  const s = cleanText(raw);
  if (!s) return 'unknown';
  if (/结婚|成家|婚姻/.test(s)) return 'marriage';
  if (/长期|稳定|认真/.test(s)) return 'longTerm';
  if (/恋爱/.test(s)) return 'love';
  // 「积极社交」= 主动结识新朋友（偏轻社交）；「煤球随缘，不设限」= 完全开放
  if (/积极社交|主动|广交/.test(s)) return 'casual';
  if (/交朋友|社交|随缘|不设限/.test(s)) return 'casual';
  return 'unknown';
}

function classifyChildrenAttitude(raw) {
  const s = cleanText(raw);
  if (!s) return 'unknown';
  if (/不要|丁克|不想/.test(s)) return 'no';
  if (/要|想要|喜欢孩子/.test(s)) return 'yes';
  if (/看情况|顺其自然|可沟通|不确定/.test(s)) return 'flex';
  return 'unknown';
}

function scoreRelationshipGoal(a, b) {
  const ma = a.match || {};
  const mb = b.match || {};
  const nameA = getName(a, 'A');
  const nameB = getName(b, 'B');
  const typeA = classifySeeking(ma.seekingType);
  const typeB = classifySeeking(mb.seekingType);
  const known = ma.seekingType && mb.seekingType;

  let score = 64;
  let conflict = false;
  let conclusion = '目标信息不足，需确认';
  let risk = '双方长期关系目标尚未完全对齐';

  if (known) {
    const seriousA = ['marriage', 'longTerm', 'love'].includes(typeA);
    const seriousB = ['marriage', 'longTerm', 'love'].includes(typeB);
    if (typeA === 'marriage' && typeB === 'marriage') {
      score = 90;
      conclusion = '婚恋目标高度一致';
      risk = '需继续确认时间表和婚后安排';
    } else if (seriousA && seriousB) {
      score = 82;
      conclusion = '关系目标基本同频';
      risk = '需要确认推进节奏是否一致';
    } else if ((typeA === 'marriage' && typeB === 'casual') || (typeB === 'marriage' && typeA === 'casual')) {
      score = 48;
      conflict = true;
      conclusion = '长期目标存在冲突';
      risk = '一方偏婚姻承诺，另一方偏开放/随缘，可能影响关系建立';
    } else {
      score = 68;
      conclusion = '关系目标表达不够明确';
      risk = '建议先确认是否都愿意进入稳定关系';
    }
  }

  const planA = cleanText(ma.marriagePlan);
  const planB = cleanText(mb.marriagePlan);
  if (planA && planB && !conflict) {
    if (normalizeText(planA) === normalizeText(planB)) score = Math.min(94, score + 6);
    else if (/不急|随缘/.test(planA + planB) && /1|2|年内|尽快/.test(planA + planB)) {
      score = Math.min(score, 62);
      risk = '婚姻时间表可能存在快慢差异';
    }
  }

  return {
    key: 'loveAndMarriage',
    label: '婚恋观',
    score,
    conclusion,
    evidence: [
      evidenceLine(a, '寻找关系', ma.seekingType),
      evidenceLine(b, '寻找关系', mb.seekingType),
      evidenceLine(a, '婚姻规划', ma.marriagePlan),
      evidenceLine(b, '婚姻规划', mb.marriagePlan),
    ].filter(Boolean).join('；') || '双方未明确填写婚恋目标',
    risk,
    confidence: confidenceByEvidence(!!ma.seekingType, !!mb.seekingType, score),
    conflict,
    hasEvidence: !!(ma.seekingType || mb.seekingType || ma.marriagePlan || mb.marriagePlan),
    optional: false,
  };
}

function scoreChildbearing(a, b) {
  const ca = classifyChildrenAttitude(a.match?.wantChildren);
  const cb = classifyChildrenAttitude(b.match?.wantChildren);
  const knownA = ca !== 'unknown';
  const knownB = cb !== 'unknown';
  let score = 62;
  let conflict = false;
  let conclusion = '生育意愿不确定';
  let risk = '需补充是否要孩子、时间点和育儿分工';

  if (knownA && knownB) {
    if (ca === cb && ca !== 'flex') {
      score = 92;
      conclusion = '生育意愿一致';
      risk = '仍需确认时间点和育儿分工';
    } else if (ca === 'flex' || cb === 'flex') {
      score = 76;
      conclusion = '一方态度可沟通';
      risk = '需要尽早确认底线，避免后续反复';
    } else if ((ca === 'yes' && cb === 'no') || (ca === 'no' && cb === 'yes')) {
      score = 28;
      conflict = true;
      conclusion = '生育观严重冲突';
      risk = '是否要孩子是长期关系核心议题，冲突可能直接影响关系稳定';
    }
  }

  return {
    key: 'childbearing',
    label: '生育观',
    score,
    conclusion,
    evidence: [
      evidenceLine(a, '生育意愿', a.match?.wantChildren),
      evidenceLine(b, '生育意愿', b.match?.wantChildren),
    ].filter(Boolean).join('；') || '双方未明确填写生育意愿',
    risk,
    confidence: confidenceByEvidence(knownA, knownB, score),
    conflict,
    hasEvidence: knownA || knownB,
    optional: false,
  };
}

function buildValuesDimensions(a, b, pairCompat) {
  const love = scoreRelationshipGoal(a, b);
  const assessmentValues = buildAssessmentValueDimension(pairCompat);
  const family = scoreAssessmentDomain('生活规划', 'family', a, b)
    || scoreDomainText('生活规划', a, b, ['family'], { key: 'family' });
  const money = scoreAssessmentDomain('金钱观', 'money', a, b) || scoreDomainText('金钱观', a, b, ['money'], {
    key: 'money',
    emptyScore: 58,
    oneMissingScore: 62,
  });
  const career = scoreAssessmentDomain('事业与生活', 'career', a, b)
    || scoreDomainText('事业与生活', a, b, ['career'], {
      key: 'career',
      textA: joinDefined(a.profile?.occupation, a.profile?.industry, a.profile?.workPace, a.profile?.careerLovePriority, a.profile?.nearTermFocus),
      textB: joinDefined(b.profile?.occupation, b.profile?.industry, b.profile?.workPace, b.profile?.careerLovePriority, b.profile?.nearTermFocus),
    });
  const childbearing = scoreChildbearing(a, b);
  const life = scoreAssessmentDomain('生活观', 'life', a, b) || scoreDomainText('生活观', a, b, ['life'], {
    key: 'life',
    textA: joinDefined(a.values?.hobbies, a.profile?.smoking, a.profile?.drinking),
    textB: joinDefined(b.values?.hobbies, b.profile?.smoking, b.profile?.drinking),
  });
  const conflict = scoreAssessmentDomain('靠近方式', 'conflict', a, b) || scoreDomainText('靠近方式', a, b, ['conflict'], {
    key: 'conflict',
    emptyScore: 58,
    oneMissingScore: 62,
  });
  const intimacy = scoreAssessmentDomain('同频吸引力', 'intimacy', a, b)
    || scoreDomainText('同频吸引力', a, b, ['intimacy'], { key: 'intimacy' });
  const communication = scoreDomainText('聊得来/沟通节奏', a, b, ['communication'], {
    key: 'communication',
    emptyScore: 58,
    oneMissingScore: 62,
    textA: joinDefined(a.values?.communicationPace, a.values?.idealRelationship, a.values?.sincerityStyle),
    textB: joinDefined(b.values?.communicationPace, b.values?.idealRelationship, b.values?.sincerityStyle),
  });
  const softNeedFit = partnerMatching.softNeedMatching.scoreSoftNeedFit(a, b);
  const softNeedDim = {
    key: 'softNeed',
    label: '情感叙事/软性需求',
    score: softNeedFit.score,
    conclusion: softNeedFit.score >= 75
      ? '叙事角色互补或同频较好'
      : softNeedFit.score >= 55
        ? '有一定软性契合，需确认相处节奏'
        : '软性需求错位风险偏高',
    confidence: softNeedFit.optional ? '低' : '中',
    evidence: [...(softNeedFit.reasons || []), ...(softNeedFit.warnings || [])].slice(0, 3).join('；')
      || '情感叙事字段不足',
    risk: softNeedFit.warnings?.[0] || '建议面谈确认引导/配合与表达/承接节奏',
    source: 'narrative',
    optional: true,
  };
  const careerStageFit = partnerMatching.careerStageMatching.scoreCareerStageFit(a, b) || {
    score: 58,
    reasons: [],
    warnings: [],
    optional: true,
  };
  const careerStageDim = {
    key: 'careerStage',
    label: '职业/人生阶段',
    score: careerStageFit.score,
    conclusion: careerStageFit.score >= 75
      ? '工作节奏与近期重心较合拍'
      : careerStageFit.score >= 55
        ? '阶段可沟通，需确认陪伴与推进节奏'
        : '事业忙碌度/成家节奏错位风险偏高',
    confidence: careerStageFit.optional ? '低' : '中',
    evidence: [...(careerStageFit.reasons || []), ...(careerStageFit.warnings || [])].slice(0, 3).join('；')
      || '工作节奏/事业感情优先级/近几年轻重心不足',
    risk: careerStageFit.warnings?.[0] || '建议确认加班出差、陪伴时间与近几年轻重心',
    source: 'profile',
    optional: true,
  };
  const dimensions = [love, family, money, career, careerStageDim, childbearing, life, conflict, intimacy, communication, softNeedDim, assessmentValues].filter(Boolean);
  const domainDims = [family, money, career, careerStageDim, life, conflict, intimacy, communication, softNeedDim].filter(Boolean);
  const assessmentDomainDims = domainDims.filter((d) => d.source === 'assessment');
  const textDims = domainDims.filter((d) => d.source !== 'assessment');
  const domainScore = avg(domainDims.map((d) => d.score), 60);
  const textScore = avg(textDims.map((d) => d.score), 60);
  const realityScore = avg([love.score, childbearing.score], 64);
  const score = assessmentValues
    ? clamp(assessmentValues.score * 0.42 + domainScore * 0.33 + realityScore * 0.25)
    : clamp(realityScore * 0.45 + domainScore * 0.55);
  for (const d of textDims) {
    d.optional = true;
    d.evidence = d.evidence ? `${d.evidence}（用户填写，仅作参考）` : '用户填写，仅作参考';
  }
  for (const d of assessmentDomainDims) {
    d.optional = false;
    d.evidence = `${d.evidence}（测试题自动生成）`;
  }
  return { score, dimensions, relationshipGoal: love, childbearing };
}

function avg(nums, fallback = 60) {
  const xs = nums.filter((n) => Number.isFinite(n));
  return xs.length ? clamp(xs.reduce((s, n) => s + n, 0) / xs.length) : fallback;
}

function uniqueList(items) {
  return [...new Set((items || []).map(cleanText).filter(Boolean))];
}

function semanticHitsFromLists(terms, candidate, opts = {}) {
  const ctx = partnerMatching.semantic.buildCandidateContext(candidate || {});
  const hits = [];
  const misses = [];
  const minConfidence = opts.minConfidence ?? 58;
  const matcher = opts.matcher || ((term) => partnerMatching.semantic.matchInText(term, ctx));

  for (const term of uniqueList(terms)) {
    const hit = matcher(term, ctx);
    if (hit?.matched && (hit.confidence || 0) >= minConfidence) {
      hits.push({
        term,
        matched: hit.term || hit.evidence || term,
        confidence: hit.confidence || minConfidence,
        method: hit.method || hit.field || 'semantic',
      });
    } else {
      misses.push(term);
    }
  }
  return {
    hits,
    misses,
    total: uniqueList(terms).length,
  };
}

function formatSemanticHits(hits, limit = 3) {
  return uniqueList((hits || []).map((h) => h.term === h.matched ? h.term : `${h.term}→${h.matched}`)).slice(0, limit);
}

function assessmentGroupFit(pairCompat) {
  const dims = pairCompat?.dimensionBreakdown || [];
  const groups = [
    { key: 'valuesAssessment', label: '价值坐标', dims: ['familyOriented', 'traditional', 'valueIntegrity', 'pragmatic'] },
    { key: 'emotionAssessment', label: '靠近与情绪', dims: ['emotionalStability', 'empathy', 'optimism', 'communicative'] },
    { key: 'personalityAssessment', label: '节奏与能量', dims: ['independent', 'conscientiousness', 'socialEnergy', 'stable', 'adventurous'] },
    { key: 'relationAssessment', label: '靠近方式', dims: ['romantic', 'communicative'] },
  ];
  return groups.map((group) => {
    const rows = dims.filter((d) => group.dims.includes(d.key));
    if (!rows.length) return null;
    const score = avg(rows.map((d) => {
      if (d.fit === '相近') return 90;
      if (d.fit === '可磨合' || d.fit === '尚可') return 76;
      if (d.fit === '需关注') return 62;
      return 48;
    }), 68);
    const strong = rows.filter((d) => d.fit === '相近' || d.fit === '可磨合');
    const watch = rows.filter((d) => d.fit === '需关注' || d.fit === '差异大');
    return {
      key: group.key,
      label: group.label,
      score,
      rows,
      strong,
      watch,
      summary: rows.slice(0, 4).map((d) => `${d.label}${d.scoreA}/${d.scoreB}（${d.fit}）`).join('；'),
    };
  }).filter(Boolean);
}

function buildPreferenceSemanticAnalysis(a, b) {
  const prefsA = getPrefs(a);
  const prefsB = getPrefs(b);
  const hobbyA = listFromText(a.values?.hobbies);
  const hobbyB = listFromText(b.values?.hobbies);

  const aPersonality = semanticHitsFromLists(
    prefsA.personalityPrefs || [],
    b,
    { matcher: (term, ctx) => partnerMatching.semantic.matchPersonalityPref(term, ctx), minConfidence: 60 }
  );
  const bPersonality = semanticHitsFromLists(
    prefsB.personalityPrefs || [],
    a,
    { matcher: (term, ctx) => partnerMatching.semantic.matchPersonalityPref(term, ctx), minConfidence: 60 }
  );
  const aNice = semanticHitsFromLists([...(prefsA.niceToHave || []), ...hobbyA], b);
  const bNice = semanticHitsFromLists([...(prefsB.niceToHave || []), ...hobbyB], a);
  const aHobbyToB = semanticHitsFromLists(hobbyA, b);
  const bHobbyToA = semanticHitsFromLists(hobbyB, a);

  const personalityHits = [...aPersonality.hits, ...bPersonality.hits];
  const softHits = [...aNice.hits, ...bNice.hits];
  const hobbyHits = [...aHobbyToB.hits, ...bHobbyToA.hits];
  const total = aPersonality.total + bPersonality.total + aNice.total + bNice.total;
  const hitTotal = personalityHits.length + softHits.length;
  const score = total ? clamp(58 + (hitTotal / total) * 38) : 66;

  return {
    score,
    aToB: {
      personality: aPersonality,
      niceToHave: aNice,
      hobbies: aHobbyToB,
    },
    bToA: {
      personality: bPersonality,
      niceToHave: bNice,
      hobbies: bHobbyToA,
    },
    personalityHits,
    softHits,
    hobbyHits,
    missing: uniqueList([
      ...aPersonality.misses.map((x) => `${getName(a, 'A')}期待「${x}」`),
      ...bPersonality.misses.map((x) => `${getName(b, 'B')}期待「${x}」`),
      ...aNice.misses.slice(0, 3).map((x) => `${getName(a, 'A')}加分/兴趣「${x}」`),
      ...bNice.misses.slice(0, 3).map((x) => `${getName(b, 'B')}加分/兴趣「${x}」`),
    ]),
  };
}

function buildAssessmentValueDimension(pairCompat) {
  const group = assessmentGroupFit(pairCompat).find((g) => g.key === 'valuesAssessment');
  if (!group) return null;
  const watch = group.watch.map((d) => `${d.label}差${d.diff}分`).join('、');
  return {
    key: 'assessmentValues',
    label: '煤球画像',
    score: group.score,
    conclusion: group.score >= 82 ? '煤球画像高度接近' : group.score >= 70 ? '煤球画像基本可磨合' : '煤球画像存在差异',
    evidence: `${group.summary}（以测评八模块为主）`,
    risk: watch || '暂无明显画像冲突，建议结合面谈确认生活规划与煤球底线',
    confidence: '高',
    hasEvidence: true,
    optional: false,
  };
}

function buildPersonalityAnalysis(a, b, pairCompat, preferenceFit) {
  const dims = pairCompat?.dimensionBreakdown || [];
  const pick = (key) => dims.find((d) => d.key === key);
  const relevant = [
    'stable', 'communicative', 'independent', 'familyOriented',
    'emotionalStability', 'empathy', 'conscientiousness', 'valueIntegrity',
    'socialEnergy',
  ]
    .map(pick)
    .filter(Boolean);
  const hasAssessmentEvidence = relevant.length > 0;
  let score = relevant.length
    ? avg(relevant.map((d) => {
      if (d.fit === '相近') return 88;
      if (d.fit === '可磨合' || d.fit === '尚可') return 74;
      if (d.fit === '需关注') return 62;
      return 48;
    }), 65)
    : 64;

  const textA = joinDefined(a.values?.personalityDesc, a.values?.personalityTags);
  const textB = joinDefined(b.values?.personalityDesc, b.values?.personalityTags);
  const combined = `${textA} ${textB}`;
  const risks = [];
  if (/焦虑/.test(textA) && /回避/.test(textB) || /回避/.test(textA) && /焦虑/.test(textB)) {
    score = hasAssessmentEvidence ? Math.max(45, score - 8) : Math.min(score, 45);
    risks.push('用户自述呈现一方焦虑、一方回避倾向，作为参考需面谈确认');
  }
  if (/控制|掌控/.test(textA) && /自由|空间|独立/.test(textB) || /控制|掌控/.test(textB) && /自由|空间|独立/.test(textA)) {
    score = hasAssessmentEvidence ? Math.max(50, score - 8) : Math.min(score, 50);
    risks.push('用户自述中控制需求与自由需求可能形成压迫感，作为参考需面谈确认');
  }
  if (/情绪稳定/.test(combined)) score = Math.min(92, score + (hasAssessmentEvidence ? 2 : 4));
  if (preferenceFit?.personalityHits?.length) score = Math.min(96, score + Math.min(hasAssessmentEvidence ? 4 : 8, preferenceFit.personalityHits.length * 2));

  const groups = assessmentGroupFit(pairCompat).filter((g) => g.key !== 'valuesAssessment');
  const evidenceParts = [];
  if (relevant.length) {
    evidenceParts.push(`测评人格结论：${relevant.slice(0, 4).map((d) => `${d.label}${d.scoreA}/${d.scoreB}（${d.fit}）`).join('；')}`);
  }
  if (preferenceFit?.personalityHits?.length) {
    evidenceParts.push(`自选性格偏好参考：${formatSemanticHits(preferenceFit.personalityHits, 4).join('、')}`);
  }
  if (groups.length) {
    evidenceParts.push(groups.map((g) => `${g.label}：${g.summary}`).join('；'));
  }

  return {
    score: clamp(score),
    conclusion: scoreLabel(score),
    evidence: evidenceParts.length
      ? evidenceParts.join('；')
      : '一方或双方缺少测评维度，主要依据文字资料，可信度偏低',
    risks,
    assessmentGroups: groups,
    preferenceHits: preferenceFit?.personalityHits || [],
  };
}

function commonItems(a, b) {
  const aa = listFromText(a);
  const bb = listFromText(b);
  return aa.filter((x) => bb.some((y) => normalizeText(x).includes(normalizeText(y)) || normalizeText(y).includes(normalizeText(x))));
}

function buildLifestyleAnalysis(a, b, preferenceFit) {
  const hobbiesA = cleanText(a.values?.hobbies);
  const hobbiesB = cleanText(b.values?.hobbies);
  const sharedHobbies = commonItems(hobbiesA, hobbiesB);
  const semanticShared = formatSemanticHits(preferenceFit?.hobbyHits || [], 4);
  const softShared = formatSemanticHits(preferenceFit?.softHits || [], 4);
  let score = 62;
  const evidence = [];
  const risks = [];

  if (sharedHobbies.length) {
    score += Math.min(12, sharedHobbies.length * 4);
    evidence.push(`共同兴趣：${sharedHobbies.slice(0, 3).join('、')}`);
  }
  if (semanticShared.length) {
    score += Math.min(10, semanticShared.length * 3);
    evidence.push(`兴趣语义对应：${semanticShared.join('、')}`);
  }
  if (softShared.length) {
    score += Math.min(10, softShared.length * 2);
    evidence.push(`加分项/生活偏好对应：${softShared.join('、')}`);
  }
  if (a.profile?.smoking && b.profile?.smoking && a.profile.smoking !== b.profile.smoking) {
    risks.push('吸烟习惯可能影响日常相处，需要确认接受度');
  }
  const lifestylePair = lifestyleFields.scoreLifestylePair(a.profile, b.profile);
  if (lifestylePair.score != null) {
    if (lifestylePair.score >= 75) {
      score += Math.min(14, Math.round((lifestylePair.score - 70) * 0.35));
      evidence.push(`生活习惯相近（${lifestylePair.score}%）${lifestylePair.hits.length ? `：${lifestylePair.hits.slice(0, 3).join('、')}` : ''}`);
    } else if (lifestylePair.score < 55) {
      score -= 6;
      risks.push('作息/饮食/运动等生活习惯差异较大，需要提前磨合预期');
    } else {
      evidence.push(`生活习惯部分一致（${lifestylePair.score}%）`);
    }
  }
  if (!evidence.length) evidence.push('生活方式证据有限，兴趣只能作为辅助参考');

  return {
    score: clamp(score),
    evidence,
    risks,
    semanticShared,
    softShared,
  };
}

function buildInterestScore(a, b, preferenceFit) {
  const shared = commonItems(a.values?.hobbies, b.values?.hobbies);
  const semanticShared = formatSemanticHits(preferenceFit?.hobbyHits || [], 6);
  const softShared = formatSemanticHits(preferenceFit?.softHits || [], 6);
  const allShared = uniqueList([...shared, ...semanticShared]);
  if (allShared.length >= 3 || softShared.length >= 4) return { score: 92, shared: allShared, semanticShared, softShared };
  if (allShared.length >= 1 || softShared.length >= 1) return { score: 82, shared: allShared, semanticShared, softShared };
  if (cleanText(a.values?.hobbies) && cleanText(b.values?.hobbies)) return { score: 58, shared };
  return { score: 50, shared, semanticShared, softShared };
}

function softFieldRatioScore(field) {
  if (!field) return null;
  if (Number.isFinite(field.ratio)) return clamp(field.ratio);
  if (Number.isFinite(field.bidirectional)) return clamp(field.bidirectional);
  if (field.status === 'pass') return 92;
  if (field.status === 'near') return 76;
  if (field.status === 'miss') return 35;
  if (field.status === 'unknown') return 48;
  return null;
}

function appearancePreferenceSummary(member, candidate, directionScore) {
  const prefs = (getPrefs(member).appearanceTypePrefs || []).filter((t) => {
    const s = String(t || '').trim();
    return s && !partnerMatching.isOpenPreference(s);
  });
  if (!prefs.length) return null;
  const field = directionScore?.fieldScores?.appearanceType;
  const candidateType = candidate.profile?.appearanceType || '';
  const score = softFieldRatioScore(field) ?? 48;
  const status = field?.status || 'unknown';
  return {
    seeker: getName(member, '会员'),
    candidate: getName(candidate, '对方'),
    requirement: prefs.join('、'),
    actual: candidateType || '后台未标注',
    score,
    status,
    conclusion: status === 'pass'
      ? `颜值类型「${candidateType}」符合偏好「${prefs.join('、')}」`
      : status === 'miss'
        ? `颜值类型「${candidateType || '未标注'}」与偏好「${prefs.join('、')}」不完全对应`
        : `对方颜值类型待后台标注，暂按低可信度辅助计分`,
  };
}

function buildSoftTagAnalysis(a, b, prefsResult, preferenceFit, interests) {
  const aAppearance = appearancePreferenceSummary(a, b, prefsResult?.aToB);
  const bAppearance = appearancePreferenceSummary(b, a, prefsResult?.bToA);
  const appearanceRows = [aAppearance, bAppearance].filter(Boolean);
  const appearanceScore = appearanceRows.length
    ? avg(appearanceRows.map((r) => r.score), 50)
    : null;

  const softTotal =
    (preferenceFit?.aToB?.niceToHave?.total || 0) +
    (preferenceFit?.bToA?.niceToHave?.total || 0) +
    (preferenceFit?.aToB?.hobbies?.total || 0) +
    (preferenceFit?.bToA?.hobbies?.total || 0);
  const softHits = uniqueList([
    ...formatSemanticHits(preferenceFit?.softHits || [], 20),
    ...formatSemanticHits(preferenceFit?.hobbyHits || [], 20),
  ]);
  const softSemanticScore = softTotal
    ? clamp(54 + (softHits.length / softTotal) * 42)
    : 62;
  const parts = [softSemanticScore, interests?.score ?? null, appearanceScore].filter(Number.isFinite);
  const score = avg(parts, 62);
  const evidence = [];
  if (softHits.length) evidence.push(`加分项/兴趣语义命中：${softHits.slice(0, 5).join('、')}`);
  if (appearanceRows.length) evidence.push(...appearanceRows.map((r) => `${r.seeker}看${r.candidate}：${r.conclusion}`));
  if (!evidence.length) evidence.push('双方软标签信息较少，当前仅作为辅助分，不形成否决项');
  const warnings = appearanceRows
    .filter((r) => r.status === 'unknown' || r.status === 'miss')
    .map((r) => r.status === 'unknown'
      ? `${r.candidate}照片颜值类型未标注，建议后台补标签`
      : `${r.seeker}的颜值偏好与${r.candidate}当前标签不完全对应`);
  return {
    score,
    softSemanticScore,
    interestScore: interests?.score ?? null,
    appearanceScore,
    appearanceRows,
    softHits,
    evidence,
    warnings,
  };
}

function fieldStatusLabel(field) {
  if (!field) return '未设置';
  if (field.status === 'pass') return '满足';
  if (field.status === 'near') return '基本满足';
  if (field.status === 'miss') return '部分冲突';
  if (field.status === 'fail' || field.hardFail) return '不满足';
  if (field.status === 'unknown') return '不确定';
  if (field.status === 'open') return '不限';
  return '未设置';
}

/** 择偶「不限 / 看情况」等非硬性约束：展示与状态用，不等于「未设置」 */
function isNonConstrainingPref(val) {
  const p = String(val || '').trim();
  if (!p) return false;
  if (partnerMatching.isOpenPreference(p)) return true;
  return /^(看情况|都行|随意|都可以|无要求|无也可)$/u.test(p);
}

function prefRequirementPart(val, label) {
  const raw = String(val || '').trim();
  if (!raw) return { text: '', kind: 'unset' };
  if (isNonConstrainingPref(raw)) {
    return { text: label ? `${label}：${raw}` : raw, kind: 'open' };
  }
  return { text: label ? `${label}：${raw}` : raw, kind: 'set' };
}

function joinRequirementParts(parts, emptyLabel = '未设置') {
  const list = (parts || []).filter((p) => p && p.text);
  const setParts = list.filter((p) => p.kind === 'set');
  const openParts = list.filter((p) => p.kind === 'open');
  if (setParts.length) return setParts.map((p) => p.text).join(' · ');
  if (openParts.length) return openParts.map((p) => p.text).join(' · ');
  return emptyLabel;
}

/** 有偏好字段分 → 用字段状态；显式不限/看情况 →「不限」；未填偏好 →「未设置」 */
function prefAwareStatus(field, prefVal) {
  const raw = String(prefVal || '').trim();
  if (field?.status === 'open') return '不限';
  if (raw && isNonConstrainingPref(raw)) return '不限';
  if (!raw) return field ? fieldStatusLabel(field) : '未设置';
  return fieldStatusLabel(field);
}

function combineFieldStatuses(...labels) {
  const all = labels
    .flat()
    .map((x) => String(x || '').trim())
    .filter(Boolean);
  const active = all.filter((x) => x && x !== '未设置');
  if (!active.length) return '未设置';
  if (active.every((x) => x === '不限' || x === '看情况')) return '不限';
  const constraining = active.filter((x) => x !== '不限' && x !== '看情况');
  if (!constraining.length) return '不限';
  if (constraining.every((x) => x === '满足' || x === '基本满足')) return '满足';
  if (constraining.some((x) => x === '不满足')) return '不满足';
  if (constraining.some((x) => x === '部分冲突')) return '部分冲突';
  if (constraining.some((x) => x === '不确定')) return '不确定';
  return constraining[0];
}

function buildHardRowsFor(seeker, candidate, directionScore, criticalResult, direction) {
  const prefs = getPrefs(seeker);
  const rows = [];
  const fields = directionScore?.fieldScores || {};
  const age = partnerMatching.getAge(candidate);
  const candidateProfile = candidate.profile || {};
  const seekerMatch = seeker.match || {};
  const candidateMatch = candidate.match || {};

  rows.push({
    item: '年龄',
    requirement: prefs.ageMin != null || prefs.ageMax != null ? `${prefs.ageMin ?? '?'}-${prefs.ageMax ?? '?'}岁` : '未设置',
    actual: age ? `${age}岁` : '未填写',
    satisfied: fieldStatusLabel(fields.age),
    note: fields.age?.status === 'unknown' ? '候选人年龄资料不足' : '',
  });
  rows.push({
    item: '身高',
    requirement: prefs.heightMin != null || prefs.heightMax != null ? `${prefs.heightMin ?? '?'}-${prefs.heightMax ?? '?'}cm` : '未设置',
    actual: candidateProfile.height ? `${candidateProfile.height}cm` : '未填写',
    satisfied: fieldStatusLabel(fields.height),
    note: fields.height?.status === 'unknown' ? '候选人身高资料不足' : '',
  });
  rows.push({
    item: '学历',
    requirement: (() => {
      const raw = String(prefs.educationMin || '').trim();
      if (!raw) return '未设置';
      if (isNonConstrainingPref(raw)) return `学历：${raw}`;
      return `${raw}及以上`;
    })(),
    actual: candidateProfile.education || '未填写',
    satisfied: prefAwareStatus(fields.education, prefs.educationMin),
    note: fields.education?.status === 'unknown' ? '候选人学历资料不足' : '',
  });
  rows.push({
    item: '收入/单位',
    requirement: joinRequirementParts([
      (() => {
        const raw = String(prefs.incomeMin || '').trim();
        if (!raw) return { text: '', kind: 'unset' };
        if (isNonConstrainingPref(raw)) return { text: `收入：${raw}`, kind: 'open' };
        return { text: `收入${raw}及以上`, kind: 'set' };
      })(),
      (() => {
        const active = partnerMatching.filterActivePrefs(prefs.occupationPrefs);
        if (!active.length) {
          const rawList = Array.isArray(prefs.occupationPrefs) ? prefs.occupationPrefs : [];
          const hasOpen = prefs.occupationPrefOpen
            || rawList.some((x) => partnerMatching.isOpenPreference(x))
            || !rawList.length;
          if (hasOpen) return { text: '单位性质：不限', kind: 'open' };
          return { text: '', kind: 'unset' };
        }
        return { text: `单位性质：${active.join('、')}`, kind: 'set' };
      })(),
    ]),
    actual: joinDefined(candidateProfile.income || '收入未填', candidateProfile.industry || candidateProfile.occupation || '单位未填'),
    satisfied: combineFieldStatuses(
      prefAwareStatus(fields.income, prefs.incomeMin),
      (() => {
        const active = partnerMatching.filterActivePrefs(prefs.occupationPrefs);
        if (active.length) return fieldStatusLabel(fields.occupation);
        const rawList = Array.isArray(prefs.occupationPrefs) ? prefs.occupationPrefs : [];
        if (prefs.occupationPrefOpen || rawList.some((x) => partnerMatching.isOpenPreference(x)) || !rawList.length) {
          return '不限';
        }
        return fields.occupation ? fieldStatusLabel(fields.occupation) : '未设置';
      })()
    ),
    note: '',
  });
  rows.push({
    item: '城市/异地',
    requirement: joinDefined(prefs.cityPreference, prefs.preferredCities, seekerMatch.acceptLongDistance ? `异地：${seekerMatch.acceptLongDistance}` : ''),
    actual: candidateProfile.city || '未填写',
    satisfied: fieldStatusLabel(fields.city),
    note: seekerMatch.acceptLongDistance === '不接受' && seeker.profile?.city && candidateProfile.city && seeker.profile.city !== candidateProfile.city
      ? '一方不接受异地且城市不同'
      : '',
  });
  rows.push({
    item: '婚育情况',
    requirement: joinRequirementParts([
      prefRequirementPart(prefs.acceptMarital, '婚史'),
      prefRequirementPart(prefs.acceptPartnerChildren, '子女'),
    ]),
    actual: joinDefined(candidateProfile.marital || '婚史未填', candidateProfile.children || '子女未填'),
    satisfied: combineFieldStatuses(
      prefAwareStatus(fields.marital, prefs.acceptMarital),
      prefAwareStatus(fields.children, prefs.acceptPartnerChildren)
    ),
    note: '',
  });
  const goal = scoreRelationshipGoal(seeker, candidate);
  rows.push({
    item: '结婚意愿',
    requirement: joinDefined(seekerMatch.seekingType, seekerMatch.marriagePlan),
    actual: joinDefined(candidateMatch.seekingType, candidateMatch.marriagePlan) || '未填写',
    satisfied: goal.conflict ? '不满足' : (goal.confidence === '低' ? '不确定' : '基本满足'),
    note: goal.risk,
  });
  const child = scoreChildbearing(seeker, candidate);
  rows.push({
    item: '生育意愿',
    requirement: seekerMatch.wantChildren
      ? (isNonConstrainingPref(seekerMatch.wantChildren)
        ? seekerMatch.wantChildren
        : seekerMatch.wantChildren)
      : '未设置',
    actual: candidateMatch.wantChildren || '未填写',
    satisfied: isNonConstrainingPref(seekerMatch.wantChildren)
      ? '不限'
      : (child.conflict ? '不满足' : (child.confidence === '低' ? '不确定' : '基本满足')),
    note: child.risk,
  });
  rows.push({
    item: '烟酒习惯',
    requirement: joinRequirementParts([
      prefRequirementPart(prefs.smokingTolerance, '吸烟'),
      prefRequirementPart(prefs.drinkingTolerance, '饮酒'),
    ]),
    actual: joinDefined(candidateProfile.smoking || '吸烟未填', candidateProfile.drinking || '饮酒未填'),
    satisfied: combineFieldStatuses(
      prefAwareStatus(fields.smoking, prefs.smokingTolerance),
      prefAwareStatus(fields.drinking, prefs.drinkingTolerance)
    ),
    note: '',
  });
  rows.push({
    item: '住房/车辆',
    requirement: joinRequirementParts([
      prefRequirementPart(prefs.housingPref, '住房'),
      prefRequirementPart(prefs.carPref, '车辆'),
    ]),
    actual: joinDefined(candidateProfile.housing || '住房未填', candidateProfile.car || '车辆未填'),
    satisfied: combineFieldStatuses(
      prefAwareStatus(fields.housing, prefs.housingPref),
      prefAwareStatus(fields.car, prefs.carPref)
    ),
    note: '',
  });
  if (fields.lifestyleHabits
    || String(prefs.sleepSchedulePref || '').trim()
    || String(prefs.fitnessHabitPref || '').trim()) {
    rows.push({
      item: '生活习惯',
      requirement: joinRequirementParts([
        prefRequirementPart(prefs.sleepSchedulePref, '作息'),
        prefRequirementPart(prefs.fitnessHabitPref, '运动'),
      ]),
      actual: joinDefined(
        candidateProfile.sleepSchedule || '作息未填',
        candidateProfile.fitnessHabit || '运动未填'
      ),
      satisfied: fields.lifestyleHabits
        ? fieldStatusLabel(fields.lifestyleHabits)
        : combineFieldStatuses(
          prefAwareStatus(null, prefs.sleepSchedulePref),
          prefAwareStatus(null, prefs.fitnessHabitPref)
        ),
      note: '',
    });
  }
  return rows;
}

function summarizeHardStatus(aToBRows, bToARows, prefsResult, criticalResult) {
  const rows = [...aToBRows, ...bToARows];
  if (criticalResult?.hardFail || rows.some((r) => r.satisfied === '不满足')) return '明显不通过';
  if (rows.some((r) => r.satisfied === '部分冲突')) return '部分冲突';
  if (!prefsResult?.hardPass) return '基本通过';
  if (rows.some((r) => r.satisfied === '不确定')) return '基本通过';
  return '完全通过';
}

function buildHardScreen(a, b, prefsResult, criticalResult) {
  const aToBRows = buildHardRowsFor(a, b, prefsResult?.aToB, criticalResult, 'aToB');
  const bToARows = buildHardRowsFor(b, a, prefsResult?.bToA, criticalResult, 'bToA');
  const status = summarizeHardStatus(aToBRows, bToARows, prefsResult, criticalResult);
  let score = 92;
  if (status === '基本通过') score = 76;
  if (status === '部分冲突') score = 55;
  if (status === '明显不通过') score = 30;
  return {
    status,
    score,
    aToBRows,
    bToARows,
    conclusion: status === '完全通过'
      ? '双方硬性条件未发现明显冲突'
      : '硬性条件需要红娘优先复核，不能只看综合分',
  };
}

function buildCompleteness(a, b) {
  const known = [];
  const missing = [];
  const highImpactMissing = [];
  const coreMissing = [];
  const criticalMissing = [];
  const importantMissing = [];
  let coreKnown = 0;
  let coreTotal = 0;
  const members = [a, b];

  for (const member of members) {
    const name = getName(member, '会员');
    const prefs = getPrefs(member);
    const rawPp = member.match?.partnerPrefs && typeof member.match.partnerPrefs === 'object'
      ? member.match.partnerPrefs
      : {};
    const checks = [
      ['年龄', partnerMatching.getAge(member)],
      ['性别', member.profile?.gender],
      ['城市', member.profile?.city],
      ['身高', member.profile?.height],
      ['学历', member.profile?.education],
      ['职业', member.profile?.occupation],
      ['工作节奏', member.profile?.workPace],
      ['事业感情优先级', member.profile?.careerLovePriority],
      ['近几年轻重心', member.profile?.nearTermFocus],
      ['收入', member.profile?.income],
      ['婚史', member.profile?.marital],
      ['子女情况', member.profile?.children],
      ['住房', member.profile?.housing],
      ['车辆', member.profile?.car],
      ['吸烟', member.profile?.smoking],
      ['饮酒', member.profile?.drinking],
      ['MBTI', member.profile?.mbti],
      ['颜值类型', member.profile?.appearanceType],
      ['人格标签', member.values?.personalityTags?.length],
      ['自我描述', member.values?.personalityDesc],
      ['感受到被爱', member.values?.feelsLovedDesc],
      ['恋爱经历', member.values?.loveExperience],
      ['真诚期待', member.values?.sincerityStyle],
      ['理想相处', member.values?.idealRelationship],
      ['兴趣爱好', member.values?.hobbies],
      ['情感表达', member.values?.loveLanguage],
      ['冲突处理', member.values?.conflictStyle],
      ['沟通节奏', member.values?.communicationPace],
      ['家庭边界', member.values?.familyBoundary],
      ['金钱安排', member.values?.moneyStyle],
      ['婚姻计划', member.match?.marriagePlan],
      ['生育意愿', member.match?.wantChildren],
      ['异地接受度', member.match?.acceptLongDistance],
      ['性格偏好', prefs.personalityPrefs?.length],
      ['加分项', prefs.niceToHave?.length],
      ['期待颜值类型', prefCompleteness.isAppearanceTypePrefFilled(prefs)],
      ['单位性质偏好', prefCompleteness.isOccupationPrefFilled(prefs)],
      ['城市偏好', prefCompleteness.isCityPrefFilled(rawPp) || prefCompleteness.isPreferredCitiesFilled(rawPp)],
      ['学历偏好', prefCompleteness.isOpenOrBlankPartnerPrefFilled(
        Object.prototype.hasOwnProperty.call(rawPp, 'educationMin') ? rawPp.educationMin : undefined
      )],
      ['收入偏好', prefCompleteness.isOpenOrBlankPartnerPrefFilled(
        Object.prototype.hasOwnProperty.call(rawPp, 'incomeMin') ? rawPp.incomeMin : undefined
      )],
      ['婚史偏好', prefs.acceptMarital],
      ['子女偏好', prefs.acceptPartnerChildren],
      ['烟酒偏好', prefs.smokingTolerance || prefs.drinkingTolerance],
      ['房车偏好', prefs.housingPref || prefs.carPref],
    ];
    for (const [label, value] of checks) {
      if (typeof value === 'boolean' ? value : cleanText(value)) known.push(`${name}${label}`);
      else missing.push(`${name}${label}`);
    }
    for (const f of CORE_MATCH_FIELDS) {
      coreTotal += 1;
      if (cleanText(f.pick(member))) coreKnown += 1;
      else coreMissing.push(`${name}：${f.label}`);
    }
    for (const f of HIGH_IMPACT_FIELDS) {
      if (!cleanText(f.pick(member))) {
        highImpactMissing.push(`${name}：${f.label}`);
        if (CRITICAL_CORE_KEYS.has(f.key)) criticalMissing.push(`${name}：${f.label}`);
        else if (IMPORTANT_DEPTH_KEYS.has(f.key)) importantMissing.push(`${name}：${f.label}`);
      }
    }
  }

  // 可信度只看核心匹配字段：缺失叙述类字段不应把候选压到 68 分，导致所有配对同分
  const coreRatio = coreKnown / Math.max(1, coreTotal);
  const confidenceScore = clamp(
    coreRatio * 100 - criticalMissing.length * 6 - importantMissing.length * 1.5,
  );
  const confidence = (coreRatio >= 0.95 && criticalMissing.length === 0 && importantMissing.length <= 2)
    ? '高'
    : confidenceScore >= 60 ? '中' : '低';

  return {
    known,
    missing,
    highImpactMissing: [...new Set(highImpactMissing)],
    coreMissing: [...new Set(coreMissing)],
    criticalMissing: [...new Set(criticalMissing)],
    importantMissing: [...new Set(importantMissing)],
    coreCompleteness: Math.round(coreRatio * 100),
    confidence,
    confidenceScore,
    affectsReliability: criticalMissing.length > 0 || confidence !== '高',
  };
}

function buildRiskItems(ctx) {
  const risks = [];
  const add = (level, dimension, manifestation, impact, advice) => {
    if (!manifestation) return;
    const key = `${level}|${dimension}|${manifestation}`;
    if (risks.some((r) => r.key === key)) return;
    risks.push({ key, level, dimension, manifestation, impact, advice });
  };

  for (const w of ctx.prefsResult?.warnings || []) {
    if (/性格偏好|加分|兴趣|颜值|软性/.test(w)) {
      add('低', '软性偏好', w, '不属于硬性不合，只说明现有资料没有直接命中客户偏好', '介绍前可顺带确认是否介意，不建议作为否决依据');
    } else {
      add('中', '硬性条件/择偶要求', w, '可能降低双方真实满意度', '介绍前先核对该项是否可接受');
    }
  }
  for (const w of ctx.criticalResult?.warnings || []) {
    add(ctx.criticalResult?.hardFail ? '高' : '中', '关键价值', w, '可能直接影响关系能否建立或长期稳定', '不建议跳过，需优先确认');
  }
  for (const dim of ctx.values.dimensions) {
    const optionalLowEvidence = dim.optional && (!dim.hasEvidence || dim.confidence === '低');
    if (optionalLowEvidence) {
      continue;
    }
    if (dim.score < 60) {
      add('高', dim.label, dim.risk, '属于长期关系核心议题，冲突成本较高', '见面前先明确底线与可沟通空间');
    } else if (!dim.optional && (dim.score < 70 || dim.confidence === '低')) {
      add('中', dim.label, dim.risk, '若不提前确认，后续容易反复出现分歧', '用具体生活场景补充确认');
    }
  }
  for (const area of ctx.pairCompat?.conflictAreas || []) {
    add('中', '测评维度', area, '测评差异可能影响日常相处感受', '见面时观察互动节奏');
  }
  const readiness = ctx.assessmentReadiness;
  if (readiness?.status === 'none') {
    add('高', '测评完整度', '双方均未完成煤球测评', '三观、情绪与人格结论缺少核心依据，不能高分推荐', '先引导双方完成测评再重新计算');
  } else if (readiness?.status === 'partial') {
    add('高', '测评完整度', readiness.missing.join('、'), '三观对比只有单方依据，推荐可信度不足', '补齐未测评一方后再进入强推荐');
  } else if (readiness?.status === 'lowReliability') {
    add('中', '测评完整度', '测评信度不足', '部分维度题量不足，分数稳定性较弱', '建议补测新版题库');
  }
  if (ctx.completeness.highImpactMissing.length) {
    add('中', '资料完整度', `高影响缺失项：${ctx.completeness.highImpactMissing.slice(0, 4).join('、')}`, '资料不足会降低匹配可信度', '补齐后再给强推荐');
  }
  if (!risks.length) {
    add('低', '资料复核', '暂未发现明显高风险冲突', '仍需线下验证表达、节奏和真实相处感', '初次沟通保持审慎推进');
  }
  return risks.map(({ key, ...r }) => r).slice(0, 8);
}

function buildPriorityQuestions(analysis) {
  const qs = [];
  if (analysis.relationshipGoal.conflict || analysis.relationshipGoal.confidence === '低') {
    qs.push('双方是否都期待稳定/婚姻关系？理想推进节奏分别是什么？');
  }
  if (analysis.childbearing.conflict || analysis.childbearing.confidence === '低') {
    qs.push('是否要孩子、何时要孩子、育儿分工能否接受？');
  }
  for (const miss of analysis.assessmentReadiness?.missing || []) {
    qs.push(`补测确认：${miss}`);
  }
  for (const dim of analysis.valuesDimensions) {
    if (dim.optional && (!dim.hasEvidence || dim.confidence === '低')) continue;
    if (['家庭观', '金钱观', '事业观', '冲突观', '亲密观'].includes(dim.label) && dim.score < 60) {
      qs.push(`${dim.label}：${dim.risk}`);
    }
  }
  for (const miss of analysis.completeness.highImpactMissing.slice(0, 3)) {
    qs.push(`补充确认：${miss}`);
  }
  return [...new Set(qs)].slice(0, 5);
}

function applyScoreCaps(score, analysis) {
  const caps = [];
  if (analysis.criticalFlags.hardFail || analysis.hardScreen.status === '明显不通过') caps.push({ cap: 59, reason: '硬性条件明显不通过' });
  if (analysis.criticalFlags.oneVoteVeto) caps.push({ cap: 39, reason: '存在一票否决项' });
  if (analysis.valuesScore < 60) caps.push({ cap: 69, reason: '三观匹配低于 60' });
  if (analysis.relationshipGoal.conflict) caps.push({ cap: 65, reason: '关系目标冲突' });
  if (analysis.childbearing.conflict) caps.push({ cap: 60, reason: '生育观严重冲突' });
  if (analysis.assessmentReadiness?.status === 'none') caps.push({ cap: 58, reason: '双方均未完成煤球测评，不能进入高分推荐' });
  if (analysis.assessmentReadiness?.status === 'partial') caps.push({ cap: 64, reason: '一方未完成煤球测评，三观结论不完整' });
  if (analysis.assessmentReadiness?.status === 'lowReliability') caps.push({ cap: 72, reason: '测评信度不足，需补测后再强推荐' });
  if (analysis.completeness.confidence === '低') caps.push({ cap: 78, reason: '核心资料完整度低，暂不进入推荐档' });
  if (analysis.completeness.confidence === '中') caps.push({ cap: 88, reason: '核心资料完整度中等，暂不进入强推荐' });
  if ((analysis.completeness.criticalMissing || []).length >= 4) {
    caps.push({ cap: 75, reason: '关键婚恋信息缺失较多' });
  }
  const capped = caps.reduce((s, c) => Math.min(s, c.cap), score);
  return { score: clamp(capped), caps };
}

function recommendationLevel(score, analysis) {
  if (score <= 39) return '不推荐';
  if (score >= 90) return '强推荐，长期适配度很高';
  if (score >= 80) return '推荐，值得认真了解';
  if (score >= 70) return '可尝试，存在明确磨合点';
  if (score >= 60) return '谨慎推荐，需要先确认关键问题';
  if (score >= 40) return '不太推荐，核心冲突较多';
  return '不推荐';
}

function buildMarkdownReport(a, b, analysis) {
  const nameA = getName(a, 'A');
  const nameB = getName(b, 'B');
  const dimRows = analysis.valuesDimensions.map((d) =>
    `| ${d.label} | ${d.score} | ${d.conclusion} | ${d.evidence || '不确定'} | ${d.risk || '暂无'} | ${d.confidence} |`
  ).join('\n');
  const riskRows = analysis.risks.map((r) =>
    `| ${r.level} | ${r.dimension} | ${r.manifestation} | ${r.impact} | ${r.advice} |`
  ).join('\n');
  return `# 婚恋匹配分析报告

## 1. 总体结论

- 匹配对象：${nameA} × ${nameB}
- 综合匹配分：${analysis.finalScore}
- 推荐等级：${analysis.recommendationLevel}
- 结论摘要：${analysis.summary}
- 可信度：${analysis.completeness.confidence}

## 2. 硬性条件筛选

硬性条件结论：${analysis.hardScreen.status}。${analysis.hardScreen.conclusion}

## 3. 三观匹配分析

| 维度 | 分数 | 匹配结论 | 支撑证据 | 风险点 | 可信度 |
|---|---:|---|---|---|---|
${dimRows}

## 4. 风险与不匹配点

| 风险等级 | 风险维度 | 具体表现 | 影响 | 建议 |
|---|---|---|---|---|
${riskRows}

## 5. 建议优先沟通的问题

${analysis.priorityQuestions.map((q, i) => `${i + 1}. ${q}`).join('\n') || '1. 先补齐关键资料后再判断。'}

## 6. 最终判断

- 是否建议推荐：${analysis.finalScore >= 70 ? '建议谨慎推进' : '暂不建议强推'}
- 推荐优先级：${analysis.recommendationLevel}
- 适合关系类型：${analysis.finalScore >= 80 ? '认真稳定了解' : analysis.finalScore >= 60 ? '先沟通关键议题后再见面' : '不建议优先安排'}
- 需要补充确认的信息：${analysis.completeness.highImpactMissing.slice(0, 5).join('；') || '暂无明显高影响缺失项'}`;
}

function buildSummary(analysis) {
  const strong = analysis.valuesDimensions.filter((d) => d.score >= 80 && d.confidence !== '低').slice(0, 2);
  const weak = analysis.risks.filter((r) => r.level !== '低').slice(0, 2);
  const parts = [];
  if (strong.length) parts.push(`同频点主要在${strong.map((d) => d.label).join('、')}`);
  if (weak.length) parts.push(`需优先确认${weak.map((r) => r.dimension).join('、')}`);
  if (!parts.length) parts.push('现有资料未显示明显高风险冲突，但仍需补充关键资料');
  return `从现有资料看，${parts.join('；')}。`;
}

function scoreAssessmentEvidence(pairCompat, readiness) {
  if (pairCompat?.score != null) {
    const reliabilityPenalty = readiness?.status === 'lowReliability' ? 8 : 0;
    return clamp(pairCompat.score - reliabilityPenalty);
  }
  if (readiness?.status === 'partial') return 48;
  return 42;
}

function buildPrecisionProfile({ prefsResult, pairCompat, values, completeness, readiness, hardScreen }) {
  const minDirection = prefsResult?.bidirectional?.minDirection ?? prefsResult?.score ?? 0;
  const hardOk = prefsResult?.hardPass && hardScreen?.status !== '明显不通过';
  const signals = [];
  let score = 0;

  if (hardOk) {
    score += 15;
    signals.push('硬性条件通过');
  } else {
    signals.push('硬性条件需复核');
  }

  if (minDirection >= 70) {
    score += 20;
    signals.push(`双向择偶短板 ${minDirection}%`);
  } else if (minDirection >= 60) {
    score += 14;
    signals.push(`双向择偶基本达标，短板 ${minDirection}%`);
  } else if (minDirection >= 50) {
    score += 8;
    signals.push(`双向择偶偏弱，短板 ${minDirection}%`);
  } else {
    score += 2;
    signals.push('双向择偶短板明显');
  }

  if (readiness?.status === 'complete') {
    score += 25;
    signals.push('双方测评完整');
  } else if (readiness?.status === 'lowReliability') {
    score += 15;
    signals.push('双方已测评但信度不足');
  } else if (readiness?.status === 'partial') {
    score += 8;
    signals.push('仅一方完成测评');
  } else {
    signals.push('缺少双方测评');
  }

  if (pairCompat?.score >= 78 && pairCompat?.passesThreshold) {
    score += 12;
    signals.push(`测评契合 ${pairCompat.score}%`);
  } else if (pairCompat?.score >= 65) {
    score += 8;
    signals.push(`测评可参考 ${pairCompat.score}%`);
  } else if (pairCompat?.score != null) {
    score += 3;
    signals.push(`测评差异需确认 ${pairCompat.score}%`);
  }

  if (completeness?.confidence === '高') {
    score += 14;
    signals.push(`资料完整度高（${completeness.confidenceScore ?? '-'}）`);
  } else if (completeness?.confidence === '中') {
    score += 8;
    signals.push(`资料完整度中（${completeness.confidenceScore ?? '-'}）`);
  } else {
    score += 3;
    signals.push('资料完整度偏低');
  }

  if (values?.score >= 75) {
    score += 9;
    signals.push(`三观文本 ${values.score} 分`);
  } else if (values?.score >= 60) {
    score += 5;
    signals.push(`三观文本需细聊 ${values.score} 分`);
  } else {
    signals.push('三观文本风险偏高');
  }

  if (values?.relationshipGoal?.score >= 75 && !values.relationshipGoal.conflict) {
    score += 5;
    signals.push('关系目标一致');
  } else if (values?.relationshipGoal?.conflict) {
    signals.push('关系目标存在冲突');
  }

  const precisionScore = clamp(score);
  const evidenceLevel = precisionScore >= 80
    ? '高精准：资料、择偶、测评均有支撑'
    : precisionScore >= 65
      ? '较精准：关键证据较完整'
      : precisionScore >= 45
        ? '中等：可做初筛，需补确认'
        : '低：证据不足，需人工复核';

  return {
    precisionScore,
    evidenceLevel,
    minDirection,
    signals: [...new Set(signals)].slice(0, 8),
    rankPriority: precisionScore + (hardOk ? 8 : -12) + (pairCompat?.passesThreshold ? 6 : 0),
  };
}

function buildMarriageMatchAnalysis(a, b, ctx) {
  const prefsResult = ctx.prefsResult || {};
  const criticalResult = ctx.criticalResult || {};
  const pairCompat = ctx.pairCompat || null;
  const hardScreen = buildHardScreen(a, b, prefsResult, criticalResult);
  const preferenceFit = buildPreferenceSemanticAnalysis(a, b);
  const assessmentGroups = assessmentGroupFit(pairCompat);
  const values = buildValuesDimensions(a, b, pairCompat);
  const personality = buildPersonalityAnalysis(a, b, pairCompat, preferenceFit);
  const lifestyle = buildLifestyleAnalysis(a, b, preferenceFit);
  const interests = buildInterestScore(a, b, preferenceFit);
  const softTags = buildSoftTagAnalysis(a, b, prefsResult, preferenceFit, interests);
  const completeness = buildCompleteness(a, b);
  const readiness = assessmentReadiness(a, b);
  const partnerSatisfactionScore = prefsResult.score ?? 50;
  const assessmentScore = scoreAssessmentEvidence(pairCompat, readiness);

  const scores = {
    hardScore: hardScreen.score,
    assessmentScore,
    valuesScore: values.score,
    relationshipGoalScore: values.relationshipGoal.score,
    personalityScore: personality.score,
    lifestyleScore: lifestyle.score,
    partnerSatisfactionScore,
    interestScore: interests.score,
    softTagScore: softTags.score,
  };
  const weighted = {
    hard: clamp(scores.hardScore * MATCH_WEIGHTS.hard),
    partnerSatisfaction: clamp(scores.partnerSatisfactionScore * MATCH_WEIGHTS.partnerSatisfaction),
    assessment: clamp(scores.assessmentScore * MATCH_WEIGHTS.assessment),
    values: clamp(scores.valuesScore * MATCH_WEIGHTS.values),
    relationshipGoal: clamp(scores.relationshipGoalScore * MATCH_WEIGHTS.relationshipGoal),
    personality: clamp(scores.personalityScore * MATCH_WEIGHTS.personality),
    lifestyle: clamp(scores.lifestyleScore * MATCH_WEIGHTS.lifestyle),
    softTags: clamp(scores.softTagScore * MATCH_WEIGHTS.softTags),
    interests: clamp(scores.interestScore * MATCH_WEIGHTS.interests),
  };
  const rawTotal = clamp(Object.keys(MATCH_WEIGHTS)
    .reduce((sum, key) => sum + (weighted[key] || 0), 0));

  const provisional = {
    hardScreen,
    valuesScore: values.score,
    relationshipGoal: values.relationshipGoal,
    childbearing: values.childbearing,
    valuesDimensions: values.dimensions,
    completeness,
    assessmentReadiness: readiness,
    criticalFlags: {
      hardFail: !!criticalResult.hardFail || !prefsResult.hardPass,
      oneVoteVeto: !!criticalResult.hardFail,
      relationshipGoalConflict: !!criticalResult.relationshipGoalConflict || !!values.relationshipGoal.conflict,
      childbearingConflict: !!criticalResult.childbearingConflict || !!values.childbearing.conflict,
    },
  };
  provisional.precision = buildPrecisionProfile({
    prefsResult,
    pairCompat,
    values,
    completeness,
    readiness,
    hardScreen,
  });
  const risks = buildRiskItems({
    prefsResult,
    criticalResult,
    pairCompat,
    values,
    completeness,
    assessmentReadiness: readiness,
  });
  provisional.risks = risks;
  const capResult = applyScoreCaps(rawTotal, provisional);
  const analysis = {
    ...provisional,
    personality,
    lifestyle,
    interests,
    softTags,
    preferenceFit,
    assessmentGroups,
    assessmentReadiness: readiness,
    risks,
    ...scores,
    weighted,
    rawTotal,
    finalScore: capResult.score,
    caps: capResult.caps,
  };
  analysis.priorityQuestions = buildPriorityQuestions(analysis);
  analysis.recommendationLevel = recommendationLevel(analysis.finalScore, analysis);
  analysis.summary = buildSummary(analysis);
  analysis.languageAnalysis = buildClientFacingAnalysis(a, b, analysis);
  analysis.reportMarkdown = buildMarkdownReport(a, b, analysis);
  return analysis;
}

module.exports = {
  MATCH_WEIGHTS,
  buildMarriageMatchAnalysis,
  recommendationLevel,
};
