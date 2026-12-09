/**
 * Tuesday Memory Writer V3 — scope=tuesday，与后台 growth loop 隔离
 */

const db = require('../../db');
const flags = require('./feature-flags-v3');

const SCOPE = () => flags.getMemoryScope();
const SOURCE = 'tuesday_learning_v3';

async function appendMemories(memberId, entries) {
  if (!entries?.length) return [];
  return db.appendUserMemoryEntries(memberId, {
    scope: SCOPE(),
    sourceEngine: SOURCE,
    entries: entries.map((e) => ({
      memory_type: e.memoryType || e.memory_type || 'tuesday_preference',
      content: e.content,
      evidence: e.evidence,
      confidence: e.confidence || '中',
      ...e,
    })),
  });
}

function buildFeedbackMemories(feedback, partnerId) {
  const memories = [];
  const decision = feedback.decision === 'reject' ? 'reject' : 'accept';
  const score = feedback.overall_score ?? feedback.overallScore;
  const continueInterest = feedback.continue_interest ?? feedback.continueInterest;

  if (decision === 'reject') {
    memories.push({
      memoryType: 'tuesday_reject',
      content: `对 ${partnerId} 的匹配选择拒绝`,
      evidence: feedback.concern_points || feedback.concernPoints || 'feedback_reject',
      confidence: '高',
    });
  }
  if (continueInterest === false || continueInterest === 'no') {
    memories.push({
      memoryType: 'tuesday_reject',
      content: '派对后不愿意继续接触',
      evidence: feedback.concern_points || feedback.concernPoints || 'no_continue',
      confidence: '高',
    });
  }
  if (decision === 'accept' && continueInterest !== false) {
    memories.push({
      memoryType: 'tuesday_success',
      content: '匹配后愿意继续了解',
      evidence: feedback.interested_points || feedback.interestedPoints || 'accept',
      confidence: score >= 4 ? '高' : '中',
    });
  }
  if (feedback.interested_points || feedback.interestedPoints) {
    memories.push({
      memoryType: 'tuesday_preference',
      content: String(feedback.interested_points || feedback.interestedPoints).slice(0, 200),
      evidence: 'interested_points',
      confidence: '中',
    });
  }
  if (feedback.concern_points || feedback.concernPoints) {
    memories.push({
      memoryType: 'tuesday_reject',
      content: String(feedback.concern_points || feedback.concernPoints).slice(0, 200),
      evidence: 'concern_points',
      confidence: '中',
    });
  }
  return memories;
}

module.exports = {
  appendMemories,
  buildFeedbackMemories,
};
