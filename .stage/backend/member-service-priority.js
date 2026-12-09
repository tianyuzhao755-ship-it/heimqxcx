/**
 * 服务优先级 — 红娘 1v1 投入参考（规则引擎，不参与匹配 / 周二匹配）
 *
 * 基于现有会员资料实时计算，结果缓存于 member.meta.servicePriority（不新增 profile 字段）
 */

const db = require('./db');
const { computeServicePriority, starsFromScore, RULES } = require('./service-priority/engine');

function readServicePriority(member) {
  const sp = member?.meta?.servicePriority;
  if (!sp || typeof sp !== 'object') return null;
  return sp;
}

function servicePriorityStarCount(member) {
  const sp = readServicePriority(member);
  if (sp?.status === 'success') {
    if (Number.isFinite(sp.starCount) && sp.starCount > 0) return sp.starCount;
    if (Number.isFinite(sp.totalScore)) return starsFromScore(sp.totalScore).starCount;
  }
  try {
    const computed = computeServicePriority(member);
    return computed.starCount || 0;
  } catch (_) {
    return 0;
  }
}

function servicePriorityTotalScore(member) {
  const sp = readServicePriority(member);
  if (sp?.status === 'success' && Number.isFinite(sp.totalScore)) return sp.totalScore;
  try {
    return computeServicePriority(member).totalScore || 0;
  } catch (_) {
    return 0;
  }
}

async function saveServicePriority(memberId, patch) {
  const member = await db.findMemberById(memberId);
  if (!member) return null;
  member.meta = member.meta || {};
  member.meta.servicePriority = {
    ...(member.meta.servicePriority || {}),
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  member.meta.updatedAt = new Date().toISOString();
  await db.upsertMember(member);
  return member.meta.servicePriority;
}

async function getMemberServicePriority(memberId) {
  const member = await db.findMemberById(memberId);
  if (!member) return { error: '会员不存在' };
  const sp = computeServicePriority(member);
  return {
    ok: true,
    memberId,
    servicePriority: sp,
    hasRating: sp.status === 'success',
    engine: RULES.version,
  };
}

async function generateMemberServicePriority(memberId) {
  const member = await db.findMemberById(memberId);
  if (!member) return { error: '会员不存在' };

  const computed = computeServicePriority(member);
  const saved = await saveServicePriority(memberId, computed);

  return {
    ok: true,
    generated: true,
    memberId,
    servicePriority: saved,
    engine: RULES.version,
  };
}

module.exports = {
  RULES,
  computeServicePriority,
  starsFromScore,
  servicePriorityStarCount,
  servicePriorityTotalScore,
  getMemberServicePriority,
  generateMemberServicePriority,
};
