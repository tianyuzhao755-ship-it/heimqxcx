/**
 * 会员库匹配 — 资料完整度门槛与关键字段校验
 */

const DEFAULT_MATCH_POLICY = Object.freeze({
  // 与 profileCompleteness 的实际分布对齐：中位约 61%，65% 会把大多数会员挡在门外
  seekerMin: 55,
  candidateMin: 45,
  requireAssessment: false,
  adminOverride: true,
});

function normalizeMatchPolicy(raw) {
  const p = raw && typeof raw === 'object' ? raw : {};
  const seekerMin = Math.min(100, Math.max(0, parseInt(p.seekerMin, 10)));
  const candidateMin = Math.min(100, Math.max(0, parseInt(p.candidateMin, 10)));
  return {
    seekerMin: Number.isFinite(seekerMin) ? seekerMin : DEFAULT_MATCH_POLICY.seekerMin,
    candidateMin: Number.isFinite(candidateMin) ? candidateMin : DEFAULT_MATCH_POLICY.candidateMin,
    requireAssessment: !!p.requireAssessment,
    adminOverride: p.adminOverride !== false,
  };
}

async function readMatchPolicy() {
  const db = require('./db');
  const c = await db.getMemberConfig();
  return normalizeMatchPolicy(c?.matchPolicy);
}

async function writeMatchPolicy(patch) {
  const db = require('./db');
  const existing = await readMatchPolicy();
  const next = normalizeMatchPolicy({ ...existing, ...patch });
  await db.updateMemberConfigMatchPolicy(next);
  return next;
}

function getCriticalMatchGaps(member) {
  const p = member?.profile || {};
  const m = member?.match || {};
  const pp = m.partnerPrefs || {};
  const gaps = [];
  if (!p.gender) gaps.push('性别');
  if (!(p.birthYear || p.age)) gaps.push('年龄/出生年');
  if (!p.city) gaps.push('现居城市');
  if (!m.seekingType) gaps.push('交往目标');
  if (!(pp.ageMin || pp.ageMax || m.ageRange)) gaps.push('择偶年龄区间');
  return gaps;
}

function hasCompletedAssessment(member) {
  const a = member?.assessment;
  return !!(a?.dimensions || a?.rawDimensions) && !!(a?.completedAt || a?.answeredAt);
}

/**
 * @param {number} completeness 0–100，由 profileCompleteness(member) 计算
 */
function checkMatchEligibility(member, completeness, policy, role = 'seeker') {
  policy = normalizeMatchPolicy(policy);
  const minRequired = role === 'candidate' ? policy.candidateMin : policy.seekerMin;
  const criticalGaps = getCriticalMatchGaps(member);
  const assessOk = !policy.requireAssessment || hasCompletedAssessment(member);
  const pctOk = completeness >= minRequired;
  const ok = pctOk && criticalGaps.length === 0 && assessOk;

  const gaps = [...criticalGaps];
  if (!pctOk) gaps.push(`资料完整度 ${completeness}%（需 ≥ ${minRequired}%）`);
  if (!assessOk) gaps.push('煤球三观测评');

  return {
    ok,
    role,
    completeness,
    minRequired,
    criticalGaps,
    gaps,
    policy,
    code: ok ? undefined : 'MATCH_PROFILE_INCOMPLETE',
  };
}

function buildMatchEligibilityError(check, memberName) {
  const name = memberName || '该会员';
  const detail = check.gaps.slice(0, 4).join('、');
  return `${name} 暂不满足匹配条件：${detail}`;
}

module.exports = {
  DEFAULT_MATCH_POLICY,
  normalizeMatchPolicy,
  readMatchPolicy,
  writeMatchPolicy,
  getCriticalMatchGaps,
  checkMatchEligibility,
  buildMatchEligibilityError,
  hasCompletedAssessment,
};
