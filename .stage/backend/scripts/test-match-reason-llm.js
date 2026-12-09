#!/usr/bin/env node
/** docker compose exec backend node scripts/test-match-reason-llm.js */
const db = require('../db');
const memberManage = require('../member-manage');
const copilot = require('../services/match-decision-copilot');
const reasonLlm = require('../services/match-reason-llm');

const name = process.argv[2] || '沈佳音';

(async () => {
  await db.waitForDb();
  console.log('[reason-llm] enabled:', reasonLlm.isEnabled());
  console.log('[reason-llm] provider:', process.env.MATCH_AI_PROVIDER || process.env.MATCH_REASON_AI_PROVIDER || process.env.AI_PROVIDER);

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
  const report = await copilot.generateDecisionReport(seeker, candidate, scored, { displayRank: 1 });
  const dr = report.reportJson || {};
  const narrative = dr.matchAdvice?.narrative || '';

  console.log('[reason-llm] candidate:', candidate.profile?.name);
  console.log('[reason-llm] score:', scored.score);
  console.log('[reason-llm] llmGenerated:', dr.matchAdvice?.llmGenerated);
  console.log('[reason-llm] provider:', dr.matchAdvice?.llmProvider, dr.matchAdvice?.llmModel);
  console.log('[reason-llm] narrative:', narrative);
  console.log('[reason-llm] modelMeta:', report.modelMeta);

  if (!narrative || narrative.length < 8) throw new Error('empty narrative');
  if (/规则匹配分|安排与.*的见面/.test(narrative)) throw new Error('robotic narrative');
  if (dr.matchAdvice?.llmGenerated !== true) {
    console.warn('[reason-llm] WARN: fallback rule narrative (check ZHIPU_API_KEY)');
  }
  console.log('[reason-llm] OK');
  await db.pool.end();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
