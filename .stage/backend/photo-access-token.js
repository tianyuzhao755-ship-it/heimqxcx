/**
 * 照片文件短时访问签名（供 <img src> 等无法带 Authorization 的场景）
 */
const crypto = require('crypto');

function getSecret() {
  return (process.env.JWT_SECRET || process.env.MEMBER_JWT_SECRET || '').trim()
    || (process.env.NODE_ENV === 'production' ? '' : 'meiqiu-dev-jwt-secret-change-me');
}

function sign(memberId, photoId, ttlSec = 7200) {
  const secret = getSecret();
  if (!secret) return '';
  const exp = Math.floor(Date.now() / 1000) + Math.max(60, ttlSec);
  const payload = `${memberId}|${photoId}|${exp}`;
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return Buffer.from(`${payload}|${sig}`).toString('base64url');
}

function verify(token, memberId, photoId) {
  const secret = getSecret();
  if (!secret || !token) return false;
  try {
    const raw = Buffer.from(String(token), 'base64url').toString('utf8');
    const parts = raw.split('|');
    if (parts.length !== 4) return false;
    const [mid, pid, expStr, sig] = parts;
    if (mid !== memberId || pid !== photoId) return false;
    if (parseInt(expStr, 10) < Math.floor(Date.now() / 1000)) return false;
    const expected = crypto.createHmac('sha256', secret).update(`${mid}|${pid}|${expStr}`).digest('base64url');
    return sig === expected;
  } catch {
    return false;
  }
}

module.exports = { sign, verify };
