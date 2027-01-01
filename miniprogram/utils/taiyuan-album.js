const session = require('./session')
function key() {
  const id = session.getUserId() || session.getMemberId() || session.getPhone()
  return id ? 'taiyuan_album_v2_' + id : ''
}
function getAll() {
  try { return key() && wx.getStorageSync(key()) || {} } catch(e) { return {} }
}
function save(id,gold,now,legacy=false) {
  if (!key()) throw new Error('请重新登录')
  const all=getAll()
  const prev=all[id] || {}
  all[id]={owned:true,date:prev.date || (legacy ? '' : new Date(now+28800000).toISOString().slice(0,10)),gold:!!(prev.gold || gold)}
  wx.setStorageSync(key(),all)
}
module.exports={getAll,save}


