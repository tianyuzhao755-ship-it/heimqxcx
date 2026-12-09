process.env.DATABASE_URL='postgresql://root:1q2w3e4r@localhost:5432/meiqiu';
const path=require('path');
const db=require(path.join(__dirname,'..','.stage','backend','db.js'));
(async()=>{
  const rows = await db.query("select activity_id from social_activities where activity_id like 'TEST-VOTE-%' limit 1");
  const id=rows.rows[0]?.activity_id; console.log('id',id, typeof id);
  const patch={participation_type:'voting',vote_config:{title:'x',options:[{id:'opt_1',text:'a'},{id:'opt_2',text:'b'}]},entry_code:'654321'};
  const fields=[]; const params=[]; const map={participation_type:'participation_type',entry_code:'entry_code'};
  Object.entries(map).forEach(([k,c])=>{if(patch[k]!==undefined){params.push(patch[k]);fields.push(c+' = '+params.length)}});
  if(patch.vote_config!==undefined){params.push(JSON.stringify(patch.vote_config));fields.push('vote_config = '+params.length+'::jsonb')}
  params.push(id);
  const sql='UPDATE social_activities SET '+fields.join(', ')+', updated_at = NOW() WHERE activity_id = '+params.length;
  console.log(sql); console.log(params);
  try { await db.query(sql,params); console.log('raw ok'); } catch(e){ console.error('raw ERR', e.message); }
  try { const r=await db.updateSocialActivity(id,patch); console.log('fn ok',r.activityId); } catch(e){ console.error('fn ERR', e.message); }
  await db.pool.end();
})();
