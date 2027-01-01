const session=require('../../../utils/session')
const collections=[
 {id:'water',number:'01',title:'去有风的地方',subtitle:'河岸、植物与湖边',ids:['fenhe','botanic','lake'],tone:'water'},
 {id:'taste',number:'02',title:'太原逛吃灵感',subtitle:'把好胃口留给街巷',ids:['laojunying','food','zhonglou'],image:'',tone:'taste'},
 {id:'culture',number:'03',title:'走进太原的故事',subtitle:'古建、展览与城墙',ids:['jinci','museum','oldtown'],image:'',tone:'culture'}
]
function key(){
 const id=session.getUserId()||session.getMemberId()||session.getPhone()
 return 'taiyuan_wishlist_v1_'+(id?encodeURIComponent(id):'guest')
}
function read(){
 try {
  const value=wx.getStorageSync(key())
  return Array.isArray(value)?value.filter(id=>typeof id==='string'):[]
 }catch(e){return []}
}
function toggle(id){
 const ids=read()
 const index=ids.indexOf(id)
 if(index<0)ids.push(id)
 else ids.splice(index,1)
 wx.setStorageSync(key(),ids)
 return ids
}
module.exports={collections,read,toggle}
