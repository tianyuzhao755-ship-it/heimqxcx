const api = require("../../utils/api");

Page({
  data: {
    matchId: null,
    friendName: "",
    messages: [],
    inputText: "",
    scrollTo: "",
    sending: false
  },

  onLoad(options) {
    this.setData({
      matchId: parseInt(options.matchId, 10),
      friendName: options.name || "好友"
    });
    this.loadMessages();
  },

  goBack() {
    wx.navigateBack();
  },

  loadMessages() {
    api.getFriendMessages(this.data.matchId).then((messages) => {
      this.setData({ messages });
      if (messages.length) {
        this.setData({ scrollTo: `msg-${messages[messages.length - 1].id}` });
      }
    });
  },

  onInput(e) { this.setData({ inputText: e.detail.value }); },

  send() {
    const content = this.data.inputText.trim();
    if (!content || this.data.sending) return;
    this.setData({ inputText: "", sending: true });
    api.sendFriendMessage(this.data.matchId, content).then(({ userMessage, friendMessage }) => {
      const messages = [...this.data.messages, userMessage, friendMessage];
      this.setData({
        messages,
        scrollTo: `msg-${friendMessage.id}`,
        sending: false
      });
    }).catch(() => {
      this.setData({ sending: false });
      wx.showToast({ title: "发送失败", icon: "none" });
    });
  }
});
