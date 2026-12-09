const fs = require('fs');
const path = require('path');
const multer = require('multer');
const publicBaseUrlUtil = require('./public-base-url');

const UPLOADS_DIR = path.resolve(process.env.UPLOADS_DIR || path.join(__dirname, '..', 'uploads'));
const MAX_FILE_SIZE = 5 * 1024 * 1024;
const MAX_GALLERY = 9;
const ALLOWED_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const EXT_BY_MIME = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

function ensureUploadsRoot() {
  fs.mkdirSync(path.join(UPLOADS_DIR, 'social-activities'), { recursive: true });
}

function activityDir(activityId) {
  return path.join(UPLOADS_DIR, 'social-activities', String(activityId || '').trim());
}

function coverPath(activityId, ext) {
  return path.join(activityDir(activityId), `cover${ext || '.jpg'}`);
}

function galleryPath(activityId, index, ext) {
  return path.join(activityDir(activityId), `img-${index}${ext || '.jpg'}`);
}

function sniffMime(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

function normalizeMime(file) {
  const raw = (file.mimetype || '').toLowerCase().split(';')[0].trim();
  if (ALLOWED_MIMES.has(raw)) return raw === 'image/jpg' ? 'image/jpeg' : raw;
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  const sniffed = sniffMime(file.buffer);
  if (sniffed) return sniffed;
  return null;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE, files: 1 },
  fileFilter(req, file, cb) {
    const mime = (file.mimetype || '').toLowerCase();
    if (ALLOWED_MIMES.has(mime) || /^image\//i.test(mime)) {
      cb(null, true);
      return;
    }
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
      cb(null, true);
      return;
    }
    if (!mime || mime === 'application/octet-stream') {
      cb(null, true);
      return;
    }
    cb(new Error('请上传 JPG、PNG 或 WebP 格式的图片'));
  },
});

function uploadMiddleware() {
  return upload.single('cover');
}

function uploadImageMiddleware() {
  return upload.single('image');
}

function validateImageFile(file) {
  if (!file) return { error: '请选择图片' };
  const mimeType = normalizeMime(file);
  if (!mimeType) return { error: '请上传 JPG、PNG 或 WebP 图片' };
  if (!file.buffer?.length) return { error: '图片为空，请重新选择' };
  if (file.size > MAX_FILE_SIZE) return { error: '图片请控制在 5MB 以内' };
  return { mimeType, ext: EXT_BY_MIME[mimeType] || '.jpg' };
}

function writeImageBuffer(targetPath, buffer) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, buffer);
}

function publicBaseUrl(req) {
  return publicBaseUrlUtil.resolvePublicBaseUrl(req);
}

function buildImageUrl(req, activityId, index) {
  const id = String(activityId || '').trim();
  if (!id || !index) return null;
  return `${publicBaseUrl(req)}/api/social-activities/${encodeURIComponent(id)}/images/${index}`;
}

function listGalleryFiles(activityId) {
  const id = String(activityId || '').trim();
  if (!id) return [];
  const dir = activityDir(id);
  if (!fs.existsSync(dir)) return [];
  const items = [];
  for (let index = 1; index <= MAX_GALLERY; index += 1) {
    for (const ext of ['.jpg', '.jpeg', '.png', '.webp']) {
      const p = galleryPath(id, index, ext);
      if (fs.existsSync(p)) {
        const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
        items.push({ index, path: p, mime, ext });
        break;
      }
    }
  }
  return items.sort((a, b) => a.index - b.index);
}

function listImageUrls(req, activityId) {
  const gallery = listGalleryFiles(activityId);
  if (gallery.length) {
    return gallery.map((item) => buildImageUrl(req, activityId, item.index)).filter(Boolean);
  }
  const cover = findCoverFile(activityId);
  if (cover && req) return [buildCoverUrl(req, activityId)];
  if (cover) return [`/api/social-activities/${encodeURIComponent(activityId)}/cover`];
  return [];
}

function nextGalleryIndex(activityId) {
  const list = listGalleryFiles(activityId);
  if (list.length >= MAX_GALLERY) return null;
  const used = new Set(list.map((item) => item.index));
  for (let index = 1; index <= MAX_GALLERY; index += 1) {
    if (!used.has(index)) return index;
  }
  return null;
}

function syncCoverFromGallery(activityId, index, ext, mimeType) {
  if (index !== 1) return null;
  const id = String(activityId || '').trim();
  for (const oldExt of ['.jpg', '.jpeg', '.png', '.webp']) {
    const old = coverPath(id, oldExt);
    if (fs.existsSync(old)) fs.unlinkSync(old);
  }
  const src = galleryPath(id, 1, ext);
  const target = coverPath(id, ext);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, target);
  }
  return {
    coverImage: `cover${ext}`,
    coverMime: mimeType,
  };
}

async function saveGalleryImage(activityId, file) {
  const id = String(activityId || '').trim();
  if (!id) return { error: '活动 ID 无效' };
  const validated = validateImageFile(file);
  if (validated.error) return validated;
  const index = nextGalleryIndex(id);
  if (!index) return { error: `最多上传 ${MAX_GALLERY} 张图片` };

  ensureUploadsRoot();
  const dir = activityDir(id);
  fs.mkdirSync(dir, { recursive: true });
  const { mimeType, ext } = validated;
  for (const oldExt of ['.jpg', '.jpeg', '.png', '.webp']) {
    const old = galleryPath(id, index, oldExt);
    if (fs.existsSync(old)) fs.unlinkSync(old);
  }
  const target = galleryPath(id, index, ext);
  writeImageBuffer(target, file.buffer);
  const coverPatch = syncCoverFromGallery(id, index, ext, mimeType);
  return {
    index,
    imageUrl: `/api/social-activities/${encodeURIComponent(id)}/images/${index}`,
    coverPatch,
  };
}

function findGalleryFile(activityId, index) {
  const id = String(activityId || '').trim();
  const slot = parseInt(index, 10);
  if (!id || !Number.isFinite(slot) || slot < 1 || slot > MAX_GALLERY) return null;
  for (const ext of ['.jpg', '.jpeg', '.png', '.webp']) {
    const p = galleryPath(id, slot, ext);
    if (fs.existsSync(p)) {
      const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
      return { path: p, mime, ext, index: slot };
    }
  }
  return null;
}

function serveGalleryImage(activityId, index, res) {
  const found = findGalleryFile(activityId, index);
  if (!found) return { error: '图片不存在', status: 404 };
  res.setHeader('Content-Type', found.mime);
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(path.resolve(found.path));
  return { ok: true };
}

function deleteGalleryImage(activityId, index) {
  const id = String(activityId || '').trim();
  const slot = parseInt(index, 10);
  if (!id || !Number.isFinite(slot) || slot < 1 || slot > MAX_GALLERY) {
    return { error: '图片序号无效' };
  }
  let removed = false;
  for (const ext of ['.jpg', '.jpeg', '.png', '.webp']) {
    const p = galleryPath(id, slot, ext);
    if (fs.existsSync(p)) {
      fs.unlinkSync(p);
      removed = true;
    }
  }
  if (!removed) return { error: '图片不存在', notFound: true };
  if (slot === 1) {
    for (const ext of ['.jpg', '.jpeg', '.png', '.webp']) {
      const p = coverPath(id, ext);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
    const next = listGalleryFiles(id)[0];
    if (next) syncCoverFromGallery(id, next.index, next.ext, next.mime);
  }
  return { ok: true, index: slot };
}

function deleteAllGalleryImages(activityId) {
  const id = String(activityId || '').trim();
  if (!id) return;
  for (let index = 1; index <= MAX_GALLERY; index += 1) {
    for (const ext of ['.jpg', '.jpeg', '.png', '.webp']) {
      const p = galleryPath(id, index, ext);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
  }
  for (const ext of ['.jpg', '.jpeg', '.png', '.webp']) {
    const p = coverPath(id, ext);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
}

/**
 * 按展示顺序重排图库，indices 为当前各张图的 slot 序号（可乱序、可有空洞）
 * 重排后压缩为 img-1 … img-n，并同步封面
 */
function reorderGalleryImages(activityId, indices) {
  const id = String(activityId || '').trim();
  if (!id) return { error: '活动 ID 无效' };
  const order = (indices || [])
    .map((n) => parseInt(n, 10))
    .filter((n) => Number.isFinite(n) && n >= 1 && n <= MAX_GALLERY);
  const current = listGalleryFiles(id);
  if (!current.length) return { error: '暂无图片' };
  if (!order.length || order.length !== current.length) {
    return { error: '图片数量不匹配' };
  }
  const currentSet = new Set(current.map((item) => item.index));
  if (new Set(order).size !== order.length) {
    return { error: '排序参数无效' };
  }
  for (const idx of order) {
    if (!currentSet.has(idx)) return { error: '包含无效图片序号' };
  }

  const buffers = new Map();
  for (const item of current) {
    buffers.set(item.index, {
      buffer: fs.readFileSync(item.path),
      mime: item.mime,
      ext: item.ext,
    });
  }

  deleteAllGalleryImages(id);
  ensureUploadsRoot();
  fs.mkdirSync(activityDir(id), { recursive: true });

  for (let newSlot = 1; newSlot <= order.length; newSlot += 1) {
    const oldIndex = order[newSlot - 1];
    const data = buffers.get(oldIndex);
    if (!data) return { error: '排序失败' };
    writeImageBuffer(galleryPath(id, newSlot, data.ext), data.buffer);
  }

  const first = listGalleryFiles(id)[0];
  let coverPatch = null;
  if (first) {
    coverPatch = syncCoverFromGallery(id, 1, first.ext, first.mime);
  }
  return {
    ok: true,
    coverPatch,
    indices: listGalleryFiles(id).map((item) => item.index),
  };
}

async function saveCover(activityId, file) {
  const id = String(activityId || '').trim();
  if (!id) return { error: '活动 ID 无效' };
  const validated = validateImageFile(file);
  if (validated.error) return validated;

  ensureUploadsRoot();
  const dir = activityDir(id);
  fs.mkdirSync(dir, { recursive: true });
  const { mimeType, ext } = validated;
  for (const oldExt of ['.jpg', '.jpeg', '.png', '.webp']) {
    const old = coverPath(id, oldExt);
    if (fs.existsSync(old)) fs.unlinkSync(old);
  }
  const target = coverPath(id, ext);
  writeImageBuffer(target, file.buffer);

  for (const oldExt of ['.jpg', '.jpeg', '.png', '.webp']) {
    const old = galleryPath(id, 1, oldExt);
    if (fs.existsSync(old)) fs.unlinkSync(old);
  }
  writeImageBuffer(galleryPath(id, 1, ext), file.buffer);

  return {
    coverImage: `cover${ext}`,
    coverMime: mimeType,
    index: 1,
  };
}

function findCoverFile(activityId) {
  const id = String(activityId || '').trim();
  if (!id) return null;
  for (const ext of ['.jpg', '.jpeg', '.png', '.webp']) {
    const p = coverPath(id, ext);
    if (fs.existsSync(p)) {
      const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
      return { path: p, mime };
    }
  }
  return null;
}

function resolveGalleryMeta(activityId) {
  const id = String(activityId || '').trim();
  if (!id) {
    return { imageItems: [], imageUrls: [], coverUrl: null };
  }
  const gallery = listGalleryFiles(id);
  const imageItems = gallery.map((item) => ({
    index: item.index,
    url: `/api/social-activities/${encodeURIComponent(id)}/images/${item.index}`,
  }));
  const imageUrls = imageItems.map((item) => item.url);
  const coverUrl = imageUrls[0]
    || (findCoverFile(id) ? `/api/social-activities/${encodeURIComponent(id)}/cover` : null);
  return { imageItems, imageUrls, coverUrl };
}

function serveCover(activityId, res) {
  const id = String(activityId || '').trim();
  const gallery = listGalleryFiles(id);
  if (gallery.length) {
    return serveGalleryImage(id, gallery[0].index, res);
  }
  const found = findCoverFile(activityId);
  if (!found) return { error: '封面不存在', status: 404 };
  res.setHeader('Content-Type', found.mime);
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(path.resolve(found.path));
  return { ok: true };
}

function deleteCover(activityId) {
  deleteAllGalleryImages(activityId);
  const id = String(activityId || '').trim();
  if (!id) return;
  for (const ext of ['.jpg', '.jpeg', '.png', '.webp']) {
    const p = coverPath(id, ext);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
  const dir = activityDir(id);
  if (fs.existsSync(dir)) {
    try { fs.rmdirSync(dir); } catch (_) {}
  }
}

function buildCoverUrl(req, activityId) {
  const id = String(activityId || '').trim();
  if (!id) return null;
  const gallery = listGalleryFiles(id);
  if (gallery.length) return buildImageUrl(req, id, gallery[0].index);
  return `${publicBaseUrl(req)}/api/social-activities/${encodeURIComponent(id)}/cover`;
}

module.exports = {
  UPLOADS_DIR,
  MAX_GALLERY,
  ensureUploadsRoot,
  uploadMiddleware,
  uploadImageMiddleware,
  validateImageFile,
  buildCoverUrl,
  buildImageUrl,
  resolveGalleryMeta,
  listGalleryFiles,
  listImageUrls,
  saveCover,
  saveGalleryImage,
  serveCover,
  serveGalleryImage,
  deleteCover,
  deleteGalleryImage,
  deleteAllGalleryImages,
  reorderGalleryImages,
  findCoverFile,
  findGalleryFile,
};
