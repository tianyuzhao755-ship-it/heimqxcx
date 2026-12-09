/**
 * 煤球派对 · 本地测试面板的接口封装
 *
 * ⚠️ 只在「开发者工具 + 本地 API」下使用（见 friday-match-devkit.isDevPanelEnabled）。
 * 这里调用的是**已存在的**后台管理接口，不新增任何生产接口。
 *
 * 管理 PIN 不写死在代码里：由使用者在测试面板中输入一次，缓存在本地 Storage。
 */

/**
 * 后台管理 PIN 的本地缓存 key
 * 注意：这是本地开发用的管理员 PIN，不是会员凭证。
 */
const ADMIN_PIN_STORAGE_KEY = "coal_friday_match_dev_admin_pin";

/* ------------------------------------------------------------------ */
/* 基础请求                                                            */
/* ------------------------------------------------------------------ */

function getApiBase() {
  try {
    return require("./config").getApiBase();
  } catch (e) {
    return "";
  }
}

function getAdminPin() {
  try {
    const v = wx.getStorageSync(ADMIN_PIN_STORAGE_KEY);
    return v ? String(v) : "";
  } catch (e) {
    return "";
  }
}

function setAdminPin(pin) {
  try {
    const v = String(pin || "").trim();
    if (v) wx.setStorageSync(ADMIN_PIN_STORAGE_KEY, v);
    else wx.removeStorageSync(ADMIN_PIN_STORAGE_KEY);
  } catch (e) {}
}

/**
 * 调用后台管理接口
 * @param {string} method GET|POST
 * @param {string} path  以 / 开头
 * @param {object} [body]
 */
function adminRequest(method, path, body) {
  const base = getApiBase();
  if (!base) return Promise.reject(new Error("未配置 API 地址"));
  const pin = getAdminPin();
  if (!pin) return Promise.reject(new Error("请先填写管理 PIN"));
  return new Promise((resolve, reject) => {
    wx.request({
      url: `${base}${path}`,
      method: method || "GET",
      data: body || {},
      timeout: 30000,
      header: {
        "Content-Type": "application/json",
        "X-Admin-Pin": pin
      },
      success(res) {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(res.data);
          return;
        }
        const msg = (res.data && (res.data.error || res.data.message)) || "";
        reject(new Error(msg || `请求失败（HTTP ${res.statusCode}）`));
      },
      fail(err) {
        reject(new Error((err && err.errMsg) || "网络请求失败"));
      }
    });
  });
}

/** 调用会员侧公开接口（无需登录态） */
function publicRequest(method, path, body) {
  const base = getApiBase();
  if (!base) return Promise.reject(new Error("未配置 API 地址"));
  return new Promise((resolve, reject) => {
    wx.request({
      url: `${base}${path}`,
      method: method || "GET",
      data: body || {},
      timeout: 30000,
      header: { "Content-Type": "application/json" },
      success(res) {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(res.data);
          return;
        }
        const msg = (res.data && (res.data.error || res.data.message)) || "";
        reject(new Error(msg || `请求失败（HTTP ${res.statusCode}）`));
      },
      fail(err) {
        reject(new Error((err && err.errMsg) || "网络请求失败"));
      }
    });
  });
}

/* ------------------------------------------------------------------ */
/* 期次：读取 / 备份 / 改时间 / 还原                                   */
/* ------------------------------------------------------------------ */

/** 读取全部期次 */
function listPeriods() {
  return adminRequest("GET", "/api/manage/tuesday-match/periods").then((r) => ({
    ok: true,
    periods: (r && r.periods) || [],
    mode: (r && r.mode) || "",
    activeWeekKey: (r && r.activeWeekKey) || ""
  }));
}

/**
 * 备份某个期次的时间窗（只留改时间需要的字段）
 * @returns {object} 可直接喂给 savePeriod 的 payload
 */
function backupPeriod(weekKey) {
  return listPeriods().then((r) => {
    const hit = r.periods.find((p) => p.weekKey === weekKey);
    if (!hit) throw new Error(`找不到期次 ${weekKey}`);
    return {
      periodId: hit.periodId,
      weekKey: hit.weekKey,
      title: hit.title,
      enrollStart: hit.enrollStart,
      enrollEnd: hit.enrollEnd,
      matchStart: hit.matchStart,
      matchEnd: hit.matchEnd,
      confirmStart: hit.confirmStart,
      confirmEnd: hit.confirmEnd,
      meetingStart: hit.meetingStart,
      meetingEnd: hit.meetingEnd,
      source: hit.source,
      status: hit.status,
      sortOrder: hit.sortOrder,
      note: hit.note,
      config: hit.config
    };
  });
}

/**
 * 保存期次时间窗
 * @param {object} payload backupPeriod 的返回值 + 新的时间
 */
function savePeriod(payload) {
  return adminRequest("POST", "/api/manage/tuesday-match/periods", payload).then(
    (r) => {
      if (r && r.error) throw new Error(r.error);
      return r;
    }
  );
}

/**
 * 把期次切到指定阶段（现在正好落在该阶段）
 * @param {string} weekKey
 * @param {string} phase enroll|compute|results|meeting
 * @param {object} windows buildPhaseWindows() 的返回值
 */
function applyPhaseWindows(weekKey, phase, windows) {
  return backupPeriod(weekKey).then((backup) => {
    return savePeriod(
      Object.assign({}, backup, {
        enrollStart: windows.enrollStart,
        enrollEnd: windows.enrollEnd,
        matchStart: windows.matchStart,
        matchEnd: windows.matchEnd,
        confirmStart: windows.confirmStart,
        confirmEnd: windows.confirmEnd,
        meetingStart: windows.meetingStart,
        meetingEnd: windows.meetingEnd,
        note: `[测试面板] ${phase} @ ${new Date().toISOString()}`
      })
    ).then(() => ({ ok: true, backup, phase }));
  });
}
/** 还原期次（把备份里的时间写回去） */
function restorePeriod(backup) {
  if (!backup || !backup.weekKey) {
    return Promise.reject(new Error("没有可还原的备份"));
  }
  return savePeriod(
    Object.assign({}, backup, {
      note: backup.note ? "" : backup.note
    })
  ).then((r) => ({ ok: true, restored: backup.weekKey }));
}

/* ------------------------------------------------------------------ */
/* 匹配 / 报名                                                         */
/* ------------------------------------------------------------------ */

/** 强制跑一次匹配（立刻产出配对结果） */
function runMatch(weekKey) {
  return adminRequest("POST", "/api/manage/tuesday-match/run", {
    weekKey: weekKey || ""
  }).then((r) => {
    if (r && r.error) throw new Error(r.error);
    return r;
  });
}

/** 后台代报名（让别的账号直接进入「已报名」状态） */
function adminEnroll(weekKey, memberIds) {
  return adminRequest("POST", "/api/manage/tuesday-match/enroll", {
    weekKey: weekKey || "",
    memberIds: memberIds || []
  }).then((r) => {
    if (r && r.error) throw new Error(r.error);
    return r;
  });
}

/** 后台取消报名 */
function adminCancel(weekKey, memberIds) {
  return adminRequest("POST", "/api/manage/tuesday-match/cancel", {
    weekKey: weekKey || "",
    memberIds: memberIds || []
  }).then((r) => {
    if (r && r.error) throw new Error(r.error);
    return r;
  });
}

/** 后台禁用 / 恢复某会员本期配对 */
function adminBan(weekKey, memberId, note) {
  return adminRequest("POST", "/api/manage/tuesday-match/ban", {
    weekKey: weekKey || "",
    memberId: memberId || "",
    note: note || ""
  }).then((r) => {
    if (r && r.error) throw new Error(r.error);
    return r;
  });
}

function adminRestoreNormal(weekKey, memberId, note) {
  return adminRequest("POST", "/api/manage/tuesday-match/restore-normal", {
    weekKey: weekKey || "",
    memberId: memberId || "",
    note: note || ""
  }).then((r) => {
    if (r && r.error) throw new Error(r.error);
    return r;
  });
}

/* ------------------------------------------------------------------ */
/* 会员查询                                                            */
/* ------------------------------------------------------------------ */

/** 按手机号查会员（公开接口） */
function lookupByPhone(phone) {
  return publicRequest("POST", "/api/members/lookup-by-phone", {
    phone: String(phone || "").replace(/\D/g, "")
  });
}

/**
 * 用管理 PIN 拉会员详情（含 qrPayload.token，即会员 token）。
 * 拿到 token 才能建立完整登录态（煤球派对本身按手机号鉴权，
 * 但其他页面依赖 X-Member-Token，所以切换账号时一并写入）。
 * @param {string} memberId
 */
function getMemberById(memberId) {
  return adminRequest(
    "GET",
    `/api/members/${encodeURIComponent(String(memberId || "").trim())}`
  ).then((r) => {
    const member = (r && r.member) || r;
    if (!member || !member.memberId) throw new Error("拉不到会员详情");
    return member;
  });
}

/**
 * 列出可作为测试账号的会员（管理接口）。
 * 只取有手机号的，因为煤球派对的接口按手机号鉴权。
 * @param {object} [query] { phone, q, pageSize }
 */
function listMembers(query) {
  const q = query || {};
  const qs = Object.keys(q)
    .filter((k) => q[k] != null && q[k] !== "")
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(q[k])}`)
    .join("&");
  return adminRequest(
    "GET",
    `/api/members?pageSize=50${qs ? `&${qs}` : ""}`
  ).then((r) => {
    const rows = (r && r.members) || [];
    const members = [];
    for (const row of rows) {
      const p = row.profile || {};
      const phone = String(p.phone || row.phone || "").trim();
      if (!phone) continue;
      members.push({
        memberId: row.memberId,
        phone,
        name: p.coalNickname || p.name || row.name || phone.slice(-4),
        status: row.status || "",
        expired: !!row.expired,
        tier: row.tier || ""
      });
    }
    return { members, total: (r && r.total) || rows.length };
  });
}

/**
 * 把后台 result 响应压成「这个号现在能不能操作」的摘要。
 *
 * 手动测试最常踩的坑：账号被后台自动降权（consent_timeout 等）或被管理员禁配，
 * 页面只显示一句提示，看不出是哪个原因、能不能解封。
 * 这里把原因和可操作项都明确列出来。
 *
 * 后台有两种「不可操作」状态，两种都能被 restore-normal 解封：
 *   ① status='blocked'       + blocked=true       → 资料/超时降权（meta.tuesdayMatchBlocked）
 *   ② status='admin_banned'  + adminBanned=true   → 管理员手动禁配
 */
function summarizeStatus(res) {
  const data = res || {};
  const blocked = !!data.blocked;
  const adminBanned = !!data.adminBanned;
  const notOperable = blocked || adminBanned;
  return {
    ok: !!data.ok,
    weekKey: data.weekKey || "",
    phase: data.phase || "",
    phaseLabel: data.phaseLabel || "",
    status: data.status || "",
    blocked,
    adminBanned,
    blockedReason: data.blockedReason || (adminBanned ? "admin_banned" : ""),
    blockedMessage: notOperable ? (data.message || "") : "",
    enrolled: !!data.enrolled,
    canEnroll: data.canEnroll === true,
    matched: !!(data.match || data.pair || data.partner),
    partnerName:
      (data.match && (data.match.partnerName || data.match.name)) ||
      data.partnerName ||
      "",
    needRegister: !!data.needRegister
  };
}

/** 查某会员在本期的状态（是否已报名、是否已配对、是否被禁配） */
function memberStatus(phone) {
  return publicRequest(
    "GET",
    `/api/tuesday-match/result?phone=${encodeURIComponent(String(phone || "").replace(/\D/g, ""))}`
  ).then(summarizeStatus);
}

/** 流程步骤的中文标签 */
const FLOW_STEP_LABELS = {
  blocked: "被禁配",
  consent: "① 确认留座",
  waiting_partner: "① 等对方确认留座",
  pairing: "② 确认到场",
  waiting_arrival: "② 等对方到场",
  meeting: "③ 见面计时",
  date: "④ 填写反馈",
  done: "⑤ 已完成",
  rejected: "已取消留座"
};

/**
 * 把后台 result 响应压成「这个号现在处于流程哪一步」。
 *
 * 五步：consent（确认留座）→ pairing（确认到场）→ waiting_arrival（等对方）
 *      → meeting（见面计时）→ date（填写反馈）
 */
function readFlowStep(res) {
  const d = (res || {}) || {};
  const fb = d.feedback || {};
  const reveal = d.reveal || {};
  if (d.status === "blocked" || d.status === "admin_banned") return "blocked";
  if (fb.dateFeedbackSubmitted) return "done";
  if (!fb.consentSubmitted) return "consent";
  if (fb.decision === "reject") return "rejected";
  if (reveal.waitingPartner) return "waiting_partner";
  if (reveal.mutualAccept && !fb.arrivalStatus) return "pairing";
  if (reveal.mutualAccept && !reveal.mutualArrival) return "waiting_arrival";
  if (reveal.mutualAccept) return "meeting";
  return "consent";
}

/** 查某号当前处于流程哪一步（供面板显示进度） */
function flowStep(phone) {
  return publicRequest(
    "GET",
    `/api/tuesday-match/result?phone=${encodeURIComponent(String(phone || "").replace(/\D/g, ""))}`
  ).then((res) => {
    const step = readFlowStep(res);
    return {
      ok: true,
      step,
      label: FLOW_STEP_LABELS[step] || step,
      canSubmitDateFeedback: res && res.canSubmitDateFeedback === true
    };
  });
}

/**
 * 清掉某期某些会员的意向/到场/反馈记录（仅测试模式）。
 *
 * 存在的意义：线上「24 小时未处理自动拒绝」会留下一行 reject 记录，
 * 而 tuesday_match_feedback 上有 UNIQUE(week_key, member_id)，
 * 这一行会让该会员这一期**再也点不了「确认留座」**。
 * 手动测试要能反复跑完整流程，就必须先把遗留数据清掉。
 *
 * 后台只在 TUESDAY_MATCH_TEST_MODE=1 时开放这个接口。
 */
function resetFeedbacks(weekKey, memberIds) {
  return adminRequest("POST", "/api/manage/tuesday-match/reset-feedbacks", {
    weekKey: weekKey || "",
    memberIds: memberIds || []
  }).then((r) => {
    if (r && r.error) throw new Error(r.error);
    return r;
  });
}

/**
 * 代点「确认留座」。
 *
 * 幂等处理：历史遗留的意向行（多为 24 小时未处理自动拒绝）会让后台返回
 * 「您已提交意向，不可重复操作」。这里不直接报错，而是先查这个号当前
 * 已经走到哪一步：
 *   - 已经不在「待确认」阶段 → 说明这一步其实做过了，返回成功
 *   - 还停在「待确认」→ 说明是真正的遗留 reject 行，提示清理
 */
function submitConsent(phone, weekKey) {
  const p = String(phone || "").replace(/\D/g, "");
  return publicRequest("POST", "/api/tuesday-match/consent", {
    phone: p,
    weekKey: weekKey || "",
    decision: "accept"
  })
    .then((r) => {
      if (r && r.error) throw new Error(r.error);
      return r;
    })
    .catch((err) => {
      const msg = (err && err.message) || "";
      if (!/不可重复操作/.test(msg)) throw err;
      return flowStep(p).then((s) => {
        if (s && s.step !== "consent" && s.step !== "waiting_partner") {
          return { ok: true, alreadyDone: true, step: s.step };
        }
        throw new Error(
          "存在历史遗留的意向记录，本期无法再次留座。" +
            "请在项目根目录执行 npm run friday:reset 清掉遗留数据后重试。"
        );
      });
    });
}

/** 代点「确认到场」 */
function submitArrival(phone, weekKey) {
  return publicRequest("POST", "/api/tuesday-match/arrival", {
    phone: String(phone || "").replace(/\D/g, ""),
    weekKey: weekKey || "",
    arrival: "confirmed"
  }).then((r) => {
    if (r && r.error) throw new Error(r.error);
    return r;
  });
}

/** 解封：把被后台降权（consent_timeout 等）的会员恢复为正常 */
function restoreNormal(weekKey, memberId, note) {
  return adminRequest("POST", "/api/manage/tuesday-match/restore-normal", {
    weekKey: weekKey || "",
    memberId: memberId || "",
    note: note || ""
  }).then((r) => {
    if (r && r.error) throw new Error(r.error);
    return r;
  });
}

module.exports = {
  ADMIN_PIN_STORAGE_KEY,
  getAdminPin,
  setAdminPin,
  adminRequest,
  publicRequest,
  listPeriods,
  backupPeriod,
  savePeriod,
  applyPhaseWindows,
  restorePeriod,
  runMatch,
  adminEnroll,
  adminCancel,
  adminBan,
  adminRestoreNormal,
  lookupByPhone,
  getMemberById,
  listMembers,
  memberStatus,
  summarizeStatus,
  restoreNormal,
  resetFeedbacks,
  flowStep,
  readFlowStep,
  submitConsent,
  submitArrival,
  FLOW_STEP_LABELS
};
