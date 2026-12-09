const db = require('./db');
const fs = require('fs');
const path = require('path');
const activityImages = require('./social-activity-images');

async function ensureSocialCommunityTables() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS social_activity_feed (
      id SERIAL PRIMARY KEY,
      activity_id TEXT NOT NULL REFERENCES social_activities(activity_id) ON DELETE CASCADE,
      member_id TEXT REFERENCES members(member_id) ON DELETE SET NULL,
      member_name TEXT NOT NULL DEFAULT '',
      member_phone TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_saf_activity ON social_activity_feed (activity_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS social_activity_album (
      id SERIAL PRIMARY KEY,
      activity_id TEXT NOT NULL REFERENCES social_activities(activity_id) ON DELETE CASCADE,
      member_id TEXT REFERENCES members(member_id) ON DELETE SET NULL,
      member_name TEXT NOT NULL DEFAULT '',
      member_phone TEXT NOT NULL DEFAULT '',
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
      caption TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_saa_activity ON social_activity_album (activity_id, created_at DESC);
  `);
}

function albumFilePath(activityId, fileName) {
  const safeId = String(activityId || '').replace(/[^\w-]/g, '');
  const safeName = path.basename(String(fileName || ''));
  return path.join(activityImages.UPLOADS_DIR, 'social', safeId, 'album', safeName);
}

function albumPublicUrl(req, activityId, fileName) {
  const id = String(activityId || '').trim();
  const name = path.basename(String(fileName || ''));
  if (!id || !name) return null;
  // 管理端用相对路径，走当前站点 / 前端代理，避免 PUBLIC_BASE_URL 指向外网导致本地看不到图
  return `/api/social-activities/${encodeURIComponent(id)}/album-file/${encodeURIComponent(name)}`;
}

function mapAlbumAdminRow(row, req) {
  return {
    id: row.id,
    memberId: row.member_id || null,
    memberName: row.member_name || '管理员',
    memberPhone: row.member_phone || '',
    caption: row.caption || '',
    url: albumPublicUrl(req, row.activity_id, row.file_name),
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at || ''),
  };
}

async function listActivityFeedAdmin(activityId) {
  await ensureSocialCommunityTables();
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  const { rows } = await db.query(
    `SELECT * FROM social_activity_feed WHERE activity_id = $1 ORDER BY created_at DESC LIMIT 100`,
    [activityId]
  );
  const feed = (rows || []).map((row) => ({
    id: row.id,
    memberId: row.member_id || null,
    memberName: row.member_name || '',
    memberPhone: row.member_phone || '',
    content: row.content || '',
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at || ''),
  }));
  return { feed, total: feed.length };
}

async function deleteActivityFeedAdmin(activityId, feedId) {
  await ensureSocialCommunityTables();
  const id = parseInt(String(feedId), 10);
  if (!Number.isFinite(id)) return { error: '无效动态' };
  const { rows } = await db.query(
    `SELECT id FROM social_activity_feed WHERE activity_id = $1 AND id = $2`,
    [activityId, id]
  );
  if (!rows.length) return { error: '动态不存在', notFound: true };
  await db.query(`DELETE FROM social_activity_feed WHERE activity_id = $1 AND id = $2`, [activityId, id]);
  return { ok: true, deleted: id };
}

async function listActivityAlbumAdmin(activityId, req) {
  await ensureSocialCommunityTables();
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };

  const { rows } = await db.query(
    `SELECT * FROM social_activity_album WHERE activity_id = $1 ORDER BY created_at DESC LIMIT 100`,
    [activityId]
  );
  const photos = (rows || []).map((row) => mapAlbumAdminRow(row, req));
  return { photos, total: photos.length };
}

async function uploadActivityAlbumAdmin(activityId, file, body, req) {
  await ensureSocialCommunityTables();
  const id = String(activityId || '').trim();
  if (!id) return { error: '活动 ID 无效' };
  const activity = await db.getSocialActivity(id);
  if (!activity) return { error: '活动不存在', notFound: true };

  const validation = activityImages.validateImageFile(file);
  if (validation.error) return validation;

  const { rows: countRows } = await db.query(
    `SELECT COUNT(*)::int AS cnt FROM social_activity_album WHERE activity_id = $1`,
    [id]
  );
  if ((countRows[0]?.cnt || 0) >= 30) return { error: '影集最多 30 张' };

  const mime = validation.mimeType || String(file.mimetype || 'image/jpeg');
  const ext = validation.ext || '.jpg';
  const fileName = `album-${Date.now()}${ext}`;
  const target = albumFilePath(id, fileName);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, file.buffer);

  const caption = String(body?.caption || '').trim().slice(0, 100);
  const { rows } = await db.query(
    `INSERT INTO social_activity_album
      (activity_id, member_id, member_name, member_phone, file_name, mime_type, caption, created_at)
     VALUES ($1, NULL, $2, '', $3, $4, $5, NOW())
     RETURNING *`,
    [id, '管理员', fileName, mime, caption]
  );
  const item = rows[0];
  if (!item) return { error: '上传失败' };
  const listed = await listActivityAlbumAdmin(id, req);
  return { photo: mapAlbumAdminRow(item, req), photos: listed.photos || [] };
}

async function deleteActivityAlbumAdmin(activityId, albumId) {
  const raw = String(albumId || '');
  if (raw.startsWith('gallery-')) {
    const index = parseInt(raw.slice('gallery-'.length), 10);
    if (!Number.isFinite(index)) return { error: '无效照片' };
    activityImages.deleteGalleryImage(activityId, index);
    return { ok: true, deleted: raw };
  }
  await ensureSocialCommunityTables();
  const id = parseInt(raw, 10);
  if (!Number.isFinite(id)) return { error: '无效照片' };
  const { rows } = await db.query(
    `SELECT file_name FROM social_activity_album WHERE activity_id = $1 AND id = $2`,
    [activityId, id]
  );
  if (!rows.length) return { error: '照片不存在', notFound: true };
  try {
    const p = albumFilePath(activityId, rows[0].file_name);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  } catch {
    /* ignore */
  }
  await db.query(`DELETE FROM social_activity_album WHERE activity_id = $1 AND id = $2`, [activityId, id]);
  return { ok: true, deleted: id };
}

module.exports = {
  ensureSocialCommunityTables,
  listActivityFeedAdmin,
  deleteActivityFeedAdmin,
  listActivityAlbumAdmin,
  uploadActivityAlbumAdmin,
  deleteActivityAlbumAdmin,
};
