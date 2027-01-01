const theme=require('../../../utils/theme');
const api=require('../../../utils/api');
const media=require('../../../utils/media-url');
const session=require('../../../utils/session');
const {loadGuide}=require('./guide-api');
const stamps=require('./stamps')
const records=require('./records')
const stampAwards=require('./stamp-awards')
const checkinCounts=require('./checkin-counts')
const geo=require('./geo')
const location=require('../../../utils/location')
const identity=()=>session.getJwt()||session.getMemberToken()
Page({
 setGoldRotation(x,y){const lightX=50+Math.sin(y*Math.PI/180)*38,lightY=42-Math.sin(x*Math.PI/180)*28;this.setData({goldRotateX:x,goldRotateY:y,goldLightX:lightX.toFixed(1),goldLightY:lightY.toFixed(1)});},
 toggleGoldDemo(){
  if(this.data.demoCelebrating)return;
  if(this._demoTimer){clearTimeout(this._demoTimer);this._demoTimer=null;}
  const lit=!this.data.demoGoldLit;this.stopGoldAuto();this.stopGoldInertia();this._goldTouch=null;
  this.setData({demoGoldLit:false,demoCelebrating:lit,demoGoldDate:''});
  this.setGoldRotation(0,0);if(lit){this._demoSwitchTimer=setTimeout(()=>{this._demoSwitchTimer=null;this.setData({demoGoldLit:true,demoGoldDate:new Date(Date.now()+8*3600000).toISOString().slice(0,10)});},825);this._demoTimer=setTimeout(()=>{this._demoTimer=null;this.setData({demoCelebrating:false});this.startGoldAuto(1000);},4500);}else{this.startGoldAuto(1500);}
 },
 stopGoldAuto(){if(this._goldAutoTimer){clearTimeout(this._goldAutoTimer);this._goldAutoTimer=null;}if(this.data.goldAuto)this.setData({goldAuto:false});},
 startGoldAuto(delay){this.stopGoldAuto();if(!this._goldVisible||(!this.data.stamp?.types?.length&&this._id!=='fenhe')||this.data.demoCelebrating||this.data.limitedCelebrating)return;this._goldAutoTimer=setTimeout(()=>{this.setData({goldAuto:true});let previous=Date.now();const step=()=>{if(!this._goldVisible||this._goldTouch||this.data.demoCelebrating||this.data.limitedCelebrating){this._goldAutoTimer=null;this.setData({goldAuto:false});return;}const now=Date.now(),elapsed=Math.min(80,now-previous);previous=now;this.setGoldRotation(0,this.data.goldRotateY+elapsed*.02);this._goldAutoTimer=setTimeout(step,32);};step();},delay||0);},
 stopGoldInertia(){if(this._goldTimer){clearTimeout(this._goldTimer);this._goldTimer=null;}},
 goldTouchStart(e){if(this.data.demoCelebrating||this.data.limitedCelebrating)return;const t=e.touches && e.touches[0];if(!t)return;this.stopGoldAuto();this.stopGoldInertia();const now=Date.now();this._goldTouch={x:t.clientX,y:t.clientY,time:now,vx:0,vy:0};this.setData({goldDragging:true});},
 goldTouchMove(e){const t=e.touches && e.touches[0],last=this._goldTouch;if(!t||!last)return;const now=Date.now(),dt=Math.max(8,now-last.time),dx=t.clientX-last.x,dy=t.clientY-last.y;const limit=n=>Math.max(-2.2,Math.min(2.2,n));last.vx=limit((-dy*0.8/dt)*0.65+last.vx*0.35);last.vy=limit((dx*0.8/dt)*0.65+last.vy*0.35);last.x=t.clientX;last.y=t.clientY;last.time=now;this.setGoldRotation(this.data.goldRotateX-dy*0.8,this.data.goldRotateY+dx*0.8);},
 goldTouchEnd(){if(!this._goldTouch)return;this._goldTouch=null;this.stopGoldInertia();this.setData({goldDragging:false});this.setGoldRotation(0,Math.round(this.data.goldRotateY/360)*360);this.startGoldAuto(1800);},
 goldTouchCancel(){this._goldTouch=null;this.stopGoldInertia();this.setData({goldDragging:false});this.setGoldRotation(0,Math.round(this.data.goldRotateY/360)*360);this.startGoldAuto(1800);},
 stopCeremonies(){if(this._demoSwitchTimer){clearTimeout(this._demoSwitchTimer);this._demoSwitchTimer=null;this.setData({demoGoldLit:true,demoGoldDate:new Date(Date.now()+8*3600000).toISOString().slice(0,10)});}for(const key of ['_demoTimer','_limitedSwitchTimer','_limitedDoneTimer'])if(this[key]){clearTimeout(this[key]);this[key]=null;}this._pendingReveal=null;this.setData({demoCelebrating:false,limitedCelebrating:false});if(this.data.place)this.updateStamp();},
 onHide(){this._goldVisible=false;this.stopCeremonies();this._goldTouch=null;this.stopGoldAuto();this.stopGoldInertia();},
 onUnload(){this._goldVisible=false;this.stopCeremonies();this._goldTouch=null;this.stopGoldAuto();this.stopGoldInertia();},
 callCoal(){this.setData({showContact:true});},
 closeContact(){this.setData({showContact:false});},
 copyWechat(){const value=this.data.contactWechat;if(!value)return;wx.setClipboardData({data:value,success:()=>wx.showToast({title:'微信号已复制',icon:'success'})});},
 limitedImageError(e){const type=this.data.stamp&&this.data.stamp.types[this.data.selectedStampType];if(type&&type.id===e.currentTarget.dataset.id&&type.displayImageUrl===e.currentTarget.dataset.src)this.setData({limitedImageFailed:true});},
 retryLimitedImage(){this.setData({limitedImageFailed:false});this.resolveLimitedImages(this.data.place);},
 resolveLimitedImages(place){if(!place||!place.stamp||typeof media.resolveRemoteImageSrc!=='function')return;const placeId=place.id;const types=place.stamp.types||[];const urls=[...new Set(types.reduce((all,t)=>all.concat([t.imageUrl,t.silverImageUrl]).filter(Boolean),[]))];this._limitedImages=this._limitedImages||{};urls.forEach(url=>{media.resolveRemoteImageSrc(url).then(src=>{if(!src||!this.data.place||this.data.place.id!==placeId)return;const active=this.data.place.stamp&&this.data.place.stamp.types||[];if(!active.some(t=>t.imageUrl===url||t.silverImageUrl===url))return;this._limitedImages[url]=src;const selected=this.data.stamp&&this.data.stamp.types[this.data.selectedStampType];if(selected&&(selected.imageUrl===url||selected.silverImageUrl===url))this.setData({limitedImageFailed:false});this.updateStamp();}).catch(()=>{});});},
 noop(){},
 openMap(){const loc=this.data.place && this.data.place.location;if(!loc)return;wx.openLocation({latitude:loc.latitude,longitude:loc.longitude,name:loc.name||this.data.place.name,address:loc.address||'',scale:16,fail:()=>wx.showToast({title:'地图打开失败，请重试',icon:'none'})});},
 selectStampType(e){if(this.data.limitedCelebrating)return;const index=Number(e.currentTarget.dataset.index);if(Number.isInteger(index)&&this.data.stamp&&index>=0&&index<this.data.stamp.types.length){this.setData({selectedStampType:index,limitedImageFailed:false});this.setGoldRotation(0,0);this.startGoldAuto(1800);}},
 data:{stampAwardRecords:[],stampAwardStatus:'loading',selectedStampType:0,demoGoldLit:false,demoCelebrating:false,demoGoldDate:'',demoSparks:[0,1,2,3,4,5,6,7,8,9,10,11],goldRotateX:0,goldRotateY:0,goldLightX:50,goldLightY:42,goldDragging:false,...theme.getPageThemeData({route:'packageGuide/pages/taiyuan/detail'}),place:null,distanceText:'',locationMessage:'',contactWechat:"",showContact:false,mapMarkers:[],checked:false,canCheckIn:true,checkedAt:null,checkReady:false,checkBusy:false,checkHint:"请先登录后打卡",loading:true,error:''},
 onLoad(options){this._id=String(options.id||'');if(this._id==='fenhe')this.setGoldRotation(0,0);this.load();},
 onShow(){this._goldVisible=true;this.startGoldAuto(1800);theme.syncPageTheme(this);if(this.data.place)this.load();location.hasLocationPermission().then(granted=>{if(granted)this.locateUser();else this.setData({locationMessage:'开启定位后查看距离'})})},
 async locateUser(){try{this._userPosition=await geo.getCurrentPosition();this.updateDistance()}catch(e){this.setData({distanceText:'',locationMessage:'开启定位后查看距离'})}},
 updateDistance(){const loc=this.data.place&&this.data.place.location;const pos=this._userPosition;if(!loc||!pos||!Number.isFinite(pos.latitude)||!Number.isFinite(pos.longitude))return;const meters=geo.distanceMeters(pos,loc);this.setData({distanceText:meters<1000?Math.round(meters)+'米':(meters/1000).toFixed(1)+'公里',locationMessage:''})},
 load(){this.setData({loading:true,error:''});loadGuide().then(data=>{const place=data.guidePlaces.find(p=>p.id===this._id);if(!place){this.setData({loading:false,error:'这个地点不存在或已下架'});return;}place.displayCheckinCount=checkinCounts.placeCount(place);place.hasConfiguredLocation=geo.valid(place.location);place.officialPhotos=(place.officialPhotos||[]).map(photo=>({...photo,displaySrc:'',status:'loading'}));place.location=geo.resolveLocal(place);const loc=place.location;const mapMarkers=loc?[{id:1,latitude:loc.latitude,longitude:loc.longitude,title:loc.name||place.name}]:[];this.setData({place,contactWechat:typeof data.contactWechat==='string'?data.contactWechat.trim():'',mapMarkers,limitedImageFailed:false,loading:false});this.updateStamp();this.startGoldAuto(1800);this.updateDistance();this.resolvePhotos(place);this.resolveLimitedImages(place);this.refresh().catch(()=>{});if(!loc)geo.resolve(place).then(found=>{if(found&&this.data.place&&this.data.place.id===place.id)this.setData({'place.location':found,mapMarkers:[{id:1,latitude:found.latitude,longitude:found.longitude,title:found.name||place.name}]},()=>this.updateDistance());}).catch(()=>{});}).catch(()=>this.setData({loading:false,error:'加载失败，请检查网络后重试'}));},
 refresh(){if(this._account!==identity()){this._account=identity();this._awardRequest=(this._awardRequest||0)+1;this.setData({checked:false,canCheckIn:true,checkedAt:null,awarded:false,stampAwardRecords:[],stampAwardStatus:'loading'})}this.updateStamp();if(!this.data.place)return Promise.resolve(false);if(!session.hasWechatLogin()){this.setData({checkReady:false,checked:false,checkHint:'请先登录后打卡',stampAwardStatus:'login'});return Promise.resolve(false);}const account=identity();this.refreshStampAwards();this.setData({checkReady:false,checkHint:'正在查询打卡状态…'});return api.getTaiyuanCheckIn(this._id).then(result=>{if(account!==identity())return false;this.setData({checked:!!result.checked,canCheckIn:result.canCheckIn!==false,checkedAt:result.checkedAt||null,checkReady:true,'place.checkinCount':result.checkinCount,'place.displayCheckinCount':checkinCounts.placeCount({checkinCount:result.checkinCount,visitCount:this.data.place.visitCount})});this.updateStamp();return true;}).catch(err=>{if(account===identity())this.setData({checkReady:false,checkHint:'状态加载失败，点击重试'});throw err;});},
 refreshStampAwards(){const account=identity(),request=this._awardRequest=(this._awardRequest||0)+1;this.setData({stampAwardStatus:'loading'});return api.getTaiyuanStampAwards().then(result=>{if(account!==identity()||request!==this._awardRequest)return;if(!result||!Array.isArray(result.awards))throw new Error('徽章记录格式错误');this.setData({stampAwardRecords:stampAwards.mergeAwards([],result.awards,this._id),stampAwardStatus:'ready'});this.updateStamp();}).catch(()=>{if(account!==identity()||request!==this._awardRequest)return;this.setData({stampAwardStatus:'error'});this.updateStamp();});},
 goBack(){wx.navigateBack({fail:()=>wx.redirectTo({url:'/packageGuide/pages/taiyuan/taiyuan'})});},
 updateStamp(){
  const now=stamps.windowAt(Date.now())
  const stamp=stamps.allAlbum([{...this.data.place,id:this._id,checked:this.data.checked}],session.hasWechatLogin()).find(s=>s.id===this._id)
  if(stamp)stamp.types=stampAwards.decorate(stamp.types,(this._account===identity()?this.data.stampAwardRecords:[]).filter(a=>!this._pendingReveal||!this._pendingReveal.includes(a.stampId))).map(t=>({...t,displayImageUrl:(this._limitedImages||{})[t.displayImageUrl]||t.displayImageUrl}))
  this.setData({stamp:stamp||null,period:now.label,selectedStampType:stamp&&this.data.selectedStampType<stamp.types.length?this.data.selectedStampType:0})
 },
 dismiss(){this.setData({awarded:false})},
 async checkIn(e){
  if(this.data.checkBusy)return
  const toast=title=>wx.showToast({title,icon:'none'})
  if(!session.hasWechatLogin())return toast('请先登录后打卡')
  const token=identity()
  const gold=e.currentTarget.dataset.action==='gold'
  this.setData({checkBusy:true})
  try{
   if(!await this.refresh())return
   if(token!==identity())return
   if(!this.data.canCheckIn)return toast('今天已经打过卡，明天再来吧')
   if(gold){
    const period=stamps.windowAt(Date.now())
    this.setData({period:period.label})
    if(this._id!=='fenhe')return
    if(!period.open)return toast('今日限定时段 '+period.label)
   }
   if(!this.data.place.hasConfiguredLocation && this.data.place.hasConfiguredLocation!==undefined)throw new Error('地点坐标尚未配置，请联系管理员')
   const verified=await geo.verify(this.data.place)
   const position=verified.position
   if(token!==identity())return
   const now=Date.now()
   const stamp=this.data.stamp
   const result=await api.setTaiyuanCheckIn(this._id,true,position)
   if(token!==identity())return
   if(!result.checked || result.changed===false)throw new Error('今天已经打过卡，明天再来吧')
   const newlyAwarded=Array.isArray(result.awards)?result.awards.filter(a=>a.placeId===this._id):[]
   const firstIndex=stamp&&newlyAwarded.length?stamp.types.findIndex(t=>t.id===newlyAwarded[0].stampId):-1
   const celebrate=this._goldVisible&&firstIndex>=0
   if(celebrate){
    this.stopGoldAuto();this.stopGoldInertia();this._goldTouch=null;this._pendingReveal=newlyAwarded.map(a=>a.stampId)
    this.setData({selectedStampType:firstIndex,limitedCelebrating:true,goldDragging:false});this.setGoldRotation(0,0)
    this._limitedSwitchTimer=setTimeout(()=>{this._limitedSwitchTimer=null;this._pendingReveal=null;this.updateStamp()},825)
    this._limitedDoneTimer=setTimeout(()=>{this._limitedDoneTimer=null;this.setData({limitedCelebrating:false});this.startGoldAuto(1000)},4500)
   }
   this._awardRequest=(this._awardRequest||0)+1
   this.setData({checked:true,canCheckIn:false,checkedAt:result.checkedAt||null,'place.checkinCount':result.checkinCount,'place.displayCheckinCount':checkinCounts.placeCount({checkinCount:result.checkinCount,visitCount:this.data.place.visitCount}),limitedImageFailed:false,stampAwardRecords:stampAwards.mergeAwards(this.data.stampAwardRecords,result.awards,this._id)})
   this.updateStamp()
   this.refreshStampAwards()
   if(!stamp){
    this.updateStamp()
    return toast('打卡成功')
   }
   try{records.save(this._id,gold,now)}catch(err){return toast('打卡已同步，本机章册写入失败')}
   this.updateStamp()
   if(!celebrate)this.setData({awarded:true})
   if(wx.vibrateShort)wx.vibrateShort({type:'light'})
  }catch(err){
   const message=err.message||'操作失败，请重试'
   if(typeof wx.showModal==='function')wx.showModal({title:'暂时无法打卡',content:message,showCancel:false})
   else toast(message)
  }
  finally{this.setData({checkBusy:false})}
 },
 resolvePhotos(place){(place.officialPhotos||[]).forEach((photo,index)=>this.resolvePhoto(photo,index,place.id));},
 resolvePhoto(photo,index,placeId){media.resolveRemoteImageSrc(photo.url).then(src=>{if(!this.data.place||this.data.place.id!==placeId)return;const current=this.data.place.officialPhotos[index];if(!current||current.url!==photo.url)return;this.setData({['place.officialPhotos['+index+'].displaySrc']:src||photo.url,['place.officialPhotos['+index+'].status']:'ready'});}).catch(()=>{if(this.data.place&&this.data.place.id===placeId)this.setData({['place.officialPhotos['+index+'].status']:'error'});});},
 photoError(e){const index=Number(e.currentTarget.dataset.index);const photo=this.data.place&&this.data.place.officialPhotos[index];if(!photo||photo.displaySrc!==e.currentTarget.dataset.src)return;if(photo.displaySrc!==photo.url){this.setData({['place.officialPhotos['+index+'].displaySrc']:photo.url});return;}this.setData({['place.officialPhotos['+index+'].status']:'error'});},
 retryPhoto(e){const index=Number(e.currentTarget.dataset.index);const place=this.data.place,photo=place&&place.officialPhotos[index];if(!photo)return;this.setData({['place.officialPhotos['+index+'].status']:'loading',['place.officialPhotos['+index+'].displaySrc']:''});this.setData({['place.officialPhotos['+index+'].displaySrc']:photo.url,['place.officialPhotos['+index+'].status']:'ready'});},
 previewOfficial(e){const urls=(this.data.place.officialPhotos||[]).map(p=>p.url);if(urls.length)wx.previewImage({current:e.currentTarget.dataset.url,urls});},
 copyPlace(){wx.setClipboardData({data:this.data.place.name});},
 onShareAppMessage(){const p=this.data.place;return {title:p?(p.invite||p.title||p.name):'嘿，一起发现太原',path:'/packageGuide/pages/taiyuan/detail?id='+encodeURIComponent(p?p.id:'')};}
});
