/**
 * RBAC 数据访问层
 */
const db = require('../db');

async function ensureSchema() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS rbac_permissions (
      permission_id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      type TEXT NOT NULL DEFAULT 'action',
      parent_code TEXT,
      module TEXT NOT NULL DEFAULT '',
      sort INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      meta JSONB NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_rbac_permissions_parent ON rbac_permissions (parent_code);
    CREATE INDEX IF NOT EXISTS idx_rbac_permissions_module ON rbac_permissions (module);

    CREATE TABLE IF NOT EXISTS rbac_roles (
      role_id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      sort INTEGER NOT NULL DEFAULT 0,
      data_scope TEXT NOT NULL DEFAULT 'all',
      is_system BOOLEAN NOT NULL DEFAULT FALSE,
      meta JSONB NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_rbac_roles_status ON rbac_roles (status);

    CREATE TABLE IF NOT EXISTS rbac_role_permissions (
      role_id TEXT NOT NULL REFERENCES rbac_roles(role_id) ON DELETE CASCADE,
      permission_id TEXT NOT NULL REFERENCES rbac_permissions(permission_id) ON DELETE CASCADE,
      PRIMARY KEY (role_id, permission_id)
    );

    CREATE TABLE IF NOT EXISTS rbac_admin_user_roles (
      admin_id TEXT NOT NULL,
      role_id TEXT NOT NULL REFERENCES rbac_roles(role_id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (admin_id, role_id)
    );
    CREATE INDEX IF NOT EXISTS idx_rbac_admin_user_roles_admin ON rbac_admin_user_roles (admin_id);
  `);
}

async function upsertPermission(row) {
  await db.query(
    `INSERT INTO rbac_permissions (
      permission_id, code, name, type, parent_code, module, sort, status, meta
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'active', '{}')
    ON CONFLICT (code) DO UPDATE SET
      name = EXCLUDED.name,
      type = EXCLUDED.type,
      parent_code = EXCLUDED.parent_code,
      module = EXCLUDED.module,
      sort = EXCLUDED.sort,
      updated_at = NOW()`,
    [row.permissionId, row.code, row.name, row.type, row.parentCode, row.module, row.sort]
  );
}

async function listPermissions() {
  const { rows } = await db.query(
    `SELECT permission_id, code, name, type, parent_code, module, sort, status, meta,
            created_at, updated_at
     FROM rbac_permissions
     WHERE status = 'active'
     ORDER BY sort ASC, code ASC`
  );
  return rows;
}

async function findPermissionByCode(code) {
  const { rows } = await db.query(
    'SELECT * FROM rbac_permissions WHERE code = $1 LIMIT 1',
    [code]
  );
  return rows[0] || null;
}

async function updatePermissionMeta(code, patch) {
  const { rows } = await db.query(
    `UPDATE rbac_permissions SET meta = meta || $2::jsonb, updated_at = NOW()
     WHERE code = $1 RETURNING *`,
    [code, JSON.stringify(patch || {})]
  );
  return rows[0] || null;
}

async function listRoles() {
  const { rows } = await db.query(
    `SELECT r.*,
            (SELECT COUNT(*)::int FROM rbac_admin_user_roles ur WHERE ur.role_id = r.role_id) AS user_count
     FROM rbac_roles r
     ORDER BY r.sort ASC, r.created_at ASC`
  );
  return rows;
}

async function findRoleById(roleId) {
  const { rows } = await db.query(
    'SELECT * FROM rbac_roles WHERE role_id = $1 LIMIT 1',
    [roleId]
  );
  return rows[0] || null;
}

async function findRoleByCode(code) {
  const { rows } = await db.query(
    'SELECT * FROM rbac_roles WHERE code = $1 LIMIT 1',
    [code]
  );
  return rows[0] || null;
}

async function insertRole(row) {
  const { rows } = await db.query(
    `INSERT INTO rbac_roles (
      role_id, code, name, description, status, sort, data_scope, is_system, meta
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
    RETURNING *`,
    [
      row.roleId,
      row.code,
      row.name,
      row.description || '',
      row.status || 'active',
      row.sort ?? 0,
      row.dataScope || 'all',
      !!row.isSystem,
      JSON.stringify(row.meta || {}),
    ]
  );
  return rows[0];
}

async function updateRole(roleId, patch) {
  const fields = [];
  const vals = [roleId];
  let idx = 2;
  const map = {
    name: 'name',
    description: 'description',
    status: 'status',
    sort: 'sort',
    dataScope: 'data_scope',
    meta: 'meta',
  };
  for (const [k, col] of Object.entries(map)) {
    if (patch[k] != null) {
      fields.push(`${col} = $${idx++}`);
      vals.push(k === 'meta' ? JSON.stringify(patch[k]) : patch[k]);
    }
  }
  if (!fields.length) return findRoleById(roleId);
  fields.push('updated_at = NOW()');
  const { rows } = await db.query(
    `UPDATE rbac_roles SET ${fields.join(', ')} WHERE role_id = $1 RETURNING *`,
    vals
  );
  return rows[0] || null;
}

async function deleteRole(roleId) {
  const role = await findRoleById(roleId);
  if (!role) return null;
  if (role.is_system) return { error: '系统内置角色不可删除' };
  await db.query('DELETE FROM rbac_roles WHERE role_id = $1', [roleId]);
  return { ok: true };
}

async function setRolePermissions(roleId, permissionIds) {
  await db.query('DELETE FROM rbac_role_permissions WHERE role_id = $1', [roleId]);
  if (!permissionIds?.length) return;
  const vals = [];
  const placeholders = permissionIds.map((pid, i) => {
    vals.push(roleId, pid);
    return `($${i * 2 + 1}, $${i * 2 + 2})`;
  });
  await db.query(
    `INSERT INTO rbac_role_permissions (role_id, permission_id) VALUES ${placeholders.join(', ')}`,
    vals
  );
}

async function listRolePermissionCodes(roleId) {
  const { rows } = await db.query(
    `SELECT p.code FROM rbac_permissions p
     INNER JOIN rbac_role_permissions rp ON rp.permission_id = p.permission_id
     WHERE rp.role_id = $1 AND p.status = 'active'`,
    [roleId]
  );
  return rows.map((r) => r.code);
}

async function listRolePermissionIds(roleId) {
  const { rows } = await db.query(
    'SELECT permission_id FROM rbac_role_permissions WHERE role_id = $1',
    [roleId]
  );
  return rows.map((r) => r.permission_id);
}

async function listAdminRoleIds(adminId) {
  const { rows } = await db.query(
    'SELECT role_id FROM rbac_admin_user_roles WHERE admin_id = $1',
    [adminId]
  );
  return rows.map((r) => r.role_id);
}

async function listAdminRoles(adminId) {
  const { rows } = await db.query(
    `SELECT r.* FROM rbac_roles r
     INNER JOIN rbac_admin_user_roles ur ON ur.role_id = r.role_id
     WHERE ur.admin_id = $1
     ORDER BY r.sort ASC`,
    [adminId]
  );
  return rows;
}

async function setAdminRoles(adminId, roleIds) {
  await db.query('DELETE FROM rbac_admin_user_roles WHERE admin_id = $1', [adminId]);
  if (!roleIds?.length) return;
  const vals = [];
  const placeholders = roleIds.map((rid, i) => {
    vals.push(adminId, rid);
    return `($${i * 2 + 1}, $${i * 2 + 2})`;
  });
  await db.query(
    `INSERT INTO rbac_admin_user_roles (admin_id, role_id) VALUES ${placeholders.join(', ')}`,
    vals
  );
}

async function listUsersByRole(roleId) {
  const { rows } = await db.query(
    `SELECT u.admin_id, u.username, u.display_name, u.status, u.role AS legacy_role
     FROM admin_users u
     INNER JOIN rbac_admin_user_roles ur ON ur.admin_id = u.admin_id
     WHERE ur.role_id = $1
     ORDER BY u.username ASC`,
    [roleId]
  );
  return rows;
}

async function resolveAdminPermissionCodes(adminId) {
  const { rows } = await db.query(
    `SELECT DISTINCT p.code
     FROM rbac_permissions p
     INNER JOIN rbac_role_permissions rp ON rp.permission_id = p.permission_id
     INNER JOIN rbac_admin_user_roles ur ON ur.role_id = rp.role_id
     INNER JOIN rbac_roles r ON r.role_id = ur.role_id
     WHERE ur.admin_id = $1
       AND p.status = 'active'
       AND r.status = 'active'`,
    [adminId]
  );
  return rows.map((r) => r.code);
}

async function permissionIdsByCodes(codes) {
  if (!codes?.length) return [];
  const { rows } = await db.query(
    'SELECT permission_id, code FROM rbac_permissions WHERE code = ANY($1::text[])',
    [codes]
  );
  return rows;
}

module.exports = {
  ensureSchema,
  upsertPermission,
  listPermissions,
  findPermissionByCode,
  updatePermissionMeta,
  listRoles,
  findRoleById,
  findRoleByCode,
  insertRole,
  updateRole,
  deleteRole,
  setRolePermissions,
  listRolePermissionCodes,
  listRolePermissionIds,
  listAdminRoleIds,
  listAdminRoles,
  setAdminRoles,
  listUsersByRole,
  resolveAdminPermissionCodes,
  permissionIdsByCodes,
};
