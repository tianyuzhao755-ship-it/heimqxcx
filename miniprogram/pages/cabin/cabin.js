const api = require("../../utils/api");
const { getLevelTitle, SWEET_QUOTES } = require("../../utils/quotes");

Page({
  data: {
    tabs: [
      { id: "treehole", name: "心情树洞 🌳" },
      { id: "fortune", name: "今日运势 🔮" },
      { id: "feed", name: "喂养煤球 🍭" },
      { id: "suggest", name: "提个建议 📝" }
    ],
    activeTab: "treehole",
    coalLevel: 1,
    coalXp: 0,
    levelTitle: "",
    chatHistory: [
      { id: "0", role: "coal", content: "你好呀！我是小煤球~ 有什么开心的事或烦恼都可以和我聊聊哦 🖤" }
    ],
    chatInput: "",
    chatLoading: false,
    scrollTo: "",
    moods: ["平和", "疲惫", "焦虑", "期待", "快乐"],
    selectedMood: "平和",
    fortune: null,
    fortuneLoading: false,
    feedInput: "",
    feedReply: "",
    feeding: false,
    suggestInput: "",
    suggestReply: "",
    suggestLoading: false,
    isPressing: false,
    pressCompleted: false,
    pressBubbleText: ""
  },

  pressTimer: null,

  onLoad() {
    this.syncCoalStats();
  },

  onShow() {
    this.syncCoalStats();
  },

  onUnload() {
    if (this.pressTimer) clearTimeout(this.pressTimer);
  },

  syncCoalStats() {
    const app = getApp();
    const level = app.globalData.coalLevel || 1;
    this.setData({
      coalLevel: level,
      coalXp: app.globalData.coalXp || 0,
      levelTitle: getLevelTitle(level)
    });
  },

  goBack() {
    wx.switchTab({ url: "/pages/home/home" });
  },

  switchTab(e) {
    this.setData({ activeTab: e.currentTarget.dataset.id });
  },

  onPressStart() {
    this.setData({ isPressing: true, pressCompleted: false });
    this.pressTimer = setTimeout(() => {
      const quote = SWEET_QUOTES[Math.floor(Math.random() * SWEET_QUOTES.length)];
      this.setData({
        pressCompleted: true,
        pressBubbleText: quote,
        isPressing: false
      });
    }, 600);
  },

  onPressEnd() {
    if (this.pressTimer) {
      clearTimeout(this.pressTimer);
      this.pressTimer = null;
    }
    if (!this.data.pressCompleted) {
      this.setData({ isPressing: false });
    }
  },

  onChatInput(e) { this.setData({ chatInput: e.detail.value }); },

  sendChat() {
    const message = this.data.chatInput.trim();
    if (!message || this.data.chatLoading) return;
    const app = getApp();
    const history = this.data.chatHistory.map((h) => ({
      role: h.role === "user" ? "user" : "model",
      content: h.content
    }));
    const userMsg = { id: String(Date.now()), role: "user", content: message };
    this.setData({
      chatHistory: [...this.data.chatHistory, userMsg],
      chatInput: "",
      chatLoading: true,
      scrollTo: `msg-${userMsg.id}`
    });
    api.chat(message, history, app.globalData.coalLevel, "")
      .then((res) => {
        const coalMsg = { id: String(Date.now() + 1), role: "coal", content: res.text };
        this.setData({
          chatHistory: [...this.data.chatHistory, coalMsg],
          chatLoading: false,
          scrollTo: `msg-${coalMsg.id}`
        });
        app.globalData.coalXp = Math.min(app.globalData.coalXp + 25, 99);
        if (app.globalData.coalXp >= 100) {
          app.globalData.coalLevel += 1;
          app.globalData.coalXp -= 100;
        }
        this.syncCoalStats();
      })
      .catch(() => {
        this.setData({ chatLoading: false });
        wx.showToast({ title: "发送失败", icon: "none" });
      });
  },

  selectMood(e) {
    this.setData({ selectedMood: e.currentTarget.dataset.mood, fortune: null });
  },

  getFortune() {
    this.setData({ fortuneLoading: true, fortune: null });
    api.fortune(this.data.selectedMood)
      .then((fortune) => this.setData({ fortune, fortuneLoading: false }))
      .catch(() => {
        this.setData({ fortuneLoading: false });
        wx.showToast({ title: "占卜失败", icon: "none" });
      });
  },

  onFeedInput(e) { this.setData({ feedInput: e.detail.value }); },

  feedCoal() {
    const message = this.data.feedInput.trim();
    if (!message || this.data.feeding) return;
    this.setData({ feeding: true });
    api.feedCoalBall(message).then((res) => {
      getApp().setCoalStats(res.coalLevel, res.coalXp);
      this.setData({ feedReply: res.text, feedInput: "", feeding: false });
      this.syncCoalStats();
      wx.showToast({ title: `+${res.xpGained} XP` });
    }).catch(() => {
      this.setData({ feeding: false });
      wx.showToast({ title: "投喂失败", icon: "none" });
    });
  },

  onSuggestInput(e) { this.setData({ suggestInput: e.detail.value }); },

  sendSuggest() {
    const suggestion = this.data.suggestInput.trim();
    if (!suggestion || this.data.suggestLoading) return;
    this.setData({ suggestLoading: true });
    api.suggest(suggestion).then((res) => {
      this.setData({ suggestReply: res.text, suggestInput: "", suggestLoading: false });
    }).catch(() => {
      this.setData({ suggestLoading: false });
      wx.showToast({ title: "提交失败", icon: "none" });
    });
  }
});
