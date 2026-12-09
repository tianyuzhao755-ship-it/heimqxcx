const fs = require('fs');
const path = require('path');
const multer = require('multer');
const db = require('./db');
const { optimizePhotoBuffer } = require('./photo-compress');

const UPLOADS_DIR = path.resolve(process.env.UPLOADS_DIR || path.join(__dirname, '..', 'uploads'));
const MAX_FILE_SIZE = 8 * 1024 * 1024;
const ALLOWED_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf']);
const EXT_BY_MIME = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
};

const KINDS = {
  id_card: { label: '实名认证', title: '身份证' },
  education: { label: '学历认证', title: '学历证件' },
  social_security: { label: '社保认证', title: '社保截图' },
  other_proof: { label: '其它证明', title: '其它（财产等）证明', hasNotes: true },
};

const MATERIAL_KIND_ORDER = ['id_card', 'education', 'social_security', 'other_proof'];

function normalizeKind(kind) {
  const k = String(kind || '').trim();
  return KINDS[k] ? k : null;
}

function hasMaterialFile(row) {
  return !!(row?.filename);
}

function hasMaterialContent(row) {
  if (!row) return false;
  if (hasMaterialFile(row)) return true;
  if (row.kind === 'other_proof' && String(row.notes || '').trim()) return true;
  return false;
}

function ensureUploadsRoot() {
  fs.mkdirSync(path.join(UPLOADS_DIR, 'members'), { recursive: true });
}

function materialsDir(memberId) {
  return path.join(UPLOADS_DIR, 'members', memberId, 'materials');
}

function diskFilename(kind, mimeType) {
  return `${kind}${EXT_BY_MIME[mimeType] || '.bin'}`;
}

function materialFilePath(memberId, filename) {
  return path.join(materialsDir(memberId), filename);
}

function buildFilePath(memberId, kind) {
  return `/api/members/${encodeURIComponent(memberId)}/materials/${encodeURIComponent(kind)}/file`;
}

function buildFileUrl(memberId, kind) {
  return buildFilePath(memberId, kind);
}

function mapMaterialRow(row) {
  if (!row) return null;
  const kind = row.kind;
  const meta = KINDS[kind] || { label: kind, title: kind };
  const hasFile = hasMaterialFile(row);
  return {
    kind,
    label: meta.label,
    title: meta.title,
    hasNotes: !!meta.hasNotes,
    url: hasFile ? buildFileUrl(row.member_id, kind) : null,
    mimeType: row.mime_type || null,
    sizeBytes: row.size_bytes || 0,
    notes: row.notes || '',
    hasFile,
    uploadedAt: row.uploaded_at?.toISOString?.() || row.uploaded_at,
    uploadedBy: row.uploaded_by || 'admin',
  };
}

function summaryFromRows(rows) {
  const byKind = new Map((rows || []).map((r) => [r.kind, r]));
  return {
    idCard: hasMaterialContent(byKind.get('id_card')),
    education: hasMaterialContent(byKind.get('education')),
    socialSecurity: hasMaterialContent(byKind.get('social_security')),
    otherProof: hasMaterialContent(byKind.get('other_proof')),
  };
}

async function listMaterials(memberId, req) {
  const rows = await db.listMemberMaterials(memberId);
  const items = rows.map((row) => mapMaterialRow(row));
  return {
    memberId,
    summary: summaryFromRows(rows),
    items,
  };
}

function uploadMiddleware() {
  return multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_FILE_SIZE, files: 1 },
    fileFilter(_req, file, cb) {
      const mime = (file.mimetype || '').toLowerCase().split(';')[0].trim();
      if (ALLOWED_MIMES.has(mime) || mime === 'image/jpg') return cb(null, true);
      cb(new Error('仅支持 JPG / PNG / WebP / PDF'));
    },
  }).single('file');
}

async function upsertMaterial(memberId, kind, file, opts = {}) {
  const safeKind = normalizeKind(kind);
  if (!safeKind) return { error: '无效的材料类型' };
  if (!file?.buffer?.length) return { error: '请选择文件' };

  let mime = (file.mimetype || '').toLowerCase().split(';')[0].trim();
  if (mime === 'image/jpg') mime = 'image/jpeg';
  if (!ALLOWED_MIMES.has(mime)) return { error: '仅支持 JPG / PNG / WebP / PDF' };

  let uploadBuffer = file.buffer;
  let uploadMime = mime;
  if (mime !== 'application/pdf') {
    const optimized = optimizePhotoBuffer(file.buffer, mime);
    uploadBuffer = optimized.buffer;
    uploadMime = optimized.mimeType || mime;
    if (uploadMime === 'image/jpg') uploadMime = 'image/jpeg';
  }

  const existing = await db.findMemberMaterial(memberId, safeKind);
  const filename = diskFilename(safeKind, uploadMime);
  const dir = materialsDir(memberId);
  fs.mkdirSync(dir, { recursive: true });
  const fullPath = materialFilePath(memberId, filename);

  if (existing?.filename && existing.filename !== filename) {
    try {
      const oldPath = materialFilePath(memberId, existing.filename);
      if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
    } catch (_) {}
  }

  fs.writeFileSync(fullPath, uploadBuffer);
  const row = await db.upsertMemberMaterial({
    member_id: memberId,
    kind: safeKind,
    filename,
    mime_type: uploadMime,
    size_bytes: uploadBuffer.length,
    uploaded_by: opts.uploadedBy || 'admin',
    notes: existing?.notes || '',
  });
  return { ok: true, material: mapMaterialRow(row) };
}

async function saveMaterialNotes(memberId, kind, notes, opts = {}) {
  const safeKind = normalizeKind(kind);
  if (!safeKind) return { error: '无效的材料类型' };
  if (!KINDS[safeKind]?.hasNotes) return { error: '该材料类型不支持文字说明' };
  const text = String(notes ?? '').trim();
  if (!text) return { error: '请填写说明文字' };
  if (text.length > 2000) return { error: '说明文字请控制在 2000 字以内' };
  const row = await db.upsertMemberMaterialNotes(memberId, safeKind, text, opts.uploadedBy || 'admin');
  return { ok: true, material: mapMaterialRow(row) };
}

async function optimizeMaterialNotes(text) {
  const aiService = require('./ai-service');
  if (!aiService.isConfigured()) {
    return { error: 'AI 服务未配置，请联系管理员', code: 'AI_NOT_CONFIGURED' };
  }
  const raw = String(text || '').trim();
  if (!raw) return { error: '请先输入文字说明' };
  if (raw.length > 2000) return { error: '说明文字请控制在 2000 字以内' };

  const result = await aiService.chat({
    scene: 'material-notes-optimize',
    system: '你是婚恋平台主理人助手。将用户输入的会员财产、资产或其它辅助证明说明，改写为简洁专业、适合内部审核存档的中文表述。保持事实不变，不夸大不编造，200字以内。只输出优化后正文，不要标题、引号或解释。',
    messages: [{ role: 'user', content: raw }],
    temperature: 0.3,
    maxTokens: 512,
  });
  if (!result.ok) {
    return { error: result.error?.message || 'AI 优化失败', code: result.error?.code };
  }
  const optimized = String(result.data?.content || '').trim();
  if (!optimized) return { error: 'AI 未返回有效内容' };
  return { ok: true, text: optimized };
}

async function deleteMaterial(memberId, kind) {
  const safeKind = normalizeKind(kind);
  if (!safeKind) return { error: '无效的材料类型' };
  const row = await db.findMemberMaterial(memberId, safeKind);
  if (!row) return { error: '材料不存在' };
  if (row.filename) {
    const fullPath = materialFilePath(memberId, row.filename);
    try {
      if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
    } catch (_) {}
  }
  await db.deleteMemberMaterial(memberId, safeKind);
  return { ok: true, kind: safeKind };
}

async function serveMaterialFile(memberId, kind, res) {
  const safeKind = normalizeKind(kind);
  if (!safeKind) return { error: '无效的材料类型', status: 400 };
  const row = await db.findMemberMaterial(memberId, safeKind);
  if (!row?.filename) return { error: '材料不存在', status: 404 };
  const fullPath = path.resolve(materialFilePath(memberId, row.filename));
  if (!fs.existsSync(fullPath)) return { error: '文件已丢失', status: 404 };
  res.set('Cache-Control', 'private, max-age=3600');
  res.type(row.mime_type || 'application/octet-stream');
  res.sendFile(fullPath);
  return { ok: true };
}

async function deleteAllMemberMaterials(memberId) {
  const rows = await db.listMemberMaterials(memberId);
  for (const row of rows) {
    if (!row.filename) continue;
    try {
      const fullPath = materialFilePath(memberId, row.filename);
      if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
    } catch (_) {}
  }
  await db.deleteAllMemberMaterials(memberId);
  const dir = materialsDir(memberId);
  try {
    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
  } catch (_) {}
}

module.exports = {
  UPLOADS_DIR,
  KINDS,
  MATERIAL_KIND_ORDER,
  ensureUploadsRoot,
  normalizeKind,
  hasMaterialContent,
  listMaterials,
  uploadMiddleware,
  upsertMaterial,
  saveMaterialNotes,
  optimizeMaterialNotes,
  deleteMaterial,
  serveMaterialFile,
  deleteAllMemberMaterials,
  mapMaterialRow,
  summaryFromRows,
  buildFileUrl,
};
