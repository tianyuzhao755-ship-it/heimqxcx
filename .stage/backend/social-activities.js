const db = require('./db');
const activityImages = require('./social-activity-images');
const socialActivityVoting = require('./social-activity-voting');
const {
  DEFAULT_CATEGORY,
  CATEGORIES,
  validateCategory,
  listCategoriesPayload,
} = require('./social-activity-categories');
const {
  enrichRegistrationGroups,
  normalizeRegistrationGroupsInput,
  parseStoredRegistrationGroups,
  resolveRegistrationGroup,
  stripLegacyRegistrationGroupsMarker,
} = require('./registration-groups');

const MANUAL_STATUSES = new Set(['draft', 'cancelled', 'pending_review']);
const TIME_STATUSES = new Set(['upcoming', 'ongoing', 'ended']);

const STATUS_LABELS = {
  draft: '草稿',
  cancelled: '已取消',
  pending_review: '待审核',
  upcoming: '即将开始',
  ongoing: '进行中',
  ended: '精彩回顾',
  open: '即将开始',
  closed: '精彩回顾',
};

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

function normalizeStoredStatus(raw) {
  const s = String(raw || '').trim();
  if (s === 'open') return 'upcoming';
  if (s === 'closed') return 'ended';
  if (s === 'published') return 'upcoming';
  return s;
}

function computeTimeStatus(startAt, endAt, now = new Date()) {
  const start = new Date(startAt);
  if (Number.isNaN(start.getTime())) return 'upcoming';
  const t = now.getTime();
  if (t < start.getTime()) return 'upcoming';
  if (endAt) {
    const end = new Date(endAt);
    if (!Number.isNaN(end.getTime()) && t >= end.getTime()) return 'ended';
  }
  return 'ongoing';
}

function resolveActivityState(activity, now = new Date()) {
  const stored = normalizeStoredStatus(activity.status);
  if (MANUAL_STATUSES.has(stored)) {
    return {
      status: stored,
      statusLabel: STATUS_LABELS[stored],
      phase: stored,
      canRegister: false,
    };
  }
  const timeStatus = computeTimeStatus(activity.startAt, activity.endAt, now);
  return {
    status: timeStatus,
    statusLabel: STATUS_LABELS[timeStatus],
    phase: timeStatus,
    canRegister: timeStatus === 'upcoming',
  };
}

async function syncActivityTimeStatus(activity) {
  if (!activity) return activity;
  const stored = normalizeStoredStatus(activity.status);
  if (MANUAL_STATUSES.has(stored)) return enrichActivity(activity);
  const timeStatus = computeTimeStatus(activity.startAt, activity.endAt);
  if (stored !== timeStatus && TIME_STATUSES.has(timeStatus)) {
    await db.updateSocialActivity(activity.activityId, { status: timeStatus });
    activity.status = timeStatus;
  }
  return enrichActivity(activity);
}

function enrichActivity(activity, req) {
  if (!activity) return null;
  const state = resolveActivityState(activity);
  const { coverUrl, imageUrls, imageItems } = activityImages.resolveGalleryMeta(activity.activityId);
  const isFull = activity.maxParticipants > 0
    && activity.registrationCount >= activity.maxParticipants;
  return {
    ...activity,
    status: state.status,
    statusLabel: state.statusLabel,
    phase: state.phase,
    canRegister: state.canRegister && !isFull,
    isFull,
    coverUrl,
    imageUrls,
    imageItems,
  };
}

async function enrichAndSync(activity, req) {
  const synced = await syncActivityTimeStatus(activity);
  if (!synced) return null;
  await db.ensureSocialRegistrationColumns();
  const groups = parseStoredRegistrationGroups(synced.registrationGroups, synced.description);
  const counts = await db.countRegistrationsByGroup(synced.activityId);
  const membersByGroup = await db.listRegistrationMembersByGroup(synced.activityId, 20);
  const previewMembersByGroup = {};
  Object.entries(membersByGroup).forEach(([gid, members]) => {
    previewMembersByGroup[gid] = members.map((m) => ({
      memberId: m.memberId,
      memberName: m.memberName,
      avatarColor: m.avatarColor,
      avatarUrl: m.avatarUrl,
      checkedIn: m.checkedIn,
    }));
  });
  const registrationGroups = enrichRegistrationGroups(
    groups,
    counts,
    synced.maxParticipants,
    synced.registrationCount,
    previewMembersByGroup
  );
  return {
    ...synced,
    registrationGroups,
    description: stripLegacyRegistrationGroupsMarker(synced.description),
  };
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
  return { member, phone: normalized, memberId: member.memberId };
}

async function resolveMemberById(memberId) {
  const id = String(memberId || '').trim();
  if (!id) {
    return { error: '请先登录会员账号' };
  }
  const member = await db.findMemberById(id);
  if (!member) {
    return { error: '未找到该会员，请先完成资料登记', notFound: true, memberId: id };
  }
  const profilePhone = normalizePhone(member?.profile?.phone || member?.phone || '');
  return {
    member,
    memberId: member.memberId,
    phone: /^1\d{10}$/.test(profilePhone) ? profilePhone : '',
  };
}

async function resolveMember(phone, memberId) {
  const id = String(memberId || '').trim();
  if (id) return resolveMemberById(id);
  return resolveMemberByPhone(phone);
}

function memberPhoneForRegistration(member, fallbackPhone) {
  const fromProfile = normalizePhone(member?.profile?.phone || member?.phone || '');
  if (/^1\d{10}$/.test(fromProfile)) return fromProfile;
  const fallback = normalizePhone(fallbackPhone);
  if (/^1\d{10}$/.test(fallback)) return fallback;
  return `mid:${String(member?.memberId || '').trim()}`;
}

function validateCategoryField(raw, opts = {}) {
  const keepLegacy = opts.keepLegacy || opts.partial;
  return validateCategory(raw, { keepLegacy });
}

function listCategories() {
  return listCategoriesPayload();
}

function resolvePublishStatus(body, partial, existing, { admin = false } = {}) {
  if (body.status === undefined && partial) return undefined;
  const raw = String(body.status || (partial ? existing?.status : 'upcoming') || 'upcoming').trim();
  if (raw === 'draft' || raw === 'cancelled') return raw;
  if (raw === 'published' || raw === 'open') {
    if (!admin) {
      if (!partial) return 'pending_review';
      if (existing && normalizeStoredStatus(existing.status) === 'pending_review') {
        return 'pending_review';
      }
    }
    const startAt = body.startAt ?? body.start_at ?? existing?.startAt;
    const endAt = body.endAt ?? body.end_at ?? existing?.endAt;
    return computeTimeStatus(startAt, endAt);
  }
  const normalized = normalizeStoredStatus(raw);
  if (MANUAL_STATUSES.has(normalized)) return normalized;
  if (TIME_STATUSES.has(normalized)) return normalized;
  return computeTimeStatus(
    body.startAt ?? body.start_at ?? existing?.startAt,
    body.endAt ?? body.end_at ?? existing?.endAt,
  );
}

function validateActivityPayload(body, { partial = false, existing = null, admin = false } = {}) {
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
  if (!partial || body.category !== undefined) {
    const cat = validateCategoryField(body.category, { keepLegacy: partial });
    if (cat?.error) return cat;
    patch.category = cat;
  }
  if (!partial || body.startAt !== undefined || body.start_at !== undefined) {
    const parsed = parseDate(body.startAt ?? body.start_at, '开始时间');
    if (parsed?.error) return parsed;
    if (!parsed) return { error: '请填写活动开始时间' };
    patch.start_at = parsed;
  }
  if (body.endAt !== undefined || body.end_at !== undefined) {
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
  const publishStatus = resolvePublishStatus(body, partial, existing, { admin });
  if (publishStatus !== undefined) {
    patch.status = publishStatus;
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
  if (
    !partial ||
    body.registrationGroups !== undefined ||
    body.registration_groups !== undefined
  ) {
    const normalized = normalizeRegistrationGroupsInput(
      body.registrationGroups ?? body.registration_groups
    );
    if (normalized.error) return normalized;
    patch.registration_groups = normalized;
  }
  if (
    !partial ||
    body.participationType !== undefined ||
    body.participation_type !== undefined
  ) {
    const explicitType = body.participationType ?? body.participation_type;
    patch.participation_type = explicitType
      ? socialActivityVoting.normalizeParticipationType(explicitType)
      : 'free';
  }
  if (
    body.voteConfig !== undefined ||
    body.vote_config !== undefined ||
    body.participationType !== undefined ||
    body.participation_type !== undefined
  ) {
    const type = patch.participation_type || 'voting';
    const config = socialActivityVoting.normalizeVoteConfig(
      body.voteConfig ?? body.vote_config ?? existing?.voteConfig ?? existing?.vote_config
    );
    if (type === 'voting') {
      if (!config.title) return { error: '请填写投票主题' };
      if (config.options.length < 2) return { error: '投票至少需要 2 个选项' };
    }
    patch.vote_config = config;
  }
  if (body.entryEnabled !== undefined || body.entry_enabled !== undefined) {
    patch.entry_enabled = !!(body.entryEnabled ?? body.entry_enabled);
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
  const sort = String(opts.sort || 'soon').trim().toLowerCase();
  const requested = String(opts.phase || 'ongoing').trim().toLowerCase();
  const phase = requested === 'history' || requested === 'ended' ? 'history' : requested;
  const isHistory = phase === 'history';
  const statusFilter = isHistory ? 'ended' : phase === 'ongoing' ? 'ongoing' : 'upcoming';
  const result = await db.listSocialActivities({
    excludeDraftCancelled: true,
    excludeEnded: !isHistory && phase !== 'ongoing',
    status: statusFilter,
    category: opts.category || undefined,
    q: opts.q,
    overlapAfter: isHistory ? undefined : whenRange.overlapAfter,
    overlapBefore: isHistory ? undefined : whenRange.overlapBefore,
    sort: isHistory ? 'ended' : sort === 'latest' ? 'latest' : 'soon',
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
    const enriched = await enrichAndSync(row, req);
    const withParticipation = await socialActivityVoting.attachParticipation(enriched);
    activities.push({
      ...withParticipation,
      myRegistration: myRegistrationMap.get(enriched.activityId) || null,
    });
  }
  return {
    activities,
    categories: CATEGORIES,
    phase: isHistory ? 'history' : phase,
    total: result.total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(result.total / pageSize)),
  };
}

function isActivityCreator(activity, member, phone) {
  const mid = String(member?.memberId || '').trim();
  const creatorMid = String(activity?.creatorMemberId || '').trim();
  if (mid && creatorMid && mid === creatorMid) return true;
  const storedCreator = String(activity?.creatorPhone || '').trim();
  if (storedCreator.startsWith('mid:') && storedCreator.slice(4) === mid) return true;
  const normalized = normalizePhone(phone);
  const creatorPhone = normalizePhone(activity?.creatorPhone);
  if (/^1\d{10}$/.test(normalized) && normalized === creatorPhone) return true;
  return false;
}

async function getPublicActivity(activityId, phone, req, memberId) {
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  const stored = normalizeStoredStatus(activity.status);
  if (stored === 'draft' || stored === 'cancelled') {
    return { error: '活动不可查看', notFound: true };
  }
  if (stored === 'pending_review') {
    const resolved = await resolveMember(phone, memberId);
    if (resolved.error || !isActivityCreator(activity, resolved.member, resolved.phone)) {
      return { error: '活动不可查看', notFound: true };
    }
  }
  const enriched = await enrichAndSync(activity, req);
  const id = String(memberId || '').trim();
  const normalized = normalizePhone(phone);
  let myRegistration = null;
  if (id) {
    myRegistration = await db.getSocialActivityRegistrationByMemberId(activityId, id);
  } else if (/^1\d{10}$/.test(normalized)) {
    myRegistration = await db.getSocialActivityRegistration(activityId, normalized);
  }
  if (myRegistration && !['registered', 'pending_payment'].includes(myRegistration.status)) {
    myRegistration = null;
  }
  const resolved = await resolveMember(phone, memberId);
  let participants = null;
  let canViewFullParticipants = false;
  if (!resolved.error) {
    const isCreator = isActivityCreator(activity, resolved.member, resolved.phone);
    const isRegistered = !!myRegistration;
    const isPendingPayment = myRegistration?.status === 'pending_payment';
    if (isCreator || isRegistered) {
      canViewFullParticipants = true;
      participants = await buildParticipantList(activityId, resolved, activity);
    }
  }
  const isCreator = !resolved.error
    ? isActivityCreator(activity, resolved.member, resolved.phone)
    : false;
  const joinedOrOwner =
    !resolved.error &&
    (isActivityCreator(activity, resolved.member, resolved.phone) || !!myRegistration);
  const contactInfo = joinedOrOwner ? activity.contactInfo || '' : '';
  const withParticipation = await socialActivityVoting.attachParticipation(enriched);
  const viewer = resolved.error ? null : { memberId: resolved.memberId };
  const live = await socialActivityVoting.getVoteState(activity, viewer);
  const entryCode = isCreator ? await socialActivityVoting.getEntryCode(activityId) : '';
  return {
    activity: {
      ...withParticipation,
      myRegistration,
      contactInfo,
      contactHidden: !joinedOrOwner && !!activity.contactInfo,
      canViewFullParticipants,
      canViewParticipantPhones: isCreator,
      canViewCheckInStatus: isCreator,
      entryCode,
      hasEntered: live.hasEntered,
      vote: live,
    },
    ...(participants ? { participants } : {}),
  };
}

function enrichJoinedRow(row, req) {
  const state = resolveActivityState({
    status: row.activityStatus,
    startAt: row.activityStartAt,
    endAt: row.activityEndAt,
  });
  const { coverUrl, imageUrls, imageItems } = activityImages.resolveGalleryMeta(row.activityId);
  return {
    ...row,
    phase: state.phase,
    status: row.status || 'registered',
    activityStatus: state.status,
    statusLabel: state.statusLabel,
    canCancel: state.phase === 'upcoming' && row.status === 'registered',
    coverUrl,
    imageUrls,
    imageItems,
    checkedIn: !!row.checkedInAt,
  };
}

function computeMemberActivityStats(joined) {
  const rows = joined || [];
  const eventsJoined = rows.filter((j) => j.status === 'registered').length;
  const peopleMet = rows.reduce((sum, item) => sum + (item.registrationCount || 0), 0);
  return { eventsJoined, peopleMet };
}

async function getMemberOverview(phone, req, memberId) {
  const resolved = await resolveMember(phone, memberId);
  if (resolved.error) return resolved;
  const { member, phone: normalized, memberId: mid } = resolved;
  const [publishedRows, joinedRows] = await Promise.all([
    mid
      ? db.listSocialActivitiesByCreatorMemberId(mid)
      : db.listSocialActivitiesByCreatorPhone(normalized),
    mid
      ? db.listSocialActivityRegistrationsByMemberId(mid)
      : db.listSocialActivityRegistrationsByPhone(normalized),
  ]);
  const published = [];
  for (const row of publishedRows) {
    published.push(await enrichAndSync(row, req));
  }
  const joined = joinedRows.map((row) => enrichJoinedRow(row, req));
  const stats = computeMemberActivityStats(joined);
  const socialActivityHost = require('./social-activity-host');
  const capability = await socialActivityHost.getHostCapability(normalized, member.memberId);
  return {
    memberId: member.memberId,
    memberName: memberDisplayName(member),
    phone: normalized,
    published,
    joined,
    stats,
    categories: CATEGORIES,
    canCreate: !!capability.canCreate,
    isHost: !!capability.isHost,
    hostTag: capability.hostTag || '',
    hostStatus: capability.hostStatus || 'none',
  };
}

async function createActivityByPhone(phone, body, req, memberId) {
  const resolved = await resolveMember(phone, memberId || body?.memberId || body?.member_id);
  if (resolved.error) return resolved;
  const validated = validateActivityPayload(body);
  if (validated.error) return validated;
  const { member, phone: normalized } = resolved;
  const socialActivityHost = require('./social-activity-host');
  const hostGate = await socialActivityHost.assertCanCreateActivity(member, normalized);
  if (hostGate.error) return hostGate;
  const activityId = String(body.activityId || body.activity_id || '').trim() || suggestActivityId();
  const existing = await db.getSocialActivity(activityId);
  if (existing) return { error: '活动 ID 已存在，请重试' };
  const regPhone = memberPhoneForRegistration(member, normalized);
  const publishStatus = validated.patch.status;
  const activity = await db.insertSocialActivity({
    activity_id: activityId,
    ...validated.patch,
    status:
      publishStatus === 'draft' || publishStatus === 'cancelled'
        ? publishStatus
        : 'pending_review',
    creator_member_id: member.memberId,
    creator_name: validated.patch.creator_name || memberDisplayName(member),
    creator_phone: /^1\d{10}$/.test(normalized) ? normalized : regPhone,
    contact_info: validated.patch.contact_info || (/^1\d{10}$/.test(normalized) ? normalized : regPhone),
  });
  return { activity: await enrichAndSync(activity, req) };
}

async function registerByPhone(activityId, phone, body = {}, req, memberId) {
  const resolved = await resolveMember(phone, memberId || body?.memberId || body?.member_id);
  if (resolved.error) return resolved;
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  const enriched = await enrichAndSync(activity, req);
  if (!enriched.canRegister) {
    if (enriched.status === 'pending_review') return { error: '活动审核中，暂不可报名' };
    if (enriched.phase === 'ongoing') return { error: '活动已开始，无法报名' };
    if (enriched.phase === 'ended') return { error: '活动已结束，无法报名' };
    if (enriched.status === 'cancelled') return { error: '活动已取消，无法报名' };
    if (enriched.isFull) return { error: '活动名额已满' };
    return { error: '当前不可报名' };
  }
  const { member, phone: normalized } = resolved;
  const groups = parseStoredRegistrationGroups(activity.registrationGroups, activity.description);
  const selected = resolveRegistrationGroup(
    groups,
    body.groupId ?? body.group_id ?? body.registrationGroupId
  );
  if (!selected) {
    return { error: groups.length > 1 ? '请选择报名分组' : '报名分组无效' };
  }
  const counts = await db.countRegistrationsByGroup(activityId);
  const groupCount = counts[selected.id] || 0;
  if (selected.maxParticipants > 0 && groupCount >= selected.maxParticipants) {
    return { error: `「${selected.name}」名额已满` };
  }
  // 活动报名已取消收费：一律免费报名
  const feeYuan = 0;
  const feeFen = 0;
  const needPay = false;
  const paymentStatus = 'none';
  const regStatus = 'registered';
  const registration = await db.upsertSocialActivityRegistration({
    activity_id: activityId,
    member_id: member.memberId,
    member_name: memberDisplayName(member),
    member_phone: memberPhoneForRegistration(member, normalized),
    note: String(body.note || '').trim(),
    group_id: selected.id,
    group_name: selected.name,
    fee_fen: feeFen,
    payment_status: paymentStatus,
    status: regStatus,
  });
  const updated = await enrichAndSync(await db.getSocialActivity(activityId), req);
  return {
    registration,
    activity: updated,
    needPay,
    paymentRequired: needPay,
    feeFen,
    feeYuan,
    paymentHint: needPay
      ? `请支付 ¥${feeYuan.toFixed(feeYuan % 1 === 0 ? 0 : 2)} 完成报名`
      : null,
  };
}

async function cancelRegistrationByPhone(activityId, phone, req, memberId) {
  const resolved = await resolveMember(phone, memberId);
  if (resolved.error) return resolved;
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  const enriched = await enrichAndSync(activity, req);
  if (enriched.phase !== 'upcoming') {
    return { error: '活动已开始或已结束，无法取消报名' };
  }
  let existing = null;
  const mid = String(memberId || resolved.member?.memberId || '').trim();
  if (mid && typeof db.getSocialActivityRegistrationByMemberId === 'function') {
    existing = await db.getSocialActivityRegistrationByMemberId(activityId, mid);
  }
  if (!existing) {
    existing = await db.getSocialActivityRegistration(activityId, resolved.phone);
  }
  if (!existing || !['registered', 'pending_payment'].includes(existing.status)) {
    return { error: '您尚未报名该活动' };
  }

  let refundInfo = null;
  try {
    const socialActivityPay = require('./social-activity-pay');
    const payResult = await socialActivityPay.refundOrCloseOnCancel(activityId, existing);
    if (payResult.error) return payResult;
    refundInfo = payResult.refund || null;
  } catch (e) {
    console.warn('[social-pay] cancel refund:', e.message);
  }

  let registration = null;
  if (mid) {
    registration = await db.cancelSocialActivityRegistrationByMemberId(activityId, mid);
  }
  if (!registration) {
    registration = await db.cancelSocialActivityRegistration(activityId, resolved.phone);
  }
  if (!registration) return { error: '您尚未报名该活动' };
  const updated = await enrichAndSync(await db.getSocialActivity(activityId), req);
  return { registration, activity: updated, refund: refundInfo };
}

async function assertActivityCreator(activity, resolved) {
  if (isActivityCreator(activity, resolved.member, resolved.phone)) {
    return { ok: true };
  }
  return { error: '仅活动发起人可操作' };
}

function avatarMetaFromMember(member) {
  if (!member) return {};
  const profile = member.profile || {};
  const meta = member.meta || {};
  const avatarColor = profile.themeColor || profile.customColor || meta.themeColor || null;
  const avatarUrl = profile.avatarUrl ? String(profile.avatarUrl) : null;
  return { avatarColor, avatarUrl };
}

async function buildParticipantList(activityId, viewerResolved, activity) {
  const rows = await db.listSocialActivityRegistrations(activityId, { status: 'registered' });
  const viewerMid = String(viewerResolved.memberId || viewerResolved.member?.memberId || '').trim();
  const viewerPhone = normalizePhone(viewerResolved.phone);
  const isCreator = activity
    ? isActivityCreator(activity, viewerResolved.member, viewerResolved.phone)
    : false;
  // 一次批量取会员：原实现按参与者逐条 SELECT * members（50 人=50 次往返/225KB）
  const memberIds = [...new Set(rows.map((r) => r.memberId).filter(Boolean))];
  const memberMap = memberIds.length ? await db.findMembersByIds(memberIds) : new Map();
  const participants = [];
  for (const row of rows) {
    const meta = avatarMetaFromMember(memberMap.get(row.memberId));
    const rowPhone = normalizePhone(row.memberPhone);
    participants.push({
      memberId: row.memberId || null,
      memberName: row.memberName || '',
      memberPhone: isCreator ? (row.memberPhone || '') : '',
      groupId: row.groupId || '',
      groupName: row.groupName || '',
      note: row.note || '',
      registeredAt: row.registeredAt,
      checkedIn: isCreator ? !!row.checkedIn : false,
      checkedInAt: isCreator ? (row.checkedInAt || null) : null,
      isSelf: (viewerMid && row.memberId === viewerMid)
        || (viewerPhone && rowPhone && viewerPhone === rowPhone),
      avatarColor: meta.avatarColor || null,
      avatarUrl: meta.avatarUrl || null,
    });
  }
  return participants;
}

async function canViewParticipants(activity, activityId, resolved) {
  if (resolved.error) return false;
  if (isActivityCreator(activity, resolved.member, resolved.phone)) return true;
  const mid = String(resolved.memberId || resolved.member?.memberId || '').trim();
  if (mid) {
    const reg = await db.getSocialActivityRegistrationByMemberId(activityId, mid);
    if (reg?.status === 'registered') return true;
  }
  const phone = normalizePhone(resolved.phone);
  if (/^1\d{10}$/.test(phone)) {
    const reg = await db.getSocialActivityRegistration(activityId, phone);
    if (reg?.status === 'registered') return true;
  }
  return false;
}

async function getActivityParticipants(activityId, phone, req, memberId) {
  const resolved = await resolveMember(phone, memberId);
  if (resolved.error) return resolved;
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  const stored = normalizeStoredStatus(activity.status);
  if (stored === 'draft' || stored === 'cancelled') {
    return { error: '活动不可查看', notFound: true };
  }
  if (!(await canViewParticipants(activity, activityId, resolved))) {
    return { error: '无权查看报名人员' };
  }
  const isCreator = isActivityCreator(activity, resolved.member, resolved.phone);
  const participants = await buildParticipantList(activityId, resolved, activity);
  return {
    participants,
    total: participants.length,
    canViewParticipantPhones: isCreator,
    canViewCheckInStatus: isCreator,
  };
}

async function confirmCheckInByPhone(activityId, phone, req, memberId) {
  const resolved = await resolveMember(phone, memberId);
  if (resolved.error) return resolved;
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  const enriched = await enrichAndSync(activity, req);
  if (enriched.phase !== 'ongoing') {
    return { error: '活动未开始或已结束，无法确认到场' };
  }
  const mid = String(resolved.memberId || resolved.member?.memberId || '').trim();
  const regPhone = memberPhoneForRegistration(resolved.member, resolved.phone);
  const registration = await db.confirmSocialActivityCheckIn(activityId, {
    memberId: mid,
    memberPhone: regPhone,
  });
  if (!registration) return { error: '您尚未报名该活动' };
  return { registration, activity: enriched };
}

async function revokeActivityByPhone(activityId, phone, req, memberId) {
  const resolved = await resolveMember(phone, memberId);
  if (resolved.error) return resolved;
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  const auth = await assertActivityCreator(activity, resolved);
  if (auth.error) return auth;
  const enriched = await enrichAndSync(activity, req);
  if (enriched.phase !== 'upcoming') {
    return { error: '活动已开始或已结束，无法取消' };
  }
  const updated = await db.updateSocialActivity(activityId, { status: 'cancelled' });
  return { activity: await enrichAndSync(updated, req) };
}

async function updateActivityByPhone(activityId, phone, body, req, memberId) {
  const resolved = await resolveMember(phone, memberId || body?.memberId || body?.member_id);
  if (resolved.error) return resolved;
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  const auth = await assertActivityCreator(activity, resolved);
  if (auth.error) return auth;
  const validated = validateActivityPayload(body, { partial: true, existing: activity });
  if (validated.error) return validated;
  if (!Object.keys(validated.patch).length) {
    return { activity: await enrichAndSync(activity, req) };
  }
  const updated = await db.updateSocialActivity(activityId, validated.patch);
  return { activity: await enrichAndSync(updated, req) };
}

async function uploadCoverByPhone(activityId, phone, file, req, memberId) {
  const resolved = await resolveMember(phone, memberId);
  if (resolved.error) return resolved;
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  const auth = await assertActivityCreator(activity, resolved);
  if (auth.error) return auth;
  const saved = await activityImages.saveCover(activityId, file);
  if (saved.error) return saved;
  await db.updateSocialActivity(activityId, {
    cover_image: saved.coverImage,
    cover_mime: saved.coverMime,
  });
  const updated = await enrichAndSync(await db.getSocialActivity(activityId), req);
  return { activity: updated, index: saved.index || 1 };
}

async function uploadGalleryImageByPhone(activityId, phone, file, req, memberId) {
  const resolved = await resolveMember(phone, memberId);
  if (resolved.error) return resolved;
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  const auth = await assertActivityCreator(activity, resolved);
  if (auth.error) return auth;
  const saved = await activityImages.saveGalleryImage(activityId, file);
  if (saved.error) return saved;
  if (saved.coverPatch) {
    await db.updateSocialActivity(activityId, {
      cover_image: saved.coverPatch.coverImage,
      cover_mime: saved.coverPatch.coverMime,
    });
  }
  const updated = await enrichAndSync(await db.getSocialActivity(activityId), req);
  return {
    activity: updated,
    index: saved.index,
    imageUrl: saved.imageUrl,
  };
}

async function deleteGalleryImageByPhone(activityId, imageIndex, phone, req, memberId) {
  const resolved = await resolveMember(phone, memberId);
  if (resolved.error) return resolved;
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  const auth = await assertActivityCreator(activity, resolved);
  if (auth.error) return auth;
  const removed = activityImages.deleteGalleryImage(activityId, imageIndex);
  if (removed.error) return removed;
  const nextCover = activityImages.listGalleryFiles(activityId)[0];
  if (nextCover) {
    await db.updateSocialActivity(activityId, {
      cover_image: `cover${nextCover.ext}`,
      cover_mime: nextCover.mime,
    });
  } else {
    await db.updateSocialActivity(activityId, {
      cover_image: null,
      cover_mime: null,
    });
  }
  const updated = await enrichAndSync(await db.getSocialActivity(activityId), req);
  return { activity: updated, index: removed.index };
}

async function reorderGalleryImagesByPhone(activityId, phone, indices, req, memberId) {
  const resolved = await resolveMember(phone, memberId);
  if (resolved.error) return resolved;
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  const auth = await assertActivityCreator(activity, resolved);
  if (auth.error) return auth;
  const reordered = activityImages.reorderGalleryImages(activityId, indices);
  if (reordered.error) return reordered;
  if (reordered.coverPatch) {
    await db.updateSocialActivity(activityId, {
      cover_image: reordered.coverPatch.coverImage,
      cover_mime: reordered.coverPatch.coverMime,
    });
  }
  const updated = await enrichAndSync(await db.getSocialActivity(activityId), req);
  return { activity: updated, indices: reordered.indices };
}

async function uploadCoverAdmin(activityId, file, req) {
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  const saved = await activityImages.saveCover(activityId, file);
  if (saved.error) return saved;
  await db.updateSocialActivity(activityId, {
    cover_image: saved.coverImage,
    cover_mime: saved.coverMime,
  });
  const updated = await enrichAndSync(await db.getSocialActivity(activityId), req);
  return { activity: updated };
}

async function uploadGalleryImageAdmin(activityId, file, req) {
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  const saved = await activityImages.saveGalleryImage(activityId, file);
  if (saved.error) return saved;
  if (saved.coverPatch) {
    await db.updateSocialActivity(activityId, {
      cover_image: saved.coverPatch.coverImage,
      cover_mime: saved.coverPatch.coverMime,
    });
  }
  const updated = await enrichAndSync(await db.getSocialActivity(activityId), req);
  return {
    activity: updated,
    index: saved.index,
    imageUrl: saved.imageUrl,
  };
}

async function deleteGalleryImageAdmin(activityId, imageIndex, req) {
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  const removed = activityImages.deleteGalleryImage(activityId, imageIndex);
  if (removed.error) return removed;
  const nextCover = activityImages.listGalleryFiles(activityId)[0];
  if (nextCover) {
    await db.updateSocialActivity(activityId, {
      cover_image: `cover${nextCover.ext}`,
      cover_mime: nextCover.mime,
    });
  } else {
    await db.updateSocialActivity(activityId, {
      cover_image: null,
      cover_mime: null,
    });
  }
  const updated = await enrichAndSync(await db.getSocialActivity(activityId), req);
  return { activity: updated, index: removed.index };
}

async function reorderGalleryImagesAdmin(activityId, indices, req) {
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  const reordered = activityImages.reorderGalleryImages(activityId, indices);
  if (reordered.error) return reordered;
  if (reordered.coverPatch) {
    await db.updateSocialActivity(activityId, {
      cover_image: reordered.coverPatch.coverImage,
      cover_mime: reordered.coverPatch.coverMime,
    });
  }
  const updated = await enrichAndSync(await db.getSocialActivity(activityId), req);
  return { activity: updated, indices: reordered.indices };
}

async function setGalleryCoverAdmin(activityId, imageIndex, req) {
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  const slot = parseInt(imageIndex, 10);
  if (!Number.isFinite(slot) || slot < 1) return { error: '图片序号无效' };
  const current = activityImages.listGalleryFiles(activityId).map((item) => item.index);
  if (!current.length) return { error: '暂无图片' };
  if (!current.includes(slot)) return { error: '图片不存在', notFound: true };
  if (current[0] === slot) {
    return { activity: await enrichAndSync(activity, req), indices: current };
  }
  const rest = current.filter((n) => n !== slot);
  return reorderGalleryImagesAdmin(activityId, [slot, ...rest], req);
}

async function listAdminActivities(opts = {}, req) {
  const page = Math.max(1, parseInt(opts.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(opts.pageSize, 10) || 20));
  const whenRange = resolveWhenFilter(opts.when);
  const sort = String(opts.sort || 'latest').trim().toLowerCase() === 'latest' ? 'latest' : 'soon';
  const result = await db.listSocialActivities({
    status: opts.status || undefined,
    category: opts.category || undefined,
    q: opts.q,
    overlapAfter: whenRange.overlapAfter,
    overlapBefore: whenRange.overlapBefore,
    sort,
    excludePendingReview: true,
    limit: pageSize,
    offset: (page - 1) * pageSize,
  });
  const activities = [];
  for (const row of result.activities) {
    activities.push(await socialActivityVoting.attachAdminParticipation(await enrichAndSync(row, req)));
  }
  return {
    activities,
    categories: CATEGORIES,
    total: result.total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(result.total / pageSize)),
  };
}

async function getAdminActivity(activityId, req) {
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  const registrations = (await db.listSocialActivityRegistrations(activityId))
    .filter((r) => r.status === 'registered' || r.status === 'pending_payment');
  return {
    activity: await socialActivityVoting.attachAdminParticipation(await enrichAndSync(activity, req)),
    registrations,
    categories: CATEGORIES,
  };
}

async function listPendingReviewActivities(opts = {}, req) {
  const page = Math.max(1, parseInt(opts.page, 10) || 1);
  const pageSize = Math.min(50, Math.max(1, parseInt(opts.pageSize, 10) || 20));
  const result = await db.listSocialActivities({
    status: 'pending_review',
    q: opts.q || undefined,
    sort: 'latest',
    limit: pageSize,
    offset: (page - 1) * pageSize,
  });
  const activities = [];
  for (const row of result.activities) {
    activities.push(await enrichAndSync(row, req));
  }
  return {
    activities,
    total: result.total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(result.total / pageSize)),
  };
}

async function approveActivityReview(activityId, req) {
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  if (normalizeStoredStatus(activity.status) !== 'pending_review') {
    return { error: '活动不在待审核状态' };
  }
  const status = computeTimeStatus(activity.startAt, activity.endAt);
  const updated = await db.updateSocialActivity(activityId, { status });
  return { activity: await enrichAndSync(updated, req) };
}

async function rejectActivityReview(activityId, req) {
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  if (normalizeStoredStatus(activity.status) !== 'pending_review') {
    return { error: '活动不在待审核状态' };
  }
  const updated = await db.updateSocialActivity(activityId, { status: 'cancelled' });
  return { activity: await enrichAndSync(updated, req) };
}

async function createAdminActivity(body, req) {
  const validated = validateActivityPayload(body, { admin: true });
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
    status: validated.patch.status || computeTimeStatus(validated.patch.start_at, validated.patch.end_at),
    creator_member_id: creatorMemberId,
    creator_name: creatorName,
    creator_phone: creatorPhone,
  });
  await socialActivityVoting.ensureEntryCode(activityId);
  return {
    activity: await socialActivityVoting.attachAdminParticipation(
      await enrichAndSync(activity, req)
    ),
  };
}

async function updateAdminActivity(activityId, body, req) {
  const existing = await db.getSocialActivity(activityId);
  if (!existing) return { error: '活动不存在', notFound: true };
  const validated = validateActivityPayload(body, { partial: true, existing, admin: true });
  if (validated.error) return validated;
  if (!Object.keys(validated.patch).length) {
    return {
      activity: await socialActivityVoting.attachAdminParticipation(
        await enrichAndSync(existing, req)
      ),
    };
  }
  const activity = await db.updateSocialActivity(activityId, validated.patch);
  await socialActivityVoting.ensureEntryCode(activityId);
  return {
    activity: await socialActivityVoting.attachAdminParticipation(
      await enrichAndSync(activity, req)
    ),
  };
}

async function deleteAdminActivity(activityId) {
  const existing = await db.getSocialActivity(activityId);
  if (!existing) return { error: '活动不存在', notFound: true };
  activityImages.deleteCover(activityId);
  await db.deleteSocialActivity(activityId);
  return { ok: true };
}

async function adminConfirmCheckIn(activityId, memberPhone, memberId) {
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  const phone = normalizePhone(memberPhone);
  const mid = String(memberId || '').trim();
  let registration = null;
  if (mid) {
    registration = await db.confirmSocialActivityCheckIn(activityId, {
      memberId: mid,
      memberPhone: phone,
    });
  } else if (/^1\d{10}$/.test(phone)) {
    const member = await db.findMemberByPhone(phone);
    registration = await db.confirmSocialActivityCheckIn(activityId, {
      memberId: member?.memberId || '',
      memberPhone: phone,
    });
  } else {
    return { error: '请提供有效手机号' };
  }
  if (!registration) return { error: '未找到报名记录' };
  return { ok: true, registration };
}

async function markRegistrationPaidAdmin(activityId, registrationId, body = {}) {
  const row = await db.markSocialRegistrationPaid(
    activityId,
    registrationId,
    body.note || body.paymentNote || body.payment_note || ''
  );
  if (!row) return { error: '报名记录不存在或无需确认', notFound: true };
  return { ok: true, registration: row };
}

async function getAdminActivityStats() {
  const [totalRow, pendingRow, todayRow, regRow, visibleRow, participantRow] = await Promise.all([
    db.query(`SELECT COUNT(*)::int AS total FROM social_activities`),
    db.query(`SELECT COUNT(*)::int AS total FROM social_activities WHERE status = 'pending_review'`),
    db.query(
      `SELECT COUNT(*)::int AS total FROM social_activities
       WHERE start_at >= date_trunc('day', NOW()) AND start_at < date_trunc('day', NOW()) + interval '1 day'`
    ),
    db.query(
      `SELECT COUNT(*)::int AS total FROM social_activity_registrations WHERE status IN ('registered', 'pending_payment')`
    ),
    db.query(
      `SELECT COUNT(*)::int AS total FROM social_activities a
       WHERE a.status NOT IN ('draft', 'cancelled', 'pending_review')
       AND (a.end_at IS NULL OR a.end_at > NOW())`
    ),
    db.query(`SELECT COUNT(*)::int AS total FROM social_activity_participants`),
  ]);
  return {
    totalActivities: totalRow.rows[0]?.total || 0,
    pendingReview: pendingRow.rows[0]?.total || 0,
    todayActivities: todayRow.rows[0]?.total || 0,
    totalRegistrations: regRow.rows[0]?.total || 0,
    totalParticipants: participantRow.rows[0]?.total || 0,
    publicVisibleCount: visibleRow.rows[0]?.total || 0,
  };
}

module.exports = {
  CATEGORIES,
  DEFAULT_CATEGORY,
  STATUS_LABELS,
  listCategories,
  listPublicActivities,
  getPublicActivity,
  getMemberOverview,
  createActivityByPhone,
  updateActivityByPhone,
  registerByPhone,
  cancelRegistrationByPhone,
  markRegistrationPaidAdmin,
  getActivityParticipants,
  confirmCheckInByPhone,
  revokeActivityByPhone,
  uploadCoverByPhone,
  uploadGalleryImageByPhone,
  deleteGalleryImageByPhone,
  reorderGalleryImagesByPhone,
  uploadCoverAdmin,
  uploadGalleryImageAdmin,
  deleteGalleryImageAdmin,
  reorderGalleryImagesAdmin,
  setGalleryCoverAdmin,
  listAdminActivities,
  getAdminActivity,
  createAdminActivity,
  updateAdminActivity,
  deleteAdminActivity,
  listPendingReviewActivities,
  approveActivityReview,
  rejectActivityReview,
  getAdminActivityStats,
  adminConfirmCheckIn,
  enrichAndSync,
};
