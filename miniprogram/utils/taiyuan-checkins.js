const session = require("./session");

function storageKey() {
  const id = session.getUserId() || session.getMemberId() || session.getPhone();
  return id ? "taiyuan_checkins_seen_v1_" + id : "";
}

function getSeen() {
  const key = storageKey();
  if (!key) return [];
  try {
    const ids = wx.getStorageSync(key);
    return Array.isArray(ids) ? ids : [];
  } catch (e) { return []; }
}

function markSeen(ids) {
  const key = storageKey();
  if (!key) return;
  try { wx.setStorageSync(key, ids); } catch (e) {}
}

module.exports = { getSeen, markSeen };
