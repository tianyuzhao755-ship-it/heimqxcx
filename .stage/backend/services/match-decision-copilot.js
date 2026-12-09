/**
 * Match Decision Copilot — 叙事生成（规则兜底 + 可选 LLM）
 * 不修改 scorePair / 配对结果。
 */

const aiJudge = require('../partner-ai-judge');
const evidenceBuilder = require('./match-evidence-bundle');
const caseRetriever = require('./match-case-retriever');
const timingService = require('./match-decision-timing');
const calibration = require('./match-decision-calibration');
const analytics = require('./match-copilot-analytics');
const promptAb = require('./match-prompt-ab');
const db = require('../db');
const path = require('path');
const fs = require('fs');

const matchReasonLlm = require('./match-reason-llm');
const decisionAi = require('./match-decision-ai-service');
const recommendPrompt = require('../ai-prompt/match-decision-recommend-reason');

const REPORT_VERSION = 'copilot-v8';
function loadPromptTemplate() {
  try {
    const p = path.join(__dirname, '../prompts/match-decision-copilot.json');
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return null;
  }
}

const PROMPT_TEMPLATE = loadPromptTemplate();
const PLAYBOOK_ACTIONS = new Set([
  'arrange_meet', 'arrange_coffee', 'group_event', 'phone_first',
  'chat_online', 'hold', 'wait_verify', 'lower_expectation',
]);

function isEnabled() {
  const raw = process.env.MATCH_COPILOT_ENABLED;
  if (raw == null || raw === '') return true;
  return String(raw).trim().toLowerCase() !== 'false' && String(raw).trim() !== '0';
}

function isLlmEnabled() {
  return isEnabled() && aiJudge.isEnabled();
}

function clamp01(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return 0.5;
  return Math.max(0, Math.min(1, x));
}

function boundedString(s, max) {
  return String(s || '').trim().slice(0, max);
}

function mapRiskLevel(level) {
  const s = String(level || '').toLowerCase();
  if (s.includes('高') || s === 'high') return 'high';
  if (s.includes('中') || s === 'medium') return 'medium';
  return 'low';
}

function pickPlaybook(score, hardPass, riskHigh) {
  if (hardPass === false || score < 58) {
    return {
      primaryAction: 'hold',
      primaryLabel: '建议暂缓推荐',
      expectationLevel: 'low',
      rationale: '硬性条件或综合分未达稳妥推进线，建议先补资料或调整预期',
    };
  }
  if (score < 68 || riskHigh) {
    return {
      primaryAction: 'phone_first',
      primaryLabel: '建议先电话沟通',
      expectationLevel: 'normal',
      rationale: '有个磨合点需要先对齐，电话里聊十几分钟再推进更稳',
    };
  }
  if (score >= 80) {
    return {
      primaryAction: 'arrange_meet',
      primaryLabel: '值得安排初次见面',
      expectationLevel: 'high',
      rationale: '综合分和硬性条件都达标，适合这周牵线推进',
    };
  }
  return {
    primaryAction: 'arrange_meet',
    primaryLabel: '可以安排初次见面',
    expectationLevel: 'normal',
    rationale: '整体达线，可以先牵线让双方认识一下',
  };
}

function stripRoboticPrefix(text) {
  return String(text || '')
    .replace(/^从现有资料看[，,]?\s*/g, '')
    .replace(/。+$/g, '')
    .trim();
}

function extractFitPhrase(analysis, scored) {
  const summary = stripRoboticPrefix(analysis.summary);
  const dimMatch = summary.match(/同频点主要在([^；。]+)/);
  if (dimMatch) {
    const dims = dimMatch[1].replace(/、/g, '和');
    return `${dims}比较合拍`;
  }
  if (/未显示明显高风险|未识别明显/.test(summary)) return '整体条件搭得上';
  if (analysis.relationshipGoal?.score >= 75) return '婚恋诉求比较一致';
  if ((scored.breakdown?.prefsScore ?? 0) >= 75) return '择偶条件双向契合';
  if (summary && summary.length <= 36) return summary;
  return '资料上看得出继续了解的余地';
}

function isVerboseReasonLine(line) {
  const s = String(line || '');
  return s.length > 50
    || /关系、性格与兴趣|双方实际表达|测评结论|性格和喜欢的事物|表达的是「/.test(s);
}

function compressRiskManifestation(text, title = '') {
  let t = String(text || '').trim();
  if (!t) return boundedString(title, 40);
  if (/差距较大/.test(t)) {
    const m = t.match(/(.{2,10}?)差距较大/);
    return m ? `${m[1]}风格上有差异` : boundedString(title, 40);
  }
  if (/差异\d+分/.test(t)) {
    const m = t.match(/(.{2,12}?)差异\d+分/);
    if (m) return `${m[1].replace(/[｜|]$/, '')}节奏需要再对齐`;
    return '有个磨合点需要先对齐';
  }
  if (/略超出/.test(t)) {
    const m = t.match(/[^。]{0,24}略超出[^。]{0,12}/);
    return m ? m[0] : boundedString(title, 40);
  }
  if (/不在偏好/.test(t)) {
    const m = t.match(/[^。]{0,36}不在偏好[^。]{0,16}/);
    return m ? m[0] : boundedString(title, 40);
  }
  if (/生活规划/.test(t) && /\d+分/.test(t)) return '生活规划节奏需要再对齐';
  if (t.length <= 45 && !/如果用一句|双方实际表达|接近的话形容|测评：|表达的是「/.test(t)) return t;
  return boundedString(title || t.slice(0, 40), 45);
}

function humanizeRiskLine(risk, namesToStrip = []) {
  const title = risk?.title || risk?.dimension || '需关注点';
  let text = compressRiskManifestation(
    risk?.description || risk?.manifestation || '',
    title
  );
  for (const n of namesToStrip) {
    if (n) text = text.split(n).join('对方');
  }
  return boundedString(
    text
      .replace(/^需关注[：:]?\s*/, '')
      .replace(/^暂未识别高影响冲突[，,]?仍建议/, '牵线前建议')
      .replace(/首次见面[^，,。]*/g, '')
      .replace(/见面前/g, '牵线前')
      .trim(),
    50
  );
}

function buildHumanNarrative(analysis, risks, playbook, scored, names = {}) {
  const fit = extractFitPhrase(analysis, scored);
  const stripNames = [names.seeker, names.candidate].filter(Boolean);
  const notable = (risks || []).find((r) => r.level === 'high' || r.level === 'medium');
  const watch = notable ? humanizeRiskLine(notable, stripNames) : '';

  if (playbook.primaryAction === 'hold') {
    const reason = watch || '硬性条件或综合分还差一截';
    return boundedString(`暂时不太建议强推，${reason}，先把关键资料补齐更稳妥。`, 180);
  }
  if (playbook.primaryAction === 'phone_first') {
    const caveat = watch || '有个点需要先问清楚';
    return boundedString(`${fit}，不过${caveat}，电话里对齐一下再推进。`, 180);
  }
  if (watch) {
    return boundedString(`${fit}，可以牵线认识一下；${watch}，牵线时帮两边把预期说好。`, 180);
  }
  return boundedString(`${fit}，这周牵一下线问题不大。`, 180);
}

function buildMetricsSummary(scored, reasonBreakdown, analysis) {
  const bd = scored.breakdown || {};
  const dimensions = (reasonBreakdown || [])
    .filter((r) => r.score != null && r.level !== 'insufficient_data')
    .sort((a, b) => (b.score || 0) - (a.score || 0))
    .slice(0, 5)
    .map((r) => ({
      label: boundedString(r.label || r.dimension, 12),
      score: r.score,
      level: r.level || '',
    }));
  return {
    score: scored.score,
    hardPass: bd.hardPass ?? scored.hardPass,
    recommendationLevel: boundedString(analysis.recommendationLevel || '', 40),
    dimensions,
  };
}

function isGenericReasonLine(line) {
  const s = String(line || '').trim();
  if (!s) return true;
  if (/^(从现有资料看，)?综合匹配 \d+ 分/.test(s)) return true;
  if (/^硬性条件完全满足/.test(s)) return true;
  if (/^推荐等级：|^可信度：/.test(s)) return true;
  return false;
}

function humanizeRedFlagLine(flag) {
  const raw = String(flag || '').trim().replace(/^⚠\s*/, '');
  if (!raw) return '';
  return compressRiskManifestation(raw, '');
}

function buildMetricsSummaryLight(suggestion) {
  const bd = suggestion?.breakdown || {};
  const analysis = suggestion?.marriageAnalysis || {};
  const entries = [
    ['婚恋观', bd.relationshipGoalScore],
    ['择偶', bd.prefsScore],
    ['测评', bd.assessmentScore],
    ['价值观', bd.valuesScore],
    ['性格', bd.personalityScore],
    ['生活', bd.lifestyleScore],
  ].filter(([, v]) => v != null)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([label, score]) => ({ label, score, level: '' }));
  return {
    score: suggestion?.score,
    hardPass: bd.hardPass ?? suggestion?.hardPass,
    recommendationLevel: boundedString(
      bd.recommendationLevel || analysis.recommendationLevel || '',
      40
    ),
    dimensions: entries,
  };
}

/** 优先用短 redFlags，避免 languageAnalysis 长文 */
function pickWatchLine(suggestion) {
  const dp = suggestion?.displayPack || {};
  const analysis = suggestion?.marriageAnalysis || {};
  const pool = [
    ...(suggestion?.matchSuggestion?.redFlags || []),
    ...(analysis.risks || []).map((r) => r.manifestation || r.dimension),
    ...(dp.effectiveRisks || []),
  ];
  for (const raw of pool) {
    const line = humanizeRedFlagLine(raw);
    if (!line || line.length < 4) continue;
    if (/双方实际表达|测评：|接近的话形容|表达的是「/.test(line)) continue;
    return line;
  }
  return '';
}

/** 无完整 Copilot 报告时，用规则层 + displayPack 生成可读红娘话术 */
function buildInterimFromSuggestion(suggestion) {
  const analysis = suggestion?.marriageAnalysis || {};
  const dp = suggestion?.displayPack || {};
  const score = suggestion?.score ?? 0;
  const hardPass = suggestion?.breakdown?.hardPass ?? suggestion?.hardPass;
  const hasHighRisk = (analysis.risks || []).some((r) => mapRiskLevel(r.level) === 'high');
  const playbook = pickPlaybook(score, hardPass, hasHighRisk);

  const reasons = (dp.effectiveReasons || []).filter(
    (r) => !isGenericReasonLine(r) && !isVerboseReasonLine(r)
  );
  const fit = reasons[0]
    ? boundedString(String(reasons[0]).replace(/^可以这样介绍：/, ''), 50)
    : extractFitPhrase(analysis, { score, breakdown: suggestion?.breakdown });

  const watch = pickWatchLine(suggestion);

  let narrative;
  if (playbook.primaryAction === 'hold') {
    narrative = `综合${score}分，暂时不太建议强推${watch ? `，${watch}` : ''}，先把关键信息补齐更稳妥。`;
  } else if (playbook.primaryAction === 'phone_first') {
    narrative = `${fit}，不过${watch || '有个点需要先对齐'}，电话里聊清楚再推进。`;
  } else if (watch) {
    narrative = `${fit}，可以牵线认识一下；${watch}，牵线时帮两边把预期说好。`;
  } else {
    narrative = `${fit}，综合${score}分，这周牵一下线问题不大。`;
  }

  return {
    narrative: boundedString(narrative, 180),
    action: boundedString(playbook.primaryLabel.replace(/^建议/, ''), 40),
    watchOut: watch || null,
    interim: true,
  };
}

function filterOpsSuggestions(items) {
  const venueRe = /咖啡|轻食|聚餐|正餐|见面场景|派对地点|高消费场景/;
  return (items || []).filter((o) => {
    if (!o || o.type === 'venue') return false;
    const text = String(o.text || '');
    return text.trim() && !venueRe.test(text);
  }).slice(0, 4);
}

function buildExecutiveSummary(seeker, candidate, scored, analysis, risks, playbook) {
  const names = {
    seeker: seeker.profile?.name || '',
    candidate: candidate.profile?.name || '',
  };
  const fit = extractFitPhrase(analysis, scored);
  const topRisk = risks.find((r) => r.level === 'high' || r.level === 'medium') || risks[0];
  const watchOut = topRisk ? humanizeRiskLine(topRisk, [names.seeker, names.candidate]) : '';
  const narrative = buildHumanNarrative(analysis, risks, playbook, scored, names);
  const action = boundedString(String(playbook.primaryLabel || '').replace(/^建议/, ''), 40);

  return {
    headline: action,
    body: narrative,
    whyNow: '',
    biggestOpportunity: boundedString(fit, 120),
    biggestRisk: boundedString(watchOut, 120),
    oneLiner: boundedString(narrative, 80),
    humanNarrative: narrative,
  };
}

function buildSuccessProbabilities(score, hardPass, risks) {
  const base = clamp01(score / 100);
  const penalty = hardPass === false ? 0.15 : 0;
  const riskPenalty = risks.filter((r) => r.level === 'high').length * 0.08;
  const accept = clamp01(base - penalty * 0.3);
  const showUp = clamp01(base - penalty - 0.05);
  const chat = clamp01(base - riskPenalty);
  const second = clamp01(base - riskPenalty - 0.12);
  const longTerm = clamp01(base - riskPenalty - 0.2);
  const why = (v, label) => ({
    value: Math.round(v * 100) / 100,
    why: `基于规则分 ${score} 与风险项估计，${label}为运营参考值非承诺`,
  });
  return {
    acceptRecommendation: why(accept, '接受推荐'),
    showUp: why(showUp, '赴约'),
    chatSuccess: why(chat, '聊天顺畅'),
    secondDate: why(second, '二次派对'),
    longTerm: why(longTerm, '长期发展'),
  };
}

function buildRuleBasedReport(seeker, candidate, scored, evidenceBundle, opts = {}) {
  const analysis = scored.marriageAnalysis || {};
  const ms = scored.matchSuggestion || {};
  const historicalCases = opts.historicalCases || {
    similarCount: 0,
    successRate: null,
    note: '历史案例库待积累',
    confidence: 'low',
    samples: [],
  };
  const timing = opts.timing || timingService.buildTimingSignals(seeker, candidate, scored, opts);
  const risksRaw = (analysis.risks || []).length
    ? analysis.risks
    : (ms.redFlags || []).slice(0, 3).map((t, i) => ({
      level: '中',
      dimension: `关注点${i + 1}`,
      manifestation: t,
      advice: '建议面谈确认',
    }));

  const risks = risksRaw.slice(0, 4).map((r, i) => ({
    id: `risk_${i + 1}`,
    title: boundedString(r.dimension || '风险点', 40),
    level: mapRiskLevel(r.level),
    impact: mapRiskLevel(r.level),
    operable: mapRiskLevel(r.level) !== 'high',
      description: compressRiskManifestation(r.manifestation || r.impact || '', r.dimension || '风险点'),
      mitigation: boundedString(
        (r.advice || '建议红娘用生活场景提问确认').replace(/首次见面[^，,。]*/g, '').replace(/见面前/g, '牵线前'),
        160
      ),
    evidence: evidenceBundle.filter((e) => e.source.startsWith('risk')).slice(0, 2),
  }));

  if (!risks.length) {
    risks.push({
      id: 'risk_low',
      title: '整体风险可控',
      level: 'low',
      impact: 'low',
      operable: true,
      description: '暂未识别高影响冲突，牵线前确认一下金钱观和推进节奏即可',
      mitigation: '先聊生活方式和关系目标，别一上来聊太细',
      evidence: [],
    });
  }

  const hasHighRisk = risks.some((r) => r.level === 'high');
  const playbookBase = pickPlaybook(scored.score, scored.breakdown?.hardPass ?? scored.hardPass, hasHighRisk);
  const playbook = {
    ...playbookBase,
    alternatives: scored.score < 75
      ? [{ action: 'chat_online', label: '先线上聊 2 天', reason: '双方可能需要更多安全感' }]
      : [],
    doNot: ['不要一上来聊婚育细节', '别在双方没对齐预期时强推见面'],
    talkingPoints: (ms.introTopics || []).slice(0, 3).map((t) =>
      String(t).replace(/咖啡|轻食|聚餐|见面场景/g, '').trim()
    ).filter(Boolean),
  };

  const executiveSummary = buildExecutiveSummary(seeker, candidate, scored, analysis, risks, playbookBase);
  const reasonBreakdown = evidenceBuilder.buildReasonBreakdown(seeker, candidate, scored, evidenceBundle);
  const metricsSummary = buildMetricsSummary(scored, reasonBreakdown, analysis);
  const matchAdvice = {
    narrative: executiveSummary.humanNarrative,
    watchOut: executiveSummary.biggestRisk || null,
    action: boundedString(playbookBase.primaryLabel.replace(/^建议/, ''), 40),
  };
  const dataGaps = evidenceBuilder.detectDataGaps(seeker, candidate);

  let decisionTone = 'go';
  if (playbookBase.primaryAction === 'hold') decisionTone = 'hold';
  else if (playbookBase.primaryAction === 'phone_first') decisionTone = 'caution';

  const baseProbs = buildSuccessProbabilities(scored.score, scored.breakdown?.hardPass, risks);
  const successProbabilities = calibration.calibrateProbabilities(
    baseProbs,
    historicalCases,
    opts.bucketContext || null
  );

  return {
    status: 'ready',
    reportVersion: REPORT_VERSION,
    decisionLabel: playbookBase.primaryLabel,
    decisionTone,
    executiveSummary,
    matchAdvice,
    metricsSummary,
    reasonBreakdown: reasonBreakdown,
    risks,
    playbook,
    successProbabilities,
    timing,
    historicalCases,
    opsSuggestions: filterOpsSuggestions([
      { type: 'warmup', text: '可先向被动方强调对方的稳定点与共同点' },
      ...(timing.urgency === 'high'
        ? [{ type: 'timing', text: `建议 ${timing.contactWindow} 内完成首次触达` }]
        : []),
      ...(historicalCases.samples?.length
        ? [{ type: 'followup', text: `相似案例里「${historicalCases.samples[0].outcome === 'success' ? '顺利推进' : '先电话沟通'}」的路径更常见` }]
        : []),
    ]),
    dataGaps,
    explainability: {
      ruleScoreLocked: true,
      pairingUnchanged: true,
      modelLayer: 'copilot-rule-v2',
      evidenceCount: evidenceBundle.length,
      caseLibraryCount: historicalCases.similarCount,
    },
    engineRank: opts.engineRank ?? null,
    displayRank: opts.displayRank ?? null,
  };
}

function normalizeLlmReport(raw, fallback) {
  if (!raw || typeof raw !== 'object') return fallback;
  const pb = raw.playbook || {};
  const primaryAction = PLAYBOOK_ACTIONS.has(pb.primaryAction) ? pb.primaryAction : fallback.playbook.primaryAction;
  return {
    ...fallback,
    executiveSummary: {
      ...fallback.executiveSummary,
      ...(raw.executiveSummary || {}),
      body: boundedString(
        raw.executiveSummary?.body && !/规则匹配分|安排与.*的见面/.test(raw.executiveSummary.body)
          ? raw.executiveSummary.body
          : fallback.executiveSummary.body,
        200
      ),
      humanNarrative: boundedString(
        raw.executiveSummary?.humanNarrative || raw.executiveSummary?.body || fallback.executiveSummary.humanNarrative,
        180
      ),
    },
    matchAdvice: {
      ...fallback.matchAdvice,
      ...(raw.matchAdvice || {}),
      narrative: boundedString(
        raw.matchAdvice?.narrative
          && !/规则匹配分|安排与.*的见面/.test(raw.matchAdvice.narrative)
          ? raw.matchAdvice.narrative
          : fallback.matchAdvice?.narrative,
        180
      ),
    },
    risks: Array.isArray(raw.risks) && raw.risks.length ? raw.risks.slice(0, 4) : fallback.risks,
    playbook: {
      ...fallback.playbook,
      ...pb,
      primaryAction,
      primaryLabel: boundedString(pb.primaryLabel || fallback.playbook.primaryLabel, 80),
      talkingPoints: Array.isArray(pb.talkingPoints) ? pb.talkingPoints.slice(0, 4) : fallback.playbook.talkingPoints,
    },
    opsSuggestions: filterOpsSuggestions(
      Array.isArray(raw.opsSuggestions) && raw.opsSuggestions.length
        ? raw.opsSuggestions
        : fallback.opsSuggestions
    ),
    explainability: {
      ...fallback.explainability,
      modelLayer: 'copilot-llm-v1',
    },
  };
}

function buildLlmPrompt(seeker, candidate, scored, evidenceBundle, ruleReport, tpl) {
  const template = tpl || PROMPT_TEMPLATE || {};
  return JSON.stringify({
    instruction: template.instruction || '生成红娘决策报告 JSON。不得修改 rule_score。',
    seeker: { memberId: seeker.memberId, name: seeker.profile?.name },
    candidate: { memberId: candidate.memberId, name: candidate.profile?.name },
    rule_score: scored.score,
    evidence_bundle: evidenceBundle,
    similar_cases: ruleReport.historicalCases,
    rule_draft: {
      executiveSummary: ruleReport.executiveSummary,
      risks: ruleReport.risks,
      playbook: ruleReport.playbook,
      timing: ruleReport.timing,
    },
    output_schema: template.output_schema || {},
  }, null, 0);
}

async function generateDecisionReport(seeker, candidate, scored, opts = {}) {
  if (!isEnabled()) {
    return { status: 'disabled', reportVersion: REPORT_VERSION };
  }

  const fastTop3 = opts.fastTop3 === true;
  const evidenceBundle = evidenceBuilder.buildEvidenceBundle(seeker, candidate, scored);
  let inputHash = evidenceBuilder.buildInputHash(seeker, candidate, scored);
  const caseResult = fastTop3
    ? { historicalCases: { similarCount: 0, cases: [], summary: '' } }
    : await caseRetriever.findSimilarCases(seeker, candidate, scored);
  const timing = timingService.buildTimingSignals(seeker, candidate, scored, opts);
  let bucketContext = null;
  if (!fastTop3) {
    try {
      const rawBuckets = await db.getMatchCaseCalibrationBuckets();
      const buckets = analytics.buildBucketSuccessRates(rawBuckets);
      const age = seeker?.age ?? seeker?.profile?.age;
      const n = parseInt(age, 10);
      const ageBand = Number.isFinite(n) ? `${Math.floor(n / 5) * 5}-${Math.floor(n / 5) * 5 + 4}` : '';
      bucketContext = analytics.lookupBucketRate(buckets, seeker.profile?.city, ageBand);
    } catch {
      bucketContext = null;
    }
  }
  const { promptKey, template: activeTpl } = fastTop3
    ? { promptKey: 'fast-top3', template: null }
    : await promptAb.getActivePromptTemplate();
  let report = buildRuleBasedReport(seeker, candidate, scored, evidenceBundle, {
    ...opts,
    historicalCases: caseResult.historicalCases,
    timing,
    bucketContext,
  });
  let modelMeta = {
    layer: 'rule',
    llm: false,
    caseMatches: caseResult.historicalCases.similarCount,
    promptKey,
  };

  const fullCopilotLlm = String(process.env.MATCH_COPILOT_FULL_LLM || '').trim() === 'true';

  if (fullCopilotLlm && isLlmEnabled()) {
    try {
      const tpl = activeTpl || PROMPT_TEMPLATE || {};
      const raw = await aiJudge.callChatJson({
        system: tpl.system || '你是「嘿！煤球」红娘决策助手 Match Decision Copilot。基于证据包生成严格 JSON。禁止修改 rule_score 或重新配对。',
        user: buildLlmPrompt(seeker, candidate, scored, evidenceBundle, report, tpl),
        temperature: tpl.temperature ?? 0.25,
      });
      report = normalizeLlmReport(raw, report);
      modelMeta = { layer: 'llm', llm: true, provider: 'match-ai', promptKey };
    } catch (err) {
      modelMeta = { layer: 'rule', llm: false, llmError: err.message };
    }
  }

  if (decisionAi.isEnabled()) {
    try {
      const aiResult = await decisionAi.generateDecisionReport(seeker, candidate, scored, {
        ...opts,
        evidenceBundle,
        prefetchedContext: opts.prefetchedContext,
      });
      if (aiResult.ok && aiResult.report) {
        report = decisionAi.applyToCopilotReport(report, aiResult.report);
        if (aiResult.contextHash) inputHash = aiResult.contextHash;
        modelMeta = {
          ...modelMeta,
          layer: 'decision_ai',
          decisionAi: true,
          fastTop3,
          reasonLlm: true,
          promptVersion: aiResult.report.consultant_report?._meta?.version
            || aiResult.report._meta?.promptVersion
            || recommendPrompt.PROMPT_VERSION,
          reasonProvider: aiResult.report._meta?.provider,
          reasonModel: aiResult.report._meta?.model,
          contextHash: aiResult.contextHash,
          decisionAiLatencyMs: aiResult.latencyMs,
        };
      } else if (matchReasonLlm.isEnabled()) {
        const llmReason = await matchReasonLlm.generateMatchReason(seeker, candidate, scored, report);
        if (llmReason) {
          report = matchReasonLlm.applyReasonToReport(report, llmReason);
          modelMeta = { ...modelMeta, reasonLlm: true, reasonProvider: llmReason.provider, reasonModel: llmReason.model };
        }
        modelMeta.decisionAiError = aiResult.error;
      }
    } catch (err) {
      modelMeta.decisionAiError = err.message;
      if (matchReasonLlm.isEnabled()) {
        try {
          const llmReason = await matchReasonLlm.generateMatchReason(seeker, candidate, scored, report);
          if (llmReason) report = matchReasonLlm.applyReasonToReport(report, llmReason);
        } catch (e2) {
          modelMeta.reasonLlmError = e2.message;
        }
      }
    }
  } else if (matchReasonLlm.isEnabled()) {
    try {
      const llmReason = await matchReasonLlm.generateMatchReason(seeker, candidate, scored, report);
      if (llmReason) {
        report = matchReasonLlm.applyReasonToReport(report, llmReason);
        modelMeta = {
          ...modelMeta,
          reasonLlm: true,
          reasonProvider: llmReason.provider,
          reasonModel: llmReason.model,
        };
      }
    } catch (err) {
      modelMeta.reasonLlmError = err.message;
    }
  }

  return {
    inputHash,
    evidenceBundle,
    reportJson: report,
    modelMeta,
    ruleScore: scored.score,
  };
}

module.exports = {
  isEnabled,
  isLlmEnabled,
  REPORT_VERSION,
  generateDecisionReport,
  buildRuleBasedReport,
  buildInterimFromSuggestion,
  buildMetricsSummaryLight,
};
