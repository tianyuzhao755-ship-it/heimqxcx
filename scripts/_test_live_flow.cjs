const BASE='http://127.0.0.1:8080';
const memberId='MQ20260526S012EB';
async function post(p,b,method='POST'){const r=await fetch(BASE+p,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(b)}); const t=await r.text(); let j; try{j=JSON.parse(t)}catch{j={text:t}}; return {status:r.status,body:j}}
(async()=>{
  const wrong=await post('/api/social-activities/SA20261125-LIVE/enter',{memberId,code:'000000'});
  console.log('wrong code',wrong.status,wrong.body.error);
  const enter=await post('/api/social-activities/SA20261125-LIVE/enter',{memberId,code:'258013'});
  console.log('enter',enter.status,enter.body.ok,enter.body.participants,enter.body.vote&&enter.body.vote.hasEntered);
  const opt=enter.body.vote.options[0].id;
  const vote=await post('/api/social-activities/SA20261125-LIVE/vote',{memberId,optionIds:[opt]});
  console.log('vote',vote.status,vote.body.ok,vote.body.vote&&vote.body.vote.totalVoters,vote.body.vote&&vote.body.vote.options.map(o=>o.count));
  const live=await fetch(BASE+'/api/social-activities/SA20261125-LIVE/live?memberId='+memberId).then(r=>r.json());
  console.log('live state',live.hasEntered,live.vote.totalVoters,live.participants);
})();
