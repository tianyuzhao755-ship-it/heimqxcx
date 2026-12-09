const path=require('path'),fs=require('fs'),Module=require('module');
const storage={};
const appInst={globalData:{coalLevel:1,coalXp:0,customColor:'#8B5E3C',uiTheme:'yellow'},applyUser(){},refreshUser(){return Promise.resolve();},setCoalStats(){}};
global.getApp=()=>appInst;global.getCurrentPages=()=>[];global.Behavior=(o)=>o;
const pageDefs=[],compDefs=[];
global.Page=function(o){pageDefs.push(o);return o;};
global.Component=function(o){compDefs.push(o);return o;};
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
const cache=new Map();const errors=[];
function load(rel){
  const p=path.resolve('miniprogram',rel);
  if(cache.has(p))return cache.get(p).exports;
  const m=new Module(p,null);m.filename=p;m.paths=Module._nodeModulePaths(path.dirname(p));cache.set(p,m);
  const src=fs.readFileSync(p,'utf8');
  const req=(r)=>{if(r.startsWith('.')){const b=path.resolve(path.dirname(p),r);
      for(const e of ['.js','/index.js']){if(fs.existsSync(b+e))return load(path.relative(path.resolve('miniprogram'),b+e));}
      if(fs.existsSync(b+'.json'))return JSON.parse(fs.readFileSync(b+'.json','utf8'));
      throw new Error('Cannot find module '+r);}return require(r);};
  const fn=new Function('require','module','exports','wx','getApp','getCurrentPages','Page','Component','Behavior','App',src);
  fn(req,m,m.exports,global.wx,global.getApp,global.getCurrentPages,global.Page,global.Component,global.Behavior,global.App);
  return m.exports;
}
try{load('app.js');}catch(e){errors.push('app.js -> '+e.message);}
const appJson=JSON.parse(fs.readFileSync(path.resolve('miniprogram/app.json'),'utf8'));
const all=[...appJson.pages.map(p=>p+'.js'),...appJson.subPackages.flatMap(sp=>sp.pages.map(p=>sp.root+'/'+p+'.js'))];
for(const p of all){try{load(p);}catch(e){errors.push(p+' -> '+e.message);}}
for(const d of fs.readdirSync(path.resolve('miniprogram/components'))){try{load('components/'+d+'/'+d+'.js');}catch(e){errors.push('components/'+d+' -> '+e.message);}}
try{load('custom-tab-bar/index.js');}catch(e){errors.push('custom-tab-bar -> '+e.message);}
console.log('App 注册:',!!appInst.__app,'| Page:',pageDefs.length,'| Component:',compDefs.length);
console.log(errors.length?'❌ 加载错误:\n'+errors.join('\n'):'✅ 所有模块加载成功');
