const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const db = require('./db');
const beautyScore = require('./beauty-score');
const { buildConfidenceWarning } = require('./beauty-engine-v2/layers/confidence');
const config = require('./beauty-engine-v2/config');
const { optimizePhotoBuffer } = require('./photo-compress');
const photoThumb = require('./photo-thumb');
const publicBaseUrlUtil = require('./public-base-url');

const UPLOADS_DIR = path.resolve(process.env.UPLOADS_DIR || path.join(__dirname, '..', 'uploads'));
const MAX_PHOTOS_PER_MEMBER = 6;
const MAX_FILE_SIZE = 5 * 1024 * 1024;
const UPLOAD_MAX_FILE_SIZE = 20 * 1024 * 1024;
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
  return publicBaseUrlUtil.resolvePublicBaseUrl(req);
}

const THUMB_CACHE_MAX_AGE = 30 * 24 * 60 * 60;
const ORIGINAL_CACHE_MAX_AGE = 30 * 24 * 60 * 60;
const PLACEHOLDER_AVATAR = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

function photoCacheVersion(photoRow) {
  if (!photoRow) return null;
  const created = photoRow.created_at;
  const ts = created?.getTime?.() || (created ? new Date(created).getTime() : 0);
  const size = photoRow.size_bytes || 0;
  if (ts) return `${ts}_${size}`;
  return size ? String(size) : null;
}

function appendPhotoQuery(pathStr, params) {
  const parts = [];
  for (const [key, val] of Object.entries(params)) {
    if (val != null && val !== '') parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(val)}`);
  }
  if (!parts.length) return pathStr;
  const sep = pathStr.includes('?') ? '&' : '?';
  return `${pathStr}${sep}${parts.join('&')}`;
}

function setImageCacheHeaders(res, filePath, maxAge, immutable = false) {
  const cc = immutable
    ? `public, max-age=${maxAge}, immutable`
    : `public, max-age=${maxAge}`;
  res.set('Cache-Control', cc);
  try {
    const stat = fs.statSync(filePath);
    res.set('ETag', `"${Math.floor(stat.mtimeMs)}-${stat.size}"`);
    res.set('Last-Modified', stat.mtime.toUTCString());
  } catch (_) {}
}

function buildFilePath(memberId, photoId) {
  return `/api/members/${encodeURIComponent(memberId)}/photos/${encodeURIComponent(photoId)}/file`;
}

function buildFileUrl(req, memberId, photoId, opts = {}) {
  let pathStr = buildFilePath(memberId, photoId);
  const params = {};
  if (opts.signedAccess) {
    const photoAccessToken = require('./photo-access-token');
    const token = photoAccessToken.sign(memberId, photoId);
    if (token) params.access = token;
  }
  const thumbW = photoThumb.normalizeThumbWidth(opts.width);
  if (thumbW) params.w = String(thumbW);
  const ver = opts.version ?? opts.cacheVersion ?? (opts.photoRow && photoCacheVersion(opts.photoRow));
  if (ver) params.v = String(ver);
  return appendPhotoQuery(pathStr, params);
}

function buildAbsoluteFileUrl(req, memberId, photoId) {
  return `${publicBaseUrl(req)}${buildFilePath(memberId, photoId)}`;
}

function inferUploadSource(row) {
  const src = String(row?.upload_source || '').trim();
  if (src === 'admin' || src === 'client') return src;
  const note = String(row?.verify_note || '');
  if (/管理员/.test(note)) return 'admin';
  if (/^\[browser\]/i.test(note) || /浏览器/.test(note)) return 'client';
  return 'client';
}

function uploadSourceLabel(source) {
  return source === 'admin' ? '管理员上传' : '客户上传';
}

function mapBeautyAnalysisRow(row) {
  if (!row) return null;
  const details = typeof row.details === 'string'
    ? JSON.parse(row.details)
    : (row.details || {});
  const raw = typeof row.raw_analysis_json === 'string'
    ? JSON.parse(row.raw_analysis_json)
    : (row.raw_analysis_json || {});
  const conf = Number(row.beauty_confidence) || 0;
  const threshold = config.loadConfig().confidencePenaltyBelow ?? 60;
  const pq = raw?.photoQuality || {};
  let confidenceWarning = null;
  if (conf < threshold) {
    confidenceWarning = buildConfidenceWarning(
      {
        multipleFaces: (pq.multiFace ?? 100) < 50,
        occlusion: (pq.occlusion ?? 100) < 50,
        lowResolution: (pq.lowPixel ?? 100) < 50,
        indoorClutter: (pq.indoorClutter ?? 100) < 55,
        beautyFilterSuspect: (pq.heavyFilter ?? 100) < 55 || (pq.overBeauty ?? 100) < 55,
      },
      { score: Number(row.photo_quality_score) || pq.score || 0, sub: pq },
      conf,
    );
  }
  return {
    beautyScore: Number(row.beauty_score) || 0,
    beautyConfidence: conf,
    details,
    confidenceWarning,
    portraitOk: !!row.portrait_ok,
    provider: row.provider || 'beauty-score-v1',
    analyzedAt: row.analyzed_at?.toISOString?.() || row.analyzed_at,
    imageHash: row.image_hash,
  };
}

function mapPhotoRow(row, req, opts = {}) {
  const uploadSource = inferUploadSource(row);
  const memberAccess = require('./member-access');
  const signedAccess = opts.signedAccess ?? memberAccess.shouldSignPhotoUrls(req);
  const mapped = {
    photoId: row.photo_id,
    memberId: row.member_id,
    url: buildFileUrl(req, row.member_id, row.photo_id, { signedAccess, photoRow: row }),
    thumbUrl: buildFileUrl(req, row.member_id, row.photo_id, {
      signedAccess,
      width: photoThumb.THUMB_DRAWER_WIDTH,
      photoRow: row,
    }),
    listThumbUrl: buildFileUrl(req, row.member_id, row.photo_id, {
      signedAccess,
      width: photoThumb.THUMB_DEFAULT_WIDTH,
      photoRow: row,
    }),
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    sortOrder: row.sort_order,
    faceVerified: !!row.face_verified,
    verifyScore: row.verify_score || 0,
    appearanceScore: row.appearance_score || 0,
    appearanceScoreSource: row.appearance_score_source || 'ai',
    uploadSource,
    uploadSourceLabel: uploadSourceLabel(uploadSource),
    createdAt: row.created_at?.toISOString?.() || row.created_at,
  };
  const beauty = opts.beautyByPhoto?.get(row.photo_id);
  if (beauty) {
    const analysis = mapBeautyAnalysisRow(beauty);
    mapped.beautyScore = analysis.beautyScore;
    mapped.beautyConfidence = analysis.beautyConfidence || Number(beauty.beauty_confidence) || 0;
    mapped.confidenceWarning = analysis.confidenceWarning;
    mapped.photoQualityScore = Number(beauty.photo_quality_score) || 0;
    mapped.beautyDetails = analysis.details;
    mapped.beautyAnalyzedAt = analysis.analyzedAt;
    mapped.analysisVersion = beauty.analysis_version;
  }
  return mapped;
}

async function scorePhotoFromDisk(memberId, photoId, opts = {}) {
  const result = await beautyScore.analyzeMemberPhoto(memberId, photoId, {
    force: !!opts.force,
  });
  if (!result.ok) {
    return {
      error: result.error || '打分失败',
      code: result.code,
    };
  }
  const row = await db.findMemberPhoto(memberId, photoId);
  if (!row) return { error: '照片不存在' };
  return {
    ok: true,
    photo: row,
    score: Math.round(result.beautyScore),
    beautyScore: result.beautyScore,
    beautyConfidence: result.beautyConfidence,
    details: result.details,
    confidenceWarning: result.confidenceWarning,
    provider: result.provider || 'beauty-engine-v2',
    fromCache: !!result.fromCache,
  };
}

async function scoreUnscoredPhotos(memberId) {
  const rows = await db.listMemberPhotos(memberId);
  const pending = rows.filter((r) => {
    if (String(r.appearance_score_source || '').toLowerCase() === 'manual') return false;
    return !(parseInt(r.appearance_score, 10) > 0);
  });
  const results = [];
  for (const row of pending) {
    const r = await scorePhotoFromDisk(memberId, row.photo_id);
    if (r.ok) results.push({ photoId: row.photo_id, score: r.score });
  }
  return { ok: true, count: results.length, results };
}

async function listPhotos(memberId, req, opts = {}) {
  const rows = await db.listMemberPhotos(memberId);
  const analyses = await db.listBeautyAnalysisForMember(memberId);
  const beautyByPhoto = new Map(analyses.map((a) => [a.photo_id, a]));
  const signedAccess = opts.signedAccess === false
    ? false
    : (opts.signedAccess === true ? true : undefined);
  return rows.map((row) => mapPhotoRow(row, req, {
    beautyByPhoto,
    ...(signedAccess === undefined ? {} : { signedAccess }),
  }));
}

async function getPhotoRecord(memberId, photoId) {
  return db.findMemberPhoto(memberId, photoId);
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: UPLOAD_MAX_FILE_SIZE, files: MAX_PHOTOS_PER_MEMBER },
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

async function syncMemberAppearanceFromPhotos(memberId) {
  /* legacy no-op — 颜值分数取自照片最高分，不再写 profile.appearanceType */
}

function schedulePhotoBeautyAnalysis(memberId, photoId) {
  setImmediate(() => {
    beautyScore.analyzeMemberPhoto(memberId, photoId).catch((e) => {
      console.warn('[member-photos] deferred beauty analysis failed:', memberId, photoId, e.message);
    });
  });
}

async function addPhotos(memberId, files, opts = {}) {
  if (!files?.length) return { error: '请先选择至少一张照片' };

  const member = await db.findMemberById(memberId);
  if (!member) return { error: '会员不存在' };

  const existing = await db.countMemberPhotos(memberId);
  if (existing + files.length > MAX_PHOTOS_PER_MEMBER) {
    return { error: `每位会员最多可上传 ${MAX_PHOTOS_PER_MEMBER} 张照片，目前已有 ${existing} 张` };
  }

  const isAdmin = !!opts.isAdmin;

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

    const compressed = optimizePhotoBuffer(file.buffer, mimeType);
    const uploadBuffer = compressed.buffer;
    const uploadMime = compressed.mimeType || mimeType;

    const uploadSource = isAdmin ? 'admin' : 'client';

    const photoId = crypto.randomUUID();
    const filename = diskFilename(photoId, uploadMime);
    const fullPath = photoFilePath(memberId, filename);
    fs.writeFileSync(fullPath, uploadBuffer);
    photoThumb.warmThumbsAsync(fullPath, memberDir(memberId), photoId);
    await db.insertMemberPhoto({
      photoId,
      memberId,
      filename,
      mimeType: uploadMime,
      sizeBytes: uploadBuffer.length,
      sortOrder,
      faceVerified: false,
      verifyScore: 0,
      appearanceType: '',
      verifyNote: '',
      uploadSource,
      appearanceScore: 0,
      appearanceScoreSource: 'ai',
    });
    schedulePhotoBeautyAnalysis(memberId, photoId);
    sortOrder += 1;
    saved.push(photoId);
    verifications.push({ photoId, appearanceScore: 0, scoreProvider: 'deferred', beautyError: '' });
  }

  if (saved.length) { /* 颜值气质改由会员资料自填，不再从照片同步 */ }
  return { ok: true, photoIds: saved, count: sortOrder, verifications };
}

async function updatePhotoMeta(memberId, photoId, patch) {
  const row = await db.findMemberPhoto(memberId, photoId);
  if (!row) return { error: '照片不存在' };

  const safePatch = {};
  if (patch.faceVerified !== undefined) safePatch.faceVerified = patch.faceVerified;
  if (patch.verifyScore !== undefined) safePatch.verifyScore = patch.verifyScore;
  if (patch.appearanceScore !== undefined) {
    safePatch.appearanceScore = patch.appearanceScore;
    safePatch.appearanceScoreSource = patch.appearanceScoreSource || 'manual';
  }

  const updated = await db.updateMemberPhotoMeta(memberId, photoId, safePatch);
  if (!updated) return { error: '更新失败' };

  return { ok: true, photo: updated };
}

async function deletePhoto(memberId, photoId) {
  const row = await db.findMemberPhoto(memberId, photoId);
  if (!row) return { error: '照片不存在' };

  const fullPath = photoFilePath(memberId, row.filename);
  try {
    if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
  } catch (_) {}
  photoThumb.removeThumbsForPhoto(memberDir(memberId), photoId);

  await db.deleteMemberPhoto(memberId, photoId);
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

async function servePhotoFile(memberId, photoId, req, res) {
  const memberAccess = require('./member-access');
  const access = await memberAccess.canReadPhotoFile(req, memberId, photoId);
  if (!access.ok) {
    return {
      error: access.error || '无权查看照片',
      status: access.status || 401,
      code: access.code || 'AUTH_REQUIRED',
    };
  }

  const row = await db.findMemberPhoto(memberId, photoId);
  if (!row) return { error: '照片不存在', status: 404 };

  const fullPath = path.resolve(photoFilePath(memberId, row.filename));
  if (!fs.existsSync(fullPath)) return { error: '文件已丢失', status: 404 };

  const thumbWidth = photoThumb.normalizeThumbWidth(req.query?.w);
  if (thumbWidth) {
    const memberPhotoDir = memberDir(memberId);
    let thumbFile = photoThumb.getThumbIfExists(
      fullPath,
      memberPhotoDir,
      photoId,
      thumbWidth,
    );
    if (!thumbFile) {
      thumbFile = photoThumb.getOrCreateThumb(fullPath, memberPhotoDir, photoId, thumbWidth);
      if (!thumbFile) {
        photoThumb.warmThumbsAsync(fullPath, memberPhotoDir, photoId, [thumbWidth]);
      }
    }
    if (thumbFile) {
      setImageCacheHeaders(res, thumbFile, THUMB_CACHE_MAX_AGE, true);
      res.type('image/jpeg');
      res.sendFile(path.resolve(thumbFile), { dotfiles: 'allow' });
      return { ok: true };
    }
  }

  setImageCacheHeaders(res, fullPath, ORIGINAL_CACHE_MAX_AGE, false);
  res.type(row.mime_type || 'application/octet-stream');
  res.sendFile(fullPath, { dotfiles: 'allow' });
  return { ok: true };
}

module.exports = {
  UPLOADS_DIR,
  MAX_PHOTOS_PER_MEMBER,
  ensureUploadsRoot,
  listPhotos,
  getPhotoRecord,
  uploadMiddleware,
  addPhotos,
  updatePhotoMeta,
  scorePhotoFromDisk,
  scoreUnscoredPhotos,
  syncMemberAppearanceFromPhotos,
  deletePhoto,
  deleteAllMemberPhotos,
  servePhotoFile,
  mapPhotoRow,
  inferUploadSource,
  uploadSourceLabel,
  buildFilePath,
  buildFileUrl,
  buildAbsoluteFileUrl,
  publicBaseUrl,
  photoCacheVersion,
  THUMB_CACHE_MAX_AGE,
  ORIGINAL_CACHE_MAX_AGE,
};
