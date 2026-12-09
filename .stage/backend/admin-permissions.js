/**
 * 后台细粒度权限：功能模块、按钮操作、会员数据范围（全部 / 仅自己录入）
 * 与 RBAC 模块桥接：登录/鉴权时合并角色权限与 legacy 存储
 */

const rbacService = require('./rbac/service');
const permConfig = require('./rbac/permissions.config');

const ROLES = Object.freeze({
  SUPER_ADMIN: 'super_admin',
  ADMIN: 'admin',
  STAFF: 'staff',
  READONLY: 'readonly',
});

const MEMBER_SCOPES = Object.freeze({
  ALL: 'all',
  OWN: 'own',
});

const PERMISSION_KEYS = Object.freeze({
  NAV_MEMBERS: 'nav.members',
  NAV_SOCIAL: 'nav.social',
  NAV_HEARTPICK: 'nav.heartpick',
  NAV_TUESDAY: 'nav.tuesday',
  NAV_ASSESSMENT: 'nav.assessment',
  NAV_VERIFY: 'nav.verify',
  NAV_ADMIN_USERS: 'nav.admin_users',
  NAV_ROLES: 'nav.roles',
  NAV_PERMISSIONS: 'nav.permissions',

  MEMBERS_VIEW: 'members.view',
  MEMBERS_CREATE: 'members.create',
  MEMBERS_EDIT: 'members.edit',
  MEMBERS_DELETE: 'members.delete',
  MEMBERS_PURGE: 'members.purge',
  MEMBERS_EXPORT: 'members.export',
  MEMBERS_IMPORT: 'members.import',
  MEMBERS_FOLLOW: 'members.follow',
  MEMBERS_REVIEW: 'members.review',
  MEMBERS_TIER: 'members.tier',
  MEMBERS_DATES: 'members.dates',
  MEMBERS_MATCH: 'members.match',
  MEMBERS_PHOTOS: 'members.photos',
  MEMBERS_REGISTER_LINK: 'members.register_link',

  SOCIAL_VIEW: 'social.view',
  SOCIAL_EDIT: 'social.edit',

  HEARTPICK_VIEW: 'heartpick.view',
  HEARTPICK_EDIT: 'heartpick.edit',

  TUESDAY_VIEW: 'tuesday.view',
  TUESDAY_EDIT: 'tuesday.edit',

  ASSESSMENT_VIEW: 'assessment.view',
  ASSESSMENT_EDIT: 'assessment.edit',

  SYSTEM_USERS: 'system.users',
  SYSTEM_AUDIT: 'system.audit',
  SYSTEM_SECURITY: 'system.security',
});

const ALL_KEYS = Object.freeze(Object.values(PERMISSION_KEYS));

const PERMISSION_CATALOG = Object.freeze([
  {
    id: 'nav',
    label: '功能模块',
    hint: '控制左侧导航与页面入口',
    items: [
      { key: PERMISSION_KEYS.NAV_MEMBERS, label: '会员管理平台' },
      { key: PERMISSION_KEYS.NAV_VERIFY, label: '现场验码' },
      { key: PERMISSION_KEYS.NAV_SOCIAL, label: '活动管理' },
      { key: PERMISSION_KEYS.NAV_HEARTPICK, label: '心动互选' },
      { key: PERMISSION_KEYS.NAV_TUESDAY, label: '周五专场' },
      { key: PERMISSION_KEYS.NAV_ASSESSMENT, label: '测评意向' },
      { key: PERMISSION_KEYS.NAV_ADMIN_USERS, label: '账号管理' },
      { key: PERMISSION_KEYS.NAV_ROLES, label: '角色管理' },
      { key: PERMISSION_KEYS.NAV_PERMISSIONS, label: '权限管理' },
    ],
  },
  {
    id: 'members',
    label: '会员操作',
    hint: '按钮与接口写操作',
    items: [
      { key: PERMISSION_KEYS.MEMBERS_VIEW, label: '查看会员资料' },
      { key: PERMISSION_KEYS.MEMBERS_CREATE, label: '登记 / 快速录入' },
      { key: PERMISSION_KEYS.MEMBERS_EDIT, label: '编辑资料' },
      { key: PERMISSION_KEYS.MEMBERS_FOLLOW, label: '跟进记录' },
      { key: PERMISSION_KEYS.MEMBERS_REVIEW, label: '资料审核' },
      { key: PERMISSION_KEYS.MEMBERS_TIER, label: '会员等级与权益' },
      { key: PERMISSION_KEYS.MEMBERS_DATES, label: '派对管理' },
      { key: PERMISSION_KEYS.MEMBERS_MATCH, label: '匹配推荐' },
      { key: PERMISSION_KEYS.MEMBERS_PHOTOS, label: '照片管理' },
      { key: PERMISSION_KEYS.MEMBERS_REGISTER_LINK, label: '现场登记链接 / 二维码' },
      { key: PERMISSION_KEYS.MEMBERS_EXPORT, label: '导出会员' },
      { key: PERMISSION_KEYS.MEMBERS_IMPORT, label: '批量导入' },
      { key: PERMISSION_KEYS.MEMBERS_DELETE, label: '删除会员' },
      { key: PERMISSION_KEYS.MEMBERS_PURGE, label: '永久删除' },
    ],
  },
  {
    id: 'social',
    label: '活动管理',
    items: [
      { key: PERMISSION_KEYS.SOCIAL_VIEW, label: '查看活动' },
      { key: PERMISSION_KEYS.SOCIAL_EDIT, label: '编辑活动' },
    ],
  },
  {
    id: 'heartpick',
    label: '心动互选',
    items: [
      { key: PERMISSION_KEYS.HEARTPICK_VIEW, label: '查看' },
      { key: PERMISSION_KEYS.HEARTPICK_EDIT, label: '编辑 / 操作' },
    ],
  },
  {
    id: 'tuesday',
    label: '周五专场',
    items: [
      { key: PERMISSION_KEYS.TUESDAY_VIEW, label: '查看' },
      { key: PERMISSION_KEYS.TUESDAY_EDIT, label: '编辑 / 运行匹配' },
    ],
  },
  {
    id: 'assessment',
    label: '测评意向',
    items: [
      { key: PERMISSION_KEYS.ASSESSMENT_VIEW, label: '查看' },
      { key: PERMISSION_KEYS.ASSESSMENT_EDIT, label: '处理意向' },
    ],
  },
  {
    id: 'system',
    label: '系统管理',
    items: [
      { key: PERMISSION_KEYS.SYSTEM_USERS, label: '账号管理' },
      { key: PERMISSION_KEYS.SYSTEM_AUDIT, label: '操作审计' },
      { key: PERMISSION_KEYS.SYSTEM_SECURITY, label: '安全设置 / PIN' },
    ],
  },
]);

const ROLE_DEFAULTS = Object.freeze({
  [ROLES.SUPER_ADMIN]: {
    memberScope: MEMBER_SCOPES.ALL,
    permissions: null,
  },
  [ROLES.ADMIN]: {
    memberScope: MEMBER_SCOPES.ALL,
    permissions: ALL_KEYS,
  },
  [ROLES.STAFF]: {
    memberScope: MEMBER_SCOPES.OWN,
    permissions: [
      PERMISSION_KEYS.NAV_MEMBERS,
      PERMISSION_KEYS.NAV_VERIFY,
      PERMISSION_KEYS.NAV_SOCIAL,
      PERMISSION_KEYS.NAV_HEARTPICK,
      PERMISSION_KEYS.NAV_TUESDAY,
      PERMISSION_KEYS.NAV_ASSESSMENT,
      PERMISSION_KEYS.MEMBERS_VIEW,
      PERMISSION_KEYS.MEMBERS_CREATE,
      PERMISSION_KEYS.MEMBERS_EDIT,
      PERMISSION_KEYS.MEMBERS_FOLLOW,
      PERMISSION_KEYS.MEMBERS_REVIEW,
      PERMISSION_KEYS.MEMBERS_TIER,
      PERMISSION_KEYS.MEMBERS_DATES,
      PERMISSION_KEYS.MEMBERS_MATCH,
      PERMISSION_KEYS.MEMBERS_PHOTOS,
      PERMISSION_KEYS.MEMBERS_REGISTER_LINK,
      PERMISSION_KEYS.SOCIAL_VIEW,
      PERMISSION_KEYS.HEARTPICK_VIEW,
      PERMISSION_KEYS.TUESDAY_VIEW,
      PERMISSION_KEYS.ASSESSMENT_VIEW,
    ],
  },
  [ROLES.READONLY]: {
    memberScope: MEMBER_SCOPES.OWN,
    permissions: [
      PERMISSION_KEYS.NAV_MEMBERS,
      PERMISSION_KEYS.NAV_SOCIAL,
      PERMISSION_KEYS.NAV_HEARTPICK,
      PERMISSION_KEYS.NAV_TUESDAY,
      PERMISSION_KEYS.NAV_ASSESSMENT,
      PERMISSION_KEYS.MEMBERS_VIEW,
      PERMISSION_KEYS.SOCIAL_VIEW,
      PERMISSION_KEYS.HEARTPICK_VIEW,
      PERMISSION_KEYS.TUESDAY_VIEW,
      PERMISSION_KEYS.ASSESSMENT_VIEW,
    ],
  },
  legacy_pin: {
    memberScope: MEMBER_SCOPES.ALL,
    permissions: null,
  },
});

const NAV_PERMISSION_BY_PAGE = Object.freeze({
  'member-manage': PERMISSION_KEYS.NAV_MEMBERS,
  'member-verify': PERMISSION_KEYS.NAV_VERIFY,
  'member-admin': PERMISSION_KEYS.NAV_VERIFY,
  'social-activity-admin': PERMISSION_KEYS.NAV_SOCIAL,
  'heartpick-live': 'nav:heartpick_live',
  'heartpick-history': 'nav:heartpick_history',
  'tuesday-match-admin': PERMISSION_KEYS.NAV_TUESDAY,
  'assessment-interests': PERMISSION_KEYS.NAV_ASSESSMENT,
  'admin-users': PERMISSION_KEYS.NAV_ADMIN_USERS,
  'admin-roles': PERMISSION_KEYS.NAV_ROLES,
  'admin-permissions-manage': PERMISSION_KEYS.NAV_PERMISSIONS,
});

const MEMBER_MANAGE_TAB_PERMISSIONS = Object.freeze({
  dashboard: 'nav:member:dashboard',
  members: 'nav:member:members',
  live: 'nav:member:live',
  benefits: 'nav:member:benefits',
  dates: 'nav:member:dates',
  match: 'nav:member:match',
});

function isFullAccessRole(role) {
  const r = String(role || '').toLowerCase();
  return r === ROLES.SUPER_ADMIN || r === 'legacy_pin';
}

function normalizeMemberScope(scope, role) {
  const s = String(scope || '').toLowerCase();
  if (s === MEMBER_SCOPES.OWN) return MEMBER_SCOPES.OWN;
  if (isFullAccessRole(role)) return MEMBER_SCOPES.ALL;
  return MEMBER_SCOPES.ALL;
}

function parseStoredPermissions(raw) {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      return parseStoredPermissions(JSON.parse(raw));
    } catch {
      return {};
    }
  }
  if (Array.isArray(raw)) {
    const map = {};
    raw.forEach((k) => {
      if (ALL_KEYS.includes(k)) map[k] = true;
    });
    return map;
  }
  if (typeof raw === 'object') {
    const map = {};
    for (const key of ALL_KEYS) {
      if (raw[key] === true) map[key] = true;
    }
    return map;
  }
  return {};
}

function roleDefaultPermissionSet(role) {
  const def = ROLE_DEFAULTS[String(role || '').toLowerCase()] || ROLE_DEFAULTS[ROLES.STAFF];
  if (def.permissions === null) {
    const map = {};
    ALL_KEYS.forEach((k) => { map[k] = true; });
    return map;
  }
  const map = {};
  ALL_KEYS.forEach((k) => { map[k] = false; });
  def.permissions.forEach((k) => { map[k] = true; });
  return map;
}

function resolveEffectivePermissions(role, storedPermissions) {
  if (isFullAccessRole(role)) {
    return roleDefaultPermissionSet(role);
  }
  const stored = parseStoredPermissions(storedPermissions);
  const hasStored = Object.keys(stored).length > 0;
  if (!hasStored) {
    return roleDefaultPermissionSet(role);
  }
  const map = {};
  ALL_KEYS.forEach((k) => { map[k] = !!stored[k]; });
  return map;
}

function memberScopeFromRow(row) {
  if (!row) return MEMBER_SCOPES.ALL;
  if (isFullAccessRole(row.role)) return MEMBER_SCOPES.ALL;
  return normalizeMemberScope(row.member_scope, row.role);
}

function buildAdminUserAuth(row) {
  if (!row) return null;
  const role = row.role;
  const permissions = resolveEffectivePermissions(role, row.permissions);
  return {
    adminId: row.admin_id,
    username: row.username,
    displayName: row.display_name || row.username,
    role,
    memberScope: memberScopeFromRow(row),
    permissions,
    mustChangePassword: !!row.must_change_password,
    isFullAccess: isFullAccessRole(role),
  };
}

async function buildAdminUserAuthAsync(row) {
  if (!row) return null;
  const base = buildAdminUserAuth(row);
  if (isFullAccessRole(row.role)) {
    const permSet = await rbacService.resolveEffectivePermissionSet(row, resolveEffectivePermissions);
    return {
      ...base,
      permissions: rbacService.buildPermissionMapFromSet(permSet),
      isFullAccess: true,
      rbacRoleIds: [],
      rbacRoles: [],
    };
  }

  const rbac = await rbacService.loadAdminRbac(row.admin_id);
  const permSet = await rbacService.resolveEffectivePermissionSet(row, resolveEffectivePermissions);

  let permissions;
  if (rbac.roles.length > 0) {
    // 已绑定 RBAC 角色时仅以角色权限为准（含 guest 等空权限角色，不再回落 legacy 默认）
    permissions = rbacService.buildPermissionMapFromSet(permSet);
  } else {
    permissions = resolveEffectivePermissions(row.role, row.permissions);
  }

  let memberScope = base.memberScope;
  if (rbac.roles.length > 0) {
    memberScope = rbac.roles.some((r) => r.data_scope === 'own')
      ? MEMBER_SCOPES.OWN
      : MEMBER_SCOPES.ALL;
  }

  return {
    ...base,
    permissions,
    memberScope,
    rbacRoleIds: rbac.roles.map((r) => r.role_id),
    rbacRoles: rbac.roles.map((r) => ({
      roleId: r.role_id,
      code: r.code,
      name: r.name,
      dataScope: r.data_scope,
    })),
  };
}

function hasAnyMemberTabPermission(user) {
  if (!user) return false;
  return permConfig.MEMBER_MANAGE_TAB_CODES.some((code) => hasPermission(user, code));
}

function usesStrictMemberTabs(user) {
  if (!user) return false;
  return usesRbacRoles(user) || hasAnyMemberTabPermission(user);
}

function usesRbacRoles(user) {
  if (!user) return false;
  return (user.rbacRoleIds?.length > 0) || (user.rbacRoles?.length > 0);
}

function hasMemberManageTab(user, tabOrCode) {
  if (!user) return false;
  if (isFullAccessRole(user.role) || user.isFullAccess) return true;
  const code = MEMBER_MANAGE_TAB_PERMISSIONS[tabOrCode] || tabOrCode;
  if (usesStrictMemberTabs(user)) {
    return hasPermission(user, code);
  }
  if (hasPermission(user, PERMISSION_KEYS.NAV_MEMBERS) || hasPermission(user, 'nav:member')) {
    return true;
  }
  return hasPermission(user, code);
}

function canAccessNavPage(user, pageId) {
  if (!user) return false;
  if (isFullAccessRole(user.role) || user.isFullAccess) return true;
  if (pageId === 'member-manage') {
    return hasAnyMemberTabPermission(user)
      || hasPermission(user, PERMISSION_KEYS.NAV_MEMBERS)
      || hasPermission(user, 'nav:member');
  }
  const key = NAV_PERMISSION_BY_PAGE[pageId];
  if (!key) return false;
  return hasPermission(user, key);
}

function hasPermission(user, key) {
  if (!user) return false;
  if (isFullAccessRole(user.role) || user.isFullAccess) return true;
  const keys = permConfig.resolvePermissionKeys(key);
  if (user.permissions && typeof user.permissions === 'object') {
    return keys.some((k) => !!user.permissions[k]);
  }
  const map = resolveEffectivePermissions(user.role, user.permissionsRaw || user.permissions);
  return keys.some((k) => !!map[k]);
}

function memberScope(user) {
  if (!user) return MEMBER_SCOPES.ALL;
  if (user.memberScope) return user.memberScope;
  if (isFullAccessRole(user.role)) return MEMBER_SCOPES.ALL;
  return MEMBER_SCOPES.ALL;
}

function canAccessMember(user, member) {
  if (!user || !member) return false;
  if (isFullAccessRole(user.role)) return true;
  if (!hasPermission(user, PERMISSION_KEYS.MEMBERS_VIEW)) return false;
  if (memberScope(user) !== MEMBER_SCOPES.OWN) return true;
  const adminId = String(user.adminId || '').trim();
  if (!adminId || adminId === 'legacy-pin') return true;
  const ownerId = memberRegisteredByAdminId(member?.meta);
  if (!ownerId) return false;
  return ownerId === adminId;
}

function permissionsForApi(user) {
  if (!user) return {};
  if (user.permissions && typeof user.permissions === 'object' && !Array.isArray(user.permissions)) {
    return { ...user.permissions };
  }
  return resolveEffectivePermissions(user.role, user.permissions);
}

function sanitizePermissionsInput(input, role, actor) {
  const targetRole = String(role || ROLES.STAFF).toLowerCase();
  if (targetRole === ROLES.SUPER_ADMIN) {
    return { permissions: null, memberScope: MEMBER_SCOPES.ALL };
  }

  let memberScopeVal = normalizeMemberScope(input?.memberScope ?? input?.member_scope, targetRole);
  if (isFullAccessRole(targetRole)) {
    memberScopeVal = MEMBER_SCOPES.ALL;
  }

  const requested = parseStoredPermissions(input?.permissions);
  const hasAny = Object.keys(requested).length > 0;
  let map = hasAny ? requested : roleDefaultPermissionSet(targetRole);

  if (actor && !isFullAccessRole(actor.role)) {
    const actorMap = permissionsForApi(actor);
    ALL_KEYS.forEach((k) => {
      if (map[k] && !actorMap[k]) map[k] = false;
    });
    if (memberScopeVal === MEMBER_SCOPES.ALL && memberScope(actor) !== MEMBER_SCOPES.ALL) {
      memberScopeVal = MEMBER_SCOPES.OWN;
    }
    if (hasPermission(actor, PERMISSION_KEYS.SYSTEM_USERS) === false) {
      map[PERMISSION_KEYS.SYSTEM_USERS] = false;
      map[PERMISSION_KEYS.SYSTEM_AUDIT] = false;
      map[PERMISSION_KEYS.SYSTEM_SECURITY] = false;
    }
  }

  const out = {};
  ALL_KEYS.forEach((k) => { out[k] = !!map[k]; });
  return { permissions: out, memberScope: memberScopeVal };
}

function summarizePermissions(permissions, meta = {}) {
  if (meta.rbacRoles?.length) {
    return meta.rbacRoles.map((r) => r.name).join('、');
  }
  const map = permissions || {};
  const legacyEnabled = ALL_KEYS.filter((k) => map[k]);
  const rbacEnabled = Object.keys(map).filter((k) => map[k] && !ALL_KEYS.includes(k));
  if (legacyEnabled.length === ALL_KEYS.length || rbacEnabled.length >= permConfig.allActionCodes().length) {
    return '全部权限';
  }
  if (!legacyEnabled.length && !rbacEnabled.length) return '无权限';
  if (legacyEnabled.length <= 4 && !rbacEnabled.length) {
    const labels = [];
    PERMISSION_CATALOG.forEach((g) => {
      g.items.forEach((it) => {
        if (map[it.key]) labels.push(it.label);
      });
    });
    return labels.slice(0, 4).join('、') + (labels.length > 4 ? '…' : '');
  }
  const total = new Set([...legacyEnabled, ...rbacEnabled]).size;
  return `${total} 项权限`;
}

function getCatalogForClient() {
  return {
    memberScopes: [
      { value: MEMBER_SCOPES.ALL, label: '全部会员' },
      { value: MEMBER_SCOPES.OWN, label: '仅自己录入的会员' },
    ],
    groups: PERMISSION_CATALOG.map((g) => ({
      id: g.id,
      label: g.label,
      hint: g.hint || '',
      items: g.items.map((it) => ({ key: it.key, label: it.label })),
    })),
    roleDefaults: Object.fromEntries(
      Object.entries(ROLE_DEFAULTS).map(([role, def]) => [
        role,
        {
          memberScope: def.memberScope,
          permissions: def.permissions === null
            ? ALL_KEYS.reduce((acc, k) => { acc[k] = true; return acc; }, {})
            : ALL_KEYS.reduce((acc, k) => {
              acc[k] = def.permissions.includes(k);
              return acc;
            }, {}),
        },
      ])
    ),
    allKeys: ALL_KEYS,
  };
}

module.exports = {
  PERMISSION_KEYS,
  MEMBER_SCOPES,
  ALL_KEYS,
  PERMISSION_CATALOG,
  ROLE_DEFAULTS,
  NAV_PERMISSION_BY_PAGE,
  MEMBER_MANAGE_TAB_PERMISSIONS,
  buildAdminUserAuth,
  buildAdminUserAuthAsync,
  resolveEffectivePermissions,
  roleDefaultPermissionSet,
  hasPermission,
  hasAnyMemberTabPermission,
  hasMemberManageTab,
  canAccessNavPage,
  memberScope,
  canAccessMember,
  permissionsForApi,
  sanitizePermissionsInput,
  summarizePermissions,
  getCatalogForClient,
  normalizeMemberScope,
};
