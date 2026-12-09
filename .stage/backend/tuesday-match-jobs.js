/**
 * 周二匹配后台定时任务：自动计算匹配、处理 24h 同意超时
 */
const db = require('./db');
const dateDropMatch = require('./date-drop-match');
const tuesdayMatchEntry = require('./services/tuesday-match-entry');
const tuesdaySchedule = require('./tuesday-match-schedule');
const tuesdayFeedback = require('./tuesday-match-feedback');

const TICK_MS = 5 * 60 * 1000;
let timer = null;
let ticking = false;

async function processConsentTimeoutsForWeek(weekKey) {
  const results = await db.listTuesdayMatchResults(weekKey);
  for (const row of results) {
    await tuesdayFeedback.processResultConsentTimeouts(row, weekKey);
  }
}

async function processActiveConsentTimeouts(now = new Date()) {
  for (const wk of dateDropMatch.resolveWeekKeyCandidates(now)) {
    await processConsentTimeoutsForWeek(wk);
  }
}

async function tryAutoWeeklyMatching(now = new Date()) {
  const weekKey = dateDropMatch.resolveComputeWeekKey(now);
  if (!weekKey) return null;
  if (await tuesdayMatchEntry.hasEffectiveMatchResults(weekKey)) return null;
  return tuesdayMatchEntry.runTuesdayWeeklyMatch(weekKey);
}

async function tryAutoEnrollments(now = new Date()) {
  const weekKey = dateDropMatch.resolveEnrollmentWeekKey(now);
  const phase = tuesdaySchedule.getWeekPhase(weekKey, now);
  if (!phase.canEnroll) return null;
  await dateDropMatch.ensureAutoEnrollments(weekKey);
  return { weekKey };
}

async function tick() {
  if (ticking) return;
  ticking = true;
  try {
    await processActiveConsentTimeouts();
    await tryAutoEnrollments();
    const matchResult = await tryAutoWeeklyMatching();
    if (matchResult?.matched > 0) {
      console.log(`[tuesday-match] 自动匹配完成 ${matchResult.weekKey}: ${matchResult.matched} 对`);
    }
  } catch (e) {
    console.error('[tuesday-match] 定时任务失败:', e.message || e);
  } finally {
    ticking = false;
  }
}

function startTuesdayMatchJobs() {
  if (timer) return;
  tick();
  timer = setInterval(tick, TICK_MS);
}

function stopTuesdayMatchJobs() {
  if (!timer) return;
  clearInterval(timer);
  timer = null;
}

module.exports = {
  startTuesdayMatchJobs,
  stopTuesdayMatchJobs,
  tick,
  processActiveConsentTimeouts,
  tryAutoWeeklyMatching,
  tryAutoEnrollments,
};
