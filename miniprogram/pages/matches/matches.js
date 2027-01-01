const api = require("../../utils/api");
const session = require("../../utils/session");
const memberSession = require("../../utils/member-session");
const tuesdayMatch = require("../../utils/tuesday-match");
const scheduleUtil = require("../../utils/tuesday-schedule");
const theme = require("../../utils/theme");
const nav = require("../../utils/nav");
const coalGrowth = require("../../utils/coal-growth");

const SCORE_DIMS = [
  { key: "scoreAppearance", label: "外形气质" },
  { key: "scoreCommunication", label: "沟通相处" },
  { key: "scoreValues", label: "三观契合" }
];

Page({
  goBack() { wx.navigateBack({ fail: () => wx.switchTab({ url: "/pages/home/home" }) }); },
  data: {
    loading: true,
    submitting: false,
    hasPhone: false,
    navStyle: "",
    ...theme.getPageThemeData({ route: "pages/matches/matches" }),
    view: "empty",
    weekLabel: "",
    revealLines: {},
    matchScore: "",
    partnerPersonalityTags: [],
    feedbackTitle: "",
    feedbackMessage: "",
    feedbackStep: "",
    dateFeedbackSubmitted: false,
    actionBtnText: "处理反馈",
    waitingTitle: "",
    blockedMessage: "",
    emptyText: "还没有专场记录，去首页报名煤球派对吧！",
    rawData: null,
    showFeedbackModal: false,
    emojis: ["😞", "😕", "😐", "🙂", "😊"],
    selectedOverall: 0,
    scoreDims: SCORE_DIMS,
    dimScores: { scoreAppearance: 0, scoreCommunication: 0, scoreValues: 0 },
    continueInterest: "",
    interestedPoints: "",
    concernPoints: "",
    // 周期时间（以后台自定义为准）
    scheduleText: ""
  },

  onLoad() {
    nav.syncNavBar(this);
    theme.syncPageTheme(this);
  },

  onShow() {
    nav.syncNavBar(this);
    theme.syncPageTheme(this);
    this.setData({ customColor: theme.getThemeColor() });
    this.load();
  },

  load() {
    memberSession
      .resolveMember(api)
      .then((resolved) => {
        const phone =
          (resolved && resolved.member && resolved.member.profile && resolved.member.profile.phone) ||
          session.getPhone();
        if (phone) session.savePhone(phone);
        return this.loadWithPhone(session.normalizePhone(phone));
      })
      .catch(() => this.loadWithPhone(session.normalizePhone(session.getPhone())));
  },

  loadWithPhone(phone) {
    if (!phone) {
      this.setData({
        loading: false,
        hasPhone: false,
        view: "empty",
        emptyText: "请先完成会员资料登记并填写手机号"
      });
      return;
    }

    this.setData({ loading: true, hasPhone: true });
    api
      .getTuesdayMatchResult(phone)
      .then((data) => {
        if (!data || !data.ok) {
          this.setData({
            loading: false,
            view: "empty",
            emptyText: "还没有专场记录，去首页报名煤球派对吧！"
          });
          return;
        }
        coalGrowth.applyFromApiResult(data, {
          identity: {
            memberId: session.getMemberId(),
            phone: session.getPhone()
          },
          toast: false
        });
        const state = tuesdayMatch.buildPageState(data);
        const fb = data.feedback || {};
        const step = (state.feedback && state.feedback.step) || "";
        const dateSubmitted = !!fb.dateFeedbackSubmitted;
        const consentStatus = (state.feedback && state.feedback.consentStatus) || "";
        let actionBtnText = "查看留座";
        if (step === "consent" && consentStatus === "pending") actionBtnText = "确认留座";
        else if (consentStatus === "accepted") actionBtnText = "已确定";
        else if (consentStatus === "rejected") actionBtnText = "已取消";

        // 周期时间文案：报名 / 结果公布 / 见面，全部以后台配置为准
        this.applyScheduleText(data);

        if (state.view === "matched") {
          this.setData({
            loading: false,
            view: "matched",
            rawData: data,
            weekLabel: state.weekLabel || "",
            revealLines: state.revealLines || {},
            matchScore: state.matchScore || "",
            partnerPersonalityTags: state.partnerPersonalityTags || [],
            feedbackTitle: (state.feedback && state.feedback.title) || "",
            feedbackMessage: (state.feedback && state.feedback.message) || "",
            feedbackStep: step,
            dateFeedbackSubmitted: dateSubmitted,
            actionBtnText,
            emojis: state.emojis || this.data.emojis
          });
          return;
        }
        if (state.view === "waiting") {
          this.setData({
            loading: false,
            view: "waiting",
            waitingTitle: state.title || "已报名，等待公布结果"
          });
          return;
        }
        if (state.view === "blocked") {
          this.setData({
            loading: false,
            view: "blocked",
            blockedMessage: state.message || ""
          });
          return;
        }
        this.setData({
          loading: false,
          view: "empty",
          emptyText: "尚未报名本期煤球派对"
        });
      })
      .catch((err) => {
        if (memberSession.isPhoneNotRegisteredError(err)) {
          // 后台没有该手机号的会员档案 → 引导快速登记
          this.setData({
            loading: false,
            view: "empty",
            emptyText: "该手机号尚未登记会员档案，去「我的」完成快速登记后即可查看专场"
          });
          return;
        }
        this.setData({
          loading: false,
          view: "empty",
          emptyText: "加载失败，请稍后重试"
        });
      });
  },

  /**
   * 周期时间摘要文案（报名 / 意向确认 / 见面）。
   * 优先用接口返回的 schedule 快照，其次用本地缓存，都没有才回退内置周历。
   * 四段时间全部以后台自定义为准。
   */
  applyScheduleText(data) {
    const src =
      (data && data.schedule && data.schedule.registration ? data.schedule : null) ||
      (scheduleUtil.getCached() || {}).schedule ||
      null;
    const parts = [];
    if (src) {
      const enroll = scheduleUtil.getEnrollWindowText(src);
      const confirm = scheduleUtil.getConfirmWindowText(src);
      const meeting = scheduleUtil.getMeetingText(src);
      if (enroll) parts.push(`报名 ${enroll}`);
      if (confirm) parts.push(`意向确认 ${confirm}`);
      if (meeting) parts.push(`见面 ${meeting}`);
    }
    this.setData({
      scheduleText: parts.length
        ? parts.join(" · ")
        : "报名 / 意向确认 / 见面时间以后台为准"
    });
  },

  applyFeedbackFormFromData(data) {
    const fb = (data && data.feedback) || {};
    return {
      selectedOverall: fb.overallScore || 0,
      dimScores: {
        scoreAppearance: fb.scoreAppearance || 0,
        scoreCommunication: fb.scoreCommunication || 0,
        scoreValues: fb.scoreValues || 0
      },
      continueInterest: fb.continueInterest ? "yes" : fb.dateFeedbackSubmitted ? "no" : "",
      interestedPoints: fb.interestedPoints || "",
      concernPoints: fb.concernPoints || ""
    };
  },

  onActionTap() {
    if (this.data.dateFeedbackSubmitted) {
      const patch = this.applyFeedbackFormFromData(this.data.rawData);
      this.setData({ showFeedbackModal: true, ...patch });
      return;
    }
    this.goMatching();
  },

  openFeedbackModal() {
    const patch = this.applyFeedbackFormFromData(this.data.rawData);
    this.setData({ showFeedbackModal: true, ...patch });
  },

  closeFeedbackModal() {
    this.setData({ showFeedbackModal: false });
  },

  noop() {},

  selectEmoji(e) {
    this.setData({ selectedOverall: parseInt(e.currentTarget.dataset.score, 10) || 0 });
  },

  selectDimScore(e) {
    const dim = e.currentTarget.dataset.dim;
    const val = parseInt(e.currentTarget.dataset.val, 10) || 0;
    if (!dim) return;
    this.setData({ [`dimScores.${dim}`]: val });
  },

  onContinueChange(e) {
    this.setData({ continueInterest: e.detail.value });
  },

  onInterestedInput(e) {
    this.setData({ interestedPoints: e.detail.value || "" });
  },

  onConcernInput(e) {
    this.setData({ concernPoints: e.detail.value || "" });
  },

  submitFeedback() {
    if (this.data.submitting) return;
    if (!this.data.selectedOverall) {
      wx.showToast({ title: "请选择整体感受评分", icon: "none" });
      return;
    }
    const raw = this.data.rawData || {};
    const dims = this.data.dimScores || {};
    this.setData({ submitting: true });
    api
      .tuesdayMatchFeedback({
        weekKey: raw.weekKey,
        overallScore: this.data.selectedOverall,
        continueInterest: this.data.continueInterest === "yes",
        scoreAppearance: dims.scoreAppearance || null,
        scoreCommunication: dims.scoreCommunication || null,
        scoreValues: dims.scoreValues || null,
        interestedPoints: (this.data.interestedPoints || "").trim(),
        concernPoints: (this.data.concernPoints || "").trim()
      })
      .then((data) => {
        if (data && data.ok) {
          this.setData({ showFeedbackModal: false });
          wx.showToast({ title: "反馈已更新", icon: "success" });
          this.loadWithPhone(session.normalizePhone(session.getPhone()));
        }
      })
      .catch((err) => wx.showToast({ title: err.message || "提交失败", icon: "none" }))
      .finally(() => this.setData({ submitting: false }));
  },

  goMatching() {
    wx.navigateTo({ url: "/packageFriday/pages/matching/matching" });
  },

  goHome() {
    wx.switchTab({ url: "/pages/home/home" });
  },

  goProfileEdit() {
    wx.navigateTo({ url: "/pages/profile-edit/profile-edit" });
  }
});
