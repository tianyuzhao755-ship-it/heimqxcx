'use strict';

/**
 * 现场活动玩法：投票 / 现场参与
 *
 * 设计要点：
 * - 活动不再以「报名」为核心，而是「现场玩法」：进行中的活动需要现场码进入；
 * - 进入活动后写入 social_activity_participants，后续投票、活动瞬间上传都以「已进场」为准；
 * - 投票题与选项由后台设计，存在 social_activities.vote_config；
 * - 每人每场一票（可配置多选/可改票），记录在 social_activity_votes。
 */

const db = require('./db');

const PARTICIPATION_TYPES = ['voting', 'checkin', 'free'];
const PARTICIPATION_LABELS = {
  voting: '投票活动',
  checkin: '现场打卡',
  free: '自由参与',
};
const SHOW_RESULTS_MODES = ['after_vote', 'always', 'hidden'];

let schemaReady = null;

function normalizePhone(raw) {
  return String(raw || '').replace(/\s/g, '').replace(/\D/g, '');
}

function memberDisplayName(member) {
  const profile = member?.profile || {};
  return (
    String(profile.nickname || profile.name || profile.realName || '').trim() ||
    `会员${String(member?.memberId || '').slice(-4)}`
  );
}

function safeId(raw, fallback) {
  const value = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 32);
  return value || fallback;
}

function randomOptionId() {
  return `opt_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

function generateEntryCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function normalizeCode(raw) {
  return String(raw || '').replace(/\s+/g, '').trim().toUpperCase();
}

function normalizeParticipationType(raw) {
  const value = String(raw || '').trim().toLowerCase();
  return PARTICIPATION_TYPES.includes(value) ? value : 'voting';
}

function normalizeVoteConfig(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const options = [];
  const seen = new Set();
  const inputOptions = Array.isArray(source.options) ? source.options : [];
  inputOptions.slice(0, 12).forEach((item, index) => {
    const text = String(
      (item && (item.text || item.label || item.title)) || (typeof item === 'string' ? item : '')
    )
      .trim()
      .slice(0, 60);
    if (!text) return;
    let id = safeId(item && item.id, '') || `opt_${index + 1}`;
    while (seen.has(id)) id = `opt_${index + 1}_${seen.size + 1}`;
    seen.add(id);
    options.push({
      id,
      text,
      description: String(item && item.description ? item.description : '').trim().slice(0, 120),
    });
  });

  const multiSelect = !!source.multiSelect;
  let maxChoices = multiSelect
    ? Math.max(2, Math.min(options.length || 2, parseInt(source.maxChoices, 10) || 2))
    : 1;
  if (!multiSelect) maxChoices = 1;

  return {
    title: String(source.title || '').trim().slice(0, 80),
    description: String(source.description || '').trim().slice(0, 300),
    options,
    multiSelect,
    maxChoices,
    allowChange: !!source.allowChange,
    showResults: SHOW_RESULTS_MODES.includes(source.showResults)
      ? source.showResults
      : 'after_vote',
  };
}

function validateVoteConfig(config, participationType) {
  if (participationType !== 'voting') return { config };
  if (!config.title) return { error: '请填写投票主题' };
  if (config.options.length < 2) return { error: '投票至少需要 2 个选项' };
  return { config };
}

async function ensureVotingSchema() {
  if (schemaReady) return schemaReady;
  schemaReady = (async () => {
    await db.query(`
      ALTER TABLE social_activities
        ADD COLUMN IF NOT EXISTS participation_type TEXT NOT NULL DEFAULT 'voting',
        ADD COLUMN IF NOT EXISTS entry_code TEXT NOT NULL DEFAULT '',
        ADD COLUMN IF NOT EXISTS entry_enabled BOOLEAN NOT NULL DEFAULT TRUE,
        ADD COLUMN IF NOT EXISTS vote_config JSONB NOT NULL DEFAULT '{}'::jsonb
    `);
    await db.query(`
      CREATE TABLE IF NOT EXISTS social_activity_participants (
        id SERIAL PRIMARY KEY,
        activity_id TEXT NOT NULL REFERENCES social_activities(activity_id) ON DELETE CASCADE,
        member_id TEXT NOT NULL,
        member_name TEXT NOT NULL DEFAULT '',
        member_phone TEXT NOT NULL DEFAULT '',
        entry_code_used TEXT NOT NULL DEFAULT '',
        entered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_entered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(activity_id, member_id)
      );
      CREATE INDEX IF NOT EXISTS idx_sap_activity ON social_activity_participants (activity_id, entered_at DESC);
      CREATE INDEX IF NOT EXISTS idx_sap_member ON social_activity_participants (member_id);
    `);
    await db.query(`
      CREATE TABLE IF NOT EXISTS social_activity_votes (
        id SERIAL PRIMARY KEY,
        activity_id TEXT NOT NULL REFERENCES social_activities(activity_id) ON DELETE CASCADE,
        option_id TEXT NOT NULL,
        member_id TEXT NOT NULL,
        member_name TEXT NOT NULL DEFAULT '',
        member_phone TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(activity_id, member_id, option_id)
      );
      CREATE INDEX IF NOT EXISTS idx_sav_activity ON social_activity_votes (activity_id, option_id);
      CREATE INDEX IF NOT EXISTS idx_sav_member ON social_activity_votes (activity_id, member_id);
    `);
  })().catch((err) => {
    schemaReady = null;
    throw err;
  });
  return schemaReady;
}

async function resolveMember(phone, memberId) {
  const id = String(memberId || '').trim();
  if (id) {
    const member = await db.findMemberById(id);
    if (!member) return { error: '未找到该会员，请先完成资料登记', notFound: true };
    const profilePhone = normalizePhone(member?.profile?.phone || member?.phone || '');
    return {
      member,
      memberId: member.memberId,
      phone: /^1\d{10}$/.test(profilePhone) ? profilePhone : '',
    };
  }
  const normalized = normalizePhone(phone);
  if (!/^1\d{10}$/.test(normalized)) return { error: '请先登录会员账号' };
  const member = await db.findMemberByPhone(normalized);
  if (!member) {
    return { error: '未找到该手机号对应的会员，请先完成资料登记', notFound: true };
  }
  return { member, memberId: member.memberId, phone: normalized };
}

function manualStatus(activity) {
  const stored = String(activity?.status || '').trim();
  if (stored === 'open' || stored === 'published') return 'upcoming';
  if (stored === 'closed') return 'ended';
  return stored;
}

function computePhase(activity) {
  const stored = manualStatus(activity);
  if (stored === 'draft' || stored === 'cancelled' || stored === 'pending_review') {
    return { phase: stored, live: false, ended: false, label: '未开放' };
  }
  const startMs = new Date(activity?.startAt || 0).getTime();
  const endMs = activity?.endAt ? new Date(activity.endAt).getTime() : NaN;
  const now = Date.now();
  if (Number.isFinite(startMs) && now < startMs) {
    return { phase: 'upcoming', live: false, ended: false, label: '未开始' };
  }
  if (Number.isFinite(endMs) && now >= endMs) {
    return { phase: 'ended', live: false, ended: true, label: '已结束' };
  }
  return { phase: 'ongoing', live: true, ended: false, label: '进行中' };
}

async function ensureEntryCode(activityId) {
  const id = String(activityId || '').trim();
  if (!id) return '';
  const { rows } = await db.query(
    `SELECT entry_code FROM social_activities WHERE activity_id = $1`,
    [id]
  );
  const existing = String(rows[0]?.entry_code || '').trim();
  if (/^\d{6}$/.test(existing)) return existing;
  for (let i = 0; i < 12; i += 1) {
    const code = generateEntryCode();
    const taken = await db.query(
      `SELECT 1 FROM social_activities WHERE entry_code = $1 AND activity_id <> $2 LIMIT 1`,
      [code, id]
    );
    if (taken.rows.length) continue;
    await db.query(
      `UPDATE social_activities SET entry_code = $1, updated_at = NOW() WHERE activity_id = $2`,
      [code, id]
    );
    return code;
  }
  throw new Error('现场码生成失败，请重试');
}

async function getActivity(activityId) {
  const id = String(activityId || '').trim();
  if (!id) return null;
  return db.getSocialActivity(id);
}

async function getEntryCode(activityId) {
  const id = String(activityId || '').trim();
  if (!id) return '';
  return ensureEntryCode(id);
}

async function getParticipant(activityId, memberId) {
  const mid = String(memberId || '').trim();
  if (!mid) return null;
  const { rows } = await db.query(
    `SELECT * FROM social_activity_participants WHERE activity_id = $1 AND member_id = $2 LIMIT 1`,
    [activityId, mid]
  );
  const row = rows[0];
  if (!row) return null;
  return {
    id: row.id,
    activityId: row.activity_id,
    memberId: row.member_id,
    memberName: row.member_name || '',
    enteredAt: row.entered_at,
  };
}

async function countParticipants(activityId) {
  const { rows } = await db.query(
    `SELECT COUNT(*)::int AS total FROM social_activity_participants WHERE activity_id = $1`,
    [activityId]
  );
  return rows[0]?.total || 0;
}

async function upsertParticipant(activity, resolved, code) {
  const memberName = memberDisplayName(resolved.member);
  const phone = resolved.phone || normalizePhone(resolved.member?.profile?.phone || '');
  const { rows } = await db.query(
    `INSERT INTO social_activity_participants
       (activity_id, member_id, member_name, member_phone, entry_code_used, entered_at, last_entered_at)
     VALUES ($1, $2, $3, $4, $5, NOW(), NOW())
     ON CONFLICT (activity_id, member_id)
     DO UPDATE SET
       member_name = EXCLUDED.member_name,
       member_phone = EXCLUDED.member_phone,
       entry_code_used = EXCLUDED.entry_code_used,
       last_entered_at = NOW()
     RETURNING *`,
    [activity.activityId, resolved.memberId, memberName, phone, code || '']
  );
  return rows[0] || null;
}

async function voteCounts(activityId) {
  const { rows } = await db.query(
    `SELECT option_id, COUNT(*)::int AS count
     FROM social_activity_votes
     WHERE activity_id = $1
     GROUP BY option_id`,
    [activityId]
  );
  const map = {};
  rows.forEach((row) => {
    map[row.option_id] = row.count;
  });
  return map;
}

async function getMyVotes(activityId, memberId) {
  const mid = String(memberId || '').trim();
  if (!mid) return [];
  const { rows } = await db.query(
    `SELECT option_id FROM social_activity_votes WHERE activity_id = $1 AND member_id = $2 ORDER BY id`,
    [activityId, mid]
  );
  return rows.map((row) => row.option_id);
}

async function getVoteState(activity, viewer, opts = {}) {
  await ensureVotingSchema();
  const config = normalizeVoteConfig(activity?.voteConfig || activity?.vote_config);
  const hasEntered = viewer?.memberId
    ? !!(await getParticipant(activity.activityId, viewer.memberId))
    : false;
  const phase = computePhase(activity);
  const counts = await voteCounts(activity.activityId);
  const myVotes = await getMyVotes(activity.activityId, viewer?.memberId);
  const hasVoted = myVotes.length > 0;
  const totalVotes = Object.values(counts).reduce((sum, n) => sum + n, 0);
  const { rows: voterRows } = await db.query(
    `SELECT COUNT(DISTINCT member_id)::int AS total FROM social_activity_votes WHERE activity_id = $1`,
    [activity.activityId]
  );
  const totalVoters = voterRows[0]?.total || 0;
  const showCounts =
    !!opts.includeCounts ||
    (config.showResults !== 'hidden' &&
      (config.showResults === 'always' || hasVoted || phase.ended));
  const options = config.options.map((option) => {
    const count = counts[option.id] || 0;
    return {
      ...option,
      count: showCounts ? count : null,
      percent: showCounts && totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0,
      selected: myVotes.includes(option.id),
    };
  });
  return {
    activityId: activity.activityId,
    participationType: normalizeParticipationType(activity.participationType || activity.participation_type),
    title: config.title,
    description: config.description,
    options,
    multiSelect: config.multiSelect,
    maxChoices: config.maxChoices,
    allowChange: config.allowChange,
    showResults: config.showResults,
    totalVotes,
    totalVoters,
    myVotes,
    hasVoted,
    hasEntered,
    canVote:
      phase.live &&
      normalizeParticipationType(activity.participationType || activity.participation_type) === 'voting' &&
      config.options.length >= 2 &&
      hasEntered &&
      (config.allowChange || !hasVoted),
    voteOpen: phase.live,
    phase: phase.phase,
  };
}

async function enterActivity(activityId, body = {}) {
  await ensureVotingSchema();
  const activity = await getActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  const phase = computePhase(activity);
  if (phase.phase === 'upcoming') return { error: '活动还未开始，现场码将在活动开始后生效' };
  if (phase.ended) return { error: '活动已结束，无法进入现场' };
  if (!phase.live) return { error: '活动暂未开放' };
  if (activity.entryEnabled === false) return { error: '现场参与通道已关闭' };

  const code = normalizeCode(body.code || body.entryCode || body.entry_code);
  const expected = await getEntryCode(activityId);
  if (!code) return { error: '请输入现场活动码', needCode: true };
  if (code !== expected) return { error: '现场码不正确，请向现场主理人确认', codeInvalid: true };

  const resolved = await resolveMember(body.phone, body.memberId || body.member_id);
  if (resolved.error) return resolved;

  const participant = await upsertParticipant(activity, resolved, code);
  const vote = await getVoteState(activity, { memberId: resolved.memberId });
  const participants = await countParticipants(activityId);
  return {
    ok: true,
    participant: {
      memberId: participant?.member_id || resolved.memberId,
      memberName: participant?.member_name || memberDisplayName(resolved.member),
      enteredAt: participant?.entered_at || null,
    },
    participants,
    vote,
  };
}

async function getLiveState(activityId, phone, memberId) {
  await ensureVotingSchema();
  const activity = await getActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  const resolved = await resolveMember(phone, memberId);
  const viewer = resolved.error ? null : { memberId: resolved.memberId };
  const vote = await getVoteState(activity, viewer);
  const participants = await countParticipants(activityId);
  return {
    ok: true,
    phase: vote.phase,
    entryEnabled: activity.entryEnabled !== false,
    hasEntered: vote.hasEntered,
    participants,
    vote,
  };
}

async function castVote(activityId, body = {}) {
  await ensureVotingSchema();
  const activity = await getActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  const type = normalizeParticipationType(activity.participationType || activity.participation_type);
  if (type !== 'voting') return { error: '该活动不是投票活动' };
  const phase = computePhase(activity);
  if (phase.phase === 'upcoming') return { error: '投票还未开始' };
  if (phase.ended) return { error: '活动已结束，投票已关闭' };
  if (activity.entryEnabled === false) return { error: '现场参与通道已关闭' };

  const resolved = await resolveMember(body.phone, body.memberId || body.member_id);
  if (resolved.error) return resolved;
  const participant = await getParticipant(activityId, resolved.memberId);
  if (!participant) return { error: '请先输入现场活动码进入活动', needEntry: true };

  const config = normalizeVoteConfig(activity.voteConfig);
  const rawIds = body.optionIds ?? body.option_ids ?? body.options ?? [];
  const optionIds = Array.from(
    new Set((Array.isArray(rawIds) ? rawIds : [rawIds]).map((id) => String(id || '').trim()).filter(Boolean))
  );
  if (!optionIds.length) return { error: '请选择一个选项' };
  const validIds = new Set(config.options.map((option) => option.id));
  if (optionIds.some((id) => !validIds.has(id))) return { error: '选项不存在，请刷新后重试' };
  if (!config.multiSelect && optionIds.length > 1) return { error: '单选投票只能选择一个选项' };
  if (config.multiSelect && optionIds.length > config.maxChoices) {
    return { error: `最多选择 ${config.maxChoices} 项` };
  }

  const existing = await getMyVotes(activityId, resolved.memberId);
  if (existing.length && !config.allowChange) {
    return { error: '你已经投过票了', alreadyVoted: true, vote: await getVoteState(activity, { memberId: resolved.memberId }) };
  }

  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    if (existing.length) {
      await client.query(
        `DELETE FROM social_activity_votes WHERE activity_id = $1 AND member_id = $2`,
        [activityId, resolved.memberId]
      );
    }
    const memberName = memberDisplayName(resolved.member);
    const phone = resolved.phone || normalizePhone(resolved.member?.profile?.phone || '');
    for (const optionId of optionIds) {
      await client.query(
        `INSERT INTO social_activity_votes
           (activity_id, option_id, member_id, member_name, member_phone)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (activity_id, member_id, option_id) DO NOTHING`,
        [activityId, optionId, resolved.memberId, memberName, phone]
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  return {
    ok: true,
    vote: await getVoteState(activity, { memberId: resolved.memberId }),
  };
}

async function listParticipants(activityId) {
  await ensureVotingSchema();
  const { rows } = await db.query(
    `SELECT id, member_id, member_name, member_phone, entered_at, last_entered_at
     FROM social_activity_participants
     WHERE activity_id = $1
     ORDER BY entered_at DESC`,
    [activityId]
  );
  return rows.map((row) => ({
    id: row.id,
    memberId: row.member_id,
    memberName: row.member_name || '',
    memberPhone: row.member_phone || '',
    enteredAt: row.entered_at,
    lastEnteredAt: row.last_entered_at,
  }));
}

async function getAdminVote(activityId) {
  await ensureVotingSchema();
  const activity = await getActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  const entryCode = await getEntryCode(activityId);
  const vote = await getVoteState(activity, null, { includeCounts: true });
  const participants = await listParticipants(activityId);
  const { rows: voteRows } = await db.query(
    `SELECT option_id, member_id, member_name, member_phone, created_at
     FROM social_activity_votes
     WHERE activity_id = $1
     ORDER BY created_at DESC
     LIMIT 500`,
    [activityId]
  );
  const optionText = {};
  vote.options.forEach((option) => {
    optionText[option.id] = option.text;
  });
  return {
    activityId,
    entryCode,
    entryEnabled: activity.entryEnabled !== false,
    participationType: vote.participationType,
    vote: {
      ...vote,
      options: vote.options.map((option) => ({
        ...option,
        count: option.count == null ? 0 : option.count,
      })),
    },
    participants,
    voters: voteRows.map((row) => ({
      optionId: row.option_id,
      optionText: optionText[row.option_id] || row.option_id,
      memberId: row.member_id,
      memberName: row.member_name || '',
      memberPhone: row.member_phone || '',
      createdAt: row.created_at,
    })),
  };
}

async function updateParticipation(activityId, body = {}) {
  await ensureVotingSchema();
  const activity = await getActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  const type = normalizeParticipationType(body.participationType ?? body.participation_type ?? activity.participationType);
  const voteConfig = normalizeVoteConfig(
    body.voteConfig ?? body.vote_config ?? activity.voteConfig
  );
  const validated = validateVoteConfig(voteConfig, type);
  if (validated.error) return validated;

  let entryCode = normalizeCode(body.entryCode ?? body.entry_code ?? '');
  if (entryCode && !/^\d{6}$/.test(entryCode)) {
    return { error: '现场码需为 6 位数字' };
  }
  if (entryCode) {
    const taken = await db.query(
      `SELECT 1 FROM social_activities WHERE entry_code = $1 AND activity_id <> $2 LIMIT 1`,
      [entryCode, activityId]
    );
    if (taken.rows.length) return { error: '现场码已被其他活动使用，请换一个' };
  }

  const patch = {
    participation_type: type,
    vote_config: voteConfig,
  };
  if (body.entryEnabled !== undefined || body.entry_enabled !== undefined) {
    patch.entry_enabled = !!(body.entryEnabled ?? body.entry_enabled);
  }
  if (entryCode) patch.entry_code = entryCode;

  await db.updateSocialActivity(activityId, patch);
  if (!entryCode) await ensureEntryCode(activityId);
  const updated = await getActivity(activityId);
  return {
    ok: true,
    activity: updated,
    entryCode: await getEntryCode(activityId),
    vote: await getVoteState(updated, null),
  };
}

async function regenerateEntryCode(activityId) {
  await ensureVotingSchema();
  const activity = await getActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  await db.query(
    `UPDATE social_activities SET entry_code = '', updated_at = NOW() WHERE activity_id = $1`,
    [activityId]
  );
  const code = await ensureEntryCode(activityId);
  return { ok: true, entryCode: code };
}

async function setEntryEnabled(activityId, enabled) {
  await ensureVotingSchema();
  const activity = await getActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  await db.updateSocialActivity(activityId, { entry_enabled: !!enabled });
  return { ok: true, entryEnabled: !!enabled };
}

/** 给公开活动列表/详情补充玩法摘要（不含现场码） */
async function attachParticipation(activity) {
  if (!activity) return activity;
  await ensureVotingSchema();
  const type = normalizeParticipationType(activity.participationType || activity.participation_type);
  const config = normalizeVoteConfig(activity.voteConfig || activity.vote_config);
  const participantCount = await countParticipants(activity.activityId);
  const counts = await voteCounts(activity.activityId);
  const totalVotes = Object.values(counts).reduce((sum, n) => sum + n, 0);
  return {
    ...activity,
    participationType: type,
    participationLabel: PARTICIPATION_LABELS[type] || '现场活动',
    entryEnabled: activity.entryEnabled !== false,
    voteConfig: {
      ...config,
      options: config.options.map((option) => ({
        ...option,
        count: counts[option.id] || 0,
      })),
    },
    participantCount,
    voteCount: totalVotes,
  };
}

/** 后台活动数据补充现场码（仅后台接口调用） */
async function attachAdminParticipation(activity) {
  if (!activity) return activity;
  const enriched = await attachParticipation(activity);
  return {
    ...enriched,
    entryCode: await getEntryCode(activity.activityId),
  };
}

module.exports = {
  PARTICIPATION_TYPES,
  PARTICIPATION_LABELS,
  ensureVotingSchema,
  normalizeVoteConfig,
  normalizeParticipationType,
  computePhase,
  generateEntryCode,
  ensureEntryCode,
  getEntryCode,
  getVoteState,
  enterActivity,
  getLiveState,
  castVote,
  listParticipants,
  getAdminVote,
  updateParticipation,
  regenerateEntryCode,
  setEntryEnabled,
  attachParticipation,
  attachAdminParticipation,
  memberDisplayName,
  resolveMember,
};
