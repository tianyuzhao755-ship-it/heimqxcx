const records = require('./records')
const {locations}=require('./map-data')
const series = [
  { id:'fenhe', no:'01', name:'汾河捞日落', place:'汾河公园', invite:'去汾河，捞个太阳。', note:'摊开手，试试把太阳接住。', reply:'今天的太阳，归你了。', mood:'河岸散步' },
  { id:'botanic', no:'02', name:'温室躲猫猫', place:'太原植物园', invite:'去温室，躲个猫猫。', note:'找一片比脸还大的叶子。', reply:'找到你啦，叶子后面的小煤球。', mood:'走进植物' },
  { id:'lake', no:'03', name:'晋阳湖钓月', place:'晋阳湖公园', invite:'去湖边，钓个月亮。', note:'坐一会儿，挑一道喜欢的波纹。', reply:'今晚，月亮跟你回家。', mood:'湖边放空' }
]
function album(places, loggedIn) {
  const local = loggedIn ? records.getAll() : {}
  return series.map(s => {
    const place = places.find(p => p.id === s.id)
    const r = local[s.id] || {}
    return {...s, available:!!place, owned:!!(r.owned || r.date || place && place.checked),
      date:r.date || '', gold:!!r.gold, src:'./'+(r.gold?'gold':s.id)+'-v3.png'}
  })
}
function allAlbum(places,loggedIn) {
  const local=loggedIn?records.getAll():{}
  const classic=album(places,loggedIn)
  return places.map(place=>{
    const known=locations.find(item=>item.id===place.id)
    const first=classic.find(item=>item.id===place.id)
    const saved=local[place.id]||{}
    const configured=place.stamp||{}
    const owned=!!(loggedIn&&(saved.owned||saved.date||place.checked))
    return {...known,...place,id:place.id,short:configured.short||(known&&known.short)||place.name,
      mark:configured.mark||(known&&known.mark)||'城',name:configured.name||(first?first.name:place.name+'纪念章'),
      note:configured.note||(first?first.note:(place.hook||'把这次出门的风景收起来。')),
      reply:configured.reply||(first?first.reply:'这一站，收进你的太原记忆。'),
      src:(saved.gold&&configured.goldImageUrl)||configured.imageUrl||(first?first.src:(known?'./map-'+place.id+'-v3.png':'./map-default-v3.png')),types:configured.types||[],
      owned,date:saved.date||'',gold:!!saved.gold,
      status:owned?'owned':(!loggedIn?'login':(place.checkStatusError?'unknown':'locked')),
      mapped:!!known}
  })
}
// NOAA approximation, China standard time, Taiyuan. Return minutes after midnight.
function sunset(now) {
  const day = new Date(now + 8*3600000)
  const year = day.getUTCFullYear()
  const n = Math.floor((day.getTime()-Date.UTC(year,0,1))/86400000)
  const g = 2*Math.PI*n/365
  const {sin,cos,tan,acos,PI} = Math
  const eq = 229.18*(0.000075+0.001868*cos(g)-0.032077*sin(g)-0.014615*cos(2*g)-0.040849*sin(2*g))
  const dec = 0.006918-0.399912*cos(g)+0.070257*sin(g)-0.006758*cos(2*g)+0.000907*sin(2*g)-0.002697*cos(3*g)+0.00148*sin(3*g)
  const lat = 37.87*PI/180
  const angle = acos(cos(90.833*PI/180)/(cos(lat)*cos(dec))-tan(lat)*tan(dec))
  return Math.round(720+4*(120-112.55)-eq+angle*720/PI)
}
function windowAt(now) {
  const t = sunset(now)
  const minute = Math.floor(now/60000+480)%1440
  const fmt = m => Math.floor(m/60)+':'+('0'+m%60).slice(-2)
  return {open:minute>=t-45 && minute<t+15, label:fmt(t-45)+' – '+fmt(t+15)}
}
module.exports={series,album,allAlbum,windowAt}
