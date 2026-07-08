const api = require("../../utils/api");
const theme = require("../../utils/theme");
const nav = require("../../utils/nav");
const session = require("../../utils/session");
const memberSession = require("../../utils/member-session");
const tuesdayMatch = require("../../utils/tuesday-match");
const matchOrbit = require("../../utils/match-orbit");
const journeyFlow = require("../../utils/match-journey-flow");
const journeyPathDev = require("../../utils/journey-path-dev");
const { copyTextToClipboard } = require("../../utils/social-activity");
const assets = require("../../utils/assets");
const device = require("../../utils/device");
const tuesdayMatchMood = require("../../utils/tuesday-match-mood");
const config = require("../../utils/config");

const SCORE_DIMS = [
  { key: "scoreAppearance", label: "外形气质" },
  { key: "scoreCommunication", label: "沟通相处" },
  { key: "scoreValues", label: "三观契合" }
];

Page({
  data: {
    pageStyle: theme.toPageStyle(theme.DEFAULT_COLOR),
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
    canToggleAuto: false,
    manualCancelThisWeek: false,
    blockedMessage: "",
    blockedMeta: "",
    matchWeekLabel: "",
    pendingBanner: "",
    revealLines: {},
    partnerRejectBadge: "",
    feedbackStep: "",
    feedbackTitle: "",
    feedbackMessage: "",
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
    orbitMiniBalls: [],
    orbitHearts: [],
    orbitEnrollPulse: false,
    orbitAutoGlow: false,
    coalBallImage: "",
    partnerBallImage: "/assets/coal-avatar-01.jpg",
    partnerColor: "#00F5D4",
    partnerBallStyle: "",
    partnerName: "",
    fitPoints: [],
    recommendReason: "",
    consentStatus: "",
    consentStatusTitle: "",
    consentStatusMessage: "",
    consentRemaining: "",
    showConsentActions: false,
    orbitMiniCloud: false,
    customColor: theme.DEFAULT_COLOR,
    moodCharCount: 0,
    matchTrioLeft: assets.MATCH_TRIO_LEFT,
    matchTrioHeart: assets.MATCH_TRIO_HEART,
    matchTrioRight: assets.MATCH_TRIO_RIGHT,
    matchJourneyImage: assets.MATCH_JOURNEY,
    trioPlay: false,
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
    profileReviewMessage: "",
    profileIncomplete: false,
    profileIncompleteMessage: "",
    profileGateActive: false,
    profileGateBadge: "",
    profileGateTitle: "",
    profileGateMessage: "",
    profileGateLinkText: "",
    showWeeklyMood: false,
    orbitWaitingText: "煤球崽核对同频名单···",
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
    infoCard: null
  },

  onLoad() {
    nav.syncNavBar(this);
    const color = theme.getThemeColor();
    const journeyPathDevMode = config.isJourneyPathDevMode();
    this.setData({
      loading: true,
      formError: "",
      coalBallImage: theme.getCoalBallImage(color),
      customColor: color,
      pageStyle: theme.toPageStyle(color),
      journeyPathDevMode
    });
    if (journeyPathDevMode) {
      this._journeyPaths = journeyPathDev.loadDraft(journeyFlow.PATHS);
      this.syncJourneyPathDevUI();
    }
    this.refresh();
  },

  onShow() {
    const color = theme.syncPageTheme(this);
    this.setData({
      coalBallImage: theme.getCoalBallImage(color),
      customColor: color
    });
    nav.syncNavBar(this);
    const key = this.data.orbitKey;
    if ((key === "enroll" || key === "compute") && this.data.orbitShowProgress) {
      this.syncProgressAnim(key, true);
    }
    this.scheduleJourneyFlow();
    const phone = this.getLoggedInPhone();
    if (phone) {
      const moodPatch = this.applyWeeklyMood(this.data.rawData);
      if (moodPatch.weeklyMood !== this.data.weeklyMood) {
        this.setData(moodPatch);
      }
    }
    memberSession
      .resolveMember(api)
      .then((resolved) => {
        const reviewPatch = this.buildProfileReviewPatch(resolved && resolved.member);
        if (reviewPatch.profileReviewPending === this.data.profileReviewPending) return;
        this.setData(reviewPatch, () => {
          if (this.data.rawData) {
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

  onJourneyImageError() {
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
    const TRIO_ANIM_MS = 1150;
    const BUBBLE_DELAY_MS = Math.round(TRIO_ANIM_MS * 0.86);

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

  maybePlayTrioAnimation(orbitKey, feedbackStep) {
    const showTrio =
      orbitKey === "result" &&
      (feedbackStep === "consent" || matchOrbit.ORBIT_STATES.result.dualBall);
    if (!showTrio || this._trioPlayed) return;
    this._trioPlayed = true;
    this.playTrioAnimation();
  },

  applyPartnerVisuals(data) {
    const fallback = "#00F5D4";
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
    let partnerName = match.name || "";
    if (!partnerName && tpl && tpl.objectLine) {
      const m = String(tpl.objectLine).match(/【([^】]+)】/);
      partnerName = m ? m[1] : "";
    }
    const state = data ? tuesdayMatch.buildPageState(data) : null;
    return {
      partnerColor,
      partnerBallImage,
      partnerBallStyle,
      partnerName,
      fitPoints: data ? tuesdayMatch.buildFitPoints(data) : this.data.fitPoints,
      recommendReason:
        (state && state.recommendReason) ||
        reveal.recommendReason ||
        this.data.recommendReason ||
        ""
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
      const ratio = tuesdayMatch.computeCycleProgress(weekKey, phase);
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
    const action = e.currentTarget.dataset.action;
    if (action === "profile") {
      this.goProfileEdit();
      return;
    }
    if (action === "enroll") {
      if (this.data.matchDisabled || this.data.orbitPrimaryDisabled || this.data.submitting) return;
      this.enroll();
      return;
    }
    if (action === "accept") {
      this.acceptConsent();
    }
  },

  onOrbitSecondary(e) {
    const action = e.currentTarget.dataset.action;
    if (action === "reject") {
      this.openRejectModal();
    }
  },

  onAutoSwitchChange(e) {
    if (this.data.submitting) return;
    if (!this.data.canToggleAuto) {
      wx.showToast({ title: "当前无法修改自动参加", icon: "none" });
      this.setData({ autoEnroll: this.data.autoEnroll });
      return;
    }
    const next = !!e.detail.value;
    if (next === this.data.autoEnroll) return;
    this.setData({ submitting: true });
    api
      .tuesdayMatchSetAutoEnroll(next, this.data.weeklyMood)
      .then((data) => {
        if (data && data.ok) {
          this.applyData(data);
          if (next) {
            this.setData({ orbitEnrollPulse: true });
            setTimeout(() => this.setData({ orbitEnrollPulse: false }), 720);
          }
          wx.showToast({ title: next ? "已开启自动报名（下期报名时段生效）" : "已关闭自动报名", icon: "none" });
        }
      })
      .catch((err) => wx.showToast({ title: err.message || "操作失败", icon: "none" }))
      .finally(() => this.setData({ submitting: false }));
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

  refresh() {
    return memberSession
      .resolveMember(api)
      .then((resolved) => {
        const member = resolved && resolved.member;
        const phone =
          (member && member.profile && member.profile.phone) || session.getPhone();
        if (phone) session.savePhone(phone);
        this.setData({
          hasPhone: !!session.normalizePhone(phone),
          ...this.buildProfileReviewPatch(member)
        });
        return this.loadResult();
      })
      .catch(() => {
        const phone = session.getPhone();
        this.setData({
          hasPhone: !!session.normalizePhone(phone),
          profileReviewPending: false,
          profileReviewMessage: ""
        });
        return this.loadResult();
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
    return session.normalizePhone(session.getPhone());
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

  buildProfileReviewPatch(member) {
    const meta = (member && member.meta) || {};
    const pending = meta.profileReviewStatus === "pending";
    return {
      profileReviewPending: pending,
      profileReviewMessage:
        meta.profileReviewReason || "资料审核通过后才可以报名周二匹配，请耐心等待"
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
    const msg = message || "完善手机号和会员资料后即可报名周二匹配";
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
      profileGateActive: true,
      profileGateBadge: "",
      profileGateTitle: "资料未完善",
      profileGateMessage: msg,
      profileGateLinkText: "",
      canEnroll: false,
      canToggleAuto: false,
      formError: "",
      enrollButtonText: "去完善资料",
      enrollHint: "",
      ...orbitPatch
    });
  },

  applyProfileReviewGate(patch, orbitPatch) {
    if (config.TUESDAY_MATCH_TEST_MODE) return;
    if (!this.data.profileReviewPending) return;
    patch.view = "form";
    patch.canEnroll = false;
    patch.enrollButtonText = "资料审核中";
    patch.canToggleAuto = false;
    patch.profileIncomplete = false;
    patch.profileGateActive = true;
    patch.profileGateBadge = "审核中";
    patch.profileGateTitle = "资料待审核";
    patch.profileGateMessage = this.data.profileReviewMessage;
    patch.profileGateLinkText = "查看我的资料";
    if (!orbitPatch) return;
    orbitPatch.orbitKey = "enroll";
    orbitPatch.orbitPrimaryBtn = "查看我的资料";
    orbitPatch.orbitPrimaryAction = "profile";
    orbitPatch.orbitPrimaryDisabled = false;
    orbitPatch.orbitStatusText = "资料审核中，暂不可报名";
    orbitPatch.orbitShowProgress = true;
    orbitPatch.orbitWaiting = false;
  },

  applyData(data) {
    if (config.TUESDAY_MATCH_TEST_MODE && data && data.ok) {
      data = Object.assign({}, data, {
        canEnroll: true,
        canManageEnrollment: true,
        testMode: true
      });
    }
    const state = tuesdayMatch.buildPageState(data);
    const patch = {
      loading: false,
      rawData: data,
      view: state.view,
      weekLabel: state.weekLabel || "",
      formError: "",
      manualCancelThisWeek: !!data.manualCancelThisWeek,
      submitting: false,
      testMode: !!(data.testMode || config.TUESDAY_MATCH_TEST_MODE)
    };

    if (state.view === "form") {
      Object.assign(patch, {
        enrollHint: "",
        canEnroll: state.canEnroll !== false,
        enrollButtonText: state.enrollButtonText || "立即报名",
        autoEnroll: !!data.autoEnroll,
        enrolled: !!data.enrolled,
        matchDisabled: !!state.matchDisabled,
        disabledBtnText: state.enrollButtonText || tuesdayMatch.MATCH_DISABLED_BTN_TEXT,
        canToggleAuto: tuesdayMatch.canToggleAutoEnroll(data),
        canCancel: false
      });
    } else if (state.view === "waiting") {
      Object.assign(patch, {
        waitingTitle: state.title || "",
        waitingSub: state.sub || "",
        waitingIcon: state.icon || "💛",
        canCancel: !!state.canCancel,
        autoEnroll: !!state.autoEnroll,
        enrolled: !!data.enrolled,
        canToggleAuto: !!state.canToggleAuto,
        infoCard: {
          type: "waiting",
          icon: state.icon || "💛",
          title: state.title || "等待本期配对",
          subtitle: state.sub || "",
          scheduleTitle: "",
          scheduleLines: [],
          footer: ""
        }
      });
    } else if (state.view === "missed" || state.view === "unmatched") {
      Object.assign(patch, {
        infoCard: state.infoCard || null,
        enrolled: !!data.enrolled,
        canEnroll: false,
        canCancel: false,
        enrollButtonText: (state.infoCard && state.infoCard.primaryLabel) || "去完善资料",
        autoEnroll: !!data.autoEnroll,
        canToggleAuto: tuesdayMatch.canToggleAutoEnroll(data)
      });
    } else if (state.view === "blocked") {
      Object.assign(patch, {
        blockedMessage: state.message || "",
        blockedMeta: state.blockedMeta || "",
        canCancel: false
      });
    } else if (state.view === "matched") {
      const feedback = state.feedback || {};
      const consentStatus = feedback.consentStatus || "";
      Object.assign(patch, {
        matchWeekLabel: state.weekLabel || "",
        pendingBanner: state.pendingBanner || "",
        revealLines: state.revealLines || {},
        partnerRejectBadge: state.partnerRejectBadge || "",
        recommendReason: state.recommendReason || "",
        consentStatus,
        consentStatusTitle: feedback.title || "",
        consentStatusMessage: feedback.message || "",
        showConsentActions: feedback.step === "consent" && consentStatus === "pending",
        consentRemaining: state.consentRemaining || "",
        emojis: state.emojis || this.data.emojis,
        feedbackStep: feedback.step || "",
        feedbackTitle: feedback.title || "",
        feedbackMessage: feedback.message || "",
        canCancel: false
      });
    }

    const orbitKey = this.data.profileReviewPending
      ? "enroll"
      : matchOrbit.resolveOrbitKey(data, state);
    const enrolled = !!(data.enrolled && !this.data.profileReviewPending);
    const miniCount =
      orbitKey === "enroll" && data.enrollmentCount
        ? Math.min(12, Math.max(4, Math.floor(data.enrollmentCount / 3)))
        : undefined;
    const displayPhase = tuesdayMatch.resolveDisplayPhase(data);
    const orbitPatch = matchOrbit.buildOrbitPatch(orbitKey, {
      autoEnroll: !!data.autoEnroll,
      enrolled: this.data.profileReviewPending ? false : enrolled,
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
    if (!this.data.hasPhone && state.view === "form") {
      const msg = "请先完善会员资料并填写手机号";
      patch.formError = "";
      patch.canEnroll = false;
      patch.enrollHint = "";
      patch.enrollButtonText = "去完善资料";
      patch.profileIncomplete = true;
      patch.profileIncompleteMessage = "完善手机号和会员资料后即可报名周二匹配";
      patch.profileGateActive = true;
      patch.profileGateBadge = "";
      patch.profileGateTitle = "资料未完善";
      patch.profileGateMessage = patch.profileIncompleteMessage;
      patch.profileGateLinkText = "";
      orbitPatch.orbitPrimaryDisabled = false;
      orbitPatch.orbitPrimaryBtn = "去完善资料";
      orbitPatch.orbitPrimaryAction = "profile";
    } else if (this.data.hasPhone && !this.data.profileReviewPending) {
      this.clearProfileGate(patch);
    }
    this.applyProfileReviewGate(patch, orbitPatch);
    if (!patch.profileGateActive && (state.view === "form" || state.view === "waiting" || state.view === "missed" || state.view === "unmatched")) {
      const actions = tuesdayMatch.resolveEnrollActions(data, state, {
        profileGateActive: false,
        hasPhone: !!this.getLoggedInPhone(),
        submitting: false
      });
      orbitPatch.orbitPrimaryBtn =
        actions.orbitPrimaryBtn || (actions.showEnrollBtn ? actions.enrollBtnText : "");
      orbitPatch.orbitPrimaryAction =
        actions.orbitPrimaryAction || (actions.showEnrollBtn ? "enroll" : "");
      orbitPatch.orbitPrimaryDisabled = actions.orbitPrimaryDisabled;
      orbitPatch.orbitWaiting = actions.showWaitingBtn;
      orbitPatch.orbitShowAuto = actions.showAutoSwitch;
      if (actions.orbitStatusText) {
        orbitPatch.orbitStatusText = actions.orbitStatusText;
      }
      patch.canCancel = actions.canCancel;
      patch.canToggleAuto = actions.canToggleAuto;
      patch.showResultsClosedBtn = !!actions.showResultsClosedBtn;
      patch.resultsClosedBtnText = actions.resultsClosedBtnText || "这轮先旁观 · 下周来汇合";
      patch.orbitWaitingText = actions.orbitWaitingText || "煤球崽核对同频名单···";
      if (state.view === "form") {
        patch.enrollButtonText = actions.enrollBtnText;
      }
    }
    if (state.view === "matched") {
      orbitPatch.orbitShowAuto = false;
      orbitPatch.orbitPrimaryBtn = "";
      orbitPatch.orbitSecondaryBtn = "";
      orbitPatch.orbitPrimaryAction = "";
      orbitPatch.orbitSecondaryAction = "";
      orbitPatch.orbitShowEnroll = false;
      orbitPatch.orbitWaiting = false;
      orbitPatch.orbitShowProgress = false;
      orbitPatch.orbitStatusText = "";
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

    if (tuesdayMatch.shouldPoll(data)) this.startPoll();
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
    if (this.data.microSkipChosen) {
      payload.skipMicroQuestions = true;
      return payload;
    }
    payload.skipMicroQuestions = false;
    return payload;
  },

  handleEnrollNeedMicroQuestions(data) {
    const microMsg =
      (data && data.message) ||
      "回答简短偏好题后匹配会更精准，也可选择跳过直接报名";
    this.setData({ formError: microMsg });
    if (this.data.microSkipChosen) {
      return this.retryEnrollWithSkip();
    }
    wx.showModal({
      title: "补充偏好题",
      content: microMsg,
      confirmText: "去答题",
      cancelText: "暂不答题",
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

  retryEnrollWithSkip() {
    if (this.data.submitting) return Promise.resolve(null);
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
          wx.showToast({ title: "报名成功", icon: "success" });
          return data;
        }
        const failMsg =
          (data && (data.error || data.message || data.detail)) || "报名未成功，请重试";
        throw Object.assign(new Error(failMsg), { response: data || {} });
      })
      .catch((err) => {
        const msg = err.message || "报名失败";
        this.setData({ formError: msg });
        wx.showToast({ title: msg, icon: "none" });
        return null;
      })
      .finally(() => this.setData({ submitting: false }));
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
      .then((data) => {
        if (data && data.ok) this.applyData(data);
        else if (!options.silent) {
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
          if (!this.getLoggedInPhone()) {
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
    if (this.data.submitting) return;
    const phone = this.getLoggedInPhone();
    if (!/^1\d{10}$/.test(phone)) {
      this.setData({
        formError: "请先完善会员资料",
        canEnroll: false
      });
      return;
    }
    if (!config.TUESDAY_MATCH_TEST_MODE && !this.data.canEnroll && !this.data.manualCancelThisWeek) return;

    const mood = tuesdayMatchMood.save((this.data.weeklyMood || "").trim(), phone);
    this.setData({ submitting: true, formError: "", weeklyMood: mood, moodCharCount: mood.length });

    api
      .tuesdayMatchEnroll(this.buildEnrollPayload(mood))
      .then((data) => {
        if (tuesdayMatch.isEnrollSuccess(data)) {
          this.setData({ orbitEnrollPulse: true });
          setTimeout(() => this.setData({ orbitEnrollPulse: false }), 720);
          this.applyData(data);
          wx.showToast({ title: "报名成功", icon: "success" });
          return;
        }
        if (data && data.needMicroQuestions) {
          return this.handleEnrollNeedMicroQuestions(data);
        }
        const failMsg =
          (data && (data.error || data.message || data.detail)) || "报名未成功，请重试";
        throw Object.assign(new Error(failMsg), { response: data || {} });
      })
      .catch((err) => {
        const msg = err.message || "报名失败";
        const body = err.response || {};
        if (body.needMicroQuestions) {
          this.setData({ submitting: false });
          this.handleEnrollNeedMicroQuestions(body);
          return;
        }
        if (body.needAssessment) {
          wx.showModal({
            title: "需要完成测评",
            content: "请先完成三观测评问卷后再报名周二匹配",
            confirmText: "去测评",
            success: (res) => {
              if (res.confirm) wx.navigateTo({ url: "/pages/quiz/quiz" });
            }
          });
        } else if (body.profileReviewPending || body.profileReviewStatus === "pending") {
          this.setData({
            formError: msg,
            canEnroll: false,
            profileReviewPending: true,
            profileReviewMessage: msg
          }, () => {
            const orbitPatch = this.buildEnrollOrbitPatch();
            const patch = { loading: false, view: "form", formError: msg };
            this.applyProfileReviewGate(patch, orbitPatch);
            this.finishEnrollFormShell(Object.assign(patch, orbitPatch));
          });
        } else if (body.pendingDateFeedback) {
          this.setData({ formError: msg });
          this.loadResult();
        } else if (body.moodViolation) {
          this.setData({ formError: msg });
          wx.showToast({ title: msg, icon: "none" });
        } else {
          this.setData({ formError: msg });
          wx.showToast({ title: msg, icon: "none" });
        }
        if (body.blocked) this.loadResult();
      })
      .finally(() => this.setData({ submitting: false }));
  },

  cancelEnrollment() {
    if (this.data.submitting) return;
    wx.showModal({
      title: "取消报名",
      content: "确定取消本次报名吗？取消后可在报名时段内重新报名。",
      success: (res) => {
        if (!res.confirm) return;
        this.setData({ submitting: true, formError: "" });
        api
          .tuesdayMatchCancelEnrollment()
          .then((data) => {
            if (data && data.ok) {
              this.applyData(data);
              wx.showToast({ title: "已取消报名", icon: "none" });
              return;
            }
            throw new Error((data && data.error) || "取消失败");
          })
          .catch((err) => {
            const msg = err.message || "操作失败";
            this.setData({ formError: msg });
            wx.showToast({ title: msg, icon: "none" });
          })
          .finally(() => this.setData({ submitting: false }));
      }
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
          wx.showToast({ title: decision === "accept" ? "已选择认识一下" : "已提交", icon: "none" });
        }
      })
      .catch((err) => wx.showToast({ title: err.message || "提交失败", icon: "none" }))
      .finally(() => this.setData({ submitting: false }));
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
          feedbackStep: "date",
          feedbackMessage: "见面时间已结束，请填写约会反馈"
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

  goHome() {
    wx.switchTab({ url: "/pages/home/home" });
  },

  goMatches() {
    wx.navigateTo({ url: "/pages/matches/matches" });
  }
});
