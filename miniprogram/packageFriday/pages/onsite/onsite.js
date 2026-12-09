/**
 * 周五专场 · 线下现场页（独立页面）
 *
 * 由匹配页「进入现场」跳转而来：
 * - 顶部导航与其它页面（page-header + navStyle）对齐
 * - 座位号可点击「落座」，已落座时可「离座」
 * - 只有该座位男女双方都落座后，才收集两人的关键词随机展示 1 个
 * - 解读默认隐藏，点击弹框查看；可「揭晓这是谁的关键词」
 *
 * 数据加工复用 utils/tuesday-onsite.js，网络请求走 utils/api.js。
 */
const api = require("../../../utils/api");
const theme = require("../../../utils/theme");
const nav = require("../../../utils/nav");
const tuesdayOnsite = require("../../../utils/tuesday-onsite");
const scheduleUtil = require("../../../utils/tuesday-schedule");

Page({
  data: {
    pageStyle: theme.toPageStyle(theme.DEFAULT_COLOR),
    navStyle: "",
    uiTheme: "yellow",
    weekKey: "",
    loading: true,
    error: "",
    // 座位
    seatOptions: [],
    seatLabel: "未落座",
    mySeatLabel: "待定",
    currentSeat: 0,
    currentSeatLabel: "",
    activeSeat: 0,
    seated: false,
    // 双方落座状态
    maleSeated: false,
    femaleSeated: false,
    allSeated: false,
    waiting: true,
    waitingHint: "",
    // 关键词
    scene: {},
    meetingText: "",
    keyword: "",
    keywordOwnerLabel: "",
    keywordOwnerName: "",
    keywordReveal: false,
    revealed: false,
    // 解读弹窗
    showInterpretationModal: false,
    interpretationModal: {}
  },

  onLoad(options) {
    theme.syncPageTheme(this);
    nav.syncNavBar(this);
    const opts = options || {};
    const weekKey = opts.weekKey || "";
    this.setData({ weekKey });
    this.loadMeetingTime(weekKey);
    this.loadSeats(weekKey);
  },

  onShow() {
    theme.syncPageTheme(this);
    nav.syncNavBar(this);
  },

  /** 见面时间：以后台自定义周期为准 */
  loadMeetingTime(weekKey) {
    scheduleUtil.loadSchedule(weekKey).then((data) => {
      if (!data) return;
      const text = scheduleUtil.getMeetingText(data);
      if (text) this.setData({ meetingText: text });
    });
  },

  /* ---------------- 数据加载 ---------------- */

  /** 拉取座位清单 + 当前座位状态 */
  loadSeats(weekKey) {
    this.setData({ loading: true, error: "" });
    return api
      .tuesdayMatchOnsiteSeats(weekKey)
      .then((data) => {
        if (!data || !data.ok) {
          throw new Error((data && data.error) || "现场信息加载失败");
        }
        const picker = tuesdayOnsite.buildSeatPicker(data);
        const activeSeat = picker.currentSeat || picker.mySeatNo || 0;
        this.setData({
          seatOptions: picker.seats,
          mySeatLabel: picker.mySeatLabel,
          currentSeat: picker.currentSeat,
          currentSeatLabel: picker.currentSeatLabel,
          seatLabel: picker.currentSeatLabel,
          activeSeat,
          seated: picker.currentSeat > 0,
          loading: false
        });
        if (!picker.mySeatNo) {
          this.setData({ error: "本期还没有给你安排座位" });
          return null;
        }
        return this.loadSeatContent(activeSeat, weekKey);
      })
      .then(() => this.startSeatPolling());
      .catch((err) => {
        this.setData({
          loading: false,
          error: err.message || "现场信息加载失败"
        });
        return null;
      });
  },

  /** 拉取某座位上的关键词（双方都落座后才有） */
  loadSeatContent(seatNo, weekKey, options = {}) {
    if (!seatNo) {
      this.setData({ loading: false, keyword: "", waiting: true });
      return Promise.resolve(null);
    }
    this.setData({ loading: true, error: "" });
    return api
      .tuesdayMatchOnsiteSeatContent(seatNo, weekKey, options)
      .then((data) => {
        if (!data || !data.ok) {
          throw new Error((data && data.error) || "关键词加载失败");
        }
        const brief = tuesdayOnsite.buildSceneBrief(data);
        const cards = options.withReveal
          ? tuesdayOnsite.buildRevealedCards(data)
          : tuesdayOnsite.buildKeywordCards(data);
        const card = cards[0] || {};
        this.setData({
          loading: false,
          error: "",
          scene: brief,
          maleSeated: !!data.maleSeated,
          femaleSeated: !!data.femaleSeated,
          allSeated: !!data.allSeated,
          waiting: !!data.waiting,
          waitingHint: data.waitingHint || "",
          keyword: card.word || "",
          keywordOwnerLabel: card.ownerLabel || "",
          keywordOwnerName: card.ownerName || "",
          keywordReveal: !!card.revealed,
          revealed: !!options.withReveal
        });
        this._content = data;
        return data;
      })
      .catch((err) => {
        this.setData({
          loading: false,
          error: err.message || "关键词加载失败",
          keyword: ""
        });
        return null;
      });
  },

  /* ---------------- 交互 ---------------- */

  /**
   * 点击座位号：
   * - 未落座 → 落座
   * - 已落座（就是这个座位）→ 离座
   * - 其它座位 → 切换落座座位
   */
  onSeatTap(e) {
    const seatNo = Number(e.currentTarget.dataset.seat);
    if (!seatNo) return;
    wx.showModal({
      title: "确认落座",
      content: `是否确认入座 ${String(seatNo).padStart(2, "0")} 号座位？`,
      success: (res) => {
        if (!res.confirm) return;
        if (this.data.currentSeat === seatNo) {
          this.onLeaveSeat();
        } else {
          this.onSitSeat(seatNo);
        }
      }
    });
  },

  /** 落座 */
  onSitSeat(seatNo) {
    if (this.data.loading) return;
    this.setData({ loading: true, error: "", activeSeat: seatNo });
    api
      .tuesdayMatchOnsiteSeat(seatNo, this.data.weekKey, "sit")
      .then((data) => {
        if (!data || !data.ok) {
          throw new Error((data && data.error) || "落座失败");
        }
        wx.showToast({ title: "已落座", icon: "success" });
        return this.refresh(seatNo);
      })
      .then(() => this.startSeatPolling())
      .catch((err) => {
        this.setData({ loading: false });
        wx.showToast({ title: err.message || "落座失败", icon: "none" });
      });
  },

  onLeaveSeat() {
    if (this.data.loading) return;
    const seatNo = this.data.currentSeat;
    if (!seatNo) return;
    this.setData({ loading: true, error: "" });
    api
      .tuesdayMatchOnsiteSeat(seatNo, this.data.weekKey, "leave")
      .then((data) => {
        if (!data || !data.ok) {
          throw new Error((data && data.error) || "离座失败");
        }
        wx.showToast({ title: "已离座", icon: "none" });
        this.setData({
          currentSeat: 0,
          currentSeatLabel: "",
          seatLabel: "未落座",
          seated: false,
          keyword: "",
          keywordOwnerLabel: "",
          keywordOwnerName: "",
          keywordReveal: false,
          revealed: false,
          waiting: true,
          waitingHint: "",
          showInterpretationModal: false
        });
        return this.refresh(0);
      })
      .then(() => this.startSeatPolling())
      .catch((err) => {
        this.setData({ loading: false });
        wx.showToast({ title: err.message || "离座失败", icon: "none" });
      });
  },

  /** 刷新座位清单 + 当前座位内容 */
  refresh(seatNo) {
    const weekKey = this.data.weekKey;
    // 保留「已揭晓」状态：刷新（落座 / 离座后重载）不应把揭晓结果重置掉
    const wasRevealed = this.data.revealed;
    return api
      .tuesdayMatchOnsiteSeats(weekKey)
      .then((data) => {
        if (!data || !data.ok) {
          throw new Error((data && data.error) || "现场信息加载失败");
        }
        const picker = tuesdayOnsite.buildSeatPicker(data);
        const active = seatNo || picker.currentSeat || picker.mySeatNo || 0;
        this.setData({
          seatOptions: picker.seats,
          mySeatLabel: picker.mySeatLabel,
          currentSeat: picker.currentSeat,
          currentSeatLabel: picker.currentSeatLabel,
          seatLabel: picker.currentSeatLabel,
          activeSeat: active,
          seated: picker.currentSeat > 0
        });
        return this.loadSeatContent(active, weekKey, {
          withReveal: wasRevealed
        });
      })
      .catch((err) => {
        this.setData({ loading: false });
        wx.showToast({ title: err.message || "刷新失败", icon: "none" });
        return null;
      });
  },

  /** 揭晓这是谁的关键词 */
  revealOnsiteOwners() {
    if (this.data.revealed || this.data.loading) return;
    this.loadSeatContent(this.data.activeSeat, this.data.weekKey, {
      withReveal: true
    }).then(() => {
      wx.showToast({ title: "揭晓完成", icon: "none" });
    });
  },

  /** 点击关键词下方的解读 → 弹框查看 */
  openOnsiteInterpretation() {
    if (!this.data.keyword) {
      wx.showToast({ title: "解读加载中，请稍候", icon: "none" });
      return;
    }
    api
      .tuesdayMatchOnsiteSeatContent(this.data.activeSeat, this.data.weekKey, {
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

  startSeatPolling() {
    this.stopSeatPolling();
    this._seatPollTimer = setInterval(() => {
      this.refresh(this.data.activeSeat || 0);
    }, 5000);
  },
  stopSeatPolling() {
    if (this._seatPollTimer) {
      clearInterval(this._seatPollTimer);
      this._seatPollTimer = null;
    }
  },
  onUnload() {
    this.stopSeatPolling();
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