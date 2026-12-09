/**
 * 服务端照片压缩 — 客户端未压缩时兜底，避免 >5MB 阻断上传
 */
const jpeg = require('jpeg-js');
const { PNG } = require('pngjs');

const TARGET_BYTES = 5 * 1024 * 1024;
const MAX_SIDE_STEPS = [2200, 1800, 1400, 1100, 900];
/** 保持原分辨率重编码 JPEG 的质量阶梯（从高到低，取体积最小且仍高清） */
const OPTIMIZE_QUALITY_STEPS = [0.92, 0.88, 0.85, 0.82];
const OPTIMIZE_MIN_SAVE_RATIO = 0.04;

function isJpegMime(mimeType, buffer) {
  const m = String(mimeType || sniffMime(buffer) || '').toLowerCase();
  return m.includes('jpeg') || m.includes('jpg');
}

function sniffMime(buffer) {
  if (!buffer?.length) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8) return 'image/jpeg';
  if (buffer[0] === 0x89 && buffer[1] === 0x50) return 'image/png';
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

function decodeToRgba(buffer, mimeType) {
  const mime = String(mimeType || '').toLowerCase();
  const sniffed = sniffMime(buffer);
  const type = mime.includes('png') || sniffed === 'image/png' ? 'png' : 'jpeg';

  if (type === 'png') {
    const png = PNG.sync.read(buffer);
    return { width: png.width, height: png.height, data: png.data };
  }

  const decoded = jpeg.decode(buffer, { useTArray: true, maxMemoryUsageInMB: 128 });
  const src = decoded.data;
  const rgbaBytes = decoded.width * decoded.height * 4;
  const data = Buffer.alloc(rgbaBytes);
  if (src.length >= rgbaBytes) {
    Buffer.from(src.subarray(0, rgbaBytes)).copy(data);
  } else {
    for (let i = 0, j = 0; i < src.length; i += 3, j += 4) {
      data[j] = src[i];
      data[j + 1] = src[i + 1];
      data[j + 2] = src[i + 2];
      data[j + 3] = 255;
    }
  }
  return { width: decoded.width, height: decoded.height, data };
}

function downscaleRgba(data, width, height, maxSide) {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const nw = Math.max(8, Math.round(width * scale));
  const nh = Math.max(8, Math.round(height * scale));
  const out = Buffer.alloc(nw * nh * 4);
  for (let y = 0; y < nh; y += 1) {
    for (let x = 0; x < nw; x += 1) {
      const sx = Math.min(width - 1, Math.floor((x / nw) * width));
      const sy = Math.min(height - 1, Math.floor((y / nh) * height));
      const si = (sy * width + sx) * 4;
      const di = (y * nw + x) * 4;
      out[di] = data[si];
      out[di + 1] = data[si + 1];
      out[di + 2] = data[si + 2];
      out[di + 3] = 255;
    }
  }
  return { data: out, width: nw, height: nh };
}

function encodeJpeg(rgba, width, height, quality) {
  const encoded = jpeg.encode({ data: rgba, width, height }, Math.round(quality * 100));
  return Buffer.from(encoded.data);
}

/**
 * 上传优化：保持原始分辨率，重编码为体积更小的 JPEG（PNG/WebP 转 JPEG 不降像素）
 * 仅当体积明显减小或原为非 JPEG 时替换；仍超过 5MB 时回退到 compressPhotoBuffer 缩边
 * @returns {{ buffer: Buffer, mimeType: string, compressed: boolean, optimized?: boolean }}
 */
function optimizePhotoBuffer(buffer, mimeType) {
  if (!buffer?.length) {
    return { buffer, mimeType: mimeType || 'image/jpeg', compressed: false, optimized: false };
  }

  let decoded;
  try {
    decoded = decodeToRgba(buffer, mimeType);
  } catch (_) {
    return { buffer, mimeType: mimeType || sniffMime(buffer) || 'image/jpeg', compressed: false, optimized: false };
  }

  const { width, height, data } = decoded;
  let best = null;
  for (const q of OPTIMIZE_QUALITY_STEPS) {
    const out = encodeJpeg(data, width, height, q);
    if (!best || out.length < best.length) best = out;
  }

  if (!best?.length) {
    return { buffer, mimeType: mimeType || 'image/jpeg', compressed: false, optimized: false };
  }

  if (best.length > TARGET_BYTES) {
    const fallback = compressPhotoBuffer(buffer, mimeType);
    return { ...fallback, optimized: false };
  }

  const wasJpeg = isJpegMime(mimeType, buffer);
  const savesEnough = best.length <= buffer.length * (1 - OPTIMIZE_MIN_SAVE_RATIO);
  if (!wasJpeg || savesEnough) {
    if (best.length < buffer.length) {
      return { buffer: best, mimeType: 'image/jpeg', compressed: true, optimized: true };
    }
  }

  return {
    buffer,
    mimeType: mimeType || sniffMime(buffer) || 'image/jpeg',
    compressed: false,
    optimized: false,
  };
}

/**
 * 超过 5MB 时缩边压缩（兜底）
 * @returns {{ buffer: Buffer, mimeType: string, compressed: boolean }}
 */
function compressPhotoBuffer(buffer, mimeType) {
  if (!buffer?.length || buffer.length <= TARGET_BYTES) {
    return { buffer, mimeType: mimeType || sniffMime(buffer) || 'image/jpeg', compressed: false };
  }

  let decoded;
  try {
    decoded = decodeToRgba(buffer, mimeType);
  } catch (_) {
    return { buffer, mimeType: mimeType || 'application/octet-stream', compressed: false };
  }

  let best = null;
  for (const maxSide of MAX_SIDE_STEPS) {
    const scaled = downscaleRgba(decoded.data, decoded.width, decoded.height, maxSide);
    for (let q = 0.92; q >= 0.5; q -= 0.06) {
      const out = encodeJpeg(scaled.data, scaled.width, scaled.height, q);
      if (!best || out.length < best.length) best = out;
      if (out.length <= TARGET_BYTES) {
        return { buffer: out, mimeType: 'image/jpeg', compressed: true };
      }
    }
  }

  if (best?.length) {
    return { buffer: best, mimeType: 'image/jpeg', compressed: true };
  }
  return { buffer, mimeType: mimeType || 'image/jpeg', compressed: false };
}

/** 缩略图 / 列表头像 — 复用同一套解码与缩放 */
function resizeImageBuffer(buffer, mimeType, maxSide, quality = 0.82) {
  if (!buffer?.length || !maxSide) return null;
  try {
    const decoded = decodeToRgba(buffer, mimeType);
    const scaled = downscaleRgba(decoded.data, decoded.width, decoded.height, maxSide);
    return encodeJpeg(scaled.data, scaled.width, scaled.height, quality);
  } catch (_) {
    return null;
  }
}

module.exports = {
  TARGET_BYTES,
  compressPhotoBuffer,
  optimizePhotoBuffer,
  resizeImageBuffer,
  sniffMime,
};
