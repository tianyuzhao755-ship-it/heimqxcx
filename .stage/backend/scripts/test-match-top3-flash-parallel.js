#!/usr/bin/env node
/**
 * Top3 并行 glm-4-flash 速度验证
 * node scripts/test-match-top3-flash-parallel.js [seekerName]
 */
const path = require('path');
const fs = require('fs');

function loadDotEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx < 1) continue;
    const key = trimmed.slice(0, idx).trim();
    let val = trimmed.slice(idx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (val) process.env[key] = val;
  }
}

const root = path.join(__dirname, '../..');
loadDotEnv(path.join(root, '.env.production'));
loadDotEnv(path.join(root, '.env'));

const db = require('../db');
const memberManage = require('../member-manage');
const matchAiRuntime = require('../match-ai-runtime');
const decisionAi = require('../services/match-decision-ai-service');

async function main() {
  await db.waitForDb();
  const name = process.argv[2] || '沈佳音';
  const cfg = matchAiRuntime.resolveInvokeConfig('match_decision_consultant');
  console.log('[top3-flash] decision model:', cfg.model);
  console.log('[top3-flash] dualModel:', cfg.zhipuDualModelEnabled);
  console.log('[top3-flash] prompt version expected:', require('../ai-prompt/match-decision-recommend-reason').PROMPT_VERSION);

  const { rows } = await db.query(
    `SELECT member_id FROM members WHERE profile->>'name' = $1 LIMIT 1`,
    [name]
  );
  if (!rows[0]) throw new Error(`member not found: ${name}`);

  const t0 = Date.now();
  const res = await memberManage.suggestMatches(rows[0].member_id, 12, { force: true });
  const ms = Date.now() - t0;
  if (res.error) throw new Error(res.error);

  const top3 = (res.suggestions || []).slice(0, 3).map((s, i) => ({
    rank: i + 1,
    name: s.member?.profile?.name,
    drStatus: s.decisionReport?.status,
    llm: s.decisionReport?.matchAdvice?.llmGenerated,
    model: s.decisionReport?.matchAdvice?.model || s.decisionReport?.decisionAiReport?._meta?.model,
    narrative: (s.decisionReport?.matchAdvice?.narrative || '').slice(0, 80),
    promptVersion: s.decisionReport?.matchAdvice?.promptVersion
      || s.decisionReport?.consultant_report?._meta?.version
      || s.decisionReport?.decisionAiReport?.consultant_report?._meta?.version,
  }));
  const rank4 = res.suggestions?.[3];

  console.log('[top3-flash] totalMs:', ms);
  console.log('[top3-flash] top3:', JSON.stringify(top3, null, 2));
  console.log('[top3-flash] rank4 status:', rank4?.decisionReport?.status);

  const promptVersions = top3.map((t) => t.promptVersion).filter(Boolean);
  if (decisionAi.isEnabled() && promptVersions.length) {
    const required = require('../ai-prompt/match-decision-recommend-reason').PROMPT_VERSION;
    const allPrompt = promptVersions.every((v) => v === required);
    if (!allPrompt) {
      console.error('[top3-flash] FAIL: prompt version mismatch:', promptVersions, 'expected', required);
      process.exit(1);
    }
  }
  console.log('[top3-flash] OK');
  await db.pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
