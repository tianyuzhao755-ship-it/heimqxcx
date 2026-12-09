/**
 * 会员资料编辑短时链接签名（默认 24 小时有效）
 */
const crypto = require('crypto');

const DEFAULT_TTL_SEC = 86400;

function getSecret() {
  return (process.env.JWT_SECRET || process.env.MEMBER_JWT_SECRET || '').trim()
    || (process.env.NODE_ENV === 'production' ? '' : 'meiqiu-dev-jwt-secret-change-me');
}

function sign(memberId, ttlSec = DEFAULT_TTL_SEC) {
  const secret = getSecret();
  if (!secret) return '';
  const mid = String(memberId || '').trim();
  if (!mid) return '';
  const exp = Math.floor(Date.now() / 1000) + Math.max(60, ttlSec);
  const payload = `${mid}|${exp}`;
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return Buffer.from(`${payload}|${sig}`).toString('base64url');
}

function parseToken(token) {
  if (!token) return null;
  try {
    // URL 查询参数里偶发把 base64 的 + 变成空格；统一还原后再解
    const normalized = String(token).trim().replace(/ /g, '+');
    const raw = Buffer.from(normalized, 'base64url').toString('utf8');
    const parts = raw.split('|');
    if (parts.length !== 3) return null;
    const [memberId, expStr, sig] = parts;
    const exp = parseInt(expStr, 10);
    if (!memberId || !Number.isFinite(exp) || !sig) return null;
    return { memberId, exp, sig };
  } catch {
    return null;
  }
}

function tokenFromReq(req) {
  return String(
    req?.headers?.['x-profile-edit-token']
    || req?.query?.editToken
    || req?.body?.editToken
    || ''
  ).trim();
}

function verify(token, memberId) {
  const resolved = resolve(token);
  if (!resolved) return false;
  if (memberId && resolved.memberId !== String(memberId || '').trim()) return false;
  return true;
}

function resolve(token) {
  const secret = getSecret();
  if (!secret || !token) return null;
  const parsed = parseToken(token);
  if (!parsed) return null;
  if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${parsed.memberId}|${parsed.exp}`)
    .digest('base64url');
  if (parsed.sig !== expected) return null;
  return { memberId: parsed.memberId, exp: parsed.exp };
}

function reqHasAccess(req, memberId) {
  const tok = tokenFromReq(req);
  return !!tok && verify(tok, memberId);
}

function reqResolveMemberId(req) {
  const tok = tokenFromReq(req);
  return resolve(tok)?.memberId || '';
}

function expiresAtIso(token) {
  const parsed = parseToken(token);
  if (!parsed) return null;
  return new Date(parsed.exp * 1000).toISOString();
}

module.exports = {
  DEFAULT_TTL_SEC,
  sign,
  verify,
  resolve,
  parseToken,
  tokenFromReq,
  reqHasAccess,
  reqResolveMemberId,
  expiresAtIso,
};
