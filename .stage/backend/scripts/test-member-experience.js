/**
 * 会员经验值接口回归测试
 */
const members = require('../members');
const memberExperience = require('../member-experience');

function assert(cond, msg) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
}

async function main() {
  const memberId = `MQTEST${Date.now().toString(36).toUpperCase()}`;
  const phoneSuffix = String(Date.now()).slice(-8);
  const member = {
    memberId,
    token: members.generateToken(),
    tier: '普通',
    status: 'active',
    registeredAt: new Date().toISOString(),
    expiresAt: members.addDays(new Date(), 90),
    profile: { name: '经验测试', phone: `13${phoneSuffix}`, gender: '男' },
    values: {},
    match: {},
    meta: {},
  };
  await members.saveMemberRow(member);

  const empty = await memberExperience.getMemberExperience(memberId);
  assert(empty.ok && empty.experience.level === 1 && empty.experience.xp === 0, '默认等级 1 / 经验 0');

  const updated = await memberExperience.updateMemberExperience(memberId, {
    experienceLevel: 5,
    experienceXp: 320,
    source: 'test',
  });
  assert(updated.ok && updated.experience.level === 5 && updated.experience.xp === 320, '更新经验值');

  const partial = await memberExperience.updateMemberExperience(memberId, { xp: 400 });
  assert(partial.ok && partial.experience.level === 5 && partial.experience.xp === 400, '仅更新经验值');

  const saved = await members.findMember(memberId);
  assert(saved.meta.experience.level === 5 && saved.meta.experience.xp === 400, '持久化到 meta.experience');

  const pub = members.publicMember(saved);
  assert(!pub.meta.experience, 'publicMember 不暴露 experience');

  await members.deleteMember(memberId);
  console.log('PASS: member experience API');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
