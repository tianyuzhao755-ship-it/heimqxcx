const { Client } = require('pg');
(async()=>{const c=new Client({connectionString:'postgresql://root:1q2w3e4r@localhost:5432/meiqiu'}); await c.connect(); await c.query("DELETE FROM social_activities WHERE activity_id LIKE 'TEST-VOTE-%'"); await c.end(); console.log('cleaned');})();
