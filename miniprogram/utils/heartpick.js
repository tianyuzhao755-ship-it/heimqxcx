const { getApiBase } = require("./config");
const mediaUrl = require("./media-url");
const memberAccess = require("./member-access");

const TAG_LIST = [
  { id: "slow", label: "慢热型", emoji: "🌙" },
  { id: "outgoing", label: "社牛", emoji: "⚡" },
  { id: "homebody", label: "宅系", emoji: "🏠" },
  { id: "sporty", label: "运动派", emoji: "🏃" },
  { id: "foodie", label: "吃货", emoji: "🍜" },
  { id: "travel", label: "爱旅行", emoji: "✈️" },
  { id: "pet", label: "猫狗党", emoji: "🐱" },
  { id: "music", label: "音乐现场", emoji: "🎧" },
  { id: "photo", label: "拍照好看", emoji: "📷" },
  { id: "career", label: "搞事业", emoji: "💼" },
  { id: "romantic", label: "浪漫脑", emoji: "💫" },
  { id: "direct", label: "直球选手", emoji: "🎯" },
  { id: "chill", label: "佛系", emoji: "🍃" },
  { id: "funny", label: "搞笑担当", emoji: "😂" },
  { id: "art", label: "文艺青年", emoji: "🎨" },
  { id: "game", label: "游戏搭子", emoji: "🎮" }
];

function localDoneKey(eventId) {
  return `heartpick_done_${eventId}`;
}

function localBindKey(eventId) {
  return `heartpick_bind_${eventId}`;
}

function saveLocalBind(eventId, from, phone) {
  try {
    wx.setStorageSync(localBindKey(eventId), {
      from,
      phone: String(phone || "").replace(/\s/g, "")
    });
  } catch (e) {}
}

function getLocalBind(eventId) {
  try {
    return wx.getStorageSync(localBindKey(eventId)) || null;
  } catch (e) {
    return null;
  }
}

function saveLocalDone(eventId, submission) {
  try {
    wx.setStorageSync(localDoneKey(eventId), {
      from: submission.from,
      picks: submission.picks || [],
      gender: submission.gender,
      vibeTags: submission.vibeTags || [],
      timestamp: submission.timestamp || new Date().toISOString()
    });
  } catch (e) {}
}

function getLocalDone(eventId) {
  try {
    return wx.getStorageSync(localDoneKey(eventId)) || null;
  } catch (e) {
    return null;
  }
}

function clearLocalDone(eventId) {
  try {
    wx.removeStorageSync(localDoneKey(eventId));
  } catch (e) {}
}

function genderOfNumber(num, config) {
  const maleCount = (config && config.maleCount) || 12;
  return num <= maleCount ? "男" : "女";
}

function canPick(myNum, targetNum, config) {
  if (myNum === targetNum) return false;
  return genderOfNumber(myNum, config) !== genderOfNumber(targetNum, config);
}

function tagById(id) {
  return TAG_LIST.find((t) => t.id === id) || null;
}

function formatTagLabels(ids) {
  return (ids || [])
    .map((id) => {
      const t = tagById(id);
      return t ? `${t.emoji}${t.label}` : id;
    })
    .join(" ");
}

function requestHeartpick(url, options = {}) {
  const base = getApiBase();
  const isWrite = !["GET", "HEAD", "OPTIONS"].includes(String(options.method || "GET").toUpperCase());
  return (isWrite ? memberAccess.ensureWritable() : Promise.resolve()).then(() => new Promise((resolve, reject) => {
    const auth = memberAccess.credentials();
    wx.request({
      url: `${base}${url}`,
      method: options.method || "GET",
      data: options.data,
      timeout: options.timeout || 60000,
      header: {
        "Content-Type": "application/json",
        ...((auth && auth.header) || {}),
        ...(options.header || {})
      },
      success(res) {
        const body = res.data || {};
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(body);
          return;
        }
        const err = new Error(body.error || body.message || `请求失败 (${res.statusCode})`);
        err.statusCode = res.statusCode;
        err.code = body.code;
        err.submission = body.submission;
        err.response = body;
        reject(err);
      },
      fail(err) {
        reject(new Error((err && err.errMsg) || "网络请求失败"));
      }
    });
  }));
}

function verifyEventActive(eventId) {
  const id = String(eventId || "").trim();
  if (!id) return Promise.reject(new Error("缺少线下活动 ID"));
  return requestHeartpick(`/api/events/verify?event=${encodeURIComponent(id)}`).then((json) => {
    if (!json.hasConfig) {
      const err = new Error("线下活动 ID 不正确或不存在");
      err.code = "INVALID_EVENT";
      throw err;
    }
    if (!json.active) {
      const err = new Error("本场选伙伴尚未开放或已结束");
      err.code = "CLOSED";
      throw err;
    }
    // 填写截止（活动截止时间或开放时长）过后，不允许再凭活动 ID 进入
    if (!json.canSelect || !json.selectOpen) {
      const byDeadline = json.closedReason === "deadline";
      const err = new Error(
        byDeadline ? "活动填写已截止，无法进入" : "本场选伙伴已截止，无法进入"
      );
      err.code = byDeadline ? "SELECT_DEADLINE_PASSED" : "SELECT_WINDOW_CLOSED";
      err.selectDeadline = json.selectDeadline || null;
      err.closedReason = json.closedReason || null;
      throw err;
    }
    const canonicalId = String(json.eventId || id).trim() || id;
    rememberEventId(canonicalId);
    return {
      eventId: canonicalId,
      canSelect: !!json.canSelect,
      selectOpen: !!json.selectOpen,
      selectDeadline: json.selectDeadline || null,
      selectMsLeft: json.selectMsLeft ?? 0,
      selectDurationHours: json.selectDurationHours || 4,
      closedReason: json.closedReason || null
    };
  });
}

function fetchConfig(eventId) {
  const id = String(eventId || "").trim();
  return requestHeartpick(`/api/events/config?event=${encodeURIComponent(id)}`).then((json) => {
    const cfg = json.config || {};
    return {
      ...cfg,
      canSelect: json.canSelect !== false,
      selectOpen: json.selectOpen !== false,
      selectClosesAt: json.selectClosesAt,
      selectDeadline: cfg.selectDeadline || json.selectDeadline || null,
      selectDurationHours: json.selectDurationHours || 4,
      selectMsLeft: json.selectMsLeft ?? 0,
      closedReason: cfg.closedReason || json.closedReason || null
    };
  });
}

function checkStatus(eventId, from, phone) {
  const normalized = String(phone || "").replace(/\s/g, "");
  if (!/^1\d{10}$/.test(normalized)) {
    return Promise.reject(new Error("请先绑定手机号"));
  }
  const q = [
    `event=${encodeURIComponent(eventId)}`,
    `from=${encodeURIComponent(from)}`,
    `phone=${encodeURIComponent(normalized)}`
  ].join("&");
  return requestHeartpick(`/api/submissions/status?${q}`);
}

function claimNumber(eventId, from, phone, gender) {
  return requestHeartpick("/api/submissions/claim-number", {
    method: "POST",
    data: {
      eventId,
      from,
      phone: String(phone || "").trim(),
      gender
    }
  });
}

function bindMemberByPhone(eventId, from, phone) {
  return requestHeartpick("/api/submissions/bind-by-phone", {
    method: "POST",
    data: {
      eventId,
      from,
      phone: String(phone || "").trim()
    }
  });
}

function submit(data) {
  return requestHeartpick("/api/submissions", {
    method: "POST",
    data
  }).catch((err) => {
    if (err.statusCode === 409) {
      err.code = err.code || "ALREADY_SUBMITTED";
    }
    throw err;
  });
}

function lookupNumberPreset(eventId, from) {
  const num = parseInt(from, 10);
  if (isNaN(num) || num < 1) return Promise.resolve(null);
  const q = `event=${encodeURIComponent(eventId)}&from=${encodeURIComponent(num)}`;
  return requestHeartpick(`/api/events/number-presets/lookup?${q}`)
    .then((json) => json.preset || null)
    .catch(() => null);
}

function fetchRecommendations(eventId, from, options = {}) {
  const q = [
    `event=${encodeURIComponent(eventId)}`,
    `from=${encodeURIComponent(from)}`,
    `limit=${encodeURIComponent(options.limit || 3)}`,
    `stage=${encodeURIComponent(options.stage || "phone")}`,
    `random=${options.random === false ? "0" : "1"}`
  ];
  if (options.phone) {
    q.push(`phone=${encodeURIComponent(String(options.phone).replace(/\s/g, ""))}`);
  }
  return requestHeartpick(`/api/submissions/recommendations?${q.join("&")}`);
}

function resolveAvatarUrl(item) {
  if (!item) return "";
  const fromUrl = item.avatarUrl || (item.avatar && item.avatar.url);
  if (fromUrl) return mediaUrl.toAbsoluteUrl(fromUrl);
  if (item.avatarPhotoId && item.memberId) {
    return mediaUrl.toAbsoluteUrl(
      `/api/members/${encodeURIComponent(item.memberId)}/photos/${encodeURIComponent(item.avatarPhotoId)}/file`
    );
  }
  return "";
}

function mapRecommendItems(items) {
  return (items || []).map((item, index) => {
    const age =
      Number.isFinite(Number(item.age)) && Number(item.age) >= 18
        ? `${Math.floor(Number(item.age))}岁`
        : String(item.ageLabel || "").trim();
    const metaParts = [];
    if (item.city) metaParts.push(item.city);
    if (item.gender) metaParts.push(item.gender);
    if (age) metaParts.push(age);
    return {
      ...item,
      key: item.memberId || item.number || `rec-${index}`,
      photoUrl: resolveAvatarUrl(item),
      sourceLabel: item.source === "event" ? "现场" : "煤球库",
      metaLine: metaParts.join(" · "),
      tagsText: ((item.tagLabels || []).slice(0, 3).join(" · ")) || "气质同频",
      numberLabel: item.number ? `#${item.number}` : ""
    };
  });
}

function formatCountdown(ms) {
  if (ms <= 0) return "挑选已截止";
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  if (h > 0) return `剩余 ${h} 小时 ${m} 分`;
  return `剩余 ${m} 分 ${s} 秒`;
}

function formatDeadlineShort(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function buildWindowBanner(eventMeta, config) {
  if (!eventMeta) return { text: "", closed: true };
  if (!eventMeta.canSelect) {
    if (eventMeta.closedReason === "deadline") {
      const dl = formatDeadlineShort(eventMeta.selectDeadline);
      return {
        text: dl
          ? `⏱ 活动已截止（截止时间 ${dl}），已提交可查看同频推荐`
          : "⏱ 活动已截止，已提交可查看同频推荐",
        closed: true
      };
    }
    const hours = (config && config.selectDurationHours) || eventMeta.selectDurationHours || 4;
    return {
      text: `⏱ 挑选时间已结束（开放 ${hours} 小时），已提交可查看同频推荐`,
      closed: true
    };
  }
  const dl = formatDeadlineShort(eventMeta.selectDeadline);
  const countdown = formatCountdown(eventMeta.selectMsLeft);
  return {
    text: dl
      ? `⏱ 填写进行中 · ${countdown} · 截止 ${dl}`
      : `⏱ 选伙伴进行中 · ${countdown} · 截止后仅可查看`,
    closed: false
  };
}

function isProfileComplete(link) {
  return !!(link && (link.wechat || link.name));
}

function fetchRecentEvents(limit) {
  const n = Math.min(50, Math.max(1, parseInt(limit, 10) || 10));
  return requestHeartpick(`/api/events/recent?limit=${encodeURIComponent(n)}`).then(
    (json) => json.events || []
  );
}

function getRememberedEventId() {
  try {
    return String(wx.getStorageSync("heartpick_last_event") || "").trim();
  } catch (e) {
    return "";
  }
}

function rememberEventId(eventId) {
  const id = String(eventId || "").trim();
  if (!id) return;
  try {
    wx.setStorageSync("heartpick_last_event", id);
  } catch (e) {}
}

function maskPhone(phone) {
  const p = String(phone || "").replace(/\D/g, "");
  if (!/^1\d{10}$/.test(p)) return "";
  return `${p.slice(0, 3)}****${p.slice(7)}`;
}

function normalizeEventIdInput(raw) {
  return String(raw || "")
    .trim()
    .replace(/\s+/g, "");
}

/**
 * 从扫码结果解析线下活动 ID。
 * 典型二维码内容：http://localhost:8080/select.html?event=112233
 * 或 https://heimq.cn/select.html?event=xxx
 * 规则：优先取 event=；否则取 URL 最后一个查询参数的值；再否则视为裸 ID。
 */
function parseEventIdFromScan(raw) {
  const text = String(raw || "").trim();
  if (!text) return "";

  function decodeParam(value) {
    const v = String(value || "").trim();
    if (!v) return "";
    try {
      return normalizeEventIdInput(decodeURIComponent(v.replace(/\+/g, " ")));
    } catch (e) {
      return normalizeEventIdInput(v);
    }
  }

  // 1) 明确的 event= 参数（任意位置）
  const fromEvent = text.match(/[?&#]event=([^&#\s]*)/i);
  if (fromEvent) {
    const id = decodeParam(fromEvent[1]);
    if (id) return id;
  }

  // 2) URL 查询串的最后一个参数值（兼容 ?id=112233 等）
  const qIndex = text.indexOf("?");
  if (qIndex >= 0) {
    let query = text.slice(qIndex + 1);
    const hashIdx = query.indexOf("#");
    if (hashIdx >= 0) query = query.slice(0, hashIdx);
    const pairs = query.split("&").filter(Boolean);
    if (pairs.length) {
      const last = pairs[pairs.length - 1];
      const eq = last.indexOf("=");
      const val = eq >= 0 ? last.slice(eq + 1) : last;
      const id = decodeParam(val);
      if (id) return id;
    }
  }

  // 3) 纯活动 ID（非 URL）
  if (!/^https?:\/\//i.test(text) && !/[/?#&=]/.test(text) && text.length <= 64) {
    return normalizeEventIdInput(text);
  }
  return "";
}

/** 仅返回当前开放中的场次；没有则空串 */
function resolveActiveEventId() {
  return fetchRecentEvents(10)
    .then((events) => {
      const open = (events || []).find((e) => e.status === "open");
      if (open && open.eventId) {
        rememberEventId(open.eventId);
        return open.eventId;
      }
      return "";
    })
    .catch(() => "");
}

function navigateToSelect(eventId) {
  const id = String(eventId || "").trim();
  if (id) {
    rememberEventId(id);
    try {
      wx.setStorageSync("heartpick_pending_event", id);
    } catch (e) {}
  }
  const url = id
    ? `/pages/select/select?event=${encodeURIComponent(id)}`
    : "/pages/select/select";
  wx.navigateTo({
    url,
    fail: () => {
      wx.redirectTo({ url });
    }
  });
}

function consumePendingEventId() {
  try {
    const pending = String(wx.getStorageSync("heartpick_pending_event") || "").trim();
    if (pending) {
      wx.removeStorageSync("heartpick_pending_event");
      rememberEventId(pending);
      return pending;
    }
  } catch (e) {}
  return "";
}

module.exports = {
  TAG_LIST,
  saveLocalBind,
  getLocalBind,
  saveLocalDone,
  getLocalDone,
  clearLocalDone,
  genderOfNumber,
  canPick,
  tagById,
  formatTagLabels,
  verifyEventActive,
  fetchConfig,
  checkStatus,
  claimNumber,
  bindMemberByPhone,
  submit,
  lookupNumberPreset,
  fetchRecommendations,
  mapRecommendItems,
  formatCountdown,
  formatDeadlineShort,
  buildWindowBanner,
  isProfileComplete,
  fetchRecentEvents,
  getRememberedEventId,
  rememberEventId,
  resolveActiveEventId,
  navigateToSelect,
  consumePendingEventId,
  maskPhone,
  normalizeEventIdInput,
  parseEventIdFromScan
};
