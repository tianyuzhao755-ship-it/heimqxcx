const path=require('path'),fs=require('fs'),Module=require('module');
const storage={};
const appInst={globalData:{coalLevel:1,coalXp:0,customColor:'#8B5E3C',uiTheme:'yellow'},applyUser(){},refreshUser(){return Promise.resolve();},setCoalStats(){}};
global.getApp=()=>appInst;global.getCurrentPages=()=>[];global.Behavior=(o)=>o;
const pageDefs=[];
global.Page=function(o){pageDefs.push(o);return o;};
global.Component=(o)=>o;
global.App=function(o){appInst.__app=o;return o;};
global.wx={getStorageSync:k=>(k in storage?storage[k]:''),setStorageSync:(k,v)=>{storage[k]=v;},removeStorageSync:k=>{delete storage[k];},
  getSystemInfoSync:()=>({platform:'devtools',windowWidth:375,windowHeight:667,safeArea:{top:0,bottom:0},statusBarHeight:20,pixelRatio:2}),
  getWindowInfo:()=>({windowWidth:375,windowHeight:667,statusBarHeight:20,pixelRatio:2}),
  getAccountInfoSync:()=>({miniProgram:{envVersion:'develop',appId:'wxmock'}}),getDeviceInfo:()=>({platform:'devtools'}),
  request:({success,fail})=>{fail&&fail({errMsg:'mock'});},login:({success})=>success&&success({code:'mockcode'}),
  setBackgroundColor(){},setBackgroundTextStyle(){},setNavigationBarColor(){},showToast(){},showModal(){},
  vibrateShort(){return Promise.resolve();},nextTick:f=>f&&f(),
  createSelectorQuery:()=>({in(){return this},select(){return this},boundingClientRect(){return this},exec(){}}),
  cloud:null,onNeedPrivacyAuthorization:null};
const cache=new Map();
function load(rel){const p=path.resolve('miniprogram',rel);if(cache.has(p))return cache.get(p).exports;
  const m=new Module(p,null);m.filename=p;m.paths=Module._nodeModulePaths(path.dirname(p));cache.set(p,m);
  const src=fs.readFileSync(p,'utf8');
  const req=(r)=>{if(r.startsWith('.')){const b=path.resolve(path.dirname(p),r);
    for(const e of ['.js','/index.js']){if(fs.existsSync(b+e))return load(path.relative(path.resolve('miniprogram'),b+e));}
    if(fs.existsSync(b+'.json'))return JSON.parse(fs.readFileSync(b+'.json','utf8'));throw new Error('Cannot find module '+r);}return require(r);};
  const fn=new Function('require','module','exports','wx','getApp','getCurrentPages','Page','Component','Behavior','App',src);
  fn(req,m,m.exports,global.wx,global.getApp,global.getCurrentPages,global.Page,global.Component,global.Behavior,global.App);return m.exports;}
load('app.js');
function mkPage(def){const p=Object.assign({},def);p.data=JSON.parse(JSON.stringify(def.data||{}));
  p.setData=function(o,cb){Object.assign(p.data,o||{});if(cb)cb();};
  p.selectComponent=()=>null;p.getTabBar=()=>null;p.route=def.__route||'';return p;}
// 1) App onLaunch
console.log('--- App.onLaunch ---');
try{appInst.__app.onLaunch();console.log('✅ onLaunch ok');}catch(e){console.log('❌ onLaunch -> '+e.message+'\n'+e.stack.split('\n').slice(0,4).join('\n'));}
// 2) welcome page
const welcome=pageDefs.find(d=>d.__route===''); // 顺序即 app.json 顺序
const order=['pages/welcome/welcome','pages/home/home','pages/events/events','pages/profile/profile'];
const defs={};pageDefs.forEach((d,i)=>defs[i]=d);
// 按 app.json 顺序加载页面定义
const appJson=JSON.parse(fs.readFileSync(path.resolve('miniprogram/app.json'),'utf8'));
const map={};
for(const p of appJson.pages){const before=pageDefs.length;load(p+'.js');const d=pageDefs[pageDefs.length-1];map[p]=d;}
for(const p of order){
  const def=map[p];if(!def){console.log('❌ 找不到页面定义 '+p);continue;}
  const pg=mkPage(def);
  console.log('--- '+p+' ---');
  try{if(pg.onLoad)pg.onLoad({});if(pg.onShow)pg.onShow();console.log('✅ ok');}
  catch(e){console.log('❌ -> '+e.message+'\n'+(e.stack||'').split('\n').slice(0,6).join('\n'));}
}
