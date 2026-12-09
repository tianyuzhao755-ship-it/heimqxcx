const db = require('./db');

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

function isActivityCreator(activity, member, phone) {
  const mid = String(member?.memberId || '').trim();
  const creatorMid = String(activity?.creatorMemberId || '').trim();
  if (mid && creatorMid && mid === creatorMid) return true;
  const normalized = normalizePhone(phone);
  const creatorPhone = normalizePhone(activity?.creatorPhone);
  if (/^1\d{10}$/.test(normalized) && normalized === creatorPhone) return true;
  return false;
}

async function resolveViewerMember(viewerPhone, viewerMemberId) {
  const id = String(viewerMemberId || '').trim();
  if (id) {
    const member = await db.findMemberById(id);
    if (member) {
      return {
        member,
        phone: normalizePhone(member.profile?.phone) || normalizePhone(viewerPhone),
      };
    }
  }
  const phone = normalizePhone(viewerPhone);
  if (/^1\d{10}$/.test(phone)) {
    const member = await db.findMemberByPhone(phone);
    return { member, phone };
  }
  return { member: null, phone: '' };
}

async function resolveContactPermission(activityId, viewerPhone, viewerMemberId, targetMemberId) {
  const actId = String(activityId || '').trim();
  const targetId = String(targetMemberId || '').trim();
  if (!actId || !targetId) return { canViewPhone: false, contactPhone: '' };

  const activity = await db.getSocialActivity(actId);
  if (!activity) return { canViewPhone: false, contactPhone: '' };

  const viewer = await resolveViewerMember(viewerPhone, viewerMemberId);
  if (!isActivityCreator(activity, viewer.member, viewer.phone || viewerPhone)) {
    return { canViewPhone: false, contactPhone: '' };
  }

  const reg = await db.getSocialActivityRegistrationByMemberId(actId, targetId);
  if (!reg || reg.status !== 'registered') return { canViewPhone: false, contactPhone: '' };

  const contactPhone = normalizePhone(reg.memberPhone);
  if (!/^1\d{10}$/.test(contactPhone)) return { canViewPhone: false, contactPhone: '' };
  return { canViewPhone: true, contactPhone };
}

function memberAvatarUrl(member) {
  const profile = member?.profile || {};
  const raw = String(profile.avatarUrl || '').trim();
  if (!raw) return '';
  return raw.startsWith('/') ? raw : raw;
}

async function getHostActivityStats(memberId, phone) {
  const id = String(memberId || '').trim();
  const ph = String(phone || '').trim();
  let activities = [];
  if (id && typeof db.listSocialActivitiesByCreatorMemberId === 'function') {
    activities = await db.listSocialActivitiesByCreatorMemberId(id);
  } else if (ph) {
    activities = await db.listSocialActivitiesByCreatorPhone(ph);
  }
  const publicActivities = (activities || []).filter((a) => {
    const s = String(a.status || '');
    return s !== 'draft' && s !== 'cancelled' && s !== 'pending_review';
  });
  const totalParticipants = publicActivities.reduce(
    (sum, a) => sum + (a.registrationCount || 0),
    0
  );
  return {
    activityCount: publicActivities.length,
    totalParticipants,
    activities: publicActivities,
  };
}

async function enrichActivities(rows, req) {
  const out = [];
  for (const row of rows || []) {
    try {
      const sa = require('./social-activities');
      if (typeof sa.enrichAndSync === 'function') {
        const enriched = await sa.enrichAndSync(row, req);
        if (enriched) out.push(enriched);
        continue;
      }
    } catch {
      /* fall through */
    }
    out.push(row);
  }
  return out;
}

async function findRosterHost(memberId, phone) {
  const id = String(memberId || '').trim();
  if (id && typeof db.getSocialActivityHostByMemberId === 'function') {
    const byId = await db.getSocialActivityHostByMemberId(id);
    if (byId) return byId;
  }
  const ph = normalizePhone(phone);
  if (/^1\d{10}$/.test(ph) && typeof db.getSocialActivityHostByPhone === 'function') {
    return db.getSocialActivityHostByPhone(ph);
  }
  return null;
}

function hostTagFrom(activityCount, rosterActive) {
  if (activityCount >= 5) return '资深主理人';
  if (activityCount >= 1 || rosterActive) return '活动主理人';
  return '煤球会员';
}

/**
 * Mini-program / member: whether current user can发起活动.
 */
async function getHostCapability(phone, memberId) {
  const id = String(memberId || '').trim();
  let member = id ? await db.findMemberById(id) : null;
  const normalized = normalizePhone(phone);
  if (!member && /^1\d{10}$/.test(normalized)) {
    member = await db.findMemberByPhone(normalized);
  }
  if (!member) {
    return {
      error: '请先完成会员登记',
      notFound: true,
      canCreate: false,
      isHost: false,
    };
  }
  const hostPhone = normalizePhone(member.profile?.phone) || normalized;
  const roster = await findRosterHost(member.memberId, hostPhone);
  const active = roster && roster.status === 'active';
  const stats = await getHostActivityStats(member.memberId, hostPhone);
  return {
    canCreate: !!active,
    isHost: !!active,
    hostStatus: roster ? roster.status : 'none',
    hostTag: hostTagFrom(stats.activityCount, active),
    memberId: member.memberId,
    name: memberDisplayName(member),
    phone: hostPhone,
    activityCount: stats.activityCount,
    totalParticipants: stats.totalParticipants,
    note: active ? '已开通主理人，可在小程序发起活动' : '尚未开通主理人权限，请联系工作人员申请',
  };
}

async function assertCanCreateActivity(member, phone) {
  const capability = await getHostCapability(phone, member?.memberId);
  if (capability.error) return capability;
  if (!capability.canCreate) {
    return { error: '尚未开通主理人权限，请联系工作人员申请后再发起活动' };
  }
  return { ok: true, capability };
}

async function getHostProfile(hostMemberId, hostPhone, req, viewerContext = {}) {
  const memberId = String(hostMemberId || '').trim();
  const phone = normalizePhone(hostPhone);

  let member = null;
  let hostName = '';
  let hostId = memberId;

  if (memberId) {
    member = await db.findMemberById(memberId);
    const statsPreview = await getHostActivityStats(memberId, '');
    if (!member) {
      if (!statsPreview.activities.length) {
        const roster = await findRosterHost(memberId, '');
        if (!roster) return { error: '用户不存在', notFound: true };
        hostName = roster.displayName || `会员${memberId.slice(-4)}`;
        hostId = memberId;
      } else {
        hostName =
          statsPreview.activities[0]?.creatorName || `会员${memberId.slice(-4)}`;
        hostId = memberId;
      }
    } else {
      hostName = memberDisplayName(member);
      hostId = member.memberId;
    }
  } else if (/^1\d{10}$/.test(phone)) {
    member = await db.findMemberByPhone(phone);
    const statsPreview = await getHostActivityStats('', phone);
    const first = statsPreview.activities[0];
    hostName =
      first?.creatorName ||
      (member ? memberDisplayName(member) : `会员${phone.slice(-4)}`);
    hostId = member?.memberId || '';
  } else {
    return { error: '无效用户信息' };
  }

  const stats = await getHostActivityStats(
    hostId || member?.memberId || '',
    phone || normalizePhone(member?.profile?.phone)
  );
  const activities = await enrichActivities(stats.activities, req);

  const profile = member?.profile || {};
  const values = member?.values || {};
  const activityCount = stats.activityCount;
  const roster = await findRosterHost(
    hostId || member?.memberId || '',
    phone || normalizePhone(member?.profile?.phone)
  );
  const rosterActive = roster?.status === 'active';
  const hostTag = hostTagFrom(activityCount, rosterActive);

  const contact = await resolveContactPermission(
    viewerContext.activityId,
    viewerContext.viewerPhone,
    viewerContext.viewerMemberId,
    hostId || member?.memberId || ''
  );

  return {
    host: {
      memberId: hostId || member?.memberId || '',
      name: hostName || stats.activities[0]?.creatorName || roster?.displayName || '煤球会员',
      city: String(profile.city || values.city || ''),
      bio: String(values.personalityDesc || '').slice(0, 120),
      activityCount,
      totalParticipants: stats.totalParticipants,
      hostTag,
      avatarUrl: memberAvatarUrl(member),
      isHost: rosterActive || activityCount >= 1,
      hostStatus: roster ? roster.status : activityCount >= 1 ? 'legacy' : 'none',
    },
    activities,
    canViewPhone: contact.canViewPhone,
    contactPhone: contact.canViewPhone ? contact.contactPhone : '',
  };
}

async function listAdminHosts(opts = {}) {
  const result = await db.listSocialActivityHosts(opts);
  const activeCount = await db.countSocialActivityHosts('active');
  const disabledCount = await db.countSocialActivityHosts('disabled');
  return {
    ...result,
    stats: {
      total: activeCount + disabledCount,
      active: activeCount,
      disabled: disabledCount,
    },
  };
}

function maskPhone(phone) {
  const s = normalizePhone(phone);
  if (/^1\d{10}$/.test(s)) return `${s.slice(0, 3)}****${s.slice(7)}`;
  return s ? '***' : '';
}

/**
 * Search members for host picker (scoped under activity ops permission).
 */
async function searchHostCandidates(q, opts = {}) {
  const query = String(q || '').trim();
  const limit = Math.min(50, Math.max(1, parseInt(opts.limit, 10) || 20));
  let rows = [];

  if (!query) {
    rows = await db.listRecentMembers({ limit });
  } else {
    const phone = normalizePhone(query);
    if (/^1\d{10}$/.test(phone)) {
      const member = await db.findMemberByPhone(phone);
      rows = member ? [member] : [];
    } else if (/^\d{4}$/.test(phone)) {
      rows = await db.findMembersByPhoneSuffix(phone);
    } else if (/^MQ/i.test(query) && query.length > 5) {
      const member = await db.findMemberById(query);
      rows = member ? [member] : [];
    } else {
      rows = await db.listMembersFiltered({
        page: 1,
        pageSize: limit,
        sort: 'newest',
        filters: { q: query },
      });
    }
  }

  const membersOut = [];
  for (const m of rows || []) {
    if (!m) continue;
    const memberId = m.memberId || m.member_id;
    if (!memberId) continue;
    const profile = m.profile || {};
    const name =
      String(profile.nickname || profile.name || profile.realName || m.name || '').trim() ||
      memberDisplayName(m);
    membersOut.push({
      memberId,
      name,
      gender: String(profile.gender || m.gender || '').trim(),
      phoneMasked: maskPhone(profile.phone || m.phone),
      phone: normalizePhone(profile.phone || m.phone),
      tier: m.tier || '',
      city: String(profile.city || '').trim(),
      avatarUrl: memberAvatarUrl(m),
    });
    if (membersOut.length >= limit) break;
  }
  return { members: membersOut, count: membersOut.length };
}

async function addAdminHost(body = {}, createdBy = '') {
  const memberId = String(body.memberId || body.member_id || '').trim();
  const phone = normalizePhone(body.phone);
  let member = null;
  if (memberId) {
    member = await db.findMemberById(memberId);
  } else if (/^1\d{10}$/.test(phone)) {
    member = await db.findMemberByPhone(phone);
  } else {
    return { error: '请填写会员 ID 或 11 位手机号' };
  }
  if (!member) return { error: '未找到该会员，请确认已登记', notFound: true };

  const hostPhone = normalizePhone(member.profile?.phone) || phone;
  const displayName =
    String(body.displayName || body.display_name || '').trim() || memberDisplayName(member);
  const host = await db.upsertSocialActivityHost({
    member_id: member.memberId,
    phone: hostPhone,
    display_name: displayName,
    note: String(body.note || '').trim(),
    status: body.status === 'disabled' ? 'disabled' : 'active',
    created_by: String(createdBy || body.createdBy || '').trim() || 'admin',
  });
  return { host };
}

async function updateAdminHost(memberId, body = {}) {
  const id = String(memberId || '').trim();
  if (!id) return { error: '缺少会员 ID' };
  const existing = await db.getSocialActivityHostByMemberId(id);
  if (!existing) return { error: '主理人不存在', notFound: true };
  const host = await db.updateSocialActivityHost(id, {
    displayName: body.displayName ?? body.display_name,
    phone: body.phone != null ? normalizePhone(body.phone) : undefined,
    note: body.note,
    status: body.status,
  });
  return { host };
}

async function removeAdminHost(memberId) {
  const id = String(memberId || '').trim();
  if (!id) return { error: '缺少会员 ID' };
  const existing = await db.getSocialActivityHostByMemberId(id);
  if (!existing) return { error: '主理人不存在', notFound: true };
  await db.deleteSocialActivityHost(id);
  return { ok: true, memberId: id };
}

module.exports = {
  getHostProfile,
  getHostActivityStats,
  getHostCapability,
  assertCanCreateActivity,
  listAdminHosts,
  searchHostCandidates,
  addAdminHost,
  updateAdminHost,
  removeAdminHost,
  isActivityCreator,
};
