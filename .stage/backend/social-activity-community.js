const db = require('./db');
const activityImages = require('./social-activity-images');
const socialActivities = require('./social-activities');
const publicBaseUrlUtil = require('./public-base-url');
const { ensureSocialCommunityTables } = require('./social-activity-community-admin');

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

function formatFeedTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const diff = Date.now() - d.getTime();
  if (diff < 60000) return '刚刚';
  if (diff < 3600000) return `${Math.floor(diff / 60000)} 分钟前`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)} 小时前`;
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

async function resolveMember(phone, memberId) {
  const id = String(memberId || '').trim();
  if (id) {
    const member = await db.findMemberById(id);
    if (!member) return { error: '未找到该会员，请先完成资料登记', notFound: true };
    const profilePhone = normalizePhone(member?.profile?.phone || '');
    return {
      member,
      memberId: member.memberId,
      phone: /^1\d{10}$/.test(profilePhone) ? profilePhone : '',
    };
  }
  const normalized = normalizePhone(phone);
  if (!/^1\d{10}$/.test(normalized)) return { error: '请输入正确的 11 位手机号' };
  const member = await db.findMemberByPhone(normalized);
  if (!member) {
    return { error: '未找到该手机号对应的会员，请先完成资料登记', notFound: true };
  }
  return { member, phone: normalized, memberId: member.memberId };
}

async function tryResolveMember(phone, memberId) {
  const id = String(memberId || '').trim();
  const normalized = normalizePhone(phone);
  if (!id && !/^1\d{10}$/.test(normalized)) return null;
  const result = await resolveMember(phone, memberId);
  if (result.error) return null;
  return result;
}

function memberPhoneFromResolved(resolved) {
  const profilePhone = normalizePhone(resolved.member?.profile?.phone || '');
  return resolved.phone || profilePhone || '';
}

function isActivityCreator(activity, member, phone) {
  const mid = String(member?.memberId || '').trim();
  const creatorMid = String(activity?.creatorMemberId || '').trim();
  if (mid && creatorMid && mid === creatorMid) return true;
  const creatorPhone = normalizePhone(activity?.creatorPhone);
  const selfPhone = normalizePhone(phone || member?.profile?.phone || '');
  return !!creatorPhone && creatorPhone === selfPhone;
}

async function isRegisteredParticipant(activityId, member, phone) {
  const mid = String(member?.memberId || '').trim();
  if (mid) {
    const regs = await db.listSocialActivityRegistrationsByMemberId(mid);
    return regs.some((r) => r.activityId === activityId && r.status === 'registered');
  }
  const normalized = normalizePhone(phone);
  if (!/^1\d{10}$/.test(normalized)) return false;
  const regs = await db.listSocialActivityRegistrationsByPhone(normalized);
  return regs.some((r) => r.activityId === activityId && r.status === 'registered');
}

async function isEnteredParticipant(activityId, memberId) {
  const mid = String(memberId || '').trim();
  if (!mid) return false;
  await require('./social-activity-voting').ensureVotingSchema();
  const { rows } = await db.query(
    `SELECT 1 FROM social_activity_participants WHERE activity_id = $1 AND member_id = $2 LIMIT 1`,
    [activityId, mid]
  );
  return rows.length > 0;
}

async function canInteractWithCommunity(activity, member, phone) {
  if (isActivityCreator(activity, member, phone)) return true;
  if (await isRegisteredParticipant(activity.activityId, member, phone)) return true;
  return isEnteredParticipant(activity.activityId, member?.memberId);
}

function mapFeedRow(row, selfMemberId, selfPhone) {
  const phone = normalizePhone(row.member_phone);
  const isSelf =
    (selfMemberId && row.member_id === selfMemberId) ||
    (selfPhone && phone && phone === normalizePhone(selfPhone));
  const createdAt =
    row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at || '');
  return {
    id: row.id,
    activityId: row.activity_id,
    memberId: row.member_id || null,
    memberName: row.member_name || '',
    content: row.content || '',
    createdAt,
    timeLabel: formatFeedTime(createdAt),
    isSelf,
  };
}

function albumUrl(req, activityId, fileName) {
  if (String(fileName).startsWith('gallery-')) {
    const index = parseInt(fileName.slice('gallery-'.length), 10);
    return activityImages.buildImageUrl(req, activityId, index);
  }
  const base = publicBaseUrlUtil.resolvePublicBaseUrl(req);
  return `${String(base).replace(/\/$/, '')}/api/social-activities/${encodeURIComponent(activityId)}/album-file/${encodeURIComponent(fileName)}`;
}

function mapAlbumRow(row, selfMemberId, selfPhone, req) {
  const phone = normalizePhone(row.member_phone);
  const isSelf =
    (selfMemberId && row.member_id === selfMemberId) ||
    (selfPhone && phone && phone === normalizePhone(selfPhone));
  const createdAt =
    row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at || '');
  return {
    id: row.id,
    activityId: row.activity_id,
    memberId: row.member_id || null,
    memberName: row.member_name || '',
    caption: row.caption || '',
    url: albumUrl(req, row.activity_id, row.file_name),
    createdAt,
    timeLabel: formatFeedTime(createdAt),
    isSelf,
  };
}

async function listActivityFeed(activityId, phone, memberId) {
  await ensureSocialCommunityTables();
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  const stored = String(activity.status || '');
  if (stored === 'draft' || stored === 'cancelled') {
    return { error: '活动不可查看', notFound: true };
  }
  const resolved = await tryResolveMember(phone, memberId);
  const selfMemberId = resolved?.memberId || '';
  const selfPhone = resolved?.phone || '';
  const { rows } = await db.query(
    `SELECT * FROM social_activity_feed WHERE activity_id = $1 ORDER BY created_at DESC LIMIT 50`,
    [activityId]
  );
  return {
    feed: (rows || []).map((row) => mapFeedRow(row, selfMemberId, selfPhone)),
    canPost: resolved
      ? await canInteractWithCommunity(activity, resolved.member, resolved.phone)
      : false,
  };
}

async function postActivityFeed(activityId, phone, body, memberId) {
  await ensureSocialCommunityTables();
  const resolved = await resolveMember(phone, memberId);
  if (resolved.error) return resolved;
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  const enriched = await socialActivities.enrichAndSync(activity);
  const phase = enriched?.phase || activity.status;
  if (phase === 'draft' || phase === 'cancelled' || phase === 'pending_review') {
    return { error: '活动暂未开放互动' };
  }
  const allowed = await canInteractWithCommunity(activity, resolved.member, resolved.phone);
  if (!allowed) return { error: '报名后可发布活动动态' };
  const content = String(body?.content || '').trim();
  if (!content) return { error: '请输入动态内容' };
  if (content.length > 200) return { error: '动态内容不能超过 200 字' };
  const { rows } = await db.query(
    `INSERT INTO social_activity_feed
      (activity_id, member_id, member_name, member_phone, content, created_at)
     VALUES ($1, $2, $3, $4, $5, NOW())
     RETURNING *`,
    [
      activityId,
      resolved.memberId,
      memberDisplayName(resolved.member),
      memberPhoneFromResolved(resolved),
      content,
    ]
  );
  const item = rows[0];
  if (!item) return { error: '发布失败' };
  return { item: mapFeedRow(item, resolved.memberId, resolved.phone) };
}

async function deleteActivityFeed(activityId, feedId, phone, memberId) {
  await ensureSocialCommunityTables();
  const resolved = await resolveMember(phone, memberId);
  if (resolved.error) return resolved;
  const id = parseInt(String(feedId), 10);
  if (!Number.isFinite(id)) return { error: '无效动态' };
  const { rows } = await db.query(
    `SELECT * FROM social_activity_feed WHERE activity_id = $1 AND id = $2`,
    [activityId, id]
  );
  const item = rows[0];
  if (!item) return { error: '动态不存在', notFound: true };
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  const isOwner = isActivityCreator(activity, resolved.member, resolved.phone);
  const isAuthor =
    (item.member_id && item.member_id === resolved.memberId) ||
    (normalizePhone(item.member_phone) &&
      normalizePhone(item.member_phone) === normalizePhone(resolved.phone));
  if (!isOwner && !isAuthor) return { error: '无权删除该动态' };
  await db.query(`DELETE FROM social_activity_feed WHERE activity_id = $1 AND id = $2`, [
    activityId,
    id,
  ]);
  return { ok: true, deleted: id };
}

async function listActivityAlbum(activityId, phone, memberId, req) {
  await ensureSocialCommunityTables();
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  const stored = String(activity.status || '');
  if (stored === 'draft' || stored === 'cancelled') {
    return { error: '活动不可查看', notFound: true };
  }
  const resolved = await tryResolveMember(phone, memberId);
  const selfMemberId = resolved?.memberId || '';
  const selfPhone = resolved?.phone || '';
  const enriched = await socialActivities.enrichAndSync(activity, req);
  const phase = enriched?.phase || activity.status;
  const canUpload =
    resolved &&
    (phase === 'ongoing' || phase === 'ended') &&
    (await canInteractWithCommunity(activity, resolved.member, resolved.phone));

  const photos = [];
  const { rows } = await db.query(
    `SELECT * FROM social_activity_album WHERE activity_id = $1 ORDER BY created_at DESC LIMIT 60`,
    [activityId]
  );
  for (const row of rows || []) {
    photos.push(mapAlbumRow(row, selfMemberId, selfPhone, req));
  }
  return { photos, canUpload, phase };
}

function albumFilePath(activityId, fileName) {
  const path = require('path');
  const safeId = String(activityId || '').replace(/[^\w-]/g, '');
  const safeName = path.basename(String(fileName || ''));
  return path.join(activityImages.UPLOADS_DIR, 'social', safeId, 'album', safeName);
}

async function uploadActivityAlbumPhoto(activityId, phone, file, body, memberId, req) {
  await ensureSocialCommunityTables();
  const resolved = await resolveMember(phone, memberId);
  if (resolved.error) return resolved;
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  const enriched = await socialActivities.enrichAndSync(activity, req);
  const phase = enriched?.phase || activity.status;
  if (phase !== 'ongoing' && phase !== 'ended') {
    return { error: '活动开始后才可上传影集照片' };
  }
  const allowed = await canInteractWithCommunity(activity, resolved.member, resolved.phone);
  if (!allowed) return { error: '请先输入现场活动码进入活动，再上传活动瞬间' };
  const validation = activityImages.validateImageFile
    ? activityImages.validateImageFile(file)
    : { error: '上传模块不可用' };
  if (validation.error) return validation;
  const { rows: countRows } = await db.query(
    `SELECT COUNT(*)::int AS cnt FROM social_activity_album WHERE activity_id = $1`,
    [activityId]
  );
  if ((countRows[0]?.cnt || 0) >= 30) return { error: '影集最多 30 张' };
  const mime = validation.mimeType || String(file.mimetype || 'image/jpeg');
  const ext = validation.ext || '.jpg';
  const fileName = `album-${Date.now()}${ext}`;
  const fs = require('fs');
  const target = albumFilePath(activityId, fileName);
  fs.mkdirSync(require('path').dirname(target), { recursive: true });
  fs.writeFileSync(target, file.buffer);
  const caption = String(body?.caption || '').trim().slice(0, 100);
  const { rows } = await db.query(
    `INSERT INTO social_activity_album
      (activity_id, member_id, member_name, member_phone, file_name, mime_type, caption, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
     RETURNING *`,
    [
      activityId,
      resolved.memberId,
      memberDisplayName(resolved.member),
      memberPhoneFromResolved(resolved),
      fileName,
      mime,
      caption,
    ]
  );
  const item = rows[0];
  if (!item) return { error: '上传失败' };
  return { photo: mapAlbumRow(item, resolved.memberId, resolved.phone, req) };
}

async function deleteActivityAlbumPhoto(activityId, albumId, phone, memberId) {
  const raw = String(albumId || '');
  if (raw.startsWith('gallery-')) {
    const resolved = await resolveMember(phone, memberId);
    if (resolved.error) return resolved;
    const activity = await db.getSocialActivity(activityId);
    if (!activity) return { error: '活动不存在', notFound: true };
    const index = parseInt(raw.slice('gallery-'.length), 10);
    if (!Number.isFinite(index)) return { error: '无效照片' };
    const isOwner = isActivityCreator(activity, resolved.member, resolved.phone);
    if (!isOwner) return { error: '无权删除该照片' };
    activityImages.deleteGalleryImage(activityId, index);
    return { ok: true, deleted: raw };
  }
  await ensureSocialCommunityTables();
  const resolved = await resolveMember(phone, memberId);
  if (resolved.error) return resolved;
  const id = parseInt(raw, 10);
  if (!Number.isFinite(id)) return { error: '无效照片' };
  const { rows } = await db.query(
    `SELECT * FROM social_activity_album WHERE activity_id = $1 AND id = $2`,
    [activityId, id]
  );
  const item = rows[0];
  if (!item) return { error: '照片不存在', notFound: true };
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  const isHost = isActivityCreator(activity, resolved.member, resolved.phone);
  const isAuthor =
    (item.member_id && item.member_id === resolved.memberId) ||
    (normalizePhone(item.member_phone) &&
      normalizePhone(item.member_phone) === normalizePhone(resolved.phone));
  if (!isHost && !isAuthor) return { error: '无权删除该照片' };
  try {
    const fs = require('fs');
    const p = albumFilePath(activityId, item.file_name);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  } catch {
    /* ignore */
  }
  await db.query(`DELETE FROM social_activity_album WHERE activity_id = $1 AND id = $2`, [
    activityId,
    id,
  ]);
  return { ok: true, deleted: id };
}

function serveAlbumFile(activityId, fileName, res) {
  const fs = require('fs');
  const p = albumFilePath(activityId, fileName);
  if (!fs.existsSync(p)) return { error: '文件不存在', status: 404 };
  const ext = require('path').extname(p).toLowerCase();
  const mime =
    ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  res.setHeader('Content-Type', mime);
  res.send(fs.readFileSync(p));
  return { ok: true };
}

module.exports = {
  listActivityFeed,
  postActivityFeed,
  deleteActivityFeed,
  listActivityAlbum,
  uploadActivityAlbumPhoto,
  deleteActivityAlbumPhoto,
  serveAlbumFile,
};
