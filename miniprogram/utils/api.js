const { getApiBase, getProfileApiBase, isCoalAppEnabled, isWechatAuthEnabled, getTencentMapKey, getPlaceSearchRegion } = require("./config");
const session = require("./session");
const wechatSession = require("./wechat-session");
const authState = require("./auth-state");
const memberCache = require("./member-cache");
const memberAccess = require("./member-access");

function stripUndefined(value) {
  if (value == null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(stripUndefined);
  const next = {};
  Object.keys(value).forEach((key) => {
    if (value[key] !== undefined) {
      next[key] = stripUndefined(value[key]);
    }
  });
  return next;
}

function formatRequestError(err, base, url) {
  const errMsg = (err && err.errMsg) || "";
  if (/timeout/i.test(errMsg)) {
    return new Error(
      "连接服务器超时。开发者工具请勾选「不校验合法域名、TLS 版本以及 HTTPS 证书」，并确认 " +
        base +
        " 可访问"
    );
  }
  if (/fail|closed|reset|ssl|cert/i.test(errMsg)) {
    const hostPart = base.replace(/^https?:\/\//, "").split("/")[0];
    const hostOnly = hostPart.split(":")[0];
    const isIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(hostOnly);
    let hint = "请检查网络与后端地址配置";
    if (isIp) {
      hint =
        "当前为局域网调试地址，请确认电脑 backend 已启动、手机与电脑同一 WiFi；或把 config.js 的 DEVTOOLS_USE_LOCAL_API 设为 false 使用 https://heimq.cn";
    } else if (/heimq\.cn/i.test(base)) {
      hint =
        "请确认 https://heimq.cn 可访问，并在微信公众平台 → 开发管理 → 服务器域名 中配置 request 合法域名";
    }
    // 报名接口单独给出更短可读文案，避免 toast 被长 URL 占满
    if (/tuesday-match\/enroll/i.test(url || "")) {
      return new Error(`报名服务暂时不可用，请稍后重试。${hint}`);
    }
    return new Error(`无法连接服务。${hint}`);
  }
  return err instanceof Error ? err : new Error(errMsg || "网络请求失败");
}

function request(base, url, options = {}) {
  const timeout = options.timeout || 60000;
  const retries = options.retries || 0;
  const data =
    options.data && typeof options.data === "object"
      ? stripUndefined(options.data)
      : options.data;

  function attempt(retryIndex) {
    return new Promise((resolve, reject) => {
      wx.request({
        url: `${base}${url}`,
        method: options.method || "GET",
        data,
        timeout,
        enableHttp2: false,
        header: {
          "Content-Type": "application/json",
          ...(options.header || {})
        },
        success(res) {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(res.data);
          } else {
            reject(rejectHttpError(res, url));
          }
        },
        fail(err) {
          if (retryIndex < retries) {
            attempt(retryIndex + 1).then(resolve).catch(reject);
            return;
          }
          reject(formatRequestError(err, base, url));
        }
      });
    });
  }

  const method = String(options.method || "GET").toUpperCase();
  const isWrite = !["GET", "HEAD", "OPTIONS"].includes(method);
  // 登录与绑定须允许建立身份；后台仍会拒绝禁用会员。
  const isAuth = /^\/api\/auth\//.test(url);
  return (isWrite && !isAuth ? memberAccess.ensureWritable() : Promise.resolve()).then(() => attempt(0));
}

function authHeaders() {
  const headers = {};
  const jwt = session.getJwt();
  const memberToken = session.getMemberToken();
  const phone = session.getPhone();
  const memberId = session.getMemberId();
  if (jwt) headers.Authorization = `Bearer ${jwt}`;
  if (memberToken) headers["X-Member-Token"] = memberToken;
  if (phone) headers["X-Member-Phone"] = phone;
  if (memberId) headers["X-Member-Id"] = memberId;
  return headers;
}

/**
 * 收到 401 时清理登录态。
 * 注意：JWT 有过期时间，但 memberId + memberToken 是服务端长期有效的凭证。
 * 单个接口 401（例如读会员资料失败）不应连带清掉 memberId/memberToken，
 * 否则「输入活动码进场」会因为 memberId 丢失而直接失败。
 */
function handleUnauthorized() {
  session.clearJwt();
  wechatSession.clearWechatSession();
  try {
    const app = getApp();
    authState.syncGlobalAuth(app);
  } catch (e) {}
}

function rejectHttpError(res, url) {
  const body = res.data;
  let msg = "";
  let bizCode = "";
  if (body && typeof body === "object") {
    // 业务码用 code；error 多为中文可读文案（勿覆盖为 err.code）
    const rawCode = String(body.code || "").trim();
    const errText = String(body.error || "").trim();
    const detail = String(body.message || body.detail || "").trim();
    if (rawCode && /^[A-Z][A-Z0-9_]+$/.test(rawCode)) {
      bizCode = rawCode;
    } else if (errText && /^[A-Z][A-Z0-9_]+$/.test(errText)) {
      bizCode = errText;
    }
    if (detail) {
      msg = detail;
    } else if (errText && !/^[A-Z][A-Z0-9_]+$/.test(errText)) {
      msg = errText;
    } else if (bizCode === "IDENTITY_REQUIRED") {
      msg = "请先授权手机号后再聊天";
    } else if (bizCode === "CHAT_DAILY_LIMIT") {
      msg = "聊天服务繁忙，请稍后再试";
    } else if (errText) {
      msg = errText;
    } else if (bizCode) {
      msg = bizCode;
    }
  } else if (typeof body === "string" && body.trim() && !body.trim().startsWith("<")) {
    msg = body.trim();
  }
  const htmlBody = typeof body === "string" && /<(?:!DOCTYPE|html)/i.test(body);
  if (!msg && htmlBody) {
    msg = "后台接口不可用，请确认线上服务 https://heimq.cn 可用";
  }
  if (!msg) {
    msg = `请求失败 (${res.statusCode})`;
  }
  if (res.statusCode === 401) {
    handleUnauthorized();
    msg = msg || "登录已过期，请重新登录";
  }
  // 业务 404（尚未登记）保留原文；仅 HTML/真正缺路由才提示接口不可用
  const isBizNotFound =
    body &&
    typeof body === "object" &&
    (body.needRegister ||
      bizCode === "NOT_REGISTERED" ||
      /尚未登记|未登记|请补充资料/i.test(msg));
  if (res.statusCode === 404 && /auth\//i.test(url) && !isBizNotFound && (htmlBody || !body || typeof body !== "object")) {
    msg = "登录接口不可用，请确认线上服务 https://heimq.cn 可用";
  }
  const err = new Error(msg);
  err.statusCode = res.statusCode;
  err.response = body;
  if (body && typeof body === "object") {
    if (body.needRegister) err.needRegister = true;
    if (body.phone) err.phone = body.phone;
    if (bizCode) err.code = bizCode;
  }
  return err;
}

function apiRequest(url, options = {}) {
  return request(getApiBase(), url, {
    ...options,
    header: {
      ...authHeaders(),
      ...(options.header || {})
    }
  });
}
function profileHeaders() {
  const phone = session.getPhone();
  const headers = { ...authHeaders() };
  if (phone) headers["X-Coal-Phone"] = phone;
  return headers;
}

function uploadFileHeaders() {
  return profileHeaders();
}

function profileQuery(extra = {}) {
  const phone = session.getPhone();
  const userId = session.getUserId();
  const params = { ...extra };
  if (phone) params.phone = phone;
  else if (userId) params.id = userId;
  const qs = Object.keys(params)
    .filter((key) => params[key] != null && params[key] !== "")
    .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(params[key])}`)
    .join("&");
  return qs ? `?${qs}` : "";
}

function profileRequest(url, options = {}) {
  return request(getProfileApiBase(), url, {
    ...options,
    header: {
      ...profileHeaders(),
      ...(options.header || {})
    }
  });
}

function persistProfileUser(user) {
  if (!user) return user;
  if (user.phone) session.savePhone(user.phone);
  if (user.id != null) session.saveUserId(user.id);
  return user;
}

function memberRequest(url, options = {}) {
  return profileRequest(url, options);
}

function persistMemberResponse(member) {
  if (!member) return member;
  const phone =
    (member.profile && member.profile.phone) || member.phone || session.getPhone();
  if (phone) session.savePhone(phone);
  session.persistMemberSession(member);
  memberCache.saveMember(member);
  if (phone) persistProfileUser({ phone, id: session.getUserId() });
  return member;
}

function memberQuery(extra = {}) {
  const memberId = session.getMemberId();
  const phone = session.getPhone();
  const params = { ...extra };
  if (memberId) params.memberId = memberId;
  if (phone) params.phone = phone;
  const qs = Object.keys(params)
    .filter((key) => params[key] != null && params[key] !== "")
    .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(params[key])}`)
    .join("&");
  return qs ? `?${qs}` : "";
}

function memberBody(extra = {}) {
  const memberId = session.getMemberId();
  const phone = session.getPhone();
  let openid = "";
  try {
    openid = wechatSession.getOpenid() || "";
  } catch (e) {
    openid = "";
  }
  const body = { ...extra };
  if (memberId) body.memberId = memberId;
  if (phone) body.phone = phone;
  if (openid) body.openid = openid;
  return body;
}

function wxLoginCode() {
  return new Promise((resolve, reject) => {
    wx.login({
      success: (res) => {
        if (res && res.code) resolve(res.code);
        else reject(new Error("wx.login 未返回 code"));
      },
      fail: (err) => reject(new Error((err && err.errMsg) || "wx.login 失败"))
    });
  });
}

/** 支付前确保本地有 openid；缺失时用 wx.login 向后端换取并落盘 */
function ensureOpenidForPay() {
  const existing = wechatSession.getOpenid();
  if (existing) return Promise.resolve(existing);
  return wxLoginCode()
    .then((code) =>
      apiRequest("/api/auth/miniprogram/openid", {
        method: "POST",
        data: {
          loginCode: code,
          code,
          memberId: session.getMemberId() || "",
          phone: session.getPhone() || ""
        }
      })
    )
    .then((res) => {
      const openid = (res && (res.openid || (res.user && res.user.openid))) || "";
      if (!openid) throw new Error("未获取到微信身份，请重新登录");
      wechatSession.saveWechatSession({
        openid,
        token: session.getJwt() || session.getMemberToken() || ""
      });
      return openid;
    });
}

function requireMemberId() {
  const memberId = session.getMemberId();
  if (!memberId) {
    return Promise.reject(new Error("请先完成会员登记"));
  }
  return Promise.resolve(memberId);
}

/**
 * 社交活动（进场/投票）所需身份。
 * 优先用本地 memberId；memberId 缺失时用手机号反查补齐（lookup-by-phone 为公开路由），
 * 避免因为一次 401 清理了 memberId 就再也进不了现场。
 */
function ensureMemberForSocial() {
  const memberId = session.getMemberId();
  const phone = session.normalizePhone(session.getPhone());
  if (memberId && phone) {
    return Promise.resolve(memberId);
  }
  if (memberId) {
    return memberRequest(`/api/members/${encodeURIComponent(memberId)}`)
      .then((res) => {
        const member = res.member || res;
        if (member) persistMemberResponse(member);
        const syncedPhone = session.normalizePhone(
          (member && member.profile && member.profile.phone) || session.getPhone()
        );
        if (!syncedPhone) {
          return Promise.reject(new Error("请先在资料中填写手机号"));
        }
        return memberId;
      })
      .catch((err) => {
        // 会员资料接口 401（登录态失效）不应直接失败：仍可用手机号继续进场
        if (phone) {
          return resolveMemberIdByPhone(phone);
        }
        return Promise.reject(err);
      });
  }
  if (phone) {
    return resolveMemberIdByPhone(phone);
  }
  return Promise.reject(new Error("请先完成会员登记"));
}

/** 用手机号反查 memberId（公开接口，不依赖登录态） */
function resolveMemberIdByPhone(phone) {
  return apiRequest("/api/members/lookup-by-phone", {
    method: "POST",
    data: { phone }
  }).then((res) => {
    const found = String((res && res.memberId) || "").trim();
    if (!found) {
      return Promise.reject(new Error("请先完成会员登记"));
    }
    session.saveMemberId(found);
    session.savePhone(phone);
    return found;
  });
}

function phoneBody(extra = {}) {
  const phone = session.getPhone();
  const body = { ...extra };
  if (phone) body.phone = phone;
  return body;
}

function persistAuthResponse(payload) {
  if (!payload) return payload;
  const member = payload.member;
  if (member) persistMemberResponse(member);
  const sess = payload.session || {};
  if (sess.phone) session.savePhone(sess.phone);
  if (sess.memberId) session.saveMemberId(sess.memberId);
  if (sess.token) session.saveMemberToken(sess.token);
  const jwtToken = payload.jwt || payload.accessToken || payload.token;
  if (jwtToken && String(jwtToken).split(".").length === 3) {
    session.saveJwt(jwtToken);
  }
  if (payload.user) {
    if (payload.user.userId) session.saveUserId(payload.user.userId);
    if (payload.user.openid) {
      wechatSession.saveWechatSession({
        openid: payload.user.openid,
        token: jwtToken || session.getMemberToken()
      });
    }
    persistProfileUser(payload.user);
  }
  try {
    authState.syncGlobalAuth(getApp());
  } catch (e) {}
  return payload;
}

function persistWechatLogin(result) {
  return persistAuthResponse(result);
}

function mapTencentPlaceRows(rows, keyword) {
  if (!Array.isArray(rows)) return [];
  return rows
    .map((item, index) => {
      const loc = item && item.location;
      const lat = typeof loc?.lat === "number" ? loc.lat : parseFloat(String(loc?.lat || ""));
      const lng = typeof loc?.lng === "number" ? loc.lng : parseFloat(String(loc?.lng || ""));
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
      return {
        id: String((item && item.id) || index),
        name: String((item && (item.title || item.name)) || keyword || "已选位置").trim(),
        address: String((item && item.address) || "").trim(),
        latitude: lat,
        longitude: lng,
        source: "tencent"
      };
    })
    .filter(Boolean);
}

function searchPlacesViaTencent(keyword, extra = {}) {
  const key = getTencentMapKey();
  if (!key) return null;
  const data = {
    keyword,
    key,
    region: getPlaceSearchRegion(),
    page_size: 15
  };
  if (extra.lat != null && extra.lng != null) {
    data.location = `${extra.lat},${extra.lng}`;
    data.policy = 1;
  }
  return new Promise((resolve, reject) => {
    wx.request({
      url: "https://apis.map.qq.com/ws/place/v1/suggestion",
      data,
      timeout: 15000,
      enableHttp2: false,
      success(res) {
        const body = res.data || {};
        if (body.status !== 0) {
          reject(new Error(body.message || "地点搜索失败"));
          return;
        }
        const places = mapTencentPlaceRows(body.data, keyword);
        resolve({
          places,
          configured: true
        });
      },
      fail(err) {
        reject(formatRequestError(err, "https://apis.map.qq.com", "/ws/place/v1/suggestion"));
      }
    });
  });
}

function searchPlacesViaBackend(keyword, extra = {}) {
  const params = { keyword, ...extra };
  const qs = Object.keys(params)
    .filter((key) => params[key] != null && params[key] !== "")
    .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(params[key])}`)
    .join("&");
  return apiRequest(`/api/places/search?${qs}`);
}

module.exports = {
  getMemberAccessStatus: () => profileRequest("/api/member/access-status"),
  getActivityIdeas: () => profileRequest('/api/activity-ideas'),
  getFeaturedActivityIdea: () => profileRequest('/api/activity-ideas/featured'),
  submitActivityIdea: (content) => profileRequest('/api/activity-ideas', { method: 'POST', data: { content } }),
  likeActivityIdea: (id) => profileRequest(`/api/activity-ideas/${encodeURIComponent(id)}/like`, { method: 'POST' }),
  unlikeActivityIdea: (id) => profileRequest(`/api/activity-ideas/${encodeURIComponent(id)}/like`, { method: 'DELETE' }),
  getCommunityRibbon: () => apiRequest("/api/notices").then((res) => {
    if (!res || !Array.isArray(res.items)) throw new Error("首页通知数据格式错误");
    return res.items.map((item) => item && typeof item.content === "string" ? item.content.trim() : "").filter(Boolean);
  }),
  getTaiyuanGuide: () => apiRequest("/api/taiyuan"),
  getTaiyuanStampAwards: () => apiRequest("/api/taiyuan/stamp-awards"),
  getTaiyuanSceneCollectors: () => apiRequest("/api/taiyuan/scene-collectors"),
  getTaiyuanCheckIns: () => apiRequest("/api/taiyuan/check-ins"),
  getTaiyuanCheckIn: (id) => apiRequest(`/api/taiyuan/places/${encodeURIComponent(id)}/check-in`),
  setTaiyuanCheckIn: (id, checked, position) => apiRequest(`/api/taiyuan/places/${encodeURIComponent(id)}/check-in`, { method: checked ? "POST" : "DELETE", data: checked ? { position } : undefined }),
  getNeedsProfile: () => memberRequest('/api/member-needs'),
  getNeedsTopics: () => memberRequest('/api/member-needs/topics'),
  getNeedHotwords: () => memberRequest('/api/member-need-hotwords'),
  getNeedKeywords: () => memberRequest('/api/member-needs/keywords'),
  clickNeedKeyword: id => memberRequest('/api/member-needs/keywords/' + encodeURIComponent(id) + '/click', {method:'POST'}),
  unlikeNeedKeyword: id => memberRequest('/api/member-needs/keywords/' + encodeURIComponent(id) + '/click', {method:'DELETE'}),
  saveNeedsProfile: (data) => memberRequest('/api/member-needs/profile', { method: 'PUT', data }),
  listNeedsEntries: () => memberRequest('/api/member-needs'),
  createNeedsEntry: (content, selectedKeyword) => memberRequest('/api/member-needs/entries', { method: 'POST', data: { content, selectedKeyword } }),
  authConfig: (() => {
    const CACHE_KEY = "coal_auth_config_v1";
    const CACHE_TTL_MS = 5 * 60 * 1000;
    let memoryCache = null;
    let memoryAt = 0;
    let inflight = null;

    function normalizeConfig(config) {
      const ready = !!(
        config &&
        (config.wechatReady || (config.wechat && config.wechat.miniprogram))
      );
      return {
        ...(config || {}),
        wechatReady: ready,
        phoneBindViaWechat: ready
      };
    }

    function readStorageCache() {
      try {
        const raw = wx.getStorageSync(CACHE_KEY);
        if (!raw || typeof raw !== "object") return null;
        const at = Number(raw.at) || 0;
        if (!raw.data || Date.now() - at > CACHE_TTL_MS * 6) return null;
        return { data: normalizeConfig(raw.data), at, stale: Date.now() - at > CACHE_TTL_MS };
      } catch (e) {
        return null;
      }
    }

    function writeStorageCache(data) {
      try {
        wx.setStorageSync(CACHE_KEY, { at: Date.now(), data });
      } catch (e) {}
    }

    function getFreshMemory() {
      if (memoryCache && Date.now() - memoryAt < CACHE_TTL_MS) {
        return memoryCache;
      }
      return null;
    }

    function defaultAuthConfig() {
      return normalizeConfig({
        wechat: { configured: false, miniprogram: false },
        registrationEnabled: true
      });
    }

    return (options) => {
      options = options || {};
      if (!isWechatAuthEnabled()) {
        return Promise.resolve({
          wechat: { configured: false, miniprogram: false },
          registrationEnabled: true,
          wechatReady: false,
          phoneBindViaWechat: false
        });
      }

      if (!options.force) {
        const fresh = getFreshMemory();
        if (fresh) return Promise.resolve(fresh);
      }

      if (inflight && !options.force) return inflight;

      const stored = readStorageCache();
      if (!options.force && stored && !stored.stale) {
        memoryCache = stored.data;
        memoryAt = stored.at;
        return Promise.resolve(stored.data);
      }

      inflight = apiRequest("/api/auth/config", { timeout: 10000 })
        .then((config) => {
          const normalized = normalizeConfig(config);
          memoryCache = normalized;
          memoryAt = Date.now();
          writeStorageCache(normalized);
          return normalized;
        })
        .catch((err) => {
          const status = err && (err.statusCode || err.status);
          const msg = String((err && err.message) || "");
          const fallback = getFreshMemory() || (stored && stored.data) || null;
          if (fallback && (status === 429 || /429|Too Many/i.test(msg))) {
            console.warn("auth/config 限流，使用缓存配置");
            return fallback;
          }
          if (/timeout|超时/i.test(msg)) {
            if (fallback && !options.force) {
              console.warn("auth/config 超时，使用缓存配置");
              return fallback;
            }
            console.warn("auth/config 超时，使用离线默认配置");
            const offline = defaultAuthConfig();
            memoryCache = offline;
            memoryAt = Date.now();
            return offline;
          }
          if (fallback && !options.force) {
            console.warn("auth/config 失败，使用缓存配置:", err);
            return fallback;
          }
          throw err;
        })
        .finally(() => {
          inflight = null;
        });

      return inflight;
    };
  })(),

  /** @deprecated 使用 authConfig */
  wechatConfig: () => module.exports.authConfig(),

  miniprogramVerifyPhone: (data) =>
    apiRequest("/api/auth/miniprogram/verify-phone", {
      method: "POST",
      data
    }),

  miniprogramLogin: (data) =>
    apiRequest("/api/auth/miniprogram/login", {
      method: "POST",
      data
    }).then(persistAuthResponse),

  miniprogramBindAfterRegister: (data) =>
    apiRequest("/api/auth/miniprogram/bind-after-register", {
      method: "POST",
      data
    }).then(persistAuthResponse),

  sendSmsCode: (phone) =>
    apiRequest("/api/auth/sms/send", {
      method: "POST",
      data: { phone: session.normalizePhone(phone) }
    }),

  verifySmsCode: (phone, code) =>
    apiRequest("/api/auth/sms/verify", {
      method: "POST",
      data: {
        phone: session.normalizePhone(phone),
        code: String(code || "").trim()
      }
    }),

  checkSmsVerifyToken: (phone, verifyToken) =>
    apiRequest("/api/auth/sms/check-token", {
      method: "POST",
      data: {
        phone: session.normalizePhone(phone),
        verifyToken: String(verifyToken || "").trim()
      }
    }),

  authLoginByPhone: (phone) =>
    apiRequest("/api/auth/login", {
      method: "POST",
      data: { phone: session.normalizePhone(phone) }
    }).then(persistAuthResponse),

  authSession: () =>
    apiRequest("/api/auth/session", {
      method: "POST",
      data: {
        memberId: session.getMemberId(),
        token: session.getMemberToken(),
        phone: session.getPhone()
      }
    }).then(persistAuthResponse),

  wechatLogin: (code) => {
    if (!isWechatAuthEnabled()) {
      return Promise.reject(new Error("微信登录接口未启用"));
    }
    return apiRequest("/api/auth/wechat/login", {
      method: "POST",
      data: { code }
    }).then(persistAuthResponse);
  },

  wechatAuthStatus: () => {
    if (!session.getMemberId() && !session.getJwt()) {
      return Promise.resolve({
        loggedIn: false,
        hasPhone: session.hasBoundPhone(),
        phone: session.getPhone() || ""
      });
    }
    return module.exports.authSession().then((res) => ({
      loggedIn: !!(res && (res.session || res.member)),
      hasPhone: !!(res && res.session && res.session.phone),
      phone: (res && res.session && res.session.phone) || session.getPhone() || ""
    }));
  },

  wechatBindPhoneCode: (phoneCode) =>
    Promise.reject(new Error("请使用 miniprogramVerifyPhone / miniprogramLogin")),

  getUser: () => {
    if (!isCoalAppEnabled()) {
      return Promise.resolve(null);
    }
    return profileRequest(`/api/coal-app/profile${profileQuery()}`).then(persistProfileUser);
  },

  updateUser: (data) => {
    if (!isCoalAppEnabled()) {
      return Promise.resolve(null);
    }
    return profileRequest("/api/coal-app/profile", {
      method: "PUT",
      data: {
        ...data,
        phone: data.phone || session.getPhone() || undefined,
        id: data.id || session.getUserId() || undefined
      }
    }).then(persistProfileUser);
  },

  lookupByPhone: (phone) => {
    if (!isCoalAppEnabled()) {
      return Promise.reject(new Error("煤球资料服务未启用"));
    }
    const normalized = session.normalizePhone(phone);
    if (!normalized) {
      return Promise.reject(new Error("请输入有效手机号"));
    }
    return profileRequest("/api/coal-app/lookup-by-phone", {
      method: "POST",
      data: { phone: normalized }
    }).then(persistProfileUser);
  },

  getEvents: () => apiRequest("/api/events"),
  createEvent: (data) => apiRequest("/api/events", { method: "POST", data }),
  joinEvent: (id) => apiRequest(`/api/events/${id}/join`, { method: "POST" }),
  leaveEvent: (id) => apiRequest(`/api/events/${id}/leave`, { method: "POST" }),

  listSocialActivityCategories: () =>
    profileRequest("/api/social-activities/categories"),

  listSocialActivities: (opts = {}) => {
    const params = {};
    if (opts.q) params.q = opts.q;
    if (opts.category) params.category = opts.category;
    if (opts.page) params.page = opts.page;
    if (opts.pageSize) params.pageSize = opts.pageSize;
    if (opts.when) params.when = opts.when;
    if (opts.sort) params.sort = opts.sort;
    if (opts.phase) params.phase = opts.phase;
    const memberId = session.getMemberId();
    const phone = session.getPhone();
    if (memberId) params.memberId = memberId;
    if (phone) params.phone = phone;
    const qs = Object.keys(params)
      .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(params[key])}`)
      .join("&");
    return profileRequest(`/api/social-activities${qs ? `?${qs}` : ""}`);
  },

  getSocialActivity: (activityId) =>
    profileRequest(
      `/api/social-activities/${encodeURIComponent(activityId)}${memberQuery()}`
    ),

  enterSocialActivity: (activityId, code) =>
    ensureMemberForSocial()
      .then(() =>
        profileRequest(`/api/social-activities/${encodeURIComponent(activityId)}/enter`, {
          method: "POST",
          data: memberBody({ code: String(code || "").trim() })
        })
      ),

  getSocialActivityLive: (activityId) =>
    profileRequest(
      `/api/social-activities/${encodeURIComponent(activityId)}/live${memberQuery()}`
    ),

  getSocialActivityVote: (activityId, topicId) =>
    profileRequest(
      `/api/social-activities/${encodeURIComponent(activityId)}/vote${memberQuery({
        topicId: topicId ? String(topicId) : ""
      })}`
    ),

  voteSocialActivity: (activityId, optionIds, topicId) =>
    ensureMemberForSocial().then(() =>
      profileRequest(`/api/social-activities/${encodeURIComponent(activityId)}/vote`, {
        method: "POST",
        data: memberBody({
          optionIds: Array.isArray(optionIds) ? optionIds : [optionIds],
          // 多主题投票必须带上当前主题，否则后端会落到第一个主题导致「选项不存在」
          topicId: topicId ? String(topicId) : ""
        })
      })
    ),

  getMySocialActivities: () =>
    ensureMemberForSocial().then(() =>
      profileRequest(`/api/social-activities/mine${memberQuery()}`)
    ),

  registerSocialActivity: (activityId, opts) =>
    ensureMemberForSocial()
      .then(() => ensureOpenidForPay().catch(() => ""))
      .then(() =>
        profileRequest(`/api/social-activities/${encodeURIComponent(activityId)}/register`, {
          method: "POST",
          data: memberBody({
            note:
              (opts && opts.note) ||
              (typeof opts === "string" ? opts : "") ||
              "",
            groupId: (opts && opts.groupId) || ""
          })
        })
      ),

  paySocialActivity: (activityId) =>
    ensureMemberForSocial()
      .then(() => ensureOpenidForPay())
      .then(() =>
        profileRequest(`/api/social-activities/${encodeURIComponent(activityId)}/pay`, {
          method: "POST",
          data: memberBody({})
        })
      ),

  syncSocialActivityPay: (activityId, outTradeNo) =>
    ensureMemberForSocial().then(() =>
      profileRequest(`/api/social-activities/${encodeURIComponent(activityId)}/pay/sync`, {
        method: "POST",
        data: memberBody({ outTradeNo: outTradeNo || "" })
      })
    ),

  mockCompleteSocialActivityPay: (activityId, outTradeNo) =>
    ensureMemberForSocial().then(() =>
      profileRequest(`/api/social-activities/${encodeURIComponent(activityId)}/pay/mock-complete`, {
        method: "POST",
        data: memberBody({ outTradeNo: outTradeNo || "" })
      })
    ),

  cancelSocialActivity: (activityId) =>
    ensureMemberForSocial().then(() =>
      profileRequest(`/api/social-activities/${encodeURIComponent(activityId)}/cancel`, {
        method: "POST",
        data: memberBody({})
      })
    ),

  getSocialActivityParticipants: (activityId) =>
    ensureMemberForSocial().then(() =>
      profileRequest(
        `/api/social-activities/${encodeURIComponent(activityId)}/participants${memberQuery()}`
      )
    ),

  confirmSocialActivityCheckIn: (activityId) =>
    ensureMemberForSocial().then(() =>
      profileRequest(`/api/social-activities/${encodeURIComponent(activityId)}/check-in`, {
        method: "POST",
        data: memberBody({})
      })
    ),

  getSocialActivityFeed: (activityId) =>
    profileRequest(
      `/api/social-activities/${encodeURIComponent(activityId)}/feed${memberQuery()}`
    ),

  postSocialActivityFeed: (activityId, content) =>
    ensureMemberForSocial().then(() =>
      profileRequest(`/api/social-activities/${encodeURIComponent(activityId)}/feed`, {
        method: "POST",
        data: memberBody({ content })
      })
    ),

  deleteSocialActivityFeed: (activityId, feedId) =>
    ensureMemberForSocial().then(() =>
      profileRequest(
        `/api/social-activities/${encodeURIComponent(activityId)}/feed/${encodeURIComponent(feedId)}${memberQuery()}`,
        { method: "DELETE" }
      )
    ),

  getSocialActivityAlbum: (activityId) =>
    profileRequest(
      `/api/social-activities/${encodeURIComponent(activityId)}/album${memberQuery()}`
    ),

  uploadSocialActivityAlbum: (activityId, filePath, caption) =>
    ensureMemberForSocial().then(
      () =>
        new Promise((resolve, reject) => {
          const fd = { memberId: session.getMemberId(), caption: caption || "" };
          const phone = session.getPhone();
          const token = session.getMemberToken();
          if (phone) fd.phone = phone;
          if (token) fd.token = token;
          const endpoint = `/api/social-activities/${encodeURIComponent(activityId)}/album`;
          memberAccess.uploadFile({
            url: `${getProfileApiBase()}${endpoint}`,
            filePath,
            name: "image",
            formData: fd,
            timeout: 120000,
            header: { ...profileHeaders() },
            success(res) {
              let data = {};
              try {
                data = JSON.parse(res.data || "{}");
              } catch (e) {}
              if (res.statusCode >= 200 && res.statusCode < 300) {
                resolve(data);
              } else {
                reject(new Error((data && data.error) || "影集上传失败"));
              }
            },
            fail(err) {
              reject(formatRequestError(err, getProfileApiBase(), endpoint));
            }
          });
        })
    ),

  deleteSocialActivityAlbum: (activityId, albumId) =>
    ensureMemberForSocial().then(() =>
      profileRequest(
        `/api/social-activities/${encodeURIComponent(activityId)}/album/${encodeURIComponent(albumId)}${memberQuery()}`,
        { method: "DELETE" }
      )
    ),

  getHostProfile: (hostMemberId, activityId) => {
    const extra = activityId ? { activityId } : {};
    return profileRequest(
      `/api/social-activities/hosts/${encodeURIComponent(hostMemberId)}${memberQuery(extra)}`
    );
  },

  getApiMeta: () => profileRequest("/api/meta"),

  getHostProfileByPhone: (phone, activityId) => {
    const normalized = session.normalizePhone(phone);
    if (!normalized) return Promise.reject(new Error("无效手机号"));
    const extra = activityId ? { activityId } : {};
    return profileRequest(
      `/api/social-activities/hosts/by-phone/${encodeURIComponent(normalized)}${memberQuery(extra)}`
    );
  },

  getTuesdayMatchResult: (phone) => {
    const p = session.normalizePhone(phone || session.getPhone());
    if (!p) return Promise.reject(new Error("请先完成会员登记并填写手机号"));
    return profileRequest(`/api/tuesday-match/result?phone=${encodeURIComponent(p)}`);
  },

  getTuesdayMatchEnrollmentAvailability: (gender) =>
    profileRequest("/api/tuesday-match/enrollment-availability?gender=" + encodeURIComponent(gender)),

  getTuesdayMatchMicroQuestions: (phone) => {
    const p = session.normalizePhone(phone || session.getPhone());
    if (!p) return Promise.reject(new Error("请先完成会员登记并填写手机号"));
    return profileRequest(`/api/tuesday-match/micro-questions?phone=${encodeURIComponent(p)}`);
  },

  tuesdayMatchEnroll: (payload = {}) => {
    const body = phoneBody(payload);
    const phone = session.normalizePhone(body.phone || session.getPhone());
    if (!phone) {
      return Promise.reject(new Error("请先完成会员登记并填写手机号"));
    }
    body.phone = phone;
    return profileRequest("/api/tuesday-match/enroll", {
      method: "POST",
      data: body,
      retries: 2,
      timeout: 60000
    });
  },

  tuesdayMatchSubmitMicroAnswers: (answers) =>
    profileRequest("/api/tuesday-match/micro-questions/submit", {
      method: "POST",
      data: phoneBody({ answers: answers || [] }),
      retries: 1
    }),

  tuesdayMatchCancelEnrollment: () =>
    profileRequest("/api/tuesday-match/cancel-enrollment", {
      method: "POST",
      data: phoneBody({}),
      retries: 1
    }),

  tuesdayMatchSetAutoEnroll: (autoEnroll, weeklyMood) => {
    const body = { autoEnroll: !!autoEnroll };
    const mood = weeklyMood != null ? String(weeklyMood).trim() : "";
    if (mood) body.weeklyMood = mood.slice(0, 80);
    return profileRequest("/api/tuesday-match/preferences", {
      method: "POST",
      data: phoneBody(body),
      retries: 1
    });
  },

  tuesdayMatchSaveWeeklyMood: (weeklyMood) =>
    profileRequest("/api/tuesday-match/preferences", {
      method: "POST",
      data: phoneBody({ weeklyMood: String(weeklyMood || "").slice(0, 80) }),
      retries: 1
    }),

  tuesdayMatchConsent: (payload = {}) =>
    profileRequest("/api/tuesday-match/consent", {
      method: "POST",
      data: phoneBody(payload)
    }),

  tuesdayMatchFeedback: (payload = {}) =>
    profileRequest("/api/tuesday-match/feedback", {
      method: "POST",
      data: phoneBody(payload)
    }),

  tuesdayMatchArrival: (payload = {}) =>
    profileRequest("/api/tuesday-match/arrival", {
      method: "POST",
      data: phoneBody(payload)
    }),

  /**
   * 周五专场周期时间（报名 → 匹配 → 结果 → 见面）。
   * 以后台自定义时间为准，未自定义时后端返回内置周历规则。
   */
  tuesdayMatchSchedule: (weekKey) => {
    const qs = weekKey ? `?weekKey=${encodeURIComponent(weekKey)}` : "";
    return profileRequest(`/api/tuesday-match/schedule${qs}`);
  },

  /** 现场座位清单：留座座位号 + 可选的落座座位号 */
  tuesdayMatchOnsiteSeats: (weekKey) => {
    const p = session.normalizePhone(session.getPhone());
    if (!p) return Promise.reject(new Error("请先完成会员登记并填写手机号"));
    const qs = `?phone=${encodeURIComponent(p)}${
      weekKey ? `&weekKey=${encodeURIComponent(weekKey)}` : ""
    }`;
    return profileRequest(`/api/tuesday-match/onsite/seats${qs}`);
  },

  /**
   * 落座 / 离座。
   * action: "sit" | "leave"
   * side: "left" | "right"（点哪一侧就坐哪一侧；不传则由后端取空侧）
   */
  tuesdayMatchOnsiteSeat: (seatNo, weekKey, action = "sit", side = "") => {
    const p = session.normalizePhone(session.getPhone());
    if (!p) return Promise.reject(new Error("请先完成会员登记并填写手机号"));
    const qs = `?phone=${encodeURIComponent(p)}&seatNo=${encodeURIComponent(
      seatNo
    )}&action=${encodeURIComponent(action)}${
      side ? `&side=${encodeURIComponent(side)}` : ""
    }${weekKey ? `&weekKey=${encodeURIComponent(weekKey)}` : ""}`;
    return profileRequest(`/api/tuesday-match/onsite/seat${qs}`, {
      method: "POST"
    });
  },

  /**
   * 某座位上的关键词（同座的人的后台生成提示词）。
   * withInterpretation=1 时附带解读；withReveal=1 时附带「这是谁的关键词」。
   */
  tuesdayMatchOnsiteSeatContent: (seatNo, weekKey, options = {}) => {
    const p = session.normalizePhone(session.getPhone());
    if (!p) return Promise.reject(new Error("请先完成会员登记并填写手机号"));
    const qs = `?phone=${encodeURIComponent(p)}&seatNo=${encodeURIComponent(
      seatNo
    )}${weekKey ? `&weekKey=${encodeURIComponent(weekKey)}` : ""}${
      options.withInterpretation ? "&withInterpretation=1" : ""
    }${options.withReveal ? "&withReveal=1" : ""}${
      options.keyword ? `&keyword=${encodeURIComponent(options.keyword)}` : ""
    }${options.exclude ? `&exclude=${encodeURIComponent(options.exclude)}` : ""}`;
    return profileRequest(`/api/tuesday-match/onsite/seat-content${qs}`);
  },

  /** @deprecated 使用 getTuesdayMatchResult */
  getTuesdayMatch: () => {
    const phone = session.getPhone();
    if (!phone) return Promise.resolve(null);
    return profileRequest(`/api/tuesday-match/result?phone=${encodeURIComponent(phone)}`).catch(
      () => null
    );
  },

  /** @deprecated 煤球派对请使用 tuesdayMatchEnroll */
  createTuesdayMatch: () =>
    Promise.reject(new Error("请使用煤球派对页面报名")),

  createRandomMatch: () => apiRequest("/api/matches/random", { method: "POST" }),
  updateMatchStatus: (id, status) =>
    apiRequest(`/api/matches/${id}/status`, { method: "PUT", data: { status } }),
  getFriendMessages: (matchId) => apiRequest(`/api/matches/${matchId}/messages`),
  sendFriendMessage: (matchId, content) =>
    apiRequest(`/api/matches/${matchId}/messages`, { method: "POST", data: { content } }),
  feedCoalBall: (message) => apiRequest("/api/feed", { method: "POST", data: { message } }),
  chat: (message, history, level, levelTitle, extra) => {
    const memberId =
      (extra && extra.memberId) || session.getMemberId() || undefined;
    const phone = (extra && extra.phone) || session.getPhone() || undefined;
    return apiRequest("/api/chat", {
      method: "POST",
      data: {
        message,
        history,
        level,
        levelTitle,
        memberId,
        phone
      },
      timeout: 90000
    });
  },
  getCoalChatPersona: () => {
    // 已改为小程序本地 coal-ai-persona，不再请求 /api/chat/persona
    console.warn("[api] getCoalChatPersona deprecated — use coalAi.buildLocalPersona");
    return Promise.reject(new Error("PERSONA_LOCAL_ONLY"));
  },
  extractCoalChatInsights: (data) =>
    apiRequest("/api/chat/extract-insights", { method: "POST", data }),
  getChatHistory: (params) => {
    const q = [];
    if (params && params.memberId) q.push("memberId=" + encodeURIComponent(params.memberId));
    if (params && params.phone) q.push("phone=" + encodeURIComponent(params.phone));
    const qs = q.length ? "?" + q.join("&") : "";
    return apiRequest("/api/chat/history" + qs);
  },
  appendChatTurn: (data) =>
    apiRequest("/api/chat/turn", { method: "POST", data }),
  getCoalUsage: (params) => {
    const q = [];
    if (params && params.memberId) q.push("memberId=" + encodeURIComponent(params.memberId));
    if (params && params.phone) q.push("phone=" + encodeURIComponent(params.phone));
    const qs = q.length ? "?" + q.join("&") : "";
    return apiRequest("/api/coal/usage" + qs);
  },
  /** 库内择偶匹配池脱敏统计（软/强 + 同城/全国） */
  getCoalMatchPoolSummary: (params) => {
    const q = [];
    if (params && params.memberId) q.push("memberId=" + encodeURIComponent(params.memberId));
    if (params && params.phone) q.push("phone=" + encodeURIComponent(params.phone));
    const qs = q.length ? "?" + q.join("&") : "";
    return apiRequest("/api/coal/match-pool-summary" + qs, { timeout: 45000 });
  },
  markCoalChatPromptUsed: (data) =>
    apiRequest("/api/coal/chat-prompt/used", {
      method: "POST",
      data: data || {}
    }),

  getCoalGrowth: (params) => {
    const q = [];
    if (params && params.memberId) q.push("memberId=" + encodeURIComponent(params.memberId));
    if (params && params.phone) q.push("phone=" + encodeURIComponent(params.phone));
    const qs = q.length ? "?" + q.join("&") : "";
    return apiRequest("/api/coal/growth" + qs);
  },
  /** 本地发经验后，把等级/经验绝对值同步到服务端（只升不降） */
  syncCoalGrowth: (data) =>
    apiRequest("/api/coal/growth/sync", {
      method: "POST",
      data: data || {}
    }),
  fortune: (mood, extra = {}) =>
    apiRequest("/api/fortune", { method: "POST", data: { mood, ...(extra || {}) } }),
  suggest: (suggestion, extra = {}) =>
    apiRequest("/api/suggest", { method: "POST", data: { suggestion, ...(extra || {}) } }),
  health: () => apiRequest("/api/health"),
  profileHealth: () => apiRequest("/api/health"),

  searchPlaces: (keyword, extra = {}) => {
    const trimmed = String(keyword || "").trim();
    if (!trimmed) return Promise.resolve({ places: [] });
    return searchPlacesViaBackend(trimmed, extra).then((res) => {
      const places = (res && res.places) || [];
      if (places.length) return { places, configured: true };
      if (res && res.error) {
        const err = new Error(res.hint || res.error);
        err.tencentStatus = res.tencentStatus;
        return Promise.reject(err);
      }
      return { places: [], configured: !!(res && res.configured) };
    });
  },

  memberRegister: (data) => {
    const payload =
      data && typeof data === "object" ? { ...data } : {};
    // 编辑已有资料时必须带上 memberId + 会员 token，后端才能确认是「本人修改」，
    // 否则只会按手机号判断，误报「该手机号已登记 / 已被其他会员使用」。
    const memberId = String(payload.memberId || session.getMemberId() || "").trim();
    if (memberId) {
      payload.memberId = memberId;
      // 仅当手机号与本地会员一致时附上 token，避免换了手机号还把旧 token 带过去
      const localPhone = session.normalizePhone(session.getPhone());
      const payloadPhone = session.normalizePhone(payload.phone);
      const memberToken = session.getMemberToken();
      if (memberToken && !payload.token && (!payloadPhone || payloadPhone === localPhone)) {
        payload.token = memberToken;
      }
    } else {
      delete payload.memberId;
    }
    const phone = session.normalizePhone(payload.phone || session.getPhone());
    if (phone) payload.phone = phone;
    return memberRequest("/api/members/register", {
      method: "POST",
      data: payload,
      timeout: 60000,
      retries: 1
    }).then((res) => {
      if (res && res.syncedUserId) {
        session.saveUserId(res.syncedUserId);
      }
      if (res && res.ok && res.member) {
        const member = persistMemberResponse(res.member);
        return {
          member,
          updated: !!res.updated,
          isNew: !res.updated
        };
      }
      const member = (res && res.member) || res;
      if (!member || !member.memberId) {
        return Promise.reject(new Error((res && res.error) || "登记失败"));
      }
      return {
        member: persistMemberResponse(member),
        updated: !!(res && res.updated),
        isNew: !(res && res.updated)
      };
    });
  },

  getMember: (memberId) =>
    memberRequest(`/api/members/${encodeURIComponent(memberId)}`).then((res) => {
      const member = res.member || res;
      if (member && member.memberId) persistMemberResponse(member);
      return member;
    }),

  memberLookupByPhone: (phone) => {
    const normalized = session.normalizePhone(phone);
    if (!normalized) return Promise.reject(new Error("请输入有效手机号"));
    return memberRequest("/api/members/lookup-by-phone", {
      method: "POST",
      data: { phone: normalized }
    }).then((res) => {
      session.savePhone(normalized);
      if (res.memberId) session.saveMemberId(res.memberId);
      return res;
    });
  },

  listMemberPhotos: (memberId) =>
    memberRequest(`/api/members/${encodeURIComponent(memberId)}/photos`)
      .then((res) => {
        if (Array.isArray(res)) return res;
        return (res && res.photos) || [];
      }),

  getAssessmentQuestions: () =>
    profileRequest("/api/assessment/questions"),

  submitAssessment: (memberId, answers) =>
    profileRequest(`/api/members/${encodeURIComponent(memberId)}/assessment`, {
      method: "POST",
      data: { answers }
    }),

  getMemberAssessment: (memberId) =>
    memberRequest(`/api/members/${encodeURIComponent(memberId)}`)
      .then((res) => {
        const member = res.member || res;
        return member.assessment || null;
      }),

  uploadMemberPhoto: (memberId, filePath, phone) => {
    const photoVerify = require("./photo-verify");
    return photoVerify
      .preparePhotoForUpload(filePath)
      .then((preparedPath) =>
        ensureMemberUploadAuth(memberId, phone).then(({ memberId: mid, phone: p, token }) =>
          new Promise((resolve, reject) => {
            const formData = { memberId: mid };
            if (p) formData.phone = p;
            if (token) formData.token = token;
            const qs = [];
            if (token) qs.push(`token=${encodeURIComponent(token)}`);
            if (p) qs.push(`phone=${encodeURIComponent(p)}`);
            const query = qs.length ? `?${qs.join("&")}` : "";
            memberAccess.uploadFile({
              url: `${getProfileApiBase()}/api/members/${encodeURIComponent(mid)}/photos${query}`,
              filePath: preparedPath,
              name: "photos",
              formData,
              timeout: 120000,
              header: uploadFileHeaders(),
              success(res) {
                let data = {};
                try {
                  data = JSON.parse(res.data || "{}");
                } catch (e) {}
                if (res.statusCode >= 200 && res.statusCode < 300) {
                  resolve(data.photos || []);
                  return;
                }
                const msg =
                  (data && data.error) ||
                  (res.statusCode === 401
                    ? "无权上传照片，请重新保存资料后再试"
                    : res.statusCode === 400 && !data.error
                      ? "照片未上传成功，请换一张 JPG/PNG 照片再试"
                      : "照片上传失败");
                reject(new Error(msg));
              },
              fail(err) {
                reject(formatRequestError(err, getProfileApiBase(), "/api/members/.../photos"));
              }
            });
          })
        )
      );
  },

  deleteMemberPhoto: (memberId, photoId, phone) =>
    ensureMemberUploadAuth(memberId, phone).then(({ memberId: mid, phone: p, token }) => {
      const qs = [];
      if (token) qs.push(`token=${encodeURIComponent(token)}`);
      if (p) qs.push(`phone=${encodeURIComponent(p)}`);
      const query = qs.length ? `?${qs.join("&")}` : "";
      return memberRequest(
        `/api/members/${encodeURIComponent(mid)}/photos/${encodeURIComponent(photoId)}${query}`,
        { method: "DELETE" }
      );
    }),

  /* ================================================================== */
  /* 家庭版点餐                                                          */
  /* ================================================================== */

  /** 评级档位（拉完了 / 一般 / 普通 / 优质 / 绝美 / 夯） */
  getFamilyDiningRatingLevels: () =>
    apiRequest("/api/family-dining/rating-levels"),

  /** 菜单列表 */
  listFamilyDiningMenus: () =>
    apiRequest("/api/family-dining/menus"),

  /** 新建菜单 */
  createFamilyDiningMenu: (data) =>
    apiRequest("/api/family-dining/menus", {
      method: "POST",
      data: memberBody(data || {})
    }),

  /** 修改菜单 */
  updateFamilyDiningMenu: (menuId, data) =>
    apiRequest(`/api/family-dining/menus/${encodeURIComponent(menuId)}`, {
      method: "PUT",
      data: memberBody(data || {})
    }),

  /** 删除菜单 */
  deleteFamilyDiningMenu: (menuId) =>
    apiRequest(`/api/family-dining/menus/${encodeURIComponent(menuId)}`, {
      method: "DELETE"
    }),

  /** 菜单下的菜品 */
  listFamilyDiningDishes: (menuId) =>
    apiRequest(`/api/family-dining/menus/${encodeURIComponent(menuId)}/dishes`),

  /** 新增菜品（可带成品图） */
  createFamilyDiningDish: (menuId, data, filePath) => {
    const payload = memberBody(data || {});
    if (!filePath) {
      return apiRequest(`/api/family-dining/menus/${encodeURIComponent(menuId)}/dishes`, {
        method: "POST",
        data: payload
      });
    }
    return new Promise((resolve, reject) => {
      memberAccess.uploadFile({
        url: `${getApiBase()}/api/family-dining/menus/${encodeURIComponent(menuId)}/dishes`,
        filePath,
        name: "image",
        formData: payload,
        timeout: 120000,
        header: { ...authHeaders() },
        success(res) {
          let data = {};
          try {
            data = JSON.parse(res.data || "{}");
          } catch (e) {}
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(data);
          } else {
            reject(new Error((data && data.error) || "新增菜品失败"));
          }
        },
        fail(err) {
          reject(formatRequestError(err, getApiBase(), "/api/family-dining/menus/.../dishes"));
        }
      });
    });
  },

  /** 修改菜品 */
  updateFamilyDiningDish: (dishId, data) =>
    apiRequest(`/api/family-dining/dishes/${encodeURIComponent(dishId)}`, {
      method: "PUT",
      data: memberBody(data || {})
    }),

  /** 删除菜品 */
  deleteFamilyDiningDish: (dishId) =>
    apiRequest(`/api/family-dining/dishes/${encodeURIComponent(dishId)}`, {
      method: "DELETE"
    }),

  /** 下单点餐 */
  createFamilyDiningOrder: (data) =>
    apiRequest("/api/family-dining/orders", {
      method: "POST",
      data: memberBody(data || {})
    }),

  /**
   * 历史订单
   * @param {number|string} [limit]
   * @param {object} [filters] { date: 'YYYY-MM-DD', dish: '菜名关键词' }
   */
  listFamilyDiningOrders: (limit, filters) => {
    const params = [];
    if (limit) params.push(`limit=${encodeURIComponent(limit)}`);
    const f = filters || {};
    if (f.date) params.push(`date=${encodeURIComponent(f.date)}`);
    if (f.dish) params.push(`dish=${encodeURIComponent(f.dish)}`);
    const qs = params.length ? `?${params.join("&")}` : "";
    return apiRequest(`/api/family-dining/orders${qs}`);
  },

  /** 订单详情 */
  getFamilyDiningOrder: (orderId) =>
    apiRequest(`/api/family-dining/orders/${encodeURIComponent(orderId)}`),

  /** 删除历史订单（订单与点评一并删除） */
  deleteFamilyDiningOrder: (orderId) =>
    apiRequest(`/api/family-dining/orders/${encodeURIComponent(orderId)}`, {
      method: "DELETE"
    }),

  /** 某道菜的历史点评 */
  listFamilyDiningDishReviews: (dishId) =>
    apiRequest(`/api/family-dining/dishes/${encodeURIComponent(dishId)}/reviews`),

  /**
   * 上传单张成品图，返回 fileName。
   * 提交点评时通过 imageFiles 引用这些 fileName，从而支持一次提交多张图。
   */
  uploadFamilyDiningReviewImage: (orderId, dishId, filePath) => {
    const payload = memberBody({});
    return new Promise((resolve, reject) => {
      memberAccess.uploadFile({
        url: `${getApiBase()}/api/family-dining/reviews/${encodeURIComponent(
          orderId
        )}/${encodeURIComponent(dishId)}/images`,
        filePath,
        name: "image",
        formData: payload,
        timeout: 120000,
        header: { ...authHeaders() },
        success(res) {
          let data = {};
          try {
            data = JSON.parse(res.data || "{}");
          } catch (e) {}
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(data);
          } else {
            reject(new Error((data && data.error) || "上传成品图失败"));
          }
        },
        fail(err) {
          reject(
            formatRequestError(err, getApiBase(), "/api/family-dining/reviews/.../images")
          );
        }
      });
    });
  },

  /** 提交 / 更新菜品点评（评级 + 点评 + 成品图） */
  submitFamilyDiningReview: (data, filePaths) => {
    const payload = memberBody(data || {});
    const files = Array.isArray(filePaths) ? filePaths.filter(Boolean) : [];
    if (!files.length) {
      return apiRequest("/api/family-dining/reviews", {
        method: "POST",
        data: payload
      });
    }
    // 逐张上传成品图，拿到 fileName 后一并提交点评
    const orderId = payload.orderId;
    const dishId = payload.dishId;
    // ⚠️ 这里必须用 module.exports.xxx，不能写 api.xxx：
    // 本文件是 `module.exports = { ... }` 的对象字面量，
    // 里面并不存在名为 `api` 的变量，写 api.xxx 会直接抛
    // "api is not defined"，导致带成品图的点评永远提交失败。
    const uploadOne = (path) =>
      module.exports
        .uploadFamilyDiningReviewImage(orderId, dishId, path)
        .then((r) => r.fileName);
    return files
      .reduce(
        (chain, path) =>
          chain.then((acc) =>
            uploadOne(path).then((name) => acc.concat(name ? [name] : []))
          ),
        Promise.resolve([])
      )
      .then((imageFiles) =>
        apiRequest("/api/family-dining/reviews", {
          method: "POST",
          data: { ...payload, imageFiles }
        })
      );
  },

  /** 删除菜品点评 */
  deleteFamilyDiningReview: (orderId, dishId) =>
    apiRequest(
      `/api/family-dining/reviews/${encodeURIComponent(orderId)}/${encodeURIComponent(dishId)}`,
      { method: "DELETE" }
    ),

  /* ---------------- 订单级点评（点评针对整个订单） ---------------- */

  /**
   * 上传订单点评成品图，返回 fileName。
   * 落地目录：uploads/family-dining/order-reviews/<orderId>/
   */
  uploadFamilyDiningOrderReviewImage: (orderId, filePath) => {
    const payload = memberBody({});
    return new Promise((resolve, reject) => {
      memberAccess.uploadFile({
        url: `${getApiBase()}/api/family-dining/order-reviews/${encodeURIComponent(
          orderId
        )}/images`,
        filePath,
        name: "image",
        formData: payload,
        timeout: 120000,
        header: { ...authHeaders() },
        success(res) {
          let data = {};
          try {
            data = JSON.parse(res.data || "{}");
          } catch (e) {}
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(data);
          } else {
            reject(new Error((data && data.error) || "上传成品图失败"));
          }
        },
        fail(err) {
          reject(
            formatRequestError(
              err,
              getApiBase(),
              "/api/family-dining/order-reviews/.../images"
            )
          );
        }
      });
    });
  },

  /** 提交 / 更新订单点评（整单点评 + 成品图） */
  submitFamilyDiningOrderReview: (data, filePaths) => {
    const payload = memberBody(data || {});
    const files = Array.isArray(filePaths) ? filePaths.filter(Boolean) : [];
    if (!files.length) {
      return apiRequest("/api/family-dining/order-reviews", {
        method: "POST",
        data: payload
      });
    }
    const orderId = payload.orderId;
    // ⚠️ 必须用 module.exports.xxx（见 submitFamilyDiningReview 的注释）
    const uploadOne = (path) =>
      module.exports
        .uploadFamilyDiningOrderReviewImage(orderId, path)
        .then((r) => r.fileName);
    return files
      .reduce(
        (chain, path) =>
          chain.then((acc) =>
            uploadOne(path).then((name) => acc.concat(name ? [name] : []))
          ),
        Promise.resolve([])
      )
      .then((imageFiles) =>
        apiRequest("/api/family-dining/order-reviews", {
          method: "POST",
          data: { ...payload, imageFiles }
        })
      );
  },

  /** 删除订单点评 */
  deleteFamilyDiningOrderReview: (orderId) =>
    apiRequest(`/api/family-dining/order-reviews/${encodeURIComponent(orderId)}`, {
      method: "DELETE"
    })
};

function ensureMemberUploadAuth(memberId, phone) {
  const mid = String(memberId || session.getMemberId() || "").trim();
  const p = session.normalizePhone(phone || session.getPhone());
  let token = session.getMemberToken();
  if (mid && p && (token || p)) {
    return Promise.resolve({ memberId: mid, phone: p, token });
  }
  if (!mid) {
    return Promise.reject(new Error("请先完成会员登记"));
  }
  return memberRequest(`/api/members/${encodeURIComponent(mid)}`)
    .then((res) => {
      const member = res.member || res;
      if (member) persistMemberResponse(member);
      return {
        memberId: mid,
        phone: session.normalizePhone(
          (member && member.profile && member.profile.phone) || p
        ),
        token: session.getMemberToken()
      };
    })
    .then((auth) => {
      if (!auth.token && !auth.phone) {
        throw new Error("无法验证上传权限，请重新保存资料后再试");
      }
      return auth;
    });
}
