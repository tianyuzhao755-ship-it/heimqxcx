const api = require("../../../utils/api");
const theme = require("../../../utils/theme");
const nav = require("../../../utils/nav");
const session = require("../../../utils/session");
const memberSession = require("../../../utils/member-session");
const tuesdayMatch = require("../../../utils/tuesday-match");
const tuesdayOnsite = require("../../../utils/tuesday-onsite");
const scheduleUtil = require("../../../utils/tuesday-schedule");
const matchOrbit = require("../../../utils/match-orbit");
const journeyFlow = require("../../../utils/match-journey-flow");
const journeyPathDev = require("../../../utils/journey-path-dev");
const { copyTextToClipboard } = require("../../../utils/social-activity");
const assets = require("../../../utils/assets");
const device = require("../../../utils/device");
const tuesdayMatchMood = require("../../../utils/tuesday-match-mood");
const cancelQuota = require("../../../utils/tuesday-match-cancel-quota");
const config = require("../../../utils/config");
const coalGrowth = require("../../../utils/coal-growth");
const memberCache = require("../../../utils/member-cache");
const fridayDevkit = require("../../../utils/friday-match-devkit");

const SCORE_DIMS = [
  { key: "scoreAppearance", label: "外形气质" },
  { key: "scoreCommunication", label: "沟通相处" },
  { key: "scoreValues", label: "三观契合" }
];

Page({
  goBack() { wx.navigateBack({ fail: () => wx.switchTab({ url: "/pages/home/home" }) }); },
  data: {
    pageStyle: theme.toPageStyle(theme.getThemeColor()),
    uiTheme: theme.getUiTheme(),
    navStyle: "",
    heroPadStyle: "",
    loading: true,
    submitting: false,
    formError: "",
    hasPhone: false,
    weeklyMood: "",
    view: "loading",
    weekLabel: "",
    enrollHint: "",
    canEnroll: true,
    enrollButtonText: "报名本次",
    waitingTitle: "",
    waitingSub: "",
    waitingIcon: "💛",
    canCancel: false,
    autoEnroll: false,
    // 自动报名开关的独立提交态：只禁用开关，不影响其它按钮
    autoSubmitting: false,
    canToggleAuto: false,
    // 资料待审核时仍允许操作「下期自动报名」开关（后端支持）
    autoEnrollUnderGate: false,
    manualCancelThisWeek: false,
    cancelRemainingToday: 3,
    cancelLimitToday: 3,
    cancelQuotaDayKey: "",
    blockedMessage: "",
    blockedMeta: "",
    matchWeekLabel: "",
    pendingBanner: "",
    revealLines: {},
    partnerRejectBadge: "",
  activityEnded: false,
    feedbackMessage: "",
    // 结果页座位卡（确认 / 到场 / 见面 / 反馈 各阶段共用）
    showSeatCard: false,
    emojis: ["😞", "😕", "😐", "🙂", "😊"],
    selectedOverall: 0,
    scoreDims: SCORE_DIMS,
    dimScores: { scoreAppearance: 0, scoreCommunication: 0, scoreValues: 0 },
    continueInterest: "",
    interestedPoints: "",
    concernPoints: "",
    showRejectModal: false,
    showNoShowModal: false,
    showThankYouModal: false,
    showMatchRulesModal: false,
    matchRuleLines: tuesdayMatch.getMatchRuleLines(),
    // 开启自动报名时的测评提示弹框（未完成测评才弹）
    showAssessmentModal: false,
    assessmentModalTitle: "还差一份三观测评",
    assessmentModalText:
      "自动报名已开启。补齐三观测评问卷后，下期报名时段才会自动续报；本期仍可手动报名。",
    thankYouTitle: "",
    thankYouMessage: "",
    meetingRemainingSec: 0,
    meetingTimerLabel: "",
    rawData: null,
    orbitKey: "enroll",
    orbitTitle: "",
    orbitSub: "",
    orbitDualBall: false,
    orbitShrink: false,
    orbitRotate: false,
    orbitCenterScale: 1,
    orbitShowCountdown: false,
    orbitShowHearts: false,
    orbitShowStars: false,
    orbitShowAuto: false,
    orbitShowEnroll: false,
    orbitWaiting: false,
    orbitPrimaryBtn: "",
    orbitPrimaryAction: "",
    orbitSecondaryBtn: "",
    orbitSecondaryAction: "",
    orbitPrimaryDisabled: false,
    profileLinkText: "",
    profileLinkAction: "",
    autoEnrollDesc: "开启后仅在下期报名时段自动报名",
    orbitMiniBalls: [],
    orbitHearts: [],
    orbitEnrollPulse: false,
    orbitAutoGlow: false,
    coalBallImage: "",
    partnerBallImage: "/assets/coal-avatar-01.jpg",
    partnerColor: "#5CB8AE",
    partnerBallStyle: "",
    partnerName: "",
    meetNo: "",
    meetNoDisplay: "待定",
    fitPoints: [],
    recommendReason: "",
    matchScore: "",
    partnerPersonalityTags: [],
    consentStatus: "",
    consentStatusTitle: "",
    consentStatusMessage: "",
    consentRemaining: "",
    showConsentActions: false,
    orbitMiniCloud: false,
    customColor: theme.getThemeColor(),
    moodCharCount: 0,
    // ⚠️ 碰杯画面已改用整幅插画 cheers-toast.gif（透明底），
    // 不再需要左右煤球 / 左右杯子的分层图，相应资源引用一并移除。
    matchCheersToast: assets.MATCH_CHEERS_TOAST,
    matchJourneyImage: "",
    trioPlay: false,
    confirmedMarkPlay: false,
    fitBubbleShow: false,
    orbitHeaderTitle: "",
    orbitHeaderTime: "",
    orbitHeaderDesc: "",
    orbitStatusText: "",
    orbitShowProgress: false,
    orbitProgress: 0,
    orbitProgressPct: 0,
    progressLabel: "",
    progressStatusText: "",
    progressBalls: [],
    progressBallMode: "hop",
    enrolled: false,
    matchDisabled: false,
    disabledBtnText: "已被禁用，详情请联系管理员",
    journeyFlowLive: false,
    profileReviewPending: false,
    profileReviewRejected: false,
    profileReviewStatus: "",
    profileReviewMessage: "",
    profileReviewTip: "",
    // 资料待审核 / 未通过时的页面提示（临时放宽报名时段也展示，只是不拦截）
    profileReviewNotice: "",
    // 审核锁定：本次刷新里报名按钮已被审核状态接管，不再被常规报名逻辑覆盖
    profileReviewLockActive: false,
    profileIncomplete: false,
    profileIncompleteMessage: "",
    profileGateActive: false,
    profileGateBadge: "",
    profileGateTitle: "",
    profileGateMessage: "",
    profileGateLinkText: "",
    showWeeklyMood: false,
    orbitWaitingText: "",
    showResultsClosedBtn: false,
    resultsClosedBtnText: "这轮先旁观 · 下周来汇合",
    journeyPathDevMode: false,
    journeyPathDevOpen: true,
    journeyPathHandles: [],
    journeyPathExport: "",
    journeyCanvasEnabled: !!journeyFlow.JOURNEY_CANVAS_EFFECT_ENABLED,
    showMicroGateModal: false,
    showMicroQuestionsModal: false,
    microGateMessage: "",
    microQuestions: [],
    microQuestionIndex: 0,
    microCurrentQuestion: null,
    microSelectedOption: "",
    microQuestionStep: 0,
    microQuestionTotal: 0,
    microSkipChosen: false,
    pendingMicroAnswers: [],
    microSubmitting: false,
    infoCard: null,
    enrolledSeat: null,
    showCancelConfirmModal: false,
    cancelConfirmRemaining: 3,
    showEnrollSuccessFlash: false,
    enrollSuccessTitle: "",
    enrollSuccessSub: "",
    resultTitle: "留座成功",
    seatHint: "",
    phaseNote: "",
    showCheers: true,
    // 线下现场：入口按钮（现场内容在独立 onsite 页）
    showOnsiteEntry: false,
    onsiteStatusText: "",
    devPanelEnabled: false
  },

  onLoad(options) {
    nav.syncNavBar(this);
    const color = theme.getThemeColor();
    const journeyPathDevMode = config.isJourneyPathDevMode();
    this.setData({
      loading: true,
      formError: "",
      coalBallImage: theme.getCoalBallImage(color),
      customColor: color,
      uiTheme: theme.getUiTheme(),
      pageStyle: theme.toPageStyle(color),
      matchJourneyImage: this.resolveJourneyImage(),
      journeyPathDevMode,
      // 本地测试面板（默认关闭；关闭时下方所有 dev* 逻辑都是空转）
      devPanelEnabled: fridayDevkit.isDevPanelEnabled()
    });
    if (journeyPathDevMode) {
      this._journeyPaths = journeyPathDev.loadDraft(journeyFlow.PATHS);
      this.syncJourneyPathDevUI();
    }
    const previewRaw = options && String(options.preview || "").toLowerCase();    const previewOutcome =
      previewRaw ||
      (config.FRIDAY_MATCH_PREVIEW_UNMATCHED ? "unmatched" : "");
    if (
      previewOutcome === "unmatched" ||
      previewOutcome === "missed" ||
      previewOutcome === "success" ||
      previewOutcome === "waiting"
    ) {
      this._previewMode = previewOutcome;
      this.showFridayPreview(previewOutcome, options && options.phase, options && options.decision);
      return;
    }
    this.refresh();
  },

  /** 黄主题用奶油旅程图，黑主题保留原黑底图 */
  resolveJourneyImage() {
    const yellow = theme.getUiTheme() === "yellow";
    const preferred = yellow
      ? "/packageFriday/assets/match-journey-light.webp"
      : "/packageFriday/assets/match-journey-dark.webp";
    if (this._failedJourneyImages && this._failedJourneyImages.has(preferred)) {
      return yellow ? assets.MATCH_JOURNEY_YELLOW : assets.MATCH_JOURNEY;
    }
    return preferred;
  },

  /** 本地预览各状态页：?preview=unmatched|missed|success|waiting&phase=results|meeting|idle|compute|enroll */
  showFridayPreview(outcome, phase, decision) {
    this._previewMode = outcome || "unmatched";
    const data = tuesdayMatch.buildFridayPreviewData({
      outcome: outcome || "unmatched",
      phase: phase || (outcome === "waiting" ? "enroll" : "results"),
      decision: decision || "pending"
    });
    this.setData({
      loading: false,
      formError: "",
      hasPhone: true,
      profileIncomplete: false,
      profileGateActive: false,
      profileGateTitle: "",
      profileGateMessage: "",
      profileGateLinkText: "",
      profileReviewPending: false,
      profileReviewRejected: false,
      profileReviewNotice: ""
    });
    this.applyData(data);
    const labels = {
      unmatched: "预览：落选",
      missed: "预览：未报名",
      success: "预览：留座成功",
      waiting: "预览：等待中"
    };
    wx.showToast({
      title: `${labels[outcome] || "预览"} · ${data.phase}`,
      icon: "none",
      duration: 1600
    });
  },

  /** @deprecated 兼容旧入口 */
  showUnmatchedPreview() {
    this.showFridayPreview("unmatched", "results");
  },

  onShow() {
    const color = theme.syncPageTheme(this);
    this.setData({
      coalBallImage: theme.getCoalBallImage(color),
      customColor: color,
      uiTheme: theme.getUiTheme(),
      matchJourneyImage: this.resolveJourneyImage()
    });
    nav.syncNavBar(this);
    // 拉取后台自定义周期时间（报名/匹配/结果/见面）
    this.loadSchedule();
    const key = this.data.orbitKey;
    if ((key === "enroll" || key === "compute") && this.data.orbitShowProgress) {
      this.syncProgressAnim(key, true);
    }
    this.scheduleJourneyFlow();
    // 跨日回到页面：按北京时间重新算配额，自动解封
    this.refreshCancelQuotaOnDayRoll();
    const phone = this.getLoggedInPhone();
    if (phone) {
      const moodPatch = this.applyWeeklyMood(this.data.rawData);
      if (moodPatch.weeklyMood !== this.data.weeklyMood) {
        this.setData(moodPatch);
      }
    }
    if (this._previewMode) {
      return;
    }
    memberSession
      .resolveMember(api)
      .then((resolved) => {
        const reviewPatch = this.buildProfileReviewPatch(resolved && resolved.member);
        this.setData(reviewPatch, () => {
          if (this.data.rawData && this.data.rawData.status === "not_enrolled") {
            this.loadResult({ silent: true });
          } else if (this.data.rawData) {
            this.applyData(this.data.rawData);
          }
        });
      })
      .catch(() => {});
    if (this.data.feedbackStep === "meeting" && this.data.rawData) {
      const meetingAt = tuesdayMatch.resolveMeetingStartedAt(this.data.rawData);
      if (meetingAt) this.startMeetingTimer(meetingAt);
    }
  },

  onReady() {
    this._journeyFlowCtrl = journeyFlow.createController();
    if (this.data.journeyPathDevMode && this._journeyPaths && this._journeyFlowCtrl.setPaths) {
      this._journeyFlowCtrl.setPaths(this._journeyPaths);
    }
    this.scheduleJourneyFlow();
  },

  syncJourneyPathDevUI() {
    if (!this.data.journeyPathDevMode || !this._journeyPaths) return;
    const handles = journeyPathDev.buildHandles(this._journeyPaths);
    const exportText = journeyPathDev.formatPathsExport(this._journeyPaths);
    this.setData({ journeyPathHandles: handles, journeyPathExport: exportText });
    if (this._journeyFlowCtrl && this._journeyFlowCtrl.setPaths) {
      this._journeyFlowCtrl.setPaths(this._journeyPaths);
    }
  },

  refreshJourneyPathDragFrame() {
    return new Promise((resolve) => {
      wx.createSelectorQuery()
        .in(this)
        .select(".match-journey-frame")
        .boundingClientRect((rect) => {
          this._pathDragFrame = rect && rect.width > 1 ? rect : null;
          resolve(this._pathDragFrame);
        })
        .exec();
    });
  },

  onJourneyPathHandleTouchStart(e) {
    if (!this.data.journeyPathDevMode) return;
    const ds = (e.currentTarget && e.currentTarget.dataset) || {};
    this._pathDrag = { pathId: ds.pathId, pointId: ds.pointId };
    this.refreshJourneyPathDragFrame();
  },

  onJourneyPathHandleTouchMove(e) {
    if (!this.data.journeyPathDevMode || !this._pathDrag || !this._pathDragFrame) return;
    const touch = e.touches && e.touches[0];
    if (!touch) return;
    const rect = this._pathDragFrame;
    const x = (touch.clientX - rect.left) / rect.width;
    const y = (touch.clientY - rect.top) / rect.height;
    this._journeyPaths = journeyPathDev.updatePathPoint(
      this._journeyPaths,
      this._pathDrag.pathId,
      this._pathDrag.pointId,
      x,
      y
    );
    this.syncJourneyPathDevUI();
  },

  onJourneyPathHandleTouchEnd() {
    if (!this.data.journeyPathDevMode || !this._pathDrag) return;
    this._pathDrag = null;
    journeyPathDev.saveDraft(this._journeyPaths);
  },

  toggleJourneyPathDevPanel() {
    this.setData({ journeyPathDevOpen: !this.data.journeyPathDevOpen });
  },

  copyJourneyPathExport() {
    const paths =
      this._journeyPaths ||
      journeyPathDev.loadDraft(journeyFlow.PATHS) ||
      journeyPathDev.clonePaths(journeyFlow.PATHS);
    const text = journeyPathDev.formatPathsExport(paths);
    if (text !== this.data.journeyPathExport) {
      this.setData({ journeyPathExport: text });
    }
    copyTextToClipboard(text, "路径代码已复制");
  },

  resetJourneyPathDraft() {
    journeyPathDev.resetDraft();
    this._journeyPaths = journeyPathDev.clonePaths(journeyFlow.PATHS);
    this.syncJourneyPathDevUI();
    wx.showToast({ title: "已恢复默认路径", icon: "none" });
  },

  onJourneyImageLoad(e) {
    const detail = (e && e.detail) || {};
    const iw = Number(detail.width) || 0;
    const ih = Number(detail.height) || 0;
    const applyLayout = (rect) => {
      if (rect && rect.width > 1 && rect.height > 1) {
        this._journeyLayout = { width: rect.width, height: rect.height };
      } else if (iw > 0 && ih > 0) {
        const win = device.getWindowInfo();
        const frameWidth = win.windowWidth || 375;
        this._journeyLayout = {
          width: frameWidth,
          height: (ih / iw) * frameWidth
        };
      }
      this._journeyImageReady = true;
      this.scheduleJourneyFlow();
      if (this.data.journeyPathDevMode) {
        this.refreshJourneyPathDragFrame().then(() => this.syncJourneyPathDevUI());
      }
    };
    wx.nextTick(() => {
      wx.createSelectorQuery()
        .in(this)
        .select(".match-journey-frame")
        .boundingClientRect((rect) => applyLayout(rect))
        .exec();
    });
  },

  onJourneyImageError(event) {
    const failed = event.currentTarget.dataset.src;
    if (failed !== this.data.matchJourneyImage) return;
    if (failed.endsWith(".webp")) {
      if (!this._failedJourneyImages) this._failedJourneyImages = new Set();
      this._failedJourneyImages.add(failed);
      this.setData({ matchJourneyImage: this.resolveJourneyImage() });
      return;
    }
    const win = device.getWindowInfo();
    const frameWidth = win.windowWidth || 375;
    this._journeyLayout = {
      width: frameWidth,
      height: Math.max((280 * frameWidth) / 750, frameWidth * 0.55)
    };
    this._journeyImageReady = true;
    wx.nextTick(() => this.scheduleJourneyFlow());
  },

  defaultJourneyLayout() {
    const win = device.getWindowInfo();
    const frameWidth = win.windowWidth || 375;
    return {
      width: frameWidth,
      height: Math.max((280 * frameWidth) / 750, frameWidth * 0.55)
    };
  },

  resolveJourneyLayout() {
    return this._journeyLayout || this.defaultJourneyLayout();
  },

  scheduleJourneyFlow(retry) {
    if (this._journeyFlowRetryTimer) {
      clearTimeout(this._journeyFlowRetryTimer);
      this._journeyFlowRetryTimer = null;
    }
    if (this._journeyScheduleTimer) clearTimeout(this._journeyScheduleTimer);
    this._journeyScheduleTimer = setTimeout(() => {
      this._journeyScheduleTimer = null;
      this.setupJourneyFlow(retry || 0);
    }, 48);
  },

  setupJourneyFlow(retry) {
    retry = retry || 0;
    if (!journeyFlow.JOURNEY_CANVAS_EFFECT_ENABLED) {
      this.stopJourneyFlow();
      return;
    }
    if (this.data.loading || this.data.view === "blocked") {
      this.stopJourneyFlow();
      return;
    }
    const orbitKey = this.data.orbitKey;
    const showJourney = orbitKey === "enroll" || orbitKey === "compute";
    if (!showJourney || this.data.view === "matched") {
      this.stopJourneyFlow();
      return;
    }
    if (!this._journeyImageReady) {
      if (retry >= 12) {
        this._journeyImageReady = true;
        if (!this._journeyLayout) this._journeyLayout = this.defaultJourneyLayout();
      } else {
        this._journeyFlowRetryTimer = setTimeout(() => {
          this.setupJourneyFlow(retry + 1);
        }, 120);
        return;
      }
    }
    if (this._journeyFlowStarting) return;
    if (this._journeyFlowCtrl) this._journeyFlowCtrl.stop();
    if (!this.data.journeyFlowLive) {
      this.setData({ journeyFlowLive: true }, () => this.startJourneyCanvas(retry));
      return;
    }
    this.startJourneyCanvas(retry);
  },

  startJourneyCanvas(retry) {
    if (!this._journeyFlowCtrl || this._journeyFlowStarting) return;
    this._journeyFlowStarting = true;
    const layout = this.resolveJourneyLayout();
    this._journeyFlowCtrl
      .start("#journeyCanvas", this, { layout })
      .then((ok) => {
        this._journeyFlowStarting = false;
        if (ok || retry >= 5) return;
        this._journeyFlowRetryTimer = setTimeout(() => {
          this.startJourneyCanvas(retry + 1);
        }, 180 * (retry + 1));
      })
      .catch(() => {
        this._journeyFlowStarting = false;
      });
  },

  stopJourneyFlow() {
    if (this._journeyFlowCtrl) this._journeyFlowCtrl.stop();
    if (this.data.journeyFlowLive) this.setData({ journeyFlowLive: false });
  },

  noop() {},

  playTrioAnimation() {
    const TRIO_ANIM_MS = 2000;
    const BUBBLE_DELAY_MS = Math.round(TRIO_ANIM_MS * 0.88);

    this.setData({ trioPlay: false, fitBubbleShow: false });
    if (this._trioTimer) clearTimeout(this._trioTimer);
    if (this._fitBubbleTimer) clearTimeout(this._fitBubbleTimer);

    this._trioTimer = setTimeout(() => {
      this.setData({ trioPlay: true });
      this._fitBubbleTimer = setTimeout(() => {
        this.setData({ fitBubbleShow: true });
      }, BUBBLE_DELAY_MS);
    }, 40);
  },

  /** 确认留座后：再播一次捧杯，并点亮「已锁定」标识 */
  playConfirmCelebrate() {
    this._trioPlayed = true;
    this.setData({ confirmedMarkPlay: false });
    this.playTrioAnimation();
    if (this._confirmedMarkTimer) clearTimeout(this._confirmedMarkTimer);
    this._confirmedMarkTimer = setTimeout(() => {
      this.setData({ confirmedMarkPlay: true });
    }, 80);
  },

  maybePlayTrioAnimation(orbitKey, feedbackStep) {
    const showTrio =
      orbitKey === "result" &&
      (feedbackStep === "consent" || matchOrbit.ORBIT_STATES.result.dualBall);
    if (!showTrio || this._trioPlayed) return;
    this._trioPlayed = true;
    this.playTrioAnimation();
  },

  applyPartnerVisuals(data) {
    const fallback = "#5CB8AE";
    let partnerColor = tuesdayMatch.resolvePartnerColor(data);
    if (!partnerColor) partnerColor = fallback;
    partnerColor = theme.normalizeColor(partnerColor);
    const partnerBallImage = theme.getCoalBallImage(partnerColor);
    const partnerBallStyle = [
      `--partner-accent:${partnerColor}`,
      `--partner-glow:${theme.hexToRgba(partnerColor, 0.38)}`
    ].join(";");
    const match = (data && data.match) || {};
    const reveal = (data && data.reveal) || {};
    const tpl = reveal.template;
    const state = data ? tuesdayMatch.buildPageState(data) : null;
    let meetNo =
      (state && state.meetNo) ||
      match.meetNo ||
      reveal.meetNo ||
      "";
    const seqNo = match.seqNo != null ? match.seqNo : reveal.seqNo != null ? reveal.seqNo : match.pairRank;
    const seqLabel =
      match.seqLabel ||
      reveal.seqLabel ||
      (seqNo != null && Number(seqNo) > 0 ? String(Number(seqNo)).padStart(2, "0") : "");
    if (!meetNo && seqLabel) meetNo = `#${seqLabel}`;
    if (!meetNo && tpl && tpl.objectLine) {
      const m = String(tpl.objectLine).match(/【([^】]+)】/);
      if (m && /^#?\d+$/.test(m[1])) meetNo = m[1].startsWith("#") ? m[1] : `#${m[1]}`;
    }
    let partnerName = match.name || "";
    if (!partnerName && tpl && tpl.objectLine && !meetNo) {
      const m = String(tpl.objectLine).match(/【([^】]+)】/);
      partnerName = m ? m[1] : "";
    }
    const matchScore =
      (state && state.matchScore) ||
      (match.score != null && Number.isFinite(Number(match.score))
        ? Math.round(Number(match.score))
        : "") ||
      (reveal.matchScore != null && Number.isFinite(Number(reveal.matchScore))
        ? Math.round(Number(reveal.matchScore))
        : "") ||
      this.data.matchScore ||
      "";
    const partnerPersonalityTags =
      (state && state.partnerPersonalityTags) ||
      match.partnerPersonalityTags ||
      reveal.partnerPersonalityTags ||
      this.data.partnerPersonalityTags ||
      [];
    const reasonList = []
      .concat(match.aiFitReasons || [])
      .concat(match.fitPoints || [])
      .concat(Array.isArray(match.reasons) ? match.reasons : [])
      .concat(Array.isArray(reveal.reasons) ? reveal.reasons : [])
      .map((r) => String(r || "").trim())
      .filter(Boolean)
      .filter((r, i, arr) => arr.indexOf(r) === i);
    const recommendReason =
      (state && state.recommendReason) ||
      (match.recommendReason && String(match.recommendReason).trim()) ||
      (reveal.recommendReason && String(reveal.recommendReason).trim()) ||
      (reasonList.length ? reasonList.join("\n") : "") ||
      "";
    const meetNoDisplay = meetNo
      ? String(meetNo).replace(/^#/, "").trim() || "待定"
      : "待定";
    return {
      partnerColor,
      partnerBallImage,
      partnerBallStyle,
      partnerName,
      meetNo,
      meetNoDisplay,
      fitPoints: data ? tuesdayMatch.buildFitPoints(data) : this.data.fitPoints,
      recommendReason,
      matchScore,
      partnerPersonalityTags
    };
  },

  applyOrbitState(orbitKey, options) {
    const patch = matchOrbit.buildOrbitPatch(orbitKey, {
      autoEnroll: options.autoEnroll != null ? options.autoEnroll : this.data.autoEnroll,
      enrolled: options.enrolled,
      enrolling: options.enrolling,
      miniCount: options.miniCount
    });
    const extra = {};
    if (orbitKey === "enroll") {
      const devOpen = tuesdayMatch.isDevEnrollOpen();
      extra.orbitPrimaryDisabled = devOpen
        ? this.data.submitting || !this.data.hasPhone
        : !this.data.canEnroll || this.data.submitting || !this.data.hasPhone;
    }
    this.setData({ ...patch, ...extra }, () => {
      this.syncProgressAnim(orbitKey, patch.orbitShowProgress);
      this.scheduleJourneyFlow();
    });
  },

  syncProgressAnim(orbitKey, showProgress) {
    this.stopProgressAnim();
    if (!showProgress || (orbitKey !== "enroll" && orbitKey !== "compute")) return;

    const tick = () => {
      const data = this.data.rawData || {};
      const phase = tuesdayMatch.resolveDisplayPhase(data);
      const weekKey = data.weekKey || "";
      const ratio = tuesdayMatch.computeCycleProgress(weekKey, phase, undefined, data.schedule);
      const pct = Math.round(ratio * 100);
      const ballMode = tuesdayMatch.resolveProgressBallMode(orbitKey, data);
      this.setData({
        orbitProgressPct: pct,
        orbitProgress: pct,
        progressLabel: tuesdayMatch.resolveProgressLabel(orbitKey, data),
        progressStatusText: tuesdayMatch.resolveProgressStatusText(data),
        progressBallMode: ballMode,
        progressBalls: tuesdayMatch.buildProgressBalls(pct, ballMode)
      });
      if (this._journeyFlowCtrl && this._journeyFlowCtrl.setProgress) {
        this._journeyFlowCtrl.setProgress(ratio);
      }
    };

    tick();
    this._progressTimer = setInterval(tick, 30000);
  },

  stopProgressAnim() {
    if (this._progressTimer) {
      clearInterval(this._progressTimer);
      this._progressTimer = null;
    }
  },

  onOrbitPrimary(e) {
    const now = Date.now();
    if (now - (this._lastOrbitPrimaryTap || 0) < 1000) return;
    this._lastOrbitPrimaryTap = now;
    let action = e.currentTarget.dataset.action;
    if (!action && this.data.orbitPrimaryAction) {
      action = this.data.orbitPrimaryAction;
    }
    if (!action && /报名/.test(String(this.data.orbitPrimaryBtn || ""))) {
      action = "enroll";
    }
    if (action === "profile") {
      this.goProfileEdit();
      return;
    }
    if (action === "register") {
      this.goQuickRegister();
      return;
    }
    if (action === "review") {
      wx.showToast({ title: "资料审核通过后即可报名，请耐心等待", icon: "none" });
      return;
    }
    if (action === "enroll") {
      if (this.data.submitting) return;
      // 资料待审核 / 未通过：按钮状态之外的入口也一律拦住
      if (this.data.profileReviewPending || this.data.profileReviewRejected) {
        wx.showToast({
          title: this.data.profileReviewRejected
            ? "资料未通过，请先修改资料"
            : "资料审核通过后即可报名",
          icon: "none"
        });
        return;
      }
      if (this.data.matchDisabled) {
        wx.showToast({
          title: this.data.disabledBtnText || "当前无法报名",
          icon: "none"
        });
        return;
      }
      if (this.data.orbitPrimaryDisabled) {
        wx.showToast({
          title:
            this.data.enrollButtonText ||
            this.data.orbitPrimaryBtn ||
            this.data.orbitStatusText ||
            "当前暂不可报名",
          icon: "none"
        });
        return;
      }
      this.enroll();
      return;
    }
    if (action === "accept") {
      this.acceptConsent();
      return;
    }
    if (this.data.orbitPrimaryBtn) {
      wx.showToast({ title: "请稍后再试", icon: "none" });
    }
  },

  onOrbitSecondary(e) {
    let action = e.currentTarget.dataset.action;
    if (!action && this.data.orbitSecondaryAction) {
      action = this.data.orbitSecondaryAction;
    }
    if (action === "home") {
      this.goHome();
      return;
    }
    if (action === "profile") {
      this.goProfileEdit();
      return;
    }
    if (action === "reject") {
      this.openRejectModal();
    }
  },

  onAutoSwitchChange(e) {
    if (this.data.autoSubmitting) {
      // 请求进行中：把开关拨回当前真实状态，避免 switch 内部自绘状态与 data 不一致
      this.setData({ autoEnroll: this.data.autoEnroll });
      return;
    }
    if (!this.data.canToggleAuto) {
      wx.showToast({ title: "当前无法修改自动参加", icon: "none" });
      this.setData({ autoEnroll: this.data.autoEnroll });
      return;
    }
    if (this.data.profileReviewRejected) {
      wx.showToast({ title: "资料未通过，请先修改资料", icon: "none" });
      this.setData({ autoEnroll: this.data.autoEnroll });
      return;
    }
    if (this.data.profileReviewPending) {
      wx.showToast({ title: "资料审核通过后才能开启自动报名", icon: "none" });
      this.setData({ autoEnroll: this.data.autoEnroll });
      return;
    }
    const next = !!e.detail.value;
    if (next === this.data.autoEnroll) return;
    const previous = this.data.autoEnroll;
    // 先乐观更新，失败时再回滚 —— switch 是受控组件，值不变则不会重绘，
    // 直接依赖 data.autoEnroll 回滚会导致开关视觉上停在错误状态。
    // 用独立的 autoSubmitting 而不是全局 submitting：只禁用开关本身，
    // 不波及报名/取消等其它按钮。
    this.setData({ autoSubmitting: true, autoEnroll: next });
    // 标记本次操作是否已被后端接受：
    // 成功后不能再回滚到 previous，否则「开关弹回原位」= 自动报名功能不可用。
    let committed = false;
    api
      .tuesdayMatchSetAutoEnroll(next, this.data.weeklyMood)
      .then((data) => {
        // 后端有时用 200 + { error } 返回失败（如资格暂停），
        // 之前这里静默吞掉，用户点了开关像「没反应」。
        if (data && data.error) {
          throw Object.assign(new Error(data.error || "操作失败"), { response: data });
        }
        if (data && data.ok) {
          committed = true;
          // 只同步开关相关的数据和缓存，不整页 applyData：
          // 整页重绘会重启动画、重排旅程流程、开关轮询、弹出偏好题弹层，
          // 让「切一个开关」影响到页面其它功能。
          this.syncAutoEnrollState(next, data);
          if (next) {
            this.setData({ orbitEnrollPulse: true });
            setTimeout(() => this.setData({ orbitEnrollPulse: false }), 720);
          }
          // 后端已开启，但会员还没完成三观测评 → 提示去测评（不影响已开启状态）
          if (next && data.needAssessment) {
            this.openAssessmentModal();
            return;
          }
          wx.showToast({ title: next ? "已开启自动报名（下期报名时段生效）" : "已关闭自动报名", icon: "none" });
          return;
        }
        throw Object.assign(new Error("操作失败，请稍后重试"), { response: data || {} });
      })
      .catch((err) => {
        const body = (err && err.response) || {};
        if (memberSession.isPhoneNotRegisteredError(err)) {
          // 后台没有该手机号的会员档案 → 先去补登记
          this.applyPhoneNotRegisteredGate(err.message);
          wx.showToast({ title: "请先完成快速登记", icon: "none" });
          return;
        }
        if (body.needAssessment) {
          this.openAssessmentModal(
            "还没有完成三观测评",
            "完成三观测评问卷后，才能开启自动报名。"
          );
          return;
        }
        if (body.blocked || body.blockedReason) {
          wx.showModal({
            title: "暂时无法开启",
            content: err.message || "当前无法修改自动报名",
            showCancel: false
          });
          return;
        }
        wx.showToast({ title: err.message || "操作失败", icon: "none" });
      })
      .finally(() => {
        // 只有失败时才回滚到旧值；成功后保持新值，
        // 否则会出现「后端已保存、界面开关弹回原位」＝ 自动报名用不了。
        this.setData({
          autoSubmitting: false,
          autoEnroll: committed ? next : previous
        });
      });
  },

  /**
   * 只同步「下期自动报名」开关自己的状态（含原始数据缓存），
   * 不触发整页重绘，避免影响页面其它功能。
   */
  syncAutoEnrollState(next, data) {
    const patch = {
      autoEnroll: next,
      // 环形舞台上的光效只取决于开关本身
      orbitAutoGlow: !!next && (this.data.orbitKey === "enroll" || this.data.orbitKey === "compute"),
      autoEnrollDesc: data && data.manualCancelThisWeek
        ? "下期报名时段自动续报"
        : next
          ? "已开启 · 不影响本期，下期报名时段自动续报"
          : "开启后仅在下期报名时段自动报名"
    };
    const raw = this.data.rawData;
    if (raw) {
      patch.rawData = Object.assign({}, raw, { autoEnroll: next });
    }
    this.setData(patch);
  },

  onUnload() {
    this.stopPoll();
    this.stopProgressAnim();
    this.stopJourneyFlow();
    this.stopMeetingTimer();
    if (this._journeyFlowRetryTimer) clearTimeout(this._journeyFlowRetryTimer);
    if (this._journeyScheduleTimer) clearTimeout(this._journeyScheduleTimer);
    this._journeyFlowStarting = false;
    if (this._trioTimer) clearTimeout(this._trioTimer);
    if (this._fitBubbleTimer) clearTimeout(this._fitBubbleTimer);
    if (this._moodSyncTimer) clearTimeout(this._moodSyncTimer);
    if (this._enrollSuccessTimer) clearTimeout(this._enrollSuccessTimer);
    this._trioPlayed = false;
  },

  onHide() {
    this.stopPoll();
    this.stopProgressAnim();
    this.stopJourneyFlow();
    this.stopMeetingTimer();
    if (this._journeyFlowRetryTimer) clearTimeout(this._journeyFlowRetryTimer);
    if (this._journeyScheduleTimer) clearTimeout(this._journeyScheduleTimer);
    this._journeyFlowStarting = false;
    if (this._fitBubbleTimer) clearTimeout(this._fitBubbleTimer);
  },

  stopPoll() {
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
  },

  startPoll() {
    this.stopPoll();
    this._pollTimer = setInterval(() => {
      this.loadResult({ silent: true });
    }, 20000);
  },

  /* ---------------- 本地测试面板（仅开发环境生效） ---------------- */

  /** 测试面板切了期次时间 → 重新拉数据 */
  onDevRefresh() {
    if (!this.data.devPanelEnabled) return;
    scheduleUtil.clearCache();
    this.loadSchedule();
    this.refresh();
  },

  /** 测试面板切换了账号 → 重新拉数据 */
  onDevSwitchAccount() {
    if (!this.data.devPanelEnabled) return;
    this.refresh();
  },

  refresh() {
    if (this._previewMode) {
      this.showFridayPreview(
        this._previewMode,
        (this.data.rawData && this.data.rawData.phase) || "results"
      );
      return Promise.resolve(null);
    }
    return memberSession
      .resolveMember(api)
      .then((resolved) => {
        const member = resolved && resolved.member;
        const phone =
          (member && member.profile && member.profile.phone) || session.getPhone();
        if (phone) session.savePhone(phone);
        this._availabilityProfile = { phone: session.normalizePhone(phone), gender: member && member.profile && member.profile.gender };
        const reviewPatch = this.buildProfileReviewPatch(member);
        return new Promise((resolve) => {
          this.setData(
            {
              hasPhone: !!session.normalizePhone(phone),
              ...reviewPatch
            },
            () => resolve(this.loadResult())
          );
        });
      })
      .catch(() => {
        const phone = session.getPhone();
        return new Promise((resolve) => {
          this.setData(
            {
              hasPhone: !!session.normalizePhone(phone),
              profileReviewPending: false,
              profileReviewRejected: false,
              profileReviewStatus: "",
              profileReviewMessage: "",
              profileReviewTip: "",
              profileReviewNotice: ""
            },
            () => resolve(this.loadResult())
          );
        });
      })
      .finally(() => {
        if (!this.data.loading) return;
        if (!this.getLoggedInPhone()) {
          this.applyProfileIncompleteGate();
          return;
        }
        this.finishEnrollFormShell({
          loading: false,
          view: "form",
          ...this.buildEnrollOrbitPatch()
        });
      });
  },

  getLoggedInPhone() {
    let phone = session.normalizePhone(session.getPhone());
    if (phone) return phone;
    try {
      const m = memberCache.getMember();
      const profile = m && m.profile;
      phone = session.normalizePhone(
        (profile && (profile.phone || profile.mobile)) ||
          (m && (m.phone || m.mobile || m.phoneNumber || m.tel))
      );
      if (phone) session.savePhone(phone);
    } catch (e) {}
    return phone || "";
  },

  /** 取消次数：仅本地缓存，按北京时间自然日 */
  resolveCancelRemaining(data) {
    const phone = this.getLoggedInPhone();
    const weekKey = (data && data.weekKey) || (this.data.rawData && this.data.rawData.weekKey) || "";
    return cancelQuota.getQuota(phone, weekKey).remaining;
  },

  resolveCancelQuota(data) {
    const phone = this.getLoggedInPhone();
    const weekKey = (data && data.weekKey) || (this.data.rawData && this.data.rawData.weekKey) || "";
    return cancelQuota.getQuota(phone, weekKey);
  },

  /** 跨日解封：清掉页面上昨日的「已超限」态并重算按钮 */
  refreshCancelQuotaOnDayRoll() {
    const today = cancelQuota.getChinaDateKey();
    const prev = this.data.cancelQuotaDayKey;
    if (!cancelQuota.hasDayRolled(prev) && prev) return;
    const raw = this.data.rawData;
    if (!raw || !raw.ok) {
      this.setData({
        cancelQuotaDayKey: today,
        cancelRemainingToday: cancelQuota.DAILY_LIMIT,
        canEnroll: true
      });
      return;
    }
    this.setData({ cancelQuotaDayKey: today });
    this.applyData(raw);
  },

  applyWeeklyMood(data) {
    const phone = this.getLoggedInPhone();
    let text = tuesdayMatchMood.load(phone);
    if (!text && data) {
      text = String(data.savedWeeklyMood || data.weeklyMood || "").slice(0, tuesdayMatchMood.MAX_LEN);
      if (text) tuesdayMatchMood.save(text, phone);
    }
    return { weeklyMood: text, moodCharCount: text.length };
  },

  syncWeeklyMoodPref(text) {
    if (this._moodSyncTimer) clearTimeout(this._moodSyncTimer);
    this._moodSyncTimer = setTimeout(() => {
      if (!this.getLoggedInPhone()) return;
      api.tuesdayMatchSaveWeeklyMood(text).catch(() => {});
    }, 600);
  },

  buildProfileReviewPatch(member, data) {
    const review = tuesdayMatch.resolveProfileReviewFromData(data, (member && member.meta) || {});
    let message = review.reason;
    let tip = "";
    if (review.rejected) {
      message = message || "资料审核未通过，请根据反馈修改后重新提交";
      tip = "修改资料后需重新审核，通过后即可报名";
    } else if (review.pending) {
      message = message || "资料审核通过后才可以报名煤球派对，请耐心等待";
      tip = "审核通过后即可报名煤球派对";
    }
    return {
      profileReviewStatus: review.status || "",
      profileReviewPending: !!review.pending,
      profileReviewRejected: !!review.rejected,
      profileReviewMessage: message,
      profileReviewTip: tip,
      profileReviewNotice: review.rejected
        ? `资料审核未通过${message ? "：" + message : ""}`
        : review.pending
          ? "资料正在审核中，审核通过后专场与活动推荐才会完全开放"
          : ""
    };
  },

  buildEnrollOrbitPatch(options = {}) {
    return matchOrbit.buildOrbitPatch("enroll", {
      autoEnroll: options.autoEnroll != null ? options.autoEnroll : this.data.autoEnroll,
      enrolled: !!options.enrolled,
      miniCount: options.miniCount
    });
  },

  clearProfileGate(patch) {
    patch.profileIncomplete = false;
    patch.profileIncompleteMessage = "";
    patch.profileGateActive = false;
    patch.profileGateBadge = "";
    patch.profileGateTitle = "";
    patch.profileGateMessage = "";
    patch.profileGateLinkText = "";
    patch.profileReviewTip = "";
    patch.profileReviewNotice = "";
    patch.autoEnrollUnderGate = false;
  },

  finishEnrollFormShell(patch, orbitKey) {
    orbitKey = orbitKey || patch.orbitKey || "enroll";
    const showProgress = patch.orbitShowProgress;
    this.setData(patch, () => {
      if (orbitKey === "enroll" || orbitKey === "compute") {
        this.syncProgressAnim(orbitKey, showProgress);
        this.scheduleJourneyFlow();
      }
    });
  },

  applyProfileIncompleteGate(message) {
    const msg = message || "完善手机号和会员资料后即可报名煤球派对";
    const orbitPatch = this.buildEnrollOrbitPatch({ enrolled: false, autoEnroll: false });
    orbitPatch.orbitPrimaryBtn = "去完善资料";
    orbitPatch.orbitPrimaryAction = "profile";
    orbitPatch.orbitPrimaryDisabled = false;
    this.finishEnrollFormShell({
      loading: false,
      view: "form",
      hasPhone: false,
      profileIncomplete: true,
      profileIncompleteMessage: msg,
      profileReviewPending: false,
      profileReviewRejected: false,
      profileReviewStatus: "",
      profileGateActive: true,
      profileGateBadge: "",
      profileGateTitle: "资料未完善",
      profileGateMessage: msg,
      profileGateLinkText: "去完善资料",
      profileReviewTip: "",
      profileReviewNotice: "",
      canEnroll: false,
      canToggleAuto: false,
      formError: "",
      enrollButtonText: "去完善资料",
      enrollHint: "",
      ...orbitPatch
    });
  },

  /**
   * 后台没有该手机号的会员档案（未登记 / 登记失败）。
   * 这时手机号是有的，但 members 表里查不到 → 走快速登记补建档案。
   */
  applyPhoneNotRegisteredGate(message) {
    const msg = message || "该手机号尚未登记会员档案";
    const orbitPatch = this.buildEnrollOrbitPatch({ enrolled: false, autoEnroll: false });
    orbitPatch.orbitPrimaryBtn = "去登记资料";
    orbitPatch.orbitPrimaryAction = "register";
    orbitPatch.orbitPrimaryDisabled = false;
    this.finishEnrollFormShell({
      loading: false,
      view: "form",
      hasPhone: true,
      profileIncomplete: true,
      profileIncompleteMessage: msg,
      profileReviewPending: false,
      profileReviewRejected: false,
      profileReviewStatus: "",
      profileGateActive: true,
      profileGateBadge: "",
      profileGateTitle: "尚未登记",
      profileGateMessage: `${msg}，完成快速登记后即可报名煤球派对`,
      profileGateLinkText: "去登记资料",
      profileReviewTip: "",
      profileReviewNotice: "",
      canEnroll: false,
      canToggleAuto: false,
      formError: "",
      enrollButtonText: "去登记资料",
      enrollHint: "",
      ...orbitPatch
    });
  },

  applyProfileReviewGate(patch, orbitPatch) {
    // 本地预览态不套资料审核门禁，避免盖住落选/成功等假数据页
    if (this._previewMode) return;
    const rejected = !!(patch.profileReviewRejected != null
      ? patch.profileReviewRejected
      : this.data.profileReviewRejected);
    const pending = !!(patch.profileReviewPending != null
      ? patch.profileReviewPending
      : this.data.profileReviewPending);
    if (!pending && !rejected) {
      patch.profileReviewNotice = "";
      patch.profileReviewLockActive = false;
      return;
    }
    const message =
      patch.profileReviewMessage ||
      this.data.profileReviewMessage ||
      (rejected
        ? "资料审核未通过，请根据反馈修改后重新提交"
        : "资料审核通过后才可以报名煤球派对，请耐心等待");
    // 临时放宽报名时段 / 测试模式：不遮挡页面，但报名与自动报名仍按审核状态处理
    if (config.isMatchTimeRelaxed()) {
      // 已经报名 / 已有本期结果：审核状态只做提示，不改动已发生的流程按钮
      if (patch.view === "waiting" || patch.view === "matched") return;
      // 标记「审核锁定」：后面的报名按钮计算不能把它覆盖回「立即报名」
      patch.profileReviewLockActive = true;
      // 落选 / 未报名等结果页：保持原结果卡片，不改成「可报名」样式
      if (patch.view === "missed" || patch.view === "unmatched") {
        patch.canEnroll = false;
        patch.autoEnrollDesc = rejected
          ? "资料未通过，修改并审核通过后可开启自动报名"
          : "资料审核通过后，下期报名时段可自动报名";
        if (!orbitPatch) return;
        orbitPatch.orbitShowEnroll = false;
        orbitPatch.orbitShowAuto = false;
        orbitPatch.orbitWaiting = false;
        orbitPatch.orbitStatusText = rejected
          ? "资料未通过"
          : "资料审核中";
        return;
      }
      patch.canEnroll = false;
      patch.enrollButtonText = rejected ? "资料未通过" : "资料审核中";
      // 待审核 / 未通过：自动报名一律不可用（审核通过后才能开启）
      patch.canToggleAuto = false;
      patch.autoEnrollUnderGate = false;
      patch.profileReviewTip = rejected
        ? "修改资料后需重新审核，通过后即可报名与开启自动报名"
        : "审核通过后即可报名与开启自动报名";
      if (!orbitPatch) return;
      if (patch.canCancel) {
        // 已报名本期：保留取消入口，不替换成审核文案
        orbitPatch.orbitKey = "enroll";
        orbitPatch.orbitPrimaryBtn = "";
        orbitPatch.orbitPrimaryAction = "";
        orbitPatch.orbitShowEnroll = false;
        orbitPatch.orbitShowAuto = false;
        orbitPatch.orbitStatusText = rejected
          ? "资料未通过，请联系主理人"
          : "资料审核中，不影响本期已完成的报名";
        return;
      }
      orbitPatch.orbitKey = "enroll";
      orbitPatch.orbitPrimaryBtn = rejected ? "去修改资料" : "资料审核中";
      orbitPatch.orbitPrimaryAction = rejected ? "profile" : "review";
      orbitPatch.orbitPrimaryDisabled = !rejected;
      orbitPatch.orbitStatusText = rejected
        ? "资料未通过，暂不可报名"
        : "资料审核中，暂不可报名";
      orbitPatch.orbitShowProgress = true;
      orbitPatch.orbitWaiting = false;
      // 待审核 / 未通过：自动报名开关仍展示（说明原因），但不可操作
      orbitPatch.orbitShowAuto = true;
      orbitPatch.orbitShowEnroll = false;
      return;
    }
    patch.profileReviewNotice = "";
    patch.view = "form";
    patch.canEnroll = false;
    patch.enrollButtonText = rejected ? "资料未通过" : "资料审核中";
    // 资料「待审核」时后端仍允许开启自动报名（只提示先完成测评），
    // 因此这里只对「审核未通过」关掉开关；待审核保持可操作。
    patch.canToggleAuto = rejected ? false : patch.canToggleAuto !== false;
    // 资料「待审核」：自动报名开关照常展示（后端允许开启）
    patch.autoEnrollUnderGate = !rejected;
    patch.profileIncomplete = false;
    patch.profileGateActive = true;
    patch.profileGateBadge = rejected ? "未通过" : "审核中";
    patch.profileGateTitle = rejected ? "资料未通过" : "资料待审核";
    patch.profileGateMessage = message;
    patch.profileGateLinkText = rejected ? "去修改资料" : "查看我的资料";
    patch.profileReviewTip = rejected
      ? "修改资料后需重新审核，通过后即可报名"
      : "审核通过后即可报名煤球派对";
    if (!orbitPatch) return;
    orbitPatch.orbitKey = "enroll";
    orbitPatch.orbitPrimaryBtn = patch.profileGateLinkText;
    orbitPatch.orbitPrimaryAction = "profile";
    orbitPatch.orbitPrimaryDisabled = false;
    orbitPatch.orbitStatusText = rejected
      ? "资料未通过，暂不可报名"
      : "资料审核中，暂不可报名";
    orbitPatch.orbitShowProgress = true;
    orbitPatch.orbitWaiting = false;
    // 资料「待审核」：仍展示「下期自动报名」开关（后端允许开启）
    if (!rejected) {
      orbitPatch.orbitShowAuto = true;
    }
  },

  /**
   * 拉取后台自定义周期时间并刷新页面文案。
   * 报名 / 匹配 / 结果公布 / 见面时间全部以后台配置为准。
   */
  loadSchedule() {
    if (this._previewMode) return;
    const weekKey = (this.data.rawData && this.data.rawData.weekKey) || "";
    scheduleUtil.loadSchedule(weekKey).then((data) => {
      if (!data || !data.schedule) return;
      const raw = this.data.rawData;
      if (!raw || !raw.ok) return;
      // 把 schedule 合并进 rawData，让所有基于数据的文案都用后台时间
      this.setData({
        rawData: Object.assign({}, raw, {
          schedule: data.schedule,
          scheduleCustom: !!data.custom
        })
      });
      this.applyData(this.data.rawData);
    });
  },

  applyData(data) {
    if (config.isMatchTimeRelaxed() && data && data.ok) {
      data = Object.assign({}, data, {
        canEnroll: true,
        canManageEnrollment: true,
        testMode: true
      });
    }
    const reviewPatch = this._previewMode
      ? {
          profileReviewStatus: "approved",
          profileReviewPending: false,
          profileReviewRejected: false,
          profileReviewMessage: "",
          profileReviewTip: "",
          profileReviewNotice: ""
        }
      : this.buildProfileReviewPatch(memberCache.getMember(), data);
    const reviewBlocked = this._previewMode
      ? false
      : tuesdayMatch.isProfileReviewBlocked(data) ||
        reviewPatch.profileReviewPending ||
        reviewPatch.profileReviewRejected;
    const state = tuesdayMatch.buildPageState(data);
    const patch = {
      loading: false,
      rawData: data,
      view: state.view,
      weekLabel: state.weekLabel || "",
      formError: "",
      manualCancelThisWeek: !!data.manualCancelThisWeek,
      cancelRemainingToday: this.resolveCancelRemaining(data),
      cancelLimitToday: cancelQuota.DAILY_LIMIT,
      cancelQuotaDayKey: cancelQuota.getChinaDateKey(),
      submitting: false,
      testMode: !!(data.testMode || config.isMatchTimeRelaxed()),
      ...reviewPatch
    };

    if (state.view === "form") {
      Object.assign(patch, {
        enrollHint: config.isMatchTimeRelaxed() ? (state.enrollHint || "") : "",
        canEnroll:
          state.canEnroll !== false &&
          (config.isMatchTimeRelaxed() || data.canEnroll !== false),
        enrollButtonText: state.enrollButtonText || "立即报名",
        autoEnroll: !!data.autoEnroll,
        enrolled: !!data.enrolled,
        matchDisabled: !!state.matchDisabled,
        disabledBtnText: state.enrollButtonText || tuesdayMatch.MATCH_DISABLED_BTN_TEXT,
        canToggleAuto: tuesdayMatch.canToggleAutoEnroll(data),
        canCancel: false,
        // 取消报名后从 waiting 回到 form，必须清掉「已报名」卡片，否则提示残留
        infoCard: null,
        enrolledSeat: null,
        waitingTitle: "",
        waitingSub: "",
        waitingIcon: "",
        orbitEnrollPulse: false,
        progressStatusText: tuesdayMatch.resolveProgressStatusText(data)
      });
      // form 下若仍 enrolled（边界态），也展示入座面板
      if (data.enrolled) {
        patch.enrolledSeat = tuesdayMatch.buildEnrolledSeat(data, state);
      }
    } else if (state.view === "waiting") {
      const displayPhase = tuesdayMatch.resolveDisplayPhase(data);
      const enrolledSeat = tuesdayMatch.buildEnrolledSeat(data, state);
      // 有入座面板时不再叠旧版「已报名」卡片，避免文案重复
      const showWaitingCard =
        !enrolledSeat && (displayPhase !== "enroll" || !data.enrolled);
      Object.assign(patch, {
        waitingTitle: state.title || "",
        waitingSub: state.sub || "",
        waitingIcon: state.icon || "💛",
        canCancel: !!state.canCancel,
        autoEnroll: !!state.autoEnroll,
        enrolled: !!data.enrolled,
        canToggleAuto: !!state.canToggleAuto,
        enrolledSeat,
        infoCard: showWaitingCard
          ? {
              type: "waiting",
              icon: state.icon || "💛",
              title: state.title || "等待本期安排",
              subtitle: state.sub || "",
              scheduleTitle: "",
              scheduleLines: [],
              footer: ""
            }
          : null
      });
    } else if (state.view === "missed" || state.view === "unmatched") {
      Object.assign(patch, {
        infoCard: state.infoCard || null,
        enrolledSeat: null,
        enrolled: !!data.enrolled,
        canEnroll: false,
        canCancel: false,
        enrollButtonText: (state.infoCard && state.infoCard.primaryLabel) || "去完善资料",
        autoEnroll: !!data.autoEnroll,
        canToggleAuto: tuesdayMatch.canToggleAutoEnroll(data),
        waitingTitle: "",
        waitingSub: "",
        waitingIcon: ""
      });
    } else if (state.view === "blocked") {
      Object.assign(patch, {
        blockedMessage: state.message || "",
        blockedMeta: state.blockedMeta || "",
        canCancel: false,
        infoCard: null,
        enrolledSeat: null,
        waitingTitle: "",
        waitingSub: "",
        waitingIcon: ""
      });
    } else if (state.view === "matched") {
      const feedback = state.feedback || {};
      const consentStatus = feedback.consentStatus || "";
      const chrome =
        state.resultChrome ||
        tuesdayMatch.buildMatchedResultChrome(data, feedback);
      Object.assign(patch, {
        matchWeekLabel: state.weekLabel || "",
        pendingBanner: state.pendingBanner || "",
        revealLines: state.revealLines || {},
        partnerRejectBadge: state.partnerRejectBadge || "",
        recommendReason: state.recommendReason || "",
        meetNo: state.meetNo || "",
        meetNoDisplay: state.meetNo
          ? String(state.meetNo).replace(/^#/, "").trim() || "待定"
          : "待定",
        matchScore: state.matchScore || "",
        partnerPersonalityTags: state.partnerPersonalityTags || [],
        consentStatus,
        consentStatusTitle: feedback.title || "",
        consentStatusMessage: feedback.message || "",
        showConsentActions: feedback.step === "consent" && consentStatus === "pending",
        consentRemaining: state.consentRemaining || "",
        resultTitle: chrome.resultTitle || "留座成功",
        seatHint: chrome.seatHint || "",
        phaseNote: chrome.phaseNote || "",
        showCheers: chrome.showCheers !== false,
        confirmedMarkPlay:
          consentStatus === "accepted" ? true : false,
        emojis: state.emojis || this.data.emojis,
        activityEnded: !!(state && state.activityEnded),
        feedbackStep: feedback.step || "",
        feedbackTitle: feedback.title || "",
        feedbackMessage: feedback.message || "",
        // 结果页座位卡在所有阶段都显示（确认 / 到场 / 见面 / 反馈）
        showSeatCard: true,
        canCancel: false,
        enrolledSeat: null,
        infoCard: null,
        waitingTitle: "",
        waitingSub: "",
        waitingIcon: "",
        // 已确认留座 → 可进入线下现场
        showOnsiteEntry: tuesdayOnsite.canEnterOnsite(consentStatus),
        onsiteStatusText: tuesdayOnsite.resolveOnsiteStatusText(consentStatus)
      });
    }

    // 资料待审核 / 未通过：非放宽模式下轨道固定为报名态（页面会被审核覆盖层盖住）；
    // 放宽模式下不拦截流程，按真实状态展示，审核相关的按钮处理交给 applyProfileReviewGate
    const reviewBlockedForFlow = reviewBlocked && !config.isMatchTimeRelaxed();
    const orbitKey = reviewBlockedForFlow
      ? "enroll"
      : matchOrbit.resolveOrbitKey(data, state);
    // 放宽模式下已报名仍正常展示；非放宽模式资料被拦时按未报名处理
    const enrolled = !!(data.enrolled && !(reviewBlocked && !config.isMatchTimeRelaxed()));
    const miniCount =
      orbitKey === "enroll" && data.enrollmentCount
        ? Math.min(12, Math.max(4, Math.floor(data.enrollmentCount / 3)))
        : undefined;
    const displayPhase = tuesdayMatch.resolveDisplayPhase(data);
    const orbitPatch = matchOrbit.buildOrbitPatch(orbitKey, {
      autoEnroll: !!data.autoEnroll,
      enrolled: reviewBlocked && !config.isMatchTimeRelaxed() ? false : enrolled,
      miniCount,
      phase: displayPhase,
      view: state.view,
      headerCopy: tuesdayMatch.phaseHeaderCopy(data)
    });
    if (orbitKey === "result" && patch.consentStatus && patch.consentStatus !== "pending") {
      orbitPatch.orbitPrimaryBtn = "";
      orbitPatch.orbitSecondaryBtn = "";
      orbitPatch.orbitPrimaryAction = "";
      orbitPatch.orbitSecondaryAction = "";
    }
    const loggedInPhone = this.getLoggedInPhone();
    const hasPhoneNow = !!loggedInPhone;
    patch.hasPhone = hasPhoneNow;
    if (this._previewMode) {
      this.clearProfileGate(patch);
      patch.hasPhone = true;
      patch.profileIncomplete = false;
    } else if (!hasPhoneNow && state.view === "form") {
      const msg = "请先完善会员资料并填写手机号";
      patch.formError = "";
      patch.canEnroll = false;
      patch.enrollHint = "";
      patch.enrollButtonText = "去完善资料";
      patch.profileIncomplete = true;
      patch.profileIncompleteMessage = "完善手机号和会员资料后即可报名煤球派对";
      patch.profileGateActive = true;
      patch.profileGateBadge = "";
      patch.profileGateTitle = "资料未完善";
      patch.profileGateMessage = patch.profileIncompleteMessage;
      patch.profileGateLinkText = "去完善资料";
      orbitPatch.orbitPrimaryDisabled = false;
      orbitPatch.orbitPrimaryBtn = "去完善资料";
      orbitPatch.orbitPrimaryAction = "profile";
    } else if (hasPhoneNow && !reviewBlocked) {
      this.clearProfileGate(patch);
    }
    this.applyProfileReviewGate(patch, orbitPatch);
    if (!patch.profileGateActive && !patch.profileReviewLockActive && (state.view === "form" || state.view === "waiting" || state.view === "missed" || state.view === "unmatched")) {
      const cancelRemaining = patch.cancelRemainingToday != null
        ? patch.cancelRemainingToday
        : this.resolveCancelRemaining(data);
      patch.cancelRemainingToday = cancelRemaining;
      // 与页面 hasPhone 一致（含预览态强制 true），避免按钮被误判隐藏
      const actions = tuesdayMatch.resolveEnrollActions(data, state, {
        profileGateActive: false,
        hasPhone: !!patch.hasPhone,
        submitting: false,
        cancelRemainingToday: cancelRemaining
      });
      orbitPatch.orbitPrimaryBtn =
        actions.orbitPrimaryBtn || (actions.showEnrollBtn ? actions.enrollBtnText : "");
      orbitPatch.orbitPrimaryAction =
        actions.orbitPrimaryAction || (actions.showEnrollBtn ? "enroll" : "");
      orbitPatch.orbitPrimaryDisabled =
        actions.orbitPrimaryDisabled != null
          ? !!actions.orbitPrimaryDisabled
          : !!actions.enrollDisabled;
      if (orbitPatch.orbitPrimaryBtn && !orbitPatch.orbitPrimaryAction) {
        orbitPatch.orbitPrimaryAction = "enroll";
      }
      // 显式清空次要按钮，避免残留「返回首页」
      orbitPatch.orbitSecondaryBtn = actions.orbitSecondaryBtn || "";
      orbitPatch.orbitSecondaryAction = actions.orbitSecondaryAction || "";
      if (state.view === "form" && actions.enrollDisabled != null) {
        // 取消次数用尽时禁止再报名；不可被「本周已取消可重报」覆盖
        if (actions.cancelQuotaExhausted) {
          patch.canEnroll = false;
        } else {
          patch.canEnroll = !actions.enrollDisabled && data.canEnroll !== false;
        }
      }
      orbitPatch.orbitWaiting = actions.showWaitingBtn;
      orbitPatch.orbitShowAuto = actions.showAutoSwitch;
      if (actions.orbitStatusText) {
        orbitPatch.orbitStatusText = actions.orbitStatusText;
      }
      // 入座面板已承载确认文案，避免进度区再叠一句「位子已留好」
      if (patch.enrolledSeat) {
        orbitPatch.orbitStatusText = "";
      }
      patch.canCancel = !!actions.canCancel;
      patch.canToggleAuto = actions.canToggleAuto;
      patch.showResultsClosedBtn = !!actions.showResultsClosedBtn;
      patch.resultsClosedBtnText = actions.resultsClosedBtnText || "这轮先旁观 · 下周来汇合";
      patch.orbitWaitingText = actions.orbitWaitingText || "";
      patch.profileLinkText = actions.showProfileLink ? actions.profileLinkText || "" : "";
      patch.profileLinkAction = actions.showProfileLink
        ? actions.profileLinkAction || "profile"
        : "";
      if (state.view === "form") {
        patch.enrollButtonText = actions.enrollBtnText;
        if (actions.cancelQuotaExhausted) {
          patch.disabledBtnText = actions.enrollBtnText;
          patch.matchDisabled = false;
        }
        // 未报名表单态：强制保留主按钮（结果期旁观文案走 showResultsClosedBtn）
        if (!data.enrolled && !patch.showResultsClosedBtn) {
          if (!orbitPatch.orbitPrimaryBtn) {
            orbitPatch.orbitPrimaryBtn =
              actions.enrollBtnText || patch.enrollButtonText || "立即报名";
          }
          if (!orbitPatch.orbitPrimaryAction) {
            orbitPatch.orbitPrimaryAction = "enroll";
          }
        }
      }
      if (state.view === "waiting" && data.enrolled && displayPhase === "enroll") {
        // 已报名：不要留下空的主按钮占位（取消由 canCancel 控制）
        if (orbitPatch.orbitPrimaryBtn && /报名/.test(String(orbitPatch.orbitPrimaryBtn))) {
          orbitPatch.orbitPrimaryBtn = "";
          orbitPatch.orbitPrimaryAction = "";
        }
      }
    } else {
      patch.profileLinkText = "";
      patch.profileLinkAction = "";
    }
    if (state.view !== "matched") {
      patch.feedbackStep = "";
    }
    if (state.view === "matched") {
      orbitPatch.orbitShowAuto = false;
      orbitPatch.orbitShowEnroll = false;
      orbitPatch.orbitWaiting = false;
      orbitPatch.orbitShowProgress = false;
      orbitPatch.orbitStatusText = "";
      // 待确认是否留座时保留确认/取消；已表态后清空
      if (patch.showConsentActions) {
        orbitPatch.orbitPrimaryBtn = "确认";
        orbitPatch.orbitPrimaryAction = "accept";
        orbitPatch.orbitSecondaryBtn = "取消";
        orbitPatch.orbitSecondaryAction = "reject";
        orbitPatch.orbitPrimaryDisabled = false;
      } else {
        orbitPatch.orbitPrimaryBtn = "";
        orbitPatch.orbitSecondaryBtn = "";
        orbitPatch.orbitPrimaryAction = "";
        orbitPatch.orbitSecondaryAction = "";
      }
    }
    // 统一自动报名说明文案
    if (patch.profileReviewPending) {
      // 资料待审核：自动报名不可操作
      patch.autoEnrollDesc = "资料审核通过后可开启自动报名";
    } else if (patch.profileReviewRejected) {
      patch.autoEnrollDesc = "资料未通过，修改并审核通过后可开启";
    } else {
      patch.autoEnrollDesc = patch.manualCancelThisWeek
        ? "下期报名时段自动续报"
        : patch.autoEnroll
          ? "已开启 · 不影响本期，下期报名时段自动续报"
          : "开启后仅在下期报名时段自动报名";
    }
    // clear leftover secondary「返回首页」on outcome pages
    if (state.view === "missed" || state.view === "unmatched") {
      orbitPatch.orbitSecondaryBtn = "";
      orbitPatch.orbitSecondaryAction = "";
      orbitPatch.orbitPrimaryBtn = "";
      orbitPatch.orbitPrimaryAction = "";
    }
    patch.enrollmentFull = !!((data.isFull || data.enrollLimitReached) && !data.enrolled && state.view === "form");
    if (patch.enrollmentFull && !patch.profileGateActive && !patch.profileReviewLockActive) {
      const label = "报名已满";
      orbitPatch.orbitPrimaryBtn = label;
      orbitPatch.orbitPrimaryAction = "enroll";
      orbitPatch.orbitPrimaryDisabled = true;
      patch.canEnroll = false;
      patch.enrollButtonText = label;
      patch.disabledBtnText = label;
    }
    if (state.view === "blocked") {
      Object.assign(patch, orbitPatch);
    } else {
      Object.assign(patch, orbitPatch);
    }

    if (orbitKey === "result") {
      Object.assign(patch, this.applyPartnerVisuals(data));
    }

    if ((state.view === "form" || state.view === "waiting") && !patch.profileGateActive) {
      Object.assign(patch, this.applyWeeklyMood(data));
    }

    patch.showWeeklyMood =
      tuesdayMatch.shouldShowWeeklyMood(data, state) &&
      !patch.profileGateActive &&
      state.view !== "blocked" &&
      state.view !== "matched";

    this.setData(patch, () => {
      if (patch.feedbackStep === "meeting") {
        const meetingAt = tuesdayMatch.resolveMeetingStartedAt(data);
        if (meetingAt) this.startMeetingTimer(meetingAt);
      } else {
        this.stopMeetingTimer();
      }
    });

    if (orbitKey === "result") {
      this.maybePlayTrioAnimation(orbitKey, patch.feedbackStep || this.data.feedbackStep);
      this.stopProgressAnim();
      this.stopJourneyFlow();
    } else if (orbitKey === "enroll" || orbitKey === "compute") {
      if (state.view === "matched") {
        this.stopProgressAnim();
      } else {
        this.syncProgressAnim(orbitKey, patch.orbitShowProgress);
      }
      this.scheduleJourneyFlow();
    } else {
      this.stopProgressAnim();
      this.stopJourneyFlow();
      if (this._fitBubbleTimer) clearTimeout(this._fitBubbleTimer);
      this.setData({ trioPlay: false, fitBubbleShow: false });
    }

    if (patch.enrollmentFull || tuesdayMatch.shouldPoll(data)) this.startPoll();
    else this.stopPoll();

    this.maybeShowMicroGate(data, state);
  },

  extractMicroQuestions(source) {
    const set = (source && source.microQuestionSet) || {};
    const list = Array.isArray(set.questions) ? set.questions : [];
    return list.filter((q) => q && q.questionId && q.text);
  },

  shouldOfferMicroGate(data, state) {
    if (!data || !data.ok || data.enrolled || this.data.profileGateActive) return false;
    if (data.profileCompleteness != null && Number(data.profileCompleteness) < 60) return false;
    // 资料待审核 / 未通过：不能报名，也就没必要先弹偏好题
    if (this.data.profileReviewPending || this.data.profileReviewRejected) return false;
    if (state.view !== "form") return false;
    if (this.data.microSkipChosen || (this.data.pendingMicroAnswers || []).length) return false;
    return true;
  },

  maybeShowMicroGate(data, state) {
    if (!this.shouldOfferMicroGate(data, state)) return;
    if (this._microGateShown) return;

    const showFromPreview = (preview) => {
      if (!preview || !preview.needMicroQuestions) return;
      this._microGateShown = true;
      const questions = this.extractMicroQuestions(preview);
      const message =
        preview.message ||
        data.message ||
        "回答 1~3 道简短偏好题，能帮助系统更精准地为你匹配（不影响测评分与配对算法）";
      this.setData({
        showMicroGateModal: true,
        microGateMessage: message,
        microQuestions: questions.length ? questions : this.data.microQuestions
      });
    };

    if (data.needMicroQuestions) {
      showFromPreview(data);
      return;
    }
    api.getTuesdayMatchMicroQuestions().then(showFromPreview).catch(() => {});
  },

  closeMicroGateModal() {
    this.setData({ showMicroGateModal: false });
  },

  onMicroGateSkip() {
    this.setData({
      showMicroGateModal: false,
      microSkipChosen: true,
      microGateMessage: ""
    });
  },

  onMicroGateAnswer() {
    const questions = this.data.microQuestions || [];
    const openQuestions = (list) => {
      if (!list.length) {
        wx.showToast({ title: "暂无偏好题，可直接报名", icon: "none" });
        this.onMicroGateSkip();
        return;
      }
      this.setData({
        showMicroGateModal: false,
        showMicroQuestionsModal: true,
        microQuestions: list,
        microQuestionIndex: 0,
        microQuestionStep: 1,
        microQuestionTotal: list.length,
        microCurrentQuestion: list[0],
        microSelectedOption: "",
        microDraftAnswers: []
      });
    };
    if (questions.length) {
      openQuestions(questions);
      return;
    }
    api
      .getTuesdayMatchMicroQuestions()
      .then((preview) => {
        openQuestions(this.extractMicroQuestions(preview));
      })
      .catch((err) => {
        wx.showToast({ title: err.message || "加载偏好题失败", icon: "none" });
        this.onMicroGateSkip();
      });
  },

  onMicroOptionSelect(e) {
    const optionId = (e.currentTarget.dataset.option || "").toUpperCase();
    if (!optionId) return;
    this.setData({ microSelectedOption: optionId });
  },

  onMicroQuestionNext() {
    const question = this.data.microCurrentQuestion;
    const optionId = (this.data.microSelectedOption || "").toUpperCase();
    if (!question || !optionId) {
      wx.showToast({ title: "请先选择一个选项", icon: "none" });
      return;
    }
    const draft = (this.data.microDraftAnswers || []).slice();
    draft.push({ questionId: question.questionId, optionId });
    const nextIndex = this.data.microQuestionIndex + 1;
    const questions = this.data.microQuestions || [];
    if (nextIndex >= questions.length) {
      this.finishMicroQuestions(draft);
      return;
    }
    this.setData({
      microDraftAnswers: draft,
      microQuestionIndex: nextIndex,
      microQuestionStep: nextIndex + 1,
      microCurrentQuestion: questions[nextIndex],
      microSelectedOption: ""
    });
  },

  finishMicroQuestions(answers) {
    this.setData({
      showMicroQuestionsModal: false,
      pendingMicroAnswers: answers,
      microSkipChosen: false,
      microSelectedOption: "",
      microDraftAnswers: [],
      microCurrentQuestion: null,
      microQuestionIndex: 0,
      microQuestionStep: 0,
      microQuestionTotal: 0,
      formError: ""
    });
    wx.showToast({ title: "偏好已记录，可继续报名", icon: "none" });
  },

  closeMicroQuestionsModal() {
    this.setData({
      showMicroQuestionsModal: false,
      microSelectedOption: "",
      microDraftAnswers: [],
      microCurrentQuestion: null
    });
  },

  openMicroQuestionsFromEnroll(source) {
    const questions = this.extractMicroQuestions(source);
    if (questions.length) {
      this.setData({
        showMicroQuestionsModal: true,
        microQuestions: questions,
        microQuestionIndex: 0,
        microQuestionStep: 1,
        microQuestionTotal: questions.length,
        microCurrentQuestion: questions[0],
        microSelectedOption: "",
        microDraftAnswers: []
      });
      return;
    }
    api
      .getTuesdayMatchMicroQuestions()
      .then((preview) => {
        const fetched = this.extractMicroQuestions(preview);
        if (!fetched.length) {
          if (this.data.microSkipChosen) return;
          wx.showModal({
            title: "偏好题",
            content: "暂时无法加载偏好题，可选择跳过直接报名",
            confirmText: "跳过",
            cancelText: "重试",
            success: (res) => {
              if (res.confirm) this.onMicroGateSkip();
              else this.openMicroQuestionsFromEnroll(preview);
            }
          });
          return;
        }
        this.openMicroQuestionsFromEnroll(preview);
      })
      .catch((err) => wx.showToast({ title: err.message || "加载失败", icon: "none" }));
  },

  buildEnrollPayload(mood) {
    const payload = { weeklyMood: mood };
    const answers = this.data.pendingMicroAnswers || [];
    if (answers.length) {
      payload.microAnswers = answers;
      return payload;
    }
    // 小程序默认跳过不确定性微题门禁，避免首点报名被静默卡在 needMicroQuestions
    payload.skipMicroQuestions = true;
    return payload;
  },

  handleEnrollNeedMicroQuestions(data) {
    const questions = this.extractMicroQuestions(data);
    // 无可答微题或用户已选择跳过：直接跳过门禁完成报名
    if (!questions.length || this.data.microSkipChosen) {
      this.setData({ microSkipChosen: true });
      return this.retryEnrollWithSkip();
    }
    const microMsg =
      (data && data.message) ||
      "回答简短偏好题后匹配会更精准，也可选择跳过直接报名";
    this.setData({ formError: microMsg, submitting: false });
    wx.showModal({
      title: "补充偏好题",
      content: microMsg,
      confirmText: "去答题",
      cancelText: "跳过报名",
      success: (res) => {
        if (res.confirm) {
          this.openMicroQuestionsFromEnroll(data);
        } else {
          this.onMicroGateSkip();
          this.retryEnrollWithSkip();
        }
      }
    });
  },

  applyGrowthFromResponse(data) {
    coalGrowth.applyFromApiResult(data, {
      identity: {
        memberId: session.getMemberId(),
        phone: this.getLoggedInPhone() || session.getPhone()
      },
      toast: false
    });
  },

  retryEnrollWithSkip() {
    if (this.data.submitting || this.data.enrollmentFull) return Promise.resolve(null);
    const phone = this.getLoggedInPhone();
    const mood = tuesdayMatchMood.save((this.data.weeklyMood || "").trim(), phone);
    this.setData({ submitting: true, formError: "", weeklyMood: mood, moodCharCount: mood.length });
    return api
      .tuesdayMatchEnroll({ weeklyMood: mood, skipMicroQuestions: true })
      .then((data) => {
        if (tuesdayMatch.isEnrollSuccess(data)) {
          this.setData({ orbitEnrollPulse: true });
          setTimeout(() => this.setData({ orbitEnrollPulse: false }), 720);
          this.applyData(data);
          this.applyGrowthFromResponse(data);
          this.showEnrollSuccessFlash(data);
          return data;
        }
        const failMsg =
          (data && (data.error || data.message || data.detail)) || "报名未成功，请重试";
        throw Object.assign(new Error(failMsg), { response: data || {} });
      })
      .catch((err) => {
        const msg = err.message || "报名失败";
        const body = err.response || {};
        if (body.isFull || body.enrollLimitReached) {
          this.setData({ enrollmentFull: true, canEnroll: false, enrollButtonText: "报名已满", orbitPrimaryBtn: "报名已满", orbitPrimaryDisabled: true });
          this.startPoll();
          wx.showToast({ title: "本期报名已满", icon: "none" });
          return null;
        }
        this.setData({ formError: msg });
        wx.showToast({ title: msg, icon: "none" });
        return null;
      })
      .finally(() => this.setData({ submitting: false }));
  },

  async withEnrollmentAvailability(data, phone) {
    if (!data || !data.ok || data.enrolled || data.status !== "not_enrolled") return data;
    const member = memberCache.getMember();
    const profile = member && member.profile;
    const gender = this._availabilityProfile && this._availabilityProfile.phone === phone
      ? this._availabilityProfile.gender
      : profile && session.normalizePhone(profile.phone) === phone && profile.gender;
    if (gender !== "男" && gender !== "女") return data;
    try {
      const response = await api.getTuesdayMatchEnrollmentAvailability(gender);
      if (response && response.ok !== false && (!response.gender || response.gender === gender) &&
          (!response.weekKey || !data.weekKey || response.weekKey === data.weekKey)) {
        if (typeof response.enrollLimitReached === "boolean" && typeof response.canEnroll === "boolean") {
          return {
            ...data,
            isFull: response.enrollLimitReached,
            enrollLimitReached: response.enrollLimitReached,
            canEnroll: response.canEnroll
          };
        }
        let full = response.isFull;
        if (typeof full !== "boolean") full = response.enrollLimitReached;
        if (typeof full !== "boolean" && typeof response.available === "boolean") full = !response.available;
        if (typeof full !== "boolean" && Number.isInteger(response.limit) && Number.isInteger(response.current)) {
          full = response.limit > 0 && response.current >= response.limit;
        }
        if (typeof full === "boolean") return { ...data, isFull: full, enrollLimitReached: full };
      }
    } catch (_) {}
    return data;
  },

  loadResult(options) {
    options = options || {};
    const phone = this.getLoggedInPhone();
    if (!phone) {
      if (!options.silent) {
        this.applyProfileIncompleteGate("请先完善会员资料并填写手机号");
      }
      return Promise.resolve(null);
    }
    this.setData({ hasPhone: true, profileIncomplete: false });
    if (!options.silent) this.setData({ loading: true });
    return api
      .getTuesdayMatchResult(phone)
      .then((data) => this.withEnrollmentAvailability(data, phone))
      .then((data) => {
        if (this.getLoggedInPhone() !== phone) return null;
        if (data && data.ok) {
          this.applyData(data);
          this.applyGrowthFromResponse(data);
        } else if (!options.silent) {
          this.finishEnrollFormShell({
            loading: false,
            view: "form",
            formError: (data && data.error) || "加载失败",
            ...this.buildEnrollOrbitPatch()
          });
        }
        return data;
      })
      .catch((err) => {
        if (!options.silent) {
          const msg = err.message || "加载失败";
          if (memberSession.isPhoneNotRegisteredError(err)) {
            // 后台没有该手机号的会员档案 → 引导去快速登记，而不是一直报「未找到手机号」
            this.applyPhoneNotRegisteredGate(msg);
          } else if (!this.getLoggedInPhone()) {
            this.applyProfileIncompleteGate(msg);
          } else {
            this.finishEnrollFormShell({
              loading: false,
              view: "form",
              formError: msg,
              ...this.buildEnrollOrbitPatch()
            });
          }
        }
        return null;
      });
  },

  onPhoneInput(e) {
    /* 已废弃：手机号由登录账号自动同步 */
  },

  onMoodInput(e) {
    const phone = this.getLoggedInPhone();
    const val = tuesdayMatchMood.save((e.detail && e.detail.value) || "", phone);
    this.setData({ weeklyMood: val, moodCharCount: val.length });
    this.syncWeeklyMoodPref(val);
  },

  enroll() {
    if (this.data.submitting || this._enrollInFlight) return;
    const completeness = this.data.rawData && this.data.rawData.profileCompleteness;
    if (completeness != null && Number(completeness) < 60) {
      wx.showToast({ title: "资料完整度达到60%才能报名，请先完善资料", icon: "none" });
      return;
    }
    if (this.data.enrollmentFull) {
      wx.showToast({ title: "本期报名已满", icon: "none" });
      return;
    }
    if (this.data.profileReviewPending || this.data.profileReviewRejected) {
      wx.showToast({
        title: this.data.profileReviewRejected
          ? "资料未通过，请先修改资料"
          : "资料审核通过后即可报名",
        icon: "none"
      });
      return;
    }
    const phone = this.getLoggedInPhone();
    if (!/^1\d{10}$/.test(phone)) {
      this.setData({
        formError: "请先完善会员资料",
        canEnroll: false
      });
      wx.showToast({ title: "请先完善会员资料并登录", icon: "none" });
      return;
    }
    const quota = cancelQuota.getQuota(
      phone,
      (this.data.rawData && this.data.rawData.weekKey) || ""
    );
    if (cancelQuota.isExhausted(quota)) {
      const tip = cancelQuota.LIMIT_EXCEEDED_BTN_TEXT;
      this.setData({
        canEnroll: false,
        cancelRemainingToday: 0,
        enrollButtonText: tip,
        orbitPrimaryBtn: tip,
        orbitPrimaryDisabled: true,
        orbitStatusText: tip
      });
      wx.showToast({ title: tip, icon: "none" });
      return;
    }
    if (!config.isMatchTimeRelaxed() && !this.data.canEnroll) {
      wx.showToast({
        title: this.data.orbitStatusText || this.data.enrollButtonText || "当前不在报名时段",
        icon: "none"
      });
      return;
    }

    const mood = tuesdayMatchMood.save((this.data.weeklyMood || "").trim(), phone);
    this._enrollInFlight = true;
    this.setData({ submitting: true, formError: "", weeklyMood: mood, moodCharCount: mood.length });
    wx.showLoading({ title: "报名中…", mask: true });

    const payload = Object.assign(this.buildEnrollPayload(mood), { phone });
    api
      .tuesdayMatchEnroll(payload)
      .then((data) => {
        if (tuesdayMatch.isEnrollSuccess(data)) {
          this.setData({ orbitEnrollPulse: true });
          setTimeout(() => this.setData({ orbitEnrollPulse: false }), 720);
          this.applyData(data);
          this.applyGrowthFromResponse(data);
          this.showEnrollSuccessFlash(data);
          return;
        }
        if (data && data.needMicroQuestions) {
          // 首报被微题门禁拦截时自动跳过再报，避免「点了没反应」
          this.setData({ microSkipChosen: true, submitting: false });
          return this.retryEnrollWithSkip();
        }
        const failMsg =
          (data && (data.error || data.message || data.detail)) || "报名未成功，请重试";
        throw Object.assign(new Error(failMsg), { response: data || {} });
      })
      .catch((err) => {
        const msg = err.message || "报名失败";
        const body = err.response || {};
        if (body.isFull || body.enrollLimitReached || /报名已满/.test(msg)) {
          this.setData({ enrollmentFull: true, canEnroll: false, enrollButtonText: "报名已满", orbitPrimaryBtn: "报名已满", orbitPrimaryDisabled: true });
          this.startPoll();
          wx.showToast({ title: "本期报名已满", icon: "none" });
          if (!body.enrollLimitReached) this.loadResult({ silent: true });
          return;
        }
        if (body.needMicroQuestions) {
          this.setData({ microSkipChosen: true, submitting: false });
          this.retryEnrollWithSkip();
          return;
        }
        if (body.needAssessment) {
          this.openAssessmentModal(
            "报名前还差一份测评",
            "完成三观测评问卷后才能报名煤球派对，大约 12 分钟。"
          );
        } else if (
          body.profileReviewPending ||
          body.profileReviewRejected ||
          body.profileReviewStatus === "pending" ||
          body.profileReviewStatus === "rejected" ||
          String(body.blockedReason || "").startsWith("profile_review_")
        ) {
          const reviewPatch = this.buildProfileReviewPatch(memberCache.getMember(), body);
          this.setData(
            {
              formError: msg,
              canEnroll: false,
              ...reviewPatch
            },
            () => {
              const orbitPatch = this.buildEnrollOrbitPatch();
              const patch = {
                loading: false,
                view: "form",
                formError: msg,
                ...reviewPatch
              };
              this.applyProfileReviewGate(patch, orbitPatch);
              this.finishEnrollFormShell(Object.assign(patch, orbitPatch));
            }
          );
          wx.showToast({ title: msg, icon: "none" });
        } else if (body.profileIncomplete) {
          this.setData({ formError: msg, rawData: { ...(this.data.rawData || {}), profileCompleteness: body.profileCompleteness } });
          wx.showToast({ title: msg, icon: "none" });
        } else if (body.pendingDateFeedback) {
          this.setData({ formError: msg });
          this.loadResult();
          wx.showToast({ title: msg, icon: "none" });
        } else if (body.moodViolation) {
          this.setData({ formError: msg });
          wx.showToast({ title: msg, icon: "none" });
        } else if (body.notFound) {
          this.setData({ formError: msg || "未找到会员资料，请先完成资料登记" });
          wx.showToast({ title: "请先完成会员资料登记", icon: "none" });
        } else {
          this.setData({ formError: msg });
          wx.showToast({ title: msg.length > 40 ? "报名失败，请稍后重试" : msg, icon: "none" });
        }
        if (body.blocked) this.loadResult();
      })
      .finally(() => {
        try {
          wx.hideLoading();
        } catch (e) {}
        this._enrollInFlight = false;
        this.setData({ submitting: false });
      });
  },

  showEnrollSuccessFlash(data) {
    if (this._enrollSuccessTimer) {
      clearTimeout(this._enrollSuccessTimer);
      this._enrollSuccessTimer = null;
    }
    // 结果公布时刻 = 后台配置的「意向确认」窗口起点
    const revealSub = tuesdayMatch.formatResultsRevealLabel(data);
    this.setData({
      showEnrollSuccessFlash: true,
      enrollSuccessTitle: "位子已留好",
      enrollSuccessSub: revealSub
    });
    this._enrollSuccessTimer = setTimeout(() => {
      this.setData({ showEnrollSuccessFlash: false });
      this._enrollSuccessTimer = null;
    }, 1680);
  },

  openMatchRulesModal() {
    if (this._enrollSuccessTimer) {
      clearTimeout(this._enrollSuccessTimer);
      this._enrollSuccessTimer = null;
    }
    this.setData({
      showEnrollSuccessFlash: false,
      showMatchRulesModal: true,
      matchRuleLines: tuesdayMatch.getMatchRuleLines()
    });
  },

  closeMatchRulesModal() {
    this.setData({ showMatchRulesModal: false });
  },

  /** 测评提示弹框：只有未完成测评时才弹 */
  openAssessmentModal(title, text) {
    this.setData({
      showAssessmentModal: true,
      assessmentModalTitle: title || "还差一份三观测评",
      assessmentModalText:
        text ||
        "自动报名已开启。补齐三观测评问卷后，下期报名时段才会自动续报；本期仍可手动报名。"
    });
  },

  closeAssessmentModal() {
    this.setData({ showAssessmentModal: false });
  },

  goQuizFromAssessment() {
    this.setData({ showAssessmentModal: false });
    wx.navigateTo({ url: "/pages/quiz/quiz" });
  },

  closeCancelConfirmModal() {
    if (this.data.submitting) return;
    this.setData({ showCancelConfirmModal: false });
  },

  confirmCancelEnrollment() {
    if (this.data.submitting || this._cancelSubmitting) return;
    this._cancelSubmitting = true;
    const phone = this.getLoggedInPhone();
    const weekKey =
      (this.data.rawData && this.data.rawData.weekKey) || this.data.weekLabel || "";
    const before = cancelQuota.getQuota(phone, weekKey);
    if (before.remaining <= 0) {
      this._cancelSubmitting = false;
      this.setData({
        showCancelConfirmModal: false,
        canCancel: false,
        cancelRemainingToday: 0,
        cancelConfirmRemaining: 0
      });
      wx.showToast({ title: "今日取消次数已用完", icon: "none" });
      return;
    }
    this.setData({
      showCancelConfirmModal: false,
      submitting: true,
      formError: "",
      orbitEnrollPulse: false
    });
    try {
      wx.hideToast();
    } catch (e) {}
    api
      .tuesdayMatchCancelEnrollment()
      .then((data) => {
        if (data && data.ok) {
          const quota = cancelQuota.recordCancel(phone, data.weekKey || weekKey);
          this.applyData(data);
          const exhausted = cancelQuota.isExhausted(quota);
          const tip = cancelQuota.LIMIT_EXCEEDED_BTN_TEXT;
          this.setData(
            exhausted
              ? {
                  cancelRemainingToday: 0,
                  cancelConfirmRemaining: 0,
                  cancelLimitToday: quota.limit,
                  canCancel: false,
                  canEnroll: false,
                  enrollButtonText: tip,
                  orbitPrimaryBtn: tip,
                  orbitPrimaryAction: "enroll",
                  orbitPrimaryDisabled: true,
                  orbitStatusText: tip
                }
              : {
                  cancelRemainingToday: quota.remaining,
                  cancelConfirmRemaining: quota.remaining,
                  cancelLimitToday: quota.limit,
                  canCancel: false
                }
          );
          wx.showToast({
            title: exhausted ? "已取消，今日不可再报名" : "已取消",
            icon: "none"
          });
          return;
        }
        throw new Error((data && data.error) || "取消失败");
      })
      .catch((err) => {
        const msg = err.message || "操作失败";
        this.setData({ formError: msg });
        wx.showToast({ title: msg, icon: "none" });
      })
      .finally(() => {
        this._cancelSubmitting = false;
        this.setData({ submitting: false });
      });
  },

  cancelEnrollment() {
    if (this.data.submitting || this._cancelSubmitting) return;
    const phone = this.getLoggedInPhone();
    const weekKey = (this.data.rawData && this.data.rawData.weekKey) || "";
    const quota = cancelQuota.getQuota(phone, weekKey);
    if (quota.remaining <= 0) {
      this.setData({
        canCancel: false,
        cancelRemainingToday: 0,
        cancelConfirmRemaining: 0
      });
      wx.showToast({ title: "今日取消次数已用完", icon: "none" });
      return;
    }
    this.setData({
      showCancelConfirmModal: true,
      cancelConfirmRemaining: quota.remaining,
      cancelRemainingToday: quota.remaining
    });
  },

  toggleAutoEnroll() {
    this.onAutoSwitchChange({ detail: { value: !this.data.autoEnroll } });
  },

  acceptConsent() {
    this.submitConsent("accept");
  },

  openRejectModal() {
    this.setData({ showRejectModal: true });
  },

  closeRejectModal() {
    this.setData({ showRejectModal: false });
  },

  rejectConsent(e) {
    const rejectType = e.currentTarget.dataset.type || "busy";
    this.setData({ showRejectModal: false });
    this.submitConsent("reject", { rejectType });
  },

  submitConsent(decision, extra) {
    if (this.data.submitting) return;
    const raw = this.data.rawData || {};
    this.setData({ submitting: true });
    api
      .tuesdayMatchConsent({
        weekKey: raw.weekKey,
        decision,
        rejectType: (extra && extra.rejectType) || ""
      })
      .then((data) => {
        if (data && data.ok) {
          this.applyData(data);
          if (decision === "accept") {
            this.playConfirmCelebrate();
            wx.showToast({ title: "座位已锁定", icon: "none" });
          } else {
            wx.showToast({ title: "已取消", icon: "none" });
          }
        }
      })
      .catch((err) => wx.showToast({ title: err.message || "提交失败", icon: "none" }))
      .finally(() => this.setData({ submitting: false }));
  },

  /* ---------- 线下现场：跳转到独立页面 ---------- */

  /**
   * 进入现场：跳转到线下现场页（独立页面）
   * 现场内容（常驻座位号 / 落座换座 / 关键词 / 解读 / 揭晓）都在 onsite 页内完成。
   */
  enterOnsite() {
    const raw = this.data.rawData || {};
    const weekKey = raw.weekKey || this.data.weekKey || "";
    const url =
      "/packageFriday/pages/onsite/onsite" +
      (weekKey ? "?weekKey=" + encodeURIComponent(weekKey) : "");
    wx.navigateTo({ url });
  },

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

  submitDateFeedback() {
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
          this.applyData(data);
          this.setData({
            showThankYouModal: true,
            thankYouTitle: "感谢你的真诚反馈",
            thankYouMessage:
              "你的感受会被认真记录，帮助我们为你匹配更合拍的人。每一次真实反馈，都会让下一次推荐更懂你。"
          });
        }
      })
      .catch((err) => wx.showToast({ title: err.message || "提交失败", icon: "none" }))
      .finally(() => this.setData({ submitting: false }));
  },

  getMeetingDurationMs() {
    return config.getMeetingDurationMs();
  },

  computeMeetingRemaining(meetingStartedAt) {
    if (!meetingStartedAt) return 0;
    const end = new Date(meetingStartedAt).getTime() + this.getMeetingDurationMs();
    return Math.max(0, Math.ceil((end - Date.now()) / 1000));
  },

  formatMeetingTimer(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  },

  startMeetingTimer(meetingStartedAt) {
    this.stopMeetingTimer();
    if (!meetingStartedAt) return;
    const tick = () => {
      const remaining = this.computeMeetingRemaining(meetingStartedAt);
      if (remaining <= 0) {
        this.stopMeetingTimer();
        this.setData({
          meetingRemainingSec: 0,
          meetingTimerLabel: "00:00",
          feedbackMessage: "见面计时已结束，活动结束后可填写派对反馈"
        });
        return;
      }
      this.setData({
        meetingRemainingSec: remaining,
        meetingTimerLabel: this.formatMeetingTimer(remaining)
      });
    };
    tick();
    this._meetingTimer = setInterval(tick, 1000);
  },

  stopMeetingTimer() {
    if (this._meetingTimer) {
      clearInterval(this._meetingTimer);
      this._meetingTimer = null;
    }
  },

  /**
   * 确认到场。
   *
   * ⚠️ 2026-12-08：留座已确认页已删除「到场 / 未到场」按钮，
   *   到场状态改由「线下现场」页的落座动作表达。
   *   这里保留为后端接口的兜底入口（其它入口仍可能调用），前端不再绑定按钮。
   */
  confirmArrival() {
    if (this.data.submitting) return;
    const raw = this.data.rawData || {};
    this.setData({ submitting: true });
    api
      .tuesdayMatchArrival({ weekKey: raw.weekKey, arrival: "confirmed" })
      .then((data) => {
        if (data && data.ok) {
          this.applyData(data);
          wx.showToast({ title: "已确认到场", icon: "success" });
        }
      })
      .catch((err) => wx.showToast({ title: err.message || "提交失败", icon: "none" }))
      .finally(() => this.setData({ submitting: false }));
  },

  openNoShowModal() {
    this.setData({ showNoShowModal: true });
  },

  closeNoShowModal() {
    this.setData({ showNoShowModal: false });
  },

  submitNoShow() {
    if (this.data.submitting) return;
    const raw = this.data.rawData || {};
    this.setData({ submitting: true, showNoShowModal: false });
    api
      .tuesdayMatchArrival({ weekKey: raw.weekKey, arrival: "no_show" })
      .then((data) => {
        if (data && data.ok) {
          wx.showToast({ title: "已记录", icon: "none" });
          wx.switchTab({ url: "/pages/home/home" });
        }
      })
      .catch((err) => wx.showToast({ title: err.message || "提交失败", icon: "none" }))
      .finally(() => this.setData({ submitting: false }));
  },

  closeThankYouModal() {
    this.setData({ showThankYouModal: false });
  },

  goProfileEdit() {
    wx.navigateTo({ url: "/pages/profile-edit/profile-edit" });
  },

  /**
   * 手机号已有但后台查不到会员档案 → 走「我的」页的快速登记弹框补建档案。
   * 预置 pending 登记信息，让弹框直接停在「快速登记」这一步。
   */
  goQuickRegister() {
    const phone = this.getLoggedInPhone();
    try {
      require("../../../utils/auth-pending").save({ phone });
      wx.setStorageSync("coal_force_auth_sheet", "1");
    } catch (e) {}
    wx.switchTab({
      url: "/pages/profile/profile",
      success: () => {
        wx.showToast({ title: "请完成快速登记后再报名", icon: "none" });
      }
    });
  },

  goHome() {
    wx.switchTab({ url: "/pages/home/home" });
  },

  goMatches() {
    wx.navigateTo({ url: "/pages/matches/matches" });
  }
});
