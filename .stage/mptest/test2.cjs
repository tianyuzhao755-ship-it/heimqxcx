global.wx = { getStorageSync:()=>null,setStorageSync:()=>{},getSystemInfoSync:()=>({platform:'devtools'}),getAccountInfoSync:()=>({miniProgram:{envVersion:'develop'}}),getWindowInfo:()=>({windowWidth:375,statusBarHeight:20}),onError:()=>{} };
const path=require('path');
const sa=require(path.join(__dirname,'utils','social-activity.js'));
(async()=>{
 const d=await fetch('http://127.0.0.1:8080/api/social-activities/SA20260912-CAMP?memberId=MQ20260526S012EB').then(r=>r.json());
 const m=sa.mapActivityForList(d.activity,{memberId:'MQ20260526S012EB'});
 console.log('DETAIL MAP',m.title,m.isHistory,m.phase,m.participantCount,m.voteCount,'vote',m.vote&&m.vote.totalVoters,m.vote&&m.vote.options.map(o=>[o.text,o.count,o.percent]),'entry',m.entryCode,'desc',m.description.length);
 const live=await fetch('http://127.0.0.1:8080/api/social-activities/SA20261125-LIVE?memberId=MQ20260526S012EB').then(r=>r.json());
 const lm=sa.mapActivityForList(live.activity,{memberId:'MQ20260526S012EB'});
 console.log('LIVE MAP',lm.title,lm.isLive,lm.isEntered,lm.hasEntered,'entry',lm.entryCode,'vote',lm.vote&&lm.vote.totalVoters);
})();
