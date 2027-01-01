const db = require('./db');
const { CATEGORIES, DEFAULT_CATEGORY } = require('./social-activity-categories');
const {
  attachActivityImages,
  syncActivityCoverFromImages,
} = require('./social-activity-images');

const VALID_STATUSES = new Set(['draft', 'open', 'closed', 'cancelled']);

function normalizePhone(raw) {
  return String(raw || '').replace(/\s/g, '').replace(/\D/g, '');
}

function yuanToFen(raw) {
  if (raw === null || raw === undefined || raw === '') return 0;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(500000, Math.round(n * 100));
}

function fenToYuan(fen) {
  const n = parseInt(fen, 10) || 0;
  return Math.round(n) / 100;
}

function nextGroupId(seed) {
  const base = String(seed || 'g')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 12);
  return base || `g${Date.now().toString(36)}`;
}

function normalizeRegistrationGroups(raw) {
  const list = Array.isArray(raw) ? raw : [];
  const normalized = [];
  const seen = new Set();
  list.forEach((item, index) => {
    if (!item) return;
    if (typeof item === 'string') {
      const name = item.trim();
      if (!name) return;
      let id = nextGroupId(name);
      while (seen.has(id)) id = `${id}_${index}`;
      seen.add(id);
      normalized.push({
        id,
        name,
        maxParticipants: 0,
        description: '',
        feeYuan: 0,
        feeFen: 0,
      });
      return;
    }
    const name = String(item.name || item.label || '').trim();
    if (!name) return;
    let id = String(item.id || name).trim() || nextGroupId(name);
    while (seen.has(id)) id = `${id}_${index}`;
    seen.add(id);
    const maxRaw = parseInt(item.maxParticipants ?? item.max_participants ?? item.quota, 10);
    const maxParticipants = Number.isFinite(maxRaw) && maxRaw >= 0 ? Math.min(88, maxRaw) : 0;
    // 活动报名已取消收费
    const feeFen = 0;
    normalized.push({
      id,
      name,
      maxParticipants,
      description: String(item.description || '').trim().slice(0, 80),
      feeYuan: 0,
      feeFen,
    });
  });
  if (!normalized.length) {
    return [{ id: 'default', name: '全员', maxParticipants: 0, description: '', feeYuan: 0, feeFen: 0 }];
  }
  return normalized.slice(0, 8);
}

function resolveGroupFromActivity(activity, groupId) {
  const groups = normalizeRegistrationGroups(activity?.registrationGroups || []);
  const gid = String(groupId || '').trim();
  if (gid) {
    const found = groups.find((g) => g.id === gid);
    if (found) return found;
  }
  return groups[0] || null;
}

function isActivityCreator(activity, member, phone) {
  const mid = member?.memberId ? String(member.memberId).trim() : '';
  const normalized = normalizePhone(phone);
  const creatorMid = String(activity.creatorMemberId || '').trim();
  if (mid && creatorMid && mid === creatorMid) return true;
  const creatorPhone = normalizePhone(activity.creatorPhone);
  if (/^1\d{10}$/.test(normalized) && creatorPhone && normalized === creatorPhone) return true;
  return false;
}

async function enrichAndSync(activity) {
  if (!activity) return null;
  return attachActivityImages(activity);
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
    let status = String(body.status || 'open').trim();
    if (status === 'published' || status === 'public') status = 'open';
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
  if (!partial || body.category !== undefined) {
    const category = String(body.category || DEFAULT_CATEGORY).trim() || DEFAULT_CATEGORY;
    patch.category = CATEGORIES.includes(category) ? category : DEFAULT_CATEGORY;
  }
  if (!partial || body.registrationGroups !== undefined || body.registration_groups !== undefined) {
    patch.registration_groups = normalizeRegistrationGroups(
      body.registrationGroups ?? body.registration_groups
    );
  }
  return { patch };
}

function resolveWhenFilter(when) {
  const key = String(when || 'all').trim().toLowerCase();
  if (!key || key === 'all') return {};
  const now = new Date();
  if (key === 'today') {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    return { overlapAfter: start.toISOString(), overlapBefore: end.toISOString() };
  }
  if (key === 'week') {
    const end = new Date(now.getTime() + 7 * 86400000);
    return { overlapAfter: now.toISOString(), overlapBefore: end.toISOString() };
  }
  if (key === 'weekend') {
    const day = now.getDay();
    const satStart = new Date(now);
    satStart.setHours(0, 0, 0, 0);
    if (day === 0) satStart.setDate(satStart.getDate() - 1);
    else if (day !== 6) satStart.setDate(satStart.getDate() + (6 - day));
    const monEnd = new Date(satStart);
    monEnd.setDate(monEnd.getDate() + 2);
    if (day >= 1 && day <= 5 && now.getTime() >= monEnd.getTime()) {
      satStart.setDate(satStart.getDate() + 7);
      monEnd.setDate(monEnd.getDate() + 7);
    }
    return { overlapAfter: satStart.toISOString(), overlapBefore: monEnd.toISOString() };
  }
  return {};
}

async function listPublicActivities(opts = {}, req) {
  const page = Math.max(1, parseInt(opts.page, 10) || 1);
  const pageSize = Math.min(50, Math.max(1, parseInt(opts.pageSize, 10) || 20));
  const whenRange = resolveWhenFilter(opts.when);
  const sort = String(opts.sort || 'soon').trim().toLowerCase() === 'latest' ? 'latest' : 'soon';
  const phase = String(opts.phase || 'upcoming').trim().toLowerCase();
  const statusFilter = phase === 'ongoing' ? 'ongoing' : 'upcoming';
  const result = await db.listSocialActivities({
    excludeDraftCancelled: true,
    excludeEnded: phase !== 'ongoing',
    status: statusFilter,
    category: opts.category || undefined,
    q: opts.q,
    overlapAfter: whenRange.overlapAfter,
    overlapBefore: whenRange.overlapBefore,
    sort,
    limit: pageSize,
    offset: (page - 1) * pageSize,
  });
  const phone = normalizePhone(opts.phone);
  const memberId = String(opts.memberId || opts.member_id || '').trim();
  let myRegistrationMap = new Map();
  if (memberId) {
    const regs = await db.listSocialActivityRegistrationsByMemberId(memberId);
    myRegistrationMap = new Map(regs.map((r) => [r.activityId, r]));
  } else if (/^1\d{10}$/.test(phone)) {
    const regs = await db.listSocialActivityRegistrationsByPhone(phone);
    myRegistrationMap = new Map(regs.map((r) => [r.activityId, r]));
  }
  const activities = [];
  for (const row of result.activities) {
    activities.push({
      ...(await enrichAndSync(row)),
      isFull: row.maxParticipants > 0 && row.registrationCount >= row.maxParticipants,
      myRegistration: myRegistrationMap.get(row.activityId) || null,
    });
  }
  return {
    activities,
    categories: CATEGORIES.slice(),
    total: result.total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(result.total / pageSize)),
  };
}

async function getPublicActivity(activityId, phone, memberId) {
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  if (activity.status !== 'open' && activity.status !== 'closed') {
    return { error: '活动不可查看', notFound: true };
  }
  const normalized = normalizePhone(phone);
  const mid = String(memberId || '').trim();
  let myRegistration = null;
  if (mid) {
    myRegistration = await db.getSocialActivityRegistrationByMemberId(activityId, mid);
  }
  if (!myRegistration && /^1\d{10}$/.test(normalized)) {
    myRegistration = await db.getSocialActivityRegistration(activityId, normalized);
  }
  if (
    myRegistration &&
    myRegistration.status !== 'registered' &&
    myRegistration.status !== 'pending_payment'
  ) {
    myRegistration = null;
  }
  const groupCounts = await db.countRegistrationsByGroup(activityId);
  const groups = normalizeRegistrationGroups(activity.registrationGroups).map((g) => ({
    ...g,
    registrationCount: groupCounts[g.id] || 0,
  }));
  return {
    activity: {
      ...(await enrichAndSync(activity)),
      registrationGroups: groups,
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
  const publishedEnriched = [];
  for (const row of published || []) {
    publishedEnriched.push(await enrichAndSync(row));
  }
  const memberId = member.memberId;
  const [peopleMet, matchesSuccess] = await Promise.all([
    db.countOtherParticipantsForMember(memberId).catch(() => 0),
    db.countMatchedTuesdayWeeks(memberId).catch(() => 0),
  ]);
  // 与「我的活动」列表口径一致：参与的活动 = 已报名且非自己发起
  const publishedIds = new Set(
    publishedEnriched.map((a) => a && a.activityId).filter(Boolean)
  );
  const eventsJoined = (joined || []).filter(
    (j) => j && !publishedIds.has(j.activityId)
  ).length;
  return {
    memberId,
    memberName: memberDisplayName(member),
    phone: normalized,
    published: publishedEnriched,
    joined,
    stats: { eventsJoined, peopleMet, matchesSuccess }
  };
}

async function createActivityByPhone(phone, body) {
  const resolved = await resolveMemberByPhone(phone);
  if (resolved.error) return resolved;
  const hosts = require('./social-activity-hosts');
  const access = await hosts.canCreateActivity({
    memberId: resolved.member.memberId,
    phone: resolved.phone,
  });
  if (!access.canCreate) {
    return { error: '暂无发起活动权限，请联系平台开通主理人资格', code: 'NOT_HOST' };
  }
  const validated = validateActivityPayload(body);
  if (validated.error) return validated;
  const { member, phone: normalized } = resolved;
  const activityId = String(body.activityId || body.activity_id || '').trim() || suggestActivityId();
  const existing = await db.getSocialActivity(activityId);
  if (existing) return { error: '活动 ID 已存在，请重试' };
  const activity = await db.insertSocialActivity({
    activity_id: activityId,
    ...validated.patch,
    category: validated.patch.category || DEFAULT_CATEGORY,
    registration_groups: validated.patch.registration_groups
      || normalizeRegistrationGroups(body.registrationGroups || body.registration_groups),
    status: validated.patch.status || 'open',
    creator_member_id: member.memberId,
    creator_name: validated.patch.creator_name || memberDisplayName(member),
    creator_phone: normalized,
    contact_info: validated.patch.contact_info || normalized,
  });
  return { activity: await enrichAndSync(activity) };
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

  const group = resolveGroupFromActivity(activity, body.groupId ?? body.group_id);
  if (!group) return { error: '请选择报名分组' };

  const groupCounts = await db.countRegistrationsByGroup(activityId);
  const groupCount = groupCounts[group.id] || 0;
  if (group.maxParticipants > 0 && groupCount >= group.maxParticipants) {
    return { error: `「${group.name}」名额已满` };
  }

  const { member, phone: normalized } = resolved;
  const existing = await db.getSocialActivityRegistration(activityId, normalized);
  if (existing?.status === 'registered' && existing.paymentStatus === 'paid') {
    return { error: '您已报名该活动', registration: existing, activity };
  }
  if (existing?.status === 'registered' && existing.feeFen <= 0) {
    return { error: '您已报名该活动', registration: existing, activity };
  }

  // 活动报名已取消收费：一律免费报名
  const feeFen = 0;
  const needPay = false;
  const registration = await db.upsertSocialActivityRegistration({
    activity_id: activityId,
    member_id: member.memberId,
    member_name: memberDisplayName(member),
    member_phone: normalized,
    note: String(body.note || '').trim(),
    group_id: group.id,
    group_name: group.name,
    fee_fen: feeFen,
    payment_status: 'none',
    status: 'registered',
  });
  const updated = await enrichAndSync(await db.getSocialActivity(activityId));
  return {
    registration,
    activity: updated,
    needPay,
    feeFen,
    feeYuan: fenToYuan(feeFen),
  };
}

async function cancelRegistrationByPhone(activityId, phone) {
  const normalized = normalizePhone(phone);
  if (!/^1\d{10}$/.test(normalized)) return { error: '请输入正确的 11 位手机号' };
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };

  const existing = await db.getSocialActivityRegistration(activityId, normalized);
  if (!existing || !['registered', 'pending_payment'].includes(existing.status)) {
    return { error: '您尚未报名该活动' };
  }
  if (activity.startAt && new Date(activity.startAt) < new Date() && existing.status === 'registered') {
    return { error: '活动已开始，无法取消报名' };
  }

  const socialActivityPay = require('./social-activity-pay');
  const payResult = await socialActivityPay.refundOrCloseOnCancel(activityId, existing);
  if (payResult.error) return payResult;

  let registration = await db.getSocialActivityRegistration(activityId, normalized);
  if (registration && ['registered', 'pending_payment'].includes(registration.status)) {
    registration = await db.cancelSocialActivityRegistration(activityId, normalized);
  }
  if (!registration) {
    registration = await db.getSocialActivityRegistration(activityId, normalized);
  }
  if (!registration) return { error: '取消报名失败' };

  const updated = await enrichAndSync(await db.getSocialActivity(activityId));
  return {
    registration,
    activity: updated,
    refund: payResult.refund || null,
  };
}

function resolveActivityPhase(activity) {
  if (!activity) return 'upcoming';
  const now = Date.now();
  const start = activity.startAt ? new Date(activity.startAt).getTime() : null;
  const end = activity.endAt ? new Date(activity.endAt).getTime() : null;
  if (end && !Number.isNaN(end) && now > end) return 'ended';
  if (start && !Number.isNaN(start) && now >= start) return 'ongoing';
  return 'upcoming';
}

async function confirmCheckInByPhone(activityId, phone, body = {}) {
  const resolved = await resolveMemberByPhone(phone);
  if (resolved.error) return resolved;
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  const phase = resolveActivityPhase(activity);
  if (phase === 'ended') return { error: '活动已结束，无法确认到场' };
  if (phase === 'upcoming') return { error: '活动尚未开始' };
  const { member, phone: normalized } = resolved;
  const memberId = String(body.memberId || body.member_id || member.memberId || '').trim();
  let existing = null;
  if (memberId) {
    existing = await db.getSocialActivityRegistrationByMemberId(activityId, memberId);
  }
  if (!existing) {
    existing = await db.getSocialActivityRegistration(activityId, normalized);
  }
  if (!existing || existing.status !== 'registered') {
    return { error: '您尚未报名该活动' };
  }
  if (existing.checkedInAt || existing.checkedIn) {
    return { ok: true, alreadyCheckedIn: true, registration: existing };
  }
  const registration = await db.confirmSocialActivityCheckIn(activityId, {
    memberId: memberId || member.memberId,
    memberPhone: normalized,
  });
  if (!registration) return { error: '确认到场失败' };
  const updated = await enrichAndSync(await db.getSocialActivity(activityId));
  return { ok: true, registration, activity: updated };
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
    category: validated.patch.category || DEFAULT_CATEGORY,
    registration_groups: validated.patch.registration_groups
      || normalizeRegistrationGroups(body.registrationGroups || body.registration_groups),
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

async function updateActivityByPhone(activityId, phone, body, memberId) {
  const resolved = await resolveMemberByPhone(phone);
  if (resolved.error) return resolved;
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  if (!isActivityCreator(activity, resolved.member, resolved.phone)) {
    return { error: '仅发起人可编辑该活动' };
  }
  const validated = validateActivityPayload(body, { partial: true });
  if (validated.error) return validated;
  if (!Object.keys(validated.patch).length) {
    return { activity: await enrichAndSync(activity) };
  }
  const updated = await db.updateSocialActivity(activityId, validated.patch);
  return { activity: await enrichAndSync(updated) };
}

async function reorderActivityImagesByPhone(activityId, phone, memberId, orderedIndices) {
  const resolved = await resolveMemberByPhone(phone);
  if (resolved.error) return resolved;
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  if (!isActivityCreator(activity, resolved.member, resolved.phone)) {
    return { error: '仅发起人可调整图片顺序' };
  }
  const raw = Array.isArray(orderedIndices)
    ? orderedIndices
    : Array.isArray(orderedIndices?.indices)
      ? orderedIndices.indices
      : [];
  const indices = raw
    .map((n) => parseInt(String(n), 10))
    .filter((n) => Number.isFinite(n) && n >= 1);
  if (!indices.length) return { error: '请提供图片顺序' };
  try {
    await db.reorderSocialActivityImages(activityId, indices);
  } catch (e) {
    return { error: e instanceof Error ? e.message : '图片顺序无效' };
  }
  await syncActivityCoverFromImages(activityId);
  const updated = await db.getSocialActivity(activityId);
  return { ok: true, activity: await enrichAndSync(updated) };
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
  updateActivityByPhone,
  reorderActivityImagesByPhone,
  registerByPhone,
  cancelRegistrationByPhone,
  confirmCheckInByPhone,
  listAdminActivities,
  getAdminActivity,
  createAdminActivity,
  updateAdminActivity,
  deleteAdminActivity,
  enrichAndSync,
};
