/**
 * 后台账号管理（管理员 / 普通员工）
 */

const crypto = require('crypto');
const db = require('./db');
const adminAuth = require('./admin-auth');
const adminPermissions = require('./admin-permissions');
const rbacRolesApi = require('./rbac/roles-api');

async function mapUserAsync(row) {
  if (!row) return null;
  const auth = await adminPermissions.buildAdminUserAuthAsync(row);
  return {
    adminId: auth.adminId,
    username: auth.username,
    displayName: auth.displayName,
    role: auth.role,
    status: row.status,
    memberScope: auth.memberScope,
    permissions: auth.permissions,
    roleIds: auth.rbacRoleIds || [],
    rbacRoles: auth.rbacRoles || [],
    permissionsSummary: adminPermissions.summarizePermissions(auth.permissions, {
      rbacRoles: auth.rbacRoles,
    }),
    mustChangePassword: auth.mustChangePassword,
    lastLoginAt: row.last_login_at?.toISOString?.() || row.last_login_at || null,
    createdAt: row.created_at?.toISOString?.() || row.created_at,
    updatedAt: row.updated_at?.toISOString?.() || row.updated_at,
  };
}

function mapUser(row) {
  if (!row) return null;
  const auth = adminPermissions.buildAdminUserAuth(row);
  return {
    adminId: auth.adminId,
    username: auth.username,
    displayName: auth.displayName,
    role: auth.role,
    status: row.status,
    memberScope: auth.memberScope,
    permissions: auth.permissions,
    permissionsSummary: adminPermissions.summarizePermissions(auth.permissions),
    mustChangePassword: auth.mustChangePassword,
    lastLoginAt: row.last_login_at?.toISOString?.() || row.last_login_at || null,
    createdAt: row.created_at?.toISOString?.() || row.created_at,
    updatedAt: row.updated_at?.toISOString?.() || row.updated_at,
  };
}

function inferLegacyRoleFromRbacCodes(roleCodes = []) {
  if (roleCodes.includes('super_admin')) return adminAuth.ROLES.SUPER_ADMIN;
  if (roleCodes.includes('admin')) return adminAuth.ROLES.ADMIN;
  if (roleCodes.includes('guest')) return adminAuth.ROLES.READONLY;
  return adminAuth.ROLES.STAFF;
}

async function listUsers(actor) {
  if (!adminAuth.hasPermission(actor, adminPermissions.PERMISSION_KEYS.SYSTEM_USERS)
    && !adminAuth.canManageUsers(actor)) {
    return { error: '无权查看账号列表', code: 'FORBIDDEN' };
  }
  const rows = await db.listAdminUsers();
  const users = await Promise.all(rows.map((row) => mapUserAsync(row)));
  return { ok: true, users };
}

async function listAdminPicker() {
  const rows = await db.listAdminUsers();
  return {
    ok: true,
    users: rows
      .filter((r) => r.status === 'active')
      .map((r) => ({
        adminId: r.admin_id,
        displayName: String(r.display_name || r.username || '').trim() || r.username,
        username: r.username,
      })),
  };
}

async function createUser(actor, body) {
  const username = adminAuth.normalizeUsername(body.username);
  const displayName = String(body.displayName || body.display_name || username).trim().slice(0, 64);
  const password = String(body.password || '');
  const roleIds = Array.isArray(body.roleIds) ? body.roleIds.filter(Boolean) : [];

  if (!username) return { error: '请填写登录账号' };
  if (!adminAuth.validatePasswordPolicy(password).ok) {
    return adminAuth.validatePasswordPolicy(password);
  }

  let role = String(body.role || adminAuth.ROLES.STAFF).toLowerCase();
  if (roleIds.length) {
    const rbacService = require('./rbac/service');
    const roles = await Promise.all(roleIds.map((id) => rbacService.getRoleDetail(id)));
    const codes = roles.filter(Boolean).map((r) => r.code);
    role = inferLegacyRoleFromRbacCodes(codes);
  }

  if (![adminAuth.ROLES.ADMIN, adminAuth.ROLES.STAFF, adminAuth.ROLES.READONLY].includes(role)) {
    return { error: '角色无效（admin / staff / readonly）' };
  }
  if (role === adminAuth.ROLES.ADMIN && !adminAuth.hasMinRole(actor?.role, adminAuth.ROLES.SUPER_ADMIN)) {
    return { error: '仅超级管理员可创建管理员账号' };
  }

  const existing = await db.findAdminUserByUsername(username);
  if (existing) return { error: '账号已存在' };

  const permPack = adminPermissions.sanitizePermissionsInput(body, role, actor);
  const row = await db.insertAdminUser({
    adminId: crypto.randomUUID(),
    username,
    passwordHash: adminAuth.hashPassword(password),
    displayName,
    role,
    mustChangePassword: body.mustChangePassword !== false,
    memberScope: permPack.memberScope,
    permissions: permPack.permissions,
  });

  if (roleIds.length) {
    await rbacRolesApi.assignUserRoles(actor, row.admin_id, roleIds);
  }

  return { ok: true, user: await mapUserAsync(row) };
}

async function updateUser(actor, adminId, patch) {
  const row = await db.findAdminUserById(adminId);
  if (!row) return { error: '账号不存在' };

  if (row.role === adminAuth.ROLES.SUPER_ADMIN && actor?.adminId !== row.admin_id) {
    if (patch.status === 'disabled' || patch.role) {
      return { error: '不能修改超级管理员' };
    }
  }

  const safe = {};
  if (patch.displayName != null) {
    safe.displayName = String(patch.displayName).trim().slice(0, 64);
  }

  let nextRole = patch.role != null ? String(patch.role).toLowerCase() : row.role;
  if (patch.role != null) {
    const role = String(patch.role).toLowerCase();
    if (![adminAuth.ROLES.ADMIN, adminAuth.ROLES.STAFF, adminAuth.ROLES.READONLY].includes(role)) {
      return { error: '角色无效' };
    }
    if (role === adminAuth.ROLES.ADMIN && !adminAuth.hasMinRole(actor?.role, adminAuth.ROLES.SUPER_ADMIN)) {
      return { error: '仅超级管理员可设置管理员角色' };
    }
    safe.role = role;
    nextRole = role;
  }

  if (patch.status != null) {
    const status = String(patch.status).toLowerCase();
    if (!['active', 'disabled'].includes(status)) return { error: '状态无效' };
    if (actor?.adminId === adminId && status === 'disabled') {
      return { error: '不能停用自己的账号' };
    }
    safe.status = status;
  }

  if (patch.password) {
    const check = adminAuth.validatePasswordPolicy(patch.password);
    if (!check.ok) return check;
    safe.passwordHash = adminAuth.hashPassword(patch.password);
    safe.mustChangePassword = false;
  }

  if (patch.memberScope != null || patch.permissions != null || patch.role != null) {
    const permPack = adminPermissions.sanitizePermissionsInput({
      memberScope: patch.memberScope ?? row.member_scope,
      permissions: patch.permissions ?? row.permissions,
    }, nextRole, actor);
    safe.memberScope = permPack.memberScope;
    safe.permissions = permPack.permissions;
  }

  const updated = Object.keys(safe).length
    ? await db.updateAdminUser(adminId, safe)
    : row;

  if (Array.isArray(patch.roleIds)) {
    await rbacRolesApi.assignUserRoles(actor, adminId, patch.roleIds.filter(Boolean));
    const rbacService = require('./rbac/service');
    const rbac = await rbacService.loadAdminRbac(adminId);
    const codes = rbac.roles.map((r) => r.code);
    const legacyRole = inferLegacyRoleFromRbacCodes(codes);
    if (legacyRole !== updated.role && updated.role !== adminAuth.ROLES.SUPER_ADMIN) {
      await db.updateAdminUser(adminId, { role: legacyRole });
      updated.role = legacyRole;
    }
  }

  return { ok: true, user: await mapUserAsync(updated) };
}

async function changeOwnPassword(actor, oldPassword, newPassword) {
  if (!actor?.adminId || actor.adminId === 'legacy-pin') {
    return { error: '请使用账号密码登录后再修改密码' };
  }
  const row = await db.findAdminUserById(actor.adminId);
  if (!row) return { error: '账号不存在' };
  if (!adminAuth.verifyPassword(oldPassword, row.password_hash)) {
    return { error: '原密码不正确' };
  }
  const check = adminAuth.validatePasswordPolicy(newPassword);
  if (!check.ok) return check;
  await db.updateAdminUser(actor.adminId, {
    passwordHash: adminAuth.hashPassword(newPassword),
    mustChangePassword: false,
  });
  return { ok: true };
}

async function ensureBootstrapAdmin() {
  const count = await db.countAdminUsers();
  if (count > 0) return { bootstrapped: false, count };

  const username = adminAuth.normalizeUsername(process.env.ADMIN_USERNAME || 'admin');
  let password = String(process.env.ADMIN_PASSWORD || '').trim();
  const fromPin = String(process.env.ADMIN_PIN || '').trim();

  if (!password) {
    if (fromPin && fromPin.length >= 8) {
      password = fromPin;
    } else if (process.env.NODE_ENV === 'production') {
      console.warn('[admin] 未配置 ADMIN_PASSWORD，跳过默认管理员创建（请手动创建或设置环境变量）');
      return { bootstrapped: false, count: 0, skipped: true };
    } else {
      password = 'Admin@8888';
      console.warn('[admin] 已创建开发默认管理员 admin / Admin@8888 ，生产环境请务必修改');
    }
  }

  await db.insertAdminUser({
    adminId: crypto.randomUUID(),
    username,
    passwordHash: adminAuth.hashPassword(password),
    displayName: '系统管理员',
    role: adminAuth.ROLES.SUPER_ADMIN,
    mustChangePassword: process.env.ADMIN_PASSWORD ? false : true,
    memberScope: adminPermissions.MEMBER_SCOPES.ALL,
    permissions: {},
  });
  console.log(`[admin] 已初始化超级管理员账号: ${username}`);
  return { bootstrapped: true, username };
}

/** 启动时若配置了 ADMIN_PASSWORD，将默认管理员密码与环境变量对齐 */
async function syncAdminPasswordFromEnv() {
  const password = String(process.env.ADMIN_PASSWORD || '').trim();
  if (!password) return { skipped: true };

  const check = adminAuth.validatePasswordPolicy(password);
  if (!check.ok) {
    console.warn('[admin] ADMIN_PASSWORD 未同步:', check.error);
    return check;
  }

  const username = adminAuth.normalizeUsername(process.env.ADMIN_USERNAME || 'admin');
  const row = await db.findAdminUserByUsername(username);
  if (!row) return { skipped: true, reason: 'admin_missing' };

  if (adminAuth.verifyPassword(password, row.password_hash)) {
    return { ok: true, unchanged: true };
  }

  await db.updateAdminUser(row.admin_id, {
    passwordHash: adminAuth.hashPassword(password),
    mustChangePassword: false,
  });
  if (typeof db.updateAdminUserLoginState === 'function') {
    await db.updateAdminUserLoginState(row.admin_id, {
      failedLoginCount: 0,
      lockedUntil: null,
    });
  }
  console.log(`[admin] 已从 ADMIN_PASSWORD 同步账号密码: ${username}`);
  return { ok: true, updated: true };
}

module.exports = {
  listUsers,
  listAdminPicker,
  createUser,
  updateUser,
  changeOwnPassword,
  ensureBootstrapAdmin,
  syncAdminPasswordFromEnv,
  mapUser,
  mapUserAsync,
  getPermissionCatalog: adminPermissions.getCatalogForClient,
};
