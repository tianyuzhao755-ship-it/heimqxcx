require('../load-env');
const db = require('../db');
const adminPermissions = require('../admin-permissions');
const rbacService = require('../rbac/service');

async function main() {
  await db.waitForDb();
  const row = await db.findAdminUserByUsername('123');
  if (!row) {
    console.log('user 123 not found');
    await db.pool.end();
    return;
  }
  const user = await adminPermissions.buildAdminUserAuthAsync(row);
  console.log('User:', user.username, user.role);
  console.log('RBAC roles:', user.rbacRoles?.map((r) => r.code));
  const navPerms = Object.keys(user.permissions || {}).filter((k) => k.startsWith('nav:'));
  console.log('Nav permissions:', navPerms.sort());

  const pages = [
    'member-manage', 'member-verify', 'tuesday-match-admin',
    'assessment-interests', 'heartpick-live', 'admin-users',
  ];
  console.log('\nShell nav access:');
  for (const p of pages) {
    console.log(`  ${p}:`, adminPermissions.canAccessNavPage(user, p));
  }

  const tabs = ['dashboard', 'members', 'live', 'benefits', 'dates', 'match'];
  console.log('\nMember manage tabs:');
  for (const t of tabs) {
    console.log(`  ${t}:`, adminPermissions.hasMemberManageTab(user, t));
  }

  await db.pool.end();
}

main().catch((e) => { console.error(e); process.exit(1); });
