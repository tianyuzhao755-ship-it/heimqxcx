/**
 * 会员照片缩略图 — 磁盘缓存，供列表头像与小图预览
 */
const fs = require('fs');
const path = require('path');
const { resizeImageBuffer, sniffMime } = require('./photo-compress');

const THUMB_MAX_WIDTH = 480;
const THUMB_DEFAULT_WIDTH = 128;
const THUMB_DRAWER_WIDTH = 320;

function thumbFilename(photoId, width) {
  return `thumb_${photoId}_${width}.jpg`;
}

function thumbPathFor(memberDir, photoId, width) {
  return path.join(memberDir, thumbFilename(photoId, width));
}

function normalizeThumbWidth(width) {
  const n = parseInt(width, 10);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(THUMB_MAX_WIDTH, Math.max(32, n));
}

function removeThumbsForPhoto(memberDir, photoId) {
  if (!memberDir || !photoId || !fs.existsSync(memberDir)) return;
  try {
    for (const name of fs.readdirSync(memberDir)) {
      if (
        name.startsWith(`thumb_${photoId}_`)
        || name.startsWith(`.thumb_${photoId}_`)
      ) {
        fs.unlinkSync(path.join(memberDir, name));
      }
    }
  } catch (_) {}
}

function createThumbFromFile(sourcePath, destPath, width) {
  const buf = fs.readFileSync(sourcePath);
  const ext = path.extname(sourcePath).toLowerCase();
  const mime = ext === '.png' ? 'image/png'
    : ext === '.webp' ? 'image/webp'
      : sniffMime(buf) || 'image/jpeg';
  const out = resizeImageBuffer(buf, mime, width, 0.8);
  if (!out?.length) return false;
  fs.writeFileSync(destPath, out);
  return true;
}

function getThumbIfExists(sourcePath, memberDir, photoId, width) {
  const w = normalizeThumbWidth(width) || THUMB_DEFAULT_WIDTH;
  const candidates = [
    thumbPathFor(memberDir, photoId, w),
    path.join(memberDir, `.thumb_${photoId}_${w}.jpg`),
  ];
  try {
    const srcM = fs.statSync(sourcePath).mtimeMs;
    for (const dest of candidates) {
      if (!fs.existsSync(dest)) continue;
      const dstM = fs.statSync(dest).mtimeMs;
      if (dstM >= srcM) return dest;
    }
  } catch (_) {}
  return null;
}

function getOrCreateThumb(sourcePath, memberDir, photoId, width) {
  const w = normalizeThumbWidth(width) || THUMB_DEFAULT_WIDTH;
  const dest = thumbPathFor(memberDir, photoId, w);
  try {
    if (fs.existsSync(dest)) {
      const srcM = fs.statSync(sourcePath).mtimeMs;
      const dstM = fs.statSync(dest).mtimeMs;
      if (dstM >= srcM) return dest;
    }
    if (createThumbFromFile(sourcePath, dest, w)) return dest;
  } catch (_) {}
  return null;
}

function warmThumbsAsync(sourcePath, memberDir, photoId, widths = [128, 320]) {
  setImmediate(() => {
    for (const w of widths) {
      try {
        getOrCreateThumb(sourcePath, memberDir, photoId, w);
      } catch (_) {}
    }
  });
}

module.exports = {
  THUMB_DEFAULT_WIDTH,
  THUMB_DRAWER_WIDTH,
  THUMB_MAX_WIDTH,
  normalizeThumbWidth,
  getThumbIfExists,
  getOrCreateThumb,
  warmThumbsAsync,
  removeThumbsForPhoto,
};
