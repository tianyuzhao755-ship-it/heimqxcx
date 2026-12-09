const session = require("./session");

const MOOD_KEY_PREFIX = "tuesday_match_weekly_mood_";
const MAX_LEN = 80;

function storageKey(phone) {
  const p = session.normalizePhone(phone || session.getPhone());
  return p ? MOOD_KEY_PREFIX + p : "";
}

function load(phone) {
  const key = storageKey(phone);
  if (!key) return "";
  try {
    return String(wx.getStorageSync(key) || "").slice(0, MAX_LEN);
  } catch (e) {
    return "";
  }
}

function save(text, phone) {
  const key = storageKey(phone);
  if (!key) return "";
  const val = String(text || "").slice(0, MAX_LEN);
  try {
    wx.setStorageSync(key, val);
  } catch (e) {}
  return val;
}

module.exports = {
  MAX_LEN,
  load,
  save
};
