/**
 * 周二匹配统一入口 — V3 优先，V2 已废弃仅作回退
 */

const dateDropMatch = require('../date-drop-match');
const db = require('../db');
const v3 = require('./tuesday-v3/tuesday-match-orchestrator-v3');

function resolveOrchestrator() {
  if (v3.flags.isTuesdayAiDecisionEnabled()) return v3;
  return null;
}

async function runTuesdayWeeklyMatch(weekKey, opts = {}) {
  const orch = resolveOrchestrator();
  if (orch?.runTuesdayMatch) return orch.runTuesdayMatch(weekKey, opts);
  return dateDropMatch.runWeeklyMatching(weekKey, opts);
}

async function hasEffectiveMatchResults(weekKey) {
  const orch = resolveOrchestrator();
  if (orch?.hasEffectiveMatchResults) return orch.hasEffectiveMatchResults(weekKey);
  return db.hasTuesdayMatchResults(weekKey);
}

async function getStatus(weekKey) {
  if (v3.flags.isTuesdayAiDecisionEnabled()) return v3.getStatus(weekKey);
  return { enabled: false, mode: 'legacy', orchestrator: 'runWeeklyMatching' };
}

module.exports = {
  runTuesdayWeeklyMatch,
  hasEffectiveMatchResults,
  getStatus,
  resolveOrchestrator,
};
