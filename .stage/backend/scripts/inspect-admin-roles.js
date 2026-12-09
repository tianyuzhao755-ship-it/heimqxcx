require('../load-env');
const db = require('../db');

async function main() {
  await db.waitForDb();
  const users = await db.query(`
    SELECT u.admin_id, u.username, u.role, u.display_name,
           array_agg(DISTINCT r.code ORDER BY r.code) AS rbac_roles
    FROM admin_users u
    LEFT JOIN rbac_admin_user_roles aur ON aur.admin_id = u.admin_id
    LEFT JOIN rbac_roles r ON r.role_id = aur.role_id
    WHERE u.status = 'active'
    GROUP BY u.admin_id, u.username, u.role, u.display_name
    ORDER BY u.username
  `);
  console.log('Active admin users and RBAC roles:');
  console.log(JSON.stringify(users.rows, null, 2));
  await db.pool.end();
}

main().catch((e) => { console.error(e); process.exit(1); });
