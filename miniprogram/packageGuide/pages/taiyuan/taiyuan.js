const theme=require('../../../utils/theme')
const {loadGuide}=require('./guide-api')
const api=require('../../../utils/api')
const session=require('../../../utils/session')
const taiyuanCheckins=require('../../../utils/taiyuan-checkins')
const {album,allAlbum}=require('./stamps')
const plans=require('./plans')
const geo=require('./geo')
const location=require('../../../utils/location')
const {locations}=require('./map-data')
const checkinCounts=require('./checkin-counts')
const {getProfileApiBase}=require('../../../utils/config')
const coffeePlaces=[
 {id:'coffee-niffler',name:'NIFFLER CAFE',short:'NIFFLER CAFE',note:'柳南小区北片11幢一层裙商A15号',searchTerms:['NIFFLER CAFE','NIFFLER'],nameHints:['NIFFLER'],addressHints:['柳南小区','柳南']},
 {id:'coffee-keting',name:'客厅咖啡',short:'客厅咖啡',note:'迎泽区崔家巷9号',searchTerms:['客厅咖啡','客厅咖啡 崔家巷'],nameHints:['客厅咖啡'],addressHints:['崔家巷']},
 {id:'coffee-maya',name:'玛雅咖啡馆',short:'玛雅咖啡馆',note:'云路街一带',searchTerms:['玛雅咖啡馆 云路街','玛雅咖啡馆'],nameHints:['玛雅咖啡'],addressHints:['云路街','棉花巷']}
].map(p=>({...p,coffee:true,src:'./map-default-v3.png',publicCheckinCount:null,owned:false,status:'discovery'}))
const identity=()=>session.getJwt()||session.getMemberToken()
const publicCount=checkinCounts.placeCount
const localDate=value=>{const time=Date.parse(value);return Number.isFinite(time)?new Date(time+8*3600000).toISOString().slice(0,10):''}
Page({
 data:{...theme.getPageThemeData({route:'packageGuide/pages/taiyuan/taiyuan'}),
  myCheckins:false, mapVisible:true, scenes:[], selected:'all', visiblePlaces:[], showAll:false,
  loading:true, error:'', scrollTarget:'', stamps:[], focus:null, count:0,
  wishlist:[],showWishlist:false,collection:null,collections:[],mapPlaces:[],extraPlaces:[],mapSelected:null,mapCount:0,mapTotal:0,
  mapMarkers:[],mapLines:[],coffeeLines:[],coffeeRouteText:'',coffeePlaces:[],filteredMapPlaces:[],mapLatitude:37.84,mapLongitude:112.53,mapScale:10,mapResolving:false,mapError:'',userLocated:false,locationMessage:'',refreshing:false,sceneMotion:0,selectionMotion:0,placeScrollTarget:'',wishBurst:false,wishBurstWord:'HEY!',wishBurstStyle:''},
 onLoad(options){
  this._sharedId=String(options.id||'')
  this.setData({myCheckins:options.mode==='checkins'})
 },
 onShow(){this._leavingForDetail=false;theme.syncPageTheme(this);this.setData({mapVisible:true});this.load();if(!this.data.myCheckins)location.hasLocationPermission().then(granted=>{if(granted)this.locateUser();else this.setData({locationMessage:'点击“我的位置”开启定位'})})},
 onHide(){if(this._leavingForDetail)this.setData({mapVisible:false})},
 async locateUser(){
  try{const pos=await geo.getCurrentPosition();if(!Number.isFinite(pos.latitude)||!Number.isFinite(pos.longitude))throw new Error('定位不可用');this._userPosition=pos;this.setData({userLocated:true,locationMessage:''})}
  catch(e){this.setData({userLocated:false,locationMessage:'未获取位置，开启定位权限后可在地图查看当前位置'})}
 },
 async centerUser(){this._fitPending=null;if(this._locating)return;this._locating=true;this._userPosition=null;await this.locateUser();this._locating=false;if(this._userPosition)this.setData({mapLatitude:this._userPosition.latitude,mapLongitude:this._userPosition.longitude,mapScale:14})},
 async load(){
  const generation=this._generation=(this._generation||0)+1
  const token=identity()
  const logged=session.hasWechatLogin()
  const background=!!this._guide&&this._focusIdentity===token&&!this.data.error
  this.setData({loading:!background,refreshing:background,error:'',...(background?{}:{partial:false})})
  try {
   const data=await loadGuide()
   let partial=false
   let places=data.guidePlaces.map(p=>({...p,publicCheckinCount:publicCount(p)}))
   if(logged){
    try {
     let response
     try { if(typeof api.getTaiyuanCheckIns!=='function')throw Object.assign(new Error('接口不存在'),{statusCode:404});response=await api.getTaiyuanCheckIns() }
     catch(e){if(e.statusCode!==404)throw e;response={places:await Promise.all(places.map(async p=>({id:p.id,...await api.getTaiyuanCheckIn(p.id)})))}}
     if(!response || !Array.isArray(response.places))throw new Error('打卡状态格式错误')
     const status=new Map(response.places.map(p=>[p.id,p]))
     places=places.map(p=>status.has(p.id)?{...p,...status.get(p.id),stamp:p.stamp}:{...p,checkStatusError:true})
     partial=places.some(p=>p.checkStatusError)
    }catch(e){partial=true;places=places.map(p=>({...p,checkStatusError:true}))}
   }
   if(generation!==this._generation)return
   if(token!==identity())return this.load()
   const stamps=album(places,logged)
   const wishlist=plans.read()
   const cityStamps=allAlbum(places,logged).map((p,index)=>({...p,saved:wishlist.includes(p.id),number:String(index+1).padStart(2,'0'),displayDate:p.date||localDate(p.checkedAt),dateLabel:p.date?'收藏于':(p.checkedAt?'最近到访':'')}))
   const albumCollected=cityStamps.filter(p=>p.owned)
   const albumPending=cityStamps.filter(p=>!p.owned)
   const mapPlaces=cityStamps.map(p=>({...p,location:geo.resolveLocal(places.find(item=>item.id===p.id))}))
   const extraPlaces=coffeePlaces.map(p=>({...p,location:geo.resolveLocal(p)}))
   const mapCount=cityStamps.filter(p=>p.owned).length
   const mapSelected=mapPlaces.concat(extraPlaces).find(p=>p.id===(this.data.mapSelected&&this.data.mapSelected.id))||null
   const count=stamps.filter(s=>s.owned).length
   const options=stamps.filter(s=>s.available)
   const previous=this._focusIdentity===token && options.find(s=>s.id===this._focusId)
   const focus=previous||options.find(s=>!s.owned)||options[0]||null
   this._focusId=focus && focus.id
   this._focusIdentity=token
   const shared=places.find(p=>p.id===this._sharedId)
   this._sharedId=''
   this._guide={...data,guidePlaces:places}
   const collections=plans.collections.map(c=>({...c,places:c.ids.map(id=>places.find(p=>p.id===id)).filter(Boolean)})).filter(c=>c.places.length)
   const collection=collections.find(c=>c.id===(this.data.collection&&this.data.collection.id))||null
   const selected=shared?'all':this.data.selected
   const showAll=!!shared||this.data.showAll||this.data.myCheckins
   if(this.data.myCheckins && logged && !partial) taiyuanCheckins.markSeen(places.filter(p=>p.checked).map(p=>p.id))
   this._wishlist=wishlist
   this.setData({stamps,count,albumCollected,albumPending,albumProgress:cityStamps.length?Math.round(mapCount*100/cityStamps.length):0,mapPlaces,extraPlaces,mapCount,mapTotal:cityStamps.length,mapSelected,focus,focusSaved:!!focus&&wishlist.includes(focus.id),proposalCount:options.length,logged,partial,scenes:data.scenes.concat(data.scenes.some(scene=>scene.id==='coffee')?[]:[{id:'coffee',label:'小众咖啡地图'}]).map(scene=>{const total=checkinCounts.sceneCount(scene,data.guidePlaces,data.scenePlaces);return {...scene,total,totalText:total==null?'—':String(total)}}),selected,showAll,wishlist,collections,collection,
     ...this.list(selected,showAll,this.data.showWishlist),loading:false,refreshing:false,scrollTarget:shared?'place-'+shared.id:''})
   if(!this.data.myCheckins){
    this.renderMap(mapPlaces)
    this.resolveStampImages(cityStamps.concat(extraPlaces),generation)
     if(!background&&!this.data.mapSelected){this._fitPending=this.data.selected;this.fitSceneMap()}
    this.resolveMapLocations(mapPlaces,generation)
    this.resolveCoffeeLocations(extraPlaces,generation,{fitMap:!background})
   }
  } catch(e){
   if(generation===this._generation)this.setData(background?{refreshing:false,mapError:'地图更新失败，稍后再试'}:{loading:false,refreshing:false,error:'指南加载失败，点此重试'})
  }
 },
 resolveStampImages(places,generation){
  const apiBase=getProfileApiBase().replace(/\/$/,'')
  const token=session.getJwt&&session.getJwt()
  const version=Date.now()
  const downloads={}
  const fetchImage=url=>{
   if(typeof url==='string'&&url.startsWith('./'))return Promise.resolve('/packageGuide/pages/taiyuan/'+url.slice(2))
   if(typeof url==='string'&&(/^\/(assets|package[^/]+)\//.test(url)||url.startsWith('wxfile://')))return Promise.resolve(url)
   if(!/^https?:\/\//i.test(url||'')||typeof wx.downloadFile!=='function')return Promise.resolve('')
   if(downloads[url])return downloads[url]
   const hashAt=url.indexOf('#'),base=hashAt<0?url:url.slice(0,hashAt),hash=hashAt<0?'':url.slice(hashAt)
   const fresh=base+(base.includes('?')?'&':'?')+'_guide_image_v='+version+hash
   const header=token&&(url===apiBase||url.startsWith(apiBase+'/'))?{Authorization:'Bearer '+token}:{}
   downloads[url]=new Promise(resolve=>wx.downloadFile({url:fresh,header,timeout:15000,success:r=>resolve(r.statusCode===200&&r.tempFilePath?r.tempFilePath:''),fail:()=>resolve('')}))
   return downloads[url]
  }
  places.forEach(p=>{
   const stampUrl=(p.stamp&&p.stamp.imageUrl)||p.src
   const displayUrl=p.src
   if(!stampUrl&&!/^https?:\/\//i.test(displayUrl||''))return
   Promise.all([fetchImage(stampUrl),fetchImage(displayUrl)]).then(([markerImage,displayImage])=>{
    if(generation!==this._generation||(!markerImage&&!displayImage))return
    const update=item=>item.id!==p.id?item:{...item,...(displayImage&&item.src===displayUrl?{src:displayImage}:{})}
    const mapPlaces=this.data.mapPlaces.map(update),extraPlaces=this.data.extraPlaces.map(update)
    const selected=this.data.mapSelected
    this.setData({mapPlaces,extraPlaces,albumCollected:this.data.albumCollected.map(update),albumPending:this.data.albumPending.map(update),mapSelected:selected?update(selected):null},()=>this.renderMap(this.data.mapPlaces))
    if(markerImage)this.queueStampMarker(p.id,markerImage,!!p.owned,generation)
   })
  })
 },
 queueStampMarker(id,imagePath,owned,generation){
  if(typeof wx.createSelectorQuery!=='function'||typeof wx.canvasToTempFilePath!=='function')return
  this._markerCanvasQueue=(this._markerCanvasQueue||Promise.resolve()).catch(()=>{}).then(()=>new Promise(resolve=>{
   let done=false
   const timer=setTimeout(()=>finish(),5000)
   const finish=()=>{if(done)return;done=true;clearTimeout(timer);resolve()}
   if(generation!==this._generation)return finish()
   const query=wx.createSelectorQuery().in(this)
   query.select('#guide-marker-canvas').fields({node:true,size:true},result=>{
    if(done||generation!==this._generation)return finish()
    const canvas=result&&result.node
    if(!canvas||typeof canvas.createImage!=='function')return finish()
    canvas.width=160;canvas.height=200
    const ctx=canvas.getContext('2d')
    const loadImage=src=>new Promise((ok,fail)=>{const img=canvas.createImage();img.onload=()=>ok(img);img.onerror=fail;img.src=src})
    Promise.all([loadImage('/packageGuide/pages/taiyuan/pin-default-'+(owned?'lit':'pending')+'.png'),loadImage(imagePath)]).then(([frame,art])=>{
     if(done||generation!==this._generation)return finish()
     ctx.clearRect(0,0,160,200);ctx.drawImage(frame,0,0,160,200)
     ctx.save();ctx.beginPath();ctx.arc(80,83,51,0,Math.PI*2);ctx.clip();ctx.drawImage(art,29,32,102,102);ctx.restore()
     if(!owned){
      const pixels=ctx.getImageData(29,32,102,102),data=pixels.data
      for(let y=0;y<102;y++)for(let x=0;x<102;x++){
       if((x-51)*(x-51)+(y-51)*(y-51)>51*51)continue
       const i=(y*102+x)*4,gray=Math.round(.299*data[i]+.587*data[i+1]+.114*data[i+2]);data[i]=data[i+1]=data[i+2]=gray
      }
      ctx.putImageData(pixels,29,32)
     }
     wx.canvasToTempFilePath({canvas,x:0,y:0,width:160,height:200,destWidth:160,destHeight:200,success:r=>{
      if(!done&&generation===this._generation&&r.tempFilePath){
       const current=this.data.mapPlaces.concat(this.data.extraPlaces).find(p=>p.id===id)
       if(current&&!!current.owned===owned){const update=p=>p.id===id?{...p,markerIcon:r.tempFilePath}:p;this.setData({mapPlaces:this.data.mapPlaces.map(update),extraPlaces:this.data.extraPlaces.map(update)},()=>this.renderMap(this.data.mapPlaces))}
      }
      finish()
     },fail:err=>{console.warn('[guide-marker] 导出失败',id,err);finish()}},this)
    }).catch(err=>{console.warn('[guide-marker] 图片合成失败',id,err);finish()})
   }).exec()
  }))
 },
 renderMap(places,animate){
  const filtered=this.data.selected==='coffee'?this.data.extraPlaces:places.filter(p=>this.data.selected==='all'||(this._guide.scenePlaces[this.data.selected]||[]).includes(p.id))
  const mapMarkers=filtered.filter(p=>geo.valid(p.location)).map(p=>({
   id:p.coffee?10001+coffeePlaces.findIndex(v=>v.id===p.id):this._guide.guidePlaces.findIndex(v=>v.id===p.id)+1,
   latitude:p.location.latitude,longitude:p.location.longitude,
   iconPath:p.markerIcon||('/packageGuide/pages/taiyuan/pin-'+(p.mapped?p.id:'default')+'-'+(p.owned?'lit':'pending')+'.png'),
   width:this.data.mapSelected?(this.data.mapSelected.id===p.id?66:44):48,height:this.data.mapSelected?(this.data.mapSelected.id===p.id?82:55):60,anchor:{x:.5,y:1},zIndex:this.data.mapSelected&&this.data.mapSelected.id===p.id?999:1,alpha:this.data.mapSelected&&this.data.mapSelected.id!==p.id ? 0.6 : 1
  }))
  const mapLines=this.data.selected==='coffee'?this.data.coffeeLines:[]
  this.setData({mapMarkers,mapLines,filteredMapPlaces:filtered})
 },
 async resolveCoffeeLocations(places,generation,options={}){
  this.setData({coffeeRouteText:'正在核实咖啡店位置…',...(options.fitMap===false?{}:{coffeeLines:[]})})
  for(const item of places){
   if(generation!==this._generation)return
   if(item.location)continue
   try{const found=await geo.resolveCoffee(item);if(generation!==this._generation)return;if(found){const next=this.data.extraPlaces.map(p=>p.id===item.id?{...p,location:found}:p);this.setData({extraPlaces:next});if(this.data.selected==='coffee')this.renderMap(this.data.mapPlaces)}}catch(e){}
  }
  if(generation!==this._generation)return
   if(this._fitPending==='coffee'&&this.data.selected==='coffee'){this.fitSceneMap();this._fitPending=null}
  await this.planCoffeeRoute(generation,options)
 },
 async planCoffeeRoute(generation=this._generation,options={}){
  const places=this.data.extraPlaces
  if(places.some(p=>!geo.valid(p.location))){this.setData({coffeeLines:[],coffeeRouteText:'部分店铺位置待核实，暂无法规划完整路线'});if(this.data.selected==='coffee')this.renderMap(this.data.mapPlaces);return}
  this.setData({coffeeRouteText:'正在规划步行路线…'})
  try{
   const route=require('./walking-route')
   const legs=[]
   for(let i=1;i<places.length;i++)legs.push(await route.walk(places[i-1].location,places[i].location))
   if(generation!==this._generation)return
   const lines=legs.map(leg=>({points:leg.points,color:'#E66B4D',width:5,arrowLine:true}))
   const meters=legs.reduce((sum,leg)=>sum+leg.distance,0),minutes=legs.reduce((sum,leg)=>sum+leg.duration,0)
   this.setData({coffeeLines:lines,coffeeRouteText:'咖啡步行路线 · 约 '+(meters/1000).toFixed(1)+' 公里 · '+Math.round(minutes)+' 分钟'},()=>{if(this.data.selected==='coffee'){this.renderMap(this.data.mapPlaces)}})
  }catch(e){if(generation===this._generation){this.setData({coffeeLines:[],coffeeRouteText:'路线暂不可用，点击重试'});if(this.data.selected==='coffee')this.renderMap(this.data.mapPlaces)}}
 },
 retryCoffeeRoute(){this.resolveCoffeeLocations(this.data.extraPlaces,this._generation)},
 async resolveMapLocations(places,generation){
  const missing=places.filter(p=>!p.location)
  this.setData({mapResolving:!!missing.length,mapError:''})
  for(const item of missing){
   if(generation!==this._generation)return
   const source=this._guide.guidePlaces.find(p=>p.id===item.id)
   try {
    const found=await geo.resolve(source)
    if(generation!==this._generation)return
    if(found){
     const next=this.data.mapPlaces.map(p=>p.id===item.id?{...p,location:found}:p)
     const selected=this.data.mapSelected
     this.setData({mapPlaces:next,mapSelected:selected&&selected.id===item.id?{...selected,location:found}:selected})
     this.renderMap(next)
    }
   }catch(err){
    if(generation===this._generation)this.setData({mapError:'部分地点坐标暂未获取，点击地点可重试'})
    break
   }
   await new Promise(resolve=>setTimeout(resolve,1100))
  }
  if(generation===this._generation){this.setData({mapResolving:false});if(this._fitPending===this.data.selected&&this.data.selected!=='coffee'){this.fitSceneMap();this._fitPending=null}}
 },
 onMarkerTap(e){
  const raw=e&&e.detail&&e.detail.markerId
  if(raw===undefined||raw===null||!this._guide)return
  const markerId=Number(raw)
  if(!Number.isInteger(markerId))return
  const item=markerId>=10001?this.data.extraPlaces[markerId-10001]:this._guide.guidePlaces[markerId-1]
  if(!item)return
  this._fitPending=null
  // A native marker tap can also deliver a map tap. Do not let it immediately clear the selection.
  this._ignoreMapTap=true
  clearTimeout(this._mapTapGuardTimer)
  this._mapTapGuardTimer=setTimeout(()=>{this._ignoreMapTap=false;this._mapTapGuardTimer=null},300)
  this.selectMap({fromMarker:true,currentTarget:{dataset:{id:item.id}}})
 },
 clearMapSelection(e){
  if(this._ignoreMapTap||(e&&e.detail&&e.detail.markerId!=null))return
   this.cancelMarkerBounce()
   this._fitPending=null
   this._fitSequence=(this._fitSequence||0)+1
   if(this.data.mapSelected)this.setData({mapSelected:null,placeScrollTarget:''},()=>this.renderMap(this.data.mapPlaces,true))
 },
 cancelMarkerBounce(){clearTimeout(this._markerTimer);this._markerTimer=null;this._markerScale=1},
 onMapRegionChange(e){
  const cause=String((e&&e.causedBy)||(e&&e.detail&&e.detail.causedBy)||'')
   if(/gesture|drag|scale|rotate|skew/i.test(cause)){this._fitPending=null;this._fitSequence=(this._fitSequence||0)+1}
 },
 selectMap(e){
   this._fitPending=null;this._fitSequence=(this._fitSequence||0)+1;this.cancelMarkerBounce()
  const id=e.currentTarget.dataset.id
  const mapSelected=this.data.mapPlaces.concat(this.data.extraPlaces).find(p=>p.id===id)
  if(!mapSelected)return
  const loc=mapSelected.location
  const selectionMotion=this.data.mapSelected&&this.data.mapSelected.id===id?this.data.selectionMotion:1-this.data.selectionMotion
  const placeIndex=this.data.filteredMapPlaces.findIndex(p=>p.id===id)
  this.setData({mapSelected,selectionMotion,placeScrollTarget:'',...(geo.valid(loc)&&!e.fromMarker?{mapLatitude:loc.latitude,mapLongitude:loc.longitude,mapScale:Math.max(this.data.mapScale,12)}:{})},()=>{
   this.renderMap(this.data.mapPlaces,true)
   if(placeIndex>=0)this.setData({placeScrollTarget:'map-place-'+placeIndex})
  })
  if(!loc&&!mapSelected.coffee&&!this.data.mapResolving)this.resolveOneLocation(id)
 },
 async resolveOneLocation(id){
  const generation=this._generation
  const source=this._guide&&this._guide.guidePlaces.find(p=>p.id===id)
  if(!source)return
  this.setData({mapResolving:true})
  try{
   const found=await geo.resolve(source)
   if(generation!==this._generation)return
   if(!found){this.setData({mapError:'该地点坐标待核实，暂不能定位打卡'});return}
   const next=this.data.mapPlaces.map(p=>p.id===id?{...p,location:found}:p)
   const selected=this.data.mapSelected
   const stillSelected=selected&&selected.id===id
   this.setData({mapPlaces:next,mapSelected:stillSelected?{...selected,location:found}:selected,
    ...(stillSelected?{mapLatitude:found.latitude,mapLongitude:found.longitude,mapScale:14}:{}),mapError:''})
   this.renderMap(next)
  }catch(e){if(generation===this._generation)this.setData({mapError:'地点服务暂不可用，请稍后重试'})}
  finally{if(generation===this._generation)this.setData({mapResolving:false})}
 },
 onUnload(){this._generation=(this._generation||0)+1;this._fitPending=null;clearTimeout(this._mapTapGuardTimer);clearTimeout(this._wishBurstTimer);this.cancelMarkerBounce()},
 list(selected,showAll,showWishlist=this.data.showWishlist){
  const pool=this._guide.guidePlaces.filter(p=>(!this.data.myCheckins||p.checked) &&
    (!showWishlist||(this._wishlist||[]).includes(p.id)) &&
    (selected==='all'||(this._guide.scenePlaces[selected]||[]).includes(p.id)))
  return {visiblePlaces:(showAll?pool:pool.slice(0,3)).map(p=>({...p,saved:(this._wishlist||[]).includes(p.id)})),more:pool.length>3}
 },
 selectScene(e){
  const selected=e.currentTarget.dataset.scene
  const showAll=this.data.myCheckins
  if(selected===this.data.selected)return
  this.cancelMarkerBounce();this._fitPending=selected
   this.setData({selected,showAll,mapSelected:null,placeScrollTarget:'',sceneMotion:1-this.data.sceneMotion,scrollTarget:'',...this.list(selected,showAll)},()=>{
    this.renderMap(this.data.mapPlaces)
     this.fitSceneMap()
   })
 },
 fitSceneMap(){
   const sequence=this._fitSequence=(this._fitSequence||0)+1
   const scene=this.data.selected
  const points=(this.data.filteredMapPlaces||[]).filter(p=>geo.valid(p.location)).map(p=>({latitude:p.location.latitude,longitude:p.location.longitude})).filter((p,i,all)=>all.findIndex(q=>q.latitude===p.latitude&&q.longitude===p.longitude)===i)
  if(!points.length){this.setData({mapLatitude:37.84,mapLongitude:112.53,mapScale:10});return}
  if(points.length===1){this.setData({mapLatitude:points[0].latitude,mapLongitude:points[0].longitude,mapScale:14});return}
   const fit=rect=>{
    if(sequence!==this._fitSequence||scene!==this.data.selected||this.data.mapSelected)return
    const width=rect&&rect.width||300,height=rect&&rect.height||400
    const xs=points.map(p=>(p.longitude+180)/360)
    const ys=points.map(p=>{const lat=Math.max(-85,Math.min(85,p.latitude))*Math.PI/180;return (1-Math.log(Math.tan(lat)+1/Math.cos(lat))/Math.PI)/2})
    const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys)
    const availableWidth=Math.max(1,width-Math.max(60,width*.24))
    const availableHeight=Math.max(1,height-Math.max(100,height*.2))
    const zoomX=maxX>minX?Math.log2(availableWidth/(256*(maxX-minX))):Infinity
    const zoomY=maxY>minY?Math.log2(availableHeight/(256*(maxY-minY))):Infinity
    const zoom=Math.max(3,Math.min(16,Math.floor(Math.min(zoomX,zoomY))))
    const centerX=(minX+maxX)/2,centerY=(minY+maxY)/2
    const latitude=Math.atan(Math.sinh(Math.PI*(1-2*centerY)))*180/Math.PI
    this.setData({mapLatitude:latitude,mapLongitude:centerX*360-180,mapScale:zoom})
   }
   const measure=()=>{
    if(typeof wx.createSelectorQuery!=='function'){fit(null);return}
    wx.createSelectorQuery().in(this).select('.map-canvas').boundingClientRect(rect=>fit(rect)).exec()
   }
   if(typeof wx.nextTick==='function')wx.nextTick(measure);else measure()
 },
 toggleMore(){
  const showAll=!this.data.showAll
  this.setData({showAll,...this.list(this.data.selected,showAll)})
 },
 toggleWishlist(){
  const showWishlist=!this.data.showWishlist
  const selected='all'
  this.setData({showWishlist,selected,mapSelected:null,showAll:false,scrollTarget:'guide-list',...this.list(selected,false,showWishlist)},()=>this.renderMap(this.data.mapPlaces))
 },
 playWishBurst(e,word){
  clearTimeout(this._wishBurstTimer)
  const touch=(e.changedTouches&&e.changedTouches[0])||{}
  const detail=e.detail||{}
  const info=wx.getSystemInfoSync()
  const x=Math.max(48,Math.min(info.windowWidth-48,Number(touch.clientX||detail.x)||info.windowWidth/2))
  const y=Math.max(70,Math.min(info.windowHeight-60,Number(touch.clientY||detail.y)||info.windowHeight/2))
  this.setData({wishBurst:false},()=>{
   this.setData({wishBurst:true,wishBurstWord:word,wishBurstStyle:`left:${x}px;top:${y}px;`})
   this._wishBurstTimer=setTimeout(()=>this.setData({wishBurst:false}),950)
  })
 },
 savePlace(e){
  const id=e.currentTarget.dataset.id
  if(!this._guide||!this._guide.guidePlaces.some(p=>p.id===id))return
  try {
   const wishlist=plans.toggle(id)
   this._wishlist=wishlist
   const selected=this.data.mapSelected
   this.setData({wishlist,mapPlaces:this.data.mapPlaces.map(p=>({...p,saved:wishlist.includes(p.id)})),focusSaved:!!this.data.focus&&wishlist.includes(this.data.focus.id),
     mapSelected:selected?{...selected,saved:wishlist.includes(selected.id)}:null,
     ...this.list(this.data.selected,this.data.showAll,this.data.showWishlist)})
   this.playWishBurst(e,wishlist.includes(id)?'HEY!':'NO!')
  }catch(err){wx.showToast({title:'保存失败，请重试',icon:'none'})}
 },
 openCollection(e){
  const collection=this.data.collections.find(c=>c.id===e.currentTarget.dataset.id)
  if(collection)this.setData({collection})
 },
 closeCollection(){this.setData({collection:null})},
 noop(){},
 next(){
  const options=this.data.stamps.filter(s=>s.available)
  if(options.length<2)return
  const current=options.findIndex(s=>s.id===this._focusId)
  const focus=options[(current+1)%options.length]
  this._focusId=focus.id
  this.setData({focus,focusSaved:(this._wishlist||[]).includes(focus.id)})
 },
 openAlbum(){wx.navigateTo({url:'/packageGuide/pages/taiyuan/taiyuan?mode=checkins'})},
 exploreMap(){wx.redirectTo({url:'/packageGuide/pages/taiyuan/taiyuan'})},
 goLogin(){wx.switchTab({url:'/pages/profile/profile'})},
 rememberMapViewport(){
  if(typeof wx.createMapContext!=='function')return Promise.resolve()
  let map
  try{map=wx.createMapContext('taiyuan-map',this)}catch(e){return Promise.resolve()}
  if(!map||typeof map.getCenterLocation!=='function'||typeof map.getScale!=='function')return Promise.resolve()
  return new Promise(resolve=>{
   let center=null,scale=null,finished=false
   const finish=()=>{
    if(finished)return
    finished=true;clearTimeout(timer)
    if(center&&Number.isFinite(center.latitude)&&Number.isFinite(center.longitude)&&Number.isFinite(scale)){
     this.setData({mapLatitude:center.latitude,mapLongitude:center.longitude,mapScale:scale})
    }
    resolve()
   }
   const timer=setTimeout(finish,400)
   const complete=()=>{if(center&&scale!==null)finish()}
   try{
    map.getCenterLocation({success:result=>{center=result;complete()},fail:finish})
    map.getScale({success:result=>{scale=Number(result.scale);complete()},fail:finish})
   }catch(e){finish()}
  })
 },
 openDetail(e){
  this._fitPending=null;this.cancelMarkerBounce()
  const id=e.currentTarget.dataset.id
  const coffee=this.data.extraPlaces.find(p=>p.id===id)
  if(coffee){if(!geo.valid(coffee.location))return wx.showToast({title:'地点待地图核实',icon:'none'});return wx.openLocation({latitude:coffee.location.latitude,longitude:coffee.location.longitude,name:coffee.name,address:coffee.location.address||coffee.note})}
  if(!this._guide.guidePlaces.some(p=>p.id===id))return wx.showToast({title:'地点暂未开放',icon:'none'})
  if(this._openingDetail)return
  const navigate=()=>{this._openingDetail=false;this._leavingForDetail=true;wx.navigateTo({url:'/packageGuide/pages/taiyuan/detail?id='+encodeURIComponent(id),fail:()=>{this._leavingForDetail=false;wx.showToast({title:'打开指南失败，请重试',icon:'none'})}})}
  if(typeof wx.createMapContext!=='function')return navigate()
  this._openingDetail=true
  this.rememberMapViewport().then(navigate,navigate)
 },
 previewTicket(){this.setData({ticketOpen:!this.data.ticketOpen})},
 goBack(){wx.navigateBack({fail:()=>wx.switchTab({url:'/pages/home/home'})})},
 onShareAppMessage(){return {title:'嘿，陪我去太原集章吗？',path:'/packageGuide/pages/taiyuan/taiyuan'}}
})
