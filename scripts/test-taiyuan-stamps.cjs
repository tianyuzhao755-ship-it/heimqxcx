// Run in a separate Node process. No network or WeChat account required.
const assert = require('node:assert/strict')
// Mini Program sources use CommonJS inside a type:module workspace.
require.extensions['.js']=(mod,file)=>mod._compile(require('node:fs').readFileSync(file,'utf8'),file,'commonjs')
const root = '../miniprogram/packageGuide/pages/taiyuan/'
const utils = '../miniprogram/utils/'
let user='one', page, calls=0, posts=0, guidePlaces=null, navigated='', failIds=[]
const serverChecks=new Map()
const day=()=>new Date(Date.now()+8*3600000).toISOString().slice(0,10)
let position={latitude:37.87,longitude:112.55,accuracy:30}
const point={latitude:37.87,longitude:112.55,coordinateSystem:'GCJ-02'}
const storage=new Map()
global.wx={
 getStorageSync:k=>storage.get(k), setStorageSync:(k,v)=>storage.set(k,v),
 showToast(){}, navigateTo({url}){navigated=url}, getLocation({success}){calls++;success(position)}
}
global.Page=p=>{page={...p,setData(values,callback){Object.assign(this.data,values);if(callback)callback()}}}
function mock(file,exports){
 const key=require.resolve(file)
 require.cache[key]={id:key,filename:key,loaded:true,exports}
}
mock(utils+'session',{getUserId:()=>user,getJwt:()=>user,getMemberToken:()=>'',hasWechatLogin:()=>!!user})
mock(utils+'theme',{getPageThemeData:()=>({}),syncPageTheme(){}})
mock(utils+'media-url',{})
mock(utils+'location',{ensureLocationPermission:async()=>true})
mock(utils+'api',{
 getTaiyuanStampAwards:async()=>({awards:[]}),
 getTaiyuanSceneCollectors:async()=>({sceneCollectorCounts:{all:9,food:3,first:4,idle:5,together:6,culture:2}}),
 getTaiyuanCheckIn:async(id)=>{if(failIds.includes(id))throw Error('offline');const record=serverChecks.get(user+':'+id);return {checked:!!record,canCheckIn:!record||record.day!==day(),visitCount:record?record.count:0,checkinCount:record?record.count:0}},
 setTaiyuanCheckIn:async(id,checked)=>{posts++;const key=user+':'+id,prev=serverChecks.get(key);if(prev&&prev.day===day())throw Error('今天已经打过卡');const count=(prev?prev.count:0)+1;serverChecks.set(key,{day:day(),count});return {checked:true,changed:true,canCheckIn:false,checkinCount:count}},
 searchPlaces:async()=>{throw Error('service unavailable')}
})
mock(root+'guide-api',{loadGuide:async()=>{
 const guide=require(root+'data')
 const all=guide.guidePlaces.map((p,index)=>({...p,visitCount:index+10,checkinCount:index+110,bonusCount:100}))
 return {...guide,guidePlaces:guidePlaces?all.filter(p=>guidePlaces.includes(p.id)):all}
}})
const stamps=require(root+'stamps')
const now=Date.parse('2026-06-21T19:45:00+08:00')
Date.now=()=>now
assert(stamps.windowAt(now).open)
assert(!stamps.windowAt(now-3600000*4).open)
async function main(){
 require(root+'detail')
 const detail=page
 const act=action=>detail.checkIn({currentTarget:{dataset:{action}}})
 for(const {id} of stamps.series){
  detail._id=id
  detail.data.place={id,location:point}
  await detail.refresh()
  if(id==='fenhe'){Date.now=()=>now-14400000;await act('gold');assert(!detail.data.checked);Date.now=()=>now}
  await act()
  assert(detail.data.stamp.owned)
  assert(detail.data.awarded)
  assert.equal(detail.data.stamp.date,'2026-06-21')
  const before=posts
  await act()
  assert.equal(posts,before,'same-day repeat must be stopped')
  assert(detail.data.checked && detail.data.stamp.owned)
 }
 Date.now=()=>now+86400000
 detail._id='fenhe'
 detail.data.place={id:'fenhe',location:point}
 detail.data.mapMarkers=[{}]
 await detail.refresh()
 await act('gold')
 assert(calls>0)
 assert(detail.data.stamp.gold)
 require(root+'taiyuan')
 page.onLoad({})
 await page.load()
 assert.equal(page.data.count,3)
 assert.equal(page.data.mapTotal,12)
 assert.equal(page.data.mapCount,3)
 const refresh=page.load()
 assert.equal(page.data.loading,false,'background refresh must keep the map mounted')
 assert.equal(page.data.refreshing,true)
 await refresh
 assert.equal(page.data.refreshing,false)
 assert.equal(page.data.mapPlaces.length,12)
 page.selectScene({currentTarget:{dataset:{scene:'food'}}})
 assert.deepEqual(page.data.filteredMapPlaces.map(p=>p.id).sort(),['food','laojunying','oldtown','zhonglou'])
 assert(page.data.mapMarkers.every(marker=>page.data.filteredMapPlaces.some(p=>p.id===page._guide.guidePlaces[marker.id-1].id)))
 page.selectScene({currentTarget:{dataset:{scene:'all'}}})
 assert.equal(page.data.filteredMapPlaces.length,12)
 assert.equal(page.data.mapMarkers.length,1)
 assert.equal(page.data.mapMarkers[0].callout,undefined)
 const globalMuseum=page.data.mapPlaces.find(p=>p.id==='museum')
 assert(globalMuseum.publicCheckinCount>=10 && globalMuseum.visitCount===0,'public count must not be overwritten by personal visits')
 assert.equal(page.data.scenes.find(s=>s.id==='food').total,require(root+'data').guidePlaces.reduce((sum,p,i)=>sum+(page._guide.scenePlaces.food.includes(p.id)?i+110:0),0),'category sums displayed check-in counts')
 page.onMarkerTap({detail:{markerId:page.data.mapMarkers[0].id}})
 assert.equal(page.data.placeScrollTarget,'map-place-'+page.data.filteredMapPlaces.findIndex(p=>p.id==='museum'),'marker tap reveals the matching list item')
 assert.equal(page.data.mapMarkers[0].callout.display,'ALWAYS')
 assert(page.data.mapMarkers[0].callout.content.includes('次打卡'))
 assert.equal(page.data.mapScale,14,'one resolved landmark should be visible at a useful scale')
 page.clearMapSelection({detail:{}})
 assert.equal(page.data.mapSelected.id,'museum','the map tap following a marker tap must not clear selection')
 await new Promise(resolve=>setTimeout(resolve,320))
 page.clearMapSelection({detail:{}})
 assert.equal(page.data.mapMarkers[0].callout,undefined)
 assert.equal(page.data.mapSelected,null,'a later blank map tap should clear selection')
 // Category framing includes all resolved pins; a manual gesture cancels a pending reframe.
 let fitted=null
 wx.createMapContext=()=>({includePoints:args=>{fitted=args}})
 page.data.filteredMapPlaces=[{id:'one',location:{latitude:37.86,longitude:112.53,coordinateSystem:'GCJ-02'}},{id:'two',location:{latitude:37.9,longitude:112.6,coordinateSystem:'GCJ-02'}}]
 page.fitSceneMap()
 assert.equal(fitted.points.length,2)
 assert.deepEqual(fitted.padding,[60,24,18,24],'framing keeps room for pins without excessive zoom-out')
 page._fitPending='food'
 page.onMapRegionChange({causedBy:'gesture'})
 assert.equal(page._fitPending,null)
 delete wx.createMapContext
 page.renderMap(page.data.mapPlaces)
 page.cancelMarkerBounce()
 let markerUpdates=0
 const originalSetData=page.setData
 page.setData=function(values,callback){if(values.mapMarkers)markerUpdates++;originalSetData.call(this,values,callback)}
 page.onMarkerTap({detail:{markerId:page.data.mapMarkers[0].id}})
 assert.equal(markerUpdates,1,'selecting a marker must render callout only once')
 assert.equal(page.data.mapMarkers[0].anchor.y,1,'pin tip must point to the coordinate')
 page.setData=originalSetData
 await new Promise(resolve=>setTimeout(resolve,320))
 page.clearMapSelection({detail:{}})
 const goldMapPlace={...globalMuseum,gold:true,owned:true,location:{latitude:37.865366,longitude:112.531218,coordinateSystem:'GCJ-02'}}
 page.renderMap([goldMapPlace])
 assert(page.data.mapMarkers[0].iconPath.endsWith('/pin-museum-lit.png'),'gold edition must not add a gold map pin')
 page.renderMap(page.data.mapPlaces)

 assert.equal(page.data.mapMarkers[0].latitude,37.865366)
 assert(require('node:fs').existsSync(require('node:path').join(__dirname,'../miniprogram',page.data.mapMarkers[0].iconPath)))
 assert(page.data.mapPlaces.filter(p=>!p.location).length===11)
 for(const pin of page.data.mapPlaces)assert(require('node:fs').existsSync(require('node:path').join(__dirname,root,pin.src)))
 const pack=JSON.parse(require('node:fs').readFileSync('project.config.json','utf8'))
 const ignored=new Set(pack.packOptions.ignore.filter(x=>x.type==='file').map(x=>x.value))
 const markup=require('node:fs').readFileSync('miniprogram/packageGuide/pages/taiyuan/taiyuan.wxml','utf8')
 assert(markup.includes('scroll-into-view="{{placeScrollTarget}}"') && markup.includes('id="map-place-{{index}}"'),'place list binds marker selection to the matching item')
 assert(/class="map-selection[^"]*"[^>]*bindtap="openDetail"/.test(markup),'whole selection card opens detail')
 assert(/class="selection-save"[^>]*catchtap="savePlace"/.test(markup),'wishlist tap must not bubble')
 assert(!ignored.has('packageGuide/pages/taiyuan/marker-default-lit.png'))
 for(const pin of page.data.mapPlaces){
  const file='packageGuide/pages/taiyuan/marker-'+pin.id+'-pending-warm.png'
  assert(!ignored.has(file)&&require('node:fs').existsSync('miniprogram/'+file),file+' must be packaged')
 }

 for(const pin of page.data.mapPlaces){
  for(const state of ['lit','pending']){
   const file='packageGuide/pages/taiyuan/marker-'+pin.id+'-'+state+'.png'
   assert(!ignored.has(file)&&require('node:fs').existsSync('miniprogram/'+file),file+' must be packaged')
  }
 }
 page.selectMap({currentTarget:{dataset:{id:'jinci'}}})
 assert.equal(page.data.mapSelected.name,'晋祠博物馆纪念章')
 assert.equal(page.data.mapSelected.status,'locked')
 assert.equal(page.data.mapSelected.src,'./map-jinci-v3.png')
 failIds=['museum']
 await page.load()
 assert.equal(page.data.mapPlaces.find(p=>p.id==='museum').status,'unknown')
 assert.equal(page.data.mapSelected.id,'jinci')
 failIds=[]
 detail._id='jinci'
 detail.data.place={id:'jinci',name:'晋祠博物馆',location:point}
 await detail.refresh()
 const beforePosts=posts
 position={latitude:37.9,longitude:112.55,accuracy:30}
 await act()
 assert.equal(posts,beforePosts,'too far away must not submit')
 position={latitude:37.87,longitude:112.55,accuracy:1001}
 await act()
 assert.equal(posts,beforePosts,'poor accuracy must not submit')
 position={latitude:37.87,longitude:112.55,accuracy:30}
 await act()
 assert(detail.data.stamp.owned)
 await page.load()
 assert.equal(page.data.mapCount,4)
 assert.equal(page.data.mapPlaces.find(p=>p.id==='jinci').status,'owned')
 assert.equal(page.data.stamps[0].src,'./gold-v3.png')
 page.next()
 assert.equal(page.data.focus.id,'botanic')
 wx.createMapContext=()=>({getCenterLocation:({success})=>success({latitude:37.91,longitude:112.61}),getScale:({success})=>success({scale:14})})
 page.openDetail({currentTarget:{dataset:{id:page.data.focus.id}}})
 await Promise.resolve()
 assert(navigated.endsWith('id=botanic'))
 assert.equal(page.data.mapLatitude,37.91,'preserve the actual panned center')
 assert.equal(page.data.mapLongitude,112.61)
 assert.equal(page.data.mapScale,14,'preserve the actual zoom level')
 const oldCategory=page.data.selected,oldSelected=page.data.mapSelected.id
 await page.load()
 assert.equal(page.data.mapLatitude,37.91,'refresh must preserve viewport')
 assert.equal(page.data.mapScale,14)
 assert.equal(page.data.selected,oldCategory)
 assert.equal(page.data.mapSelected.id,oldSelected)
 delete wx.createMapContext
 page.next()
 assert.equal(page.data.focus.id,'lake')
 page.next()
 assert.equal(page.data.focus.id,'fenhe')
 // Model rapid taps before the framework applies pending setData calls.
 const setData=page.setData, pending=[]
 page.setData=function(data){pending.push(data)}
 page.next()
 page.next()
 assert.equal(pending[1].focus.id,'lake')
 page.setData=setData
 page.setData(pending[1])
 await page.load()
 assert.equal(page.data.focus.id,'lake')
 page.toggleMore()
 assert.equal(page.data.visiblePlaces.length,12)
 page.savePlace({currentTarget:{dataset:{id:'fenhe'}}})
 assert(page.data.wishlist.includes('fenhe'))
 page.toggleWishlist()
 assert.deepEqual(page.data.visiblePlaces.map(p=>p.id),['fenhe'])
 page.savePlace({currentTarget:{dataset:{id:'fenhe'}}})
 assert.equal(page.data.visiblePlaces.length,0)
 page.toggleWishlist()
 page.openCollection({currentTarget:{dataset:{id:'water'}}})
 assert.deepEqual(page.data.collection.places.map(p=>p.id),['fenhe','botanic','lake'])
 page.closeCollection()
 assert.equal(page.data.collection,null)
 page.savePlace({currentTarget:{dataset:{id:'lake'}}})
 assert(page.data.wishlist.includes('lake'))
 guidePlaces=['botanic']
 await page.load()
 assert.equal(page.data.focus.id,'botanic')
 assert.equal(page.data.proposalCount,1)
 page.next()
 assert.equal(page.data.focus.id,'botanic')
 guidePlaces=[]
 await page.load()
 assert.equal(page.data.focus,null)
 guidePlaces=null
 user='two'
 await page.load()
 assert.equal(page.data.count,0)
 assert.deepEqual(page.data.wishlist,[])
 assert.equal(page.data.mapCount,0)
 assert.equal(page.data.mapPlaces.find(p=>p.id==='jinci').status,'locked')
 await detail.refresh()
 assert(!detail.data.stamp.owned && !detail.data.awarded)
 page.onLoad({mode:'checkins'})
 await page.load()
 assert.equal(page.data.albumCollected.length,0)
 assert.equal(page.data.albumPending.length,12)
 user='one'
 await page.load()
 assert.equal(page.data.albumCollected.length,4)
 assert.equal(page.data.albumProgress,33)
 assert(page.data.albumCollected.every(p=>p.owned))
 assert(page.data.albumPending.every(p=>!p.owned))

 console.log('PASS: map, stamps, offline status, wishlist, navigation and account isolation')
}
main().catch(e=>{console.error(e);process.exitCode=1})
