const db = require('./db');

const VALID_STATUSES = new Set(['draft', 'open', 'closed', 'cancelled']);

function normalizePhone(raw) {
  return String(raw || '').replace(/\s/g, '').replace(/\D/g, '');
}

function memberDisplayName(member) {
  const profile = member?.profile || {};
  return String(profile.nickname || profile.name || profile.realName || '').trim()
    || `会员${String(member?.memberId || '').slice(-4)}`;
}

function parseDate(raw, fieldName) {
  if (raw === null || raw === '') return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) {
    return { error: `${fieldName} 格式无效` };
  }
  return d.toISOString();
}

function suggestActivityId() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const suffix = String(Math.floor(Math.random() * 900) + 100);
  return `SA${y}${m}${d}-${suffix}`;
}

async function resolveMemberByPhone(phone) {
  const normalized = normalizePhone(phone);
  if (!/^1\d{10}$/.test(normalized)) {
    return { error: '请输入正确的 11 位手机号' };
  }
  const member = await db.findMemberByPhone(normalized);
  if (!member) {
    return { error: '未找到该手机号对应的会员，请先完成资料登记', notFound: true, phone: normalized };
  }
  return { member, phone: normalized };
}

function validateActivityPayload(body, { partial = false } = {}) {
  const patch = {};
  if (!partial || body.title !== undefined) {
    const title = String(body.title || '').trim();
    if (!title) return { error: '请填写活动标题' };
    patch.title = title;
  }
  if (!partial || body.description !== undefined) {
    patch.description = String(body.description || '').trim();
  }
  if (!partial || body.location !== undefined) {
    patch.location = String(body.location || '').trim();
  }
  if (!partial || body.startAt !== undefined || body.start_at !== undefined) {
    const parsed = parseDate(body.startAt ?? body.start_at, '开始时间');
    if (parsed?.error) return parsed;
    if (!parsed) return { error: '请填写活动开始时间' };
    patch.start_at = parsed;
  }
  if (!partial || body.endAt !== undefined || body.end_at !== undefined) {
    const raw = body.endAt ?? body.end_at;
    if (raw === null || raw === '') {
      patch.end_at = null;
    } else {
      const parsed = parseDate(raw, '结束时间');
      if (parsed?.error) return parsed;
      patch.end_at = parsed;
    }
  }
  if (!partial || body.maxParticipants !== undefined || body.max_participants !== undefined) {
    const max = parseInt(body.maxParticipants ?? body.max_participants, 10);
    patch.max_participants = Number.isFinite(max) && max >= 0 ? max : 0;
  }
  if (!partial || body.status !== undefined) {
    const status = String(body.status || 'open').trim();
    if (!VALID_STATUSES.has(status)) return { error: '活动状态无效' };
    patch.status = status;
  }
  if (!partial || body.contactInfo !== undefined || body.contact_info !== undefined) {
    patch.contact_info = String(body.contactInfo ?? body.contact_info ?? '').trim();
  }
  if (!partial || body.creatorName !== undefined || body.creator_name !== undefined) {
    patch.creator_name = String(body.creatorName ?? body.creator_name ?? '').trim();
  }
  if (!partial || body.creatorPhone !== undefined || body.creator_phone !== undefined) {
    patch.creator_phone = normalizePhone(body.creatorPhone ?? body.creator_phone);
  }
  if (body.creatorMemberId !== undefined || body.creator_member_id !== undefined) {
    patch.creator_member_id = String(body.creatorMemberId ?? body.creator_member_id ?? '').trim() || null;
  }
  return { patch };
}

async function listPublicActivities(opts = {}) {
  const page = Math.max(1, parseInt(opts.page, 10) || 1);
  const pageSize = Math.min(50, Math.max(1, parseInt(opts.pageSize, 10) || 20));
  const result = await db.listSocialActivities({
    status: 'open',
    upcomingOnly: opts.upcomingOnly !== 'false' && opts.upcomingOnly !== false,
    q: opts.q,
    limit: pageSize,
    offset: (page - 1) * pageSize,
  });
  const phone = normalizePhone(opts.phone);
  let myRegistrationMap = new Map();
  if (/^1\d{10}$/.test(phone)) {
    const regs = await db.listSocialActivityRegistrationsByPhone(phone);
    myRegistrationMap = new Map(regs.map((r) => [r.activityId, r]));
  }
  const activities = result.activities.map((a) => ({
    ...a,
    isFull: a.maxParticipants > 0 && a.registrationCount >= a.maxParticipants,
    myRegistration: myRegistrationMap.get(a.activityId) || null,
  }));
  return {
    activities,
    total: result.total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(result.total / pageSize)),
  };
}

async function getPublicActivity(activityId, phone) {
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  if (activity.status !== 'open' && activity.status !== 'closed') {
    return { error: '活动不可查看', notFound: true };
  }
  const normalized = normalizePhone(phone);
  let myRegistration = null;
  if (/^1\d{10}$/.test(normalized)) {
    myRegistration = await db.getSocialActivityRegistration(activityId, normalized);
    if (myRegistration?.status !== 'registered') myRegistration = null;
  }
  return {
    activity: {
      ...activity,
      isFull: activity.maxParticipants > 0 && activity.registrationCount >= activity.maxParticipants,
      myRegistration,
    },
  };
}

async function getMemberOverview(phone) {
  const resolved = await resolveMemberByPhone(phone);
  if (resolved.error) return resolved;
  const { member, phone: normalized } = resolved;
  const [published, joined] = await Promise.all([
    db.listSocialActivitiesByCreatorPhone(normalized),
    db.listSocialActivityRegistrationsByPhone(normalized),
  ]);
  return {
    memberId: member.memberId,
    memberName: memberDisplayName(member),
    phone: normalized,
    published,
    joined,
  };
}

async function createActivityByPhone(phone, body) {
  const resolved = await resolveMemberByPhone(phone);
  if (resolved.error) return resolved;
  const validated = validateActivityPayload(body);
  if (validated.error) return validated;
  const { member, phone: normalized } = resolved;
  const activityId = String(body.activityId || body.activity_id || '').trim() || suggestActivityId();
  const existing = await db.getSocialActivity(activityId);
  if (existing) return { error: '活动 ID 已存在，请重试' };
  const activity = await db.insertSocialActivity({
    activity_id: activityId,
    ...validated.patch,
    status: validated.patch.status || 'open',
    creator_member_id: member.memberId,
    creator_name: validated.patch.creator_name || memberDisplayName(member),
    creator_phone: normalized,
    contact_info: validated.patch.contact_info || normalized,
  });
  return { activity };
}

async function registerByPhone(activityId, phone, body = {}) {
  const resolved = await resolveMemberByPhone(phone);
  if (resolved.error) return resolved;
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  if (activity.status !== 'open') return { error: '活动当前不可报名' };
  if (activity.startAt && new Date(activity.startAt) < new Date()) {
    return { error: '活动已开始，无法报名' };
  }
  if (activity.maxParticipants > 0 && activity.registrationCount >= activity.maxParticipants) {
    return { error: '活动名额已满' };
  }
  const { member, phone: normalized } = resolved;
  const registration = await db.upsertSocialActivityRegistration({
    activity_id: activityId,
    member_id: member.memberId,
    member_name: memberDisplayName(member),
    member_phone: normalized,
    note: String(body.note || '').trim(),
  });
  const updated = await db.getSocialActivity(activityId);
  return { registration, activity: updated };
}

async function cancelRegistrationByPhone(activityId, phone) {
  const normalized = normalizePhone(phone);
  if (!/^1\d{10}$/.test(normalized)) return { error: '请输入正确的 11 位手机号' };
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  const registration = await db.cancelSocialActivityRegistration(activityId, normalized);
  if (!registration) return { error: '您尚未报名该活动' };
  const updated = await db.getSocialActivity(activityId);
  return { registration, activity: updated };
}

async function listAdminActivities(opts = {}) {
  const page = Math.max(1, parseInt(opts.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(opts.pageSize, 10) || 20));
  const result = await db.listSocialActivities({
    status: opts.status || undefined,
    q: opts.q,
    limit: pageSize,
    offset: (page - 1) * pageSize,
  });
  return {
    activities: result.activities,
    total: result.total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(result.total / pageSize)),
  };
}

async function getAdminActivity(activityId) {
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  const registrations = await db.listSocialActivityRegistrations(activityId, { status: 'registered' });
  return { activity, registrations };
}

async function createAdminActivity(body) {
  const validated = validateActivityPayload(body);
  if (validated.error) return validated;
  const activityId = String(body.activityId || body.activity_id || '').trim() || suggestActivityId();
  const existing = await db.getSocialActivity(activityId);
  if (existing) return { error: '活动 ID 已存在' };
  let creatorMemberId = validated.patch.creator_member_id || null;
  let creatorName = validated.patch.creator_name || '';
  let creatorPhone = validated.patch.creator_phone || '';
  if (creatorPhone && /^1\d{10}$/.test(creatorPhone)) {
    const member = await db.findMemberByPhone(creatorPhone);
    if (member) {
      creatorMemberId = creatorMemberId || member.memberId;
      if (!creatorName) creatorName = memberDisplayName(member);
    }
  }
  const activity = await db.insertSocialActivity({
    activity_id: activityId,
    ...validated.patch,
    status: validated.patch.status || 'open',
    creator_member_id: creatorMemberId,
    creator_name: creatorName,
    creator_phone: creatorPhone,
  });
  return { activity };
}

async function updateAdminActivity(activityId, body) {
  const existing = await db.getSocialActivity(activityId);
  if (!existing) return { error: '活动不存在', notFound: true };
  const validated = validateActivityPayload(body, { partial: true });
  if (validated.error) return validated;
  if (!Object.keys(validated.patch).length) return { activity: existing };
  const activity = await db.updateSocialActivity(activityId, validated.patch);
  return { activity };
}

async function deleteAdminActivity(activityId) {
  const existing = await db.getSocialActivity(activityId);
  if (!existing) return { error: '活动不存在', notFound: true };
  await db.deleteSocialActivity(activityId);
  return { ok: true };
}

module.exports = {
  listPublicActivities,
  getPublicActivity,
  getMemberOverview,
  createActivityByPhone,
  registerByPhone,
  cancelRegistrationByPhone,
  listAdminActivities,
  getAdminActivity,
  createAdminActivity,
  updateAdminActivity,
  deleteAdminActivity,
};
