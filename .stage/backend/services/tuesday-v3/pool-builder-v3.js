/**
 * 构建周二匹配 eligible 池（与 runWeeklyMatching 同源逻辑，不修改 runWeeklyMatching）
 */

const db = require('../../db');
const members = require('../../members');
const { QUESTIONS } = require('../../assessment');
const assessmentModel = require('../../assessment');
const tuesdayMatchEngine = require('../../tuesday-match-engine');
const tuesdayFeedback = require('../../tuesday-match-feedback');
const dateDropMatch = require('../../date-drop-match');
const tuesdayAppearance = require('../../tuesday-appearance-match');

function isProfileApproved(member) {
  return members.normalizeProfileReviewStatus(member?.meta?.profileReviewStatus) === 'approved';
}

function isEligibleForMatching(member) {
  if (!isProfileApproved(member)) return false;
  if (!member?.assessment?.answers) return false;
  const answered = Object.keys(member.assessment.answers).length;
  if (answered < Math.ceil(QUESTIONS.length * 0.8)) return false;
  const gender = member.profile?.gender;
  return gender === '男' || gender === '女';
}

function fallbackMood(member) {
  return String(
    member?.meta?.tuesdayMatchMood || member?.profile?.weeklyMood || '本周状态平稳'
  ).trim();
}

function moodStatusFromAnalysis(analysis) {
  if (analysis?.blocked) return 'blocked';
  if (analysis?.warned) return 'warn';
  return 'ok';
}

function effectiveMoodAnalysis(enrollment, moodText) {
  const auto = tuesdayMatchEngine.analyzeWeeklyMood(moodText);
  let status = enrollment?.mood_status || moodStatusFromAnalysis(auto);
  if (enrollment?.mood_status_source === 'admin' && enrollment?.mood_status) {
    status = enrollment.mood_status;
  }
  const blocked = status === 'blocked';
  const warned = status === 'warn';
  return {
    blocked,
    warned,
    severity: blocked ? 100 : warned ? 55 : 0,
    labels: enrollment?.mood_status_note ? [enrollment.mood_status_note] : (auto.labels || []),
    message: enrollment?.mood_status_note || auto.message || '',
    themes: auto.themes || [],
    sentiment: auto.sentiment || 0,
    moodScoreCap: blocked ? 0 : warned ? 0.4 : 1,
  };
}

async function buildEligiblePool(weekKey, { now = new Date() } = {}) {
  const wk = String(weekKey || '').slice(0, 16);
  await dateDropMatch.ensureAutoEnrollments(wk, now);

  const enrollments = await db.listTuesdayMatchEnrollments(wk);
  const memberMap = new Map();
  const moodMap = new Map();
  const moodAnalysisMap = new Map();
  const complaintBlockMap = await db.listTuesdayMatchComplaintBlockMap();

  for (const e of enrollments) {
    const m = await db.findMemberById(e.member_id);
    if (!m || !isEligibleForMatching(m)) continue;
    if (m.assessment?.answers && !m.assessment?.meiqiuType) {
      const enriched = assessmentModel.enrichAssessment(m.assessment);
      if (enriched) m.assessment = { ...m.assessment, ...enriched };
    }
    if (tuesdayFeedback.isMemberMatchBlocked(m)) continue;
    const complaint = complaintBlockMap.get(e.member_id);
    if (complaint && ['pending_review', 'reviewed'].includes(complaint.complaint_status)) continue;

    const mood = String(e.weekly_mood || '').trim() || fallbackMood(m);
    const analysis = effectiveMoodAnalysis(e, mood);
    moodMap.set(e.member_id, mood);
    moodAnalysisMap.set(e.member_id, analysis);
    if (!analysis.blocked) memberMap.set(e.member_id, m);
  }

  const pool = [...memberMap.values()];
  if (tuesdayAppearance.isAppearanceMatchEnabled()) {
    await tuesdayAppearance.enrichPoolWithAppearance(pool);
  }
  const historicalKeys = await db.listTuesdayMatchBlockedPairKeys(wk);

  return {
    weekKey: wk,
    pool,
    membersById: memberMap,
    moodMap,
    moodAnalysisMap,
    blockedPairs: new Set(historicalKeys),
    enrollments,
  };
}

module.exports = {
  buildEligiblePool,
  isEligibleForMatching,
};
