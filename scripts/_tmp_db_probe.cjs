const { Pool } = require('pg');
const pool = new Pool({ connectionString: 'postgresql://root:1q2w3e4r@localhost:5432/meiqiu' });

(async () => {
  const tables = await pool.query(
    "select table_name from information_schema.tables where table_schema='public' and table_name like 'social%' order by 1"
  );
  console.log('TABLES:\n' + tables.rows.map((x) => x.table_name).join('\n'));
  const cols = await pool.query(
    "select column_name,data_type from information_schema.columns where table_name='social_activities' order by ordinal_position"
  );
  console.log('COLUMNS:\n' + cols.rows.map((x) => `${x.column_name}:${x.data_type}`).join('\n'));
  const rows = await pool.query(
    "select activity_id,title,status,start_at,end_at,category,registration_count,max_participants,created_at from social_activities order by activity_id"
  );
  console.log('ROWS: ' + rows.rows.length);
  console.log(JSON.stringify(rows.rows, null, 2));
  await pool.end();
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
