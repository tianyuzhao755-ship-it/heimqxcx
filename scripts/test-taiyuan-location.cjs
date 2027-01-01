const assert=require('node:assert/strict')
const fs=require('node:fs')
require.extensions['.js']=(mod,file)=>mod._compile(fs.readFileSync(file,'utf8'),file,'commonjs')
const cache=new Map()
let permission=true,precisePermission=true,picked=null,point={latitude:37.865366,longitude:112.531218,accuracy:25},requests=0,scope='',authorizations=0
global.wx={
 getStorageSync:key=>cache.get(key),
 setStorageSync:(key,value)=>cache.set(key,value),
 getPrivacySetting:({success})=>success({needAuthorization:false}),
 getSetting:({success})=>success({authSetting:{'scope.userFuzzyLocation':permission,'scope.userLocation':precisePermission}}),
 showModal:({success})=>success({confirm:false}),
 authorize:({scope:s,success})=>{scope=s;authorizations++;success()},
 chooseLocation:opts=>{picked=opts;opts.success({name:'test',latitude:37.86,longitude:112.53})},
 getLocation:({type,isHighAccuracy,success})=>{
  assert.equal(type,'gcj02');assert.notEqual(isHighAccuracy,true);requests++;success(point)
 }
}
function mock(file,exports){
 const key=require.resolve(file)
 require.cache[key]={id:key,filename:key,loaded:true,exports}
}
mock('../miniprogram/utils/config',{isMockLocationEnabled:()=>false,getMockLocation:()=>({})})
mock('../miniprogram/utils/api',{searchPlaces:async()=>({places:[]})})
const location=require('../miniprogram/utils/location')
const geo=require('../miniprogram/packageGuide/pages/taiyuan/geo')
async function main(){
 const place={id:'museum',name:'山西博物院'}
 assert.equal(await location.hasLocationPermission(),true)
 precisePermission=false
 assert.equal(await location.hasLocationPermission(),false)
 precisePermission=true
 const result=await geo.verify(place)
 assert(result.distance<2)
 assert.equal(result.accuracy,25)
 assert.equal(requests,1)
 await geo.verify(place)
 assert.equal(authorizations,0,'already granted precise location must not prompt again')
 assert.equal(requests,2,'each check-in still obtains a fresh location')
 assert.equal(geo.RADIUS,1000)
 assert.deepEqual(await location.getCurrentCoords(),{latitude:point.latitude,longitude:point.longitude})
 assert.equal(requests,3)
 const app=JSON.parse(fs.readFileSync('miniprogram/app.json','utf8'))
 assert(app.requiredPrivateInfos.includes('getLocation'))
 assert(app.permission['scope.userFuzzyLocation'])
 permission=undefined
 await location.ensureLocationPermission()
 assert.equal(scope,'scope.userFuzzyLocation')
 permission=true
 precisePermission=undefined
 const beforePicker=requests
 await location.chooseMapLocation({latitude:37.86,longitude:112.53})
 assert.equal(scope,'scope.userLocation')
 assert.equal(picked.latitude,37.86)
 assert.equal(requests,beforePicker)
 precisePermission=true
 cache.set('taiyuan_poi_locations_v1',{test:{name:'测试地点',savedAt:Date.now(),location:{latitude:37.86,longitude:112.53,coordinateSystem:'GCJ-02'}}})
 assert.equal(geo.resolveLocal({id:'test',name:'测试地点'}).latitude,37.86)
 point={latitude:37.873366,longitude:112.531218,accuracy:250}
 assert((await geo.verify(place)).distance<1000)
 point={latitude:37.865366,longitude:112.531218}
 assert.equal((await geo.verify(place)).accuracy,null)
 point={latitude:37.875366,longitude:112.531218,accuracy:25}
 await assert.rejects(()=>geo.verify(place),/一公里/)
 point={latitude:37.865366,longitude:112.531218,accuracy:1001}
 await assert.rejects(()=>geo.verify(place),/精度不足/)
 precisePermission=false
 await assert.rejects(()=>geo.verify(place),/未授权/)
 await assert.rejects(()=>geo.verify({id:'unknown',name:'未知地点'}),/坐标待核实/)
 assert(geo.distanceMeters({latitude:37.865366,longitude:112.531218},geo.resolveLocal(place))<1)
 console.log('PASS: verified coordinates, fresh location, distance, accuracy and permission')
}
main().catch(e=>{console.error(e);process.exitCode=1})
