// Exercise the real route handlers with an in-memory query stub and controlled Beijing dates.
const assert=require('node:assert/strict'), Module=require('node:module')
const original=Module._load, routes={}; let now=Date.parse('2026-06-21T15:59:59Z'),record=null,inserts=0
const day=t=>new Date(t+8*3600000).toISOString().slice(0,10)
const place={id:'museum',name:'Museum',location:{latitude:37.865366,longitude:112.531218,coordinateSystem:'GCJ-02'}}
const db={query:async sql=>{
 if(sql.includes('SELECT content'))return {rows:[{content:{scenes:[],guidePlaces:[place],scenePlaces:{}}}]}
 if(sql.includes('SELECT ids.place_id'))return {rows:record?[{place_id:'museum',user_count:1,visit_count:record.count}]:[]}
 if(sql.includes('SELECT wechat'))return {rows:[]}
 if(sql.startsWith('INSERT INTO taiyuan_guide_checkins')){
  assert.match(sql,/ON CONFLICT\(place_id,member_id\) DO UPDATE/)
  assert.match(sql,/last_checked_at AT TIME ZONE 'Asia\/Shanghai'/)
  if(record&&day(record.time)>=day(now))return {rowCount:0,rows:[]}
  inserts++;record={time:now,count:record?record.count+1:1};return {rowCount:1,rows:[{last_checked_at:new Date(now),visit_count:record.count}]}
 }
 if(sql.startsWith('SELECT last_checked_at'))return {rows:record?[{last_checked_at:new Date(record.time),visit_count:record.count,can_check_in:day(record.time)<day(now)}]:[]}
 throw Error('unexpected query '+sql)
}}
const router=()=>({get(path,handler){routes['GET '+path]=handler},post(path,...handlers){routes['POST '+path]=handlers.at(-1)},delete(path,handler){routes['DELETE '+path]=handler},put(){},use(){}})
Module._load=function(name,parent,...args){if(parent?.filename.endsWith('taiyuan-guide.js')){if(name==='express')return {Router:router};if(name==='multer'){const m=()=>({single:()=>()=>{}});m.memoryStorage=()=>({});return m}if(name==='./db')return db}return original.call(this,name,parent,...args)}
require('D:/dp开发/心动互选匹配/backend/taiyuan-guide.js')({roles:{},permissions:{}})
Module._load=original
async function call(method,position){let code=200,body;const req={method,params:{id:'museum'},auth:{member:{memberId:'1'}},body:{position}};const res={status(n){code=n;return this},json(x){body=x;return this}};await routes[method+' /places/:id/check-in'](req,res,e=>{throw e});return {code,body}}
;(async()=>{
 const valid={latitude:37.865366,longitude:112.531218,accuracy:50,coordinateSystem:'GCJ-02'}
 assert.equal((await call('POST')).code,400)
 assert.equal((await call('POST',{...valid,latitude:37.88})).code,403)
 assert.equal((await call('POST',{...valid,accuracy:1001})).code,400)
 assert.equal(inserts,0)
 let first=await call('POST',valid);assert.equal(first.code,200);assert.equal(first.body.checkinCount,1)
 assert.equal((await call('POST',valid)).code,409)
 assert.equal((await call('GET')).body.canCheckIn,false)
 assert.equal((await call('DELETE')).code,405)
 assert.equal(inserts,1)
 now+=1000 // midnight in Beijing; only one second has passed
 assert.equal((await call('GET')).body.canCheckIn,true)
 const next=await call('POST',valid);assert.equal(next.code,200);assert.equal(next.body.visitCount,2);assert.equal(next.body.checkinCount,2)
 assert.equal((await call('POST',valid)).code,409)
 delete place.location
 assert.equal((await call('POST',valid)).code,422)
 console.log('PASS: Beijing day boundary, repeat limit, location validation and disabled cancellation')
})().catch(e=>{console.error(e);process.exitCode=1})
