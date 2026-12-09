const { Client } = require('pg');
(async()=>{
 const c=new Client({connectionString:'postgresql://root:1q2w3e4r@localhost:5432/meiqiu'}); await c.connect();
 const end=new Date(); end.setHours(23,30,0,0);
 await c.query("UPDATE social_activities SET end_at=$1, status='ongoing', updated_at=NOW() WHERE activity_id='SA20261125-LIVE'",[end.toISOString()]);
 const r=await c.query("SELECT start_at,end_at,status FROM social_activities WHERE activity_id='SA20261125-LIVE'");
 console.log(r.rows[0]); await c.end();
})();
