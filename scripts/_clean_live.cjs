const { Client } = require('pg');
(async()=>{
 const c=new Client({connectionString:'postgresql://root:1q2w3e4r@localhost:5432/meiqiu'}); await c.connect();
 await c.query("DELETE FROM social_activity_votes WHERE activity_id='SA20261125-LIVE' AND member_id='MQ20260526S012EB'");
 await c.query("DELETE FROM social_activity_participants WHERE activity_id='SA20261125-LIVE' AND member_id='MQ20260526S012EB'");
 const p=await c.query("select count(*)::int n from social_activity_participants where activity_id='SA20261125-LIVE'");
 const v=await c.query("select count(*)::int n from social_activity_votes where activity_id='SA20261125-LIVE'");
 console.log('live participants',p.rows[0].n,'votes',v.rows[0].n);
 await c.end();
})();
