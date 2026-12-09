const { Pool } = require('pg');
const pool = new Pool({ connectionString: 'postgresql://root:1q2w3e4r@localhost:5432/meiqiu' });
(async () => {
  const r = await pool.query("select activity_id,title,status,start_at,end_at,description,cover_image from social_activities order by start_at");
  r.rows.forEach(x=>console.log(`${x.activity_id}\t${x.status}\t${x.start_at?.toISOString().slice(0,10)}\t${x.title}\t${(x.description||'').length}\t${x.cover_image||''}`));
  await pool.end();
})();
