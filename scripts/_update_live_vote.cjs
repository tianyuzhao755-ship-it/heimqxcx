const BASE='http://127.0.0.1:8080';
(async()=>{
 const login=await fetch(BASE+'/api/auth/admin/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'admin',password:'Admin@8888'})}).then(r=>r.json());
 const token=login.token;
 const cur=await fetch(BASE+'/api/manage/social-activities/SA20261125-LIVE',{headers:{Authorization:'Bearer '+token}}).then(r=>r.json());
 const cfg=cur.activity.voteConfig;
 const payload={participationType:'voting',voteConfig:{...cfg,showResults:'after_vote'},entryEnabled:true};
 const res=await fetch(BASE+'/api/manage/social-activities/SA20261125-LIVE/participation',{method:'PUT',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(payload)});
 const body=await res.json();
 console.log(res.status, body.vote&&body.vote.title, body.vote&&body.vote.showResults, body.entryCode);
})();
