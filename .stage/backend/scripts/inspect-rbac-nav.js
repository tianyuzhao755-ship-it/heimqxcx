require('../load-env');
const db = require('../db');

async function main() {
  await db.waitForDb();
  const res = await db.query(`
    SELECT r.code AS role, array_agg(p.code ORDER BY p.code) AS nav_codes
    FROM rbac_roles r
    JOIN rbac_role_permissions rp ON rp.role_id = r.role_id
    JOIN rbac_permissions p ON p.permission_id = rp.permission_id
    WHERE p.code LIKE 'nav:%'
    GROUP BY r.code
    ORDER BY r.code
  `);
  console.log(JSON.stringify(res.rows, null, 2));
  await db.pool.end();
}

main().catch((e) => { console.error(e); process.exit(1); });
