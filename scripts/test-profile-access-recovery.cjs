const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
require.extensions['.js'] = (mod, file) => mod._compile(fs.readFileSync(file, 'utf8'), file, 'commonjs');
const originalLoad = Module._load;
let result = Promise.resolve();
const access = { ensureWritable: () => result };
Module._load = function(name, parent, ...args) {
  if (name === '../../utils/member-access' && parent && parent.filename.endsWith('profile.js')) return access;
  return originalLoad.call(this, name, parent, ...args);
};
const store = {};
global.getApp = () => ({ globalData: {} });
global.getCurrentPages = () => [{ route: 'pages/home/home' }];
let switched = [];
global.wx = { getStorageSync: k => store[k], setStorageSync: (k,v) => {store[k]=v},
  switchTab: ({url,success}) => { switched.push(url); if(success) success(); }, showToast() {},
  getSystemInfoSync: () => ({windowWidth:375}), getWindowInfo: () => ({windowWidth:375}),
  getMenuButtonBoundingClientRect: () => ({top:20,bottom:50,height:30,right:360}) };
let profile, tab;
global.Page = value => {profile=value};
global.Component = value => {tab=value};
require('../miniprogram/pages/profile/profile.js');
require('../miniprogram/custom-tab-bar/index.js');
Module._load = originalLoad;
const flush = () => new Promise(resolve => setImmediate(resolve));
async function run() {
  const bar = {...tab.methods, data:{}, setData(p){Object.assign(this.data,p)}};
  bar.switchTab({currentTarget:{dataset:{path:'/pages/profile/profile',index:2}}});
  assert.deepEqual(switched,['/pages/profile/profile']);
  for (const error of [null, Object.assign(new Error('网络异常'),{code:'MEMBER_ACCESS_UNAVAILABLE'}), Object.assign(new Error('登录状态变化'),{code:'AUTH_CHANGED'})]) {
    switched=[]; result=error ? Promise.reject(error) : Promise.resolve();
    const page={...profile,data:{},setData(p){Object.assign(this.data,p)},showAllowedProfile(){this.shown=true}};
    page.onShow(); await flush();
    assert.equal(page.shown,true); assert.equal(page.data.profileAccessGranted,true); assert.deepEqual(switched,[]);
  }
  switched=[]; result=Promise.reject(Object.assign(new Error('账号已禁用'),{code:'MEMBER_DISABLED'}));
  const page={...profile,data:{},setData(p){Object.assign(this.data,p)},showAllowedProfile(){this.shown=true}};
  page.onShow(); await flush();
  assert.equal(page.shown,undefined); assert.deepEqual(switched,['/pages/home/home']);
  console.log('PASS: profile navigation, unavailable access checks, changed session and disabled account');
}
run().catch(err=>{console.error(err);process.exitCode=1});
