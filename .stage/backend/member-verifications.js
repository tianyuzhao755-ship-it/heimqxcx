const crypto = require('crypto');
const db = require('./db');
const members = require('./members');
const memberPhotos = require('./member-photos');
const photoThumb = require('./photo-thumb');
const memberAccess = require('./member-access');

function generateVerificationId() {
  const d = new Date();
  const ymd = [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('');
  return `MV${ymd}${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

function attachAvatar(row, photoRow, req) {
  if (!photoRow) {
    row.avatar = null;
    return row;
  }
  const signedAccess = memberAccess.shouldSignPhotoUrls(req);
  row.avatar = {
    photoId: photoRow.photo_id,
    url: memberPhotos.buildFileUrl(req, photoRow.member_id, photoRow.photo_id, {
      signedAccess,
      photoRow,
    }),
    thumbUrl: memberPhotos.buildFileUrl(req, photoRow.member_id, photoRow.photo_id, {
      signedAccess,
      width: photoThumb.THUMB_DEFAULT_WIDTH,
      photoRow,
    }),
  };
  return row;
}

function buildVerificationRow(verification, member, req, photoRow) {
  const p = member?.profile || {};
  const pub = member ? members.publicMember(member) : {};
  const row = {
    verificationId: verification.verification_id,
    memberId: verification.member_id,
    verifiedAt: verification.verified_at,
    verifiedBy: verification.verified_by,
    valid: verification.valid,
    expired: verification.expired,
    reason: verification.reason,
    message: verification.message,
    name: p.name || '—',
    gender: p.gender || '—',
    phone: p.phone || '—',
    city: p.city || '—',
    tier: member?.tier || '—',
    daysLeft: pub.daysLeft,
    memberExpired: pub.expired,
    verifyCount: pub.meta?.verifyCount ?? 0,
    avatar: null,
  };
  return attachAvatar(row, photoRow, req);
}

async function recordVerification(body, req) {
  const memberId = String(body.memberId || '').trim();
  if (!memberId) return { error: '缺少会员 ID' };

  const member = await members.findMember(memberId);
  if (!member) return { error: '会员不存在' };

  if (await db.hasMemberVerificationToday(memberId)) {
    return { error: '该会员今日已验证，请勿重复验码', duplicate: true, memberId };
  }

  const verification = {
    verification_id: generateVerificationId(),
    member_id: memberId,
    verified_at: new Date().toISOString(),
    verified_by: String(body.verifiedBy || 'scan').slice(0, 32),
    valid: !!body.valid,
    expired: !!body.expired,
    reason: String(body.reason || '').slice(0, 64),
    message: String(body.message || '').slice(0, 200),
  };

  const profileUpdate = await members.recordMemberVerifyProfile(memberId, verification.verified_at);
  if (profileUpdate.error) return profileUpdate;

  await db.insertMemberVerification(verification);
  await db.purgeMemberVerificationsBeforeToday();

  const updatedMember = profileUpdate.member;
  const photoRows = await db.listFirstMemberPhotosForIds([memberId]);
  return {
    ok: true,
    verification: buildVerificationRow(verification, updatedMember, req, photoRows[0]),
  };
}

async function listVerifications(req, filters = {}) {
  const { rows, total, page, pageSize } = await db.listMemberVerifications(filters);
  const memberIds = [...new Set(rows.map((r) => r.member_id))];
  const membersMap = await members.findMembersByIds(memberIds);

  const photoRows = memberIds.length
    ? await db.listFirstMemberPhotosForIds(memberIds)
    : [];
  const photoByMember = new Map(photoRows.map((r) => [r.member_id, r]));
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return {
    verifications: rows.map((v) => buildVerificationRow(
      v,
      membersMap.get(v.member_id),
      req,
      photoByMember.get(v.member_id)
    )),
    total,
    page,
    pageSize,
    totalPages,
  };
}

async function getStats() {
  return db.getMemberVerificationStats();
}

async function deleteVerification(verificationId) {
  const id = String(verificationId || '').trim();
  if (!id) return { error: '缺少验证记录 ID' };
  const ok = await db.deleteMemberVerification(id);
  if (!ok) return { error: '验证记录不存在' };
  return { ok: true };
}

module.exports = {
  recordVerification,
  listVerifications,
  getStats,
  deleteVerification,
};
