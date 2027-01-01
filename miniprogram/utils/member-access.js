const session = require("./session");
const { getProfileApiBase } = require("./config");

function credentials() {
  const jwt = session.getJwt();
  const memberId = session.getMemberId();
  const token = session.getMemberToken();
  if (!jwt && !(memberId && token)) return null;
  const header = {};
  if (jwt) header.Authorization = `Bearer ${jwt}`;
  if (memberId) header["X-Member-Id"] = memberId;
  if (token) header["X-Member-Token"] = token;
  return { header, key: `${jwt}|${memberId}|${token}` };
}

function accessError(message, code, statusCode) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  return error;
}

// 每次写操作前读取后台状态；不缓存，解除禁用后无需重启小程序。
function ensureWritable() {
  const auth = credentials();
  if (!auth) return Promise.resolve();
  return new Promise((resolve, reject) => {
    wx.request({
      url: `${getProfileApiBase()}/api/member/access-status`, method: "GET", header: auth.header, timeout: 10000,
      success(res) {
        const current = credentials();
        if (!current || current.key !== auth.key) return reject(accessError("登录状态已变化，请重试", "AUTH_CHANGED", 401));
        const data = res.data || {};
        if (res.statusCode === 403 && data.code === "MEMBER_DISABLED" || data.disabled === true || data.code === "MEMBER_DISABLED") {
          return reject(accessError("账号已禁用，请联系管理员", "MEMBER_DISABLED", 403));
        }
        if (res.statusCode < 200 || res.statusCode >= 300 || data.disabled !== false) {
          return reject(accessError("无法确认账号状态，请稍后重试", "MEMBER_ACCESS_UNAVAILABLE", res.statusCode));
        }
        resolve();
      },
      fail() { reject(accessError("无法确认账号状态，请检查网络后重试", "MEMBER_ACCESS_UNAVAILABLE", 0)); }
    });
  });
}

function uploadFile(options) {
  ensureWritable().then(() => wx.uploadFile(options)).catch(err => {
    const result = { statusCode: err.code === "MEMBER_DISABLED" ? 403 : 503, data: JSON.stringify({ error: err.message, code: err.code }) };
    if (typeof options.success === "function") options.success(result);
    if (typeof options.complete === "function") options.complete(result);
  });
}
module.exports = { ensureWritable, uploadFile, credentials };
