const CACHE_KEY = "meiqiu_member_cache";
const DEFAULT_TTL_MS = 5 * 60 * 1000;

function readRow() {
  try {
    return wx.getStorageSync(CACHE_KEY) || null;
  } catch (e) {
    return null;
  }
}

function saveMember(member) {
  if (!member || !member.memberId) return member;
  const row = { member, savedAt: Date.now() };
  try {
    wx.setStorageSync(CACHE_KEY, row);
  } catch (e) {}
  const app = getApp();
  if (app) app.globalData.cachedMember = member;
  return member;
}

function getMember() {
  const app = getApp();
  if (app && app.globalData.cachedMember) {
    return app.globalData.cachedMember;
  }
  const row = readRow();
  if (row && row.member) {
    if (app) app.globalData.cachedMember = row.member;
    return row.member;
  }
  return null;
}

function getSavedAt() {
  const row = readRow();
  return (row && row.savedAt) || 0;
}

function isStale(maxAgeMs) {
  const ttl = maxAgeMs || DEFAULT_TTL_MS;
  const savedAt = getSavedAt();
  return !savedAt || Date.now() - savedAt > ttl;
}

function clearMember() {
  try {
    wx.removeStorageSync(CACHE_KEY);
  } catch (e) {}
  const app = getApp();
  if (app) app.globalData.cachedMember = null;
}

module.exports = {
  DEFAULT_TTL_MS,
  saveMember,
  getMember,
  getSavedAt,
  isStale,
  clearMember
};
