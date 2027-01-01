/* 在此配置煤球客服微信号。 */
const COAL_WECHAT_ID = '';
function show(){
 if(!COAL_WECHAT_ID){wx.showModal({title:'呼叫煤球',content:'煤球的联系方式正在准备中，请稍后再来。',showCancel:false});return;}
 wx.showModal({title:'呼叫煤球',content:`煤球微信号：${COAL_WECHAT_ID}\n复制后打开微信，进入「添加朋友」粘贴搜索。`,confirmText:'复制微信号',cancelText:'稍后',success(res){if(res.confirm)wx.setClipboardData({data:COAL_WECHAT_ID,success(){wx.showToast({title:'已复制，去微信搜索',icon:'none'});}});}});
}
module.exports={show};
