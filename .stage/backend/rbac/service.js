/**
 * RBAC 权限服务 — 统一权限解析与校验
 */
const crypto = require('crypto');
const permConfig = require('./permissions.config');
const repository = require('./repository');
const cache = require('./cache');

function isFullAccessLegacyRole(role) {
  const r = String(role || '').toLowerCase();
  return r === 'super_admin' || r === 'legacy_pin';
}

function codesToSet(codes) {
  const set = new Set();
  for (const code of codes || []) {
    set.add(code);
    const legacy = permConfig.RBAC_TO_LEGACY[code];
    if (legacy) set.add(legacy);
  }
  return set;
}

function expandLegacyKeys(storedMap) {
  const set = new Set();
  if (!storedMap || typeof storedMap !== 'object') return set;
  for (const [key, val] of Object.entries(storedMap)) {
    if (!val) continue;
    set.add(key);
    const normalized = permConfig.normalizePermissionKey(key);
    if (normalized) set.add(normalized);
  }
  return set;
}

async function loadAdminRbac(adminId) {
  const cached = cache.getAdminCache(adminId);
  if (cached) return cached;

  const [codes, roles] = await Promise.all([
    repository.resolveAdminPermissionCodes(adminId),
    repository.listAdminRoles(adminId),
  ]);
  const data = { codes, codeSet: codesToSet(codes), roles };
  cache.setAdminCache(adminId, data);
  return data;
}

async function resolveEffectivePermissionSet(userRow, legacyResolver) {
  if (!userRow) return new Set();
  if (isFullAccessLegacyRole(userRow.role)) {
    return codesToSet(permConfig.allActionCodes());
  }

  const rbac = await loadAdminRbac(userRow.admin_id);
  if (rbac.roles.length > 0) {
    if (rbac.codes.length > 0) {
      const expanded = permConfig.expandNavPermissionCodes(rbac.codes);
      return codesToSet(expanded);
    }
    return new Set();
  }

  if (rbac.codes.length > 0) {
    const expanded = permConfig.expandNavPermissionCodes(rbac.codes);
    return codesToSet(expanded);
  }

  if (typeof legacyResolver === 'function') {
    const legacyMap = legacyResolver(userRow.role, userRow.permissions);
    return expandLegacyKeys(legacyMap);
  }
  return expandLegacyKeys(userRow.permissions);
}

function hasPermissionInSet(permSet, key) {
  if (!permSet || !key) return false;
  const keys = permConfig.resolvePermissionKeys(key);
  return keys.some((k) => permSet.has(k));
}

async function hasPermission(user, key) {
  if (!user) return false;
  if (user.isFullAccess || isFullAccessLegacyRole(user.role)) return true;
  if (user.permissionSet instanceof Set) {
    return hasPermissionInSet(user.permissionSet, key);
  }
  if (user.permissions && typeof user.permissions === 'object') {
    const keys = permConfig.resolvePermissionKeys(key);
    return keys.some((k) => !!user.permissions[k]);
  }
  return false;
}

function buildPermissionMapFromSet(permSet) {
  const map = {};
  for (const code of permSet) {
    map[code] = true;
  }
  return map;
}

function buildPermissionTree(flatRows) {
  const byCode = new Map();
  for (const row of flatRows) {
    byCode.set(row.code, {
      id: row.permission_id,
      code: row.code,
      name: row.name,
      type: row.type,
      parentCode: row.parent_code,
      module: row.module,
      sort: row.sort,
      children: [],
    });
  }
  const roots = [];
  for (const node of byCode.values()) {
    if (node.parentCode && byCode.has(node.parentCode)) {
      byCode.get(node.parentCode).children.push(node);
    } else {
      roots.push(node);
    }
  }
  const sortRec = (nodes) => {
    nodes.sort((a, b) => (a.sort - b.sort) || a.code.localeCompare(b.code));
    nodes.forEach((n) => sortRec(n.children));
  };
  sortRec(roots);
  return roots;
}

async function getPermissionTree() {
  const cached = cache.getCatalogCache();
  if (cached?.tree) return cached.tree;
  const rows = await repository.listPermissions();
  const tree = buildPermissionTree(rows);
  cache.setCatalogCache({ tree, flat: rows });
  return tree;
}

async function getFlatPermissions() {
  const cached = cache.getCatalogCache();
  if (cached?.flat) return cached.flat;
  const rows = await repository.listPermissions();
  const tree = buildPermissionTree(rows);
  cache.setCatalogCache({ tree, flat: rows });
  return rows;
}

function mapRoleRow(row) {
  if (!row) return null;
  return {
    roleId: row.role_id,
    code: row.code,
    name: row.name,
    description: row.description,
    status: row.status,
    sort: row.sort,
    dataScope: row.data_scope,
    isSystem: !!row.is_system,
    userCount: row.user_count ?? 0,
    createdAt: row.created_at?.toISOString?.() || row.created_at,
    updatedAt: row.updated_at?.toISOString?.() || row.updated_at,
  };
}

async function getRoleDetail(roleId) {
  const row = await repository.findRoleById(roleId);
  if (!row) return null;
  const [permissionCodes, permissionIds] = await Promise.all([
    repository.listRolePermissionCodes(roleId),
    repository.listRolePermissionIds(roleId),
  ]);
  return {
    ...mapRoleRow(row),
    permissionCodes,
    navMenuCodes: permConfig.collapseToNavCodes(permissionCodes),
    permissionIds,
  };
}

async function createRole(input) {
  const code = String(input.code || '').trim().toLowerCase();
  const name = String(input.name || '').trim();
  if (!code || !name) return { error: '请填写角色编码与名称' };
  if (!/^[a-z][a-z0-9_]{1,48}$/.test(code)) {
    return { error: '角色编码须为小写字母、数字、下划线，且以字母开头' };
  }
  const existing = await repository.findRoleByCode(code);
  if (existing) return { error: '角色编码已存在' };

  const roleId = crypto.randomUUID();
  const row = await repository.insertRole({
    roleId,
    code,
    name,
    description: input.description,
    status: input.status || 'active',
    sort: input.sort ?? 100,
    dataScope: input.dataScope || 'all',
    isSystem: false,
  });

  if (input.permissionCodes != null) {
    const navCodes = permConfig.normalizeRoleNavPermissions(input.permissionCodes);
    const ids = await repository.permissionIdsByCodes(navCodes);
    await repository.setRolePermissions(roleId, ids.map((r) => r.permission_id));
  }

  cache.invalidateAll();
  return { ok: true, role: await getRoleDetail(roleId) };
}

async function updateRole(roleId, input) {
  const row = await repository.findRoleById(roleId);
  if (!row) return { error: '角色不存在' };
  if (row.is_system && input.code && input.code !== row.code) {
    return { error: '系统内置角色不可修改编码' };
  }

  const patch = {};
  if (input.name != null) patch.name = String(input.name).trim();
  if (input.description != null) patch.description = String(input.description).trim();
  if (input.status != null) patch.status = String(input.status).toLowerCase();
  if (input.sort != null) patch.sort = parseInt(input.sort, 10) || 0;
  if (input.dataScope != null) patch.dataScope = String(input.dataScope);

  await repository.updateRole(roleId, patch);

  if (input.permissionCodes != null) {
    const navCodes = permConfig.normalizeRoleNavPermissions(input.permissionCodes);
    const ids = await repository.permissionIdsByCodes(navCodes);
    await repository.setRolePermissions(roleId, ids.map((r) => r.permission_id));
  }

  cache.invalidateAll();
  return { ok: true, role: await getRoleDetail(roleId) };
}

async function copyRole(roleId, input = {}) {
  const src = await getRoleDetail(roleId);
  if (!src) return { error: '源角色不存在' };
  const suffix = Date.now().toString(36).slice(-4);
  return createRole({
    code: input.code || `${src.code}_copy_${suffix}`,
    name: input.name || `${src.name}（副本）`,
    description: src.description,
    status: 'active',
    sort: (src.sort || 0) + 1,
    dataScope: src.dataScope,
    permissionCodes: src.permissionCodes,
  });
}

async function deleteRole(roleId) {
  const result = await repository.deleteRole(roleId);
  if (result?.error) return result;
  cache.invalidateAll();
  return { ok: true };
}

async function assignAdminRoles(adminId, roleIds) {
  await repository.setAdminRoles(adminId, roleIds || []);
  cache.invalidateAdmin(adminId);
  return { ok: true };
}

async function batchAssignRoles(adminIds, roleIds) {
  for (const adminId of adminIds || []) {
    await repository.setAdminRoles(adminId, roleIds || []);
    cache.invalidateAdmin(adminId);
  }
  return { ok: true, count: (adminIds || []).length };
}

module.exports = {
  isFullAccessLegacyRole,
  loadAdminRbac,
  resolveEffectivePermissionSet,
  hasPermission,
  hasPermissionInSet,
  buildPermissionMapFromSet,
  buildPermissionTree,
  getPermissionTree,
  getFlatPermissions,
  mapRoleRow,
  getRoleDetail,
  createRole,
  updateRole,
  copyRole,
  deleteRole,
  assignAdminRoles,
  batchAssignRoles,
};
