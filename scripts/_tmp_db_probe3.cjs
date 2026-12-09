const { Pool } = require('pg');
const pool = new Pool({ connectionString: 'postgresql://root:1q2w3e4r@localhost:5432/meiqiu' });
(async () => {
  const a = await pool.query("select activity_id,file_name,caption,member_name,created_at from social_activity_album order by created_at desc limit 20");
  console.log('ALBUM', a.rows.length); console.log(JSON.stringify(a.rows,null,2));
  const i = await pool.query("select activity_id,image_index,file_name from social_activity_images order by activity_id,image_index limit 40");
  console.log('IMAGES', i.rows.length); console.log(JSON.stringify(i.rows,null,2));
  const f = await pool.query("select activity_id,content,member_name from social_activity_feed order by created_at desc limit 10");
  console.log('FEED', f.rows.length); console.log(JSON.stringify(f.rows,null,2));
  await pool.end();
})().catch(e=>{console.error(e.message);process.exit(1)});
