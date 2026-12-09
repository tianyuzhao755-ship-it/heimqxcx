/**
 * RBAC 权限中间件
 */
const routeMap = require('./route-map');
const rbacService = require('./service');
const adminAuth = require('../admin-auth');

function createPermissionGuard(options = {}) {
  const { skipPaths = [] } = options;

  return async function rbacPermissionGuard(req, res, next) {
    try {
      const path = req.path || req.url?.split('?')[0] || '';
      if (skipPaths.some((p) => path.startsWith(p))) return next();

      const perm = routeMap.matchRoutePermission(req.method, path);
      if (perm === undefined) return next();
      if (perm === null) return next();

      const user = req.auth?.adminUser;
      if (!user?.adminId) return next();

      if (rbacService.isFullAccessLegacyRole(user.role)) return next();

      const allowed = await rbacService.hasPermission(user, perm);
      if (!allowed) {
        return res.status(403).json({ error: '权限不足', code: 'FORBIDDEN', permission: perm });
      }
      return next();
    } catch (e) {
      return next(e);
    }
  };
}

async function checkRoutePermission(req, res, explicitPermission) {
  const perm = explicitPermission || routeMap.matchRoutePermission(req.method, req.path || req.url);
  if (perm === undefined || perm === null) return true;

  const user = req.auth?.adminUser;
  if (!user) return false;
  if (rbacService.isFullAccessLegacyRole(user.role)) return true;

  const allowed = await rbacService.hasPermission(user, perm);
  if (!allowed) {
    res.status(403).json({ error: '权限不足', code: 'FORBIDDEN', permission: perm });
    return false;
  }
  return true;
}

function wrapRequireAdminAuth(originalRequire) {
  return async function requireAdminAuthWithRbac(req, res, options = {}) {
    const ok = await originalRequire(req, res, options);
    if (!ok) return false;

    const explicit = options.permission;
    const perm = explicit || routeMap.matchRoutePermission(req.method, req.path || req.url);
    if (perm === undefined || perm === null) return true;

    return checkRoutePermission(req, res, perm);
  };
}

module.exports = {
  createPermissionGuard,
  checkRoutePermission,
  wrapRequireAdminAuth,
};
