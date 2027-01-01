const assert=require('node:assert/strict'),fs=require('node:fs')
require.extensions['.js']=(mod,file)=>mod._compile(fs.readFileSync(file,'utf8'),file,'commonjs')
const storage={uiTheme:'yellow',customColor:'#8B5E3C'}
const app={globalData:{uiTheme:'yellow',customColor:'#8B5E3C'}}
global.getApp=()=>app
global.getCurrentPages=()=>[]
global.wx={getStorageSync:k=>storage[k],setStorageSync:(k,v)=>{storage[k]=v},getSystemInfoSync:()=>({windowWidth:375}),getWindowInfo:()=>({windowWidth:375}),getMenuButtonBoundingClientRect:()=>({top:20,bottom:50,height:30,right:360}),setNavigationBarColor(){},setBackgroundColor(){},setBackgroundTextStyle(){}}
let page
global.Page=value=>{page=value}
require('../miniprogram/pages/profile/profile.js')
const avatars=require('../miniprogram/utils/coal-avatars'),theme=require('../miniprogram/utils/theme')
const tab={data:{},setData(p){Object.assign(this.data,p)}}
const instance={...page,data:{...page.data},setData(p){Object.assign(this.data,p)},getTabBar:()=>tab,clearCarouselLoopTimer(){}}
const presets=avatars.getCoalBallPresets()
for(let i=0;i<presets.length;i++){
 instance.goToCarouselIndex(i+1,false)
 assert.equal(tab.data.coalMain,presets[i].image)
 assert.equal(theme.getCoalBallImage(theme.getThemeColor()),presets[i].image)
}
instance.onLoad()
instance.data.profileAccessGranted=true
instance._slideWidthPx=100
for(let i=0;i<presets.length;i++){
 theme.applyTheme(presets[i].color)
 assert.equal(instance.data.carouselIndex,i+1,`menu theme should update profile avatar ${i}`)
 assert.equal(instance.data.carouselTranslate,-(i+1)*100)
 assert.equal(instance.data.frameBurnId,avatars.getBurnMeta(presets[i].color).id)
}
instance._unsubscribeAvatarTheme()
console.log('PASS: profile and menu avatars stay in sync in both directions')
