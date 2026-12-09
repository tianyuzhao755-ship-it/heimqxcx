/**
 * RBAC 导航权限单元测试 — 红娘仅会员库+现场验码时不应看到周二匹配及其他子页
 */
require('../load-env');

const adminPermissions = require('../admin-permissions');
const permConfig = require('../rbac/permissions.config');

function mockUser(permissions, extra = {}) {
  const map = {};
  for (const code of permissions) {
    map[code] = true;
  }
  return {
    adminId: 'test-admin',
    username: 'test',
    role: 'staff',
    memberScope: 'all',
    permissions: map,
    rbacRoleIds: extra.rbacRoleIds,
    rbacRoles: extra.rbacRoles,
    ...extra,
  };
}

function buildUserFromNavSelection(navCodes) {
  const expanded = permConfig.expandNavPermissionCodes(navCodes);
  return mockUser(expanded, {
    rbacRoleIds: ['role-1'],
    rbacRoles: [{ roleId: 'role-1', code: 'custom', name: '自定义红娘' }],
  });
}

const cases = [
  {
    name: '仅会员库+现场验码（角色配置勾选）',
    user: () => buildUserFromNavSelection(['nav:member:members', 'nav:verify']),
    expectNav: {
      'member-manage': true,
      'member-verify': true,
      'tuesday-match-admin': false,
      'assessment-interests': false,
      'social-activity-admin': false,
      'heartpick-live': false,
      'admin-users': false,
    },
    expectTabs: {
      dashboard: false,
      members: true,
      live: false,
      benefits: false,
      dates: false,
      match: false,
    },
  },
  {
    name: '仅有兼容 nav:member（无 granular tab，无 RBAC）— 旧账号',
    user: () => mockUser(permConfig.expandNavPermissionCodes(['nav:member', 'nav:verify'])),
    expectNav: {
      'member-manage': true,
      'tuesday-match-admin': false,
    },
    expectTabs: {
      dashboard: true,
      members: true,
      live: true,
      benefits: true,
      dates: true,
      match: true,
    },
  },
  {
    name: 'RBAC 角色仅有 nav:member 兼容键（无 granular tab）— 不放行全部子页',
    user: () => mockUser(['nav:member', 'nav:verify', 'member:view'], {
      rbacRoleIds: ['role-1'],
      rbacRoles: [{ roleId: 'role-1', code: 'legacy_compat', name: '兼容' }],
    }),
    expectTabs: {
      dashboard: false,
      members: false,
      live: false,
      benefits: false,
      dates: false,
      match: false,
    },
  },
  {
    name: 'nav:member:members 展开后含 nav:member 兼容键',
    user: () => buildUserFromNavSelection(['nav:member:members']),
    expectNav: { 'member-manage': true, 'tuesday-match-admin': false },
    expectTabs: {
      dashboard: false,
      members: true,
      live: false,
      benefits: false,
      dates: false,
      match: false,
    },
  },
];

let failed = 0;

function check(label, actual, expected) {
  if (actual !== expected) {
    console.error(`  FAIL ${label}: expected ${expected}, got ${actual}`);
    failed++;
    return false;
  }
  return true;
}

console.log('\n=== RBAC 导航权限测试 ===\n');

for (const c of cases) {
  console.log(`Case: ${c.name}`);
  const user = c.user();

  for (const [page, exp] of Object.entries(c.expectNav || {})) {
    check(`canAccessNavPage(${page})`, adminPermissions.canAccessNavPage(user, page), exp);
  }

  for (const [tab, exp] of Object.entries(c.expectTabs || {})) {
    check(`hasMemberManageTab(${tab})`, adminPermissions.hasMemberManageTab(user, tab), exp);
  }

  console.log('');
}

if (failed) {
  console.error(`\n${failed} assertion(s) failed.\n`);
  process.exit(1);
}

console.log('All RBAC nav permission tests passed.\n');
