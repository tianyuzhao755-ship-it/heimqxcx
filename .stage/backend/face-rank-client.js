/**
 * 可选：调用本地 face_rank 服务（https://github.com/koala9527/face_rank）
 * 设置 FACE_RANK_URL=http://127.0.0.1:5000 后启用；未配置或调用失败时由 photo-beauty-score 回退本地算法。
 *
 * face_rank 流程：dlib 人脸检测 → 128 维 face_encoding → Keras CNN → raw×2（约 2–8 分）
 */
const FACE_RANK_URL = String(process.env.FACE_RANK_URL || '').replace(/\/$/, '');
const FACE_RANK_TIMEOUT_MS = Math.max(3000, parseInt(process.env.FACE_RANK_TIMEOUT_MS || '12000', 10) || 12000);

function isEnabled() {
  return !!FACE_RANK_URL;
}

/** face_rank 原始分（约 2–8）映射为展示分 35–76 */
function mapFaceRankRawToDisplay(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  const t = Math.max(0, Math.min(1, (n - 2) / 5.5));
  return Math.round(Math.max(35, Math.min(76, 40 + t * 32)));
}

function extForMime(mimeType) {
  const m = String(mimeType || '').toLowerCase();
  if (m.includes('png')) return '.png';
  if (m.includes('webp')) return '.webp';
  return '.jpg';
}

/**
 * @returns {Promise<{ raw: number, display: number } | null>}
 */
async function scoreWithFaceRank(buffer, mimeType) {
  if (!isEnabled() || !buffer?.length) return null;

  const form = new FormData();
  const blob = new Blob([buffer], { type: mimeType || 'image/jpeg' });
  form.append('file', blob, `photo${extForMime(mimeType)}`);

  let res;
  try {
    res = await fetch(`${FACE_RANK_URL}/predict`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(FACE_RANK_TIMEOUT_MS),
    });
  } catch (_) {
    return null;
  }

  if (!res.ok) return null;

  const text = String(await res.text()).trim();
  if (!text || /未识别|失败|error/i.test(text)) return null;

  const raw = Number(text);
  if (!Number.isFinite(raw) || raw <= 0) return null;

  const display = mapFaceRankRawToDisplay(raw);
  if (display == null) return null;

  return { raw, display };
}

module.exports = {
  isEnabled,
  mapFaceRankRawToDisplay,
  scoreWithFaceRank,
};
