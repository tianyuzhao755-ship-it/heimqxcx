/**
 * 周五专场 · 线下现场页（独立页面）
 *
 * 由匹配页「进入现场」跳转而来：
 * - 背景常驻显示当前落座座位号
 * - 线下座位轮换后，可重新选择落座座位号
 * - 选中座位后随机展示该桌成员的后台生成关键词（解读默认隐藏，点击弹框查看）
 * - 「揭晓这是谁的关键词」按需拉取归属
 *
 * 数据加工复用 utils/tuesday-onsite.js，网络请求走 utils/api.js。
 */
const api = require("../../../utils/api");
const theme = require("../../../utils/theme");
const tuesdayOnsite = require("../../../utils/tuesday-onsite");

Page({
  data: {
    pageStyle: theme.toPageStyle(theme.DEFAULT_COLOR),
    uiTheme: "yellow",
    weekKey: "",
    loading: true,
    error: "",
    seatLabel: "",
    mySeatLabel: "",
    seatOptions: [],
    currentSeat: 0,
    scene: {},
    keywords: [],
    revealed: false,
    owners: [],
    topic: "",
    showInterpretationModal: false,
    interpretationModal: {}
  },

  onLoad(options) {
    theme.syncPageTheme(this);
    const opts = options || {};
    const weekKey = opts.weekKey || "";
    this.setData({ weekKey });
    this.loadSeats(weekKey);
  },

  onShow() {
    theme.syncPageTheme(this);
  },

  /* ---------------- 数据加载 ---------------- */

  /** 拉取座位清单 + 自己座位的关键词 */
  loadSeats(weekKey) {
    this.setData({ loading: true, error: "" });
    return api
      .tuesdayMatchOnsiteSeats(weekKey)
      .then((data) => {
        if (!data || !data.ok) {
          throw new Error((data && data.error) || "现场信息加载失败");
        }
        const picker = tuesdayOnsite.buildSeatPicker(data);
        this.setData({
          seatOptions: picker.seats,
          mySeatLabel: picker.mySeatLabel,
          currentSeat: picker.mySeatNo,
          seatLabel: picker.mySeatLabel,
          loading: false
        });
        if (!picker.mySeatNo) {
          this.setData({ error: "本期还没有给你安排座位" });
          return null;
        }
        return this.loadSeatContent(picker.mySeatNo, weekKey);
      })
      .catch((err) => {
        this.setData({
          loading: false,
          error: err.message || "现场信息加载失败",
          keywords: []
        });
        return null;
      });
  },

  /** 拉取某座位上的关键词（同座的人的后台生成提示词） */
  loadSeatContent(seatNo, weekKey, options = {}) {
    this.setData({ loading: true, error: "" });
    return api
      .tuesdayMatchOnsiteSeatContent(seatNo, weekKey, options)
      .then((data) => {
        if (!data || !data.ok) {
          throw new Error((data && data.error) || "关键词加载失败");
        }
        const brief = tuesdayOnsite.buildSceneBrief(data);
        this.setData({
          loading: false,
          error: "",
          scene: brief,
          topic: brief.topic,
          keywords: options.withReveal
            ? tuesdayOnsite.buildRevealedCards(data)
            : tuesdayOnsite.buildKeywordCards(data),
          owners: (data.owners || []).map((o) => ({
            side: o.side || "",
            sideLabel: o.side === "A" ? "他" : o.side === "B" ? "她" : "TA",
            name: o.name || "",
            gender: o.gender || "",
            keywords: o.keywords || [],
            keywordsText: (o.keywords || []).join(" · ")
          })),
          revealed: !!options.withReveal
        });
        this._content = data;
        return data;
      })
      .catch((err) => {
        this.setData({
          loading: false,
          error: err.message || "关键词加载失败",
          keywords: []
        });
        return null;
      });
  },

  /* ---------------- 交互 ---------------- */

  /** 选择落座座位号（线下轮换座位后重新落座） */
  onOnsiteSeatSelect(e) {
    const seatNo = Number(e.currentTarget.dataset.seat);
    if (!seatNo || seatNo === this.data.currentSeat) return;
    this.setData({
      currentSeat: seatNo,
      seatLabel: tuesdayOnsite.formatSeatDisplay(seatNo),
      revealed: false,
      owners: [],
      showInterpretationModal: false
    });
    this.loadSeatContent(seatNo, this.data.weekKey);
  },

  /** 揭晓这是谁的关键词 */
  revealOnsiteOwners() {
    if (this.data.revealed || this.data.loading) return;
    this.loadSeatContent(this.data.currentSeat, this.data.weekKey, {
      withReveal: true
    }).then(() => {
      wx.showToast({ title: "揭晓完成", icon: "none" });
    });
  },

  /** 点击关键词下方的解读 → 弹框查看 */
  openOnsiteInterpretation() {
    if (!this._content) {
      wx.showToast({ title: "解读加载中，请稍候", icon: "none" });
      return;
    }
    api
      .tuesdayMatchOnsiteSeatContent(this.data.currentSeat, this.data.weekKey, {
        withInterpretation: true
      })
      .then((data) => {
        if (!data || !data.ok) {
          throw new Error((data && data.error) || "解读加载失败");
        }
        this._content = data;
        const modal = tuesdayOnsite.buildInterpretationModal(data, 0);
        this.setData({
          showInterpretationModal: !!modal.visible,
          interpretationModal: modal
        });
      })
      .catch((err) =>
        wx.showToast({ title: err.message || "解读加载失败", icon: "none" })
      );
  },

  closeOnsiteInterpretation() {
    this.setData({ showInterpretationModal: false });
  },

  /** 返回上一页（匹配页） */
  goBack() {
    const pages = getCurrentPages();
    if (pages.length > 1) {
      wx.navigateBack();
      return;
    }
    wx.redirectTo({ url: "/packageFriday/pages/matching/matching" });
  }
});
