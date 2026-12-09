/**
 * 后台账号认证：账号密码 + JWT 会话，兼容旧版管理 PIN
 * 符合婚恋平台后台常见等保要求：强密码、登录锁定、操作审计
 */
const crypto = require('crypto');
const db = require('./db');
const members = require('./members');
const rateLimit = require('./rate-limit');
const adminPermissions = require('./admin-permissions');

const ADMIN_JWT_SECRET = (
  process.env.ADMIN_JWT_SECRET
  || process.env.JWT_SECRET
  || process.env.MEMBER_JWT_SECRET
  || (process.env.NODE_ENV === 'production' ? '' : 'meiqiu-dev-admin-jwt-change-me')
).trim();

const ADMIN_SESSION_TTL_SEC = Math.max(
  1800,
  parseInt(process.env.ADMIN_SESSION_TTL_SEC, 10) || 8 * 3600
);

const MAX_FAILED_LOGINS = Math.max(3, parseInt(process.env.ADMIN_MAX_FAILED_LOGINS, 10) || 5);
const LOCKOUT_MINUTES = Math.max(5, parseInt(process.env.ADMIN_LOCKOUT_MINUTES, 10) || 30);

const ROLES = Object.freeze({
  SUPER_ADMIN: 'super_admin',
  ADMIN: 'admin',
  STAFF: 'staff',
  READONLY: 'readonly',
});

const ROLE_RANK = Object.freeze({
  readonly: 1,
  staff: 2,
  admin: 3,
  super_admin: 4,
  legacy_pin: 3,
});

const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function base64url(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function normalizeUsername(username) {
  return String(username || '').trim().toLowerCase().slice(0, 64);
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, 64, SCRYPT_PARAMS);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPassword(password, stored) {
  if (!stored || !String(stored).startsWith('scrypt$')) return false;
  const parts = String(stored).split('$');
  if (parts.length !== 3) return false;
  try {
    const salt = Buffer.from(parts[1], 'hex');
    const expected = Buffer.from(parts[2], 'hex');
    const actual = crypto.scryptSync(String(password), salt, 64, SCRYPT_PARAMS);
    if (expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

function validatePasswordPolicy(password) {
  const p = String(password || '');
  if (p.length < 8) return { ok: false, error: '密码至少 8 位' };
  if (p.length > 128) return { ok: false, error: '密码过长' };
  const hasLetter = /[a-zA-Z]/.test(p);
  const hasDigit = /\d/.test(p);
  if (!hasLetter || !hasDigit) {
    return { ok: false, error: '密码须同时包含字母和数字' };
  }
  return { ok: true };
}

function signAdminToken(user) {
  if (!ADMIN_JWT_SECRET) throw new Error('未配置 ADMIN_JWT_SECRET 或 JWT_SECRET');
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = {
    typ: 'admin',
    sub: String(user.adminId),
    username: String(user.username || ''),
    role: String(user.role || ROLES.STAFF),
    displayName: String(user.displayName || ''),
    iat: now,
    exp: now + ADMIN_SESSION_TTL_SEC,
  };
  const payloadPart = base64url(JSON.stringify(body));
  const sig = crypto
    .createHmac('sha256', ADMIN_JWT_SECRET)
    .update(`${header}.${payloadPart}`)
    .digest('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  return `${header}.${payloadPart}.${sig}`;
}

function verifyAdminToken(token) {
  if (!ADMIN_JWT_SECRET || !token) return null;
  const parts = String(token).split('.');
  if (parts.length !== 3) return null;
  const [header, payloadPart, sig] = parts;
  const expected = crypto
    .createHmac('sha256', ADMIN_JWT_SECRET)
    .update(`${header}.${payloadPart}`)
    .digest('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  if (sig !== expected) return null;
  try {
    const json = JSON.parse(
      Buffer.from(payloadPart.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')
    );
    if (json.typ !== 'admin' || !json.sub) return null;
    if (!json.exp || json.exp < Math.floor(Date.now() / 1000)) return null;
    return json;
  } catch {
    return null;
  }
}

function roleRank(role) {
  return ROLE_RANK[String(role || '').toLowerCase()] || 0;
}

function hasMinRole(userRole, minRole) {
  return roleRank(userRole) >= roleRank(minRole);
}

function canWrite(user) {
  if (!user) return false;
  return hasMinRole(user.role, ROLES.STAFF);
}

function canManageUsers(user) {
  if (!user) return false;
  return hasMinRole(user.role, ROLES.ADMIN);
}

function canPurgeData(user) {
  if (!user) return false;
  if (adminPermissions.hasPermission(user, adminPermissions.PERMISSION_KEYS.MEMBERS_PURGE)) {
    return true;
  }
  return hasMinRole(user.role, ROLES.ADMIN);
}

function hasPermission(user, key) {
  return adminPermissions.hasPermission(user, key);
}

function clientMeta(req) {
  return {
    ip: rateLimit.clientIp(req),
    userAgent: String(req.headers['user-agent'] || '').slice(0, 512),
  };
}

async function writeAudit(req, action, resource, details = {}) {
  const user = req?.auth?.adminUser;
  const meta = clientMeta(req || { headers: {} });
  try {
    await db.insertAdminAuditLog({
      adminId: user?.adminId || user?.sub || null,
      username: user?.username || '',
      action,
      resource: resource || '',
      ipAddress: meta.ip,
      userAgent: meta.userAgent,
      details,
    });
  } catch (e) {
    console.error('[admin-audit]', e.message);
  }
}

async function resolveAdminFromToken(token) {
  const decoded = verifyAdminToken(token);
  if (!decoded?.sub) return null;
  const row = await db.findAdminUserById(decoded.sub);
  if (!row || row.status !== 'active') return null;
  return {
    adminId: row.admin_id,
    username: row.username,
    displayName: row.display_name || row.username,
    role: row.role,
    mustChangePassword: !!row.must_change_password,
  };
}

/** JWT 鉴权一次构建完整权限，供全局中间件复用，避免路由层重复查库 */
async function resolveAdminSessionFromToken(token) {
  const decoded = verifyAdminToken(token);
  if (!decoded?.sub) return null;
  const row = await db.findAdminUserById(decoded.sub);
  if (!row || row.status !== 'active') return null;
  return adminPermissions.buildAdminUserAuthAsync(row);
}

function legacyPinAdminUser() {
  return {
    adminId: 'legacy-pin',
    username: 'pin',
    displayName: 'PIN 登录',
    role: 'legacy_pin',
    mustChangePassword: false,
    method: 'admin_pin',
    memberScope: adminPermissions.MEMBER_SCOPES.ALL,
    permissions: adminPermissions.roleDefaultPermissionSet('legacy_pin'),
  };
}

async function tryLegacyPin(req) {
  // 只接受请求头，避免 PIN 出现在 URL、日志与 Referer 中
  const pin = req.headers['x-admin-pin'];
  if (!pin || !(await members.checkAdminPin(pin))) {
    const status = await members.getAdminSecurityStatus();
    if (status.defaultPinBlocked && String(pin || '') === members.DEFAULT_INSECURE_PIN) {
      return { error: '默认 PIN 8888 已禁用，请使用账号密码登录', code: 'DEFAULT_PIN_DISABLED', status: 403 };
    }
    return null;
  }
  return {
    adminId: 'legacy-pin',
    username: 'pin',
    displayName: 'PIN 登录',
    role: 'legacy_pin',
    mustChangePassword: false,
    method: 'admin_pin',
  };
}

/**
 * 管理端鉴权：优先 JWT，回退 PIN
 * @param {{ minRole?: string }} options
 */
async function requireAdminAuth(req, res, options = {}) {
  const minRole = options.minRole || ROLES.READONLY;

  req.auth = req.auth || { isAdmin: false, adminUser: null, method: '' };

  if (req.auth.isAdmin && req.auth.adminUser) {
    const user = req.auth.adminUser;
    if (!hasMinRole(user.role, minRole)) {
      res.status(403).json({ error: '权限不足', code: 'FORBIDDEN' });
      return false;
    }
    const method = String(req.method || 'GET').toUpperCase();
    if (user.role === ROLES.READONLY && !['GET', 'HEAD'].includes(method)) {
      res.status(403).json({ error: '只读账号无权修改数据', code: 'READONLY' });
      return false;
    }
    return true;
  }

  const bearer = (() => {
    const raw = req.headers?.authorization || req.headers?.Authorization || '';
    const m = String(raw).match(/^Bearer\s+(.+)$/i);
    return m ? m[1].trim() : '';
  })();

  if (bearer) {
    const admin = await resolveAdminFromToken(bearer);
    if (admin) {
      if (!hasMinRole(admin.role, minRole)) {
        res.status(403).json({ error: '权限不足', code: 'FORBIDDEN' });
        return false;
      }
      const method = String(req.method || 'GET').toUpperCase();
      const row = await db.findAdminUserById(admin.adminId);
      const fullUser = row
        ? await adminPermissions.buildAdminUserAuthAsync(row)
        : admin;
      if (fullUser.role === ROLES.READONLY && !['GET', 'HEAD'].includes(method)) {
        res.status(403).json({ error: '只读账号无权修改数据', code: 'READONLY' });
        return false;
      }
      req.auth.isAdmin = true;
      req.auth.adminUser = fullUser;
      req.auth.method = 'admin_jwt';
      return true;
    }
  }

  const legacy = await tryLegacyPin(req);
  if (legacy?.error) {
    res.status(legacy.status || 403).json({ error: legacy.error, code: legacy.code });
    return false;
  }
  if (legacy) {
    if (!hasMinRole(legacy.role, minRole)) {
      res.status(403).json({ error: '权限不足', code: 'FORBIDDEN' });
      return false;
    }
    req.auth.isAdmin = true;
    req.auth.adminUser = {
      ...legacy,
      memberScope: adminPermissions.MEMBER_SCOPES.ALL,
      permissions: adminPermissions.roleDefaultPermissionSet('legacy_pin'),
    };
    req.auth.method = legacy.method;
    return true;
  }

  res.status(401).json({ error: '请先登录管理后台', code: 'ADMIN_AUTH_REQUIRED' });
  return false;
}

async function login(username, password, req) {
  const uname = normalizeUsername(username);
  const pwd = String(password || '');
  if (!uname || !pwd) return { error: '请输入账号和密码' };

  const meta = clientMeta(req);
  const ipKey = `admin-login:${meta.ip}`;
  const userKey = `admin-login:${uname}`;
  const ipHit = rateLimit.hit?.(ipKey, 15 * 60_000, 30);
  if (ipHit?.limited) {
    return { error: '登录尝试过于频繁，请稍后再试', code: 'RATE_LIMITED' };
  }

  const row = await db.findAdminUserByUsername(uname);
  if (!row) {
    await writeAudit(req, 'login_failed', 'admin', { username: uname, reason: 'user_not_found' });
    return { error: '账号或密码错误' };
  }
  if (row.status !== 'active') {
    return { error: '账号已停用，请联系管理员' };
  }
  if (row.locked_until && new Date(row.locked_until).getTime() > Date.now()) {
    const mins = Math.ceil((new Date(row.locked_until).getTime() - Date.now()) / 60000);
    return { error: `账号已锁定，请 ${mins} 分钟后再试`, code: 'ACCOUNT_LOCKED' };
  }

  if (!verifyPassword(pwd, row.password_hash)) {
    const failed = (parseInt(row.failed_login_count, 10) || 0) + 1;
    let lockedUntil = null;
    if (failed >= MAX_FAILED_LOGINS) {
      lockedUntil = new Date(Date.now() + LOCKOUT_MINUTES * 60_000);
    }
    await db.updateAdminUserLoginState(row.admin_id, {
      failedLoginCount: failed,
      lockedUntil,
    });
    await writeAudit(req, 'login_failed', 'admin', { username: uname, failed });
    if (lockedUntil) {
      return { error: `连续失败 ${MAX_FAILED_LOGINS} 次，账号已锁定 ${LOCKOUT_MINUTES} 分钟`, code: 'ACCOUNT_LOCKED' };
    }
    return { error: '账号或密码错误' };
  }

  await db.updateAdminUserLoginState(row.admin_id, {
    failedLoginCount: 0,
    lockedUntil: null,
    lastLoginAt: new Date(),
  });

  const user = await adminPermissions.buildAdminUserAuthAsync(row);
  const token = signAdminToken(user);
  req.auth = { isAdmin: true, adminUser: user, method: 'admin_jwt' };
  await writeAudit(req, 'login_success', 'admin', { username: uname });

  return {
    ok: true,
    token,
    expiresIn: ADMIN_SESSION_TTL_SEC,
    user,
  };
}

async function getSecurityOverview() {
  const [adminCount, auditRows] = await Promise.all([
    db.countAdminUsers(),
    db.listAdminAuditLog({ limit: 5 }),
  ]);
  const jwtOk = !!ADMIN_JWT_SECRET && ADMIN_JWT_SECRET !== 'meiqiu-dev-admin-jwt-change-me';
  const pinStatus = await members.getAdminSecurityStatus();
  return {
    compliance: {
      accountLogin: adminCount > 0,
      passwordPolicy: true,
      loginLockout: true,
      auditLog: true,
      rateLimit: true,
      jwtConfigured: jwtOk,
      defaultPinBlocked: !!pinStatus.defaultPinBlocked,
      httpsRecommended: process.env.NODE_ENV === 'production',
    },
    adminUserCount: adminCount,
    recentAudit: auditRows,
    sessionTtlHours: Math.round(ADMIN_SESSION_TTL_SEC / 3600),
    notes: [
      '婚恋类平台建议启用 HTTPS 与独立数据库备份',
      '生产环境请设置 ADMIN_JWT_SECRET、ADMIN_PASSWORD，并禁用默认 PIN',
      '员工账号遵循最小权限：管理员可创建员工/只读账号',
    ],
  };
}

module.exports = {
  ROLES,
  ADMIN_SESSION_TTL_SEC,
  normalizeUsername,
  hashPassword,
  verifyPassword,
  validatePasswordPolicy,
  signAdminToken,
  verifyAdminToken,
  resolveAdminFromToken,
  resolveAdminSessionFromToken,
  legacyPinAdminUser,
  requireAdminAuth,
  hasMinRole,
  canWrite,
  canManageUsers,
  canPurgeData,
  hasPermission,
  writeAudit,
  login,
  getSecurityOverview,
};
