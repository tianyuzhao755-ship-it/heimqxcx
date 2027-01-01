function mergeAwards(current, incoming, placeId){
 const byId=new Map();
 for(const a of [...(current||[]),...(incoming||[])]){
  if(a&&a.placeId===placeId&&typeof a.stampId==='string'&&a.serialNumber!=null)byId.set(a.stampId,a);
 }
 return [...byId.values()];
}
function decorate(types,awards){
 const byId=new Map((awards||[]).map(a=>[a.stampId,a]));
 return (types||[]).map(t=>{
  const award=byId.get(t.id);
  const date=award&&award.awardedAt?new Date(award.awardedAt):null;
  return {...t,owned:!!award,serialNumber:award?String(award.serialNumber).padStart(4,'0'):'',awardDate:date&&!isNaN(date.getTime())?new Date(date.getTime()+8*3600000).toISOString().slice(0,10):'',displayImageUrl:award?(t.imageUrl||t.silverImageUrl):t.lockedImageUrl};
 });
}
module.exports={mergeAwards,decorate};
