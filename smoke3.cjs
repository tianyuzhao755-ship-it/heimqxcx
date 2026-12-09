const path=require('path'),fs=require('fs'),Module=require('module');
const storage={};
const appInst={globalData:{coalLevel:1,coalXp:0,customColor:'#8B5E3C',uiTheme:'yellow'},applyUser(){},refreshUser(){return Promise.resolve();},setCoalStats(){}};
global.getApp=()=>appInst;global.getCurrentPages=()=>[];global.Behavior=(o)=>o;
const pageDefs=[];
global.Page=function(o){pageDefs.push(o);return o;};
global.Component=(o)=>o;global.App=function(o){appInst.__app=o;return o;};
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
const appJson=JSON.parse(fs.readFileSync(path.resolve('miniprogram/app.json'),'utf8'));
const routes=[...appJson.pages,...appJson.subPackages.flatMap(sp=>sp.pages.map(p=>sp.root+'/'+p))];
const map={};
for(const r of routes){const n=pageDefs.length;load(r+'.js');map[r]=pageDefs[pageDefs.length-1]||map[routes[routes.indexOf(r)]];}
let bad=0;
for(const r of routes){
  const def=map[r];if(!def){console.log('❌ 无定义 '+r);bad++;continue;}
  const p=Object.assign({},def);p.data=JSON.parse(JSON.stringify(def.data||{}));
  p.setData=function(o,cb){Object.assign(p.data,o||{});if(cb)cb();};
  p.selectComponent=()=>null;p.getTabBar=()=>null;p.route=r;
  const errs=[];
  try{if(p.onLoad)p.onLoad({});}catch(e){errs.push('onLoad: '+e.message);}
  try{if(p.onShow)p.onShow();}catch(e){errs.push('onShow: '+e.message);}
  try{if(p.onReady)p.onReady();}catch(e){errs.push('onReady: '+e.message);}
  if(errs.length){bad++;console.log('❌ '+r+' -> '+errs.join(' | '));}
}
console.log(bad?`\n${bad} 个页面有问题`:'✅ 全部 '+routes.length+' 个页面生命周期正常');
