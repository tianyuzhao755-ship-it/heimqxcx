const {getTencentMapKey}=require('../../../utils/config')
function decodePolyline(encoded){
 if(!Array.isArray(encoded)||encoded.length<4||encoded.length%2)throw new Error('路线坐标无效')
 const values=encoded.map(Number)
 if(values.some(value=>!Number.isFinite(value)))throw new Error('路线坐标无效')
 for(let i=2;i<values.length;i++)values[i]=values[i-2]+values[i]/1000000
 const points=[]
 for(let i=0;i<values.length;i+=2){
  const latitude=values[i],longitude=values[i+1]
  if(latitude<37.4||latitude>38.3||longitude<111.9||longitude>113.2)throw new Error('路线坐标无效')
  points.push({latitude,longitude})
 }
 return points
}
function walk(from,to){
 const key=getTencentMapKey()
 if(!key)return Promise.reject(new Error('路线服务尚未配置'))
 return new Promise((resolve,reject)=>wx.request({
  url:'https://apis.map.qq.com/ws/direction/v1/walking/',method:'GET',timeout:12000,
  data:{key,from:from.latitude+','+from.longitude,to:to.latitude+','+to.longitude},
  success(res){
   const body=res.data||{},route=body.result&&body.result.routes&&body.result.routes[0]
   if(res.statusCode!==200||body.status!==0||!route)return reject(new Error('步行路线暂不可用'))
   try{
    const distance=Number(route.distance),duration=Number(route.duration)
    if(!Number.isFinite(distance)||distance<0||!Number.isFinite(duration)||duration<0)throw new Error('路线信息无效')
    resolve({distance,duration,points:decodePolyline(route.polyline)})
   }catch(err){reject(err)}
  },fail:()=>reject(new Error('步行路线暂不可用'))
 }))
}
module.exports={walk,decodePolyline}
