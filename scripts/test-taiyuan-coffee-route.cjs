const assert=require('node:assert/strict'),fs=require('node:fs');
require.extensions['.js']=(mod,file)=>mod._compile(fs.readFileSync(file,'utf8'),file,'commonjs');
function mock(file,exports){const key=require.resolve(file);require.cache[key]={id:key,filename:key,loaded:true,exports}}
mock('../miniprogram/utils/config',{getTencentMapKey:()=> 'test',isMockLocationEnabled:()=>false,getMockLocation:()=>({})});
let rows=[],requests=0;
mock('../miniprogram/utils/api',{searchPlaces:async()=>({places:rows})});
const storage={};global.wx={getStorageSync:k=>storage[k],setStorageSync:(k,v)=>storage[k]=v,request(o){requests++;assert.equal(o.data.from,'37.86,112.53');o.success({statusCode:200,data:{status:0,result:{routes:[{distance:750,duration:10,polyline:[37.86,112.53,1000,2000]}]}}})}};
const geo=require('../miniprogram/packageGuide/pages/taiyuan/geo'),route=require('../miniprogram/packageGuide/pages/taiyuan/walking-route');
(async()=>{
 const place={id:'coffee-keting',name:'客厅咖啡',searchTerms:['客厅咖啡'],nameHints:['客厅咖啡'],addressHints:['崔家巷']};
 rows=[{source:'tencent',name:'客厅咖啡（崔家巷店）',address:'太原市迎泽区崔家巷9号',latitude:37.86,longitude:112.53},{source:'tencent',name:'客厅咖啡',address:'太原市其他街道',latitude:37.87,longitude:112.54}];
 const found=await geo.resolveCoffee(place);assert.equal(found.latitude,37.86);assert.equal(geo.resolveLocal(place).address,rows[0].address);
 rows=[{...rows[1],address:'太原市崔家巷'},{...rows[0]}];assert.equal(await geo.resolveCoffee({...place,id:'other'}),null,'ambiguous locations must not be guessed');
 const result=await route.walk(found,{latitude:37.861,longitude:112.532});assert.equal(result.distance,750);assert.equal(result.duration,10);assert.equal(result.points.length,2);assert(Math.abs(result.points[1].latitude-37.861)<1e-8);assert.equal(requests,1);
 assert.throws(()=>route.decodePolyline([999,999,0,0]),/无效/);
 console.log('PASS: matching coffee addresses and decoding walking routes');
})().catch(e=>{console.error(e);process.exitCode=1});
