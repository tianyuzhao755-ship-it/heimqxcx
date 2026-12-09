/**
 * Match Decision Copilot 烟测（无 DB 可选）
 * node backend/scripts/test-match-decision-copilot.js
 */

const copilot = require('../services/match-decision-copilot');
const evidence = require('../services/match-evidence-bundle');
const caseRetriever = require('../services/match-case-retriever');
const timing = require('../services/match-decision-timing');
const calibration = require('../services/match-decision-calibration');

const seeker = {
  memberId: 'S1',
  profile: { name: '小明', gender: '男', city: '太原', education: '本科', income: '1.2万-2万' },
  match: { seekingType: '以结婚为前提交往', wantChildren: '想要', partnerPrefs: { ageMin: 25, ageMax: 32 } },
  values: { moneyStyle: '适度储蓄', conflictStyle: '沟通解决' },
};

const candidate = {
  memberId: 'C1',
  profile: { name: '小红', gender: '女', city: '太原', education: '本科' },
  match: { seekingType: '以结婚为前提交往', wantChildren: '想要' },
  values: {},
};

const scored = {
  score: 82,
  hardPass: true,
  breakdown: {
    prefsScore: 85,
    assessmentScore: 78,
    valuesScore: 80,
    hardPass: true,
    relationshipGoalScore: 88,
    personalityScore: 75,
    lifestyleScore: 70,
    softTagScore: 65,
    interestScore: 60,
    hardScore: 90,
  },
  marriageAnalysis: {
    summary: '双方婚恋目标一致，同城低摩擦',
    recommendationLevel: '推荐，值得认真了解',
    risks: [{
      level: '中',
      dimension: '消费观',
      manifestation: '金钱安排偏好未完全填写',
      advice: '首次见面聊消费观',
    }],
    valuesDimensions: [{ label: '婚恋观', score: 85, conclusion: '同向' }],
  },
  matchSuggestion: {
    recommendationLevel: '推荐，值得认真了解',
    introTopics: ['可聊周末生活方式'],
    whyRecommended: ['双向择偶均达标'],
  },
};

(async () => {
  const bundle = evidence.buildEvidenceBundle(seeker, candidate, scored);
  const hash = evidence.buildInputHash(seeker, candidate, scored);
  const report = await copilot.generateDecisionReport(seeker, candidate, scored, { displayRank: 1 });

  console.log('[copilot] enabled:', copilot.isEnabled());
  console.log('[copilot] hash:', hash);
  console.log('[copilot] evidence:', bundle.length);
  console.log('[copilot] decisionLabel:', report.reportJson?.decisionLabel);
  console.log('[copilot] matchAdvice:', report.reportJson?.matchAdvice?.narrative);
  console.log('[copilot] metrics:', report.reportJson?.metricsSummary?.score, report.reportJson?.metricsSummary?.dimensions?.length);
  console.log('[copilot] risks:', report.reportJson?.risks?.length);
  console.log('[copilot] playbook:', report.reportJson?.playbook?.primaryAction);
  console.log('[copilot] reasonBreakdown:', report.reportJson?.reasonBreakdown?.length);
  console.log('[copilot] timing urgency:', report.reportJson?.timing?.urgency);
  console.log('[copilot] historicalCases:', report.reportJson?.historicalCases?.similarCount);
  console.log('[copilot] ops:', report.reportJson?.opsSuggestions?.length);

  const vec = caseRetriever.buildDimensionVector(seeker, candidate, scored);
  if (!Object.keys(vec).length) throw new Error('empty dimension vector');
  const timingSig = timing.buildTimingSignals(seeker, candidate, scored);
  if (!timingSig.signals?.length) throw new Error('missing timing signals');
  const calibrated = calibration.calibrateProbabilities(
    report.reportJson.successProbabilities,
    { similarCount: 5, successRate: 0.6, confidence: 'medium' }
  );
  if (!calibrated.acceptRecommendation) throw new Error('calibration failed');

  if (!report.reportJson?.matchAdvice?.narrative) throw new Error('missing matchAdvice narrative');
  if (!report.reportJson?.metricsSummary?.score) throw new Error('missing metrics summary');
  if (/咖啡|规则匹配分/.test(report.reportJson.matchAdvice.narrative)) throw new Error('bad narrative content');
  if (!report.reportJson?.playbook?.primaryAction) throw new Error('missing playbook');
  if (!report.reportJson?.reasonBreakdown?.length) throw new Error('missing reason breakdown');
  if (report.ruleScore !== 82) throw new Error('rule score changed');
  if (copilot.REPORT_VERSION !== 'copilot-v8') throw new Error('expected copilot-v8');

  console.log('[copilot] OK phase2');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
