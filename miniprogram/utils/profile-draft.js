/**
 * 会员登记草稿：本地无感保存，退出不弹窗，下次进入自动回填。
 */
const DRAFT_KEY = "meiqiu_profile_draft_v1";
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

function storageKey() {
  return DRAFT_KEY;
}

function save(draft) {
  if (!draft || !draft.form) return null;
  const payload = {
    memberId: draft.memberId || "",
    form: draft.form,
    tags: draft.tags || {},
    currentStep: draft.currentStep || 0,
    consent: draft.consent || null,
    savedAt: Date.now()
  };
  try {
    wx.setStorageSync(storageKey(), payload);
  } catch (e) {
    return null;
  }
  return payload;
}

function load() {
  try {
    const row = wx.getStorageSync(storageKey());
    if (!row || !row.form) return null;
    if (row.savedAt && Date.now() - row.savedAt > MAX_AGE_MS) {
      clear();
      return null;
    }
    return row;
  } catch (e) {
    return null;
  }
}

function clear() {
  try {
    wx.removeStorageSync(storageKey());
  } catch (e) {}
}

function formatSavedAt(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  const pad = (n) => (n < 10 ? `0${n}` : String(n));
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

module.exports = {
  save,
  load,
  clear,
  formatSavedAt
};
