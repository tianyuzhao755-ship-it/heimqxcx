const crypto = require('crypto');
const db = require('../db');
const config = require('./config');
const visionAdapter = require('./vision-adapter');
const dimensions = require('./dimensions');
const scorer = require('./scorer');

function imageHash(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function formatAnalysisRow(row, extra = {}) {
  if (!row) return null;
  const details = typeof row.details === 'string'
    ? JSON.parse(row.details)
    : (row.details || {});
  return {
    ok: true,
    beautyScore: Number(row.beauty_score),
    details,
    imageHash: row.image_hash,
    portraitOk: !!row.portrait_ok,
    provider: row.provider || config.getProvider(),
    analyzedAt: row.analyzed_at?.toISOString?.() || row.analyzed_at,
    photoId: row.photo_id,
    memberId: row.member_id,
    fromCache: !!extra.fromCache,
  };
}

async function saveAnalysis(memberId, photoId, payload) {
  const row = await db.upsertPhotoBeautyAnalysis({
    photoId,
    memberId,
    imageHash: payload.imageHash,
    beautyScore: payload.beautyScore,
    details: payload.details,
    portraitOk: payload.portraitOk,
    provider: payload.provider || config.getProvider(),
  });

  await db.updateMemberPhotoMeta(memberId, photoId, {
    appearanceScore: Math.round(payload.beautyScore),
    appearanceScoreSource: 'ai',
    verifyScore: payload.portraitScore || 0,
  });

  return row;
}

/**
 * 分析图片 buffer；可选绑定 photoId 并持久化
 * @param {Buffer} buffer
 * @param {string} mimeType
 * @param {{ memberId?: string, photoId?: string, force?: boolean, portraitScore?: number }} opts
 */
async function analyzeBuffer(buffer, mimeType, opts = {}) {
  if (!config.isEnabled()) {
    return { ok: false, error: '颜值评分模块已关闭', code: 'DISABLED' };
  }

  const hash = imageHash(buffer);
  const force = !!opts.force;

  if (!force) {
    const cached = await db.findBeautyAnalysisByImageHash(hash);
    if (cached) {
      if (opts.photoId && opts.memberId && cached.photo_id !== opts.photoId) {
        await saveAnalysis(opts.memberId, opts.photoId, {
          imageHash: hash,
          beautyScore: Number(cached.beauty_score),
          details: cached.details,
          portraitOk: cached.portrait_ok,
          portraitScore: 0,
          provider: cached.provider,
        });
      }
      return formatAnalysisRow(cached, { fromCache: true });
    }
  }

  const vision = await visionAdapter.extractFeatures(buffer, mimeType);
  if (!vision.ok) {
    return {
      ok: false,
      error: vision.error || '人脸分析失败',
      code: vision.code || 'ANALYSIS_FAILED',
      portraitOk: !!vision.portraitOk,
      portraitScore: vision.portraitScore || 0,
    };
  }

  const detailScores = dimensions.computeDimensionScores(vision.analysis);
  const beautyScore = scorer.computeBeautyScore(detailScores);
  const payload = {
    imageHash: hash,
    beautyScore,
    details: detailScores,
    portraitOk: true,
    portraitScore: vision.portraitScore || 0,
    provider: config.getProvider(),
  };

  if (opts.photoId && opts.memberId) {
    const row = await saveAnalysis(opts.memberId, opts.photoId, payload);
    return formatAnalysisRow(row, { fromCache: false });
  }

  return {
    ok: true,
    ...payload,
    analyzedAt: new Date().toISOString(),
    fromCache: false,
  };
}

async function analyzeMemberPhoto(memberId, photoId, opts = {}) {
  const row = await db.findMemberPhoto(memberId, photoId);
  if (!row) return { ok: false, error: '照片不存在', code: 'NOT_FOUND' };

  if (!opts.force) {
    const existing = await db.findBeautyAnalysisByPhotoId(photoId);
    if (existing && existing.image_hash) {
      return formatAnalysisRow(existing, { fromCache: true });
    }
  }

  const fs = require('fs');
  const path = require('path');
  const memberPhotos = require('../member-photos');
  const fullPath = path.join(
    memberPhotos.UPLOADS_DIR,
    'members',
    memberId,
    row.filename
  );
  if (!fs.existsSync(fullPath)) {
    return { ok: false, error: '照片文件已丢失', code: 'FILE_MISSING' };
  }

  const buffer = fs.readFileSync(fullPath);
  return analyzeBuffer(buffer, row.mime_type, {
    memberId,
    photoId,
    force: opts.force,
  });
}

async function getPhotoAnalysis(memberId, photoId) {
  const row = await db.findBeautyAnalysisByPhotoId(photoId);
  if (!row || row.member_id !== memberId) {
    return { ok: false, error: '尚未分析', code: 'NOT_ANALYZED' };
  }
  return formatAnalysisRow(row, { fromCache: true });
}

async function getMemberBestAnalysis(memberId) {
  const row = await db.findBestBeautyAnalysisForMember(memberId);
  if (!row) return null;
  return formatAnalysisRow(row, { fromCache: true });
}

module.exports = {
  imageHash,
  analyzeBuffer,
  analyzeMemberPhoto,
  getPhotoAnalysis,
  getMemberBestAnalysis,
  formatAnalysisRow,
};
