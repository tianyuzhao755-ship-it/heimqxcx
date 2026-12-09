/**
 * 匹配建议叙事可信度检测（王泽宁 ↔ 林语棠 等样本）
 * node backend/scripts/test-match-narrative-credibility.js
 * docker compose exec backend node scripts/test-match-narrative-credibility.js
 */

const copilot = require('../services/match-decision-copilot');
const memberManage = require('../member-manage');

const VENUE_RE = /咖啡|轻食|聚餐|正餐|见面场景|派对地点|高消费场景/;
const ROBOT_RE = /规则匹配分|安排与.*的见面|从现有资料看|当前最大机会|（锁定）/;

function assertNarrativeQuality(report, seekerName, candidateName) {
  const dr = report.reportJson || {};
  const narrative = dr.matchAdvice?.narrative || dr.executiveSummary?.humanNarrative || dr.executiveSummary?.body || '';
  const names = [seekerName, candidateName].filter(Boolean);

  if (!narrative || narrative.length < 12) {
    throw new Error(`narrative too short: "${narrative}"`);
  }
  if (narrative.length > 200) {
    throw new Error(`narrative too long: ${narrative.length}`);
  }
  if (ROBOT_RE.test(narrative)) {
    throw new Error(`robotic narrative: ${narrative}`);
  }
  if (names.length === 2 && new RegExp(`${names[0]}.*${names[1]}|${names[1]}.*${names[0]}`).test(narrative)) {
    throw new Error(`duplicate names in narrative: ${narrative}`);
  }
  for (const n of names) {
    if (n && narrative.includes(n)) {
      throw new Error(`candidate/seeker name repeated in body: ${n} in "${narrative}"`);
    }
  }

  const ops = dr.opsSuggestions || [];
  for (const o of ops) {
    if (o.type === 'venue' || VENUE_RE.test(o.text || '')) {
      throw new Error(`venue suggestion in ops: ${o.text}`);
    }
  }

  const pb = dr.playbook || {};
  if (VENUE_RE.test(pb.primaryLabel || '') || VENUE_RE.test(pb.rationale || '')) {
    throw new Error(`venue in playbook: ${pb.primaryLabel}`);
  }

  if (!dr.metricsSummary?.score) {
    throw new Error('missing metricsSummary.score');
  }
  if (!Array.isArray(dr.metricsSummary.dimensions)) {
    throw new Error('missing metricsSummary.dimensions');
  }

  return narrative;
}

function buildMemberFromTemplate(t) {
  return {
    memberId: `test-${t.name}`,
    profile: {
      name: t.name,
      gender: t.gender,
      city: t.city,
      age: t.age,
      education: t.education,
      income: t.income,
      height: t.height,
    },
    match: {
      seekingType: t.seekingType,
      partnerPersonality: t.partnerPersonality || [],
      niceToHave: t.niceToHave || [],
    },
    values: { hobbies: t.hobbies || '' },
  };
}

async function runPair(seekerTpl, candidateTpl) {
  const seeker = buildMemberFromTemplate(seekerTpl);
  const candidate = buildMemberFromTemplate(candidateTpl);
  const scored = memberManage.scorePairRuleOnly(seeker, candidate);
  const report = await copilot.generateDecisionReport(seeker, candidate, scored, { displayRank: 1 });
  const narrative = assertNarrativeQuality(report, seeker.profile.name, candidate.profile.name);
  return { seeker: seeker.profile.name, candidate: candidate.profile.name, score: scored.score, narrative };
}

(async () => {
  const seekerTpl = {
    name: '林语棠', gender: '女', age: 28, city: '太原市', education: '本科', income: '20～30 万',
    height: '165', seekingType: '认真恋爱',
    partnerPersonality: ['成熟稳重', '幽默风趣'],
    hobbies: '绘画、阅读',
  };
  const candidateTpl = {
    name: '王泽宁', gender: '男', age: 29, city: '太原市', education: '本科', income: '20～30 万',
    height: '178', seekingType: '以结婚为前提交往',
    partnerPersonality: ['温柔体贴', '情绪稳定'],
    hobbies: '跑步、电影',
  };

  const result = await runPair(seekerTpl, candidateTpl);
  console.log('[narrative] OK', JSON.stringify(result, null, 2));

  const lowRisk = await runPair(
    { ...candidateTpl, name: '李浩然', partnerPersonality: ['顾家型'] },
    { ...seekerTpl, name: '何清妍', partnerPersonality: ['成熟稳重'] },
  );
  console.log('[narrative] second pair OK', lowRisk.narrative);

  console.log('[narrative] all checks passed');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
