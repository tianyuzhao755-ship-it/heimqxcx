/**
 * Tuesday 画像增量 — 只读 user_ai_profile，写入 tuesday_portrait_delta_v3
 */

const db = require('../../db');

function mergeDelta(existing, patch) {
  const base = existing && typeof existing === 'object' ? existing : {};
  return {
    ...base,
    ...patch,
    real_preferences: [...(base.real_preferences || []), ...(patch.real_preferences || [])].slice(-20),
    communication_style_preference: patch.communication_style_preference
      || base.communication_style_preference,
    relationship_pace_preference: patch.relationship_pace_preference
      || base.relationship_pace_preference,
    updated_at: new Date().toISOString(),
  };
}

async function applyFeedbackDelta(memberId, feedback = {}) {
  const id = String(memberId || '').trim();
  if (!id) return null;

  const row = await db.getTuesdayPortraitDeltaV3(id);
  const existing = row?.delta_json || {};
  const patch = {};
  const score = Number(feedback.overall_score ?? feedback.overallScore) || 0;

  if (feedback.interested_points || feedback.interestedPoints) {
    patch.real_preferences = [{
      signal: 'interested',
      text: String(feedback.interested_points || feedback.interestedPoints).slice(0, 120),
      at: new Date().toISOString(),
    }];
  }
  if (feedback.concern_points || feedback.concernPoints) {
    patch.real_preferences = patch.real_preferences || [];
    patch.real_preferences.push({
      signal: 'concern',
      text: String(feedback.concern_points || feedback.concernPoints).slice(0, 120),
      at: new Date().toISOString(),
    });
  }
  if (score >= 4) {
    patch.relationship_pace_preference = 'natural_positive';
  }
  if (score <= 2) {
    patch.relationship_pace_preference = 'cautious';
  }

  const delta = mergeDelta(existing, patch);
  return db.upsertTuesdayPortraitDeltaV3(id, delta, `feedback:${Date.now()}`);
}

async function getEffectivePortrait(memberId) {
  const [base, deltaRow] = await Promise.all([
    db.getUserAiProfile(memberId),
    db.getTuesdayPortraitDeltaV3(memberId),
  ]);
  return {
    baseProfile: base,
    delta: deltaRow?.delta_json || {},
    readOnly: true,
  };
}

module.exports = {
  applyFeedbackDelta,
  getEffectivePortrait,
  mergeDelta,
};
