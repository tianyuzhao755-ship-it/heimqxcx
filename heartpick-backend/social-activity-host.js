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

async function getHostProfile(hostMemberId, hostPhone, req) {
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
        return { error: '主理人不存在', notFound: true };
      }
      hostName =
        statsPreview.activities[0]?.creatorName || `主理人${memberId.slice(-4)}`;
      hostId = memberId;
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
      (member ? memberDisplayName(member) : `主理人${phone.slice(-4)}`);
    hostId = member?.memberId || '';
  } else {
    return { error: '无效主理人信息' };
  }

  const stats = await getHostActivityStats(
    hostId || member?.memberId || '',
    phone || normalizePhone(member?.profile?.phone)
  );
  const activities = await enrichActivities(stats.activities, req);

  const profile = member?.profile || {};
  const values = member?.values || {};
  let allowlisted = false;
  try {
    const hosts = require('./social-activity-hosts');
    const access = await hosts.canCreateActivity({
      memberId: hostId || member?.memberId,
      phone: phone || normalizePhone(member?.profile?.phone),
    });
    allowlisted = !!access.canCreate;
  } catch (_) {
    /* ignore */
  }

  return {
    host: {
      memberId: hostId || member?.memberId || '',
      name: hostName || stats.activities[0]?.creatorName || '主理人',
      city: String(profile.city || values.city || ''),
      bio: String(values.personalityDesc || '').slice(0, 120),
      activityCount: stats.activityCount,
      totalParticipants: stats.totalParticipants,
      isHost: allowlisted || stats.activityCount > 0,
      hostTag:
        stats.activityCount >= 5
          ? '资深主理人'
          : allowlisted || stats.activityCount >= 1
            ? '活动主理人'
            : '新主理人',
    },
    activities,
  };
}

module.exports = {
  getHostProfile,
  getHostActivityStats,
};
