/**
 * RBAC 角色管理 API 业务层
 */
const repository = require('./repository');
const service = require('./service');
const cache = require('./cache');
const permConfig = require('./permissions.config');

async function listRoles(actor) {
  const canView = await service.hasPermission(actor, 'system:role:view');
  if (!canView && !service.isFullAccessLegacyRole(actor?.role)) {
    return { error: '无权查看角色', code: 'FORBIDDEN' };
  }
  const rows = await repository.listRoles();
  return { ok: true, roles: rows.map(service.mapRoleRow) };
}

async function getRole(roleId, actor) {
  const canView = await service.hasPermission(actor, 'system:role:view');
  if (!canView && !service.isFullAccessLegacyRole(actor?.role)) {
    return { error: '无权查看角色', code: 'FORBIDDEN' };
  }
  const role = await service.getRoleDetail(roleId);
  if (!role) return { error: '角色不存在' };
  return { ok: true, role };
}

async function createRole(actor, body) {
  if (!await service.hasPermission(actor, 'system:role:create')
    && !service.isFullAccessLegacyRole(actor?.role)) {
    return { error: '无权创建角色', code: 'FORBIDDEN' };
  }
  return service.createRole(body);
}

async function updateRole(actor, roleId, body) {
  if (!await service.hasPermission(actor, 'system:role:update')
    && !service.isFullAccessLegacyRole(actor?.role)) {
    return { error: '无权编辑角色', code: 'FORBIDDEN' };
  }
  const row = await repository.findRoleById(roleId);
  if (row?.code === 'super_admin' && body.status === 'disabled') {
    return { error: '不能禁用超级管理员角色' };
  }
  return service.updateRole(roleId, body);
}

async function deleteRole(actor, roleId) {
  if (!await service.hasPermission(actor, 'system:role:delete')
    && !service.isFullAccessLegacyRole(actor?.role)) {
    return { error: '无权删除角色', code: 'FORBIDDEN' };
  }
  return service.deleteRole(roleId);
}

async function copyRole(actor, roleId, body) {
  if (!await service.hasPermission(actor, 'system:role:create')
    && !service.isFullAccessLegacyRole(actor?.role)) {
    return { error: '无权复制角色', code: 'FORBIDDEN' };
  }
  return service.copyRole(roleId, body);
}

async function listRoleUsers(actor, roleId) {
  if (!await service.hasPermission(actor, 'system:role:view')
    && !service.isFullAccessLegacyRole(actor?.role)) {
    return { error: '无权查看', code: 'FORBIDDEN' };
  }
  const users = await repository.listUsersByRole(roleId);
  return {
    ok: true,
    users: users.map((u) => ({
      adminId: u.admin_id,
      username: u.username,
      displayName: u.display_name,
      status: u.status,
      legacyRole: u.legacy_role,
    })),
  };
}

async function getPermissionTree(actor) {
  const canView = await service.hasPermission(actor, 'system:permission:view')
    || await service.hasPermission(actor, 'system:role:view');
  if (!canView && !service.isFullAccessLegacyRole(actor?.role)) {
    return { error: '无权查看权限', code: 'FORBIDDEN' };
  }
  const tree = await service.getPermissionTree();
  return { ok: true, tree };
}

async function listPermissions(actor) {
  const canView = await service.hasPermission(actor, 'system:permission:view');
  if (!canView && !service.isFullAccessLegacyRole(actor?.role)) {
    return { error: '无权查看权限', code: 'FORBIDDEN' };
  }
  const flat = await service.getFlatPermissions();
  return { ok: true, permissions: flat.map((p) => ({
    id: p.permission_id,
    code: p.code,
    name: p.name,
    type: p.type,
    parentCode: p.parent_code,
    module: p.module,
    sort: p.sort,
  })) };
}

async function updatePermission(actor, code, body) {
  if (!await service.hasPermission(actor, 'system:permission:update')
    && !service.isFullAccessLegacyRole(actor?.role)) {
    return { error: '无权编辑权限', code: 'FORBIDDEN' };
  }
  const row = await repository.updatePermissionMeta(code, body?.meta || body);
  if (!row) return { error: '权限不存在' };
  cache.invalidateCatalog();
  return { ok: true, permission: { code: row.code, name: row.name, meta: row.meta } };
}

async function assignUserRoles(actor, adminId, roleIds) {
  if (!await service.hasPermission(actor, 'system:user:update')
    && !service.isFullAccessLegacyRole(actor?.role)) {
    return { error: '无权修改用户角色', code: 'FORBIDDEN' };
  }
  await service.assignAdminRoles(adminId, roleIds);
  return { ok: true };
}

async function batchAssignUserRoles(actor, adminIds, roleIds) {
  if (!await service.hasPermission(actor, 'system:user:update')
    && !service.isFullAccessLegacyRole(actor?.role)) {
    return { error: '无权批量设置角色', code: 'FORBIDDEN' };
  }
  return service.batchAssignRoles(adminIds, roleIds);
}

async function getNavMenus(actor) {
  const canView = await service.hasPermission(actor, 'system:role:view');
  if (!canView && !service.isFullAccessLegacyRole(actor?.role)) {
    return { error: '无权查看', code: 'FORBIDDEN' };
  }
  return { ok: true, groups: permConfig.NAV_MENU_GROUPS, menus: permConfig.flatNavMenuLeaves() };
}

module.exports = {
  listRoles,
  getRole,
  createRole,
  updateRole,
  deleteRole,
  copyRole,
  listRoleUsers,
  getPermissionTree,
  getNavMenus,
  listPermissions,
  updatePermission,
  assignUserRoles,
  batchAssignUserRoles,
};
