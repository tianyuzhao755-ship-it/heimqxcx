/**
 * 照片上传前压缩 — 默认保持分辨率，仅缩小体积；超过 5MB 再缩边
 */
const PhotoCompress = (() => {
  const TARGET_BYTES = 5 * 1024 * 1024;
  const MAX_SIDE_STEPS = [2200, 1800, 1400, 1100, 900];
  const OPTIMIZE_QUALITIES = [0.92, 0.88, 0.85, 0.82];
  const OPTIMIZE_MIN_SAVE_RATIO = 0.04;

  function shouldNormalizePhoto(file) {
    const type = String(file?.type || '').toLowerCase();
    const name = String(file?.name || '').toLowerCase();
    return type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/i.test(name);
  }

  function replaceExt(name, ext) {
    const base = String(name || 'photo').replace(/\.[^.]+$/, '') || 'photo';
    return `${base}${ext}`;
  }

  function canvasToBlob(canvas, type, quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('照片转换失败，请换一张 JPG 或 PNG 照片再试。'));
      }, type, quality);
    });
  }

  function loadImageFromFile(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('这张照片暂时无法读取，请换一张清晰的 JPG、PNG 或 WebP 照片。'));
      };
      img.src = url;
    });
  }

  async function renderJpegBlob(img, maxSide, quality) {
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const scale = Math.min(1, maxSide / Math.max(w, h));
    const width = Math.max(1, Math.round(w * scale));
    const height = Math.max(1, Math.round(h * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    return canvasToBlob(canvas, 'image/jpeg', quality);
  }

  function blobToFile(blob, originalName) {
    return new File([blob], replaceExt(originalName, '.jpg'), {
      type: 'image/jpeg',
      lastModified: Date.now(),
    });
  }

  async function optimizeImageToJpeg(file) {
    const img = await loadImageFromFile(file);
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const maxSide = Math.max(w, h);

    let best = null;
    for (const quality of OPTIMIZE_QUALITIES) {
      const blob = await renderJpegBlob(img, maxSide, quality);
      if (!best || blob.size < best.size) best = blob;
    }

    if (best && best.size <= TARGET_BYTES) {
      const wasJpeg = /^image\/jpe?g$/i.test(file.type || '');
      if (!wasJpeg && best.size < file.size) return blobToFile(best, file.name);
      if (wasJpeg && best.size < file.size * (1 - OPTIMIZE_MIN_SAVE_RATIO)) {
        return blobToFile(best, file.name);
      }
      if (wasJpeg && file.size <= TARGET_BYTES) return file;
    }

    for (const side of MAX_SIDE_STEPS) {
      for (let quality = 0.92; quality >= 0.5; quality -= 0.06) {
        const blob = await renderJpegBlob(img, side, quality);
        if (!best || blob.size < best.size) best = blob;
        if (blob.size <= TARGET_BYTES) return blobToFile(blob, file.name);
      }
    }

    if (best) return blobToFile(best, file.name);
    const fallback = await renderJpegBlob(img, 900, 0.5);
    return blobToFile(fallback, file.name);
  }

  async function normalizeImageToJpeg(file) {
    return optimizeImageToJpeg(file);
  }

  async function normalizePhotoFile(file) {
    if (!file?.size) throw new Error('这张照片是空的，请重新选择。');
    if (!shouldNormalizePhoto(file)) return file;
    return normalizeImageToJpeg(file);
  }

  async function normalizePhotoFiles(files) {
    const list = Array.from(files || []).filter((f) => f && f.size > 0);
    return Promise.all(list.map(normalizePhotoFile));
  }

  return {
    TARGET_BYTES,
    shouldNormalizePhoto,
    normalizePhotoFile,
    normalizePhotoFiles,
  };
})();

const PhotoLazy = (() => {
  const PLACEHOLDER = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  const BATCH_SIZE = 6;
  let observer = null;
  let pending = [];
  let flushScheduled = false;

  function flushBatch() {
    flushScheduled = false;
    const batch = pending.splice(0, BATCH_SIZE);
    for (const img of batch) {
      const src = img.dataset.src;
      if (!src || img.dataset.loaded === '1') continue;
      img.dataset.loaded = '1';
      img.src = src;
      img.removeAttribute('data-src');
      observer?.unobserve(img);
    }
    if (pending.length) scheduleFlush();
  }

  function scheduleFlush() {
    if (flushScheduled) return;
    flushScheduled = true;
    requestAnimationFrame(flushBatch);
  }

  function ensureObserver() {
    if (observer || typeof IntersectionObserver === 'undefined') return observer;
    observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        pending.push(entry.target);
      }
      if (pending.length) scheduleFlush();
    }, { rootMargin: '240px 0px', threshold: 0.01 });
    return observer;
  }

  function observe(root) {
    const scope = root || document;
    const imgs = scope.querySelectorAll('img[data-src]:not([data-loaded])');
    if (!imgs.length) return;
    const io = ensureObserver();
    if (!io) {
      imgs.forEach((img) => {
        const src = img.dataset.src;
        if (src) {
          img.src = src;
          img.dataset.loaded = '1';
          img.removeAttribute('data-src');
        }
      });
      return;
    }
    imgs.forEach((img) => {
      if (!img.getAttribute('src')) img.src = PLACEHOLDER;
      io.observe(img);
    });
  }

  function avatarImgAttrs(thumbUrl, opts = {}) {
    const w = opts.width || 52;
    const h = opts.height || 52;
    const src = thumbUrl
      ? ` data-src="${String(thumbUrl).replace(/"/g, '&quot;')}" src="${PLACEHOLDER}"`
      : '';
    return `${src} alt="" class="mq-img-lazy${opts.className ? ` ${opts.className}` : ''}" loading="lazy" decoding="async" width="${w}" height="${h}" fetchpriority="low"`;
  }

  return { PLACEHOLDER, observe, avatarImgAttrs };
})();

if (typeof window !== 'undefined') {
  window.PhotoCompress = PhotoCompress;
  window.PhotoLazy = PhotoLazy;
}
