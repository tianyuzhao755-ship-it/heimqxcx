const BASE='http://127.0.0.1:8080';
(async()=>{
 const login=await fetch(BASE+'/api/auth/admin/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'admin',password:'Admin@8888'})}).then(r=>r.json());
 const token=login.token;
 const h={Authorization:'Bearer '+token};
 const list=await fetch(BASE+'/api/manage/social-activities?page=1&pageSize=20',{headers:h}).then(r=>r.json());
 for(const a of list.activities.filter(x=>x.activityId.startsWith('SA2026'))) console.log(a.activityId,a.status,a.title,'code',a.entryCode,'type',a.participationType,'p',a.participantCount,'v',a.voteCount);
 const vote=await fetch(BASE+'/api/manage/social-activities/SA20260912-CAMP/vote',{headers:h}).then(r=>r.json());
 console.log('admin camp vote',vote.entryCode,vote.participants.length,vote.voters.length,vote.vote.options.map(o=>o.count));
 const stats=await fetch(BASE+'/api/manage/social-activities/stats',{headers:h}).then(r=>r.json());
 console.log('stats',stats);
})();
