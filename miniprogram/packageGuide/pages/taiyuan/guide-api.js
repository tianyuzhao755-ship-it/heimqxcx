const api=require('../../../utils/api');
const media=require('../../../utils/media-url');

function conditionText(type){
 const text=typeof type.condition==='string'?type.condition.trim():'';
 if(text)return text;
 const rule=type.rule||{};
 if(rule.mode==='checkin')return '到该地点打卡';
 if(rule.mode==='count' && rule.count)return '在该地点累计打卡 '+rule.count+' 次';
 if(rule.mode==='time' && rule.startTime && rule.endTime)return '在 '+rule.startTime+'–'+rule.endTime+' 到该地点打卡';
 if(rule.mode==='date' && rule.startDate && rule.endDate)return '在 '+rule.startDate+' 至 '+rule.endDate+' 到该地点打卡';
 return '获取条件待公布';
}
function normalizeType(type){
 const t=type||{};
 const imageUrl=media.toAbsoluteUrl(t.imageUrl);
 const silverImageUrl=media.toAbsoluteUrl(t.silverImageUrl);
 return {...t,imageUrl,silverImageUrl,lockedImageUrl:silverImageUrl||imageUrl,lockedImageFallback:!silverImageUrl&&!!imageUrl,conditionText:conditionText(t)};
}
function loadGuide(){return api.getTaiyuanGuide().then(data=>{
 if(!data || !Array.isArray(data.scenes) || !Array.isArray(data.guidePlaces) || !data.scenePlaces || typeof data.scenePlaces!=='object')throw new Error('攻略数据格式有误');
 return {...data,guidePlaces:data.guidePlaces.map(p=>({...p,stamp:p.stamp?{...p.stamp,imageUrl:media.toAbsoluteUrl(p.stamp.imageUrl),goldImageUrl:media.toAbsoluteUrl(p.stamp.goldImageUrl),silverImageUrl:media.toAbsoluteUrl(p.stamp.silverImageUrl),types:(Array.isArray(p.stamp.types)?p.stamp.types:[]).map(normalizeType)}:null,officialPhotos:(Array.isArray(p.officialPhotos)?p.officialPhotos:[]).filter(x=>x&&x.url).map(x=>({...x,url:media.toAbsoluteUrl(x.url)}))}))};
});}
module.exports={loadGuide,conditionText,normalizeType};
