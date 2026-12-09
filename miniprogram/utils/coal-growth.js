/**
 * 煤球成长 — 本地发放 + 异步同步服务端（减少接口往返）
 *
 * 成长来源（本地 award，再 push 等级/经验到服务端）：
 * - cabin_chat / chat_turn  煤球小屋每轮 +8（日上限 64，与 8 次聊天配额对齐）
 * - activity_join   报名活动 +15
 * - activity_create 发起活动 +25
 * - activity_checkin 活动签到 +12
 * - tuesday_enroll  煤球派对报名 +20
 * - tuesday_matched 煤球派对成功 +30
 *
 * 查询：优先本地缓存；冷启动可 GET /api/coal/growth
 * 同步：PUT/POST /api/coal/growth/sync { coalLevel, coalXp }
 */
const XP_PER_LEVEL = 100;
const GROWTH_CACHE_PREFIX = "coal_growth_v1_";
const DAILY_XP_PREFIX = "coal_growth_daily_xp_v1_";
const SYNC_DEBOUNCE_MS = 1200;

const EVENTS = {
  cabin_chat: { xp: 8, dailyCap: 64 },
  chat_turn: { xp: 8, dailyCap: 64 },
  activity_join: { xp: 15 },
  activity_create: { xp: 25 },
  activity_checkin: { xp: 12 },
  tuesday_enroll: { xp: 20 },
  tuesday_matched: { xp: 30 }
};

const LEVEL_TITLES = [
  { min: 1, max: 1, title: "刚出生的小煤团", short: "小煤团", emoji: "🌱" },
  { min: 2, max: 2, title: "会打滚的煤球", short: "打滚中", emoji: "🐾" },
  { min: 3, max: 3, title: "暖呼呼团子", short: "暖团子", emoji: "🔥" },
  { min: 4, max: 4, title: "人间小太阳", short: "小太阳", emoji: "☀️" },
  { min: 5, max: 99, title: "煤球星球长", short: "星球长", emoji: "👑" }
];

let _syncTimer = null;
let _syncPending = null;

function growthCacheKeys(memberId, phone) {
  const mid = String(memberId || "").trim();
  const ph = String(phone || "").trim();
  const keys = [];
  if (ph) keys.push(`${GROWTH_CACHE_PREFIX}${ph}`);
  if (mid) keys.push(`${GROWTH_CACHE_PREFIX}${mid}`);
  if (!keys.length) keys.push(`${GROWTH_CACHE_PREFIX}anon`);
  return keys;
}

function saveGrowthCache(memberId, phone, growth) {
  if (!growth) return;
  const payload = {
    coalLevel: normalizeLevel(growth.coalLevel),
    coalXp: normalizeXp(growth.coalXp),
    savedAt: Date.now()
  };
  growthCacheKeys(memberId, phone).forEach((key) => {
    try {
      wx.setStorageSync(key, payload);
    } catch (e) {}
  });
}

function loadGrowthCache(memberId, phone) {
  const keys = growthCacheKeys(memberId, phone);
  let best = null;
  for (let i = 0; i < keys.length; i++) {
    try {
      const raw = wx.getStorageSync(keys[i]);
      if (!raw || raw.coalLevel == null) continue;
      const row = {
        coalLevel: normalizeLevel(raw.coalLevel),
        coalXp: normalizeXp(raw.coalXp)
      };
      if (
        !best ||
        row.coalLevel > best.coalLevel ||
        (row.coalLevel === best.coalLevel && row.coalXp > best.coalXp)
      ) {
        best = row;
      }
    } catch (e) {}
  }
  return best;
}

function isFresherGrowth(next, prev) {
  if (!next) return false;
  if (!prev) return true;
  const nLv = normalizeLevel(next.coalLevel);
  const pLv = normalizeLevel(prev.coalLevel);
  if (nLv !== pLv) return nLv > pLv;
  return normalizeXp(next.coalXp) >= normalizeXp(prev.coalXp);
}

function toTotalXp(level, xp) {
  return (normalizeLevel(level) - 1) * XP_PER_LEVEL + normalizeXp(xp);
}

function getCalendarDayKey(now) {
  const d = now || new Date();
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(d);
  } catch (e) {
    const shifted = new Date(d.getTime() + 8 * 3600 * 1000);
    return shifted.toISOString().slice(0, 10);
  }
}

function dailyXpKey(memberId, phone, eventType, dayKey) {
  const id = String(memberId || phone || "anon").trim();
  return `${DAILY_XP_PREFIX}${id}_${eventType}_${dayKey}`;
}

function getDailyXpEarned(memberId, phone, eventType) {
  const dayKey = getCalendarDayKey();
  try {
    const raw = wx.getStorageSync(dailyXpKey(memberId, phone, eventType, dayKey));
    const n = parseInt(raw, 10);
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch (e) {
    return 0;
  }
}

function addDailyXpEarned(memberId, phone, eventType, gained) {
  const dayKey = getCalendarDayKey();
  const key = dailyXpKey(memberId, phone, eventType, dayKey);
  const next = getDailyXpEarned(memberId, phone, eventType) + Math.max(0, gained);
  try {
    wx.setStorageSync(key, next);
  } catch (e) {}
  return next;
}

function normalizeLevel(level) {
  const n = parseInt(level, 10);
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

function normalizeXp(xp) {
  const n = parseInt(xp, 10);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(n, XP_PER_LEVEL - 1);
}

function getLevelTitle(level) {
  const lv = normalizeLevel(level);
  const row = LEVEL_TITLES.find((item) => lv >= item.min && lv <= item.max);
  return row ? `${row.title} ${row.emoji}` : LEVEL_TITLES[0].title + " " + LEVEL_TITLES[0].emoji;
}

function getLevelTitleShort(level) {
  const lv = normalizeLevel(level);
  const row = LEVEL_TITLES.find((item) => lv >= item.min && lv <= item.max);
  return row ? row.short : "小煤团";
}

function getLevelEmoji(level) {
  const lv = normalizeLevel(level);
  const row = LEVEL_TITLES.find((item) => lv >= item.min && lv <= item.max);
  return row ? row.emoji : "🌱";
}

function getLevelTier(level) {
  const lv = normalizeLevel(level);
  if (lv >= 5) return 5;
  if (lv >= 4) return 4;
  if (lv >= 3) return 3;
  if (lv >= 2) return 2;
  return 1;
}

function applyXpDelta(level, xp, gained) {
  let coalLevel = normalizeLevel(level);
  let coalXp = normalizeXp(xp) + Math.max(0, parseInt(gained, 10) || 0);
  let leveledUp = 0;
  while (coalXp >= XP_PER_LEVEL) {
    coalXp -= XP_PER_LEVEL;
    coalLevel += 1;
    leveledUp += 1;
  }
  return { coalLevel, coalXp, leveledUp };
}

function formatGrowthPayload(raw) {
  if (!raw) {
    return {
      coalLevel: 1,
      coalXp: 0,
      xpPerLevel: XP_PER_LEVEL,
      levelTitle: getLevelTitle(1),
      levelTitleShort: getLevelTitleShort(1),
      levelEmoji: getLevelEmoji(1),
      levelTier: 1,
      xpToNext: XP_PER_LEVEL,
      leveledUp: 0,
      xpGained: 0
    };
  }
  const coalLevel = normalizeLevel(
    raw.coalLevel != null ? raw.coalLevel : raw.level
  );
  const coalXp = normalizeXp(raw.coalXp != null ? raw.coalXp : raw.xp);
  const xpGained =
    parseInt(raw.xpGained != null ? raw.xpGained : raw.xpAwarded, 10) || 0;
  const leveledUp =
    parseInt(raw.leveledUp, 10) ||
    (raw.leveledUp === true ? 1 : 0) ||
    0;
  return {
    coalLevel,
    coalXp,
    xpPerLevel: raw.xpPerLevel || XP_PER_LEVEL,
    levelTitle: raw.levelTitle || getLevelTitle(coalLevel),
    levelTitleShort: raw.levelTitleShort || getLevelTitleShort(coalLevel),
    levelEmoji: raw.levelEmoji || getLevelEmoji(coalLevel),
    levelTier: raw.levelTier || getLevelTier(coalLevel),
    xpToNext: raw.xpToNext != null ? raw.xpToNext : XP_PER_LEVEL - coalXp,
    leveledUp,
    xpGained,
    skipped: !!(raw.skipped || (raw.awarded === false && !xpGained)),
    awarded: raw.awarded !== false && xpGained > 0
  };
}

function resolveIdentity(identity) {
  if (identity && (identity.memberId || identity.phone)) {
    return {
      memberId: identity.memberId || "",
      phone: identity.phone || ""
    };
  }
  try {
    const session = require("./session");
    return {
      memberId: session.getMemberId() || "",
      phone: session.getPhone() || ""
    };
  } catch (e) {
    return { memberId: "", phone: "" };
  }
}

function readCurrentGrowth(identity) {
  const id = resolveIdentity(identity);
  const cached = loadGrowthCache(id.memberId, id.phone);
  if (cached) return formatGrowthPayload(cached);
  try {
    const app = getApp();
    if (app && app.globalData) {
      return formatGrowthPayload({
        coalLevel: app.globalData.coalLevel || 1,
        coalXp: app.globalData.coalXp || 0
      });
    }
  } catch (e) {}
  return formatGrowthPayload(null);
}

function syncToApp(app, growth, identity) {
  if (!app || !growth) return growth;
  const payload = formatGrowthPayload(growth);
  if (typeof app.setCoalStats === "function") {
    app.setCoalStats(payload.coalLevel, payload.coalXp);
  } else if (app.globalData) {
    app.globalData.coalLevel = payload.coalLevel;
    app.globalData.coalXp = payload.coalXp;
  }
  const id = resolveIdentity(identity);
  if (id.memberId || id.phone) {
    saveGrowthCache(id.memberId, id.phone, payload);
  }
  return payload;
}

function notifyGrowth(payload, opts) {
  if (!payload || !opts || !opts.toast) return;
  const delay = Math.max(0, parseInt(opts.toastDelay, 10) || 0);
  const show = () => {
    if (payload.leveledUp > 0) {
      wx.showToast({
        title: `升级 Lv.${payload.coalLevel}`,
        icon: "none",
        duration: 2200
      });
    } else if (payload.xpGained > 0) {
      wx.showToast({
        title: `经验 +${payload.xpGained}`,
        icon: "none",
        duration: 1600
      });
    }
  };
  if (delay > 0) setTimeout(show, delay);
  else show();
}

function applyGrowthResponse(growth, opts) {
  opts = opts || {};
  if (!growth || growth.ok === false) return null;
  const hasLevel =
    growth.coalLevel != null ||
    growth.level != null ||
    growth.coalXp != null ||
    growth.xp != null;
  if ((growth.skipped || growth.awarded === false) && !hasLevel) return null;

  let app = opts.app;
  if (!app) {
    try {
      app = getApp();
    } catch (e) {
      app = null;
    }
  }

  const incoming = formatGrowthPayload(growth);
  if (opts.protectFresher !== false && app && app.globalData) {
    const current = {
      coalLevel: app.globalData.coalLevel || 1,
      coalXp: app.globalData.coalXp || 0
    };
    if (
      !incoming.xpGained &&
      !isFresherGrowth(incoming, current) &&
      (current.coalXp > 0 || current.coalLevel > 1)
    ) {
      const kept = formatGrowthPayload(current);
      if (typeof opts.onSync === "function") {
        try {
          opts.onSync(kept);
        } catch (e) {}
      }
      return kept;
    }
  }

  const payload = syncToApp(app, incoming, opts.identity);
  if (typeof opts.onSync === "function") {
    try {
      opts.onSync(payload);
    } catch (e) {}
  }
  notifyGrowth(payload, opts);
  return payload;
}

function applyFromApiResult(res, opts) {
  if (!res || !res.growth) return null;
  return applyGrowthResponse(res.growth, opts);
}

/**
 * 本地发放经验（立即更新缓存 / globalData）
 * @returns {object} formatGrowthPayload
 */
function awardLocal(eventType, opts) {
  opts = opts || {};
  const type = String(eventType || "").trim();
  const rule = EVENTS[type];
  if (!rule) {
    return formatGrowthPayload({
      ...readCurrentGrowth(opts.identity),
      skipped: true,
      xpGained: 0
    });
  }

  const id = resolveIdentity(opts.identity);
  const before = readCurrentGrowth(id);
  let xpGain = rule.xp;
  if (rule.dailyCap != null) {
    const earned = getDailyXpEarned(id.memberId, id.phone, type);
    if (earned >= rule.dailyCap) {
      const capped = formatGrowthPayload({
        ...before,
        skipped: true,
        xpGained: 0,
        awarded: false
      });
      capped.capReached = true;
      return capped;
    }
    xpGain = Math.min(rule.xp, rule.dailyCap - earned);
  }
  if (xpGain <= 0) {
    const capped = formatGrowthPayload({
      ...before,
      skipped: true,
      xpGained: 0,
      awarded: false
    });
    capped.capReached = true;
    return capped;
  }

  const after = applyXpDelta(before.coalLevel, before.coalXp, xpGain);
  addDailyXpEarned(id.memberId, id.phone, type, xpGain);

  let app = opts.app;
  if (!app) {
    try {
      app = getApp();
    } catch (e) {
      app = null;
    }
  }
  const payload = formatGrowthPayload({
    coalLevel: after.coalLevel,
    coalXp: after.coalXp,
    xpGained: xpGain,
    leveledUp: after.leveledUp,
    awarded: true
  });
  syncToApp(app, payload, id);
  if (typeof opts.onSync === "function") {
    try {
      opts.onSync(payload);
    } catch (e) {}
  }
  notifyGrowth(payload, opts);

  if (opts.push !== false) {
    schedulePushToServer(opts.api, id, payload);
  }
  return payload;
}

function buildSyncBody(identity, growth) {
  const id = resolveIdentity(identity);
  const g = formatGrowthPayload(growth || readCurrentGrowth(id));
  return {
    memberId: id.memberId || undefined,
    phone: id.phone || undefined,
    coalLevel: g.coalLevel,
    coalXp: g.coalXp,
    level: g.coalLevel,
    xp: g.coalXp
  };
}

function pushToServerNow(api, identity, growth) {
  const id = resolveIdentity(identity);
  if (!id.memberId && !id.phone) return Promise.resolve(null);
  if (!api || typeof api.syncCoalGrowth !== "function") return Promise.resolve(null);
  const body = buildSyncBody(id, growth);
  return api
    .syncCoalGrowth(body)
    .then((res) => {
      if (res && res.ok !== false) {
        applyGrowthResponse(
          { ok: true, ...(res.coalLevel != null ? res : body) },
          { identity: id, toast: false, protectFresher: true }
        );
      }
      return res;
    })
    .catch((err) => {
      console.warn("[coal-growth] push:", err);
      return null;
    });
}

function schedulePushToServer(api, identity, growth) {
  const id = resolveIdentity(identity);
  _syncPending = {
    api: api || (_syncPending && _syncPending.api) || null,
    identity: id,
    growth: growth || readCurrentGrowth(id)
  };
  if (!_syncPending.api) {
    try {
      _syncPending.api = require("./api");
    } catch (e) {
      return;
    }
  }
  if (_syncTimer) clearTimeout(_syncTimer);
  _syncTimer = setTimeout(() => {
    _syncTimer = null;
    const job = _syncPending;
    _syncPending = null;
    if (!job) return;
    pushToServerNow(job.api, job.identity, job.growth);
  }, SYNC_DEBOUNCE_MS);
}

function flushPushToServer(api, identity) {
  if (_syncTimer) {
    clearTimeout(_syncTimer);
    _syncTimer = null;
  }
  const job = _syncPending;
  _syncPending = null;
  const id = resolveIdentity(identity || (job && job.identity));
  const growth = (job && job.growth) || readCurrentGrowth(id);
  return pushToServerNow(api || (job && job.api), id, growth);
}

/**
 * 拉取服务端成长；本地更新优先时不会被更低值覆盖
 */
function fetchAndSync(api, identity, opts) {
  opts = opts || {};
  const id = resolveIdentity(identity);
  const app = opts.app || (typeof getApp === "function" ? getApp() : null);

  const applyCache = () => {
    const cached = loadGrowthCache(id.memberId, id.phone);
    if (cached) {
      return applyGrowthResponse(
        { ok: true, ...cached },
        {
          app,
          identity: id,
          toast: false,
          onSync: opts.onSync,
          protectFresher: false
        }
      );
    }
    if (app && app.globalData) {
      return formatGrowthPayload({
        coalLevel: app.globalData.coalLevel || 1,
        coalXp: app.globalData.coalXp || 0
      });
    }
    return null;
  };

  // 默认先展示本地；仅明确 force 时才打 GET（减少接口）
  const localFirst = applyCache();
  if (!opts.forceRemote) {
    if (localFirst && typeof opts.onSync === "function") {
      try {
        opts.onSync(localFirst);
      } catch (e) {}
    }
    if (!opts.pullRemote) {
      return Promise.resolve(localFirst);
    }
  }

  if (!id.memberId && !id.phone) {
    return Promise.resolve(localFirst);
  }
  if (!api || typeof api.getCoalGrowth !== "function") {
    return Promise.resolve(localFirst);
  }

  const fetchOnce = (qid) => api.getCoalGrowth(qid);
  const primary = id.phone
    ? { memberId: "", phone: id.phone }
    : { memberId: id.memberId, phone: "" };
  const fallback =
    id.memberId && id.phone
      ? { memberId: id.memberId, phone: id.phone }
      : null;

  return fetchOnce(primary)
    .catch((err) => {
      if (fallback) {
        console.warn("[coal-growth] phone fetch failed, retry with memberId:", err);
        return fetchOnce(fallback);
      }
      throw err;
    })
    .then((res) => {
      const payload = applyGrowthResponse(res, {
        app,
        identity: id,
        toast: !!opts.toast,
        toastDelay: opts.toastDelay,
        onSync: opts.onSync,
        protectFresher: opts.protectFresher !== false
      });
      return payload || localFirst;
    })
    .catch((err) => {
      console.warn("[coal-growth] fetch:", err);
      return localFirst;
    });
}

function avatarFrameStyle(color) {
  const accent = String(color || "#8B5E3C").trim();
  return `inset 0 0 0 3rpx ${accent}55`;
}

module.exports = {
  XP_PER_LEVEL,
  EVENTS,
  normalizeLevel,
  normalizeXp,
  getLevelTitle,
  getLevelTitleShort,
  getLevelEmoji,
  getLevelTier,
  applyXpDelta,
  toTotalXp,
  formatGrowthPayload,
  resolveIdentity,
  readCurrentGrowth,
  syncToApp,
  applyGrowthResponse,
  applyFromApiResult,
  awardLocal,
  buildSyncBody,
  pushToServerNow,
  schedulePushToServer,
  flushPushToServer,
  fetchAndSync,
  saveGrowthCache,
  loadGrowthCache,
  isFresherGrowth,
  avatarFrameStyle
};
