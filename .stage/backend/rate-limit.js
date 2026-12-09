/**
 * 内存请求频率限制（按 IP）
 */
const buckets = new Map();

function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (fwd) return String(fwd).split(',')[0].trim();
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function hit(key, windowMs, max) {
  const now = Date.now();
  let bucket = buckets.get(key);
  if (!bucket || now - bucket.start >= windowMs) {
    bucket = { start: now, count: 0 };
    buckets.set(key, bucket);
  }
  bucket.count += 1;
  if (bucket.count > max) {
    const retryAfter = Math.ceil((windowMs - (now - bucket.start)) / 1000);
    return { limited: true, retryAfter: Math.max(1, retryAfter) };
  }
  return { limited: false, remaining: max - bucket.count };
}

function pruneStaleBuckets() {
  const now = Date.now();
  const maxAge = 30 * 60_000;
  for (const [key, bucket] of buckets.entries()) {
    if (now - bucket.start > maxAge) buckets.delete(key);
  }
}

setInterval(pruneStaleBuckets, 5 * 60_000).unref?.();

function createLimiter({ windowMs, max, message, keyPrefix = 'api', skip }) {
  return (req, res, next) => {
    const path = String(req.originalUrl || req.url || '').split('?')[0];
    if (typeof skip === 'function' && skip(path, req)) return next();
    const ip = clientIp(req);
    const key = `${keyPrefix}:${ip}:${path}`;
    const result = hit(key, windowMs, max);
    if (result.limited) {
      res.setHeader('Retry-After', String(result.retryAfter));
      return res.status(429).json({
        error: message || '请求过于频繁，请稍后再试',
        code: 'RATE_LIMITED',
        retryAfter: result.retryAfter,
      });
    }
    res.setHeader('X-RateLimit-Remaining', String(result.remaining));
    return next();
  };
}

function apiLimiter() {
  const windowMs = parseInt(process.env.RATE_LIMIT_API_WINDOW_MS, 10) || 60_000;
  const max = parseInt(process.env.RATE_LIMIT_API_MAX, 10) || 300;
  return createLimiter({
    windowMs,
    max,
    keyPrefix: 'api',
    message: 'API 请求过于频繁，请稍后再试',
  });
}

function authLimiter() {
  const windowMs = parseInt(process.env.RATE_LIMIT_AUTH_WINDOW_MS, 10) || 15 * 60_000;
  const max = parseInt(process.env.RATE_LIMIT_AUTH_MAX, 10) || 40;
  return createLimiter({
    windowMs,
    max,
    keyPrefix: 'auth',
    message: '登录请求过于频繁，请 15 分钟后再试',
    // 会话校验是幂等读请求，单独用更宽松的 adminSessionLimiter，
    // 避免壳页 + iframe 同时恢复会话时被 40 次/15 分钟误伤。
    skip: (path) => path === '/api/auth/admin/session',
  });
}

function adminSessionLimiter() {
  return createLimiter({
    windowMs: 15 * 60_000,
    max: parseInt(process.env.RATE_LIMIT_ADMIN_SESSION_MAX, 10) || 300,
    keyPrefix: 'admin-session',
    message: '会话校验过于频繁，请稍后再试',
  });
}

function adminLoginLimiter() {
  return createLimiter({
    windowMs: 15 * 60_000,
    max: parseInt(process.env.RATE_LIMIT_ADMIN_LOGIN_MAX, 10) || 20,
    keyPrefix: 'admin-login',
    message: '管理后台登录过于频繁，请稍后再试',
  });
}

module.exports = {
  apiLimiter,
  authLimiter,
  adminSessionLimiter,
  adminLoginLimiter,
  clientIp,
  hit,
};
