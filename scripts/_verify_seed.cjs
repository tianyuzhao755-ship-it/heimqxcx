const BASE='http://127.0.0.1:8080';
const memberId='MQ20260526S012EB';
async function j(p){const r=await fetch(BASE+p); const t=await r.text(); try{return JSON.parse(t)}catch{return {status:r.status,text:t.slice(0,200)}}}
(async()=>{
  const live=await j('/api/social-activities?phase=ongoing&page=1&pageSize=10&memberId='+memberId);
  console.log('LIVE', live.total, live.activities.map(a=>[a.activityId,a.title,a.status,a.participantCount,a.entryCode||'no-code']));
  const hist=await j('/api/social-activities?phase=history&page=1&pageSize=10&memberId='+memberId);
  console.log('HISTORY', hist.total);
  for(const a of hist.activities){console.log(a.activityId,a.title,a.status,'participants',a.participantCount,'votes',a.voteCount,'cover',a.coverUrl,'imgs',(a.imageUrls||[]).length);}
  const d=await j('/api/social-activities/SA20260912-CAMP?memberId='+memberId);
  const act=d.activity||{};
  console.log('DETAIL', act.title, act.phase, act.participantCount, act.voteCount, 'vote', act.vote && act.vote.totalVoters, act.vote && act.vote.options.map(o=>[o.text,o.count,o.percent]));
  console.log('desc len', (act.description||'').length, 'images', (act.imageUrls||[]).length);
  const album=await j('/api/social-activities/SA20260912-CAMP/album?memberId='+memberId);
  console.log('ALBUM', album.photos && album.photos.length, album.canUpload, album.photos && album.photos[0] && album.photos[0].url);
  const liveDetail=await j('/api/social-activities/SA20261125-LIVE?memberId='+memberId);
  console.log('LIVE DETAIL', liveDetail.activity && liveDetail.activity.title, liveDetail.activity && liveDetail.activity.entryCode, liveDetail.activity && liveDetail.activity.hasEntered, liveDetail.activity && liveDetail.activity.vote && liveDetail.activity.vote.title);
})();
