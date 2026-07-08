const STORAGE_KEY = "pending_quick_register";

function load() {
  if (typeof wx === "undefined") return null;
  try {
    const raw = wx.getStorageSync(STORAGE_KEY);
    if (!raw || typeof raw !== "object") return null;
    const phone = String(raw.phone || "").replace(/\D/g, "");
    if (!/^1\d{10}$/.test(phone)) return null;
    return {
      phone,
      at: raw.at || 0
    };
  } catch (e) {
    return null;
  }
}

function save(payload) {
  if (typeof wx === "undefined") return;
  const phone = String((payload && payload.phone) || "").replace(/\D/g, "");
  if (!/^1\d{10}$/.test(phone)) return;
  try {
    wx.setStorageSync(STORAGE_KEY, {
      phone,
      at: Date.now()
    });
  } catch (e) {}
}

function clear() {
  if (typeof wx === "undefined") return;
  try {
    wx.removeStorageSync(STORAGE_KEY);
  } catch (e) {}
}

function hasPending() {
  return !!load();
}

module.exports = {
  STORAGE_KEY,
  load,
  save,
  clear,
  hasPending
};
