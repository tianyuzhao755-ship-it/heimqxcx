const db = require('./db');
const modules = require('./assessment-modules');
const meiqiuTypes = require('./meiqiu-types');

const {
  ASSESSMENT_VERSION,
  REPORT_COPY_REVISION,
  QUESTIONS,
  LIKERT_LABELS,
  scoreFromAnswers: scoreRaw,
  buildEightModuleReport,
  mapToLegacyDimensions,
  dimensionSimilarity: moduleDimensionSimilarity,
  validateAnswers,
  getPublicQuestions,
  needsReportRefresh,
} = modules;

const ASSESSMENT_COPY = {
  intro: '嘿！煤球 · 同频三观测评 · 66 题，帮你看清相处节奏、个人三观读解与相处心愿，用于同频匹配（非心理诊断）。',
  purpose: '通过日常选择了解长期相处模式，所有答案没有对错之分，凭第一直觉作答即可。',
};

const MODULE_META = [
  { key: 'personality', label: '自我与人际相处', count: 18 },
  { key: 'values', label: '人生与资源选择', count: 20 },
  { key: 'family', label: '家庭与代际观念', count: 14 },
  { key: 'bottomline', label: '相处情景二选一', count: 10 },
  { key: 'habits', label: '日常习惯偏好', count: 4 },
];

/** 兼容旧版匹配算法的 14 维 */
const DIMENSIONS = [
  'romantic', 'pragmatic', 'independent', 'familyOriented',
  'adventurous', 'stable', 'communicative', 'traditional',
  'emotionalStability', 'empathy', 'optimism', 'conscientiousness',
  'socialEnergy', 'valueIntegrity',
];

const DIMENSION_LABELS = {
  romantic: '浪漫感性',
  pragmatic: '务实理性',
  independent: '独立自主',
  familyOriented: '家庭导向',
  adventurous: '冒险探索',
  stable: '稳定求安',
  communicative: '沟通表达',
  traditional: '传统保守',
  emotionalStability: '情绪稳定',
  empathy: '共情体贴',
  optimism: '积极乐观',
  conscientiousness: '责任心',
  socialEnergy: '社交能量',
  valueIntegrity: '价值坚守',
};

const DIMENSION_GROUPS = [];
const DIMENSION_MATCH_RULES = {};
const MIN_DIM_COMPAT = 70;

function scoreFromAnswers(answers) {
  const scored = scoreRaw(answers);
  const dimensions = mapToLegacyDimensions(scored.dimensions);
  return {
    ...scored,
    rawDimensions: scored.dimensions,
    dimensions,
  };
}

function extractProfileContext(member) {
  if (!member) return null;
  const p = member.profile || {};
  const v = member.values || {};
  const m = member.match || {};
  const tagsRaw = v.personalityTags;
  const tags = Array.isArray(tagsRaw)
    ? tagsRaw.filter(Boolean)
    : (typeof tagsRaw === 'string' && tagsRaw.trim()
      ? tagsRaw.split(/[、，,\s]+/).filter(Boolean)
      : []);
  const ctx = {
    name: (p.name || '').trim(),
    city: (p.city || '').trim(),
    hobbies: (v.hobbies || '').trim(),
    personalityDesc: (v.personalityDesc || '').trim(),
    personalityTags: tags,
    seekingType: (m.seekingType || '').trim(),
  };
  const hasContent = ctx.name || ctx.city || ctx.hobbies
    || ctx.personalityDesc || tags.length
    || ctx.seekingType;
  return hasContent ? ctx : null;
}

function avgDimScore(dimensions, keys) {
  const d = dimensions || {};
  const vals = keys.map((k) => d[k]).filter((v) => v != null && Number.isFinite(v));
  if (!vals.length) return 50;
  return vals.reduce((s, n) => s + n, 0) / vals.length;
}

/** 煤球四轴（E/I · S/N · T/F · J/P）· 16 型，详见 meiqiu-types.js */
const {
  computeMeiqiuAxes,
  deriveMeiqiuType,
  getMeiqiuPairDynamic,
  buildQuickMatches,
  getTypeByCode,
  resolveTypeId,
  buildPairTableForType,
  buildFullPairMatrix,
  getFullPairNameTable,
  resolvePairName,
} = meiqiuTypes;

function syncMeiqiuTypeToProfile(member, meiqiuType, syncedAt) {
  if (!member || !meiqiuType) return;
  member.values = member.values || {};
  member.values.meiqiuType = {
    id: resolveTypeId(meiqiuType.id),
    code: meiqiuType.code || meiqiuType.lookupCode,
    englishName: meiqiuType.englishName,
    name: meiqiuType.name,
    emoji: meiqiuType.emoji,
    tagline: meiqiuType.tagline,
    motto: meiqiuType.motto,
    syncedAt: syncedAt || new Date().toISOString(),
  };
}

function buildAssessmentReport(rawDimensions, reliability, completedAt, answers, contradictions) {
  const moduleReport = buildEightModuleReport(rawDimensions, answers, contradictions);
  return {
    version: ASSESSMENT_VERSION,
    copyRevision: REPORT_COPY_REVISION,
    answeredAt: completedAt || new Date().toISOString(),
    moduleReport,
    eightModules: moduleReport.modules,
    authenticityWarning: moduleReport.authenticityWarning,
    fullSummary: moduleReport.fullSummary,
    reliability: reliability || null,
  };
}

function generateAnalysis(dimensions, reliability, itemCounts, profileCtx, partnerPrefs, rawDimensions, answers, contradictions) {
  const moduleReport = buildEightModuleReport(rawDimensions || {}, answers || {}, contradictions || []);
  const loveModule = moduleReport.modules.find((m) => m.key === 'loveStyle') || {};
  const growthModule = moduleReport.modules.find((m) => m.key === 'growthAreas') || {};
  const mateModule = moduleReport.modules.find((m) => m.key === 'mateValues') || {};

  return {
    worldviewSummary: mateModule.summary || moduleReport.fullSummary,
    loveStyle: loveModule.summary || '',
    matchAdvice: (moduleReport.modules.find((m) => m.key === 'interactionAdvice') || {}).summary || '',
    growthAreas: growthModule.tips || [],
    personalityBrief: (moduleReport.modules.find((m) => m.key === 'attraction') || {}).summary || '',
    moduleReport,
    eightModules: moduleReport.modules,
    reliabilityScore: reliability
      ? Math.round(Object.values(reliability).reduce((s, n) => s + n, 0) / Object.values(reliability).length)
      : null,
    profileSynthesis: {
      socialReport: {
        title: '煤球画像报告',
        subtitle: '基于你的真实作答生成',
        opening: profileCtx?.name ? `${profileCtx.name}，你的测评已完成。` : '你的测评已完成。',
        meiqiuType: deriveMeiqiuType(dimensions),
        moduleReport,
      },
      meiqiuType: deriveMeiqiuType(dimensions),
    },
  };
}

function ensureReport(assessment) {
  if (!assessment) return null;
  if (!needsReportRefresh(assessment)) return assessment.report;
  const raw = assessment.rawDimensions || assessment.report?.moduleReport?.rawDimensions;
  const answers = assessment.answers || {};
  const scored = raw ? { dimensions: raw, contradictions: assessment.contradictions || [] } : scoreRaw(answers);
  return buildAssessmentReport(
    scored.dimensions,
    assessment.reliability,
    assessment.completedAt,
    answers,
    scored.contradictions
  );
}

function resolveMeiqiuTypeForAssessment(assessment) {
  if (!assessment) return null;
  const dimensions = assessment.dimensions
    || mapToLegacyDimensions(assessment.rawDimensions || {});
  if (!Object.keys(dimensions).length && !assessment.rawDimensions) {
    return assessment.meiqiuType || null;
  }
  return deriveMeiqiuType(dimensions);
}

function buildAnalysisForAssessment(assessment, profileCtx, partnerPrefs) {
  const dimensions = assessment.dimensions || mapToLegacyDimensions(assessment.rawDimensions || {});
  return generateAnalysis(
    dimensions,
    assessment.reliability,
    assessment.itemCounts,
    profileCtx,
    partnerPrefs,
    assessment.rawDimensions,
    assessment.answers,
    assessment.contradictions
  );
}

function enrichAssessment(assessment, opts = {}) {
  if (!assessment) return null;
  const admin = !!opts.admin;
  const profileCtx = opts.profileCtx ?? extractProfileContext(opts.member);
  const reportRefreshed = needsReportRefresh(assessment);
  const report = ensureReport(assessment);
  const dimensions = assessment.dimensions || mapToLegacyDimensions(assessment.rawDimensions || {});
  const analysis = reportRefreshed || !assessment.analysis?.eightModules
    ? buildAnalysisForAssessment(assessment, profileCtx, opts.partnerPrefs)
    : assessment.analysis;

  const publicReport = report && !admin ? report : report;

  const meiqiuType = resolveMeiqiuTypeForAssessment(assessment);
  const valueProfile = buildValueProfile({
    dimensions,
    report,
    analysis,
    meiqiuType,
    reliability: assessment.reliability,
    contradictions: assessment.contradictions,
  });
  const adminView = buildAdminView({
    dimensions,
    report,
    analysis,
    meiqiuType,
    reliability: assessment.reliability,
    contradictions: assessment.contradictions,
  });

  if (report) {
    report.valueProfile = valueProfile;
    report.summaryForMatchmaker = adminView.summaryForMatchmaker;
  }

  return {
    version: assessment.version || ASSESSMENT_VERSION,
    dimensions,
    rawDimensions: assessment.rawDimensions,
    reliability: assessment.reliability || null,
    completedAt: assessment.completedAt || report?.answeredAt,
    answeredAt: report?.answeredAt || assessment.completedAt,
    analysis,
    report: publicReport,
    valueProfile,
    adminView,
    clientView: {
      type: 'client',
      headline: '煤球画像报告',
      eightModules: report?.eightModules || analysis.eightModules,
      moduleReport: report?.moduleReport || analysis.moduleReport,
      authenticityWarning: report?.authenticityWarning,
      completedAt: assessment.completedAt,
      meiqiuType,
    },
    meiqiuType,
    contradictions: assessment.contradictions,
  };
}

function getQuestions() {
  return {
    version: ASSESSMENT_VERSION,
    copyRevision: REPORT_COPY_REVISION,
    intro: ASSESSMENT_COPY.intro,
    purpose: ASSESSMENT_COPY.purpose,
    likertLabels: LIKERT_LABELS,
    questions: getPublicQuestions(),
  };
}

async function submitAssessment(memberId, answers) {
  const err = validateAnswers(answers);
  if (err) return { error: err };

  const member = await db.findMemberById(memberId);
  if (!member) return { error: '会员不存在' };

  const { dimensions, rawDimensions, reliability, itemCounts, contradictions } = scoreFromAnswers(answers);
  const completedAt = new Date().toISOString();
  const profileCtx = extractProfileContext(member);
  const partnerPrefs = member.match?.partnerPrefs || null;
  const meiqiuType = deriveMeiqiuType(dimensions);
  const report = buildAssessmentReport(rawDimensions, reliability, completedAt, answers, contradictions);
  const analysis = generateAnalysis(
    dimensions, reliability, itemCounts, profileCtx, partnerPrefs, rawDimensions, answers, contradictions
  );

  const assessment = {
    version: ASSESSMENT_VERSION,
    dimensions,
    rawDimensions,
    reliability,
    itemCounts,
    contradictions,
    analysis,
    report,
    meiqiuType,
    answers,
    completedAt,
    answeredAt: completedAt,
  };

  member.assessment = assessment;
  syncMeiqiuTypeToProfile(member, meiqiuType, completedAt);
  member.meta = member.meta || {};
  member.meta.updatedAt = new Date().toISOString();
  await db.upsertMember(member);

  try {
    const behaviorLoop = require('./member-ai-behavior-loop');
    behaviorLoop.trackBehaviorAsync(memberId, 'assessment_completed', {
      meiqiuType: meiqiuType?.name || meiqiuType?.code || '',
      summary: `完成三观测评，煤球类型 ${meiqiuType?.name || meiqiuType?.code || ''}`,
    });
  } catch (_) {}

  try {
    const members = require('./members');
    members.scheduleServicePriorityRefresh(memberId);
  } catch (_) {}

  return {
    ok: true,
    assessment: enrichAssessment(assessment, { partnerPrefs, member }),
    meiqiuType,
  };
}

async function getAssessment(memberId) {
  const member = await db.findMemberById(memberId);
  if (!member) return { error: '会员不存在' };
  if (!member.assessment) return { ok: true, assessment: null };
  const shouldRefresh = needsReportRefresh(member.assessment);
  const enriched = enrichAssessment(member.assessment, {
    partnerPrefs: member.match?.partnerPrefs,
    member,
  });
  let dirty = shouldRefresh;
  const storedMeiqiu = member.assessment?.meiqiuType;
  const freshMeiqiu = enriched?.meiqiuType;
  const meiqiuNeedsSave = freshMeiqiu && (
    !storedMeiqiu
    || storedMeiqiu.code !== freshMeiqiu.code
    || storedMeiqiu.quickMatches?.[0]?.reason !== freshMeiqiu.quickMatches?.[0]?.reason
    || storedMeiqiu.pairTable?.[0]?.tierLabel !== freshMeiqiu.pairTable?.[0]?.tierLabel
  );
  if (meiqiuNeedsSave) dirty = true;
  if (enriched?.meiqiuType && !member.values?.meiqiuType?.id) {
    syncMeiqiuTypeToProfile(member, enriched.meiqiuType, enriched.completedAt);
    dirty = true;
  }
  if (dirty && enriched) {
    member.assessment = {
      ...member.assessment,
      version: ASSESSMENT_VERSION,
      report: enriched.report,
      analysis: enriched.analysis,
      meiqiuType: enriched.meiqiuType || member.assessment.meiqiuType,
    };
    member.meta = member.meta || {};
    member.meta.updatedAt = new Date().toISOString();
    await db.upsertMember(member);
  }
  return { ok: true, assessment: enriched };
}

function dimensionSimilarity(da, db) {
  const rawA = da?._raw || da;
  const rawB = db?._raw || db;
  if (rawA?.extraversion != null && rawB?.extraversion != null) {
    return moduleDimensionSimilarity(rawA, rawB);
  }
  return moduleDimensionSimilarity(
    mapLegacyToRaw(da),
    mapLegacyToRaw(db)
  );
}

function mapLegacyToRaw(legacy) {
  if (!legacy) return {};
  const from100 = (v) => (v == null ? 3 : 1 + (v / 100) * 4);
  return {
    extraversion: from100(legacy.socialEnergy),
    conscientiousness: from100(legacy.conscientiousness),
    agreeableness: from100(legacy.empathy),
    emotionalStability: from100(legacy.emotionalStability),
    openness: from100(legacy.adventurous),
    activeCommunication: from100(legacy.communicative),
    savings: from100(legacy.pragmatic),
    familyPriority: from100(legacy.familyOriented),
    mustHaveChildren: from100(legacy.familyOriented),
    riskLow: from100(legacy.stable),
  };
}

function avgLegacyScore(dimensions, keys) {
  const d = dimensions || {};
  const vals = keys.map((k) => d[k]).filter((v) => v != null && Number.isFinite(v));
  if (!vals.length) return null;
  return Math.round(vals.reduce((s, n) => s + n, 0) / vals.length);
}

function moduleText(mod, sectionLabel) {
  if (!mod) return '';
  if (mod.summary) return mod.summary;
  const sec = (mod.sections || []).find((s) => s.label === sectionLabel);
  if (sec?.text) return sec.text;
  const items = mod.tips || mod.items || [];
  if (items.length) return items.slice(0, 2).join('；');
  return '';
}

function buildDimensionBreakdown(da, db) {
  const a = da || {};
  const b = db || {};
  const criticalKeys = new Set(['valueIntegrity', 'familyOriented', 'communicative', 'emotionalStability']);
  return DIMENSIONS.map((key) => {
    const scoreA = Math.round(a[key] ?? 50);
    const scoreB = Math.round(b[key] ?? 50);
    const diff = Math.abs(scoreA - scoreB);
    let fit = '相近';
    if (diff >= 28) fit = '差异大';
    else if (diff >= 20) fit = '需关注';
    else if (diff >= 12) fit = '可磨合';
    else if (diff >= 8) fit = '尚可';
    const note = fit === '相近'
      ? '双方倾向接近，理解成本较低'
      : fit === '差异大'
        ? '差异明显，见面前先沟通预期'
        : fit === '需关注'
          ? '需要红娘提前帮双方对齐预期'
          : '可通过相处慢慢磨合';
    return {
      key,
      label: DIMENSION_LABELS[key] || key,
      scoreA,
      scoreB,
      diff,
      fit,
      note,
      critical: criticalKeys.has(key),
    };
  });
}

function buildValueProfile(assessmentLike) {
  const dimensions = assessmentLike?.dimensions || {};
  const report = assessmentLike?.report || {};
  const analysis = assessmentLike?.analysis || {};
  const modules = report.eightModules || analysis.eightModules || [];
  const findMod = (key) => modules.find((m) => m.key === key);

  const mateValues = findMod('mateValues');
  const loveStyle = findMod('loveStyle');
  const bottomLine = findMod('emotionalBottomLine');
  const attraction = findMod('attraction');

  const domainDefs = [
    {
      key: 'money',
      label: '金钱观',
      scoreKeys: ['pragmatic', 'stable'],
      conclusion: moduleText(mateValues) || mateValues?.summary || '价值坐标整体适中',
    },
    {
      key: 'family',
      label: '生活规划',
      scoreKeys: ['familyOriented', 'traditional'],
      conclusion: moduleText(mateValues) || mateValues?.summary || '生活规划整体适中',
    },
    {
      key: 'career',
      label: '事业与生活',
      scoreKeys: ['pragmatic', 'independent'],
      conclusion: moduleText(mateValues) || mateValues?.summary || '事业与生活倾向需面谈确认',
    },
    {
      key: 'conflict',
      label: '靠近方式',
      scoreKeys: ['communicative', 'emotionalStability'],
      conclusion: loveStyle?.summary || moduleText(loveStyle) || '靠近方式待确认',
      tags: loveStyle?.attachment ? [loveStyle.attachment] : [],
    },
    {
      key: 'intimacy',
      label: '同频吸引力',
      scoreKeys: ['romantic', 'empathy'],
      conclusion: attraction?.summary || (attraction?.traits || []).slice(0, 2).join('，') || '吸引力画像待生成',
    },
    {
      key: 'boundary',
      label: '希望你能',
      scoreKeys: ['valueIntegrity', 'independent'],
      conclusion: bottomLine?.summary || moduleText(bottomLine) || '相处心愿待生成',
    },
  ];

  const domains = domainDefs.map((def) => {
    const score = avgLegacyScore(dimensions, def.scoreKeys) ?? 50;
    const relKeys = def.scoreKeys.filter((k) => assessmentLike?.reliability?.[k] != null);
    const reliability = relKeys.length
      ? Math.round(relKeys.reduce((s, k) => s + (assessmentLike.reliability[k] || 70), 0) / relKeys.length)
      : 75;
    return {
      key: def.key,
      label: def.label,
      score,
      level: score >= 72 ? '高' : score >= 55 ? '中' : '低',
      conclusion: def.conclusion,
      tags: def.tags || [],
      evidence: [def.conclusion].filter(Boolean),
      matchUse: `匹配时重点核对${def.label}`,
      reliability,
      source: 'assessment',
    };
  });

  const meiqiuType = resolveMeiqiuTypeForAssessment(assessmentLike);
  const summary = meiqiuType?.name
    ? `${meiqiuType.name}（${meiqiuType.code || ''}）· ${meiqiuType.tagline || ''}`.trim()
    : domains.slice(0, 2).map((d) => d.conclusion).join('；');

  return {
    version: ASSESSMENT_VERSION,
    domains,
    summary,
    meiqiuType: meiqiuType ? {
      id: resolveTypeId(meiqiuType.id),
      name: meiqiuType.name,
      englishName: meiqiuType.englishName,
      code: meiqiuType.code,
      tagline: meiqiuType.tagline,
      quickMatches: meiqiuType.quickMatches || buildQuickMatches(meiqiuType.code),
      pairTable: meiqiuType.pairTable || buildPairTableForType(meiqiuType.code),
    } : null,
  };
}

function buildAdminView(assessmentLike) {
  const valueProfile = buildValueProfile(assessmentLike);
  const report = assessmentLike?.report || {};
  const analysis = assessmentLike?.analysis || {};
  const modules = report.eightModules || analysis.eightModules || [];
  const meiqiuType = assessmentLike?.meiqiuType || valueProfile.meiqiuType;
  const warnings = [];

  if (report.authenticityWarning) {
    warnings.push({ text: report.authenticityWarning, level: 'warn' });
  }
  const contradictions = report.contradictions || assessmentLike?.contradictions || [];
  if (contradictions.length > 1) {
    warnings.push({ text: '作答一致性偏低，匹配解读宜谨慎', level: 'warn' });
  }

  const moduleBriefs = modules.map((mod) => ({
    key: mod.key,
    title: mod.title,
    summary: mod.summary || '',
    items: (mod.items || mod.tips || []).slice(0, 4),
    sections: (mod.sections || []).slice(0, 3),
  }));

  const loveStyle = modules.find((m) => m.key === 'loveStyle');
  const summaryForMatchmaker = [
    meiqiuType?.name ? `${meiqiuType.emoji || ''} ${meiqiuType.name}（${meiqiuType.code || ''}）`.trim() : '',
    meiqiuType?.tagline || '',
    loveStyle?.summary || analysis.loveStyle || '',
  ].filter(Boolean).join(' · ');

  return {
    summaryForMatchmaker,
    valueDomains: valueProfile.domains,
    meiqiuType,
    eightModules: moduleBriefs,
    reliabilityWarnings: warnings,
  };
}

function buildPairCompatibility(da, db, opts = {}) {
  const dimCompat = dimensionSimilarity(da, db);
  const breakdown = buildDimensionBreakdown(da, db);
  const meiqiuPair = (opts.meiqiuTypeA && opts.meiqiuTypeB)
    ? getMeiqiuPairDynamic(opts.meiqiuTypeA, opts.meiqiuTypeB)
    : null;
  const clientSummary = [
    `${opts.nameA || '会员A'}与${opts.nameB || '会员B'}测评契合度为${dimCompat.score}%。`,
    meiqiuPair?.pairName ? `煤球速配：${meiqiuPair.pairName}（${meiqiuPair.tierLabel}）。` : '',
    dimCompat.tier ? `匹配等级：${dimCompat.tier}。` : '',
    dimCompat.reasons?.length ? `同频点：${dimCompat.reasons.join('、')}。` : '',
    dimCompat.warnings?.length ? `需关注：${dimCompat.warnings.join('、')}。` : '',
  ].filter(Boolean).join('');

  const strongDims = breakdown.filter((d) => d.fit === '相近').slice(0, 3).map((d) => d.label);
  const watchDims = breakdown.filter((d) => d.fit === '需关注' || d.fit === '差异大').slice(0, 3).map((d) => d.label);

  return {
    ...dimCompat,
    meiqiuPair,
    clientSummary,
    introTopics: watchDims.length
      ? [`重点对齐：${watchDims.join('、')}`, '确认靠近方式与煤球底线能否互相接受', '把生活规划和金钱观聊具体']
      : strongDims.length
        ? [`可强调同频：${strongDims.join('、')}`, '确认冲突时的沟通方式能否接受', '把底线问题提前说清楚']
        : ['建议先聊生活规划、同住边界和金钱安排', '确认冲突时的沟通方式能否接受', '把底线问题提前说清楚'],
    matchmakerNotes: clientSummary,
    dimensionBreakdown: breakdown,
    complementaryAreas: strongDims,
    conflictAreas: [...(dimCompat.warnings || []), ...watchDims],
  };
}

function buildProfileSynthesis() { return {}; }
function dimensionCosineSimilarity(da, db) {
  return dimensionSimilarity(da, db).score;
}

module.exports = {
  ASSESSMENT_VERSION,
  DIMENSIONS,
  DIMENSION_LABELS,
  DIMENSION_GROUPS,
  DIMENSION_MATCH_RULES,
  QUESTIONS,
  getQuestions,
  scoreFromAnswers,
  generateAnalysis,
  buildAssessmentReport,
  buildValueProfile,
  ensureReport,
  enrichAssessment,
  extractProfileContext,
  buildProfileSynthesis,
  submitAssessment,
  getAssessment,
  dimensionSimilarity,
  dimensionCosineSimilarity,
  buildPairCompatibility,
  buildDimensionBreakdown,
  MIN_DIM_COMPAT,
  deriveMeiqiuType,
  computeMeiqiuAxes,
  getMeiqiuPairDynamic,
  buildQuickMatches,
  getTypeByCode,
  resolveTypeId,
  buildPairTableForType,
  buildFullPairMatrix,
  getFullPairNameTable,
  resolvePairName,
};
