/**
 * Match Decision Copilot — 推进时机信号（规则层）
 */

function daysSince(iso) {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return null;
  return Math.floor((Date.now() - t) / 86400000);
}

function buildTimingSignals(seeker, candidate, scored, extra = {}) {
  const signals = [];
  const seekerDays = daysSince(seeker?.meta?.updatedAt || seeker?.registeredAt);
  const candDays = daysSince(candidate?.meta?.updatedAt || candidate?.registeredAt);
  const score = scored?.score ?? 0;
  const completeness = extra.profileCompleteness?.score;

  if (score >= 78) {
    signals.push({ signal: 'high_match_score', detail: `规则分 ${score} 达优先推进线` });
  }
  if (completeness != null && completeness >= 75) {
    signals.push({ signal: 'profile_ready', detail: `发起人资料完整度 ${completeness}%` });
  } else {
    signals.push({ signal: 'profile_gap', detail: '资料未完全达线，可先补全再推' });
  }
  if (seekerDays != null && seekerDays <= 7) {
    signals.push({ signal: 'seeker_active', detail: '发起人近 7 日有资料更新，热度较高' });
  } else if (seekerDays != null && seekerDays > 30) {
    signals.push({ signal: 'seeker_cooling', detail: '发起人超过 30 日未更新，宜尽快激活' });
  }
  if (candDays != null && candDays <= 14) {
    signals.push({ signal: 'candidate_fresh', detail: '候选方近期活跃，响应概率较好' });
  }

  const dow = new Date().getDay();
  const weekendSoon = dow === 5 || dow === 6 || dow === 0;
  if (weekendSoon && score >= 70) {
    signals.push({ signal: 'weekend_window', detail: '临近周末，适合安排轻量见面' });
  }

  const recommendNow = score >= 65 && signals.some((s) =>
    s.signal === 'high_match_score' || s.signal === 'profile_ready' || s.signal === 'seeker_active'
  );

  let vsNextWeek = '维持本周内首次触达，避免双方热度衰减';
  if (signals.some((s) => s.signal === 'seeker_cooling')) {
    vsNextWeek = '宜 48 小时内联系，逾期流失风险上升';
  } else if (score >= 82) {
    vsNextWeek = '高分候选竞争激烈，建议 3 日内安排见面';
  }

  return {
    recommendNow,
    signals: signals.slice(0, 5),
    vsNextWeek,
    urgency: recommendNow ? (score >= 80 ? 'high' : 'medium') : 'low',
    contactWindow: recommendNow ? '本周内' : '补全资料后 1 周内',
  };
}

module.exports = {
  buildTimingSignals,
};
