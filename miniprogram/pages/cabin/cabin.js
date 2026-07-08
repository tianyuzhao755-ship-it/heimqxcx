const api = require("../../utils/api");
const theme = require("../../utils/theme");
const nav = require("../../utils/nav");
const session = require("../../utils/session");
const memberSession = require("../../utils/member-session");
const coalAi = require("../../utils/coal-ai-chat");
const coalUsageCache = require("../../utils/coal-usage-cache");
const coalGrowth = require("../../utils/coal-growth");
const chatPrompts = require("../../utils/coal-chat-prompts");
const { getLevelTitle, SWEET_QUOTES, CABIN_MATCH_TIPS } = require("../../utils/quotes");

const CHAT_DAILY_LIMIT = 8;

const BUBBLE_SHOW_MS = 9000;
const BUBBLE_HIDE_MS = 4500;
const BUBBLE_FADE_MS = 420;
const PRESS_MS = 600;
const TAP_ANIM_MS = 520;
const CHAT_HISTORY_TURNS = coalAi.MAX_HISTORY || 8;

const LOCAL_FORTUNE_POOL = [
  {
    title: "中吉 · 暖洋洋奶茶日",
    luckRate: 72,
    description:
      "有些细微的美好正在发生。今天你可能会在角落里发现一颗好看的花草，或者得到陌生人一个暖心的微笑。小煤球为你加油！",
    suggestion: "适合在发现活动里浏览有趣的桌游或户外局，哪怕只围观也很棒！"
  },
  {
    title: "大吉 · 抖毛翻滚日",
    luckRate: 92,
    description:
      "今天的小煤球超级蓬松！你的好运像蒲公英一样散开，勇敢去匹配新朋友吧，他们都准备好拥抱你了！",
    suggestion: "今天适合主动打个招呼，或者报名一场轻松的活动。"
  }
];

function clipChatMsg(content, maxLen) {
  const t = String(content || "").trim();
  if (!t) return "";
  return t.length <= maxLen ? t : t.slice(0, maxLen) + "…";
}

function buildHistoryForApi(chatHistory) {
  return (chatHistory || [])
    .filter((h) => h.id !== "welcome" && !h.streaming && String(h.content || "").trim())
    .slice(-CHAT_HISTORY_TURNS)
    .map((h) => ({
      role: h.role === "user" ? "user" : "assistant",
      content: clipChatMsg(
        h.content,
        h.role === "user" ? 180 : 100
      )
    }));
}

function validateChatMessage(raw) {
  const text = String(raw || "").trim();
  if (!text) return { ok: false, hint: "先输入点什么吧" };
  if (text.length < 2) return { ok: false, hint: "再多说几个字，煤球才能听懂" };
  if (!/[\u4e00-\u9fa5a-zA-Z0-9]/.test(text)) {
    return { ok: false, hint: "试试用中文或英文描述你的心情" };
  }
  return { ok: true, text };
}

function sanitizeCoalReply(text) {
  const cleaned = coalAi.dedupeReplyText(String(text || "").trim());
  if (!cleaned) return "";
  if (cleaned.length > 320) return cleaned.slice(0, 320) + "…";
  return cleaned;
}

function defaultWelcomeMessage() {
  return {
    id: "welcome",
    role: "coal",
    content:
      "嗨，我是小煤球 🖤 随便聊——今天的心情、最近在忙什么、想认识什么样的人… 聊得越多，我越懂你，周二匹配也会帮你推得更准~\n\n不知道说什么？点下面的话题卡片（每周期可选一次），我帮你打开话匣子。"
  };
}

Page({
  data: {
    tabs: [
      { id: "chat", name: "煤球小屋 🏠" },
      { id: "fortune", name: "今日运势 🔮" },
      { id: "suggest", name: "提个建议 📝" }
    ],
    activeTab: "chat",
    coalLevel: 1,
    coalXp: 0,
    levelTitle: "",
    pageStyle: "",
    coalBallImage: theme.getCoalBallImage(theme.getThemeColor()),
    ballGlowStyle: "",
    navStyle: "",
    bubbleVisible: false,
    bubbleOpen: false,
    bubbleAnim: "",
    bubbleText: "",
    bubbleMode: "tip",
    tipIndex: 0,
    ballAnim: false,
    isPressing: false,
    chatHistory: [defaultWelcomeMessage()],
    chatInput: "",
    chatLoading: false,
    chatQuotaLimit: CHAT_DAILY_LIMIT,
    chatQuotaUsed: 0,
    chatQuotaRemaining: 0,
    chatQuotaLoaded: false,
    chatLimitReached: false,
    chatNeedsIdentity: false,
    chatScrollHeight: 0,
    chatPrompts: [],
    chatPromptAnim: "",
    showChatPrompts: false,
    scrollTo: "",
    moods: ["平和", "疲惫", "焦虑", "期待", "快乐"],
    selectedMood: "平和",
    fortune: null,
    fortuneLoading: false,
    fortuneDrawnToday: false,
    fortuneDayKey: "",
    suggestInput: "",
    suggestLoading: false,
    suggestSubmitted: false
  },

  onLoad() {
    nav.syncNavBar(this);
    theme.syncPageTheme(this, { withHomeAccent: true });
    this.syncCoalStats();
    this._cycleStarted = false;
    this._chatPromptUsedFromServer = false;
  },

  onReady() {
    this.layoutChatScroll();
  },

  onShow() {
    theme.syncPageTheme(this, { withHomeAccent: true });
    nav.syncNavBar(this);
    this.syncCoalGrowthFromServer();
    if (!this._cycleStarted) {
      this._cycleStarted = true;
      // 气泡轮播已关闭
      // this.startWhisperCycle();
    }
    this.layoutChatScroll();
    this.hydrateFortuneFromCache();
    this.bootstrapCabin();
  },

  bootstrapCabin() {
    this._chatHistoryLoaded = false;
    this._chatPromptUsedFromServer = false;
    return memberSession
      .resolveMember(api)
      .then((resolved) => {
        if (resolved && resolved.memberId) {
          this._memberId = resolved.memberId;
        } else {
          this._memberId = session.getMemberId() || "";
        }
        this._chatPhone = session.getPhone();
        return this.loadCoalUsage();
      })
      .then(() => this.loadCoalPersona(true))
      .catch(() => {
        this._memberId = session.getMemberId() || "";
        this._chatPhone = session.getPhone();
        return this.loadCoalUsage().then(() => this.loadCoalPersona(true));
      });
  },

  isChatPromptUsedToday(extra, dayKey) {
    const hasIdentity = !!(extra && (extra.memberId || extra.phone));
    if (this._chatPromptUsedFromServer) return true;
    if (!hasIdentity) return false;
    return coalUsageCache.isChatPromptUsed(extra.memberId, extra.phone, dayKey);
  },

  hydrateFortuneFromCache() {
    const extra = this.getChatExtra();
    const dayKey = coalUsageCache.getFortuneDayKey();
    const cached = coalUsageCache.loadTodayFortune(extra.memberId, extra.phone, dayKey);
    if (!cached) return;
    this.setData({
      fortune: cached,
      fortuneDrawnToday: true,
      fortuneDayKey: dayKey,
      selectedMood: cached.mood || this.data.selectedMood
    });
  },

  refreshChatPrompts() {
    if (this.data.activeTab !== "chat") return;
    if (!coalUsageCache.isFortunePeriodUnlocked()) {
      this.setData({ showChatPrompts: false, chatPrompts: [] });
      wx.nextTick(() => this.layoutChatScroll());
      return;
    }
    if (this.data.chatLimitReached || this.data.chatLoading || this.data.chatNeedsIdentity) {
      this.setData({ showChatPrompts: false, chatPrompts: [] });
      return;
    }
    const extra = this.getChatExtra();
    const dayKey = coalUsageCache.getFortuneDayKey();
    if (this.isChatPromptUsedToday(extra, dayKey)) {
      this.setData({ showChatPrompts: false, chatPrompts: [] });
      wx.nextTick(() => this.layoutChatScroll());
      return;
    }
    const next = chatPrompts.pickRandomPrompts(chatPrompts.VISIBLE_COUNT, []);
    this.setData({
      chatPrompts: next,
      showChatPrompts: true,
      chatPromptAnim: "pop-in"
    });
    if (this._promptAnimTimer) clearTimeout(this._promptAnimTimer);
    this._promptAnimTimer = setTimeout(() => {
      this.setData({ chatPromptAnim: "" });
    }, 420);
    wx.nextTick(() => this.layoutChatScroll());
  },

  onChatPromptTap(e) {
    const text = e.currentTarget.dataset.text;
    if (!text || this.data.chatLoading || this.data.chatLimitReached) return;
    const extra = this.getChatExtra();
    const dayKey = coalUsageCache.getFortuneDayKey();
    this._chatPromptUsedFromServer = true;
    if (extra.memberId || extra.phone) {
      coalUsageCache.markChatPromptUsed(extra.memberId, extra.phone, dayKey);
      api.markCoalChatPromptUsed({ ...extra, dayKey }).catch((err) => {
        console.warn("[cabin] mark chat prompt used:", err);
      });
    }
    this.setData(
      {
        chatInput: text,
        showChatPrompts: false,
        chatPrompts: []
      },
      () => this.layoutChatScroll()
    );
    wx.vibrateShort({ type: "light" }).catch(() => {});
    wx.showToast({ title: "已填入，可修改后发送", icon: "none", duration: 1600 });
  },

  applyUsageSummary(summary) {
    if (!summary) return;
    const chat = summary.chat || {};
    const fortuneInfo = summary.fortune || {};
    const chatPromptInfo = summary.chatPrompt || {};
    const fortuneDayKey =
      summary.fortuneDayKey || fortuneInfo.dayKey || chatPromptInfo.dayKey || coalUsageCache.getFortuneDayKey();
    const extra = this.getChatExtra();
    this._chatPromptUsedFromServer = !!chatPromptInfo.used;
    if (chatPromptInfo.used && (extra.memberId || extra.phone)) {
      coalUsageCache.markChatPromptUsed(extra.memberId, extra.phone, fortuneDayKey);
    }
    let fortune = fortuneInfo.fortune || null;
    if (!fortune && fortuneDayKey) {
      fortune = coalUsageCache.loadTodayFortune(extra.memberId, extra.phone, fortuneDayKey);
    }
    if (fortuneInfo.drawn && fortune) {
      coalUsageCache.saveTodayFortune(extra.memberId, extra.phone, fortuneDayKey, fortune);
    }
    const needsIdentity = !!chat.needsIdentity;
    const limit = chat.limit != null ? chat.limit : CHAT_DAILY_LIMIT;
    const used = chat.used || 0;
    const remaining = needsIdentity
      ? 0
      : chat.remaining != null
        ? chat.remaining
        : Math.max(0, limit - used);
    const limitReached = !needsIdentity && remaining <= 0;
    const patch = {
      chatQuotaLimit: limit,
      chatQuotaUsed: used,
      chatQuotaRemaining: remaining,
      chatQuotaLoaded: true,
      chatNeedsIdentity: needsIdentity,
      chatLimitReached: limitReached,
      fortuneDrawnToday: !!fortuneInfo.drawn,
      fortuneDayKey: fortuneDayKey
    };
    if (fortuneInfo.drawn && fortune) {
      patch.fortune = fortune;
      if (fortune.mood) patch.selectedMood = fortune.mood;
    } else if (!fortuneInfo.drawn) {
      patch.fortune = null;
    }
    this.setData(patch, () => {
      if (limitReached) {
        this.setData({ showChatPrompts: false, chatPrompts: [] });
      } else if (this.data.activeTab === "chat") {
        this.refreshChatPrompts();
      }
      if (this.data.activeTab === "fortune") {
        this.layoutChatScroll();
      }
    });
  },

  loadCoalUsage() {
    const extra = this.getChatExtra();
    const tryLoad = (params) =>
      api
        .getCoalUsage(params)
        .then((res) => this.applyUsageSummary(res))
        .catch((err) => {
          console.warn("[cabin] load usage:", err);
          if (this.data.activeTab === "chat") this.refreshChatPrompts();
        });

    if (extra.memberId || extra.phone) {
      return tryLoad(extra);
    }
    return memberSession
      .resolveMember(api)
      .then((resolved) => {
        if (resolved && resolved.memberId) this._memberId = resolved.memberId;
        return tryLoad(this.getChatExtra());
      })
      .catch(() => tryLoad({ phone: session.getPhone(), memberId: session.getMemberId() }));
  },

  loadCoalPersona(force) {
    const app = getApp();
    const level = app.globalData.coalLevel || 1;
    const levelTitle = getLevelTitle(level);
    const phone = session.getPhone();
    this._chatPhone = phone;

    const applyPersona = (persona) => {
      this._coalSystemPromptCompact =
        (persona && persona.systemPromptCompact) ||
        coalAi.defaultSystemPrompt(level, levelTitle);
      this._coalSystemPrompt = (persona && persona.systemPrompt) || this._coalSystemPromptCompact;
    };

    const memberIdFromSession = session.getMemberId() || "";
    if (this._memberId || memberIdFromSession) {
      this._memberId = this._memberId || memberIdFromSession;
    }

    if (!force) {
      const cached = coalAi.loadPersonaCache(this._memberId, level);
      if (cached) {
        applyPersona(cached);
        return this.loadChatHistory(this._memberId);
      }
    }

    return memberSession
      .resolveMember(api)
      .then((resolved) => {
        if (resolved && resolved.memberId) {
          this._memberId = resolved.memberId;
        } else {
          this._memberId = session.getMemberId() || "";
        }
        const memberId = this._memberId;
        return api
          .getCoalChatPersona({
            memberId,
            phone,
            level,
            levelTitle
          })
          .then((persona) => {
            coalAi.savePersonaCache(memberId, level, persona || {});
            applyPersona(persona);
            return this.loadChatHistory(memberId);
          });
      })
      .catch(() => {
        this._memberId = session.getMemberId() || "";
        applyPersona(null);
        return this.loadChatHistory(this._memberId);
      });
  },

  loadChatHistory(memberId) {
    const extra = this.getChatExtra();
    const dayKey = coalUsageCache.getFortuneDayKey();
    const applyRows = (rows) => {
      if (!rows.length) {
        this.setData({ chatHistory: [defaultWelcomeMessage()] }, () => {
          this.layoutChatScroll();
          if (this.data.activeTab === "chat") this.refreshChatPrompts();
        });
        return;
      }
      const chatHistory = rows
        .filter((m) => String(m.content || m.text || "").trim())
        .map((m) => ({
          id: String(m.id || `${m.role}-${m.createdAt || Date.now()}`),
          role: m.role === "user" ? "user" : "coal",
          content:
            m.role === "user"
              ? m.content || m.text
              : coalAi.dedupeReplyText(m.content || m.text),
          createdAt: m.createdAt
        }));
      this.setData({ chatHistory }, () => {
        this.layoutChatScroll();
        if (this.data.activeTab === "chat") this.refreshChatPrompts();
      });
      if (extra.memberId || extra.phone) {
        coalUsageCache.saveTodayChatHistory(extra.memberId, extra.phone, dayKey, chatHistory);
      }
    };

    if (!extra.memberId && !extra.phone) {
      const cached = coalUsageCache.loadTodayChatHistory("", session.getPhone(), dayKey);
      if (cached && cached.length) applyRows(cached);
      else this.setData({ chatHistory: [defaultWelcomeMessage()] });
      return Promise.resolve();
    }

    this._loadedChatMemberId = extra.memberId || "";
    this._chatHistoryLoaded = true;
    return api
      .getChatHistory(extra)
      .then((res) => {
        const rows = (res && res.messages) || [];
        if (!rows.length) {
          const cached = coalUsageCache.loadTodayChatHistory(extra.memberId, extra.phone, dayKey);
          if (cached && cached.length) {
            applyRows(cached);
            return;
          }
          applyRows([]);
          return;
        }
        applyRows(rows);
      })
      .catch((err) => {
        console.warn("[cabin] load history:", err);
        const cached = coalUsageCache.loadTodayChatHistory(extra.memberId, extra.phone, dayKey);
        if (cached && cached.length) applyRows(cached);
      });
  },

  persistChatTurn(userMessage, assistantMessage) {
    const userText = String(userMessage || "").trim();
    const assistantText = sanitizeCoalReply(assistantMessage);
    if (!userText || !assistantText) return Promise.resolve(null);
    const extra = this.getChatExtra();
    if (!extra.memberId && !extra.phone) return Promise.resolve(null);
    return api
      .appendChatTurn({
        ...extra,
        userMessage: userText,
        assistantMessage: assistantText,
        sessionId: extra.memberId || extra.phone
      })
      .then((res) => {
        const dayKey = coalUsageCache.getFortuneDayKey();
        coalUsageCache.saveTodayChatHistory(extra.memberId, extra.phone, dayKey, this.data.chatHistory);
        return res;
      })
      .catch((err) => {
        console.warn("[cabin] persist turn:", err);
        const dayKey = coalUsageCache.getFortuneDayKey();
        coalUsageCache.saveTodayChatHistory(extra.memberId, extra.phone, dayKey, this.data.chatHistory);
        wx.showToast({ title: "聊天记录同步失败，已本地保存", icon: "none", duration: 2200 });
        return null;
      });
  },

  getChatExtra() {
    return {
      memberId: this._memberId || session.getMemberId(),
      phone: this._chatPhone || session.getPhone()
    };
  },

  maybeExtractChatInsights() {
    if (!this._chatSessionDirty) return;
    this._chatSessionDirty = false;
    const memberId = this._memberId || session.getMemberId();
    if (!memberId) return;

    api
      .extractCoalChatInsights({
        memberId,
        phone: this._chatPhone || session.getPhone()
      })
      .catch((err) => console.warn("[cabin] extract insights:", err));
  },

  layoutChatScroll() {
    if (this.data.activeTab !== "chat") return;
    wx.nextTick(() => {
      const query = wx.createSelectorQuery().in(this);
      query.select(".chat-panel").boundingClientRect();
      query.select(".chat-tip-card").boundingClientRect();
      query.select(".chat-compose").boundingClientRect();
      query.exec((res) => {
        const panel = res && res[0];
        const tip = res && res[1];
        const compose = res && res[2];
        if (!panel || panel.height <= 0) return;
        const tipH = tip && tip.height ? tip.height : 0;
        const composeH = compose && compose.height ? compose.height : 0;
        const scrollH = Math.floor(panel.height - tipH - composeH - 12);
        if (scrollH > 80 && scrollH !== this.data.chatScrollHeight) {
          this.setData({ chatScrollHeight: scrollH });
        }
      });
    });
  },

  onHide() {
    this.clearBubbleTimers();
    this.maybeExtractChatInsights();
  },

  onUnload() {
    this.clearBubbleTimers();
    this.clearStreamFlush();
    this.maybeExtractChatInsights();
    if (this.pressTimer) clearTimeout(this.pressTimer);
  },

  clearBubbleTimers() {
    if (this._whisperTimer) {
      clearTimeout(this._whisperTimer);
      this._whisperTimer = null;
    }
    if (this._fadeTimer) {
      clearTimeout(this._fadeTimer);
      this._fadeTimer = null;
    }
    if (this.pressTimer) {
      clearTimeout(this.pressTimer);
      this.pressTimer = null;
    }
  },

  buildLevelLine() {
    const { coalLevel, coalXp, levelTitle } = this.data;
    return `Lv.${coalLevel} ${levelTitle} · 默契 ${coalXp}/100`;
  },

  buildTipPool() {
    const levelLine = this.buildLevelLine();
    const tips = CABIN_MATCH_TIPS.slice();
    tips[0] = `${levelLine}\n${tips[0]}`;
    return tips;
  },

  nextTip() {
    const pool = this.buildTipPool();
    const tipIndex = (this.data.tipIndex + 1) % pool.length;
    this.setData({
      tipIndex,
      bubbleMode: "tip",
      bubbleText: pool[tipIndex]
    });
  },

  showBubble(withPop, options) {
    options = options || {};
    const pool = this.buildTipPool();
    const mode = options.mode || "tip";
    let tipIndex = this.data.tipIndex;
    if (options.tipIndex !== undefined) {
      tipIndex = options.tipIndex;
    } else if (mode === "tip") {
      tipIndex = tipIndex % pool.length;
    }
    const text =
      options.text !== undefined
        ? options.text
        : pool[tipIndex >= 0 ? tipIndex : 0] || pool[0];
    this.setData({
      bubbleVisible: true,
      bubbleOpen: true,
      bubbleAnim: withPop ? "pop" : "fade-in",
      bubbleMode: mode,
      bubbleText: text,
      tipIndex: mode === "tip" ? tipIndex : this.data.tipIndex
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
    if (this._whisperTimer) clearTimeout(this._whisperTimer);
    this._whisperTimer = setTimeout(() => {
      this.hideBubble(() => this.scheduleShow());
    }, BUBBLE_SHOW_MS);
  },

  scheduleShow() {
    if (this._whisperTimer) clearTimeout(this._whisperTimer);
    this._whisperTimer = setTimeout(() => {
      this.setData({ bubbleMode: "tip" });
      this.nextTip();
      this.showBubble(true);
      this.scheduleHide();
    }, BUBBLE_HIDE_MS);
  },

  startWhisperCycle() {
    this.clearBubbleTimers();
    this.setData({ tipIndex: 0, bubbleMode: "tip" });
    this.showBubble(true, { tipIndex: 0, mode: "tip" });
    this.scheduleHide();
  },

  syncCoalStats() {
    const app = getApp();
    const level = app.globalData.coalLevel || 1;
    this.setData({
      coalLevel: level,
      coalXp: app.globalData.coalXp || 0,
      levelTitle: coalGrowth.getLevelTitle(level)
    });
    if (this.data.bubbleVisible && this.data.bubbleMode === "tip" && this.data.tipIndex === 0) {
      const pool = this.buildTipPool();
      this.setData({ bubbleText: pool[0] });
    }
  },

  syncCoalGrowthFromServer() {
    const extra = this.getChatExtra();
    if (!extra.memberId && !extra.phone) {
      this.syncCoalStats();
      return Promise.resolve();
    }
    return api
      .getCoalGrowth(extra)
      .then((res) => this.applyGrowthFromServer(res))
      .catch((err) => {
        console.warn("[cabin] coal growth:", err);
        this.syncCoalStats();
      });
  },

  goBack() {
    wx.switchTab({ url: "/pages/home/home" });
  },

  switchTab(e) {
    const id = e.currentTarget.dataset.id;
    this.setData({ activeTab: id }, () => {
      if (id === "chat") {
        this.layoutChatScroll();
        this.loadCoalUsage().then(() => this.refreshChatPrompts());
      }
      if (id === "fortune") this.loadCoalUsage();
    });
  },

  /*
  playBallTap() {
    if (this._ballTimer) clearTimeout(this._ballTimer);
    this.setData({ ballAnim: true });
    wx.vibrateShort({ type: "light" }).catch(() => {});
    this._ballTimer = setTimeout(() => {
      this.setData({ ballAnim: false });
    }, TAP_ANIM_MS);
  },

  onBallTap() {
    if (this._skipNextTap) {
      this._skipNextTap = false;
      return;
    }
    this.playBallTap();
    this.clearBubbleTimers();

    if (!this.data.bubbleVisible) {
      this.startWhisperCycle();
      return;
    }

    this.nextTip();
    this.setData({ bubbleAnim: "pop", bubbleMode: "tip" });
    this._fadeTimer = setTimeout(() => {
      if (this.data.bubbleVisible) {
        this.setData({ bubbleAnim: "" });
      }
    }, BUBBLE_FADE_MS);
    this.scheduleHide();
  },

  onPressStart() {
    if (this.pressTimer) clearTimeout(this.pressTimer);
    this.setData({ isPressing: true });
    this.pressTimer = setTimeout(() => {
      this.pressTimer = null;
      this._skipNextTap = true;
      this.clearBubbleTimers();
      const quote = SWEET_QUOTES[Math.floor(Math.random() * SWEET_QUOTES.length)];
      this.setData({ isPressing: false });
      this.showBubble(true, { text: quote, mode: "rua" });
      this.scheduleHide();
      wx.vibrateShort({ type: "medium" }).catch(() => {});
    }, PRESS_MS);
  },

  onPressEnd() {
    if (this.pressTimer) {
      clearTimeout(this.pressTimer);
      this.pressTimer = null;
    }
    if (this.data.isPressing) {
      this.setData({ isPressing: false });
    }
  },
  */

  onChatInput(e) {
    this.setData({ chatInput: e.detail.value });
  },

  clearStreamFlush() {
    if (this._streamFlush) {
      clearTimeout(this._streamFlush);
      this._streamFlush = null;
    }
    this._streamPending = null;
  },

  updateStreamingMessage(msgId, content) {
    this._streamPending = { id: msgId, content: String(content || "") };
    if (this._streamFlush) return;
    this._streamFlush = setTimeout(() => {
      this._streamFlush = null;
      const pending = this._streamPending;
      if (!pending) return;
      const chatHistory = this.data.chatHistory.map((h) =>
        h.id === pending.id ? { ...h, content: pending.content } : h
      );
      this.setData({ chatHistory, scrollTo: `msg-${pending.id}` }, () => {
        this.layoutChatScroll();
      });
    }, 72);
  },

  applyGrowthFromServer(growth) {
    if (!growth) return;
    const payload = coalGrowth.formatGrowthPayload(growth);
    const app = getApp();
    coalGrowth.syncToApp(app, payload);
    this.setData({
      coalLevel: payload.coalLevel,
      coalXp: payload.coalXp,
      levelTitle: payload.levelTitle
    });
    if (payload.leveledUp > 0) {
      wx.showToast({
        title: `升级 Lv.${payload.coalLevel}`,
        icon: "none",
        duration: 2200
      });
    }
  },

  finalizeCoalReply(coalMsgId, text, growth) {
    this.clearStreamFlush();
    const app = getApp();
    let reply = sanitizeCoalReply(text);
    if (!reply || reply.length < 2) {
      reply = "嗯嗯，我在听～再跟我说说？";
    }
    const chatHistory = this.data.chatHistory.map((h) =>
      h.id === coalMsgId ? { ...h, role: "coal", content: reply, streaming: false } : h
    );
    this.setData(
      {
        chatHistory,
        chatLoading: false,
        scrollTo: `msg-${coalMsgId}`
      },
      () => {
        this.layoutChatScroll();
      }
    );
    if (growth) {
      this.applyGrowthFromServer(growth);
    } else {
      this.syncCoalStats();
    }
  },

  failCoalReply(coalMsgId, err) {
    this.clearStreamFlush();
    console.warn("[cabin] coal chat failed:", err);
    const chatHistory = this.data.chatHistory.filter((h) => h.id !== coalMsgId);
    this.setData({ chatHistory, chatLoading: false });
    const msg = err && err.message ? String(err.message) : "";
    let hint = "煤球暂时没连上，请稍后再试";
    if (/AI_MODEL_NOT_SUPPORTED|ModelNotEnabled/i.test(msg)) {
      hint = "请在云开发控制台启用大模型";
    } else if (/EXCEED_TOKEN|QUOTA|quota/i.test(msg)) {
      hint = "大模型 Token 余量不足，请购买资源包";
    } else if (/CHAT_DAILY_LIMIT|次数已用完/i.test(msg)) {
      hint = "今日聊天次数已用完，明日早上 9:00 再来吧";
      this.setData({ chatLimitReached: true, chatQuotaRemaining: 0 });
    }
    wx.showToast({ title: hint, icon: "none", duration: 2800 });
  },

  fallbackApiChat(message, level, levelTitle, coalMsgId) {
    const extra = this.getChatExtra();
    const history = buildHistoryForApi(this.data.chatHistory);
    return api
      .chat(message, history, level, levelTitle, extra)
      .then((res) => {
        this.finalizeCoalReply(coalMsgId, res.text, res.growth);
        this.loadCoalUsage();
      })
      .catch((err) => this.failCoalReply(coalMsgId, err));
  },

  sendChat() {
    const validated = validateChatMessage(this.data.chatInput);
    if (!validated.ok) {
      if (validated.hint) wx.showToast({ title: validated.hint, icon: "none" });
      return;
    }
    if (this.data.chatLoading) return;
    if (this.data.chatNeedsIdentity) {
      wx.showToast({ title: "请先授权手机号后再聊天", icon: "none", duration: 2400 });
      return;
    }
    if (this.data.chatLimitReached || this.data.chatQuotaRemaining <= 0) {
      wx.showToast({ title: "今日聊天次数已用完，明日早上 9:00 再来吧", icon: "none", duration: 2800 });
      return;
    }
    const message = validated.text;
    const app = getApp();
    const level = app.globalData.coalLevel || 1;
    const levelTitle = getLevelTitle(level);
    this._chatSessionDirty = true;
    const historyForCoal = buildHistoryForApi(this.data.chatHistory).map((h) => ({
      role: h.role === "user" ? "user" : "coal",
      content: h.content
    }));
    const userMsg = { id: String(Date.now()), role: "user", content: message };
    const coalMsgId = String(Date.now() + 1);
    const coalPlaceholder = { id: coalMsgId, role: "coal", content: "", streaming: true };
    this.setData({
      chatHistory: [...this.data.chatHistory, userMsg, coalPlaceholder],
      chatInput: "",
      chatLoading: true,
      scrollTo: `msg-${coalMsgId}`
    }, () => {
      this.layoutChatScroll();
    });

    const onDelta = (full) => this.updateStreamingMessage(coalMsgId, full);

    if (coalAi.isCloudAiReady()) {
      coalAi
        .streamCoalChat({
          message,
          history: historyForCoal,
          level,
          levelTitle,
          systemPrompt: this._coalSystemPrompt,
          systemPromptCompact: this._coalSystemPromptCompact,
          onDelta
        })
        .then((text) => {
          return this.persistChatTurn(message, text).then((res) => {
            this.finalizeCoalReply(coalMsgId, text, res && res.growth);
            return this.loadCoalUsage();
          });
        })
        .catch((err) => {
          console.warn("[cabin] wx.cloud AI fallback to /api/chat:", err);
          this.fallbackApiChat(message, level, levelTitle, coalMsgId);
        });
      return;
    }

    this.fallbackApiChat(message, level, levelTitle, coalMsgId);
  },

  selectMood(e) {
    if (this.data.fortuneDrawnToday) return;
    this.setData({ selectedMood: e.currentTarget.dataset.mood, fortune: null });
  },

  getFortune() {
    if (this.data.fortuneLoading) return;
    if (this.data.fortuneDrawnToday) {
      wx.showToast({ title: "今日已占卜，明日早上 9:00 再来吧", icon: "none" });
      return;
    }
    this.setData({ fortuneLoading: true });

    const finishFortune = (fortune, alreadyDrawn) => {
      const extra = this.getChatExtra();
      const dayKey = this.data.fortuneDayKey || coalUsageCache.getFortuneDayKey();
      if (dayKey && fortune) {
        coalUsageCache.saveTodayFortune(extra.memberId, extra.phone, dayKey, fortune);
      }
      this.setData({
        fortune,
        fortuneLoading: false,
        fortuneDrawnToday: true,
        selectedMood: (fortune && fortune.mood) || this.data.selectedMood
      });
      if (alreadyDrawn) {
        wx.showToast({ title: "今日签文已为你保留", icon: "none" });
      }
      this.loadCoalUsage();
    };

    const run = (extra) =>
      api
        .fortune(this.data.selectedMood, extra)
        .then((fortune) => {
          if (!fortune || fortune.error) {
            throw new Error((fortune && fortune.error) || "占卜失败");
          }
          finishFortune(fortune, !!fortune.alreadyDrawn);
        })
        .catch((err) => {
          console.warn("[cabin] fortune failed:", err);
          const msg = String((err && err.message) || "");
          if (/已占卜|FORTUNE_ALREADY_DRAWN/i.test(msg)) {
            this.loadCoalUsage();
            wx.showToast({ title: "今日已占卜，明日早上 9:00 再来吧", icon: "none" });
            this.setData({ fortuneLoading: false });
            return;
          }
          const tpl =
            LOCAL_FORTUNE_POOL[Math.floor(Math.random() * LOCAL_FORTUNE_POOL.length)];
          finishFortune(
            {
              ...tpl,
              mood: this.data.selectedMood,
              fallback: true
            },
            false
          );
          wx.showToast({ title: "网络不稳，已展示本地签文", icon: "none", duration: 2200 });
        });

    const extra = this.getChatExtra();
    if (extra.memberId || extra.phone) {
      run(extra);
      return;
    }

    memberSession
      .resolveMember(api)
      .then((resolved) => {
        if (resolved && resolved.memberId) this._memberId = resolved.memberId;
        const next = this.getChatExtra();
        if (next.memberId || next.phone) return run(next);
        return run({ phone: session.getPhone(), memberId: session.getMemberId() });
      })
      .catch(() => run({ phone: session.getPhone(), memberId: session.getMemberId() }));
  },

  onSuggestInput(e) {
    this.setData({ suggestInput: e.detail.value, suggestSubmitted: false });
  },

  sendSuggest() {
    const suggestion = this.data.suggestInput.trim();
    if (!suggestion || this.data.suggestLoading) return;
    this.setData({ suggestLoading: true, suggestSubmitted: false });
    api
      .suggest(suggestion, this.getChatExtra())
      .then(() => {
        this.setData({ suggestInput: "", suggestLoading: false, suggestSubmitted: true });
        wx.showToast({ title: "提交成功", icon: "success" });
      })
      .catch(() => {
        this.setData({ suggestLoading: false });
        wx.showToast({ title: "提交失败", icon: "none" });
      });
  }
});
