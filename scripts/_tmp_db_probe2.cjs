const { Pool } = require('pg');
const pool = new Pool({ connectionString: 'postgresql://root:1q2w3e4r@localhost:5432/meiqiu' });
(async () => {
  const rows = await pool.query("select activity_id,title,status,start_at,end_at,category,created_at, (select count(*) from social_activity_registrations r where r.activity_id=a.activity_id and r.status in ('registered','pending_payment')) as regs from social_activities a order by activity_id");
  console.log('ROWS: ' + rows.rows.length);
  console.log(JSON.stringify(rows.rows, null, 2));
  const cols = await pool.query("select column_name,data_type from information_schema.columns where table_name='social_activity_album' order by ordinal_position");
  console.log('ALBUM:\n' + cols.rows.map(x=>x.column_name+':'+x.data_type).join('\n'));
  const feed = await pool.query("select column_name,data_type from information_schema.columns where table_name='social_activity_feed' order by ordinal_position");
  console.log('FEED:\n' + feed.rows.map(x=>x.column_name+':'+x.data_type).join('\n'));
  await pool.end();
})().catch(e=>{console.error(e.message);process.exit(1)});
