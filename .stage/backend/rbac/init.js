/**
 * RBAC 初始化 — 同步权限树、创建默认角色
 */
const crypto = require('crypto');
const permConfig = require('./permissions.config');
const repository = require('./repository');
const cache = require('./cache');

const DEFAULT_ROLES = [
  {
    code: 'super_admin',
    name: '超级管理员',
    description: '拥有全部权限',
    sort: 1,
    isSystem: true,
    allPermissions: true,
  },
  {
    code: 'admin',
    name: '管理员',
    description: '拥有绝大多数业务与系统权限',
    sort: 10,
    isSystem: true,
    // 管理员角色包含角色管理权限（超级管理员除外已拥有全部权限）
    permissionCodes: null,
    extraPermissionCodes: [
      'system:role:view', 'system:role:create', 'system:role:update', 'system:role:delete',
      'nav:roles',
    ],
  },
  {
    code: 'matchmaker',
    name: '红娘',
    description: '会员、匹配、邀约、反馈、AI建议',
    sort: 20,
    isSystem: true,
    permissionCodes: [
      'nav:member:dashboard', 'nav:member:members', 'nav:member:live',
      'nav:member:dates', 'nav:member:match',
      'nav:verify', 'nav:tuesday', 'nav:assessment',
      'nav:heartpick_live', 'nav:heartpick_history',
      'member:view', 'member:create', 'member:update', 'member:detail', 'member:contact',
      'member:follow', 'member:review', 'member:dates', 'member:match', 'member:photos',
      'member:verify:view', 'member:verify:edit',
      'member:assessment:view', 'member:assessment:edit',
      'match:view', 'match:manual', 'match:ai', 'match:edit',
      'matchmaker:member:view', 'matchmaker:ai:view',
      'matchmaker:invite:create', 'matchmaker:invite:update', 'matchmaker:invite:cancel',
      'matchmaker:feedback:write', 'matchmaker:feedback:view',
      'ai:view', 'ai:generate',
    ],
  },
  {
    code: 'operator',
    name: '运营',
    description: '活动、Banner、公告、内容',
    sort: 30,
    isSystem: true,
    permissionCodes: [
      'nav:social',
      'ops:activity:view', 'ops:activity:edit',
      'ops:banner:view', 'ops:banner:edit',
      'ops:announce:view', 'ops:announce:edit',
      'ops:content:view', 'ops:content:edit',
    ],
  },
  {
    code: 'customer_service',
    name: '客服',
    description: '查看会员、订单、反馈',
    sort: 40,
    isSystem: true,
    permissionCodes: [
      'nav:member:live',
      'service:member:view', 'service:order:view', 'service:feedback:view',
    ],
  },
  {
    code: 'finance',
    name: '财务',
    description: '订单、支付、退款、统计',
    sort: 50,
    isSystem: true,
    permissionCodes: [
      'finance:order:view', 'finance:payment:view', 'finance:refund:edit', 'finance:stats:view',
    ],
  },
  {
    code: 'guest',
    name: '游客',
    description: '仅登录后台，无业务权限',
    sort: 99,
    isSystem: true,
    permissionCodes: [],
  },
];

function adminPermissionCodes() {
  const all = permConfig.allActionCodes();
  const exclude = new Set([
    'system:permission:update',
  ]);
  return all.filter((c) => !exclude.has(c));
}

async function syncPermissionsFromConfig() {
  const flat = permConfig.flattenTree(permConfig.PERMISSION_TREE);
  for (const node of flat) {
    await repository.upsertPermission({
      permissionId: crypto.createHash('sha1').update(`perm:${node.code}`).digest('hex').slice(0, 32),
      code: node.code,
      name: node.name,
      type: node.type,
      parentCode: node.parentCode,
      module: node.module || node.code.split(':')[0],
      sort: node.sort ?? 0,
    });
  }
  cache.invalidateCatalog();
}

async function ensureDefaultRole(def, allActionCodes) {
  let row = await repository.findRoleByCode(def.code);
  const isNew = !row;
  if (!row) {
    row = await repository.insertRole({
      roleId: crypto.randomUUID(),
      code: def.code,
      name: def.name,
      description: def.description,
      status: 'active',
      sort: def.sort,
      dataScope: def.code === 'matchmaker' ? 'own' : 'all',
      isSystem: !!def.isSystem,
    });
  }

  let codes = def.permissionCodes;
  if (def.allPermissions) {
    codes = allActionCodes;
  } else if (codes === null) {
    codes = adminPermissionCodes();
  }
  if (def.extraPermissionCodes?.length) {
    codes = [...new Set([...(codes || []), ...def.extraPermissionCodes])];
  }

  if (!codes?.length) return row;

  const forceSync = process.env.RBAC_FORCE_SYNC_ROLES === '1'
    || process.env.RBAC_FORCE_SYNC_ROLES === 'true';

  if (isNew || forceSync) {
    const ids = await repository.permissionIdsByCodes(codes);
    await repository.setRolePermissions(row.role_id, ids.map((r) => r.permission_id));
    return row;
  }

  const existingIds = await repository.listRolePermissionIds(row.role_id);
  if (!existingIds.length) {
    const ids = await repository.permissionIdsByCodes(codes);
    await repository.setRolePermissions(row.role_id, ids.map((r) => r.permission_id));
  }
  return row;
}

async function migrateLegacyAdminUsers() {
  const db = require('../db');
  const { rows } = await db.query('SELECT admin_id, role FROM admin_users');
  const roleMap = {
    super_admin: 'super_admin',
    admin: 'admin',
    staff: 'matchmaker',
    readonly: 'guest',
  };

  for (const user of rows) {
    const existing = await repository.listAdminRoleIds(user.admin_id);
    if (existing.length > 0) continue;

    const rbacCode = roleMap[user.role] || 'guest';
    const role = await repository.findRoleByCode(rbacCode);
    if (role) {
      await repository.setAdminRoles(user.admin_id, [role.role_id]);
    }
  }
}

async function initRbac() {
  await repository.ensureSchema();
  await syncPermissionsFromConfig();

  const allCodes = permConfig.allActionCodes();
  for (const def of DEFAULT_ROLES) {
    await ensureDefaultRole(def, allCodes);
  }

  await migrateLegacyAdminUsers();
  cache.invalidateAll();
  console.log('[rbac] 权限树与默认角色已同步');
}

module.exports = {
  DEFAULT_ROLES,
  syncPermissionsFromConfig,
  initRbac,
};
