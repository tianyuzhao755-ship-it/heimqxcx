const assert=require('node:assert/strict'),Module=require('node:module')
const original=Module._load,routes={}
const checks=[['a','one'],['b','one'],['b','two'],['c','three'],['removed','four']]
const content={scenes:[{id:'all'},{id:'together'},{id:'empty'}],scenePlaces:{together:['a','b','removed'],empty:[]},guidePlaces:[{id:'a'},{id:'b'},{id:'c'}]}
const db={query:async(sql,args)=>{
 if(sql.includes('SELECT content'))return {rows:[{content}]}
 if(sql.includes('SELECT ids.place_id')||sql.includes('SELECT wechat'))return {rows:[]}
 if(sql.includes('jsonb_to_recordset')){assert.match(sql,/count\(DISTINCT c.member_id\)/);const sets=JSON.parse(args[0]);return {rows:sets.map(s=>({scene_id:s.scene_id,collector_count:new Set(checks.filter(([id])=>s.place_ids.includes(id)).map(([,member])=>member)).size}))}}
 throw Error(sql)
}}
const router=()=>({get(path,handler){routes['GET '+path]=handler},post(){},delete(){},put(){},use(){}})
Module._load=function(name,parent,...args){if(parent?.filename.endsWith('taiyuan-guide.js')){if(name==='express')return {Router:router};if(name==='multer'){const m=()=>({single:()=>()=>{}});m.memoryStorage=()=>({});return m}if(name==='./db')return db}return original.call(this,name,parent,...args)}
require('D:/dp开发/心动互选匹配/backend/taiyuan-guide.js')({roles:{},permissions:{}});Module._load=original
;(async()=>{let body;await routes['GET /scene-collectors']({}, {json(value){body=value}},e=>{throw e});assert.deepEqual(body.sceneCollectorCounts,{all:3,together:2,empty:0});console.log('PASS: per-scene unique collectors, overlaps and deleted places')})().catch(e=>{console.error(e);process.exitCode=1})
