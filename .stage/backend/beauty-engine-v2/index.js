/**
 * AI Beauty Engine V2 — 综合颜值评分引擎
 */
const config = require('./config');
const pipeline = require('./pipeline');
const service = require('./service');

module.exports = {
  config,
  pipeline,
  service,
  analyzeBuffer: service.analyzeBuffer,
  analyzeMemberPhoto: service.analyzeMemberPhoto,
  analyzeAllMemberPhotos: service.analyzeAllMemberPhotos,
  getPhotoAnalysis: service.getPhotoAnalysis,
  getMemberBeautySummary: service.getMemberBeautySummary,
  refreshMemberBeautySummary: service.refreshMemberBeautySummary,
};
