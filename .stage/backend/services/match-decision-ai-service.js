/**
 * Match Decision AI — 智谱 BigModel 婚恋顾问分析报告
 */

const contextBuilder = require('./match-decision-context-builder');
const promptBuilder = require('./match-decision-prompt-builder');
const textSanitizer = require('./match-decision-text-sanitizer');
const matchAiRuntime = require('../match-ai-runtime');

const ENABLED = String(process.env.MATCH_DECISION_AI_ENABLED || process.env.MATCH_REASON_LLM_ENABLED || 'false').toLowerCase() === 'true';
const TIMEOUT_MS = Math.min(120000, Math.max(8000, parseInt(process.env.MATCH_DECISION_AI_TIMEOUT_MS || '60000', 10) || 60000));

const LEVEL_STARS = {
  非常建议: 5,
  建议: 4,
  可尝试: 3,
  谨慎安排: 2,
  暂不建议: 1,
};

const GENERIC_REASON_RE = /^(兴趣一致|价值观相似|综合条件不错|性格互补|条件匹配|双方条件|都比较优秀)/;

let aiService = null;
function getAiService() {
  if (!aiService) {
    try { aiService = require('../ai-service'); } catch { aiService = null; }
  }
  return aiService;
}

function isEnabled() {
  if (!ENABLED) return false;
  const svc = getAiService();
  return !!(svc && matchAiRuntime.isMatchAiConfigured());
}

function stripJsonFence(text) {
  let s = String(text || '').trim();
  const m = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (m) s = m[1].trim();
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start >= 0 && end > start) s = s.slice(start, end + 1);
  return s;
}

function asStringArray(v, max = 8) {
  if (!Array.isArray(v)) return [];
  return v.slice(0, max).map((x) => {
    if (typeof x === 'string') return x.trim();
    if (x && typeof x === 'object') {
      return String(x.reason || x.point || x.risk || x.text || '').slice(0, 220);
    }
    return String(x).slice(0, 220);
  }).filter(Boolean);
}

function clampScore(n, fallback = 0) {
  const x = parseInt(n, 10);
  if (!Number.isFinite(x)) return fallback;
  return Math.max(0, Math.min(100, x));
}

function normalizeLevel(level, ruleScore) {
  const s = String(level || '').trim();
  if (LEVEL_STARS[s]) return s;
  if (ruleScore >= 82) return '非常建议';
  if (ruleScore >= 72) return '建议';
  if (ruleScore >= 62) return '可尝试';
  if (ruleScore >= 52) return '谨慎安排';
  return '暂不建议';
}

function mapCoreReason(arr) {
  return (arr || []).slice(0, 6).map((x) => {
    if (typeof x === 'string') return { reason: x, evidence: '' };
    return {
      reason: x?.reason || x?.point || x?.text || String(x),
      evidence: x?.evidence || '',
    };
  }).filter((x) => x.reason && !GENERIC_REASON_RE.test(String(x.reason).slice(0, 12)));
}

function mapMutualAttraction(arr) {
  return (arr || []).slice(0, 6).map((x) => {
    if (typeof x === 'string') return { point: x, target: '双向', evidence: '' };
    return {
      point: x?.point || x?.text || String(x),
      target: x?.target || x?.who || '双向',
      evidence: x?.evidence || '',
    };
  }).filter((x) => x.point);
}

function mapRisks(arr) {
  return (arr || []).slice(0, 6).map((x) => {
    if (typeof x === 'string') return { risk: x, level: '中', manifestation: '', evidence: '' };
    return {
      risk: x?.risk || x?.point || x?.text || String(x),
      level: ['低', '中', '高'].includes(x?.level) ? x.level : (x?.severity === 'high' ? '高' : x?.severity === 'low' ? '低' : '中'),
      manifestation: x?.manifestation || x?.evidence || '',
      evidence: x?.evidence || '',
      confirm_before_meet: !!x?.confirm_before_meet,
    };
  }).filter((x) => x.risk);
}

function normalizeDatingStrategy(raw) {
  const ds = raw?.dating_strategy || raw?.datingStrategy || {};
  if (typeof ds === 'string') return { pacing: ds, chat_tips: [], avoid_topics: [], interaction_style: [], both_should_note: [] };
  return {
    chat_tips: asStringArray(ds.chat_tips || ds.chatTips, 5),
    avoid_topics: asStringArray(ds.avoid_topics || ds.topics_to_avoid || ds.avoidTopics, 5),
    interaction_style: asStringArray(ds.interaction_style || ds.interactionStyle, 4),
    pacing: String(ds.pacing || ds.pace || '').slice(0, 200),
    both_should_note: asStringArray(ds.both_should_note || ds.bothShouldNote, 4),
  };
}

function normalizeCoachAdvice(raw) {
  const ca = raw?.coach_advice || raw?.coachAdvice || {};
  return {
    how_to_introduce: String(ca.how_to_introduce || ca.howToIntroduce || '').slice(0, 300),
    introduce_first: String(ca.introduce_first || ca.introduceFirst || '同步').slice(0, 40),
    emphasize: asStringArray(ca.emphasize, 5),
    do_not_say: asStringArray(ca.do_not_say || ca.doNotSay, 5),
    when_to_push: String(ca.when_to_push || ca.whenToPush || '').slice(0, 200),
    when_not_to_push: String(ca.when_not_to_push || ca.whenNotToPush || '').slice(0, 200),
    observe_after_first: asStringArray(ca.observe_after_first || ca.observeAfterFirst, 5),
    second_date_recommend: ca.second_date_recommend !== false && ca.secondDateRecommend !== false,
    second_date_note: String(ca.second_date_note || ca.secondDateNote || '').slice(0, 200),
  };
}

function normalizeRelationshipPrediction(raw, ruleScore) {
  const rp = raw?.relationship_prediction || raw?.relationshipPrediction || {};
  return {
    recommend_index: clampScore(rp.recommend_index ?? raw.recommend_score, ruleScore),
    long_term_prob: clampScore(rp.long_term_prob ?? rp.long_term_probability, 0),
    marriage_stability_prob: clampScore(rp.marriage_stability_prob ?? rp.marriageStabilityProb, 0),
    dating_6m_prob: clampScore(rp.dating_6m_prob ?? rp.six_month_prob ?? rp.three_month_success_prob, 0),
    risk_level: ['低', '中', '高'].includes(rp.risk_level) ? rp.risk_level : '中',
    growth_potential: String(rp.growth_potential || rp.growthPotential || '').slice(0, 200),
    worth_priority: rp.worth_priority === true || rp.worthPriority === true || ruleScore >= 78,
  };
}

function buildLegacyFields(consultant, ruleScore) {
  const corePoints = consultant.core_reason.map((r) => ({
    point: r.reason,
    evidence: r.evidence,
    strength: 'medium',
  }));
  const risks = consultant.potential_risks.map((r) => ({
    risk: r.risk,
    evidence: r.manifestation || r.evidence,
    severity: r.level === '高' ? 'high' : r.level === '低' ? 'low' : 'medium',
    confirm_before_meet: r.confirm_before_meet,
  }));
  const hongniang = [
    ...consultant.coach_advice.emphasize,
    ...consultant.coach_advice.observe_after_first,
  ].slice(0, 6);
  const firstDate = [
    ...consultant.dating_strategy.interaction_style,
    consultant.dating_strategy.pacing,
  ].filter(Boolean).slice(0, 5);

  return {
    overall_match_score: consultant.recommend_score,
    confidence: clampScore(consultant.relationship_prediction.recommend_index, 65),
    summary: consultant.admin_summary || consultant.recommend_reason,
    core_match_points: corePoints,
    potential_risks: risks,
    hongniang_focus: hongniang,
    first_date_suggestions: firstDate,
    topics_to_avoid: consultant.dating_strategy.avoid_topics,
    red_flags: consultant.red_flags,
    green_flags: consultant.match_highlights,
    final_recommendation: {
      // 仅「建议/非常建议」(≥4★) 才建议见面；3★「可尝试」属谨慎，避免与展示等级冲突
      recommend_meet: consultant.recommend_stars >= 4,
      tier: consultant.recommend_stars >= 4
        ? 'strong'
        : consultant.recommend_stars === 3
          ? 'cautious'
          : consultant.recommend_stars >= 2
            ? 'cautious'
            : 'reject',
      headline: consultant.admin_summary,
      primary_action: consultant.coach_advice.how_to_introduce || consultant.coach_advice.when_to_push,
    },
    relationship_prediction: {
      three_month_success_prob: consultant.relationship_prediction.dating_6m_prob,
      long_term_risk: consultant.potential_risks[0]?.risk || '',
    },
  };
}

function pickDimText(dim, fallback = '') {
  if (!dim) return fallback;
  if (typeof dim === 'string') return String(dim).trim();
  return String(dim.content || dim.text || dim.analysis || fallback).trim();
}

function clampMatchIndex10(v, fallback = 5) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(1, Math.min(10, Math.round(n)));
}

const RELATION_QUALITATIVE = new Set(['强强联合', '精准扶贫', '能量互补', '互相损耗']);

function normalizeRelationQualitative(raw) {
  const s = String(raw || '').trim();
  if (RELATION_QUALITATIVE.has(s)) return s;
  if (/强强/.test(s)) return '强强联合';
  if (/扶贫|补给|不对等/.test(s)) return '精准扶贫';
  if (/损耗|消耗|内耗/.test(s)) return '互相损耗';
  if (/互补|能量/.test(s)) return '能量互补';
  return s.slice(0, 20) || '能量互补';
}

function normalizeFromRecommendation(raw, ruleScore) {
  const rec = raw.recommendation || raw || {};
  const promptVersion = require('../ai-prompt/match-decision-recommend-reason').PROMPT_VERSION;

  // v8 深度内参四段
  const hasV8 = !!(rec.survivalConsistency || rec.subconsciousContract
    || rec.negativeTension || rec.consultantStrategy);
  // v7 五段格式（兼容历史缓存）
  const hasV7 = !!(rec.coreAttraction || rec.dimensionBreakdown || rec.stageEvolution || rec.ultimateAdvice);

  // 兼容旧四段
  const forecast = rec.firstMeetForecast || {};
  const why = rec.whyRecommend || {};
  const coach = rec.coachPush || {};
  const risks = Array.isArray(rec.topRisks) ? rec.topRisks.slice(0, 3) : [];

  const survivalIn = rec.survivalConsistency || {};
  const contractIn = rec.subconsciousContract || {};
  const tensionIn = rec.negativeTension || {};
  const strategyIn = rec.consultantStrategy || {};

  const coreAttraction = rec.coreAttraction || {};
  const dims = rec.dimensionBreakdown || {};
  const stage = rec.stageEvolution || {};

  const survivalConsistency = {
    title: String(survivalIn.title || '核心生存逻辑匹配度').slice(0, 40),
    money_power_mode: String(survivalIn.moneyPowerMode || '').trim().slice(0, 1200),
    social_mobility_sync: String(survivalIn.socialMobilitySync || '').trim().slice(0, 1200),
    content: pickDimText(survivalIn).slice(0, 1600),
    evidence_sources: asStringArray(survivalIn.evidenceSources, 6),
  };

  const subconsciousContract = {
    title: String(contractIn.title || '隐性心理契约分析').slice(0, 40),
    male_core_deficit: String(contractIn.maleCoreDeficit || '').trim().slice(0, 1200),
    female_core_deficit: String(contractIn.femaleCoreDeficit || '').trim().slice(0, 1200),
    role_archetypes: String(contractIn.roleArchetypes || '').trim().slice(0, 1200),
    content: pickDimText(contractIn).slice(0, 1600),
    evidence_sources: asStringArray(contractIn.evidenceSources, 6),
  };

  const negativeTension = {
    title: String(tensionIn.title || '性格负面张力评估').slice(0, 40),
    fatal_repulsion: String(tensionIn.fatalRepulsion || '').trim().slice(0, 1200),
    defense_collision: String(tensionIn.defenseCollision || '').trim().slice(0, 1200),
    content: pickDimText(tensionIn).slice(0, 1600),
    evidence_sources: asStringArray(tensionIn.evidenceSources, 6),
  };

  const matchIndex10 = clampMatchIndex10(
    strategyIn.matchIndex,
    Number.isFinite(Number(rec.overallMatchIndex))
      ? Math.round(Number(rec.overallMatchIndex) / 10)
      : 5
  );
  const relationQualitative = normalizeRelationQualitative(strategyIn.relationQualitative);
  const interventionFocus = String(strategyIn.interventionFocus || '').trim().slice(0, 1200);

  const consultantStrategy = {
    title: String(strategyIn.title || '撮合实战决策建议').slice(0, 40),
    match_index: matchIndex10,
    relation_qualitative: relationQualitative,
    intervention_focus: interventionFocus,
    content: pickDimText(strategyIn).slice(0, 1200),
  };

  const attractionContent = pickDimText(coreAttraction)
    || String(why.content || '').trim()
    || survivalConsistency.content
    || subconsciousContract.content;
  const survival = pickDimText(dims.survivalLogic) || [
    survivalConsistency.money_power_mode,
    survivalConsistency.social_mobility_sync,
    survivalConsistency.content,
  ].filter(Boolean).join('\n');
  const values = pickDimText(dims.valueAlignment) || subconsciousContract.content;
  const psych = pickDimText(dims.psychologicalDynamics) || [
    subconsciousContract.role_archetypes,
    negativeTension.defense_collision,
  ].filter(Boolean).join('\n');
  const lifestyle = pickDimText(dims.lifestyleCompatibility) || '';
  const riskDim = pickDimText(dims.riskAssessment) || [
    negativeTension.fatal_repulsion,
    negativeTension.defense_collision,
    negativeTension.content,
  ].filter(Boolean).join('\n');

  const honeymoon = String(stage.honeymoon || '').trim();
  const adjustment = String(stage.adjustment || '').trim();
  const stability = String(stage.stability || '').trim();
  const stageContent = String(stage.content || forecast.content || '').trim()
    || negativeTension.content
    || consultantStrategy.content;

  const ultimateAdvice = String(
    rec.ultimateAdvice
    || coach.ultimateAdvice
    || interventionFocus
    || consultantStrategy.content
    || ''
  ).trim();

  const dimension_breakdown = {
    title: String(dims.title || (hasV8 ? '深度内参维度' : '深度维度拆解')).slice(0, 40),
    survival_logic: {
      title: String(dims.survivalLogic?.title || survivalConsistency.title || '核心生存逻辑匹配度').slice(0, 40),
      content: survival.slice(0, 1600),
    },
    value_alignment: {
      title: String(dims.valueAlignment?.title || subconsciousContract.title || '隐性心理契约分析').slice(0, 40),
      content: values.slice(0, 1600),
    },
    psychological_dynamics: {
      title: String(dims.psychologicalDynamics?.title || '角色与防御动力学').slice(0, 40),
      content: psych.slice(0, 1600),
    },
    lifestyle_compatibility: {
      title: String(dims.lifestyleCompatibility?.title || '生活审美与细节张力').slice(0, 40),
      content: lifestyle.slice(0, 1600),
    },
    risk_assessment: {
      title: String(dims.riskAssessment?.title || negativeTension.title || '性格负面张力评估').slice(0, 40),
      content: riskDim.slice(0, 1600),
    },
  };

  const stage_evolution = {
    title: String(stage.title || forecast.title || '压力场景演变推演').slice(0, 40),
    honeymoon: honeymoon.slice(0, 800),
    adjustment: adjustment.slice(0, 800),
    stability: stability.slice(0, 800),
    content: stageContent.slice(0, 800),
  };

  const core_attraction = {
    title: String(coreAttraction.title || survivalConsistency.title || '核心生存逻辑匹配度').slice(0, 40),
    content: attractionContent.slice(0, 1600),
    evidence_sources: asStringArray(
      coreAttraction.evidenceSources
      || survivalConsistency.evidence_sources
      || why.evidenceSources,
      6
    ),
  };

  const potential_risks = (risks.length
    ? risks
    : [
      negativeTension.fatal_repulsion && {
        risk: '致命排斥点',
        why: negativeTension.fatal_repulsion,
        manifestation: negativeTension.defense_collision,
        mitigation: interventionFocus,
      },
      riskDim && !negativeTension.fatal_repulsion && {
        risk: '负面张力',
        why: riskDim,
        manifestation: '',
        mitigation: '',
      },
    ].filter(Boolean)
  ).map((r) => ({
    risk: r?.risk || '',
    level: '中',
    why_detail: String(r?.why || '').slice(0, 800),
    manifestation: String(r?.manifestation || '').slice(0, 800),
    evidence: String(r?.mitigation || '').slice(0, 800),
    confirm_before_meet: true,
  })).filter((x) => x.risk || x.why_detail);

  const aiIndexRaw = Number(rec.overallMatchIndex);
  const aiIndex = Number.isFinite(aiIndexRaw)
    ? aiIndexRaw
    : (hasV8 ? matchIndex10 * 10 : NaN);
  const score = Number.isFinite(aiIndex)
    ? clampScore(aiIndex, clampScore(ruleScore, 0))
    : clampScore(ruleScore, 0);
  const level = normalizeLevel(null, score);
  const stars = LEVEL_STARS[level] || 3;
  const verdict = String(rec.overallMatchVerdict || '').slice(0, 240)
    || (hasV8 ? `${relationQualitative} · 撮合指数 ${matchIndex10}/10` : '');

  const dimHighlights = [
    survivalConsistency.money_power_mode && `财权：${survivalConsistency.money_power_mode.slice(0, 80)}`,
    survivalConsistency.social_mobility_sync && `上升力：${survivalConsistency.social_mobility_sync.slice(0, 80)}`,
    subconsciousContract.role_archetypes && `角色：${subconsciousContract.role_archetypes.slice(0, 80)}`,
    negativeTension.fatal_repulsion && `排斥：${negativeTension.fatal_repulsion.slice(0, 80)}`,
    survival && !hasV8 && `硬件：${survival.slice(0, 80)}`,
    values && !hasV8 && `价值观：${values.slice(0, 80)}`,
    psych && !hasV8 && `性格：${psych.slice(0, 80)}`,
    lifestyle && !hasV8 && `生活：${lifestyle.slice(0, 80)}`,
    riskDim && !hasV8 && `风险：${riskDim.slice(0, 80)}`,
  ].filter(Boolean);

  const legacyWhyReasons = asStringArray(why.longTermReasons, 5);
  const match_highlights = dimHighlights.length ? dimHighlights : legacyWhyReasons;

  const scenarios = [
    honeymoon && `热恋期：${honeymoon.slice(0, 60)}`,
    adjustment && `磨合期：${adjustment.slice(0, 60)}`,
    stability && `稳定期：${stability.slice(0, 60)}`,
    ...asStringArray(forecast.scenarios, 4),
  ].filter(Boolean).slice(0, 6);

  const coach_advice = {
    how_to_introduce: String(coach.howToIntroduce || interventionFocus || '').slice(0, 800),
    opening_line: String(coach.openingLine || '').slice(0, 300),
    introduce_first: String(coach.whoShouldInitiate || '').slice(0, 120),
    when_to_exchange_contact: String(coach.whenToExchangeContact || '').slice(0, 300),
    emphasize: asStringArray(coach.topicsToDiscuss, 6),
    do_not_say: asStringArray(coach.topicsToAvoid, 6),
    cold_start_recovery: String(coach.coldStartRecovery || '').slice(0, 400),
    slow_burn_advance: String(coach.slowBurnAdvance || '').slice(0, 400),
    ultimate_advice: ultimateAdvice.slice(0, 800),
    when_to_push: '',
    when_not_to_push: '',
    observe_after_first: [],
    second_date_recommend: matchIndex10 >= 6,
    second_date_note: ultimateAdvice.slice(0, 800),
  };

  return {
    recommend_level: level,
    recommend_score: score,
    recommend_stars: stars,
    recommend_reason: attractionContent.slice(0, 1600),
    overall_match_verdict: verdict,
    match_index_10: hasV8 ? matchIndex10 : null,
    relation_qualitative: hasV8 ? relationQualitative : '',
    survival_consistency: survivalConsistency,
    subconscious_contract: subconsciousContract,
    negative_tension: negativeTension,
    consultant_strategy: consultantStrategy,
    core_attraction,
    dimension_breakdown,
    stage_evolution,
    ultimate_advice: ultimateAdvice.slice(0, 800),
    core_reason: mapCoreReason([
      attractionContent && { reason: attractionContent.slice(0, 500), evidence: (core_attraction.evidence_sources || []).join('、') },
      ...match_highlights.map((h) => ({ reason: `长期：${h}`, evidence: '' })),
    ].filter(Boolean)),
    mutual_attraction: attractionContent
      ? [{ point: attractionContent.slice(0, 240), target: '双方', evidence: '' }]
      : [],
    potential_risks: mapRisks(potential_risks),
    dating_strategy: {
      chat_tips: asStringArray(coach.topicsToDiscuss, 6),
      avoid_topics: asStringArray(coach.topicsToAvoid, 6),
      interaction_style: scenarios,
      pacing: stageContent.slice(0, 400),
      both_should_note: ultimateAdvice ? [ultimateAdvice] : [],
    },
    match_highlights,
    red_flags: [],
    coach_advice,
    first_meet_forecast: {
      content: stageContent.slice(0, 1600) || [honeymoon, adjustment, stability].filter(Boolean).join('\n'),
      scenarios,
      evidence_sources: asStringArray(
        forecast.evidenceSources || coreAttraction.evidenceSources || survivalConsistency.evidence_sources,
        6
      ),
      title: stage_evolution.title,
    },
    relationship_prediction: normalizeRelationshipPrediction({}, score),
    admin_summary: (verdict || ultimateAdvice || attractionContent).slice(0, 280),
    _meta: {
      engine: 'match-decision-ai',
      version: promptVersion,
      format: hasV8 ? 'depth-internal-brief' : (hasV7 ? 'five-section-report' : 'recommendation'),
      rule_score: clampScore(ruleScore, 0),
      ai_match_index: Number.isFinite(aiIndex) ? clampScore(aiIndex, 0) : null,
      match_index_10: hasV8 ? matchIndex10 : null,
      relation_qualitative: hasV8 ? relationQualitative : null,
    },
  };
}

function normalizeReport(raw, ruleScore, context) {
  if (
    raw?.recommendation?.survivalConsistency
    || raw?.recommendation?.subconsciousContract
    || raw?.recommendation?.negativeTension
    || raw?.recommendation?.consultantStrategy
    || raw?.recommendation?.coreAttraction
    || raw?.recommendation?.dimensionBreakdown
    || raw?.recommendation?.stageEvolution
    || raw?.recommendation?.firstMeetForecast
    || raw?.recommendation?.whyRecommend
    || raw?.recommendation?.coachPush
  ) {
    const consultant = normalizeFromRecommendation(raw, ruleScore);
    const legacy = buildLegacyFields(consultant, ruleScore);
    const report = { ...legacy, consultant_report: consultant };
    return textSanitizer.sanitizeConsultantReport(report);
  }

  const score = clampScore(
    raw.recommend_score ?? raw.overall_match_score,
    ruleScore || 0
  );
  const level = normalizeLevel(raw.recommend_level, score);
  const stars = LEVEL_STARS[level] || 3;

  const consultant = {
    recommend_level: level,
    recommend_score: score,
    recommend_stars: stars,
    recommend_reason: String(raw.recommend_reason || raw.summary || '').slice(0, 400),
    core_reason: mapCoreReason(raw.core_reason || raw.core_match_points),
    mutual_attraction: mapMutualAttraction(raw.mutual_attraction),
    potential_risks: mapRisks(raw.potential_risks),
    dating_strategy: normalizeDatingStrategy(raw),
    match_highlights: asStringArray(raw.match_highlights || raw.green_flags, 6),
    red_flags: asStringArray(raw.red_flags, 6),
    coach_advice: normalizeCoachAdvice(raw),
    relationship_prediction: normalizeRelationshipPrediction(raw, score),
    admin_summary: String(raw.admin_summary || raw.recommend_reason || raw.summary || '').slice(0, 200),
    _meta: {
      engine: 'match-decision-ai',
      version: 'decision-ai-v3-consultant',
    },
  };

  const legacy = buildLegacyFields(consultant, ruleScore);
  const report = { ...legacy, consultant_report: consultant };
  return textSanitizer.sanitizeConsultantReport(report);
}

function inferSources(context) {
  const src = ['rule_engine'];
  const blocks = [context?.会员A, context?.会员B].filter(Boolean);
  for (const a of blocks) {
    if (a.测评66题?.completed || a.测评66题?.answers?.length || a.测评摘要?.completed) src.push('assessment');
    if (a.AI画像?.画像摘要) src.push('ai_portrait');
    if (a.历史反馈?.反馈总数) src.push('feedback');
    if ((a.长期记忆 || []).length) src.push('memory');
    if (a.偏好画像?.拒绝倾向?.length) src.push('learning');
    if (a.近期状态?.本周心情) src.push('recent_state');
    if ((a.派对记录 || []).length) src.push('date_history');
    if ((a.历史访谈 || []).length) src.push('interview');
    if ((a.历史聊天?.messages || []).length) src.push('chat');
    if ((a.活动记录 || []).length) src.push('event');
    if (a.红娘备注) src.push('admin_notes');
    if (a.择偶要求?.partnerPrefs) src.push('partner_prefs');
  }
  return [...new Set(src)];
}

function validateReport(report) {
  if (!report?.consultant_report) return { ok: false, reason: 'empty' };
  const c = report.consultant_report;
  const summary = c.admin_summary || c.recommend_reason || c.first_meet_forecast?.content;
  if (!summary || summary.length < 20) return { ok: false, reason: 'summary_too_short' };
  const hasBrief = !!(c.survival_consistency?.content
    || c.subconscious_contract?.content
    || c.negative_tension?.content
    || c.consultant_strategy?.intervention_focus
    || c.consultant_strategy?.content);
  if (!c.core_reason?.length && !c.potential_risks?.length && !c.first_meet_forecast?.content && !hasBrief) {
    return { ok: false, reason: 'no_reason_or_risk' };
  }
  const hasCoach = c.coach_advice?.how_to_introduce
    || c.coach_advice?.opening_line
    || c.coach_advice?.emphasize?.length
    || c.dating_strategy?.chat_tips?.length
    || c.consultant_strategy?.intervention_focus
    || c.ultimate_advice;
  if (!hasCoach) {
    return { ok: false, reason: 'no_coach_advice' };
  }
  return { ok: true };
}

function applyToCopilotReport(copilotReport, decisionAi) {
  if (!copilotReport || !decisionAi) return copilotReport;
  const c = decisionAi.consultant_report || decisionAi;
  const narrative = c.first_meet_forecast?.content || c.admin_summary || c.recommend_reason || decisionAi.summary;

  copilotReport.decisionAiReport = decisionAi;
  copilotReport.consultant_report = c;
  copilotReport.matchAdvice = {
    ...(copilotReport.matchAdvice || {}),
    narrative,
    llmGenerated: true,
    promptVersion: c._meta?.version || decisionAi._meta?.promptVersion,
    provider: decisionAi._meta?.provider,
    model: decisionAi._meta?.model,
    recommendLevel: c.recommend_level,
    recommendStars: c.recommend_stars,
    topReasons: (c.core_reason || []).slice(0, 5).map((r) => r.reason),
    topRisks: (c.potential_risks || []).slice(0, 5).map((r) => r.risk),
    mutualAttraction: (c.mutual_attraction || []).slice(0, 3).map((m) => m.point),
    recommendMeet: c.recommend_stars >= 4,
    confidence: decisionAi.confidence,
    coachAdvice: c.coach_advice,
    relationshipPrediction: c.relationship_prediction,
    hongniangFocus: decisionAi.hongniang_focus,
    analysisSources: decisionAi.analysis_sources,
  };
  return copilotReport;
}

async function generateDecisionReport(seeker, candidate, scored, opts = {}) {
  if (!isEnabled()) return { ok: false, error: 'disabled' };

  const svc = getAiService();
  let context;
  let versions;
  let pairKey;
  if (opts.prefetchedContext?.context) {
    ({ context, versions, pairKey } = opts.prefetchedContext);
  } else {
    const built = await contextBuilder.buildPairContext(seeker, candidate, scored, opts);
    context = built.context;
    versions = built.versions;
    pairKey = built.pairKey;
  }
  const contextHash = contextBuilder.buildContextCacheHash(seeker, candidate, scored, versions);
  const messages = promptBuilder.buildMessages(context);

  const t0 = Date.now();
  try {
    const resp = await svc.chatJson({
      system: messages.system,
      user: messages.user,
      temperature: messages.temperature,
      maxTokens: messages.maxTokens,
      scene: 'match_decision_consultant',
    });
    if (!resp?.ok) {
      return { ok: false, error: resp?.error?.message || 'ai_call_failed', contextHash, pairKey, latencyMs: Date.now() - t0 };
    }

    const parsed = resp.data?.json || JSON.parse(stripJsonFence(resp.data?.content || ''));
    let normalized = normalizeReport(parsed, scored?.score, context);
    normalized.analysis_sources = inferSources(context);

    const v = validateReport(normalized);
    if (!v.ok) return { ok: false, error: v.reason, contextHash, pairKey };

    normalized._meta = {
      ...normalized._meta,
      provider: resp.meta?.provider || process.env.AI_PROVIDER,
      model: resp.meta?.model,
      latencyMs: Date.now() - t0,
      contextHash,
      pairKey,
      promptVersion: messages.version,
    };
    if (normalized.consultant_report) normalized.consultant_report._meta = normalized._meta;

    return { ok: true, report: normalized, context, contextHash, pairKey, versions, latencyMs: Date.now() - t0 };
  } catch (e) {
    return { ok: false, error: e.message || String(e), contextHash, pairKey, latencyMs: Date.now() - t0 };
  }
}

module.exports = {
  isEnabled,
  generateDecisionReport,
  normalizeReport,
  normalizeFromRecommendation,
  validateReport,
  applyToCopilotReport,
  stripJsonFence,
  LEVEL_STARS,
};
