const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const db = require('./db');
const { verifyPortraitPhoto } = require('./photo-verify');
const appearanceTypes = require('./appearance-types');

const UPLOADS_DIR = process.env.UPLOADS_DIR || path.join(__dirname, '..', 'uploads');
const MAX_PHOTOS_PER_MEMBER = 6;
const MAX_FILE_SIZE = 5 * 1024 * 1024;
const ALLOWED_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const EXT_BY_MIME = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

const EXT_HINTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif']);

function sniffMimeFromBuffer(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

function normalizeUploadMime(file) {
  const raw = (file.mimetype || '').toLowerCase().split(';')[0].trim();
  if (ALLOWED_MIMES.has(raw)) return raw === 'image/jpg' ? 'image/jpeg' : raw;
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if ((ext === '.heic' || ext === '.heif') && file.buffer?.length) {
    const sniffed = sniffMimeFromBuffer(file.buffer);
    if (sniffed) return sniffed;
    return null;
  }
  if (!raw || raw === 'application/octet-stream') {
    const sniffed = sniffMimeFromBuffer(file.buffer);
    if (sniffed) return sniffed;
  }
  if (/^image\//i.test(raw)) {
    const sniffed = sniffMimeFromBuffer(file.buffer);
    if (sniffed) return sniffed;
  }
  return null;
}

function ensureUploadsRoot() {
  fs.mkdirSync(path.join(UPLOADS_DIR, 'members'), { recursive: true });
}

function memberDir(memberId) {
  return path.join(UPLOADS_DIR, 'members', memberId);
}

function diskFilename(photoId, mimeType) {
  return `${photoId}${EXT_BY_MIME[mimeType] || '.bin'}`;
}

function photoFilePath(memberId, filename) {
  return path.join(memberDir(memberId), filename);
}

function publicBaseUrl(req) {
  const env = process.env.PUBLIC_BASE_URL;
  if (env) {
    let base = String(env).trim().replace(/\/$/, '');
    // 小程序仅允许 https 业务域名
    if (/^http:\/\/heimq\.cn/i.test(base)) {
      base = base.replace(/^http:/i, 'https:');
    }
    return base;
  }
  const host = req.get('host') || 'localhost:8080';
  let proto = req.get('x-forwarded-proto') || req.protocol || 'http';
  if (String(proto).includes(',')) proto = String(proto).split(',')[0].trim();
  if (/heimq\.cn/i.test(host)) proto = 'https';
  return `${proto}://${host}`;
}

function buildFilePath(memberId, photoId) {
  return `/api/members/${encodeURIComponent(memberId)}/photos/${encodeURIComponent(photoId)}/file`;
}

function buildFileUrl(req, memberId, photoId) {
  return `${publicBaseUrl(req)}${buildFilePath(memberId, photoId)}`;
}

function mapPhotoRow(row, req) {
  return {
    photoId: row.photo_id,
    memberId: row.member_id,
    url: buildFileUrl(req, row.member_id, row.photo_id),
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    sortOrder: row.sort_order,
    faceVerified: !!row.face_verified,
    verifyScore: row.verify_score || 0,
    appearanceType: row.appearance_type || '',
    verifyNote: row.verify_note || '',
    createdAt: row.created_at?.toISOString?.() || row.created_at,
  };
}

function inferAppearanceTypeForMember(member, verify) {
  const options = appearanceTypes.appearanceTypeOptionsForMember(member?.profile?.gender);
  if (!options.length) return '';
  const details = verify?.details || {};
  const aspect = details.width && details.height ? details.width / details.height : 0;
  const lumaStd = Number(details.bestDetail ?? details.lumaStd ?? 0);
  const skinRatio = Number(details.bestSkin ?? details.skinRatio ?? 0);
  const gender = member?.profile?.gender;
  if (gender === '女') {
    if (aspect > 0.9 && lumaStd >= 30) return options[5] || options[0];
    if (lumaStd >= 34) return options[4] || options[0];
    if (skinRatio >= 0.18) return options[0] || '';
    if (lumaStd <= 18) return options[3] || options[0];
    return options[2] || options[0];
  }
  if (gender === '男') {
    if (aspect > 0.9 && lumaStd >= 30) return options[3] || options[0];
    if (lumaStd >= 36) return options[4] || options[0];
    if (skinRatio >= 0.18) return options[0] || '';
    if (lumaStd <= 18) return options[2] || options[0];
    return options[1] || options[0];
  }
  return options[0] || '';
}

async function listPhotos(memberId, req) {
  const rows = await db.listMemberPhotos(memberId);
  return rows.map((row) => mapPhotoRow(row, req));
}

async function getPhotoRecord(memberId, photoId) {
  return db.findMemberPhoto(memberId, photoId);
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE, files: MAX_PHOTOS_PER_MEMBER },
  fileFilter(req, file, cb) {
    const mime = (file.mimetype || '').toLowerCase();
    if (ALLOWED_MIMES.has(mime) || /^image\//i.test(mime)) {
      cb(null, true);
      return;
    }
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (EXT_HINTS.has(ext)) {
      cb(null, true);
      return;
    }
    if (!mime || mime === 'application/octet-stream') {
      cb(null, true);
      return;
    }
    cb(new Error('请上传 JPG、PNG 或 WebP 格式的照片'));
  },
});

function uploadMiddleware() {
  return upload.array('photos', MAX_PHOTOS_PER_MEMBER);
}

const verifyUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE, files: 1 },
  fileFilter(req, file, cb) {
    const mime = (file.mimetype || '').toLowerCase();
    if (ALLOWED_MIMES.has(mime) || /^image\//i.test(mime)) {
      cb(null, true);
      return;
    }
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (EXT_HINTS.has(ext)) {
      cb(null, true);
      return;
    }
    if (!mime || mime === 'application/octet-stream') {
      cb(null, true);
      return;
    }
    cb(new Error('请上传 JPG、PNG 或 WebP 格式的照片'));
  },
});

function verifyUploadMiddleware() {
  return verifyUpload.single('photo');
}

async function verifyPhotoUpload(file) {
  if (!file) return { error: '请选择一张照片' };
  const mimeType = normalizeUploadMime(file);
  if (!mimeType) {
    return { error: '请上传 JPG、PNG 或 WebP 照片；手机拍照建议直接存成 JPG，或从相册选择' };
  }
  if (!file.buffer?.length) {
    return { error: '这张照片是空的，请重新拍照或换一张再试' };
  }
  if (file.size > MAX_FILE_SIZE) {
    return { error: '单张照片请控制在 5MB 以内' };
  }
  const verify = await verifyPortraitPhoto(file.buffer, mimeType);
  return {
    ok: !!verify.ok,
    score: verify.score || 0,
    reason: verify.reason || '',
    provider: verify.provider || '',
    verify,
  };
}

async function syncMemberAppearanceFromPhotos(memberId) {
  const member = await db.findMemberById(memberId);
  if (!member) return;
  const rows = await db.listMemberPhotos(memberId);
  const primary = rows.find((r) => r.appearance_type) || rows[0];
  const appearanceType = primary?.appearance_type || '';
  member.profile = { ...(member.profile || {}), appearanceType };
  member.meta = { ...(member.meta || {}), updatedAt: new Date().toISOString() };
  await db.upsertMember(member);
}

async function addPhotos(memberId, files, opts = {}) {
  if (!files?.length) return { error: '请先选择至少一张照片' };

  const member = await db.findMemberById(memberId);
  if (!member) return { error: '会员不存在' };

  const existing = await db.countMemberPhotos(memberId);
  if (existing + files.length > MAX_PHOTOS_PER_MEMBER) {
    return { error: `每位会员最多可上传 ${MAX_PHOTOS_PER_MEMBER} 张照片，目前已有 ${existing} 张` };
  }

  const strictVerify = opts.strictVerify !== false;
  const isAdmin = !!opts.isAdmin;
  const requirePortrait = strictVerify && !isAdmin;

  ensureUploadsRoot();
  fs.mkdirSync(memberDir(memberId), { recursive: true });

  const saved = [];
  const verifications = [];
  let sortOrder = existing;

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const mimeType = normalizeUploadMime(file);
    if (!mimeType) {
      return { error: '请上传 JPG、PNG 或 WebP 照片；手机拍照建议直接存成 JPG，或从相册选择' };
    }
    if (!file.buffer?.length) {
      return { error: '这张照片是空的，请重新拍照或换一张再试' };
    }
    if (file.size > MAX_FILE_SIZE) {
      return { error: '单张照片请控制在 5MB 以内' };
    }

    let verify = { ok: true, score: 0, reason: isAdmin ? '管理员上传' : '附加照片' };
    if (requirePortrait) {
      verify = await verifyPortraitPhoto(file.buffer, mimeType);
      if (!verify.ok) {
        return { error: verify.reason || '这张照片还不太像真人生活照，请换一张更清晰的本人照片', verify };
      }
    }

    if (!requirePortrait) {
      verify = {
        ok: false,
        score: 0,
        reason: isAdmin ? '管理员上传，未做真人验证' : '照片已上传，未做真人验证',
      };
    }

    const photoId = crypto.randomUUID();
    const filename = diskFilename(photoId, mimeType);
    const fullPath = photoFilePath(memberId, filename);
    fs.writeFileSync(fullPath, file.buffer);
    const appearanceType = inferAppearanceTypeForMember(member, verify);

    await db.insertMemberPhoto({
      photoId,
      memberId,
      filename,
      mimeType,
      sizeBytes: file.size,
      sortOrder,
      faceVerified: !!verify.ok,
      verifyScore: verify.score || 0,
      appearanceType,
      verifyNote: verify.provider
        ? `[${verify.provider}] ${verify.reason || ''}`.slice(0, 200)
        : (verify.reason || '').slice(0, 200),
    });
    sortOrder += 1;
    saved.push(photoId);
    verifications.push({ photoId, ...verify });
  }

  if (saved.length) await syncMemberAppearanceFromPhotos(memberId);
  return { ok: true, photoIds: saved, count: sortOrder, verifications };
}

async function updatePhotoMeta(memberId, photoId, patch) {
  const row = await db.findMemberPhoto(memberId, photoId);
  if (!row) return { error: '照片不存在' };

  const member = await db.findMemberById(memberId);
  if (!member) return { error: '会员不存在' };

  if (patch.appearanceType !== undefined) {
    const type = String(patch.appearanceType || '').trim();
    if (type && !appearanceTypes.isValidAppearanceType(type, member.profile?.gender)) {
      return { error: '颜值类型与会员性别不匹配' };
    }
    patch.appearanceType = type;
  }

  const updated = await db.updateMemberPhotoMeta(memberId, photoId, patch);
  if (!updated) return { error: '更新失败' };

  if (patch.appearanceType !== undefined) {
    await syncMemberAppearanceFromPhotos(memberId);
  }

  return { ok: true, photo: updated };
}

async function deletePhoto(memberId, photoId) {
  const row = await db.findMemberPhoto(memberId, photoId);
  if (!row) return { error: '照片不存在' };

  const fullPath = photoFilePath(memberId, row.filename);
  try {
    if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
  } catch (_) {}

  await db.deleteMemberPhoto(memberId, photoId);
  await syncMemberAppearanceFromPhotos(memberId);
  return { ok: true, photoId };
}

async function deleteAllMemberPhotos(memberId) {
  const rows = await db.listMemberPhotos(memberId);
  for (const row of rows) {
    const fullPath = photoFilePath(memberId, row.filename);
    try {
      if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
    } catch (_) {}
  }
  await db.deleteAllMemberPhotos(memberId);
  const dir = memberDir(memberId);
  try {
    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
  } catch (_) {}
}

async function servePhotoFile(memberId, photoId, res) {
  const row = await db.findMemberPhoto(memberId, photoId);
  if (!row) return { error: '照片不存在', status: 404 };

  const fullPath = photoFilePath(memberId, row.filename);
  if (!fs.existsSync(fullPath)) return { error: '文件已丢失', status: 404 };

  res.set('Cache-Control', 'public, max-age=86400');
  res.type(row.mime_type || 'application/octet-stream');
  res.sendFile(fullPath);
  return { ok: true };
}

module.exports = {
  UPLOADS_DIR,
  MAX_PHOTOS_PER_MEMBER,
  ensureUploadsRoot,
  listPhotos,
  getPhotoRecord,
  uploadMiddleware,
  verifyUploadMiddleware,
  verifyPhotoUpload,
  addPhotos,
  updatePhotoMeta,
  syncMemberAppearanceFromPhotos,
  deletePhoto,
  deleteAllMemberPhotos,
  servePhotoFile,
  mapPhotoRow,
  buildFilePath,
  buildFileUrl,
};
