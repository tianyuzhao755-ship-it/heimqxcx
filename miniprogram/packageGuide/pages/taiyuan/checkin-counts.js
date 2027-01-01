const valid=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
function placeCount(place){
 if(valid(place.checkinCount)&&place.checkinCount>0)return place.checkinCount;
 if(valid(place.visitCount))return place.visitCount;
 return valid(place.checkinCount)?place.checkinCount:null;
}
function sceneCount(scene,places,scenePlaces){
 if(scene.id==='coffee'&&!Object.prototype.hasOwnProperty.call(scenePlaces,'coffee'))return null;
 const ids=scene.id==='all'?null:new Set(scenePlaces[scene.id]||[]);
 const selected=places.filter(p=>!ids||ids.has(p.id));
 if(selected.some(p=>!valid(p.checkinCount)))return null;
 return selected.reduce((sum,p)=>sum+p.checkinCount,0);
}
module.exports={placeCount,sceneCount};
