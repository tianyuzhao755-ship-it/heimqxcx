/**
 * 会员经验值 / 成长等级（存于 member.meta.experience，仅经专用接口读写）
 */
const members = require('./members');

function parseLevel(raw) {
  if (raw == null || raw === '') return null;
  const n = parseInt(raw, 10);
  if (Number.isNaN(n) || n < 1) return null;
  return Math.min(n, 9999);
}

function parseXp(raw) {
  if (raw == null || raw === '') return null;
  const n = parseInt(raw, 10);
  if (Number.isNaN(n) || n < 0) return null;
  return Math.min(n, 99999999);
}

function readExperience(member) {
  const exp = member?.meta?.experience;
  if (!exp || typeof exp !== 'object') {
    return { level: 1, xp: 0, updatedAt: null, source: null };
  }
  return {
    level: Math.max(1, parseInt(exp.level, 10) || 1),
    xp: Math.max(0, parseInt(exp.xp, 10) || 0),
    updatedAt: exp.updatedAt || null,
    source: exp.source || null,
  };
}

function pickPayloadFields(body) {
  const b = body && typeof body === 'object' ? body : {};
  return {
    level: b.experienceLevel ?? b.level,
    xp: b.experienceXp ?? b.xp,
  };
}

async function getMemberExperience(memberId) {
  const id = String(memberId || '').trim();
  if (!id) return { error: '缺少会员 ID', status: 400 };
  const member = await members.findMember(id);
  if (!member) return { error: '会员不存在', status: 404 };
  return {
    ok: true,
    memberId: member.memberId,
    experience: readExperience(member),
  };
}

async function updateMemberExperience(memberId, body, opts = {}) {
  const id = String(memberId || '').trim();
  if (!id) return { error: '缺少会员 ID', status: 400 };
  const member = await members.findMember(id);
  if (!member) return { error: '会员不存在', status: 404 };

  const { level, xp } = pickPayloadFields(body);
  const nextLevel = level != null ? parseLevel(level) : null;
  const nextXp = xp != null ? parseXp(xp) : null;

  if (level != null && nextLevel == null) {
    return { error: '等级须为大于等于 1 的整数', status: 400 };
  }
  if (xp != null && nextXp == null) {
    return { error: '经验值须为大于等于 0 的整数', status: 400 };
  }
  if (nextLevel == null && nextXp == null) {
    return { error: '请提供 experienceLevel/level 或 experienceXp/xp', status: 400 };
  }

  const prev = readExperience(member);
  const updatedAt = new Date().toISOString();
  const next = {
    level: nextLevel != null ? nextLevel : prev.level,
    xp: nextXp != null ? nextXp : prev.xp,
    updatedAt,
    source: opts.source || body?.source || 'miniprogram',
  };

  member.meta = member.meta || {};
  member.meta.experience = next;
  member.meta.updatedAt = updatedAt;
  await members.saveMemberRow(member);

  return {
    ok: true,
    memberId: member.memberId,
    experience: next,
    previous: prev,
  };
}

module.exports = {
  parseLevel,
  parseXp,
  readExperience,
  getMemberExperience,
  updateMemberExperience,
};
