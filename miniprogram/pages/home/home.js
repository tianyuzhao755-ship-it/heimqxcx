const { COAL_POSITIVE_QUOTES } = require("../../utils/quotes");
const theme = require("../../utils/theme");
const coalAvatars = require("../../utils/coal-avatars");
const nav = require("../../utils/nav");
const session = require("../../utils/session");
const authState = require("../../utils/auth-state");
const scheduleUtil = require("../../utils/tuesday-schedule");
const tuesdayMatch = require("../../utils/tuesday-match");
const api = require("../../utils/api");

const FORCE_AUTH_SHEET_KEY = "coal_force_auth_sheet";
const WHISPER_SHOW_MS = 6000;
const WHISPER_HIDE_MS = 2000;
const SWIPE_HINT_KEY = "coal_swipe_hint_done";
const TAP_ANIM_MS = 520;
const BUBBLE_FADE_MS = 420;
/** 滑动切换煤球主题：判定阈值（px）与跟手位移上限 */
const SWIPE_THRESHOLD_PX = 42;
const SWIPE_MAX_PX = 120;

function buildIdeaLoop(ideas) {
  const rest = ideas.slice(1);
  const loopItems = rest.length === 2 ? rest.concat(rest) : rest;
  return loopItems.map((item, index) => ({ ...item, loopKey: `${item.id}-${index}` }));
}

Page({
  goTaiyuanGuide() { wx.navigateTo({ url: "/packageGuide/pages/taiyuan/taiyuan" }); },
  data: {
    ideas: [], ideaLoop: [], featuredIdeas: [], visibleIdeas: [], ideasExpanded: false, ideasLoading: true, ideasError: false, showIdeaSheet: false, ideaContent: '', ideaSubmitting: false, ideaCelebrating: false, likingIdeaId: 0, likeBurstId: 0, likeBurstWord: "HEY!", likeBurstStyle: "",
    guideStep: 0,
    guideReady: false,
    guideTarget: "",
    guideFocusStyle: "",
    guideCardStyle: "",
    guideArrowStyle: "",
    guideArrowDown: false,
    burstCard: "",
    guideSteps: [{ title: "一起去玩", text: "左右滑动卡片，探索煤球派对和游玩攻略。" }, { title: "有事找煤球", text: "有想法或建议？点这里告诉煤球。" }, { title: "现场选伙伴", text: "参加现场活动时，在煤球伙伴中选择想认识的人。" }, { title: "滑动底部煤球", text: "左右滑动底部煤球可以切换主题，点一点还能听到悄悄话。" }],
    ribbonItems: [],
    quoteIndex: 0,
    quote: COAL_POSITIVE_QUOTES[0],
    ...theme.getPageThemeData({ route: "pages/home/home" }),
    navStyle: "",
    ballAnim: false,
    bubbleVisible: false,
    bubbleOpen: false,
    bubbleAnim: "",
    whisperPaused: false,
    showSwipeHint: true,
    showHeartpickEntry: false,
    slideStyle: "",
    slideAnim: "",
    // 煤球派对时间（以后台自定义周期为准）
    partyEnrollText: "",
    partyMeetingText: "",
    // 煤球派对进度提醒（匹配成功且有新进度时）
    partyNoticeActive: false,
    partyNoticeShake: false,
    partyNoticeText: ""
  },

  onLoad() {
    try { if (!wx.getStorageSync("home_guide_v1")) this.setData({ guideStep: 1 }, () => this.positionHomeGuide()); } catch (e) {}
    try { this.setData({ showSwipeHint: !wx.getStorageSync(SWIPE_HINT_KEY) }); } catch (e) {}
    nav.syncNavBar(this);
    theme.syncPageTheme(this, { withHomeAccent: true });
    this.loadPartySchedule();
    this.loadPartyNotice();
  },

  noopGuide() {},
  nextHomeGuide() { if (this.data.guideStep >= 4) this.closeHomeGuide(); else this.setData({ guideStep: this.data.guideStep + 1, guideReady: false }, () => this.positionHomeGuide()); },
  closeHomeGuide() { clearTimeout(this._guideTimer); try { wx.setStorageSync("home_guide_v1", true); } catch (e) {} this.setData({ guideStep: 0, guideTarget: "", guideReady: false }); },
  positionHomeGuide() {
    const step = this.data.guideStep;
    this.setData({ guideTarget: step === 1 ? "guide-feature" : step < 4 ? "guide-actions" : "", guideCardStyle: "visibility:hidden;top:0;" });
    clearTimeout(this._guideTimer);
    this._guideTimer = setTimeout(() => {
      if (this.data.guideStep !== step) return;
      const win = wx.getSystemInfoSync();
      const place = (rect) => {
        if (this.data.guideStep !== step) return;
        if (!rect) { this.setData({ guideReady: false, guideCardStyle: "top:30%;visibility:visible;" }); return; }
        wx.createSelectorQuery().in(this).select(".home-guide-card").boundingClientRect((card) => {
          if (!card || this.data.guideStep !== step) return;
          const top = Math.max(0, rect.top - 5), left = Math.max(0, rect.left - 5);
          const below = win.windowHeight - rect.bottom - 12;
          const above = rect.top - (win.statusBarHeight || 0) - 12;
          const down = below < card.height && above > below;
          const desired = down ? top - card.height - 12 : rect.bottom + 12;
          const cardTop = Math.max((win.statusBarHeight || 0) + 8, Math.min(desired, win.windowHeight - card.height - 10));
          const arrowX = Math.max(12, Math.min(card.width - 40, rect.left + rect.width / 2 - card.left - 14));
          this.setData({ guideReady: true, guideArrowDown: down, guideArrowStyle: `margin-left:${arrowX}px;`, guideFocusStyle: `top:${top}px;left:${left}px;width:${rect.width + 10}px;height:${rect.height + 10}px;`, guideCardStyle: `top:${cardTop}px;visibility:visible;` });
        }).exec();
      };
      if (step === 4) {
        const tab = this.getTabBar && this.getTabBar();
        if (tab) return wx.createSelectorQuery().in(tab).select(".tab-center").boundingClientRect(place).exec();
        return place(null);
      }
      wx.createSelectorQuery().in(this).select(step === 1 ? ".feature-swiper" : step === 2 ? ".small-card-needs" : ".small-card-select").boundingClientRect(place).exec();
    }, 500);
  },
  onPartyCardTap() { this.playCardBurst("party", () => this.goMatching()); },
  onGuideCardTap() { this.playCardBurst("guide", () => this.goTaiyuanGuide()); },
  playCardBurst(card, next) { if (this.data.burstCard) return; this.setData({ burstCard: card }); this._burstTimer = setTimeout(() => { this.setData({ burstCard: "" }); next(); }, 480); },

  loadIdeas(options = {}) {
    if (!options.silent) this.setData({ ideasLoading: true, ideasError: false });
    return Promise.all([api.getActivityIdeas(), api.getFeaturedActivityIdea()]).then(([res, featuredRes]) => {
      const items = Array.isArray(res.items) ? res.items : [];
      const ideas = items.map((item, index) => {
        const rank = Number(item.rank);
        const displayRank = Number.isInteger(rank) && rank > 0 ? rank : index + 1;
        const medal = displayRank === 1 ? 'gold' : displayRank === 2 ? 'silver' : displayRank === 3 ? 'bronze' : 'plain';
        const rawHomeFlag = item.showOnHome !== undefined ? item.showOnHome : item.show_on_home;
        const showOnHome = rawHomeFlag === true || rawHomeFlag === 1 || rawHomeFlag === '1' || rawHomeFlag === 'true';
        return { ...item, displayName: item.authorName || '活动名称待公布', rank: displayRank, medal, showOnHome };
      });
      const featuredItem = featuredRes && featuredRes.item;
      const featuredIdeas = featuredItem ? [{ ...featuredItem, displayName: featuredItem.authorName || '活动名称待公布', showOnHome: true }] : [];
      this.setData({ ideas, ideaLoop: buildIdeaLoop(ideas), featuredIdeas, visibleIdeas: this.data.ideasExpanded ? ideas : ideas.slice(0, 3), ideasLoading: false, ideasError: false });
    }).catch(() => { if (!options.silent) this.setData({ ideasLoading: false, ideasError: true }); });
  },
  toggleIdeas() { const ideasExpanded = !this.data.ideasExpanded; this.setData({ ideasExpanded, visibleIdeas: ideasExpanded ? this.data.ideas : this.data.ideas.slice(0, 3) }); },
  openIdeaSheet() { this.setData({ showIdeaSheet: true }); },
  closeIdeaSheet() { if (!this.data.ideaSubmitting) this.setData({ showIdeaSheet: false }); },
  noopIdea() {},
  onIdeaInput(e) { this.setData({ ideaContent: e.detail.value }); },
  submitIdea() {
    const content = this.data.ideaContent.trim();
    if (content.length < 2) return wx.showToast({ title: '请至少输入 2 个字', icon: 'none' });
    if (this.data.ideaSubmitting) return;
    this.setData({ ideaSubmitting: true, ideaCelebrating: true });
    api.submitActivityIdea(content).then(() => {
      this._ideaSubmitTimer = setTimeout(() => {
        this.setData({ showIdeaSheet: false, ideaContent: '', ideaSubmitting: false, ideaCelebrating: false });
        wx.showToast({ title: '已提交，等待审核', icon: 'none' });
      }, 800);
    }).catch(err => {
      this.setData({ ideaSubmitting: false, ideaCelebrating: false });
      wx.showToast({ title: err.message || '提交失败', icon: 'none' });
    });
  },
  playLikeBurst(id, liked, point) {
    clearTimeout(this._likeBurstTimer);
    const info = wx.getSystemInfoSync();
    const x = Math.max(48, Math.min(info.windowWidth - 48, point.x || info.windowWidth / 2));
    const y = Math.max(70, Math.min(info.windowHeight - 60, point.y || info.windowHeight / 2));
    this.setData({ likeBurstId: 0 }, () => {
      this.setData({ likeBurstId: id, likeBurstWord: liked ? 'HEY!' : 'NO!', likeBurstStyle: `left:${x}px;top:${y}px;` });
      this._likeBurstTimer = setTimeout(() => this.setData({ likeBurstId: 0 }), 950);
    });
  },
  likeIdea(e) {
    const id = e.currentTarget.dataset.id;
    if (this.data.likingIdeaId) return;
    const item = this.data.featuredIdeas.find(entry => entry.id === id) || this.data.ideas.find(entry => entry.id === id);
    if (!item) return;
    const now = Date.now();
    if (this._lastVoteAt && now - this._lastVoteAt < 650) { wx.showToast({ title: '慢一点，再试试', icon: 'none' }); return; }
    this._lastVoteAt = now;
    const touch = (e.changedTouches && e.changedTouches[0]) || {};
    const detail = e.detail || {};
    const point = { x: Number(touch.clientX || detail.x) || 0, y: Number(touch.clientY || detail.y) || 0 };
    const desiredLiked = !item.liked;
    this.setData({ likingIdeaId: id });
    const request = desiredLiked ? api.likeActivityIdea(id) : api.unlikeActivityIdea(id);
    request.then(result => {
      const liked = typeof result.liked === 'boolean' ? result.liked : desiredLiked;
      const likes = Number(result.likes);
      const update = entry => entry.id === id ? { ...entry, liked, likes: Number.isFinite(likes) ? likes : Math.max(0, Number(entry.likes || 0) + (liked ? 1 : -1)) } : entry;
      const ideas = this.data.ideas.map(update);
      const featuredIdeas = this.data.featuredIdeas.map(update);
      this.setData({ ideas, ideaLoop: buildIdeaLoop(ideas), featuredIdeas, likingIdeaId: 0 });
      this.playLikeBurst(id, liked, point);
      this.loadIdeas({ silent: true });
    }).catch(err => {
      this.setData({ likingIdeaId: 0 });
      wx.showToast({ title: err.message || '操作失败，请重试', icon: 'none' });
      this.loadIdeas({ silent: true });
    });
  },
  onShow() {
    this.loadIdeas();
    api.getCommunityRibbon().then((items) => {
      this.setData({ ribbonItems: items });
    }).catch((err) => console.warn("首页通知加载失败:", err));
    theme.syncPageTheme(this, { withHomeAccent: true });
    nav.syncNavBar(this);
    this.loadPartySchedule();
    this.loadPartyNotice();
    if (typeof this.getTabBar === "function" && this.getTabBar()) {
      this.getTabBar().setData({ selected: 1 });
    }
    if (this.data.bubbleVisible) {
      this.setData({ bubbleOpen: true });
      this.scheduleHide();
    }
  },

  /** 拉取后台配置的报名/见面时间（首页「煤球派对」卡片文案） */
  loadPartySchedule() {
    scheduleUtil.loadSchedule().then((data) => {
      if (!data || !data.schedule) return;
      const enroll = scheduleUtil.getEnrollWindowText(data);
      const meeting = scheduleUtil.getMeetingText(data);
      if (!enroll && !meeting) return;
      this.setData({
        partyEnrollText: enroll ? `报名：${enroll}` : "",
        partyMeetingText: meeting ? `线下：${meeting}` : ""
      });
    });
  },

  /**
   * 煤球派对进度提醒：
   * 已报名且匹配成功、并且还有待处理进度（确认留座 / 待见面 / 待反馈）时，
   * 首页卡片图标抖动 + 气泡提示。
   */
  loadPartyNotice() {
    const phone = session.normalizePhone(session.getPhone());
    if (!authState.isLoggedIn() || !/^1\d{10}$/.test(phone)) {
      this.clearPartyNotice();
      return;
    }
    api
      .getTuesdayMatchResult(phone)
      .then((data) => {
        if (session.normalizePhone(session.getPhone()) !== phone) return;
        this.applyPartyNotice(data);
      })
      .catch(() => {});
  },

  applyPartyNotice(data) {
    if (!data || !data.ok || data.status !== "matched") {
      this.clearPartyNotice();
      return;
    }
    const feedback = tuesdayMatch.resolveFeedbackStep(data);
    const consentStatus = feedback.consentStatus || "";
    const notice = this.resolvePartyNotice(feedback);
    if (!notice) {
      this.clearPartyNotice();
      return;
    }
    if (this._partyNoticeTimer) {
      clearTimeout(this._partyNoticeTimer);
      this._partyNoticeTimer = null;
    }
    const wasActive = this.data.partyNoticeActive;
    this.setData({
      partyNoticeActive: true,
      partyNoticeShake: false,
      partyNoticeText: notice
    }, () => {
      // 先复位再开启，保证每次进入首页动画都会重新播放
      this._partyNoticeTimer = setTimeout(() => {
        this._partyNoticeTimer = null;
        this.setData({ partyNoticeShake: true });
      }, 60);
    });
    // 新出现提醒时轻震一下，已提醒过的不重复震动
    if (!wasActive && consentStatus === "pending") {
      wx.vibrateShort({ type: "medium" }).catch(() => {});
    }
  },

  resolvePartyNotice(feedback) {
    if (!feedback) return "";
    const status = feedback.consentStatus || "";
    if (status === "pending") return "新匹配！快去确认留座";
    if (status === "waiting_partner") return "对方还在确认中";
    if (status === "partner_rejected" || status === "rejected") return "";
    switch (feedback.step) {
      case "pairing":
        return "双方同意啦，去确认到场";
      case "waiting_arrival":
        return "等对方确认到场";
      case "meeting":
        return "见面进行中，查看座位信息";
      case "date":
        return "见面结束，去填写派对反馈";
      default:
        return status === "accepted" ? "留座已确认，查看进度" : "";
    }
  },

  clearPartyNotice() {
    if (this._partyNoticeTimer) {
      clearTimeout(this._partyNoticeTimer);
      this._partyNoticeTimer = null;
    }
    if (!this.data.partyNoticeActive && !this.data.partyNoticeShake) return;
    this.setData({
      partyNoticeActive: false,
      partyNoticeShake: false,
      partyNoticeText: ""
    });
  },

  onHide() {
    this.clearWhisperTimers();
    this.clearSwipeTimer();
    if (this._partyNoticeTimer) {
      clearTimeout(this._partyNoticeTimer);
      this._partyNoticeTimer = null;
    }
  },

  onUnload() {
    clearTimeout(this._guideTimer);
    clearTimeout(this._burstTimer);
    clearTimeout(this._likeBurstTimer);
    clearTimeout(this._ideaSubmitTimer);
    this.clearWhisperTimers();
    this.clearSwipeTimer();
    if (this._partyNoticeTimer) {
      clearTimeout(this._partyNoticeTimer);
      this._partyNoticeTimer = null;
    }
  },

  clearWhisperTimers() {
    if (this._ballTimer) {
      clearTimeout(this._ballTimer);
      this._ballTimer = null;
    }
    if (this._whisperTimer) {
      clearTimeout(this._whisperTimer);
      this._whisperTimer = null;
    }
    if (this._fadeTimer) {
      clearTimeout(this._fadeTimer);
      this._fadeTimer = null;
    }
  },

  nextQuote() {
    const quoteIndex = (this.data.quoteIndex + 1) % COAL_POSITIVE_QUOTES.length;
    this.setData({
      quoteIndex,
      quote: COAL_POSITIVE_QUOTES[quoteIndex]
    });
  },

  showBubble(withPop) {
    this.setData({
      bubbleVisible: true,
      bubbleOpen: true,
      bubbleAnim: withPop ? "pop" : "fade-in"
    });
    if (withPop) {
      this._fadeTimer = setTimeout(() => {
        if (this.data.bubbleVisible) {
          this.setData({ bubbleAnim: "" });
        }
      }, BUBBLE_FADE_MS);
    }
  },

  hideBubble(onHidden) {
    this.setData({ bubbleAnim: "fade-out", bubbleOpen: false });
    this._fadeTimer = setTimeout(() => {
      this.setData({ bubbleVisible: false, bubbleAnim: "", bubbleOpen: false });
      if (typeof onHidden === "function") onHidden();
    }, BUBBLE_FADE_MS);
  },

  scheduleHide() {
    if (this.data.whisperPaused) return;
    if (this._whisperTimer) clearTimeout(this._whisperTimer);
    this._whisperTimer = setTimeout(() => {
      this.hideBubble(() => this.scheduleShow());
    }, WHISPER_SHOW_MS);
  },

  scheduleShow() {
    if (this.data.whisperPaused) return;
    if (this._whisperTimer) clearTimeout(this._whisperTimer);
    this._whisperTimer = setTimeout(() => {
      this.nextQuote();
      this.showBubble(true);
      this.scheduleHide();
    }, WHISPER_HIDE_MS);
  },

  startWhisperCycle() {
    this.clearWhisperTimers();
    this.showBubble(true);
    this.scheduleHide();
  },

  toggleWhisper() {
    const paused = !this.data.whisperPaused;
    this.setData({ whisperPaused: paused });
    if (paused) this.clearWhisperTimers();
    else if (this.data.bubbleVisible) this.scheduleHide();
    else this.startWhisperCycle();
  },

  playBallTap() {
    if (this._ballTimer) clearTimeout(this._ballTimer);
    this.setData({ ballAnim: true });
    wx.vibrateShort({ type: "light" }).catch(() => {});
    this._ballTimer = setTimeout(() => {
      this.setData({ ballAnim: false });
    }, TAP_ANIM_MS);
  },

  onBallTap() {
    // 滑动刚结束时不再触发点击（避免滑动换色同时弹出气泡）
    if (this._swipeMoved || this._suppressTap) {
      this._suppressTap = false;
      return;
    }
    this.playBallTap();

    if (!this.data.bubbleVisible) {
      this.startWhisperCycle();
      return;
    }

    this.nextQuote();
    this.setData({ bubbleAnim: "pop" });
    this._fadeTimer = setTimeout(() => {
      if (this.data.bubbleVisible) {
        this.setData({ bubbleAnim: "" });
      }
    }, BUBBLE_FADE_MS);
    this.scheduleHide();
  },

  /* ---------- 左右滑动煤球切换主题颜色 ---------- */

  onBallTouchStart(e) {
    const touch = e && e.touches && e.touches[0];
    if (!touch) return;
    this._swipeStartX = touch.clientX;
    this._swipeStartY = touch.clientY;
    this._swipeMoved = false;
    this._swipeDx = 0;
    this.clearSwipeTimer();
  },

  onBallTouchMove(e) {
    if (this._swipeStartX == null) return;
    const touch = e && e.touches && e.touches[0];
    if (!touch) return;
    const dx = touch.clientX - this._swipeStartX;
    const dy = touch.clientY - (this._swipeStartY || 0);
    // 纵向滑动更多时视为页面滚动，不参与主题切换
    if (!this._swipeMoved && Math.abs(dy) > Math.abs(dx)) {
      this._swipeStartX = null;
      return;
    }
    if (Math.abs(dx) > 8) this._swipeMoved = true;
    if (!this._swipeMoved) return;
    const offset = Math.max(-SWIPE_MAX_PX, Math.min(SWIPE_MAX_PX, dx * 0.55));
    this._swipeDx = offset;
    this.setData({
      slideStyle: `transform: translateX(${offset}px) rotate(${offset / 18}deg);`,
      slideAnim: ""
    });
  },

  onBallTouchEnd() {
    if (this._swipeStartX == null) {
      this._swipeMoved = false;
      return;
    }
    const moved = this._swipeMoved;
    const dx = this._swipeDx || 0;
    this._swipeStartX = null;
    this._swipeMoved = false;
    this._swipeDx = 0;

    if (!moved || Math.abs(dx) < SWIPE_THRESHOLD_PX) {
      this.resetSlideStyle();
      return;
    }
    this._suppressTap = true;
    if (this.data.showSwipeHint) {
      try { wx.setStorageSync(SWIPE_HINT_KEY, true); } catch (e) {}
      this.setData({ showSwipeHint: false });
    }
    this.applySwipeTheme(dx > 0 ? -1 : 1);
  },

  onBallTouchCancel() {
    this._swipeStartX = null;
    this._swipeMoved = false;
    this._swipeDx = 0;
    this.resetSlideStyle();
  },

  resetSlideStyle() {
    this.setData({
      slideStyle: "transform: translateX(0) rotate(0deg);",
      slideAnim: "slide-back"
    });
    this.clearSwipeTimer();
    this._swipeTimer = setTimeout(() => {
      this._swipeTimer = null;
      this.setData({ slideStyle: "", slideAnim: "" });
    }, 320);
  },

  clearSwipeTimer() {
    if (this._swipeTimer) {
      clearTimeout(this._swipeTimer);
      this._swipeTimer = null;
    }
  },

  /** 按方向切换到上/下一颗煤球主题 */
  applySwipeTheme(direction) {
    const presets = coalAvatars.getCoalBallPresets();
    if (!presets.length) return;
    const current = theme.normalizeColor(theme.getThemeColor());
    let index = presets.findIndex(
      (item) => theme.normalizeColor(item.color) === current
    );
    if (index < 0) index = theme.getCoalThemeIndex();
    const nextIndex = (index + direction + presets.length) % presets.length;
    const preset = presets[nextIndex];
    if (!preset) return;

    const nextColor = theme.normalizeColor(preset.color);
    theme.applyTheme(nextColor);
    this.setData({
      customColor: nextColor,
      pageStyle: theme.toPageStyle(nextColor),
      coalBallImage: theme.getCoalBallImage(nextColor),
      themeLabel: preset.label,
      ...theme.toHomeAccentStyles(nextColor),
      slideStyle: `transform: translateX(${direction > 0 ? -26 : 26}px) rotate(0deg);`,
      slideAnim: "slide-back"
    });
    this.clearSwipeTimer();
    this._swipeTimer = setTimeout(() => {
      this._swipeTimer = null;
      this.setData({ slideStyle: "", slideAnim: "" });
    }, 320);
    wx.vibrateShort({ type: "light" }).catch(() => {});
  },

  goNeeds() {
    wx.navigateTo({ url: "/pages/needs/needs" });
  },

  goMatching() {
    const phone = session.normalizePhone(session.getPhone());
    if (!authState.isLoggedIn() || !/^1\d{10}$/.test(phone)) {
      try { wx.setStorageSync(FORCE_AUTH_SHEET_KEY, "1"); } catch (e) {}
      wx.switchTab({ url: "/pages/profile/profile" });
      return;
    }
    wx.navigateTo({ url: "/packageFriday/pages/matching/matching" });
  },

  goSelect() {
    const phone = session.normalizePhone(session.getPhone());
    if (!authState.isLoggedIn() || !/^1\d{10}$/.test(phone)) {
      try {
        wx.setStorageSync(FORCE_AUTH_SHEET_KEY, "1");
      } catch (e) {}
      wx.switchTab({ url: "/pages/profile/profile" });
      return;
    }
    this.setData({ showHeartpickEntry: true });
  },

  onHeartpickEntryClose() {
    this.setData({ showHeartpickEntry: false });
  },

  goEvents() {
    const phone = session.normalizePhone(session.getPhone());
    if (!authState.isLoggedIn() || !/^1\d{10}$/.test(phone)) {
      try { wx.setStorageSync(FORCE_AUTH_SHEET_KEY, "1"); } catch (e) {}
      wx.switchTab({ url: "/pages/profile/profile" });
      return;
    }
    wx.switchTab({ url: "/pages/events/events" });
  }
});
