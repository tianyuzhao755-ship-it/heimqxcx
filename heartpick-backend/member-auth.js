const members = require('./members');
const jwtAuth = require('./jwt-auth');

function normalizePhone(raw) {
  return String(raw || '').replace(/\D/g, '');
}

async function resolveFromRequest(req, body = {}) {
  const pin = req.headers['x-admin-pin'] || req.query?.pin;
  if (pin && (await members.checkAdminPin(pin))) {
    const memberId = String(body.memberId || req.query?.memberId || '').trim();
    if (memberId) {
      const member = await members.findMember(memberId);
      if (member) return { member, isAdmin: true, method: 'admin_pin' };
    }
    return { member: null, isAdmin: true, method: 'admin_pin' };
  }

  if (req.auth?.member) {
    return {
      member: req.auth.member,
      isAdmin: !!req.auth.isAdmin,
      userId: req.auth.userId || '',
      method: req.auth.method || 'middleware',
      jwt: req.auth.jwt || null,
    };
  }

  const bearer = jwtAuth.parseBearer(req);
  if (bearer) {
    const decoded = jwtAuth.verifyToken(bearer);
    if (decoded?.sub) {
      const member = await members.findMember(decoded.sub);
      if (member) {
        return {
          member,
          isAdmin: false,
          userId: decoded.userId || '',
          method: 'jwt',
          jwt: decoded,
        };
      }
    }
  }

  const memberId = String(
    body.memberId
    || req.headers['x-member-id']
    || req.query?.memberId
    || ''
  ).trim();
  const token = String(
    body.token
    || req.headers['x-member-token']
    || req.query?.token
    || ''
  ).trim();

  if (memberId && token) {
    const member = await members.findMember(memberId);
    if (!member) return { error: '会员不存在', status: 404 };
    if (member.token !== token) {
      return { error: '登录已失效，请重新登录', status: 401, code: 'AUTH_REQUIRED' };
    }
    return { member, isAdmin: false, method: 'legacy_token' };
  }

  const phone = normalizePhone(
    body.phone
    || req.headers['x-member-phone']
    || req.query?.phone
  );
  if (/^1\d{10}$/.test(phone)) {
    const db = require('./db');
    const member = await db.findMemberByPhone(phone);
    if (!member) return { error: '未找到该手机号', status: 404, code: 'NOT_FOUND' };
    return { member, isAdmin: false, method: 'phone' };
  }

  return { error: '请先登录', status: 401, code: 'AUTH_REQUIRED' };
}

async function resolveAuthenticatedMember(req, body = {}) {
  return resolveFromRequest(req, body);
}

async function requireMemberOrAdmin(req, res, memberId) {
  const member = await members.findMember(memberId);
  if (!member) {
    res.status(404).json({ error: '会员不存在' });
    return null;
  }

  const auth = await resolveFromRequest(req, { memberId, ...req.body });
  if (auth.error) {
    res.status(auth.status || 401).json({ error: auth.error, code: auth.code });
    return null;
  }
  if (auth.isAdmin) return { member, isAdmin: true };
  if (auth.member?.memberId === member.memberId) {
    return { member, isAdmin: false, userId: auth.userId, method: auth.method };
  }

  res.status(401).json({
    error: '请先验证身份（登录令牌或会员手机号）',
    code: 'AUTH_REQUIRED',
  });
  return null;
}

module.exports = {
  requireMemberOrAdmin,
  resolveAuthenticatedMember,
  resolveFromRequest,
  normalizePhone,
};
