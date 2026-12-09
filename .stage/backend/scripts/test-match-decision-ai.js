#!/usr/bin/env node
/**
 * 验证 Match Decision AI 结构化 JSON 输出
 * 用法: docker compose exec backend node scripts/test-match-decision-ai.js [seekerName]
 */

const db = require('../db');
const memberManage = require('../member-manage');
const contextBuilder = require('../services/match-decision-context-builder');
const decisionAi = require('../services/match-decision-ai-service');
const promptBuilder = require('../services/match-decision-prompt-builder');

async function main() {
  await db.waitForDb();
  const name = process.argv[2] || '沈佳音';
  const { rows } = await db.query(
    `SELECT member_id FROM members WHERE profile->>'name' = $1 LIMIT 1`,
    [name]
  );
  if (!rows[0]) throw new Error(`member not found: ${name}`);

  const members = require('../members');
  const seeker = await members.findMember(rows[0].member_id);
  const all = await members.readMembers();
  const candidate = all.find((m) => m.profile?.gender !== seeker.profile?.gender && m.memberId !== seeker.memberId);
  if (!candidate) throw new Error('no candidate');

  const scored = memberManage.scorePairRuleOnly(seeker, candidate);
  const { context, versions } = await contextBuilder.buildPairContext(seeker, candidate, scored);
  const hash = contextBuilder.buildContextCacheHash(seeker, candidate, scored, versions);
  const msgs = promptBuilder.buildMessages(context);
  console.log('[decision-ai] prompt version:', msgs.version);
  console.log('[decision-ai] context keys A:', Object.keys(context.会员A || {}).join(', '));
  console.log('[decision-ai] has 测评66题:', !!context.会员A?.测评66题?.answers?.length);
  console.log('[decision-ai] has 历史访谈:', (context.会员A?.历史访谈 || []).length);
  console.log('[decision-ai] has 历史聊天:', (context.会员A?.历史聊天?.messages || []).length);
  console.log('[decision-ai] has 择偶要求:', !!context.会员A?.择偶要求);

  const mockNorm = decisionAi.normalizeFromRecommendation({
    recommendation: {
      overallMatchIndex: 70,
      overallMatchVerdict: '上升动力不同频，长期稳定性承压，定性为能量互补但需认知干预',
      survivalConsistency: {
        title: '核心生存逻辑匹配度',
        moneyPowerMode: '男方偏收入主导，女方偏支出决策；财权未对齐。',
        socialMobilitySync: '男方仍有阶层跃迁冲动，女方更求稳态，频率冲突。',
        content: '资源交换表面可过，但压力测试下上升动力错位会放大裂痕。',
        evidenceSources: ['职业', '收入'],
      },
      subconsciousContract: {
        title: '隐性心理契约分析',
        maleCoreDeficit: '择偶强调听话漂亮，指向控制欲与面子补偿。',
        femaleCoreDeficit: '择偶强调情绪稳定，指向自身情绪调节不足。',
        roleArchetypes: '男方偏父亲/管理者，女方偏被安抚者，短期可运转。',
        content: '隐性契约靠补洞维持，一旦补洞失败即翻转。',
        evidenceSources: ['择偶条件', '性格描述'],
      },
      negativeTension: {
        title: '性格负面张力评估',
        fatalRepulsion: '男方冷处理 vs 女方追问，最易触发不可忍受。',
        defenseCollision: '指责—冷战—讨好—再指责的死循环概率高。',
        content: '金钱与生育压力会把防御碰撞推到破局点。',
        evidenceSources: ['冲突处理'],
      },
      consultantStrategy: {
        title: '撮合实战决策建议',
        matchIndex: 7,
        relationQualitative: '能量互补',
        interventionFocus: '先对男方做控制欲外显干预，再对女方做情绪责任回流。',
        content: '可推进，但必须先完成认知干预再见面。',
      },
    },
  }, scored?.score);
  if (!mockNorm.survival_consistency?.money_power_mode) throw new Error('normalize missing survival_consistency');
  if (!mockNorm.subconscious_contract?.male_core_deficit) throw new Error('missing subconscious_contract');
  if (!mockNorm.negative_tension?.fatal_repulsion) throw new Error('missing negative_tension');
  if (!mockNorm.consultant_strategy?.match_index) throw new Error('missing consultant_strategy');
  if (mockNorm._meta?.format !== 'depth-internal-brief') throw new Error('expected depth-internal-brief format');

  console.log('[decision-ai] enabled:', decisionAi.isEnabled());
  console.log('[decision-ai] contextHash:', hash);
  console.log('[decision-ai] prompt user length:', msgs.user.length);

  if (!decisionAi.isEnabled()) {
    console.log('[decision-ai] SKIP: API not configured');
    process.exit(0);
  }

  const result = await decisionAi.generateDecisionReport(seeker, candidate, scored);
  if (!result.ok) {
    console.error('[decision-ai] FAIL:', result.error);
    process.exit(1);
  }

  const r = result.report;
  const required = [
    'overall_match_score', 'confidence', 'summary', 'core_match_points',
    'potential_risks', 'hongniang_focus', 'final_recommendation',
  ];
  for (const k of required) {
    if (r[k] == null) throw new Error(`missing key: ${k}`);
  }
  if (!r.core_match_points.length) throw new Error('core_match_points empty');
  if (!r.potential_risks.length) throw new Error('potential_risks empty');

  console.log('[decision-ai] OK');
  console.log('[decision-ai] candidate:', candidate.profile?.name);
  console.log('[decision-ai] score:', r.overall_match_score, 'confidence:', r.confidence);
  console.log('[decision-ai] summary:', r.summary);
  console.log('[decision-ai] meet:', r.final_recommendation?.recommend_meet);
  console.log('[decision-ai] sources:', r.analysis_sources?.join(', '));
  console.log('[decision-ai] latencyMs:', result.latencyMs);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
