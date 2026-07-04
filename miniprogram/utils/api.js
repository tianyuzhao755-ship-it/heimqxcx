const { getApiBase, getProfileApiBase, isCoalAppEnabled, isWechatAuthEnabled, getTencentMapKey, getPlaceSearchRegion } = require("./config");
const session = require("./session");
const wechatSession = require("./wechat-session");
const memberCache = require("./member-cache");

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
    const isIp = /^\d{1,3}(\.\d{1,3}){3}/.test(base.replace(/^https?:\/\//, "").split(":")[0]);
    let hint = "请检查网络与后端地址配置";
    if (isIp) {
      hint = "小程序不能使用 IP 地址请求 API，请将 config.js 中 PROD_API_BASE 改为域名（如 https://heimq.cn），并在微信公众平台配置合法域名";
    } else if (/106\.54\.239\.208|heimq\.cn/i.test(base)) {
      hint =
        "线上服务器需配置有效 HTTPS 证书（不可用自签名）。域名 heimq.cn 需解析到 " +
        "106.54.239.208，并在微信公众平台添加 request 合法域名 https://heimq.cn";
    }
    return new Error(`无法连接服务器 ${base}${url}。${hint}`);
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
            const body = res.data;
            let msg = "";
            if (body && typeof body === "object") {
              msg = body.error || body.message || body.detail || "";
            } else if (typeof body === "string" && body.trim() && !body.trim().startsWith("<")) {
              msg = body.trim();
            }
            if (!msg) {
              msg = `请求失败 (${res.statusCode})`;
            }
            const err = new Error(msg);
            err.statusCode = res.statusCode;
            err.response = body;
            reject(err);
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

  return attempt(0);
}

function authHeaders() {
  const token = wechatSession.getAuthToken();
  const headers = {};
  if (token) headers["X-Auth-Token"] = token;
  return headers;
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
  const body = { ...extra };
  if (memberId) body.memberId = memberId;
  if (phone) body.phone = phone;
  return body;
}

function requireMemberId() {
  const memberId = session.getMemberId();
  if (!memberId) {
    return Promise.reject(new Error("请先完成会员登记"));
  }
  return Promise.resolve(memberId);
}

function ensureMemberForSocial() {
  const memberId = session.getMemberId();
  const phone = session.normalizePhone(session.getPhone());
  if (memberId && phone) {
    return Promise.resolve(memberId);
  }
  if (!memberId) {
    return Promise.reject(new Error("请先完成会员登记"));
  }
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
    });
}

function phoneBody(extra = {}) {
  const phone = session.getPhone();
  const body = { ...extra };
  if (phone) body.phone = phone;
  return body;
}

function uploadSocialActivityFile(activityId, filePath, useGallery) {
  const endpoint = useGallery
    ? `/api/social-activities/${encodeURIComponent(activityId)}/images`
    : `/api/social-activities/${encodeURIComponent(activityId)}/cover`;
  return ensureMemberForSocial().then(() =>
    new Promise((resolve, reject) => {
      const fd = { memberId: session.getMemberId() };
      const phone = session.getPhone();
      if (phone) fd.phone = phone;
      const token = session.getMemberToken();
      if (token) fd.token = token;
      wx.uploadFile({
        url: `${getProfileApiBase()}${endpoint}`,
        filePath,
        name: useGallery ? "image" : "cover",
        formData: fd,
        timeout: 120000,
        header: {
          ...profileHeaders()
        },
        success(res) {
          let data = {};
          try {
            data = JSON.parse(res.data || "{}");
          } catch (e) {}
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(data);
          } else {
            reject(new Error((data && data.error) || "图片上传失败"));
          }
        },
        fail(err) {
          reject(formatRequestError(err, getProfileApiBase(), endpoint));
        }
      });
    })
  );
}

function uploadSocialActivityCover(activityId, filePath) {
  return uploadSocialActivityFile(activityId, filePath, true);
}

function uploadSocialActivityImages(activityId, filePaths) {
  const list = (filePaths || []).filter(Boolean);
  if (!list.length) return Promise.resolve([]);
  return list.reduce(
    (chain, filePath) =>
      chain.then((results) =>
        uploadSocialActivityFile(activityId, filePath, true).then((res) => results.concat(res))
      ),
    Promise.resolve([])
  );
}

function persistWechatLogin(result) {
  if (!result) return result;
  wechatSession.saveWechatSession(result);
  if (result.userId != null) session.saveUserId(result.userId);
  if (result.user) {
    persistProfileUser(result.user);
  }
  return result;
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
        resolve({
          places: mapTencentPlaceRows(body.data, keyword),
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
  wechatLogin: (code) => {
    if (!isWechatAuthEnabled()) {
      return Promise.reject(new Error("微信登录接口未启用"));
    }
    return apiRequest("/api/auth/wechat/login", {
      method: "POST",
      data: { code }
    }).then(persistWechatLogin);
  },

  wechatAuthStatus: () => {
    if (!isWechatAuthEnabled()) {
      return Promise.resolve({
        loggedIn: false,
        hasPhone: session.hasBoundPhone(),
        phone: session.getPhone() || ""
      });
    }
    return apiRequest("/api/auth/wechat/status");
  },

  wechatConfig: () => {
    if (!isWechatAuthEnabled()) {
      return Promise.resolve({ wechatReady: false, phoneBindViaWechat: false });
    }
    return apiRequest("/api/auth/wechat/config");
  },

  wechatBindPhoneCode: (code) => {
    if (!isWechatAuthEnabled()) {
      return Promise.reject(new Error("微信手机号绑定未启用"));
    }
    return apiRequest("/api/auth/wechat/bind-phone-code", {
      method: "POST",
      data: { code }
    }).then((res) => {
      if (res.phone) session.savePhone(res.phone);
      return res;
    });
  },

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

  getMySocialActivities: () =>
    ensureMemberForSocial().then(() =>
      profileRequest(`/api/social-activities/mine${memberQuery()}`)
    ),

  createSocialActivity: (data) =>
    ensureMemberForSocial().then(() =>
      profileRequest("/api/social-activities", {
        method: "POST",
        data: memberBody(data)
      })
    ),

  updateSocialActivity: (activityId, data) =>
    ensureMemberForSocial().then(() =>
      profileRequest(`/api/social-activities/${encodeURIComponent(activityId)}`, {
        method: "PUT",
        data: memberBody(data)
      })
    ),

  deleteSocialActivityImage: (activityId, imageIndex) =>
    ensureMemberForSocial().then(() =>
      profileRequest(
        `/api/social-activities/${encodeURIComponent(activityId)}/images/${encodeURIComponent(imageIndex)}${memberQuery()}`,
        { method: "DELETE" }
      )
    ),

  registerSocialActivity: (activityId, opts) =>
    ensureMemberForSocial().then(() =>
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

  revokeSocialActivity: (activityId) =>
    ensureMemberForSocial().then(() =>
      profileRequest(`/api/social-activities/${encodeURIComponent(activityId)}/revoke`, {
        method: "POST",
        data: memberBody({})
      })
    ),

  uploadSocialActivityCover,
  uploadSocialActivityImages,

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
          wx.uploadFile({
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

  getTuesdayMatchMicroQuestions: (phone) => {
    const p = session.normalizePhone(phone || session.getPhone());
    if (!p) return Promise.reject(new Error("请先完成会员登记并填写手机号"));
    return profileRequest(`/api/tuesday-match/micro-questions?phone=${encodeURIComponent(p)}`);
  },

  tuesdayMatchEnroll: (payload = {}) =>
    profileRequest("/api/tuesday-match/enroll", {
      method: "POST",
      data: phoneBody(payload)
    }),

  tuesdayMatchSubmitMicroAnswers: (answers) =>
    profileRequest("/api/tuesday-match/micro-questions/submit", {
      method: "POST",
      data: phoneBody({ answers: answers || [] })
    }),

  tuesdayMatchCancelEnrollment: () =>
    profileRequest("/api/tuesday-match/cancel-enrollment", {
      method: "POST",
      data: phoneBody({})
    }),

  tuesdayMatchSetAutoEnroll: (autoEnroll, weeklyMood) => {
    const body = { autoEnroll: !!autoEnroll };
    const mood = weeklyMood != null ? String(weeklyMood).trim() : "";
    if (mood) body.weeklyMood = mood.slice(0, 80);
    return profileRequest("/api/tuesday-match/preferences", {
      method: "POST",
      data: phoneBody(body)
    });
  },

  tuesdayMatchSaveWeeklyMood: (weeklyMood) =>
    profileRequest("/api/tuesday-match/preferences", {
      method: "POST",
      data: phoneBody({ weeklyMood: String(weeklyMood || "").slice(0, 80) })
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

  /** @deprecated 使用 getTuesdayMatchResult */
  getTuesdayMatch: () => {
    const phone = session.getPhone();
    if (!phone) return Promise.resolve(null);
    return profileRequest(`/api/tuesday-match/result?phone=${encodeURIComponent(phone)}`).catch(
      () => null
    );
  },

  /** @deprecated 周二匹配请使用 tuesdayMatchEnroll */
  createTuesdayMatch: () =>
    Promise.reject(new Error("请使用周二匹配页面报名，不再支持即时假匹配")),

  createRandomMatch: () => apiRequest("/api/matches/random", { method: "POST" }),
  updateMatchStatus: (id, status) =>
    apiRequest(`/api/matches/${id}/status`, { method: "PUT", data: { status } }),
  getFriendMessages: (matchId) => apiRequest(`/api/matches/${matchId}/messages`),
  sendFriendMessage: (matchId, content) =>
    apiRequest(`/api/matches/${matchId}/messages`, { method: "POST", data: { content } }),
  feedCoalBall: (message) => apiRequest("/api/feed", { method: "POST", data: { message } }),
  chat: (message, history, level, levelTitle) =>
    apiRequest("/api/chat", { method: "POST", data: { message, history, level, levelTitle } }),
  fortune: (mood) => apiRequest("/api/fortune", { method: "POST", data: { mood } }),
  suggest: (suggestion) => apiRequest("/api/suggest", { method: "POST", data: { suggestion } }),
  health: () => apiRequest("/api/health"),
  profileHealth: () => apiRequest("/api/health"),

  searchPlaces: (keyword, extra = {}) => {
    const trimmed = String(keyword || "").trim();
    if (!trimmed) return Promise.resolve({ places: [] });
    const direct = searchPlacesViaTencent(trimmed, extra);
    if (direct) return direct;
    return searchPlacesViaBackend(trimmed, extra);
  },

  memberRegister: (data) => {
    const payload =
      data && typeof data === "object" ? { ...data } : {};
    delete payload.memberId;
    return memberRequest("/api/members/register", {
      method: "POST",
      data: payload,
      timeout: 60000,
      retries: 1
    }).then((res) => {
      if (res && res.ok && res.member) {
        return persistMemberResponse(res.member);
      }
      const member = (res && res.member) || res;
      if (!member || !member.memberId) {
        return Promise.reject(new Error((res && res.error) || "登记失败"));
      }
      return persistMemberResponse(member);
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

  uploadMemberPhoto: (memberId, filePath, phone) =>
    ensureMemberUploadAuth(memberId, phone).then(({ memberId: mid, phone: p, token }) =>
      new Promise((resolve, reject) => {
        const formData = { memberId: mid };
        if (p) formData.phone = p;
        if (token) formData.token = token;
        wx.uploadFile({
          url: `${getProfileApiBase()}/api/members/${encodeURIComponent(mid)}/photos`,
          filePath,
          name: "photos",
          formData,
          timeout: 120000,
          header: {
            ...profileHeaders()
          },
          success(res) {
            let data = {};
            try {
              data = JSON.parse(res.data || "{}");
            } catch (e) {}
            if (res.statusCode >= 200 && res.statusCode < 300) {
              resolve(data.photos || []);
            } else {
              reject(new Error((data && data.error) || "照片上传失败"));
            }
          },
          fail(err) {
            reject(formatRequestError(err, getProfileApiBase(), "/api/members/.../photos"));
          }
        });
      })
    )
};

function ensureMemberUploadAuth(memberId, phone) {
  const mid = String(memberId || session.getMemberId() || "").trim();
  const p = session.normalizePhone(phone || session.getPhone());
  let token = session.getMemberToken();
  if (mid && token && p) {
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
