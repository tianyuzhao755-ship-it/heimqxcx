const api=require('../../../utils/api')
const location=require('../../../utils/location')
const CACHE_KEY='taiyuan_poi_locations_v1'
const MAX_AGE=30*24*60*60*1000
const MAX_ACCURACY=1000
const RADIUS=1000
// 腾讯地图地点搜索，山西博物院，核对日期 2026-12-20。
const verified={
 museum:{latitude:37.865366,longitude:112.531218,coordinateSystem:'GCJ-02',
   name:'山西博物院',address:'太原市万柏林区滨河西路北段13号',source:'腾讯地图'}
}
function valid(loc){
 return !!loc&&loc.coordinateSystem==='GCJ-02'&&Number.isFinite(loc.latitude)&&
   Number.isFinite(loc.longitude)&&loc.latitude>=37.4&&loc.latitude<=38.3&&
   loc.longitude>=111.9&&loc.longitude<=113.2
}
function cache(){
 try { const data=wx.getStorageSync(CACHE_KEY);return data&&typeof data==='object'?data:{} }catch(e){return {}}
}
function resolveLocal(place){
 if(valid(place.location))return place.location
 if(verified[place.id])return verified[place.id]
 const c=cache()[place.id]
 return c&&c.name===place.name&&Date.now()-c.savedAt<MAX_AGE&&valid(c.location)?c.location:null
}
async function resolveCoffee(place){
 const cached=resolveLocal(place)
 if(cached)return cached
 const normalize=value=>String(value||'').toLowerCase().replace(/[\s·•（）()\-]/g,'')
 for(const keyword of place.searchTerms||[place.name]){
  const result=await api.searchPlaces(keyword,{region:'太原'})
  const matches=(result.places||[]).filter(p=>{
   const name=normalize(p.name), address=normalize(p.address)
   return p.source==='tencent' && (place.nameHints||[place.name]).some(h=>name.includes(normalize(h))) &&
    (place.addressHints||[]).some(h=>address.includes(normalize(h))) &&
    valid({latitude:p.latitude,longitude:p.longitude,coordinateSystem:'GCJ-02'})
  })
  if(matches.length!==1)continue
  const p=matches[0],loc={latitude:p.latitude,longitude:p.longitude,coordinateSystem:'GCJ-02',name:p.name,address:p.address,source:'腾讯地图'}
  try{const all=cache();all[place.id]={name:place.name,location:loc,savedAt:Date.now()};wx.setStorageSync(CACHE_KEY,all)}catch(e){}
  return loc
 }
 return null
}
async function resolve(place){
 const found=resolveLocal(place)
 if(found)return found
 let result
 try { result=await api.searchPlaces(place.name,{region:'太原'}) }
 catch(e){throw new Error('地点坐标服务暂不可用，请稍后重试')}
 const matches=(result.places||[]).filter(p=>p.source==='tencent'&&p.name===place.name&&/太原/.test(p.address||'')&&
   valid({latitude:p.latitude,longitude:p.longitude,coordinateSystem:'GCJ-02'}))
 // Ambiguous matching points need editorial review.
 if(matches.length!==1)return null
 const p=matches[0]
 const loc={latitude:p.latitude,longitude:p.longitude,coordinateSystem:'GCJ-02',
   name:p.name,address:p.address,source:'腾讯地图'}
 try {
  const all=cache()
  all[place.id]={name:place.name,location:loc,savedAt:Date.now()}
  wx.setStorageSync(CACHE_KEY,all)
 }catch(e){}
 return loc
}
function distanceMeters(a,b){
 const toRad=x=>x*Math.PI/180
 const dLat=toRad(a.latitude-b.latitude),dLng=toRad(a.longitude-b.longitude)
 const x=Math.sin(dLat/2)**2+Math.cos(toRad(a.latitude))*Math.cos(toRad(b.latitude))*Math.sin(dLng/2)**2
 return 6371000*2*Math.atan2(Math.sqrt(x),Math.sqrt(1-x))
}
async function getCurrentPosition(){
 await location.ensureLocationPermission('scope.userLocation')
 return new Promise((resolve,reject)=>{
  if(typeof wx.getLocation!=='function')return reject(new Error('当前微信不支持定位'))
  wx.getLocation({type:'gcj02',success:resolve,fail:()=>reject(new Error('定位失败，请检查位置权限和手机定位服务'))})
 })
}
async function verify(place){
 const target=await resolve(place)
 if(!target)throw new Error('地点坐标待核实，暂不能打卡')
 const pos=await getCurrentPosition()
 const horizontalAccuracy=Number(pos.horizontalAccuracy)
 const reportedAccuracy=Number.isFinite(horizontalAccuracy)&&horizontalAccuracy>0
   ?horizontalAccuracy:Number(pos.accuracy)
 const accuracy=Number.isFinite(reportedAccuracy)&&reportedAccuracy>0?reportedAccuracy:null
 if(!Number.isFinite(pos.latitude)||!Number.isFinite(pos.longitude)||
    (accuracy!==null&&accuracy>MAX_ACCURACY))
   throw new Error('定位精度不足，请到开阔处重试')
 const distance=distanceMeters(pos,target)
 if(distance>RADIUS)
   throw new Error('请到'+(target.name||place.name)+'周边约一公里内打卡')
 return {target,distance:Math.round(distance),accuracy,position:{latitude:pos.latitude,longitude:pos.longitude,accuracy,coordinateSystem:'GCJ-02'}}
}
module.exports={resolveLocal,resolve,resolveCoffee,getCurrentPosition,verify,distanceMeters,valid,RADIUS}
