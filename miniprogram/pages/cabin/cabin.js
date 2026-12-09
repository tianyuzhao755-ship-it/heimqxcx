const api = require("../../utils/api");
const theme = require("../../utils/theme");
const nav = require("../../utils/nav");
const session = require("../../utils/session");
const memberSession = require("../../utils/member-session");
const coalAi = require("../../utils/coal-ai-chat");
const coalMatchPool = require("../../utils/coal-match-pool");
const coalUsageCache = require("../../utils/coal-usage-cache");
const coalGrowth = require("../../utils/coal-growth");
const chatPrompts = require("../../utils/coal-chat-prompts");
const { getLevelTitle, SWEET_QUOTES, CABIN_MATCH_TIPS } = require("../../utils/quotes");

/** 本地每日聊天次数上限（仅本机 Storage，0:00 刷新） */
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

function clipChatMsg(content, maxLen, preferTail) {
  const t = String(content || "").trim();
  if (!t) return "";
  if (t.length <= maxLen) return t;
  // 煤球回复常是「共鸣在前、引导在后」，截断时优先保留尾部引导
  if (preferTail) return "…" + t.slice(-(maxLen - 1));
  return t.slice(0, maxLen) + "…";
}

function buildHistoryForApi(chatHistory) {
  return (chatHistory || [])
    .filter((h) => h.id !== "welcome" && !h.streaming && String(h.content || "").trim())
    .slice(-CHAT_HISTORY_TURNS)
    .map((h) => {
      const isUser = h.role === "user";
      return {
        role: isUser ? "user" : "assistant",
        content: clipChatMsg(h.content, isUser ? 200 : 180, !isUser)
      };
    });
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
  const raw = String(text || "").trim();
  if (!raw) return "";
  let cleaned = raw;
  try {
    if (coalAi && typeof coalAi.dedupeReplyText === "function") {
      cleaned = coalAi.dedupeReplyText(raw) || raw;
    }
  } catch (e) {
    cleaned = raw;
  }
  if (cleaned.length > 320) return cleaned.slice(0, 320) + "…";
  return cleaned;
}

function isVagueCoalFallback(text) {
  const t = String(text || "").trim();
  if (!t) return true;
  if (t.length < 12) return true;
  return /^(嗯嗯，我在听|嗯嗯，煤球听懂了|我在呢|听起来你最近挺不容易|煤球觉得你已经在很努力|收到啦～不评判)/.test(
    t
  );
}

function pickBestCoalReply(...candidates) {
  let best = "";
  for (let i = 0; i < candidates.length; i += 1) {
    const cleaned = sanitizeCoalReply(candidates[i]);
    if (!cleaned || isVagueCoalFallback(cleaned)) continue;
    if (cleaned.length > best.length) best = cleaned;
  }
  return best;
}

function defaultWelcomeMessage() {
  return {
    id: "welcome",
    role: "coal",
    content:
      "嗨，我是小煤球 🖤 随便聊——今天的心情、最近在忙什么、想认识什么样的人… 聊得越多，我越懂你~\n\n不知道说什么？点「话题卡」帮你起个话头～"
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
    chatQuotaRemaining: CHAT_DAILY_LIMIT,
    chatQuotaLoaded: true,
    chatLimitReached: false,
    chatNeedsIdentity: false,
    chatScrollHeight: 0,
    chatPrompts: [],
    chatPromptAnim: "",
    showChatPrompts: false,
    chatPromptsAvailable: false,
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
    // 煤球小屋已隐藏（config.ENABLE_CABIN = false）：直接返回上一页，不渲染小屋内容
    try {
      const config = require("../../utils/config");
      if (!config.isCabinEnabled()) {
        wx.navigateBack({
          delta: 1,
          fail: () => wx.switchTab({ url: "/pages/home/home" })
        });
        return;
      }
    } catch (e) {}

    nav.syncNavBar(this);
    theme.syncPageTheme(this, { withHomeAccent: true });
    this.syncCoalStats();
    this._cycleStarted = false;
    // 本地次数同步读取，不依赖网络
    this.applyLocalChatQuota();
  },

  onReady() {
    this.layoutChatScroll();
  },

  onShow() {
    theme.syncPageTheme(this, { withHomeAccent: true });
    nav.syncNavBar(this);
    try {
      coalAi.clearCloudAiFailure();
      coalAi.initCloud();
    } catch (e) {}
    this.applyLocalChatQuota();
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

  /** 今日聊天次数：仅本地 Storage，每日 0:00 自动恢复 */
  applyLocalChatQuota() {
    const extra = this.getChatExtra();
    const needsIdentity = !(extra.memberId || extra.phone);
    const usage = coalUsageCache.getChatUsage(extra.memberId, extra.phone, CHAT_DAILY_LIMIT);
    const limitReached = !needsIdentity && usage.limitReached;
    this.setData(
      {
        chatQuotaLimit: usage.limit,
        chatQuotaUsed: needsIdentity ? 0 : usage.used,
        chatQuotaRemaining: needsIdentity ? usage.limit : usage.remaining,
        chatQuotaLoaded: true,
        chatNeedsIdentity: needsIdentity,
        chatLimitReached: limitReached
      },
      () => {
        if (needsIdentity || limitReached) {
          this.setData({
            showChatPrompts: false,
            chatPrompts: [],
            chatPromptsAvailable: false
          });
        } else if (this.data.activeTab === "chat") {
          this.refreshChatPromptsAvailability();
        }
      }
    );
  },

  consumeLocalChatQuota() {
    const extra = this.getChatExtra();
    coalUsageCache.consumeChatUsage(extra.memberId, extra.phone, CHAT_DAILY_LIMIT);
    this.applyLocalChatQuota();
  },

  refundLocalChatQuota() {
    const extra = this.getChatExtra();
    const usage = coalUsageCache.getChatUsage(extra.memberId, extra.phone, CHAT_DAILY_LIMIT);
    if (usage.used > 0) {
      coalUsageCache.setChatUsage(extra.memberId, extra.phone, usage.used - 1, usage.dayKey);
    }
    this.applyLocalChatQuota();
  },

  onResetChatQuota() {
    if (this.data.chatNeedsIdentity) {
      wx.showToast({ title: "请先授权手机号", icon: "none" });
      return;
    }
    if (this.data.chatLoading) {
      wx.showToast({ title: "请等本轮回答结束", icon: "none" });
      return;
    }
    wx.showModal({
      title: "重置今日次数",
      content: `将今日聊天次数恢复为 ${CHAT_DAILY_LIMIT} 次，确认重置？`,
      confirmText: "重置",
      cancelText: "取消",
      success: (res) => {
        if (!res.confirm) return;
        const extra = this.getChatExtra();
        coalUsageCache.resetChatUsage(extra.memberId, extra.phone, CHAT_DAILY_LIMIT);
        this.applyLocalChatQuota();
        wx.showToast({ title: "次数已重置", icon: "none" });
      }
    });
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

  refreshChatPromptsAvailability() {
    if (this.data.activeTab !== "chat") return;
    if (this.data.chatLimitReached || this.data.chatNeedsIdentity) {
      this.setData({
        chatPromptsAvailable: false,
        showChatPrompts: false
      });
      wx.nextTick(() => this.layoutChatScroll());
      return;
    }
    const next =
      this.data.chatPrompts && this.data.chatPrompts.length
        ? this.data.chatPrompts
        : chatPrompts.pickRandomPrompts(chatPrompts.VISIBLE_COUNT, [], this._tagGaps);
    this.setData({
      chatPrompts: next,
      chatPromptsAvailable: true
    });
    wx.nextTick(() => this.layoutChatScroll());
  },

  toggleChatPrompts() {
    if (this.data.chatLoading || this.data.chatLimitReached || this.data.chatNeedsIdentity) {
      return;
    }
    if (this.data.showChatPrompts) {
      this.setData({ showChatPrompts: false, chatPromptAnim: "" }, () => this.layoutChatScroll());
      return;
    }
    const next = chatPrompts.pickRandomPrompts(chatPrompts.VISIBLE_COUNT, [], this._tagGaps);
    this.setData({
      chatPrompts: next,
      chatPromptsAvailable: true,
      showChatPrompts: true,
      chatPromptAnim: "pop-in"
    });
    if (this._promptAnimTimer) clearTimeout(this._promptAnimTimer);
    this._promptAnimTimer = setTimeout(() => {
      this.setData({ chatPromptAnim: "" });
    }, 420);
    wx.nextTick(() => this.layoutChatScroll());
  },

  onRefreshChatPrompts() {
    if (this.data.chatLoading || this.data.chatLimitReached || this.data.chatNeedsIdentity) {
      return;
    }
    const exclude = (this.data.chatPrompts || []).map((p) => p.text);
    const next = chatPrompts.pickRandomPrompts(chatPrompts.VISIBLE_COUNT, exclude, this._tagGaps);
    this.setData(
      {
        chatPrompts: next,
        chatPromptsAvailable: true,
        showChatPrompts: true,
        chatPromptAnim: "pop-in"
      },
      () => this.layoutChatScroll()
    );
    if (this._promptAnimTimer) clearTimeout(this._promptAnimTimer);
    this._promptAnimTimer = setTimeout(() => {
      this.setData({ chatPromptAnim: "" });
    }, 420);
    wx.vibrateShort({ type: "light" }).catch(() => {});
  },

  onChatPromptTap(e) {
    const text = e.currentTarget.dataset.text;
    if (!text || this.data.chatLoading || this.data.chatLimitReached) return;
    this.setData(
      {
        chatInput: text,
        showChatPrompts: false,
        chatPromptAnim: ""
      },
      () => this.layoutChatScroll()
    );
    wx.vibrateShort({ type: "light" }).catch(() => {});
    wx.showToast({ title: "已填入，可修改后发送", icon: "none", duration: 1600 });
  },

  applyUsageSummary(summary) {
    if (!summary) return;
    const fortuneInfo = summary.fortune || {};
    const fortuneDayKey =
      summary.fortuneDayKey || fortuneInfo.dayKey || coalUsageCache.getFortuneDayKey();
    const extra = this.getChatExtra();
    // 聊天次数仅本地记录，这里只同步运势
    let fortune = fortuneInfo.fortune || null;
    if (!fortune && fortuneDayKey) {
      fortune = coalUsageCache.loadTodayFortune(extra.memberId, extra.phone, fortuneDayKey);
    }
    if (fortuneInfo.drawn && fortune) {
      coalUsageCache.saveTodayFortune(extra.memberId, extra.phone, fortuneDayKey, fortune);
    }
    const patch = {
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
      this.applyLocalChatQuota();
      if (this.data.activeTab === "fortune") {
        this.layoutChatScroll();
      }
    });
  },

  loadCoalUsage() {
    this.applyLocalChatQuota();
    const extra = this.getChatExtra();
    const tryLoad = (params) =>
      api
        .getCoalUsage(params)
        .then((res) => this.applyUsageSummary(res))
        .catch((err) => {
          console.warn("[cabin] load usage:", err);
          this.applyLocalChatQuota();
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
      .catch(() => {
        this.applyLocalChatQuota();
        return tryLoad({ phone: session.getPhone(), memberId: session.getMemberId() });
      });
  },

  /** 本地人设提示词 + 话题缺口（与后端规则同步，不请求 /api/chat/persona） */
  loadCoalPersona() {
    const app = getApp();
    const level = app.globalData.coalLevel || 1;
    const levelTitle = getLevelTitle(level);
    this._chatPhone = session.getPhone();

    const memberIdFromSession = session.getMemberId() || "";
    if (this._memberId || memberIdFromSession) {
      this._memberId = this._memberId || memberIdFromSession;
    }

    const applyPersona = (persona) => {
      this._coalSystemPromptCompact =
        (persona && persona.systemPromptCompact) ||
        coalAi.defaultSystemPrompt(level, levelTitle);
      this._coalSystemPrompt = (persona && persona.systemPrompt) || this._coalSystemPromptCompact;
      this._coalMemberContext = (persona && persona.memberContext) || null;
      this._tagGaps = (persona && persona.tagGaps) || this._tagGaps || null;
    };

    return memberSession
      .resolveMember(api)
      .then((resolved) => {
        if (resolved && resolved.memberId) {
          this._memberId = resolved.memberId;
        } else {
          this._memberId = session.getMemberId() || "";
        }
        applyPersona(
          coalAi.buildLocalPersona(
            level,
            levelTitle,
            resolved && resolved.member
          )
        );
        return this.loadChatHistory(this._memberId);
      })
      .catch(() => {
        this._memberId = session.getMemberId() || "";
        applyPersona(coalAi.buildLocalPersona(level, levelTitle));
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
          if (this.data.activeTab === "chat") this.refreshChatPromptsAvailability();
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
        if (this.data.activeTab === "chat") this.refreshChatPromptsAvailability();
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
    coalGrowth.flushPushToServer(api, this.getChatExtra());
  },

  onUnload() {
    this.clearBubbleTimers();
    this.maybeExtractChatInsights();
    coalGrowth.flushPushToServer(api, this.getChatExtra());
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
    const extra = this.getChatExtra();
    const cached = coalGrowth.loadGrowthCache(extra.memberId, extra.phone);
    const level = cached ? cached.coalLevel : app.globalData.coalLevel || 1;
    const xp = cached ? cached.coalXp : app.globalData.coalXp || 0;
    if (cached) {
      coalGrowth.syncToApp(app, { coalLevel: level, coalXp: xp }, extra);
    }
    this.setData({
      coalLevel: level,
      coalXp: xp,
      levelTitle: coalGrowth.getLevelTitle(level)
    });
    if (this.data.bubbleVisible && this.data.bubbleMode === "tip" && this.data.tipIndex === 0) {
      const pool = this.buildTipPool();
      this.setData({ bubbleText: pool[0] });
    }
  },

  syncCoalGrowthFromServer() {
    const extra = this.getChatExtra();
    // 默认只读本地，避免多余 GET；冷启动可 forceRemote
    return coalGrowth
      .fetchAndSync(api, extra, {
        toast: false,
        pullRemote: false,
        onSync: (payload) => {
          if (!payload) return;
          this.setData({
            coalLevel: payload.coalLevel,
            coalXp: payload.coalXp,
            levelTitle: payload.levelTitle
          });
        }
      })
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
        this.loadCoalUsage().then(() => this.refreshChatPromptsAvailability());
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

  applyLocalGrowth(payload) {
    if (!payload) return;
    this.setData({
      coalLevel: payload.coalLevel,
      coalXp: payload.coalXp,
      levelTitle: payload.levelTitle || coalGrowth.getLevelTitle(payload.coalLevel)
    });
    this.notifyProfileGrowth(payload);
  },

  /** 聊天成功后本地发经验；入库时附带同步，离开页再 flush */
  awardCabinChatGrowth() {
    const extra = this.getChatExtra();
    return coalGrowth.awardLocal("cabin_chat", {
      identity: extra,
      api,
      toast: true,
      toastDelay: 400,
      push: false,
      onSync: (payload) => this.applyLocalGrowth(payload)
    });
  },

  notifyProfileGrowth(payload) {
    if (!payload) return;
    try {
      const pages = getCurrentPages();
      for (let i = pages.length - 1; i >= 0; i--) {
        const page = pages[i];
        if (
          page &&
          page.route === "pages/profile/profile" &&
          typeof page.applyCoalGrowth === "function"
        ) {
          page.applyCoalGrowth(payload);
          break;
        }
      }
    } catch (e) {}
  },

  finalizeCoalReply(coalMsgId, text, growth, options) {
    let reply = pickBestCoalReply(text) || sanitizeCoalReply(text);
    if (!reply || reply.length < 2) {
      reply = "煤球刚才没说清，你再说一遍好不好？";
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
        const extra = this.getChatExtra();
        const dayKey = coalUsageCache.getFortuneDayKey();
        coalUsageCache.saveTodayChatHistory(extra.memberId, extra.phone, dayKey, chatHistory);
      }
    );
    // 经验一律本地发放；/api/chat 服务端也会记一轮，同步时只升不降
    if (!options || !options.skipLocalAward) {
      this.awardCabinChatGrowth();
    }
  },

  failCoalReply(coalMsgId, err) {
    console.warn("[cabin] coal chat failed:", err);
    const chatHistory = this.data.chatHistory.filter((h) => h.id !== coalMsgId);
    this.setData({ chatHistory, chatLoading: false });
    this.refundLocalChatQuota();
    const msg = err && err.message ? String(err.message) : "";
    const code = err && (err.code || (err.response && err.response.error));
    let hint = msg && msg.length <= 40 && !/^[A-Z][A-Z0-9_]+$/.test(msg)
      ? msg
      : "煤球暂时没连上，请稍后再试";
    if (code === "IDENTITY_REQUIRED" || /IDENTITY|授权手机|手机号/i.test(msg)) {
      hint = "请先授权手机号后再聊天";
    } else if (/EXCEED_TOKEN|QUOTA|quota|CLOUD_AI_CONFIG|ACTION_FORBIDDEN|WX_CLOUD/i.test(msg + String(code || ""))) {
      hint = "煤球脑瓜暂时短路，请稍后再试";
    }
    wx.showToast({ title: hint, icon: "none", duration: 2800 });
  },

  /** 优先 wx.cloud（成长计划 hunyuan-exp）；人设本地；匹配库问题先拉脱敏统计 */
  requestCoalChat(message, history, level, levelTitle, coalMsgId) {
    const extra = this.getChatExtra();
    if (!extra.memberId && !extra.phone) {
      this.failCoalReply(coalMsgId, new Error("请先授权手机号后再聊天"));
      return Promise.resolve();
    }
    const requestId = coalMsgId;
    const onDelta = (full) => {
      if (this._chatRequestId !== requestId) return;
      const text = sanitizeCoalReply(full);
      if (!text) return;
      const chatHistory = this.data.chatHistory.map((h) =>
        h.id === coalMsgId ? { ...h, content: text, streaming: true } : h
      );
      this.setData({ chatHistory, scrollTo: `msg-${coalMsgId}` });
    };

    const finishOk = (text) => {
      if (this._chatRequestId !== requestId) return;
      this.finalizeCoalReply(coalMsgId, text, null);
      coalGrowth.schedulePushToServer(api, extra);
      api
        .appendChatTurn({
          ...extra,
          userMessage: message,
          assistantMessage: text,
          sessionId: extra.memberId || extra.phone,
          skipGrowthAward: true
        })
        .catch((err) => console.warn("[cabin] persist turn:", err));
    };

    const loadMatchPoolPrompt = () => {
      if (!coalMatchPool.looksLikeMatchPoolQuestion(message)) {
        return Promise.resolve("");
      }
      return api
        .getCoalMatchPoolSummary(extra)
        .then((res) => {
          const resolved = coalMatchPool.resolveMatchPoolForAi(res);
          if (!resolved.ok) {
            console.warn("[cabin] match-pool incomplete:", resolved.reason, res);
          } else {
            console.log("[cabin] match-pool ready:", resolved.reason, resolved.publicSpeak);
          }
          return resolved.promptBlock || "";
        })
        .catch((err) => {
          console.warn("[cabin] match-pool-summary:", err);
          return coalMatchPool.buildSafeEmptyPrompt();
        });
    };

    if (coalAi.isCloudAiReady()) {
      return loadMatchPoolPrompt()
        .then((matchPoolPrompt) =>
          coalAi.streamCoalChat({
            message,
            history,
            level,
            levelTitle,
            memberContext: this._coalMemberContext,
            systemPrompt: this._coalSystemPrompt,
            systemPromptCompact: this._coalSystemPromptCompact,
            matchPoolPrompt,
            onDelta
          })
        )
        .then((text) => {
          const apiText = sanitizeCoalReply(text);
          if (!apiText) throw new Error("WX_CLOUD_AI_EMPTY");
          finishOk(apiText);
        })
        .catch((err) => {
          console.warn("[cabin] wx.cloud AI fallback to /api/chat:", err);
          return this.requestBackendChat(message, history, level, levelTitle, coalMsgId);
        });
    }

    return this.requestBackendChat(message, history, level, levelTitle, coalMsgId);
  },

  requestBackendChat(message, history, level, levelTitle, coalMsgId) {
    const extra = this.getChatExtra();
    const requestId = coalMsgId;
    return api
      .chat(message, history, level, levelTitle, extra)
      .then((res) => {
        if (this._chatRequestId !== requestId) return;
        const reason = String((res && res.reason) || "");
        // 个人版服务端 HTTP 调 AI 不可用：套话不算成功，避免空耗每日次数
        if (
          res &&
          res.fallback &&
          /CLOUD_AI_CONFIG|ACTION_FORBIDDEN|CLOUD_AI_EMPTY|EXCEED_TOKEN/i.test(reason)
        ) {
          const err = new Error(reason || "CLOUD_AI_CONFIG_MISSING");
          err.code = reason || "CLOUD_AI_CONFIG_MISSING";
          throw err;
        }
        const apiText = sanitizeCoalReply(res && res.text);
        if (!apiText) {
          throw new Error((res && res.reason) || (res && res.error) || "CLOUD_AI_EMPTY");
        }
        if (res && res.fallback) {
          console.warn("[cabin] backend AI fallback:", res.reason);
        }
        this.finalizeCoalReply(coalMsgId, apiText, null);
        coalGrowth.schedulePushToServer(api, extra);
      })
      .catch((err) => {
        if (this._chatRequestId !== requestId) return;
        this.failCoalReply(coalMsgId, err);
      });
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
    this.applyLocalChatQuota();
    if (this.data.chatLimitReached || this.data.chatQuotaRemaining <= 0) {
      wx.showToast({ title: "今日聊天次数已用完，明天 0:00 恢复", icon: "none", duration: 2800 });
      return;
    }
    const message = validated.text;
    this.consumeLocalChatQuota();
    const app = getApp();
    const level = app.globalData.coalLevel || 1;
    const levelTitle = getLevelTitle(level);
    this._chatSessionDirty = true;
    // 先取历史再插入本轮，避免把当前 user 消息重复塞进 history
    const history = buildHistoryForApi(this.data.chatHistory);
    const userMsg = { id: String(Date.now()), role: "user", content: message };
    const coalMsgId = String(Date.now() + 1);
    const coalPlaceholder = { id: coalMsgId, role: "coal", content: "", streaming: true };
    this.setData(
      {
        chatHistory: [...this.data.chatHistory, userMsg, coalPlaceholder],
        chatInput: "",
        chatLoading: true,
        scrollTo: `msg-${coalMsgId}`
      },
      () => {
        this.layoutChatScroll();
      }
    );

    this._chatRequestId = coalMsgId;
    this.requestCoalChat(message, history, level, levelTitle, coalMsgId);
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
