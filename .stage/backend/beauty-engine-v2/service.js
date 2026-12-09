const db = require('../db');
const config = require('./config');
const pipeline = require('./pipeline');
const { aggregateMemberBeauty } = require('./layers/member-aggregate');
const { buildConfidenceWarning } = require('./layers/confidence');

function formatPhotoRow(row, extra = {}) {
  if (!row) return null;
  const details = typeof row.details === 'string' ? JSON.parse(row.details) : (row.details || {});
  const raw = typeof row.raw_analysis_json === 'string'
    ? JSON.parse(row.raw_analysis_json)
    : (row.raw_analysis_json || {});
  return {
    ok: true,
    beautyScore: Number(row.beauty_score),
    beautyConfidence: Number(row.beauty_confidence) || 0,
    photoQualityScore: Number(row.photo_quality_score) || 0,
    appearanceImpressionScore: Number(row.appearance_impression_score) || 0,
    styleScore: Number(row.style_score) || 0,
    facialScore: Number(row.facial_score) || 0,
    details,
    rawAnalysis: raw,
    imageHash: row.image_hash,
    portraitOk: !!row.portrait_ok,
    provider: row.provider,
    analysisVersion: row.analysis_version,
    analyzedAt: row.analyzed_at?.toISOString?.() || row.analyzed_at,
    photoId: row.photo_id,
    memberId: row.member_id,
    confidenceWarning: (() => {
      const threshold = config.loadConfig().confidencePenaltyBelow ?? 60;
      const conf = Number(row.beauty_confidence) || 0;
      if (conf >= threshold) return null;
      const pq = raw?.photoQuality || {};
      return buildConfidenceWarning(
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
    })(),
    fromCache: !!extra.fromCache,
  };
}

function formatMemberSummary(row) {
  if (!row) return null;
  const perPhoto = typeof row.per_photo_scores === 'string'
    ? JSON.parse(row.per_photo_scores)
    : (row.per_photo_scores || []);
  return {
    memberId: row.member_id,
    finalBeautyScore: Number(row.final_beauty_score),
    beautyConfidence: Number(row.beauty_confidence) || 0,
    photoCount: row.photo_count || 0,
    aggregateMethod: row.aggregate_method,
    perPhotoScores: perPhoto,
    analysisVersion: row.analysis_version,
    updatedAt: row.updated_at?.toISOString?.() || row.updated_at,
  };
}

async function savePhotoAnalysis(memberId, photoId, result) {
  const row = await db.upsertPhotoBeautyAnalysis({
    photoId,
    memberId,
    imageHash: result.imageHash,
    beautyScore: result.beautyScore,
    beautyConfidence: result.beautyConfidence,
    photoQualityScore: result.photoQualityScore,
    appearanceImpressionScore: result.appearanceImpressionScore,
    styleScore: result.styleScore,
    facialScore: result.facialScore,
    details: result.details,
    rawAnalysisJson: result.rawAnalysis,
    portraitOk: result.portraitOk,
    provider: result.provider,
    analysisVersion: result.analysisVersion,
  });

  if (String(await db.findMemberPhoto(memberId, photoId)?.appearance_score_source || '') !== 'manual') {
    await db.updateMemberPhotoMeta(memberId, photoId, {
      appearanceScore: Math.round(result.beautyScore),
      appearanceScoreSource: 'ai',
      verifyScore: result.portraitScore || 0,
    });
  }

  await refreshMemberBeautySummary(memberId);
  return row;
}

async function refreshMemberBeautySummary(memberId) {
  const rows = await db.listBeautyAnalysisForMember(memberId);
  const agg = aggregateMemberBeauty(rows.map((r) => ({
    photoId: r.photo_id,
    beautyScore: r.beauty_score,
    confidence: r.beauty_confidence,
  })));

  if (!agg.finalBeautyScore) {
    await db.deleteMemberBeautySummary(memberId);
    return null;
  }

  return db.upsertMemberBeautySummary({
    memberId,
    finalBeautyScore: agg.finalBeautyScore,
    beautyConfidence: agg.avgConfidence,
    photoCount: agg.photoCount,
    aggregateMethod: agg.method,
    perPhotoScores: agg.perPhoto,
    analysisVersion: config.getVersion(),
  });
}

async function analyzeBuffer(buffer, mimeType, opts = {}) {
  if (!config.isEnabled()) {
    return { ok: false, error: 'Beauty Engine V2 已关闭', code: 'DISABLED' };
  }

  const hash = pipeline.imageHash(buffer);
  const force = !!opts.force;

  if (!force) {
    const cached = await db.findBeautyAnalysisByImageHash(hash);
    if (cached) {
      if (opts.photoId && opts.memberId && cached.photo_id !== opts.photoId) {
        await db.upsertPhotoBeautyAnalysis({
          photoId: opts.photoId,
          memberId: opts.memberId,
          imageHash: cached.image_hash,
          beautyScore: cached.beauty_score,
          beautyConfidence: cached.beauty_confidence,
          photoQualityScore: cached.photo_quality_score,
          appearanceImpressionScore: cached.appearance_impression_score,
          styleScore: cached.style_score,
          facialScore: cached.facial_score,
          details: typeof cached.details === 'string' ? JSON.parse(cached.details) : cached.details,
          rawAnalysisJson: cached.raw_analysis_json,
          portraitOk: cached.portrait_ok,
          provider: cached.provider,
          analysisVersion: cached.analysis_version,
        });
      }
      return formatPhotoRow(cached, { fromCache: true });
    }
  }

  const result = await pipeline.runPipeline(buffer, mimeType);
  if (!result.beautyScore && result.code) {
    return {
      ok: false,
      error: result.portraitReason || result.error || '分析失败',
      code: result.code || 'ANALYSIS_FAILED',
      portraitOk: !!result.portraitOk,
      portraitScore: result.portraitScore || 0,
    };
  }

  if (opts.photoId && opts.memberId) {
    const row = await savePhotoAnalysis(opts.memberId, opts.photoId, result);
    return formatPhotoRow(row, { fromCache: false });
  }

  return { ok: true, ...result, analyzedAt: new Date().toISOString(), fromCache: false };
}

async function analyzeMemberPhoto(memberId, photoId, opts = {}) {
  const row = await db.findMemberPhoto(memberId, photoId);
  if (!row) return { ok: false, error: '照片不存在', code: 'NOT_FOUND' };

  if (!opts.force) {
    const existing = await db.findBeautyAnalysisByPhotoId(photoId);
    if (existing?.image_hash) {
      return formatPhotoRow(existing, { fromCache: true });
    }
  }

  const fs = require('fs');
  const path = require('path');
  const memberPhotos = require('../member-photos');
  const fullPath = path.join(memberPhotos.UPLOADS_DIR, 'members', memberId, row.filename);
  if (!fs.existsSync(fullPath)) {
    return { ok: false, error: '照片文件已丢失', code: 'FILE_MISSING' };
  }

  const buffer = fs.readFileSync(fullPath);
  return analyzeBuffer(buffer, row.mime_type, { memberId, photoId, force: opts.force });
}

async function analyzeAllMemberPhotos(memberId, opts = {}) {
  const photos = await db.listMemberPhotos(memberId);
  const results = [];
  for (const p of photos) {
    if (!opts.force) {
      const ex = await db.findBeautyAnalysisByPhotoId(p.photo_id);
      if (ex?.beauty_score > 0) {
        results.push(formatPhotoRow(ex, { fromCache: true }));
        continue;
      }
    }
    const r = await analyzeMemberPhoto(memberId, p.photo_id, { force: opts.force });
    if (r.ok) results.push(r);
  }
  const summary = await db.findMemberBeautySummary(memberId);
  return {
    ok: true,
    photos: results,
    summary: formatMemberSummary(summary),
  };
}

async function getPhotoAnalysis(memberId, photoId) {
  const row = await db.findBeautyAnalysisByPhotoId(photoId);
  if (!row || row.member_id !== memberId) {
    return { ok: false, error: '尚未分析', code: 'NOT_ANALYZED' };
  }
  return formatPhotoRow(row, { fromCache: true });
}

async function getMemberBeautySummary(memberId) {
  const summary = await db.findMemberBeautySummary(memberId);
  if (!summary) {
    const rows = await db.listBeautyAnalysisForMember(memberId);
    if (!rows.length) return null;
    await refreshMemberBeautySummary(memberId);
    return formatMemberSummary(await db.findMemberBeautySummary(memberId));
  }
  return formatMemberSummary(summary);
}

module.exports = {
  analyzeBuffer,
  analyzeMemberPhoto,
  analyzeAllMemberPhotos,
  getPhotoAnalysis,
  getMemberBeautySummary,
  refreshMemberBeautySummary,
  formatPhotoRow,
  formatMemberSummary,
};
