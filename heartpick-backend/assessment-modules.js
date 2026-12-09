/**
 * 煤球三观测评 v6 · 计分与八模块画像报告
 * 依据《防伪装隐蔽式66道同频三观测评题库》后台规则
 */
const QUESTIONS = require('./assessment-questions');
const copyBank = require('./assessment-copy-bank');

const ASSESSMENT_VERSION = 19;
/** 文案库/报告结构修订号，变更后旧报告自动重算 */
const REPORT_COPY_REVISION = 4;

const LIKERT_LABELS = ['完全不同意', '不太同意', '中立', '比较同意', '完全同意'];

/** 所有计分维度（1-5 分，越高倾向越明显） */
const DIMENSIONS = [
  'extraversion', 'conscientiousness', 'agreeableness', 'emotionalStability', 'openness',
  'anxiousAttachment', 'secureAttachment', 'activeCommunication',
  'savings', 'spending', 'riskLow', 'careerPriority', 'familyPriority', 'lifePriority',
  'wealthAchievement', 'remoteAcceptance', 'selfImprovement', 'stabilityAchievement',
  'familyHelp', 'interpersonalGiving',
  'elderInterferenceAccept', 'parentCareDuty', 'dinkAcceptance', 'cohabitAcceptance',
  'traditionalFilial', 'parentingEquality', 'traditionalMarriage', 'mustHaveChildren',
  'parentCareEqual', 'parentingBoundary', 'sonPreference',
  'whiteLieTolerance', 'angerIntolerance', 'oppositeSexBoundaryStrict', 'oppositeSexBoundaryLoose',
  'coldViolenceIntolerance', 'explosiveConflictIntolerance',
  'forgetRepayTolerance', 'noRepayIntolerance', 'phoneCheckTolerance', 'privacyLeakIntolerance',
  'forgetPromiseTolerance', 'brokenPromiseIntolerance',
  'friendCriticismIntolerance', 'parentCriticismIntolerance',
  'decisionControlIntolerance', 'decisionDependencyIntolerance',
  'freedomNeed', 'reportNeed', 'overCareIntolerance', 'underResponsibilityIntolerance',
  'routineHabit', 'cleanlinessHabit', 'outdoorLeisure', 'ritualNeed',
];

/** 伪装校验：同维度正向+反向题配对 */
const CONTRADICTION_PAIRS = [
  { pos: 'q06', neg: 'q09', dim: 'emotionalStability' },
  { pos: 'q02', neg: 'q08', dim: 'extraversion' },
  { pos: 'q05', neg: 'q13', dim: 'activeCommunication' },
  { pos: 'q03', neg: 'q17', dim: 'conscientiousness' },
  { pos: 'q19', neg: 'q22', dim: 'savings' },
  { pos: 'q21', neg: 'q36', dim: 'riskLow' },
  { pos: 'q39', neg: 'q48', dim: 'elderInterferenceAccept' },
  { pos: 'q49', neg: 'q45', dim: 'traditionalMarriage' },
];

const MATCH_WEIGHTS = {
  family: 0.30,
  values: 0.30,
  personality: 0.25,
  bottomline: 0.10,
  habits: 0.05,
};

const FAMILY_DIMS = [
  'mustHaveChildren', 'dinkAcceptance', 'cohabitAcceptance', 'parentCareDuty',
  'parentCareEqual', 'parentingBoundary', 'elderInterferenceAccept', 'traditionalFilial',
  'traditionalMarriage', 'sonPreference', 'parentingEquality',
];
const VALUES_DIMS = [
  'savings', 'spending', 'riskLow', 'careerPriority', 'familyPriority',
  'lifePriority', 'wealthAchievement', 'remoteAcceptance', 'stabilityAchievement',
];
const PERSONALITY_DIMS = [
  'extraversion', 'conscientiousness', 'agreeableness', 'emotionalStability',
  'openness', 'anxiousAttachment', 'secureAttachment', 'activeCommunication',
];
const BOTTOMLINE_DIMS = [
  'whiteLieTolerance', 'angerIntolerance', 'oppositeSexBoundaryStrict',
  'privacyLeakIntolerance', 'brokenPromiseIntolerance', 'coldViolenceIntolerance',
  'freedomNeed', 'reportNeed', 'decisionControlIntolerance', 'underResponsibilityIntolerance',
];
const HABITS_DIMS = ['routineHabit', 'cleanlinessHabit', 'outdoorLeisure', 'ritualNeed'];

function emptyScores() {
  const d = {};
  for (const k of DIMENSIONS) {
    d[k] = { sum: 0, count: 0 };
  }
  return d;
}

function likertScore(val, reversed) {
  const v = parseInt(val, 10);
  if (v < 1 || v > 5) return null;
  return reversed ? 6 - v : v;
}

function scoreFromAnswers(answers) {
  const raw = emptyScores();
  const itemCounts = {};

  for (const q of QUESTIONS) {
    const ans = answers[q.id];
    if (ans == null || ans === '') continue;

    if (q.type === 'likert') {
      const score = likertScore(ans, !!q.reversed);
      if (score == null) continue;
      for (const [k, w] of Object.entries(q.weights || {})) {
        if (!raw[k]) continue;
        raw[k].sum += score * w;
        raw[k].count += w;
        itemCounts[k] = (itemCounts[k] || 0) + 1;
      }
    } else if (q.type === 'choice') {
      const idx = parseInt(ans, 10);
      const opt = q.options?.[idx];
      if (!opt) continue;
      for (const [k, w] of Object.entries(opt.scores || {})) {
        if (!raw[k]) continue;
        raw[k].sum += w;
        raw[k].count += 1;
        itemCounts[k] = (itemCounts[k] || 0) + 1;
      }
    }
  }

  const dimensions = {};
  const reliability = {};
  for (const k of DIMENSIONS) {
    const { sum, count } = raw[k];
    dimensions[k] = count > 0 ? Math.round((sum / count) * 100) / 100 : null;
    const n = itemCounts[k] || 0;
    reliability[k] = n >= 3 ? 95 : n >= 2 ? 85 : n >= 1 ? 70 : 40;
  }

  const contradictions = detectContradictions(answers);
  return { dimensions, reliability, itemCounts, contradictions };
}

function detectContradictions(answers) {
  const issues = [];
  for (const pair of CONTRADICTION_PAIRS) {
    const a = likertScore(answers[pair.pos], false);
    const b = likertScore(answers[pair.neg], true);
    if (a == null || b == null) continue;
    if (Math.abs(a - b) < 1) {
      issues.push({ dim: pair.dim, pos: pair.pos, neg: pair.neg });
    }
  }
  return issues;
}

function avgDim(dimensions, keys) {
  const vals = keys.map((k) => dimensions[k]).filter((v) => v != null && Number.isFinite(v));
  if (!vals.length) return null;
  return Math.round((vals.reduce((s, n) => s + n, 0) / vals.length) * 100) / 100;
}

function level(score) {
  if (score == null || !Number.isFinite(score)) return '未知';
  if (score >= 4) return '高';
  if (score >= 3) return '中';
  return '低';
}

function isHigh(score) { return score != null && score >= 4; }
function isLow(score) { return score != null && score <= 2.5; }
function isMid(score) { return score != null && score > 2.5 && score < 4; }

/** 依恋类型判定 */
function deriveAttachmentType(dimensions) {
  const anxious = dimensions.anxiousAttachment;
  const secure = dimensions.secureAttachment;
  const passive = dimensions.activeCommunication != null ? 6 - dimensions.activeCommunication : null;
  const aloneNeed = dimensions.extraversion != null ? 6 - dimensions.extraversion : null;

  if (secure != null && secure >= 4 && (anxious == null || anxious <= 3)) {
    return '安全型';
  }
  if (anxious != null && anxious >= 4 && (passive == null || passive <= 3.5)) {
    return '焦虑型';
  }
  if ((passive != null && passive >= 4) || (aloneNeed != null && aloneNeed >= 4 && (anxious == null || anxious <= 3))) {
    return '回避型';
  }
  if (secure != null && secure >= 3.5) return '偏安全型';
  if (anxious != null && anxious >= 3.5) return '偏焦虑型';
  return '混合型';
}

/** 冲突处理风格 */
function deriveConflictStyle(dimensions) {
  const active = dimensions.activeCommunication;
  const stable = dimensions.emotionalStability;
  if (active != null && active >= 4 && stable != null && stable >= 3.5) {
    return '主动沟通型';
  }
  if (stable != null && stable >= 4 && (active == null || active <= 3)) {
    return '冷静型';
  }
  if (stable != null && stable <= 2.5) {
    return '情绪型';
  }
  if (active != null && active >= 3.5) return '主动沟通型';
  if (stable != null && stable >= 3) return '冷静型';
  return '情绪型';
}

/** 责任模式 */
function deriveResponsibilityMode(dimensions) {
  const give = avgDim(dimensions, ['agreeableness', 'familyHelp', 'interpersonalGiving']);
  const depend = avgDim(dimensions, ['anxiousAttachment']);
  const equal = avgDim(dimensions, ['parentingEquality', 'parentCareEqual']);
  if (give != null && give >= 4 && (depend == null || depend <= 3)) return '付出型';
  if (depend != null && depend >= 4) return '依赖型';
  if (equal != null && equal >= 3.5) return '平等型';
  if (give != null && give >= 3.5) return '付出型';
  return '平等型';
}

function buildMateValues(dimensions, answers) {
  return copyBank.composeMateValues(dimensions, answers);
}

function buildLoveStyle(dimensions, answers) {
  const attachment = deriveAttachmentType(dimensions);
  const conflict = deriveConflictStyle(dimensions);
  const responsibility = deriveResponsibilityMode(dimensions);
  return copyBank.composeLoveStyle(dimensions, answers, attachment, conflict, responsibility);
}

function buildEmotionalBottomLine(dimensions, answers) {
  return copyBank.composeEmotionalBottomLine(dimensions, answers);
}

function buildSocialEnergy(dimensions, answers) {
  const ext = dimensions.extraversion;
  return copyBank.composeSocialEnergy(dimensions, answers, ext, level);
}

function buildSocialState(dimensions, answers) {
  return copyBank.composeSocialState(dimensions, answers);
}

function buildAttraction(dimensions, answers) {
  const mod = copyBank.composeAttraction(dimensions, answers);
  return {
    ...mod,
    summary: mod.narrative || mod.summary,
    items: [],
    traits: mod.traits || [],
  };
}

function buildInteractionAdvice(dimensions, answers) {
  const attachment = deriveAttachmentType(dimensions);
  return copyBank.composeInteractionAdvice(dimensions, answers, attachment);
}

function buildGrowthAreas(dimensions, answers) {
  return copyBank.composeGrowthAreas(dimensions, answers);
}

function buildEightModuleReport(dimensions, answers, contradictions = []) {
  const modules = [
    buildMateValues(dimensions, answers),
    buildLoveStyle(dimensions, answers),
    buildEmotionalBottomLine(dimensions, answers),
    buildSocialEnergy(dimensions, answers),
    buildSocialState(dimensions, answers),
    buildAttraction(dimensions, answers),
    buildInteractionAdvice(dimensions, answers),
    buildGrowthAreas(dimensions, answers),
  ];

  const authenticityWarning = contradictions.length > 2
    ? '你可能在作答时有所顾虑，不妨放松一点，真实的选择才是最适合你的。'
    : null;

  return {
    version: ASSESSMENT_VERSION,
    modules,
    authenticityWarning,
    contradictions: contradictions.length ? contradictions : undefined,
    fullSummary: modules.map((m) => m.summary).join('\n\n'),
  };
}

/** 映射到旧版 0-100 维度，供匹配算法兼容 */
function mapToLegacyDimensions(dimensions) {
  const to100 = (v) => (v == null ? 50 : Math.round(((v - 1) / 4) * 100));
  const a = (keys) => to100(avgDim(dimensions, keys));

  return {
    romantic: a(['ritualNeed', 'agreeableness']),
    pragmatic: a(['savings', 'conscientiousness', 'stabilityAchievement']),
    independent: a(['parentingBoundary', 'freedomNeed', 'parentingEquality']),
    familyOriented: a(['familyPriority', 'mustHaveChildren', 'parentCareDuty']),
    adventurous: a(['openness', 'outdoorLeisure', 'remoteAcceptance']),
    stable: a(['riskLow', 'routineHabit', 'stabilityAchievement']),
    communicative: to100(dimensions.activeCommunication),
    traditional: a(['traditionalFilial', 'traditionalMarriage', 'sonPreference']),
    emotionalStability: to100(dimensions.emotionalStability),
    empathy: to100(dimensions.agreeableness),
    optimism: a(['lifePriority', 'openness']),
    conscientiousness: to100(dimensions.conscientiousness),
    socialEnergy: to100(dimensions.extraversion),
    valueIntegrity: a(['brokenPromiseIntolerance', 'privacyLeakIntolerance', 'angerIntolerance']),
  };
}

function groupScore(dimensions, keys) {
  const vals = keys.map((k) => dimensions[k]).filter((v) => v != null);
  if (!vals.length) return 3;
  return vals.reduce((s, n) => s + n, 0) / vals.length;
}

function dimensionSimilarity(da, db) {
  const groups = [
    { keys: FAMILY_DIMS, weight: MATCH_WEIGHTS.family, label: '生活规划' },
    { keys: VALUES_DIMS, weight: MATCH_WEIGHTS.values, label: '价值坐标' },
    { keys: PERSONALITY_DIMS, weight: MATCH_WEIGHTS.personality, label: '靠近方式' },
    { keys: BOTTOMLINE_DIMS, weight: MATCH_WEIGHTS.bottomline, label: '希望你能' },
    { keys: HABITS_DIMS, weight: MATCH_WEIGHTS.habits, label: '同频习惯' },
  ];

  let weightedSum = 0;
  let weightTotal = 0;
  const reasons = [];
  const warnings = [];

  for (const g of groups) {
    const va = groupScore(da, g.keys);
    const vb = groupScore(db, g.keys);
    const diff = Math.abs(va - vb);
    const sim = Math.max(0, 100 - diff * 25);
    weightedSum += sim * g.weight;
    weightTotal += g.weight;
    if (diff <= 0.8) reasons.push(`${g.label}非常接近`);
    else if (diff <= 1.5) reasons.push(`${g.label}大体一致，小差异可磨合`);
    else if (diff >= 2.5) warnings.push(`${g.label}存在明显差异，见面前建议对齐`);
  }

  const score = weightTotal > 0 ? Math.round(weightedSum / weightTotal) : 50;
  let tier = '可磨合适配';
  if (score >= 90) tier = '高度适配';
  else if (score < 70) tier = '底层冲突风险';

  return {
    score,
    tier,
    reasons: [...new Set(reasons)].slice(0, 4),
    warnings: [...new Set(warnings)].slice(0, 4),
    passesThreshold: score >= 70,
    minThreshold: 70,
  };
}

function validateAnswers(answers) {
  if (!answers || typeof answers !== 'object') return '请提交答题结果';
  const missing = QUESTIONS.filter((q) => {
    const v = answers[q.id];
    return v == null || v === '';
  });
  if (missing.length > QUESTIONS.length / 2) {
    return `请至少完成 ${Math.ceil(QUESTIONS.length * 0.8)} 道题目（当前 ${QUESTIONS.length - missing.length}/${QUESTIONS.length}）`;
  }
  if (missing.length > Math.floor(QUESTIONS.length * 0.2)) {
    return `还有 ${missing.length} 道题未作答，请完成后再提交`;
  }
  return null;
}

function getPublicQuestions() {
  return QUESTIONS.map((q) => ({
    id: q.id,
    text: q.text,
    type: q.type,
    module: q.module || "",
    dimension: q.dimension || "",
    reversed: !!q.reversed,
    options: q.type === "choice"
      ? q.options.map((o, i) => ({ index: i, label: o.label }))
      : undefined,
  }));
}

function isLegacyReport(modules) {
  if (!Array.isArray(modules) || !modules.length) return true;
  const mate = modules.find((m) => m.key === 'mateValues');
  const bottom = modules.find((m) => m.key === 'emotionalBottomLine');
  if (mate && (mate.sections || []).length > 0) return true;
  if (bottom && bottom.title === '煤球底线') return true;
  if (bottom && (bottom.items || []).length > 0 && !(bottom.summary || '').trim()) return true;
  const summary = mate?.summary || '';
  if (summary && summary.length < 80) return true;
  return false;
}

function needsReportRefresh(assessment) {
  const report = assessment?.report;
  if (!report?.eightModules?.length) return true;
  if (report.version !== ASSESSMENT_VERSION) return true;
  if (report.copyRevision !== REPORT_COPY_REVISION) return true;
  if (isLegacyReport(report.eightModules)) return true;
  return false;
}

module.exports = {
  ASSESSMENT_VERSION,
  REPORT_COPY_REVISION,
  isLegacyReport,
  needsReportRefresh,
  QUESTIONS,
  DIMENSIONS,
  LIKERT_LABELS,
  MATCH_WEIGHTS,
  scoreFromAnswers,
  detectContradictions,
  buildEightModuleReport,
  mapToLegacyDimensions,
  dimensionSimilarity,
  validateAnswers,
  getPublicQuestions,
  avgDim,
  level,
};
