/**
 * Match Decision Copilot — Prompt A/B 与 helpful 统计
 */

const fs = require('fs');
const path = require('path');
const db = require('../db');
const analytics = require('./match-copilot-analytics');

const PROMPT_DIR = path.join(__dirname, '../prompts');

async function getActivePromptTemplate() {
  let stats = [];
  try {
    stats = await db.listCopilotPromptStats();
  } catch (err) {
    if (err.code !== '42P01' && err.code !== '42703') throw err;
  }
  const activeKey = analytics.selectBestPromptKey(stats);
  const base = loadJson('match-decision-copilot.json') || {};
  const variant = loadJson(`match-decision-copilot.${activeKey}.json`);
  return {
    promptKey: activeKey,
    template: variant || base,
  };
}

function loadJson(name) {
  try {
    return JSON.parse(fs.readFileSync(path.join(PROMPT_DIR, name), 'utf8'));
  } catch {
    return null;
  }
}

async function recordPromptFeedback(decision, modelMeta) {
  const key = modelMeta?.promptKey || modelMeta?.layer || 'copilot-v2-default';
  if (decision === 'helpful') {
    return db.incrementCopilotPromptStat(key, 'helpful');
  }
  if (decision === 'not_helpful') {
    return db.incrementCopilotPromptStat(key, 'not_helpful');
  }
  return null;
}

module.exports = {
  getActivePromptTemplate,
  recordPromptFeedback,
};
