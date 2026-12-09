process.env.DATABASE_URL = 'postgresql://root:1q2w3e4r@localhost:5432/meiqiu';
process.env.UPLOADS_DIR = 'D:/dp开发/心动互选匹配/uploads';

const path = require('path');
const root = path.join(__dirname, '..', '.stage', 'backend');
const db = require(path.join(root, 'db.js'));
const socialActivities = require(path.join(root, 'social-activities.js'));
const voting = require(path.join(root, 'social-activity-voting.js'));

(async () => {
  await db.initSchema();
  await voting.ensureVotingSchema();
  const id = `TEST-VOTE-${Date.now()}`;
  const start = new Date(Date.now() - 10 * 60000);
  const end = new Date(Date.now() + 60 * 60000);
  const created = await db.insertSocialActivity({
    activity_id: id,
    title: '测试投票活动',
    description: '测试',
    start_at: start.toISOString(),
    end_at: end.toISOString(),
    status: 'ongoing',
    category: '饭搭子',
    participation_type: 'voting',
    vote_config: {
      title: '今晚最心动的人是谁？',
      options: [{ text: '选项A' }, { text: '选项B' }],
    },
    entry_code: '123456',
  });
  console.log('created', created.activityId);

  const member = (await db.query('SELECT member_id FROM members LIMIT 1')).rows[0];
  if (!member) throw new Error('no member');
  const memberId = member.member_id;

  const wrong = await voting.enterActivity(id, { memberId, code: '000000' });
  console.log('wrong code ->', wrong.error);

  const entered = await voting.enterActivity(id, { memberId, code: '123456' });
  console.log('enter ok ->', entered.ok, 'hasEntered', entered.vote.hasEntered);

  const config = voting.normalizeVoteConfig(created.voteConfig);
  const optionId = config.options[0].id;
  const voted = await voting.castVote(id, { memberId, optionIds: [optionId] });
  console.log('vote ->', voted.ok, 'hasVoted', voted.vote.hasVoted, 'counts', voted.vote.options.map((o) => o.count));

  const again = await voting.castVote(id, { memberId, optionIds: [optionId] });
  console.log('vote again ->', again.error);

  const live = await voting.getLiveState(id, '', memberId);
  console.log('live ->', live.hasEntered, live.vote.totalVotes, live.participants);

  const admin = await voting.getAdminVote(id);
  console.log('admin ->', admin.entryCode, admin.voters.length, admin.participants.length);

  const updated = await voting.updateParticipation(id, {
    participationType: 'voting',
    voteConfig: { ...config, title: '改过的主题' },
    entryCode: '654321',
  });
  console.log('update ->', updated.ok, updated.entryCode, updated.vote.title);

  const publicList = await socialActivities.listPublicActivities({ phase: 'ongoing', page: 1, pageSize: 50 }, {});
  const found = publicList.activities.find((a) => a.activityId === id);
  console.log('list ongoing found ->', !!found, 'leak code?', found && 'entryCode' in found);

  const history = await socialActivities.listPublicActivities({ phase: 'history', page: 1, pageSize: 5 }, {});
  console.log('history total ->', history.total, 'sample', history.activities.map((a) => a.title).slice(0, 3));

  await db.deleteSocialActivity(id);
  console.log('cleaned', id);
  await db.pool.end();
})().catch(async (e) => {
  console.error('FAILED', e);
  try { await db.pool.end(); } catch {}
  process.exit(1);
});
