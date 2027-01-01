const api = require("../../utils/api");
const theme = require("../../utils/theme");
const nav = require("../../utils/nav");
const session = require("../../utils/session");
const memberSession = require("../../utils/member-session");
const mediaUrl = require("../../utils/media-url");
const mediaPicker = require("../../utils/media-picker");
const {
  mapActivityForList,
  mapActivityParticipants,
  mapPreviewParticipantsForDisplay,
  mapRegistrationGroupsForDetail,
  navigateToMemberProfile,
  isActivityOwner,
  resolveRegistrationState,
  copyTextToClipboard
} = require("../../utils/social-activity");
const coalGrowth = require("../../utils/coal-growth");

Page({
  data: {
    activityId: "",
    listType: "",
    activity: null,
    participants: [],
    participantsLoading: false,
    participantsError: "",
    activeTab: "info",
    albumList: [],
    albumPreview: [],
    albumCount: 0,
    albumLoading: false,
    canUploadAlbum: false,
    albumPhase: "",
    loading: true,
    loadError: "",
    checkInSubmitting: false,
    sessionReady: false,
    communityReady: true,
    communitySupported: true,
    communityError: "",
    showRegisterSheet: false,
    registerNote: "",
    registerGroupId: "",
    registerFeeText: "",
    registrationGroups: [],
    joinSubmitting: false,
    settlement: null,
    settlementLoading: false,
    settleSubmitting: false,
    participantPreviewOnly: false,
    showAlbumCaption: false,
    albumCaptionDraft: "",
    pendingAlbumPath: "",
    navStyle: "",
    pageStyle: "",
    uiTheme: theme.getUiTheme(),
    isHistory: false,
    isLive: false,
    isVoteActivity: true,
    isEntered: false,
    showEntrySheet: false,
    vote: {
      title: "",
      description: "",
      options: [],
      totalVoters: 0,
      totalVotes: 0,
      myVotes: [],
      hasVoted: false,
      canVote: false,
      voteOpen: false,
      multiSelect: false,
      maxChoices: 1,
      allowChange: false,
      hasEntered: false
    },
    voteSelections: [],
    voteTopics: [],
    voteLoading: false,
    voteSubmitting: false,
    voteError: "",
    // 页签栏吸顶状态（封面滚过后固定在顶部）
    tabsStuck: false,
    detailScrollTop: 0,
    // 投票有未提交改动时，切换主题/退出/离开页面需要确认
    voteDirty: false,
    showVoteConfirm: false,
    voteConfirmTitle: "",
    voteConfirmContent: "",
    voteConfirmSubmitText: "确认更新",
    voteConfirmSelectionText: "",
    voteConfirmAction: "",
    voteConfirmPayload: {},
    voteConfirmCanUpdate: false
  },

  onLoad(options) {
    nav.syncNavBar(this);
    const activityId = (options && options.id) || "";
    const listType = (options && options.from) || "";
    const initialTab = (options && options.tab) || "";
    this.setData({
      activityId,
      listType,
      activeTab: initialTab === "vote" ? "vote" : initialTab === "album" ? "album" : "info",
      pageStyle: theme.toPageStyle(theme.getThemeColor()),
      sessionReady: !!session.getMemberId()
    });
    if (!activityId) {
      this.setData({ loading: false, loadError: "无效活动" });
      return;
    }
    this.ensureSession()
      .then(() => this.loadActivity())
      .catch(() => this.loadActivity());
  },

  onShow() {
    nav.syncNavBar(this);
    this.setData({
      pageStyle: theme.toPageStyle(theme.getThemeColor()),
      uiTheme: theme.getUiTheme()
    });
    this.ensureSession().then(() => {
      this.setData({ sessionReady: !!session.getMemberId() });
    });
    const activityId = this.data.activityId;
    let shouldReload = this._needsReload;
    try {
      if (activityId && wx.getStorageSync("activity_images_stale") === activityId) {
        wx.removeStorageSync("activity_images_stale");
        shouldReload = true;
      }
    } catch (e) {}
    if (shouldReload && activityId) {
      this._needsReload = false;
      this.loadActivity();
    }
    this._skipUnloadGuard = false;
    this.syncUnloadGuard();
  },

  /**
   * 同步「离开页面」拦截：
   * 投票有未提交改动时，开启系统级离开确认（返回键 / 手势 / Home 键）
   */
  syncUnloadGuard() {
    if (this._skipUnloadGuard) return;
    const dirty = this.hasPendingVoteChange();
    try {
      if (dirty) {
        if (typeof wx.enableAlertBeforeUnload === "function") {
          wx.enableAlertBeforeUnload({
            message: "投票还没提交，离开后修改将丢失，确定离开吗？"
          });
        }
      } else if (typeof wx.disableAlertBeforeUnload === "function") {
        wx.disableAlertBeforeUnload();
      }
    } catch (e) {}
  },

  onUnload() {
    try {
      if (typeof wx.disableAlertBeforeUnload === "function") {
        wx.disableAlertBeforeUnload();
      }
    } catch (e) {}
  },

  ensureSession() {
    if (!session.getMemberId()) {
      return Promise.resolve(null);
    }
    return memberSession.resolveMember(api).then((resolved) => {
      const phone =
        (resolved && resolved.member && resolved.member.profile && resolved.member.profile.phone) ||
        session.getPhone();
      if (phone) session.savePhone(phone);
      this.setData({ sessionReady: true });
      return resolved;
    });
  },

  isCommunityRouteMissing(err) {
    if (!err) return false;
    if (err.statusCode === 404) return true;
    const msg = String(err.message || "");
    return /404|Cannot GET/i.test(msg);
  },

  normalizeActivity(activity) {
    if (!activity) return activity;
    const imageUrls = Array.isArray(activity.imageUrls) ? activity.imageUrls : [];
    return {
      ...activity,
      imageUrls,
      imageItems: Array.isArray(activity.imageItems) ? activity.imageItems : [],
      creatorPhone: activity.creatorPhone || "",
      creatorMemberId: activity.creatorMemberId || ""
    };
  },

  buildRegistrationGroups(activity, participants, options) {
    const act = activity || {};
    const ctx = {
      ...this.mapContext(),
      isOwner: isActivityOwner(act, this.mapContext().memberId, this.mapContext().phone)
    };
    return mapRegistrationGroupsForDetail(act, participants || [], ctx, options || {});
  },

  noop() {},

  onShareAppMessage() {
    const act = this.data.activity;
    return {
      title: (act && act.title) || "嘿煤球活动",
      path: `/pages/event-detail/event-detail?id=${encodeURIComponent(this.data.activityId)}`
    };
  },

  mapContext() {
    return {
      memberId: session.getMemberId(),
      phone: session.getPhone()
    };
  },

  goBack() {
    // 投票有未提交改动时，先确认再退出
    if (this.hasPendingVoteChange()) {
      this.openVoteConfirm({
        title: "退出活动详情",
        content: "你已修改投票选择但还没提交，退出后修改将丢失。",
        submitText: "放弃修改并退出",
        canUpdate: true,
        action: "exit"
      });
      return;
    }
    this.doGoBack();
  },

  doGoBack() {
    // 自定义返回：先关掉系统级拦截，避免与自定义弹窗重复提示
    this._skipUnloadGuard = true;
    try {
      if (typeof wx.disableAlertBeforeUnload === "function") {
        wx.disableAlertBeforeUnload();
      }
    } catch (e) {}
    wx.navigateBack({
      fail: () => wx.switchTab({ url: "/pages/home/home" })
    });
  },

  onShare() {
    wx.showShareMenu({ withShareTicket: true, menus: ["shareAppMessage"] });
    wx.showToast({ title: "点右上角分享给好友", icon: "none" });
  },

  /** 滚动时判断页签栏是否已越过封面，吸顶固定 */
  onDetailScroll(e) {
    const scrollTop = (e && e.detail && e.detail.scrollTop) || 0;
    if (!this._coverHeight) {
      // 封面高度未知时用估算值兜底
      this._coverHeight = 210;
    }
    const stuck = scrollTop >= this._coverHeight - 2;
    if (stuck !== this.data.tabsStuck) {
      this.setData({ tabsStuck: stuck });
    }
  },

  /** 测量封面实际高度，用于判断页签栏吸顶时机 */
  measureCoverHeight() {
    try {
      const query = this.createSelectorQuery();
      query.select("#detailCover").boundingClientRect();
      query.exec((res) => {
        const rect = res && res[0];
        if (rect && rect.height) {
          this._coverHeight = rect.height;
        }
      });
    } catch (e) {}
  },

  switchTab(e) {
    const tab = e.currentTarget.dataset.tab;
    if (!tab || tab === this.data.activeTab) return;
    // 离开投票页且投票有未提交改动 → 弹确认
    if (this.data.activeTab === "vote" && tab !== "vote" && this.hasPendingVoteChange()) {
      this.openVoteConfirm({
        title: "离开投票",
        content: "你已修改投票选择但还没提交，离开后修改将丢失。",
        submitText: "放弃修改并离开",
        canUpdate: true,
        action: "switchTab",
        payload: { tab }
      });
      return;
    }
    this.applyTab(tab);
  },

  applyTab(tab) {
    this.setData({ activeTab: tab });
    if (tab === "album") {
      if (!this._albumLoaded || this.data.communityError) this.loadAlbum(false, !!this.data.communityError);
    }
  },

  retryCommunity(e) {
    const tab = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.tab) || this.data.activeTab;
    this.setData({ communityError: "", communitySupported: true, communityReady: true });
    if (tab === "album") {
      this.loadAlbum(false, true);
    }
  },

  buildActivity(raw, participants) {
    const ctx = this.mapContext();
    const joined = !!(raw.myRegistration && raw.myRegistration.status === "registered");
    const pendingPayment = !!(
      raw.myRegistration && raw.myRegistration.status === "pending_payment"
    );
    const checkedIn = !!(
      raw.checkedIn ||
      raw.checkedInAt ||
      (raw.myRegistration && raw.myRegistration.checkedInAt)
    );
    const mapped = mapActivityForList(
      { ...raw, myRegistration: raw.myRegistration, checkedIn },
      { ...ctx, joined }
    );
    const reg = resolveRegistrationState(mapped, {
      joined: mapped.joined || pendingPayment,
      memberId: ctx.memberId,
      phone: ctx.phone
    });
    const feeYuan = 0;
    return {
      ...mapped,
      creatorMemberId: raw.creatorMemberId || "",
      phase: reg.phase,
      statusLabel: pendingPayment ? "待确认" : reg.statusLabel,
      beforeStart: reg.beforeStart,
      isOwner: reg.isOwner,
      canEdit: reg.canEdit,
      // 收费已关闭：待支付视为未完成报名，可点「确认报名」完成
      joined: joined,
      canRegister: (!!reg.canRegister && !pendingPayment) || (pendingPayment && !!reg.beforeStart),
      canCancel: (!!reg.canCancel && !pendingPayment) || (pendingPayment && !!reg.beforeStart),
      canCancelActivity: reg.canCancelActivity,
      canCheckIn: reg.canCheckIn,
      checkedIn: reg.checkedIn,
      pendingPayment,
      canPay: false,
      feeYuan: 0,
      feeText: "",
      feeBadge: "",
      isPaidActivity: false,
      registerCtaText: pendingPayment ? "确认报名" : mapped.registerCtaText || "立即报名",
      registrationClosedReason: reg.registrationClosedReason
    };
  },

  buildVote(activity) {
    const raw = (activity && activity.vote) || {};
    const config = (activity && activity.voteConfig) || {};
    const sourceOptions =
      Array.isArray(raw.options) && raw.options.length
        ? raw.options
        : Array.isArray(config.options)
          ? config.options
          : [];
    const myVotes = Array.isArray(raw.myVotes) ? raw.myVotes.slice() : [];
    const options = sourceOptions.map((option) => ({
      ...option,
      count: option.count == null ? null : Number(option.count) || 0,
      percent: Number(option.percent) || 0,
      selected: myVotes.includes(option.id) || !!option.selected
    }));
    return {
      ...raw,
      title: raw.title || config.title || "",
      description: raw.description || config.description || "",
      options,
      myVotes,
      totalVoters: Number(raw.totalVoters) || 0,
      totalVotes: Number(raw.totalVotes) || 0,
      multiSelect: !!raw.multiSelect || !!config.multiSelect,
      maxChoices: Number(raw.maxChoices) || Number(config.maxChoices) || 1,
      allowChange: !!raw.allowChange,
      hasVoted: !!raw.hasVoted,
      canVote: !!raw.canVote,
      voteOpen: raw.voteOpen !== false,
      // 当前投票主题（多主题投票提交时必须带上）
      topicId: String(raw.topicId || raw.topic_id || "").trim(),
      hasEntered: !!raw.hasEntered
    };
  },

  /** 投票主题列表（后台可配多个主题） */
  buildVoteTopics(activity) {
    const raw = (activity && activity.vote) || {};
    const config = (activity && activity.voteConfig) || {};
    const fromVote = Array.isArray(raw.topics) ? raw.topics : [];
    const fromConfig = Array.isArray(config.topics) ? config.topics : [];
    const source = fromVote.length ? fromVote : fromConfig;
    if (!source.length) return [];
    return source
      .filter((t) => t && t.enabled !== false)
      .map((t) => ({
        id: t.id,
        title: t.title || "投票主题",
        description: t.description || "",
        totalVoters: Number(t.totalVoters) || 0,
        totalVotes: Number(t.totalVotes) || 0,
        multiSelect: !!t.multiSelect,
        maxChoices: Number(t.maxChoices) || 1,
        allowChange: !!t.allowChange
      }));
  },

  /** 切换投票主题：重新拉该主题的选项与我的选择 */
  switchVoteTopic(e) {
    const topicId = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || "").trim();
    if (!topicId || topicId === this.data.vote.topicId) return;
    if (this.data.voteLoading) return;
    // 已有未提交改动时，先确认是否更新投票（切换主题会丢弃当前选择）
    if (this.hasPendingVoteChange()) {
      this.openVoteConfirm({
        title: "切换投票主题",
        content: "切换主题会丢弃你未提交的投票修改，确定要更新投票吗？",
        submitText: "放弃修改并切换",
        canUpdate: true,
        action: "switchTopic",
        payload: { topicId }
      });
      return;
    }
    this.loadVoteTopic(topicId);
  },

  loadVoteTopic(topicId) {
    this.setData({ voteLoading: true, voteError: "" });
    api
      .getSocialActivityVote(this.data.activityId, topicId)
      .then((data) => {
        const nextVote = this.buildVote({ vote: (data && data.vote) || data || {} });
        this.setData({
          vote: nextVote,
          voteSelections: (nextVote.myVotes || []).slice(),
          voteLoading: false,
          voteDirty: false
        });
      })
      .catch((err) => {
        this.setData({
          voteLoading: false,
          voteError: (err && err.message) || "加载投票主题失败"
        });
      });
  },

  /* ---------- 投票更新确认 ---------- */

  /**
   * 判断当前投票是否有「已修改但未提交」的改动。
   * 与服务端已投结果（myVotes）对比，忽略顺序差异。
   */
  hasPendingVoteChange() {
    const vote = this.data.vote;
    if (!vote || !vote.canVote) return false;
    if (this.data.voteSubmitting) return false;
    const current = Array.isArray(this.data.voteSelections) ? this.data.voteSelections : [];
    const committed = Array.isArray(vote.myVotes) ? vote.myVotes : [];
    const cur = current.slice().sort();
    const base = committed.slice().sort();
    if (cur.length !== base.length) return true;
    for (let i = 0; i < cur.length; i += 1) {
      if (cur[i] !== base[i]) return true;
    }
    return false;
  },

  /** 组装当前已选项的文字摘要，用于确认弹窗展示 */
  buildSelectionSummary() {
    const vote = this.data.vote;
    const selections = Array.isArray(this.data.voteSelections) ? this.data.voteSelections : [];
    if (!vote || !selections.length) return "未选择任何选项";
    const options = Array.isArray(vote.options) ? vote.options : [];
    const texts = selections
      .map((id) => {
        const found = options.find((opt) => opt && opt.id === id);
        return found && found.text ? found.text : "";
      })
      .filter(Boolean);
    if (!texts.length) return "未选择任何选项";
    return texts.join("、");
  },

  openVoteConfirm(options) {
    const opts = options || {};
    this.setData({
      showVoteConfirm: true,
      voteConfirmTitle: opts.title || "确认更新投票",
      voteConfirmContent: opts.content || "确定要更新投票吗？",
      voteConfirmSubmitText: opts.submitText || "确认更新",
      voteConfirmSelectionText: this.buildSelectionSummary(),
      voteConfirmAction: opts.action || "submit",
      voteConfirmPayload: opts.payload || {},
      // 是否提供「更新投票」快捷按钮（先提交再离开/切换）
      voteConfirmCanUpdate: !!opts.canUpdate
    });
  },

  onVoteConfirmCancel() {
    this.setData({
      showVoteConfirm: false,
      voteConfirmAction: "",
      voteConfirmPayload: {},
      voteConfirmCanUpdate: false
    });
  },

  /** 「更新投票」：先提交当前选择，再执行原本要做的动作 */
  onVoteConfirmUpdate() {
    const action = this.data.voteConfirmAction;
    const payload = this.data.voteConfirmPayload || {};
    const selections = (this.data.voteSelections || []).slice();
    this.setData({
      showVoteConfirm: false,
      voteConfirmAction: "",
      voteConfirmPayload: {},
      voteConfirmCanUpdate: false
    });
    if (!selections.length) {
      wx.showToast({ title: "请先选择一个选项", icon: "none" });
      return;
    }
    // 提交成功后执行原本的动作（切换页签 / 切换主题 / 退出）
    this._pendingAfterVoteUpdate = { action, payload };
    this.doSubmitVote(selections);
  },

  onVoteConfirmSubmit() {
    const action = this.data.voteConfirmAction;
    const payload = this.data.voteConfirmPayload || {};
    this.setData({
      showVoteConfirm: false,
      voteConfirmAction: "",
      voteConfirmPayload: {},
      voteConfirmCanUpdate: false,
      voteDirty: false
    });
    if (action === "switchTab") {
      this.applyTab(payload.tab);
      return;
    }
    if (action === "switchTopic") {
      this.loadVoteTopic(payload.topicId);
      return;
    }
    if (action === "exit") {
      this.doGoBack();
      return;
    }
    if (action === "submit") {
      this.doSubmitVote(this.data.voteSelections || []);
    }
  },

  openEntrySheet() {
    this.setData({ showEntrySheet: true });
  },

  closeEntrySheet() {
    this.setData({ showEntrySheet: false });
  },

  onEntrySuccess(e) {
    const detail = (e && e.detail) || {};
    const vote = detail.vote || null;
    const patch = {
      showEntrySheet: false,
      isEntered: true,
      activeTab: this.data.isVoteActivity ? "vote" : "album"
    };
    // 直接用进场接口返回的投票态，避免二次加载期间投票页仍显示「未进场」
    if (vote) {
      const nextVote = this.buildVote({ vote });
      patch.vote = nextVote;
      patch.voteSelections = (nextVote.myVotes || []).slice();
    }
    this.setData(patch);
    wx.showToast({ title: "已进入现场", icon: "success" });
    this.loadActivity();
  },

  goVoteTab() {
    if (!this.data.isVoteActivity) return;
    if (!this.data.isEntered) {
      this.openEntrySheet();
      return;
    }
    this.setData({ activeTab: "vote" });
  },

  goAlbumTab() {
    // 从投票页跳到活动瞬间时，未提交的投票修改也要确认
    if (this.data.activeTab === "vote" && this.hasPendingVoteChange()) {
      this.openVoteConfirm({
        title: "离开投票",
        content: "你已修改投票选择但还没提交，离开后修改将丢失。",
        submitText: "放弃修改并离开",
        canUpdate: true,
        action: "switchTab",
        payload: { tab: "album" }
      });
      return;
    }
    this.applyTab("album");
  },

  selectVoteOption(e) {
    const optionId = e.currentTarget.dataset.id;
    const vote = this.data.vote;
    if (!optionId || !vote) return;
    if (!this.data.isEntered) {
      this.openEntrySheet();
      return;
    }
    if (!vote.voteOpen) {
      wx.showToast({ title: "投票已结束", icon: "none" });
      return;
    }
    if (vote.hasVoted && !vote.allowChange) {
      wx.showToast({ title: "已投过票，不能修改", icon: "none" });
      return;
    }
    let selections = (this.data.voteSelections || []).slice();
    if (vote.multiSelect) {
      if (selections.includes(optionId)) {
        selections = selections.filter((id) => id !== optionId);
      } else {
        if (selections.length >= vote.maxChoices) {
          wx.showToast({ title: `最多选择 ${vote.maxChoices} 项`, icon: "none" });
          return;
        }
        selections.push(optionId);
      }
    } else {
      selections = [optionId];
    }
    const options = vote.options.map((option) => ({
      ...option,
      selected: selections.includes(option.id)
    }));
    this.setData({
      voteSelections: selections,
      voteError: "",
      vote: { ...vote, options },
      voteDirty: true
    });
    this.syncUnloadGuard();
  },

  submitVote() {
    const vote = this.data.vote;
    if (!vote || !vote.canVote || this.data.voteSubmitting) return;
    const selections = this.data.voteSelections || [];
    if (!selections.length) {
      this.setData({ voteError: "请先选择一个选项" });
      return;
    }
    // 统一走自定义确认弹窗：展示当前选择，明确「更新投票 / 提交投票」
    this.openVoteConfirm({
      title: vote.hasVoted ? "更新投票" : "确认投票",
      content: vote.allowChange
        ? "确认提交这次投票吗？"
        : "投票提交后不可修改，确认选择吗？",
      submitText: vote.hasVoted ? "确认更新" : "确认提交",
      action: "submit"
    });
  },

  doSubmitVote(selections) {
    this.setData({ voteSubmitting: true, voteError: "" });
    api
      .voteSocialActivity(this.data.activityId, selections, this.data.vote.topicId)
      .then((data) => {
        const nextVote = this.buildVote({ vote: data.vote || {} });
        this.setData({
          vote: nextVote,
          voteSelections: (nextVote.myVotes || []).slice(),
          isEntered: true,
          voteSubmitting: false,
          voteDirty: false
        });
        this.syncUnloadGuard();
        wx.showToast({ title: nextVote.hasVoted ? "投票成功" : "已提交", icon: "success" });
        // 「先更新投票再离开/切换」：提交成功后接着执行原本动作
        const pending = this._pendingAfterVoteUpdate;
        this._pendingAfterVoteUpdate = null;
        if (pending && pending.action) {
          if (pending.action === "switchTab") {
            this.applyTab(pending.payload && pending.payload.tab);
          } else if (pending.action === "switchTopic") {
            this.loadVoteTopic(pending.payload && pending.payload.topicId);
          } else if (pending.action === "exit") {
            this.doGoBack();
          }
        }
      })
      .catch((err) => {
        this.setData({
          voteSubmitting: false,
          voteError: (err && err.message) || "投票失败，请重试"
        });
      });
  },

  copyEntryCode() {
    const code = this.data.activity && this.data.activity.entryCode;
    if (!code) return;
    copyTextToClipboard(code, "现场码已复制");
  },

  loadSettlementIfOwner() {
    this.setData({ settlement: null, settlementLoading: false });
  },

  applySettlement() {
    wx.showToast({ title: "请在管理后台结算", icon: "none" });
  },

  loadActivity() {
    const { activityId } = this.data;
    if (!activityId) return;
    this.setData({ loading: true, loadError: "" });

    return api
      .getSocialActivity(activityId)
      .then((data) => {
        const raw = data.activity || data;
        const ctx = this.mapContext();
        const isOwner = isActivityOwner(raw, ctx.memberId, ctx.phone);
        const hasFullList = !!(
          raw.canViewFullParticipants ||
          Array.isArray(data.participants)
        );
        const participants = hasFullList
          ? mapActivityParticipants(data.participants || [], { ...ctx, isOwner })
          : mapPreviewParticipantsForDisplay(
              data.participantPreview || raw.participantPreview,
              null
            );
        const activity = this.buildActivity(raw, participants);
        const ownerFlags = {
          canViewParticipantPhones:
            raw.canViewParticipantPhones !== undefined
              ? !!raw.canViewParticipantPhones
              : isOwner,
          canViewCheckInStatus:
            raw.canViewCheckInStatus !== undefined
              ? !!raw.canViewCheckInStatus
              : isOwner
        };
        return mediaUrl.resolveActivityForDisplay(activity).then((resolved) => {
          const normalized = this.normalizeActivity({
            ...resolved,
            ...ownerFlags
          });
          const displayParticipants = hasFullList
            ? participants
            : mapPreviewParticipantsForDisplay(
                data.participantPreview || raw.participantPreview,
                normalized
              );
          const canViewAll = !!(
            hasFullList ||
            raw.canViewFullParticipants ||
            normalized.joined ||
            normalized.isOwner
          );
          const registrationGroups = this.buildRegistrationGroups(
            normalized,
            canViewAll && hasFullList ? displayParticipants : [],
            {
              canViewAll: canViewAll && hasFullList,
              canViewCheckIn: ownerFlags.canViewCheckInStatus
            }
          );
          const vote = this.buildVote(normalized);
          const isHistory = normalized.phase === "ended";
          const isLive = normalized.phase === "ongoing";
          const isVoteActivity =
            (normalized.participationType || "voting") === "voting";
          this.setData({
            activity: normalized,
            participants: displayParticipants,
            registrationGroups,
            participantPreviewOnly: !hasFullList && displayParticipants.length > 0,
            participantsLoading: false,
            participantsError: "",
            loading: false,
            sessionReady: !!session.getMemberId(),
            isHistory,
            isLive,
            isVoteActivity,
            activeTab:
              !isVoteActivity && this.data.activeTab === "vote"
                ? "info"
                : this.data.activeTab,
            isEntered: !!normalized.hasEntered,
            vote,
            voteTopics: this.buildVoteTopics(normalized),
            voteSelections: (vote.myVotes || []).slice(),
            // 服务端已同步最新投票，本地草稿不再算「未提交改动」
            voteDirty: false
          });
          this.measureCoverHeight();
          this.loadAlbum(true);
          if (normalized.isOwner) {
            this.loadSettlementIfOwner();
          } else {
            this.setData({ settlement: null });
          }
          if (
            session.getMemberId() &&
            (normalized.joined || normalized.isOwner) &&
            !hasFullList
          ) {
            this.loadParticipants();
          } else if (hasFullList && !displayParticipants.length && session.getMemberId()) {
            this.loadParticipants();
          } else if (
            hasFullList &&
            displayParticipants.length &&
            !raw.canViewFullParticipants
          ) {
            this.setData({ participantPreviewOnly: false });
          }
        });
      })
      .catch((err) => {
        this.setData({
          loading: false,
          loadError: err.message || "加载失败"
        });
      });
  },

  loadParticipants() {
    const { activityId, activity } = this.data;
    if (!activityId || !activity) return;
    this.setData({ participantsLoading: true, participantsError: "" });
    return api
      .getSocialActivityParticipants(activityId)
      .then((data) => {
        const activity = this.data.activity || {};
        const ctx = this.mapContext();
        const isOwner = isActivityOwner(activity, ctx.memberId, ctx.phone);
        const participants = mapActivityParticipants(data.participants || data || [], {
          ...ctx,
          isOwner
        });
        const reg = resolveRegistrationState(activity, {
          joined: activity.joined,
          memberId: this.mapContext().memberId,
          phone: this.mapContext().phone
        });
        const nextActivity = {
          ...activity,
          canCheckIn: reg.canCheckIn,
          checkedIn: reg.checkedIn
        };
        this.setData({
          participants,
          participantsLoading: false,
          participantPreviewOnly: false,
          registrationGroups: this.buildRegistrationGroups(nextActivity, participants, {
            canViewAll: true,
            canViewCheckIn: !!(
              nextActivity.canViewCheckInStatus || nextActivity.canViewParticipantPhones
            )
          }),
          activity: nextActivity
        });
      })
      .catch((err) => {
        this.setData({
          participantsLoading: false,
          participantsError: err.message || "加载报名人员失败"
        });
      });
  },

  loadAlbum(silent, force) {
    const { activityId, communitySupported } = this.data;
    if (!activityId || communitySupported === false) return Promise.resolve();
    if (force) this._albumLoaded = false;
    if (!silent) this.setData({ albumLoading: true, communityError: "" });
    return this.ensureSession()
      .catch(() => null)
      .then(() => api.getSocialActivityAlbum(activityId))
      .then((data) => {
        this._albumLoaded = true;
        const photos = (data.photos || []).map((item) => ({
          ...item,
          url: mediaUrl.toAbsoluteUrl(item.url)
        }));
        return mediaUrl.resolveAlbumPhotos(photos).then((resolved) => {
          this.setData({
            albumList: resolved,
            albumPreview: resolved.slice(0, 6),
            albumCount: resolved.length,
            canUploadAlbum: !!data.canUpload,
            albumPhase: data.phase || "",
            albumLoading: false,
            communityReady: true,
            communitySupported: true,
            communityError: ""
          });
        });
      })
      .catch((err) => {
        const routeMissing = this.isCommunityRouteMissing(err);
        this.setData({
          albumLoading: false,
          communitySupported: routeMissing ? false : this.data.communitySupported,
          communityReady: !routeMissing,
          communityError: routeMissing ? "" : (err.message || "加载影集失败"),
          albumList: routeMissing ? [] : this.data.albumList,
          canUploadAlbum: false
        });
        if (!silent && !routeMissing) {
          wx.showToast({ title: err.message || "加载影集失败", icon: "none" });
        }
      });
  },

  chooseAlbumPhoto() {
    if (this._albumUploading) return;
    mediaPicker
      .pickImages(1)
      .then((tempFiles) => {
        const file = tempFiles && tempFiles[0];
        const tempFilePath = file && (file.tempFilePath || file.path);
        if (!tempFilePath) return;
        this.setData({
          showAlbumCaption: true,
          pendingAlbumPath: tempFilePath,
          albumCaptionDraft: ""
        });
      })
      .catch((err) => {
        const title = mediaPicker.formatMediaPickerError(err);
        if (title) wx.showToast({ title, icon: "none", duration: 2500 });
      });
  },

  onAlbumCaptionInput(e) {
    this.setData({ albumCaptionDraft: e.detail.value || "" });
  },

  closeAlbumCaption() {
    this.setData({ showAlbumCaption: false, pendingAlbumPath: "", albumCaptionDraft: "" });
  },

  confirmAlbumUpload() {
    const path = this.data.pendingAlbumPath;
    if (!path) return;
    const caption = (this.data.albumCaptionDraft || "").trim();
    wx.showLoading({ title: "上传中…", mask: true });
    this.ensureSession()
      .catch(() => null)
      .then(() => api.uploadSocialActivityAlbum(this.data.activityId, path, caption))
      .then((data) => {
        const photo = data.photo || data;
        const absolute = mediaUrl.toAbsoluteUrl(photo.url);
        return mediaUrl.resolveRemoteImageSrc(absolute).then((url) => {
          const albumList = [{ ...photo, url: url || absolute }, ...this.data.albumList];
          this.setData({
            albumList,
            albumPreview: albumList.slice(0, 6),
            albumCount: albumList.length,
            showAlbumCaption: false,
            pendingAlbumPath: "",
            albumCaptionDraft: ""
          });
          wx.showToast({ title: "上传成功", icon: "success" });
        });
      })
      .catch((err) => wx.showToast({ title: err.message || "上传失败", icon: "none" }))
      .finally(() => wx.hideLoading());
  },

  deleteAlbumPhoto(e) {
    const id = e.currentTarget.dataset.id;
    wx.showModal({
      title: "删除照片",
      content: "确定从影集中移除这张照片吗？",
      success: (res) => {
        if (!res.confirm) return;
        api
          .deleteSocialActivityAlbum(this.data.activityId, id)
          .then(() => {
            const albumList = this.data.albumList.filter((item) => String(item.id) !== String(id));
            this.setData({
              albumList,
              albumPreview: albumList.slice(0, 6),
              albumCount: albumList.length
            });
          })
          .catch((err) => wx.showToast({ title: err.message || "删除失败", icon: "none" }));
      }
    });
  },

  previewImages(e) {
    const urls = (this.data.activity && this.data.activity.imageUrls) || [];
    if (!urls.length) return;
    const index = parseInt(e.currentTarget.dataset.index, 10) || 0;
    wx.previewImage({ current: urls[index] || urls[0], urls });
  },

  previewAlbum(e) {
    const urls = this.data.albumList.map((item) => item.url);
    const index = parseInt(e.currentTarget.dataset.index, 10) || 0;
    wx.previewImage({ current: urls[index] || urls[0], urls });
  },

  openMapNavigation() {
    const act = this.data.activity;
    if (!act || !act.hasMap) return;
    wx.openLocation({
      latitude: act.latitude,
      longitude: act.longitude,
      name: act.locationDisplay || "活动地点",
      scale: 16
    });
  },

  goHost() {
    const act = this.data.activity;
    if (!act) return;
    const hostId = act.creatorMemberId;
    const hostPhone = act.creatorPhone;
    if (hostId) {
      wx.navigateTo({
        url: `/pages/host-profile/host-profile?id=${encodeURIComponent(hostId)}${hostPhone ? `&phone=${encodeURIComponent(hostPhone)}` : ""}`
      });
      return;
    }
    if (hostPhone) {
      wx.navigateTo({
        url: `/pages/host-profile/host-profile?phone=${encodeURIComponent(hostPhone)}`
      });
      return;
    }
    wx.showToast({ title: "暂无主理人主页", icon: "none" });
  },

  goEdit() {
    wx.showToast({ title: "小程序暂不支持编辑活动", icon: "none" });
  },

  goProfileEdit() {
    wx.navigateTo({ url: "/pages/profile-edit/profile-edit" });
  },

  ensureMember() {
    if (session.getMemberId()) return Promise.resolve(true);
    return memberSession.resolveMember(api).then((resolved) => {
      if (resolved && resolved.memberId) {
        this.setData({ sessionReady: true });
        return true;
      }
      return false;
    });
  },

  toggleJoin() {
    const now = Date.now();
    if (this._joinLoading || now - (this._lastJoinTap || 0) < 1000) return;
    this._lastJoinTap = now;
    const act = this.data.activity;
    if (!act) return;

    // 已取消收费：历史「待支付」记录按重新报名处理，直接完成免费报名
    if (act.pendingPayment) {
      this.ensureMember().then((ok) => {
        if (!ok) {
          wx.showModal({
            title: "需要会员登记",
            content: "请先完成会员资料登记后再报名活动",
            confirmText: "去登记",
            success: (res) => {
              if (res.confirm) this.goProfileEdit();
            }
          });
          return;
        }
        this.submitJoin(false);
      });
      return;
    }

    const joined = act.joined;

    if (joined && !act.canCancel) {
      wx.showToast({ title: act.registrationClosedReason || "无法取消", icon: "none" });
      return;
    }
    if (!joined && !act.canRegister) {
      wx.showToast({
        title: act.isFull ? "名额已满" : act.registrationClosedReason || "当前不可报名",
        icon: "none"
      });
      return;
    }

    this.ensureMember().then((ok) => {
      if (!ok) {
        wx.showModal({
          title: "需要会员登记",
          content: "请先完成会员资料登记后再报名活动",
          confirmText: "去登记",
          success: (res) => {
            if (res.confirm) this.goProfileEdit();
          }
        });
        return;
      }
      if (joined) {
        wx.showModal({
          title: "取消报名",
          content: "确定取消报名吗？",
          success: (res) => {
            if (res.confirm) this.submitJoin(true);
          }
        });
        return;
      }
      const groups = this.data.registrationGroups || [];
      const firstSelectable =
        groups.find((g) => g.canSelect !== false && !g.isFull) || groups[0] || null;
      this.setData({
        showRegisterSheet: true,
        registerNote: "",
        registerGroupId: firstSelectable ? firstSelectable.id : "",
        registerFeeText: ""
      });
    });
  },

  closeRegisterSheet() {
    if (this.data.joinSubmitting) return;
    this.setData({
      showRegisterSheet: false,
      registerNote: "",
      registerGroupId: "",
      registerFeeText: ""
    });
  },

  onRegisterNoteInput(e) {
    this.setData({ registerNote: e.detail.value || "" });
  },

  selectRegisterGroup(e) {
    const groupId = e.currentTarget.dataset.id;
    const disabled = e.currentTarget.dataset.disabled === "1";
    if (!groupId || disabled) return;
    const groups = this.data.registrationGroups || [];
    const selected = groups.find((g) => g.id === groupId);
    this.setData({
      registerGroupId: groupId,
      registerFeeText: ""
    });
  },

  applyGrowthFromResponse(res) {
    coalGrowth.applyFromApiResult(res, {
      identity: {
        memberId: session.getMemberId(),
        phone: session.getPhone()
      },
      toast: false
    });
  },

  confirmRegister() {
    const groups = this.data.registrationGroups || [];
    if (groups.length > 1 && !this.data.registerGroupId) {
      wx.showToast({ title: "请选择报名分组", icon: "none" });
      return;
    }
    const selected = groups.find((g) => g.id === this.data.registerGroupId);
    if (selected && (selected.isFull || selected.canSelect === false)) {
      wx.showToast({ title: "该分组已满", icon: "none" });
      return;
    }
    this.submitJoin(false);
  },

  requestWxPayment(payment) {
    return new Promise((resolve, reject) => {
      if (!payment || !payment.timeStamp) {
        reject(new Error("缺少支付参数"));
        return;
      }
      if (payment.mock || payment.paySign === "MOCK_PAY_SIGN") {
        resolve({ mock: true });
        return;
      }
      wx.requestPayment({
        timeStamp: String(payment.timeStamp),
        nonceStr: payment.nonceStr,
        package: payment.package,
        signType: payment.signType || "RSA",
        paySign: payment.paySign,
        success: resolve,
        fail: (err) => {
          const raw = String((err && (err.errMsg || err.message)) || "");
          const lower = raw.toLowerCase();
          if (lower.indexOf("cancel") >= 0) {
            reject(new Error("已取消支付"));
            return;
          }
          // requestPayment:fail banned —— 微信对小程序支付能力的平台限制
          if (lower.indexOf("banned") >= 0 || lower.indexOf("access denied") >= 0 || lower.indexOf("no permission") >= 0) {
            reject(
              new Error(
                "微信支付暂不可用：请用真机打开；并在小程序后台完成「支付与交易 → 订单管理」配置，确认商户号已关联且无 B2B 类目限制"
              )
            );
            return;
          }
          reject(new Error(raw || "支付失败"));
        }
      });
    });
  },

  finishPaymentFlow(payRes) {
    const outTradeNo = payRes && payRes.outTradeNo;
    const runSync = () =>
      api.syncSocialActivityPay(this.data.activityId, outTradeNo).then((sync) => {
        this._albumLoaded = false;
        this._needsReload = true;
        return this.loadActivity().then(() => {
          if (sync && sync.paid) {
            this.applyGrowthFromResponse(sync);
            wx.showToast({ title: "报名成功 🎉", icon: "success" });
          } else {
            wx.showToast({ title: sync.message || "支付确认中", icon: "none" });
          }
          if (this.data.activeTab === "album") this.loadAlbum(true);
        });
      });

    if (payRes && payRes.mock) {
      return api
        .mockCompleteSocialActivityPay(this.data.activityId, outTradeNo)
        .then(() => runSync())
        .catch(() => runSync());
    }
    return runSync();
  },

  startPayment() {
    if (this._joinLoading) return;
    this._joinLoading = true;
    this.setData({ joinSubmitting: true });
    api
      .paySocialActivity(this.data.activityId)
      .then((payRes) => {
        if (payRes.alreadyPaid) {
          return this.loadActivity().then(() => {
            wx.showToast({ title: "已报名", icon: "success" });
          });
        }
        if (payRes.payUnavailable) {
          wx.showModal({
            title: "待线下收款",
            content: payRes.message || "微信支付尚未开通，请联系主办方完成付款",
            showCancel: false
          });
          return this.loadActivity();
        }
        if (!payRes.payment) {
          throw new Error(payRes.error || "发起支付失败");
        }
        return this.requestWxPayment(payRes.payment).then(() => this.finishPaymentFlow(payRes));
      })
      .catch((err) => {
        const msg = (err && err.message) || "支付失败";
        if (/订单管理|B2B|banned|暂不可用/i.test(msg)) {
          wx.showModal({
            title: "无法调起微信支付",
            content: msg,
            showCancel: false,
            confirmText: "知道了"
          });
          return;
        }
        wx.showToast({ title: msg, icon: "none", duration: 3500 });
      })
      .finally(() => {
        this._joinLoading = false;
        this.setData({ joinSubmitting: false });
      });
  },

  cancelPendingPayment() {
    wx.showModal({
      title: "取消待支付报名",
      content: "取消后名额将释放，确定吗？",
      success: (res) => {
        if (res.confirm) this.submitJoin(true);
      }
    });
  },

  submitJoin(cancel) {
    if (this._joinLoading) return;
    this._joinLoading = true;
    this.setData({ joinSubmitting: true });
    const note = cancel ? "" : String(this.data.registerNote || "").trim();
    const groupId = cancel ? "" : this.data.registerGroupId || "";
    const action = cancel
      ? api.cancelSocialActivity(this.data.activityId)
      : api.registerSocialActivity(this.data.activityId, { note, groupId });
    action
      .then((res) => {
        this.setData({
          showRegisterSheet: false,
          registerNote: "",
          registerGroupId: "",
          registerFeeText: ""
        });
        if (cancel) {
          this._albumLoaded = false;
          this._needsReload = true;
          return this.loadActivity().then(() => {
            wx.showToast({ title: "已取消报名", icon: "success" });
            this.loadSettlementIfOwner();
          });
        }
        // 收费已关闭：忽略后端 needPay，直接视为报名成功
        if (res.needPay || res.paymentRequired) {
          this.applyGrowthFromResponse(res);
          this._albumLoaded = false;
          this._needsReload = true;
          return this.loadActivity().then(() => {
            wx.showToast({ title: "报名成功 🎉", icon: "success" });
            if (this.data.activeTab === "album") this.loadAlbum(true);
          });
        }
        this.applyGrowthFromResponse(res);
        this._albumLoaded = false;
        this._needsReload = true;
        return this.loadActivity().then(() => {
          wx.showToast({ title: "报名成功 🎉", icon: "success" });
          if (this.data.activeTab === "album") this.loadAlbum(true);
        });
      })
      .catch((err) => {
        const msg = (err && err.message) || "操作失败";
        wx.showToast({ title: msg, icon: "none", duration: 3500 });
      })
      .finally(() => {
        this._joinLoading = false;
        this.setData({ joinSubmitting: false });
      });
  },

  confirmCheckIn() {
    if (this.data.checkInSubmitting) return;
    this.setData({ checkInSubmitting: true });
    api
      .confirmSocialActivityCheckIn(this.data.activityId)
      .then((res) => {
        this.applyGrowthFromResponse(res);
        wx.showToast({ title: "已确认到场", icon: "success" });
        this.loadActivity();
        this.loadParticipants();
      })
      .catch((err) => wx.showToast({ title: err.message || "签到失败", icon: "none" }))
      .finally(() => this.setData({ checkInSubmitting: false }));
  },

  openParticipantProfile(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    if (!ds.memberId && (ds.preview === true || ds.preview === "true")) {
      wx.showToast({ title: "报名后可查看搭子", icon: "none" });
      return;
    }
    navigateToMemberProfile({
      memberId: ds.memberId,
      phone: ds.phone,
      activityId: this.data.activityId
    });
  }
});
