/**
 * JWT 签发 / 校验（HS256，无第三方依赖）
 */
const crypto = require('crypto');

const JWT_SECRET = (process.env.JWT_SECRET || process.env.MEMBER_JWT_SECRET || '').trim()
  || (process.env.NODE_ENV === 'production' ? '' : 'meiqiu-dev-jwt-secret-change-me');
const JWT_EXPIRES_SEC = Math.max(3600, parseInt(process.env.JWT_EXPIRES_SEC, 10) || 30 * 86400);

function base64url(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function parseBearer(req) {
  const raw = req.headers?.authorization || req.headers?.Authorization || '';
  const m = String(raw).match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : '';
}

function signMemberToken(payload = {}) {
  if (!JWT_SECRET) {
    throw new Error('未配置 JWT_SECRET');
  }
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = {
    sub: String(payload.memberId || ''),
    userId: String(payload.userId || ''),
    phone: String(payload.phone || ''),
    openid: String(payload.openid || ''),
    iat: now,
    exp: now + JWT_EXPIRES_SEC,
  };
  const payloadPart = base64url(JSON.stringify(body));
  const sig = crypto
    .createHmac('sha256', JWT_SECRET)
    .update(`${header}.${payloadPart}`)
    .digest('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  return `${header}.${payloadPart}.${sig}`;
}

function verifyToken(token) {
  if (!JWT_SECRET || !token) return null;
  const parts = String(token).split('.');
  if (parts.length !== 3) return null;
  const [header, payloadPart, sig] = parts;
  const expected = crypto
    .createHmac('sha256', JWT_SECRET)
    .update(`${header}.${payloadPart}`)
    .digest('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  if (sig !== expected) return null;
  try {
    const json = JSON.parse(Buffer.from(payloadPart.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    if (!json.exp || json.exp < Math.floor(Date.now() / 1000)) return null;
    if (!json.sub) return null;
    return json;
  } catch {
    return null;
  }
}

const STRICT_AUTH_PATTERNS = [
  /^\/api\/members\/[^/]+\/assessment(?:-matches|-match-interest)?$/,
  /^\/api\/members\/[^/]+$/,
  /^\/api\/members\/[^/]+\/photos$/,
  /^\/api\/members\/[^/]+\/photos\/[^/]+\/file$/,
];

function pathRequiresStrictAuth(path) {
  return STRICT_AUTH_PATTERNS.some((re) => re.test(path));
}

function isPublicApiRoute(method, path) {
  const m = String(method || 'GET').toUpperCase();
  const p = String(path || '').split('?')[0];
  if (p === '/api/health' || p === '/health') return true;
  if (p.startsWith('/api/auth/')) return true;
  if (p === '/api/config' || p === '/api/meta') return true;
  if (p.startsWith('/api/members/register')) return true;
  if (p === '/api/members/lookup-by-phone' && m === 'POST') return true;
  if (p === '/api/members/config' && m === 'GET') return true;
  if (p.startsWith('/api/tuesday-match/')) return true;
  if (p.startsWith('/api/coal-app/')) return true;
  if (p.startsWith('/api/coal/')) return true;
  if (p.startsWith('/api/chat')) return true;
  if (p === '/api/fortune' || p.startsWith('/api/fortune/')) return true;
  if (p === '/api/suggest') return true;
  if (p.startsWith('/api/wechat/')) return true;
  if (p === '/api/assessment/questions' && m === 'GET') return true;
  if (p === '/api/members/register' && m === 'POST') return true;
  if (/^\/api\/members\/verify\//.test(p)) return true;
  if (p === '/api/members/verify' && m === 'POST') return true;
  if (p === '/api/members/profile-edit/verify' && m === 'GET') return true;
  if (p.startsWith('/api/manage/')) return true;
  if (p.startsWith('/api/social-activities')) return true;
  if (p.startsWith('/api/events/') || p.startsWith('/api/submissions')) return true;
  if (/^\/api\/members\/[^/]+$/.test(p) && m === 'GET') return false;
  if (/^\/api\/members\/[^/]+\/photos\/[^/]+\/file$/.test(p) && m === 'GET') return true;
  if (/^\/api\/members\/[^/]+\/photos$/.test(p) && m === 'POST') return true;
  if (/^\/api\/members\/[^/]+\/photos$/.test(p) && m === 'GET') return false;
  if (p.startsWith('/api/heartpick/')) return true;
  return false;
}

/**
 * 全局鉴权：解析 JWT / 旧版 token / 手机号 / 管理 PIN，写入 req.auth
 * 对 assessment 等敏感路由强制要求有效身份
 */
function attachAuthContext() {
  return async (req, res, next) => {
    if (!req.path.startsWith('/api')) return next();

    req.auth = req.auth || {
      member: null,
      isAdmin: false,
      userId: '',
      method: '',
      jwt: null,
    };

    try {
      const members = require('./members');
      const db = require('./db');
      const adminAuth = require('./admin-auth');

      const bearer = parseBearer(req);
      if (bearer) {
        const fullUser = await adminAuth.resolveAdminSessionFromToken(bearer);
        if (fullUser) {
          req.auth.isAdmin = true;
          req.auth.adminUser = fullUser;
          req.auth.method = 'admin_jwt';
          return next();
        }
        const decoded = verifyToken(bearer);
        if (decoded?.sub) {
          const member = await members.findMember(decoded.sub);
          if (member) {
            req.auth.member = member;
            req.auth.userId = decoded.userId || '';
            req.auth.method = 'jwt';
            req.auth.jwt = decoded;
            return next();
          }
        }
      }

      const pin = req.headers['x-admin-pin'] || req.query?.pin;
      if (pin && (await members.checkAdminPin(pin))) {
        req.auth.isAdmin = true;
        req.auth.method = 'admin_pin';
        req.auth.adminUser = adminAuth.legacyPinAdminUser();
        return next();
      }

      const memberId = String(
        req.headers['x-member-id'] || req.query?.memberId || req.body?.memberId || ''
      ).trim();
      const legacyToken = String(
        req.headers['x-member-token'] || req.query?.token || req.body?.token || ''
      ).trim();
      if (memberId && legacyToken) {
        const member = await members.findMember(memberId);
        if (member && member.token === legacyToken) {
          req.auth.member = member;
          req.auth.method = 'legacy_token';
          return next();
        }
      }

      const profileEditTok = require('./profile-edit-token');
      const editToken = profileEditTok.tokenFromReq(req);
      const resolved = editToken ? profileEditTok.resolve(editToken) : null;
      const editMemberId = String(req.headers['x-member-id'] || resolved?.memberId || '').trim();
      if (editToken && resolved && (!editMemberId || editMemberId === resolved.memberId)) {
        const member = await members.findMember(resolved.memberId);
        if (member) {
          req.auth.member = member;
          req.auth.method = 'profile_edit';
          return next();
        }
      }

      if (pathRequiresStrictAuth(req.path) && !isPublicApiRoute(req.method, req.path)) {
        return res.status(401).json({
          error: '请先登录',
          code: 'AUTH_REQUIRED',
        });
      }
    } catch (e) {
      console.error('[auth] middleware error:', e.message);
    }

    return next();
  };
}

module.exports = {
  JWT_EXPIRES_SEC,
  parseBearer,
  signMemberToken,
  verifyToken,
  attachAuthContext,
  pathRequiresStrictAuth,
  isPublicApiRoute,
};
