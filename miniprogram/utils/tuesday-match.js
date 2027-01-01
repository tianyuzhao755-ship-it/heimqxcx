const config = require("./config");
const cancelQuotaUtil = require("./tuesday-match-cancel-quota");
const scheduleUtil = require("./tuesday-schedule");

const DAILY_CANCEL_LIMIT_FALLBACK = cancelQuotaUtil.DAILY_LIMIT || 3;
const DAILY_ENROLL_LIMIT_BTN_TEXT = cancelQuotaUtil.LIMIT_EXCEEDED_BTN_TEXT;

/**
 * 取某期的时间表来源（时段本体）。
 * 优先级：接口返回的 schedule 快照 → 本地缓存 → 空（走内置周历）。
 */
function resolveScheduleSource(data) {
  const direct = data && data.schedule;
  if (direct && (direct.registration || direct.meeting)) return direct;
  const cached = scheduleUtil.getCached();
  if (cached) {
    const fromCache = cached.schedule || cached;
    if (fromCache && (fromCache.registration || fromCache.meeting)) return fromCache;
  }
  return null;
}

/**
 * 报名窗口文案：后台自定义优先，未自定义时回退内置周历。
 */
function resolveEnrollWindowText(data, weekKey) {
  const src = resolveScheduleSource(data);
  if (src) {
    const text = scheduleUtil.getEnrollWindowText(src);
    if (text) return text;
  }
  return formatEnrollWindowLabel(weekKey || (data && data.weekKey));
}

/**
 * 见面时间文案：后台自定义优先，未自定义时回退内置周历。
 */
function resolveMeetingText(data, weekKey) {
  const src = resolveScheduleSource(data);
  if (src) {
    const text = scheduleUtil.getMeetingText(src);
    if (text) return text;
  }
  return formatMeetingWindowLabel(weekKey || (data && data.weekKey));
}

/**
 * 结果公布时刻文案：后台自定义优先，未自定义时回退内置周历。
 *
 * ⚠️ 注意：这里**不能**回调 formatResultsRevealLabel()。
 * formatResultsRevealLabel() 的兜底分支正是「用内置周历拼出 <label> 9:00 公布」，
 * 两者互相调用会形成无限递归 → RangeError: Maximum call stack size exceeded，
 * 直接把煤球派对页面的渲染打断（自动报名开关等交互全部失效）。
 * 兜底逻辑统一放在 formatResultsRevealLabel() 里，这里只负责取后台自定义文案。
 */
function resolveResultsRevealText(data, weekKey) {
  const src = resolveScheduleSource(data);
  if (src) {
    const text = scheduleUtil.getResultsRevealText(src);
    if (text) return text;
  }
  // 内置周历兜底：<结果日（周二）> 9:00 公布
  // 这里是「兜底文案」的唯一出口，不要再回调 formatResultsRevealLabel()（会无限递归）
  const label = formatResultsDayLabel(data);
  return label ? `${label} 9:00 公布` : "结果公布时间以后台为准";
}

/**
 * 「下期报名开放」时刻文案：以后台自定义的报名窗口起点为准。
 * 例：「12/11 周五 21:00 开放报名」
 */
function resolveNextEnrollOpenText(data, weekKey) {
  const src = resolveScheduleSource(data);
  const raw =
    (src && src.registration && src.registration.start) ||
    (data && data.nextEnrollWindowStart) ||
    "";
  if (raw) {
    const point = scheduleUtil.formatPoint(raw, { withWeekday: true });
    if (point) return `${point} 开放报名`;
  }
  const win = resolveEnrollWindowText(data, weekKey);
  const start = String(win || "").split("–")[0].trim();
  return start ? `${start} 开放报名` : "报名时间以后台为准";
}

/**
 * 阶段判定：优先按后台自定义时间判定（数据里带 schedule 或本地已缓存）。
 */
function resolvePhaseBySchedule(data, now) {
  const src = resolveScheduleSource(data);
  if (!src) return "";
  return scheduleUtil.resolvePhase(src, now);
}

function normalizePhase(phase) {
  if (phase === "registration") return "enroll";
  return phase;
}

/** 展示用阶段：以 weekKey 本地排期为准，间隙期不回落服务端旧 phase（避免周五仍显示「周二公布」） */
function resolveDisplayPhase(data, now) {
  if (!data || !data.ok) return "";
  // 本地预览可锁定时段（不受真实日历覆盖）
  if (data.previewPhase) {
    const forced = normalizePhase(data.previewPhase);
    if (forced) return forced;
  }
  now = now || new Date();
  // 后台自定义时间优先（报名/匹配/结果/见面都以后台配置为准）
  const schedPhase = resolvePhaseBySchedule(data, now);
  if (schedPhase) return schedPhase;
  if (data.weekKey) {
    const timePhase = getWeekPhaseAt(data.weekKey, now);
    if (
      timePhase === "compute" ||
      timePhase === "results" ||
      timePhase === "enroll" ||
      timePhase === "meeting"
    ) {
      return timePhase;
    }
    // idle 间隙（如周二 8–9 点、结果后至见面、见面后至下期报名）
    if (data.canEnroll === true) return "enroll";
    return "idle";
  }
  const serverPhase = normalizePhase(data.phase || "");
  if (
    serverPhase === "compute" ||
    serverPhase === "results" ||
    serverPhase === "enroll" ||
    serverPhase === "meeting"
  ) {
    return serverPhase;
  }
  if (data.canEnroll === true) return "enroll";
  return serverPhase || "idle";
}

/**
 * weekKey 归一化：统一到「该期见面日（周五）」。
 *
 * ── 为什么 ──
 * 后端 tuesday_match_* 表里的 week_key 一律是周五（该期见面日），
 * 例如 2026-12-11。小程序原先在这里把 weekKey 改写成「结果日（周二）」
 * （2026-12-08），再把这个周二值回传给后端，
 * 于是后端 `WHERE week_key = '2026-12-08'` 查不到配对记录，
 * 表现为「本周尚无匹配结果」「意向确认失败」等假故障。
 *
 * 现在小程序与后端统一用周五锚点，weekKey 原样透传。
 */
function normalizeWeekKeyToFriday(weekKey) {
  const p = parseWeekKeyParts(weekKey);
  if (!p) return String(weekKey || "").slice(0, 10);
  const wd = new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay();
  if (wd === 5) return formatWeekKeyParts(p.y, p.m, p.d);
  // 往后到本周五（周六/周日/周一归属下一个周五），与后端 weekKeyForDate 一致
  const offset = (5 - wd + 7) % 7;
  const fri = addDaysParts(p.y, p.m, p.d, offset);
  return formatWeekKeyParts(fri.y, fri.m, fri.d);
}

/** 兼容旧名：保留对外 API 稳定 */
function normalizeWeekKeyToTuesday(weekKey) {
  return normalizeWeekKeyToFriday(weekKey);
}

/**
 * 内置周历兜底：由「周五锚点」推算四段时间。
 * 与后端 tuesday-match-schedule.getWeekSchedule 完全一致：
 *   报名   = 上周五 21:00 → 本周一 22:00
 *   匹配   = 本周一 23:00 → 本周二 08:00
 *   结果   = 本周二 09:00 → 本周三 09:00
 *   见面   = 本周五 18:00 → 本周五 20:00
 */
function getWeekPhaseAt(weekKey, now) {
  now = now || new Date();
  const p = parseWeekKeyParts(normalizeWeekKeyToFriday(weekKey));
  if (!p) return "idle";
  const monBefore = addDaysParts(p.y, p.m, p.d, -4); // 本周一
  const tue = addDaysParts(p.y, p.m, p.d, -3); // 本周二
  const wedAfter = addDaysParts(p.y, p.m, p.d, -2); // 本周三
  const prevFri = addDaysParts(p.y, p.m, p.d, -7); // 上周五
  const regStart = chinaMs(prevFri.y, prevFri.m, prevFri.d, 21);
  const regEnd = chinaMs(monBefore.y, monBefore.m, monBefore.d, 22);
  const computeStart = chinaMs(monBefore.y, monBefore.m, monBefore.d, 23);
  const computeEnd = chinaMs(tue.y, tue.m, tue.d, 8);
  const resultsStart = chinaMs(tue.y, tue.m, tue.d, 9);
  const resultsEnd = chinaMs(wedAfter.y, wedAfter.m, wedAfter.d, 9);
  const meetingStart = chinaMs(p.y, p.m, p.d, 18);
  const meetingEnd = chinaMs(p.y, p.m, p.d, 20);
  const t = now.getTime();
  if (t >= resultsStart && t < resultsEnd) return "results";
  if (t >= meetingStart && t < meetingEnd) return "meeting";
  if (t >= regStart && t < regEnd) return "enroll";
  if (t >= computeStart && t < computeEnd) return "compute";
  return "idle";
}

function resolveProgressBallMode(orbitKey, data, now) {
  const phase = resolveDisplayPhase(data, now);
  if (orbitKey === "compute" || phase === "compute") return "compute";
  if (phase === "results") return "results";
  return "hop";
}

function clamp01(n) {
  return Math.max(0, Math.min(1, n));
}

function parseWeekKeyParts(weekKey) {
  const parts = String(weekKey || "").slice(0, 10).split("-").map(Number);
  if (parts.length < 3 || !parts[0]) return null;
  return { y: parts[0], m: parts[1], d: parts[2] };
}

function formatWeekKeyParts(y, m, d) {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function chinaMs(y, m, d, hour, minute) {
  return Date.UTC(y, m - 1, d, hour - 8, minute || 0);
}

function addDaysParts(y, m, d, days) {
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

/**
 * 周期进度 0–1：整周连续推进（报名开始 → 见面结束），不随阶段切换清零。
 * 后台自定义时间下，按「报名开始 → 见面结束」计算；
 * 未自定义时回退内置周历（上周五 21:00 → 本周五 20:00）。
 */
function computeCycleProgress(weekKey, phase, now, schedule) {
  now = now || new Date();
  const src = resolveScheduleSource({ schedule });
  let regStart = NaN;
  let meetingEnd = NaN;
  if (src) {
    regStart = scheduleUtil.toTimestamp(src.registration && src.registration.start);
    meetingEnd = scheduleUtil.toTimestamp(src.meeting && src.meeting.end);
  }
  if (!Number.isFinite(regStart) || !Number.isFinite(meetingEnd)) {
    const p = parseWeekKeyParts(normalizeWeekKeyToFriday(weekKey));
    if (!p) return 0.08;
    const prevFri = addDaysParts(p.y, p.m, p.d, -7); // 上周五
    const fri = addDaysParts(p.y, p.m, p.d, 0); // 本周五
    regStart = chinaMs(prevFri.y, prevFri.m, prevFri.d, 21);
    meetingEnd = chinaMs(fri.y, fri.m, fri.d, 20);
  }
  const t = now.getTime();
  const ratio = clamp01((t - regStart) / Math.max(1, meetingEnd - regStart));
  // 已进入本期排期时至少露出一点进度，避免报名刚开时看起来像坏了
  const phaseNorm = normalizePhase(phase || "");
  if (
    ratio <= 0 &&
    (phaseNorm === "enroll" ||
      phaseNorm === "compute" ||
      phaseNorm === "results" ||
      phaseNorm === "meeting")
  ) {
    return 0.02;
  }
  return ratio;
}

/**
 * 规则文案（内置周历兜底）。
 * 后台自定义时间启用时，前 4 行会被实际时间替换（见 getMatchRuleLines）。
 */
const FRIDAY_MATCH_RULE_LINES = [
  "匹配时段：周一 23:00 – 周二 8:00",
  "意向确认：周二 9:00 – 周三 9:00",
  "线下活动：周五 18:00 – 20:00（地点：嘿！煤球社交）",
  "报名时段：上周五 21:00 – 本周一 22:00",
  "超时未确认将自动取消留座，并暂停参与资格",
  "拒绝留座后，管理员将同步通知对方",
  "每日最多取消报名 3 次；当日次数用尽后，当天不可再报名",
  "请先完成三观测评与资料完善；资料越完整，越容易安排到合适活动"
];

/**
 * 规则文案：后台自定义时间优先。
 * 前 4 行是四段周期时间（报名 → 匹配 → 意向确认 → 见面），
 * 命中后台配置时替换为实际时间。
 */
function getMatchRuleLines(data) {
  const lines = FRIDAY_MATCH_RULE_LINES.slice();
  const src = resolveScheduleSource(data);
  if (!src) return lines;
  const compute = scheduleUtil.getComputeWindowText(src);
  const confirm = scheduleUtil.getConfirmWindowText(src);
  const meeting = scheduleUtil.getMeetingText(src);
  const enroll = scheduleUtil.getEnrollWindowText(src);
  if (compute) lines[0] = `匹配时段：${compute}`;
  if (confirm) lines[1] = `意向确认：${confirm}`;
  if (meeting) lines[2] = `线下活动：${meeting}（地点：嘿！煤球社交）`;
  if (enroll) lines[3] = `报名时段：${enroll}`;
  return lines;
}

/** 按阶段取对应的周期说明行 */
function phaseScheduleLines(phase, data) {
  const lines = getMatchRuleLines(data);
  if (phase === "compute") return lines[0];
  if (phase === "results") return lines[1];
  if (phase === "meeting") return lines[2];
  if (phase === "enroll") return lines[3];
  return lines.slice(0, 4).join("\n");
}

function normalizeMatchData(data) {
  if (!data || !data.ok) return data;
  const phase = normalizePhase(data.phase);
  let normalized = phase === data.phase ? data : Object.assign({}, data, { phase });
  // 吸收后端返回的周期时间快照（报名/结果接口都会带 schedule）
  scheduleUtil.adoptFromResponse(normalized);
  if (normalized.weekKey) {
    // weekKey 统一为「该期见面日（周五）」，与后端 / 数据库口径一致。
    // 注意：这里不再改写成结果日（周二），否则回传后端会查不到配对记录。
    const friKey = normalizeWeekKeyToFriday(normalized.weekKey);
    if (friKey && friKey !== String(normalized.weekKey).slice(0, 10)) {
      normalized = Object.assign({}, normalized, { weekKey: friKey });
    }
    if (!normalized.meetingLabel) {
      // 见面时间以后台自定义为准，未自定义时回退内置周历
      normalized = Object.assign({}, normalized, {
        meetingLabel: resolveMeetingText(normalized, friKey || normalized.weekKey)
      });
    }
  }
  if (!config.isMatchTimeRelaxed()) return normalized;
  return Object.assign({}, normalized, {
    canEnroll: true,
    canManageEnrollment: true,
    testMode: true,
    relaxedTime: true
  });
}

function applyTuesdayMatchTestMode(data) {
  return normalizeMatchData(data);
}

function isDevEnrollOpen() {
  return config.isMatchTimeRelaxed();
}

function isEnrollSuccess(data) {
  if (!data || !data.ok || data.error) return false;
  if (data.enrolled === true) return true;
  return data.status === "waiting" || data.status === "matched";
}

function formatWeekLabel(data) {
  // 以归一后的周五锚点 weekKey 为准（与后端 / 数据库口径一致）
  if (data && data.weekKey) {
    const key = normalizeWeekKeyToFriday(data.weekKey);
    const parts = String(key || "").slice(0, 10).split("-").map(Number);
    if (parts.length >= 3 && parts[0]) {
      return `${parts[1]}月${parts[2]}日（周五）`;
    }
  }
  if (data && data.weekLabel) return String(data.weekLabel);
  return "";
}

/**
 * 结果公布日标签：该期「结果日（周二）」。
 *
 * weekKey 是该期见面日（周五），但结果是**周二**公布，
 * 直接拿周五标签拼「9:00 公布」会写成「12月11日（周五） 9:00 公布」——日期与星期自相矛盾。
 * 这里按周五往前推 3 天算出周二。
 */
function formatResultsDayLabel(data) {
  if (data && data.weekKey) {
    const key = normalizeWeekKeyToFriday(data.weekKey);
    const p = parseWeekKeyParts(key);
    if (p) {
      const tue = addDaysParts(p.y, p.m, p.d, -3); // 周五 → 周二
      return `${tue.m}月${tue.d}日（周二）`;
    }
  }
  // 没有 weekKey 时退回接口自带的 weekLabel
  return formatWeekLabel(data);
}

/**
 * 报名成功 / 入座：结果公布时间。
 * 以后台自定义的「意向确认」窗口起点为准，未自定义时回退内置周历。
 *
 * 说明：resolveResultsRevealText() 已自带内置周历兜底，
 * 这里直接返回其结果即可（两函数互相调用会无限递归）。
 */
function formatResultsRevealLabel(data) {
  return resolveResultsRevealText(data);
}

function blockedMetaText(reason) {
  const r = String(reason || "");
  if (r === "consecutive_reject") {
    return "暂停原因：连续拒绝两次。如需恢复，请联系煤球管理员。";
  }
  if (r === "consent_timeout") {
    return "暂停原因：24 小时内未确认意向。如需恢复，请联系煤球管理员。";
  }
  if (r.startsWith("complaint_") || r === "complaint_reviewed") {
    return "因举报审核暂停参与资格，如有疑问请联系煤球管理员。";
  }
  return "如需恢复参与资格，请联系煤球管理员。";
}

function resolvePartnerColor(data) {
  const match = (data && data.match) || {};
  const reveal = (data && data.reveal) || {};
  const raw =
    match.customColor ||
    match.partnerCustomColor ||
    match.themeColor ||
    reveal.partnerColor ||
    reveal.partnerCustomColor ||
    "";
  if (raw) return String(raw).trim().toUpperCase();
  return "";
}

function buildFitPoints(data) {
  const match = (data && data.match) || {};
  const reveal = (data && data.reveal) || {};
  const tpl = reveal.template;

  if (Array.isArray(reveal.fitPoints) && reveal.fitPoints.length) {
    return reveal.fitPoints.map(String).filter(Boolean).slice(0, 6);
  }
  if (Array.isArray(match.fitPoints) && match.fitPoints.length) {
    return match.fitPoints.map(String).filter(Boolean).slice(0, 6);
  }
  if (Array.isArray(match.commonInterests) && match.commonInterests.length) {
    return match.commonInterests.map(String).filter(Boolean).slice(0, 6);
  }

  const line =
    (tpl && tpl.highlightsLine) ||
    "合拍点：关系节奏接近 · 沟通同频 · 价值观契合";
  const body = String(line).replace(/^[^：:]*[：:]/, "").trim();
  const parts = body
    .split(/\s*[·,，、|]\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length) return parts.slice(0, 6);
  return ["关系节奏接近", "沟通同频", "价值观契合"];
}

function buildRevealLines(data) {
  const reveal = (data && data.reveal) || {};
  const match = (data && data.match) || {};
  const tpl = reveal.template;
  const meetNo = match.meetNo || reveal.meetNo || "";
  if (tpl) {
    let objectLine = tpl.objectLine || "";
    if (meetNo) {
      objectLine = `✅ 煤球座位号：【${meetNo}】`;
    } else {
      objectLine = String(objectLine).replace(/煤球同频编号/g, "煤球座位号");
    }
    return {
      greeting: tpl.greeting || "你好！煤球派对结果已出：",
      objectLine,
      scoreLine: "",
      highlightsLine: "",
      footerLine: "",
      adminLine: tpl.adminLine || "",
      moodLine: "",
      isTopMatch: /TOP1|双向/.test(
        [reveal.matchKindLabel, match.matchKindLabel, objectLine].filter(Boolean).join(" ")
      )
    };
  }
  return {
    greeting: "你好！煤球派对结果已出：",
    objectLine: meetNo ? `✅ 煤球座位号：【${meetNo}】` : "✅ 煤球座位号：【待定】",
    scoreLine: "",
    highlightsLine: "",
    footerLine: "",
    adminLine: "",
    moodLine: "",
    isTopMatch: false
  };
}

function isMeetingPeriodElapsed(meetingStartedAt) {
  if (!meetingStartedAt) return false;
  const start = new Date(meetingStartedAt).getTime();
  if (Number.isNaN(start)) return false;
  return Date.now() - start >= config.getMeetingDurationMs();
}

function resolveMeetingStartedAt(data) {
  const reveal = (data && data.reveal) || {};
  return reveal.meetingStartedAt || null;
}

function isActivityEnded(data) {
  const activity = data && (data.activity || data.event);
  const status = String(
    (data && (data.activityStatus || data.activity_status || data.activityPhase)) ||
      (activity && activity.status) ||
      ""
  ).trim().toLowerCase();
  return !!(data && data.activityEnded) || status === "ended" || status === "closed";
}

/**
 * 决定结果页当前处于「确认 → 到场 → 见面 → 反馈」中的哪一步。
 *
 * ⚠️ 这是一条**状态机**，不是单一开关。四步必须按顺序解锁：
 *
 *   consent          待确认留座（点「确认」/「取消」）
 *        ↓ 双方都点「确认」
 *   pairing          等待确认到场（点「确认到场」/「未到场」）
 *        ↓ 双方都点「确认到场」→ 后端写 meeting_started_at
 *   waiting_arrival  我方已到场，等对方到场
 *        ↓ 双方都到场
 *   meeting          见面计时中（倒计时结束 → date）
 *        ↓ 计时结束
 *   date             填写派对反馈（表情 + 三维评分 + 继续了解）
 *
 * 每一级都由**后端 reveal 字段**驱动，缺一不可：
 *   mutualAccept           → 双方都同意留座
 *   selfArrival/partnerArrival → 各自到场状态
 *   mutualArrival          → 双方都到场
 *   meetingStartedAt       → 后端记录的见面开始时刻
 *
 * 历史 bug：早期版本这里只返回 "consent"，导致 pairing / waiting_arrival /
 * meeting / date 四个分支永远走不到 —— 到场确认按钮和反馈表单是死界面。
 */
function resolveFeedbackStep(data) {
  const fb = (data && data.feedback) || {};
  const reveal = (data && data.reveal) || {};

  // 反馈已提交 → 终态
  if (fb.dateFeedbackSubmitted) {
    return {
      step: "done",
      title: fb.complaintStatusLabel || "反馈已提交",
      message: buildFeedbackDoneMessage(fb)
    };
  }

  // 确认 / 取消后各只保留一种结果态（文案见 buildMatchedResultChrome）
  if (reveal.partnerRejected) {
    return {
      step: "consent",
      consentStatus: "partner_rejected",
      title: "",
      message: ""
    };
  }

  if (fb.consentSubmitted && fb.decision === "reject") {
    return {
      step: "consent",
      consentStatus: "rejected",
      title: "",
      message: ""
    };
  }

  if (fb.consentSubmitted && fb.decision === "accept") {
    // 对方还没表态 → 停在「已同意，等对方」
    if (reveal.waitingPartner) {
      // ⚠️ 临时模式「关闭时间限制」：对方还没回应也允许自己先确认到场，
      // 否则「确认 → 到场 → 现场 → 反馈」这条链在单方测试时永远走不通。
      if (!config.isMatchTimeRelaxed()) {
        return {
          step: "consent",
          consentStatus: "waiting_partner",
          title: "等待对方确认",
          message: "你已选择认识一下，等对方回应中"
        };
      }
      // 放宽：直接进入「等待确认到场」，但仍保留 accepted 以便进入线下现场
      return {
        step: "pairing",
        consentStatus: "accepted",
        message: "双方都愿意往前一步，请确认是否已到场见面"
      };
    }

    // 双方都同意 → 进入到场确认阶段
    if (reveal.mutualAccept) {
      // 明确记录了未到场 → 终态
      if (fb.arrivalStatus === "no_show") {
        return {
          step: "done",
          consentStatus: "accepted",
          title: "已确认未到场",
          message: "已记录本期未到场，您仍可参与后续匹配"
        };
      }
      // 对方未到场 → 终态
      if (reveal.partnerArrivalStatus === "no_show") {
        return {
          step: "done",
          consentStatus: "accepted",
          title: "对方未到场",
          message: "对方已确认未到场，本期见面结束"
        };
      }

      if (isActivityEnded(data)) {
        return { step: "date", consentStatus: "accepted" };
      }

      /* ------------------------------------------------------------------
       * ⚠️ 临时模式「关闭时间限制」：
       *   确认留座后即可直接进入线下现场并填写派对反馈，
       *   不再等待「双方到场 / 见面时长 / 见面时段结束」等时间条件。
       *   后端也需同时打开 TUESDAY_MATCH_RELAX_TIME=1，否则提交仍会被拦。
       *
       * ⚠️ 2026-12-08：留座已确认页已删除「到场 / 未到场」按钮，
       *   到场状态改由「线下现场」的落座动作表达。
       *   所以这里不再停在 pairing（等用户点「确认到场」），
       *   直接跳到 date（填写派对反馈），
       *   页面上的「进入现场」入口仍然可用。
       * ---------------------------------------------------------------- */
      if (config.isMatchTimeRelaxed()) {
        // 活动（期次）结束后才显示派对反馈；否则停留在 meeting
        // 这里用同步的 config 标记：TUESDAY_MATCH_RELAX_TIME=1 时仍需期次 closed
        return { step: "meeting", consentStatus: "accepted", message: "双方已确认留座，见面进行中" };
      }

      // 还没确认到场 → 展示「确认到场 / 未到场」
      if (!fb.arrivalStatus) {
        return {
          step: "pairing",
          consentStatus: "accepted",
          message: "双方都愿意往前一步，请确认是否已到场见面"
        };
      }

      // 我方已确认，等对方
      if (!reveal.mutualArrival) {
        return {
          step: "waiting_arrival",
          consentStatus: "accepted",
          title: "等待对方确认到场",
          message: "你已确认到场，等对方也确认后，将同时开始见面计时"
        };
      }

      // 仅当活动状态明确结束时开放反馈；日程时间或留座状态不等同于活动结束。
      const meetingStartedAt = resolveMeetingStartedAt(data);
      if (!isActivityEnded(data)) {
        return {
          step: "meeting",
          consentStatus: "accepted",
          meetingStartedAt,
          message: "双方已确认留座，见面进行中"
        };
      }
      return { step: "date", consentStatus: "accepted" };
    }

    // mutualAccept 未成立但自己已同意（对方还在 pending）→ 已在上面处理
    return {
      step: "consent",
      consentStatus: "accepted",
      title: "",
      message: ""
    };
  }

  if (!fb.consentSubmitted) {
    return {
      step: "consent",
      consentStatus: "pending",
      title: "",
      message: ""
    };
  }

  return { step: "consent", consentStatus: "pending", title: "", message: "" };
}

function buildFeedbackDoneMessage(fb) {
  const parts = [];
  if (fb.arrivalStatus === "no_show") {
    parts.push("已记录未到场");
  } else if (fb.decision === "reject" || fb.consentTimeout) {
    parts.push(fb.consentTimeout ? "超时未处理，系统已自动拒绝" : "您已拒绝继续了解");
  } else if (fb.decision === "accept") {
    parts.push("派对反馈已记录");
  }
  if (fb.continueInterest) parts.push("已为您停止后续自动安排专场");
  if (fb.reportReason) parts.push("举报已提交，状态为被举报审核中");
  return parts.join(" · ") || "感谢您的反馈";
}

function formatConsentRemaining(ms) {
  if (!ms || ms <= 0) return "";
  // ⚠️ 放宽模式下截止时间为 Infinity，必须挡掉，否则会显示「剩余 Infinity 小时」
  if (!Number.isFinite(ms)) return "";
  const totalMin = Math.ceil(ms / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h > 0) return `剩余 ${h} 小时 ${m} 分钟`;
  return `剩余 ${m} 分钟`;
}

/**
 * 内置周历兜底 · 报名窗口文案。
 * 以后台自定义为准；未自定义时用内置周历（上周五 21:00 → 本周一 22:00）。
 */
function formatEnrollWindowLabel(weekKey) {
  const p = parseWeekKeyParts(normalizeWeekKeyToFriday(weekKey));
  if (!p) return "报名时间以后台为准";
  const prevFri = addDaysParts(p.y, p.m, p.d, -7); // 上周五
  const monBefore = addDaysParts(p.y, p.m, p.d, -4); // 本周一
  const fmtPart = (y, m, d, hour) =>
    scheduleUtil.formatPoint(
      `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")} ${String(hour).padStart(2, "0")}:00`,
      { withWeekday: true }
    );
  return `${fmtPart(prevFri.y, prevFri.m, prevFri.d, 21)} – ${fmtPart(monBefore.y, monBefore.m, monBefore.d, 22)}`;
}

/** 内置周历兜底 · 见面时段文案：该期周五 18:00–20:00 */
function formatMeetingWindowLabel(weekKey) {
  const p = parseWeekKeyParts(normalizeWeekKeyToFriday(weekKey));
  if (!p) return "见面时间以后台为准";
  return `${p.m}月${p.d}日 周五 18:00 – 20:00`;
}

/** 下一期周标签（该期见面日 + 7 天） */
function resolveNextWeekLabel(weekKey) {
  const p = parseWeekKeyParts(normalizeWeekKeyToFriday(weekKey));
  if (!p) return "";
  const next = addDaysParts(p.y, p.m, p.d, 7);
  return `${next.m}月${next.d}日（周五）`;
}

function isMissedEnrollmentWindow(data) {
  if (!data || !data.ok || data.enrolled) return false;
  /* ⚠️ 临时模式「关闭时间限制」：不再判定「错过报名窗口」，
   *   任何时候都能看到报名界面。 */
  if (config.isMatchTimeRelaxed()) return false;
  if (data.status === "missed_enrollment") return true;
  if (data.status === "not_enrolled") {
    const phase = resolveDisplayPhase(data);
    // 报名截止后至下期报名前：未报名都算错过本期
    return (
      phase === "compute" ||
      phase === "results" ||
      phase === "meeting" ||
      phase === "idle"
    );
  }
  return false;
}

function isUnmatchedThisWeek(data) {
  if (!data || !data.ok || !data.enrolled) return false;
  if (data.status === "matched") return false;
  if (data.status === "unmatched") return true;
  const phase = resolveDisplayPhase(data);
  // 已报名但未分到座：结果公布后 / 见面 / 周期间隙
  if (data.status === "waiting" || data.status === "unmatched") {
    if (phase === "results" || phase === "meeting") return true;
    if (phase !== "idle") return false;
    const src = resolveScheduleSource(data);
    const revealAt = scheduleUtil.toTimestamp(src && src.results && src.results.start);
    return Number.isFinite(revealAt) && revealAt > 0 && Date.now() >= revealAt;
  }
  return false;
}

function resolveNextCycleLines(data) {
  const next = data && data.nextSchedule;
  const enroll = next && scheduleUtil.getEnrollWindowText(next);
  const reveal = next && scheduleUtil.getResultsRevealText(next);
  return {
    enroll: enroll || (data && data.nextEnrollWindow) || "时间待公布",
    reveal: reveal || "下期结果时间待公布"
  };
}

function buildMissedEnrollmentCard(data) {
  const phase = resolveDisplayPhase(data);
  const nextCycle = resolveNextCycleLines(data);
  const nextEnroll = nextCycle.enroll;
  const reveal = resolveResultsRevealText(data);

  const byPhase = {
    compute: {
      title: "这轮还没上车",
      subtitle: "报名已截止，小煤球正在为已报名的同学核对名单。",
      lines: [reveal || "结果公布时间以后台为准", `下次报名 ${nextEnroll}`]
    },
    results: {
      title: "这轮先旁观",
      subtitle: "你未报名本期，结果正在揭晓。完善资料后，下期再来汇合。",
      lines: [`下次报名 ${nextEnroll}`, nextCycle.reveal]
    },
    meeting: {
      title: "本期见面进行中",
      subtitle: "你未报名本期，无需到店。下期报名窗打开时再来。",
      lines: [`下次报名 ${nextEnroll}`]
    },
    idle: {
      title: "本期已过",
      subtitle: "空隙正好打磨资料，下期报名开放时再来。",
      lines: [`下次报名 ${nextEnroll}`, nextCycle.reveal]
    }
  };
  const pack = byPhase[phase] || byPhase.idle;
  return {
    type: "missed",
    tone: "soft",
    title: pack.title,
    subtitle: pack.subtitle,
    lines: pack.lines.filter(Boolean),
    primaryLabel: "完善资料，下轮再来",
    primaryAction: "profile",
    primaryAsLink: true,
    secondaryLabel: "",
    secondaryAction: "",
    showAutoSwitch: true
  };
}

function buildUnmatchedCard(data) {
  const phase = resolveDisplayPhase(data);
  const nextCycle = resolveNextCycleLines(data);
  const nextEnroll = nextCycle.enroll;

  const byPhase = {
    results: {
      title: "本期未留座成功",
      subtitle: "这一桌刚好没拼齐。补全照片与测评，下期更容易留座。",
      lines: [`下次报名 ${nextEnroll}`, nextCycle.reveal]
    },
    meeting: {
      title: "本期未入座",
      subtitle: "见面进行中，你无需到店。下期报名开放时再来。",
      lines: [`下次报名 ${nextEnroll}`]
    },
    idle: {
      title: "本期未留座成功",
      subtitle: "座位已落定。利用空隙完善资料，下期更有胜算。",
      lines: [`下次报名 ${nextEnroll}`, nextCycle.reveal]
    }
  };
  const pack = byPhase[phase] || byPhase.results;
  return {
    type: "unmatched",
    tone: "soft",
    title: pack.title,
    subtitle: pack.subtitle,
    lines: pack.lines.filter(Boolean),
    primaryLabel: "完善资料，下轮更容易留座",
    primaryAction: "profile",
    primaryAsLink: true,
    secondaryLabel: "",
    secondaryAction: "",
    showAutoSwitch: true
  };
}

/** 本地预览假数据：outcome=unmatched|missed|success|waiting，phase=enroll|compute|results|meeting|idle */
function buildFridayPreviewData(opts) {
  opts = opts || {};
  const weekKey = opts.weekKey || "2026-07-21";
  const phase = opts.phase || "results";
  const outcome = opts.outcome || "unmatched";
  const base = {
    ok: true,
    weekKey,
    weekLabel: formatWeekLabel({ weekKey }),
    meetingLabel: formatMeetingWindowLabel(weekKey),
    phase,
    previewPhase: phase,
    canEnroll: phase === "enroll",
    canManageEnrollment: phase === "enroll",
    autoEnroll: false
  };
  if (outcome === "missed") {
    return Object.assign({}, base, {
      status: "missed_enrollment",
      enrolled: false,
      message: "未报名本次活动"
    });
  }
  if (outcome === "waiting") {
    return Object.assign({}, base, {
      status: "waiting",
      enrolled: true,
      message: phase === "compute" ? "系统正在安排专场" : "位子已留好"
    });
  }
  if (outcome === "success") {
    const decision = opts.decision || "pending";
    return Object.assign({}, base, {
      status: "matched",
      enrolled: true,
      match: {
        meetNo: "#03",
        seqLabel: "03",
        name: "同频伙伴"
      },
      reveal: { meetNo: "#03", template: { objectLine: "✅ 煤球座位号：【#03】" } },
      feedback: {
        consentSubmitted: decision !== "pending",
        decision: decision === "pending" ? "" : decision,
        consentTimeout: decision === "timeout"
      },
      consentRemainingMs:
        decision === "pending" ? 12 * 60 * 60 * 1000 : 0,
      message: "留座成功"
    });
  }
  return Object.assign({}, base, {
    status: "unmatched",
    enrolled: true,
    message: "本期未留座成功"
  });
}

function buildUnmatchedPreviewData(phase) {
  return buildFridayPreviewData({ outcome: "unmatched", phase: phase || "results" });
}

/** 留座成功页：待确认 / 已确认 / 已取消 三种状态 */
function buildMatchedResultChrome(data, feedback) {
  const meetingTime =
    (data && data.meetingLabel) || resolveMeetingText(data);
  const status = (feedback && feedback.consentStatus) || "pending";
  const timedOut = !!(data && data.feedback && data.feedback.consentTimeout);

  if (status === "accepted") {
    return {
      resultTitle: "留座已确定",
      seatHint: meetingTime,
      phaseNote: "嘿！煤球线下活动专场见~",
      showCheers: true
    };
  }

  if (status === "rejected" || status === "partner_rejected") {
    const isPartner = status === "partner_rejected";
    return {
      resultTitle: isPartner ? "对方取消了留座" : "已取消留座",
      seatHint: timedOut
        ? "超时未确认 · 本期座位已释放"
        : isPartner
          ? "没关系 · 下一次再回"
          : "没关系 · 下一次再回",
      phaseNote: isPartner
        ? "煤球会继续帮你留意更合拍的伙伴"
        : `座位留给更合适的时候 · ${resolveNextEnrollOpenText(data)}再来`,
      showCheers: false
    };
  }

  // pending：座位号 + 确认/取消
  return {
    resultTitle: "留座成功",
    seatHint: `到店报号入座 · ${meetingTime}`,
    phaseNote: "确认后锁定座位 · 取消也完全没关系",
    showCheers: true
  };
}

function phaseEnrollHint(data) {
  const phase = resolveDisplayPhase(data);
  const weekLabel = formatWeekLabel(data);
  const lines = getMatchRuleLines(data);

  if (phase === "enroll") {
    const reveal = resolveResultsRevealText(data);
    const enroll = resolveEnrollWindowText(data);
    if (weekLabel && reveal) return `报名下一周期：${enroll} · ${reveal}`;
    return `报名下一周期：${enroll}`;
  }
  if (phase === "compute") {
    return lines[0];
  }
  if (phase === "results") {
    return lines[1];
  }
  if (phase === "meeting") {
    return `线下活动：${resolveMeetingText(data)}（地点：嘿！煤球社交）`;
  }
  return phaseScheduleLines("", data);
}

function phaseHeaderCopy(data) {
  const phase = resolveDisplayPhase(data);
  const enrolled = !!(data && data.enrolled);
  const meetingTime =
    (data && data.meetingLabel) || resolveMeetingText(data);

  // 头部只保留见面档期；时段说明交给进度条，明细交给下方状态卡（避免重复）
  if (phase === "enroll" && !enrolled && !isMissedEnrollmentWindow(data)) {
    return {
      headerTime: meetingTime,
      headerDesc: `报名时段：${resolveEnrollWindowText(data)}`,
      statusText: ""
    };
  }
  return {
    headerTime: meetingTime,
    headerDesc: "",
    statusText: ""
  };
}

/** 进度条主文案：煤球口吻 + 动效感，统一以 ··· 收束 */
function resolveProgressLabel(orbitKey, data, now) {
  const phase = resolveDisplayPhase(data, now);
  const enrolled = !!(data && data.enrolled);
  const isCompute = orbitKey === "compute" || phase === "compute";
  if (isCompute) {
    return isMissedEnrollmentWindow(data)
      ? "报名已截止 · 小煤球核对名单中···"
      : "小煤球核对名单中···";
  }
  if (phase === "results") {
    if (isUnmatchedThisWeek(data)) return "这一桌没拼齐 · 下轮再留座···";
    if (isMissedEnrollmentWindow(data)) return "这轮先旁观 · 下次来汇合···";
    return enrolled ? "座位号即将揭晓···" : "同频的故事正在揭晓···";
  }
  if (phase === "meeting") {
    if (isUnmatchedThisWeek(data)) return "本期未入座 · 下轮再来···";
    if (isMissedEnrollmentWindow(data)) return "见面进行中 · 旁观也欢迎···";
    return enrolled ? "见面进行中···" : "";
  }
  if (phase === "idle") {
    if (isUnmatchedThisWeek(data)) return "本期未留座 · 下轮见···";
    if (isMissedEnrollmentWindow(data)) return "周期间隙 · 下周五汇合···";
    return enrolled ? "本期已落定···" : "";
  }
  if (orbitKey === "enroll" || phase === "enroll") {
    return enrolled ? "位子已留好 · 静候揭晓···" : "煤球正为同频留座···";
  }
  return "";
}

/** 进度条副文案：轻情绪 + 轻提示，报名/等待期带揭晓日期 */
function resolveProgressStatusText(data, now) {
  const phase = resolveDisplayPhase(data, now);
  const enrolled = !!(data && data.enrolled);
  const revealLabel = resolveResultsRevealText(data);
  // 下期报名开放时刻（以后台自定义的报名窗口起点为准）
  const nextOpen = resolveNextEnrollOpenText(data);
  if (phase === "compute") {
    return enrolled ? revealLabel : `这轮还没上车 · ${nextOpen}`;
  }
  if (phase === "results") {
    if (isUnmatchedThisWeek(data)) {
      return `完善资料 · ${nextOpen}再来报名`;
    }
    if (isMissedEnrollmentWindow(data)) {
      return `${nextOpen} · 记得来`;
    }
    return enrolled
      ? "结果一出就通知你"
      : "没报这轮 · 合适的还会再来";
  }
  if (phase === "meeting") {
    if (isUnmatchedThisWeek(data)) return `${nextOpen}再来报名`;
    if (isMissedEnrollmentWindow(data)) return nextOpen;
    return enrolled ? "报座位号 · 轻松入座" : "";
  }
  if (phase === "idle") {
    if (isUnmatchedThisWeek(data) || isMissedEnrollmentWindow(data)) {
      return nextOpen;
    }
    return enrolled ? "本期已落定 · 下轮见" : "周期间隙 · 可以先完善资料";
  }
  if (phase === "enroll") {
    if (enrolled) {
      // 例：7月21日（周二） 9:00 揭晓座位号
      return revealLabel.replace(/公布$/, "揭晓座位号");
    }
    // 未报名也提示本期揭晓日，方便决定要不要报
    return revealLabel.replace(/公布$/, "揭晓");
  }
  return "";
}

function shouldShowWeeklyMood() {
  // 报名页已移除「本周心情」输入
  return false;
}

/**
 * 已报名状态卡：步骤 + 轻提示；标题交给进度条，避免重复
 */
function buildEnrolledSeat(data, state) {
  if (!data || !data.ok || !data.enrolled) return null;
  if (!state || (state.view !== "waiting" && state.view !== "form")) return null;
  const phase = resolveDisplayPhase(data);
  if (phase !== "enroll" && phase !== "compute") return null;

  const inCompute = phase === "compute";
  const revealLabel = resolveResultsRevealText(data);

  return {
    badge: inCompute ? "名单确认中" : "本期已入座",
    tip: inCompute
      ? `安心等就好 · ${revealLabel}`
      : data.canManageEnrollment
        ? `报名时段内可取消 · ${revealLabel}`
        : revealLabel,
    steps: [
      { key: "enroll", label: "报名", state: "done" },
      {
        key: "match",
        label: "核对中",
        state: inCompute ? "active" : "todo"
      },
      {
        key: "reveal",
        label: "揭晓",
        state: "todo"
      }
    ]
  };
}

function buildProgressBalls(pct, mode) {
  const max = Math.max(8, Math.min(100, pct));
  const isCompute = mode === "compute";
  const isResults = mode === "results";
  const count = isCompute ? 3 : isResults ? 4 : 5;
  const steps = isCompute
    ? [0.2, 0.55, 0.9]
    : isResults
      ? [0.18, 0.42, 0.66, 0.88]
      : [0.12, 0.32, 0.52, 0.72, 0.92];
  const spread = isCompute ? 12 : isResults ? 14 : 16;
  const lead = Math.max(10, max);
  const shapes = ["a", "b", "c", "d", "e"];
  const blobMode = isCompute ? "sort" : isResults ? "reveal" : "hop";
  return steps.slice(0, count).map((t, i) => {
    const w = isCompute ? (i === 1 ? 18 : 16) : isResults ? 14 + (i % 2) : 12 + (i % 3) * 2;
    const h = w + (i % 2 ? 2 : -1);
    const marginOffset = -Math.round(w / 2);
    const marginOffsetY = -Math.round(h / 2);
    const leftPct = Math.max(4, Math.min(max - 2, Math.round(lead - spread * (1 - t))));
    return {
      key: `pb${i}`,
      leftPct,
      delay: `${(i * (isCompute ? 0.24 : isResults ? 0.18 : 0.13)).toFixed(2)}s`,
      dur: `${((isCompute ? 0.95 : isResults ? 0.82 : 0.72) + i * 0.08).toFixed(2)}s`,
      mode: blobMode,
      shape: shapes[i % shapes.length],
      size: w,
      sizeH: h,
      marginOffset,
      marginOffsetY
    };
  });
}

function isMatchDisabled(data) {
  if (!data || !data.ok) return false;
  if (data.status === "profile_review" || data.profileReviewBlocked) return false;
  const reason = String(data.blockedReason || "");
  if (reason.startsWith("profile_review_")) return false;
  return !!(
    data.blocked
    || data.adminBanned
    || data.status === "blocked"
    || data.status === "admin_banned"
  );
}

function isProfileReviewBlocked(data) {
  if (!data) return false;
  if (data.status === "profile_review" || data.profileReviewBlocked) return true;
  const reason = String(data.blockedReason || "");
  return reason.startsWith("profile_review_");
}

function isMeaningfulReviewReason(text) {
  const s = String(text || "").trim();
  if (!s) return false;
  const generic = [
    // 新文案（煤球派对）
    "后台审核通过，可参加煤球派对活动",
    "后台审核通过，可参加煤球派对",
    "资料审核未通过，请修改后重新提交",
    "资料审核未通过，请根据反馈修改后重新提交",
    "新登记资料待后台审核",
    "资料更新后待后台审核",
    "资料待后台审核，通过后即可报名煤球派对活动",
    "资料待后台审核，通过后即可报名煤球派对",
    "资料尚未审核通过，请联系管理员审核资料后再报名煤球派对活动",
    "资料尚未审核通过，请联系管理员审核资料后再报名煤球派对",
    "资料待后台审核，请联系管理员审核资料后再报名煤球派对活动",
    "资料待后台审核，请联系管理员审核资料后再报名煤球派对",
    // 旧文案（周五专场，历史后台数据）
    "后台审核通过，可参加周五专场活动",
    "后台审核通过，可参加周五专场",
    "资料待后台审核，通过后即可报名周五专场活动",
    "资料待后台审核，通过后即可报名周五专场",
    "资料尚未审核通过，请联系管理员审核资料后再报名周五专场活动",
    "资料尚未审核通过，请联系管理员审核资料后再报名周五专场",
    "资料待后台审核，请联系管理员审核资料后再报名周五专场活动",
    "资料待后台审核，请联系管理员审核资料后再报名周五专场"
  ];
  if (generic.indexOf(s) >= 0) return false;
  if (/^资料审核\s*[→\->]+\s*(通过|未通过)\s*$/.test(s)) return false;
  return true;
}

function extractRejectReasonFromFollowLogs(meta) {
  const logs = Array.isArray(meta && meta.followLogs) ? meta.followLogs : [];
  for (let i = 0; i < logs.length; i++) {
    const content = String((logs[i] && logs[i].content) || "").trim();
    if (!content) continue;
    let m = content.match(/资料审核\s*[→\->]+\s*未通过\s*[：:]\s*(.+)$/);
    if (m && isMeaningfulReviewReason(m[1])) return m[1].trim();
    m = content.match(/(?:审核)?未通过\s*[：:]\s*(.+)$/);
    if (m && isMeaningfulReviewReason(m[1])) return m[1].trim();
    m = content.match(/不通过\s*[：:]\s*(.+)$/);
    if (m && isMeaningfulReviewReason(m[1])) return m[1].trim();
  }
  for (let i = 0; i < logs.length; i++) {
    const log = logs[i] || {};
    const content = String(log.content || "").trim();
    const type = String(log.type || "");
    if (!content) continue;
    if (type === "系统" && /审核\s*[→\->]+\s*通过/.test(content)) continue;
    if (type === "系统" && /资料已更新|新登记|待后台审核/.test(content)) continue;
    if (/(未通过|不通过|审核拒绝|需修改|请重新|不符合|资料问题)/.test(content)) {
      const cleaned = content
        .replace(/^资料审核\s*[→\->]+\s*/, "")
        .replace(/^未通过\s*[：:]\s*/, "")
        .trim();
      if (isMeaningfulReviewReason(cleaned)) return cleaned;
      if (isMeaningfulReviewReason(content)) return content;
    }
  }
  return "";
}

function resolveProfileReviewFromData(data, memberMeta) {
  const meta = memberMeta || {};
  const fromData = data && data.profileReviewStatus != null
    ? String(data.profileReviewStatus).trim()
    : "";
  const fromMeta = meta.profileReviewStatus != null
    ? String(meta.profileReviewStatus).trim()
    : "";
  let status = fromData || fromMeta || "";
  if (!status && data) {
    const reason = String(data.blockedReason || "");
    if (reason === "profile_review_rejected") status = "rejected";
    else if (reason.startsWith("profile_review_")) status = "pending";
    else if (data.status === "profile_review") status = "pending";
  }
  if (!status) status = "approved";
  const pending = status === "pending";
  const rejected = status === "rejected";
  let reason =
    (data && data.profileReviewReason) ||
    meta.profileReviewNote ||
    meta.profileReviewReason ||
    (data && (pending || rejected) ? data.message : "") ||
    "";
  reason = String(reason || "").trim();
  if (rejected && !isMeaningfulReviewReason(reason)) {
    reason = extractRejectReasonFromFollowLogs(meta) || reason;
  }
  if (rejected && !isMeaningfulReviewReason(reason) && data && data.message) {
    const msg = String(data.message || "").trim();
    if (isMeaningfulReviewReason(msg)) reason = msg;
  }
  return {
    status,
    pending,
    rejected,
    reason
  };
}

const MATCH_DISABLED_BTN_TEXT = "已被禁用，详情请联系管理员";

/**
 * 自动报名开关是否可操作。
 *
 * 后端 setAutoEnrollByPhone 允许「资料待审核 / 测评未完成」的会员先开启
 * （会返回 needAssessment 提示，但开关本身已持久化）。
 * 因此这里只拦真正的「资格暂停 / 禁配」，不要把资料待审核也挡住，
 * 否则用户在自动报名这一栏点不动（功能页不可用）。
 */
function canToggleAutoEnroll(data) {
  if (!data || !data.ok) return false;
  if (isMatchDisabled(data)) return false;
  // 资料审核未通过：先让用户去改资料，不给开自动报名
  if (data.profileReviewStatus === "rejected" || data.profileReviewRejected) return false;
  return true;
}

function resolveEnrollActions(data, state, opts) {
  opts = opts || {};
  const devOpen = isDevEnrollOpen();
  const enrolled = !!(data && data.enrolled);
  const autoEnroll = !!(data && data.autoEnroll);
  const canEnroll = devOpen || (state.canEnroll !== false && data.canEnroll !== false);
  // 报名窗内已报名即可取消；勿仅依赖严格 === true（接口偶发缺字段会导致取消按钮消失）
  const phase = resolveDisplayPhase(data);
  const canManage =
    devOpen ||
    data.canManageEnrollment === true ||
    data.canManageEnrollment === 1 ||
    String(data.canManageEnrollment || "").toLowerCase() === "true" ||
    (!!enrolled && phase === "enroll");
  const isComputePhase = phase === "compute";
  const isResultsPhase = phase === "results";
  const profileGate = !!opts.profileGateActive;
  const hasPhone = opts.hasPhone !== false;
  const submitting = !!opts.submitting;
  const inEnrollFlow = state.view === "form" || state.view === "waiting";
  const matchDisabled = isMatchDisabled(data);

  if (state.view === "missed" || state.view === "unmatched") {
    const card = state.infoCard || {};
    const linkText =
      card.primaryLabel ||
      (state.view === "unmatched"
        ? "完善资料，下轮更容易留座"
        : "完善资料，下轮再来");
    return {
      showEnrollBtn: false,
      enrollBtnText: "",
      enrollDisabled: false,
      showCancelBtn: false,
      showAutoSwitch: card.showAutoSwitch !== false,
      showWaitingBtn: false,
      showResultsClosedBtn: false,
      orbitStatusText: "",
      canCancel: false,
      canToggleAuto: canToggleAutoEnroll(data),
      // 未报名 / 落选：不用大按钮，改柔和文字链；不展示返回首页
      orbitPrimaryBtn: "",
      orbitPrimaryAction: "",
      orbitPrimaryDisabled: false,
      orbitSecondaryBtn: "",
      orbitSecondaryAction: "",
      showProfileLink: true,
      profileLinkText: linkText,
      profileLinkAction: card.primaryAction || "profile"
    };
  }

  if (matchDisabled) {
    return {
      showEnrollBtn: inEnrollFlow && !enrolled && !profileGate,
      enrollBtnText: MATCH_DISABLED_BTN_TEXT,
      enrollDisabled: true,
      showCancelBtn: false,
      showAutoSwitch: false,
      showWaitingBtn: false,
      orbitStatusText: "",
      canCancel: false,
      canToggleAuto: false,
      orbitPrimaryBtn: inEnrollFlow && !enrolled && !profileGate ? MATCH_DISABLED_BTN_TEXT : "",
      orbitPrimaryAction: inEnrollFlow && !enrolled && !profileGate ? "enroll" : "",
      orbitPrimaryDisabled: true
    };
  }

  // 洗煤阶段：进度条文案已表达核对中，底部不再用等待按钮，改展示自动报名开关
  const manualCancelThisWeek = !!(data && data.manualCancelThisWeek);
  // 取消次数仅由页面传入本地缓存结果（opts.cancelRemainingToday）
  const cancelRemainingToday =
    opts.cancelRemainingToday != null
      ? Math.max(0, Number(opts.cancelRemainingToday) || 0)
      : DAILY_CANCEL_LIMIT_FALLBACK;
  // 当日取消次数用尽 → 禁止再报名（打断报名↔取消循环）
  // 手动测试开关：config.FRIDAY_MATCH_CANCEL_LIMIT_DISABLED
  const cancelQuotaExhausted =
    !config.FRIDAY_MATCH_CANCEL_LIMIT_DISABLED
    && !enrolled
    && cancelRemainingToday <= 0;
  const showCancelBtn =
    inEnrollFlow &&
    enrolled &&
    canManage &&
    (!isComputePhase || devOpen) &&
    !profileGate &&
    cancelRemainingToday > 0;
  const showResultsClosedBtn =
    !devOpen && isResultsPhase && !enrolled && !profileGate && inEnrollFlow && !cancelQuotaExhausted;
  // 未报名时始终展示主按钮（非报名窗为禁用态文案），避免 idle/洗煤等阶段按钮消失
  const showEnrollBtn =
    inEnrollFlow &&
    !enrolled &&
    !profileGate &&
    hasPhone;

  let enrollBtnText = "立即报名";
  if (cancelQuotaExhausted) {
    enrollBtnText = DAILY_ENROLL_LIMIT_BTN_TEXT;
  } else if (!canEnroll && !enrolled) {
    if (isResultsPhase) enrollBtnText = "这轮先旁观 · 下周来汇合";
    else if (isComputePhase) enrollBtnText = "煤球还在碰头 · 稍等一下";
    else {
      const closedText = String(state.enrollButtonText || "").trim();
      // 勿沿用「立即报名」：否则禁用态看起来可点，但 CSS pointer-events:none 会吞掉点击
      enrollBtnText =
        closedText && !/立即报名|报名$/.test(closedText) ? closedText : "报名暂未开放";
    }
  }

  let orbitStatusText = "";
  if (cancelQuotaExhausted) {
    orbitStatusText = DAILY_ENROLL_LIMIT_BTN_TEXT;
  } else if (enrolled) {
    orbitStatusText = "";
  } else if (isResultsPhase) {
    orbitStatusText = "";
  }

  const enrollDisabledNow =
    cancelQuotaExhausted ||
    (devOpen
      ? submitting || !hasPhone
      : !canEnroll ||
        submitting ||
        !hasPhone ||
        isResultsPhase ||
        isComputePhase);

  const showPrimaryEnroll = showEnrollBtn && !showResultsClosedBtn;

  return {
    showEnrollBtn: showPrimaryEnroll,
    enrollBtnText,
    enrollDisabled: enrollDisabledNow,
    cancelQuotaExhausted,
    showCancelBtn,
    // 各阶段统一保留自动报名开关（资料门禁 / 取消次数用尽除外）
    showAutoSwitch: inEnrollFlow && !profileGate && !cancelQuotaExhausted,
    showWaitingBtn: false,
    showResultsClosedBtn,
    resultsClosedBtnText: "这轮先旁观 · 下周来汇合",
    orbitWaitingText: "",
    orbitStatusText,
    canCancel: showCancelBtn,
    canToggleAuto: canToggleAutoEnroll(data) && !cancelQuotaExhausted,
    orbitPrimaryBtn: showPrimaryEnroll ? enrollBtnText : "",
    orbitPrimaryAction: showPrimaryEnroll ? "enroll" : "",
    orbitPrimaryDisabled: enrollDisabledNow
  };
}

function buildPageState(data) {
  data = normalizeMatchData(data);
  if (!data || !data.ok) {
    return { view: "loading" };
  }

  const weekLabel = data.weekLabel || formatWeekLabel(data);
  const enrollHint = config.isMatchTimeRelaxed()
    ? weekLabel
      ? `测试模式 · 可随时报名（本期 ${weekLabel}）`
      : "测试模式 · 可随时报名"
    : phaseEnrollHint(data);

  if (isMatchDisabled(data)) {
    return {
      view: "form",
      weekLabel,
      enrollHint: "",
      phase: data.phase || "",
      canEnroll: false,
      matchDisabled: true,
      enrollButtonText: MATCH_DISABLED_BTN_TEXT,
      message: data.message || MATCH_DISABLED_BTN_TEXT
    };
  }

  if (isProfileReviewBlocked(data)) {
    return {
      view: "form",
      weekLabel,
      enrollHint: "",
      phase: data.phase || resolveDisplayPhase(data),
      canEnroll: false,
      matchDisabled: false,
      enrollButtonText:
        data.profileReviewStatus === "rejected" || data.profileReviewRejected
          ? "资料未通过"
          : "资料审核中",
      message: data.profileReviewReason || data.message || ""
    };
  }

  if (isMissedEnrollmentWindow(data)) {
    const infoCard = buildMissedEnrollmentCard(data);
    return {
      view: "missed",
      weekLabel,
      enrollHint: "",
      phase: resolveDisplayPhase(data),
      infoCard,
      canEnroll: false,
      enrollButtonText: infoCard.primaryLabel
    };
  }

  if (isUnmatchedThisWeek(data)) {
    const infoCard = buildUnmatchedCard(data);
    return {
      view: "unmatched",
      weekLabel,
      enrollHint: "",
      phase: resolveDisplayPhase(data),
      infoCard,
      canEnroll: false,
      enrollButtonText: infoCard.primaryLabel
    };
  }

  if (data.status === "matched") {
    const revealLines = buildRevealLines(data);
    const feedback = resolveFeedbackStep(data);
    const reveal = data.reveal || {};
    const match = data.match || {};
    // 与后台专场记录一致：序号 seqNo/#03 → 煤球座位号（结果页不展示合拍理由）
    const recommendReason = "";
    const seqNo = match.seqNo != null ? match.seqNo : reveal.seqNo != null ? reveal.seqNo : match.pairRank;
    const seqLabel =
      match.seqLabel ||
      reveal.seqLabel ||
      (seqNo != null && Number(seqNo) > 0 ? String(Number(seqNo)).padStart(2, "0") : "");
    const meetNo =
      match.meetNo ||
      reveal.meetNo ||
      (seqLabel ? `#${seqLabel}` : "") ||
      "";
    const partnerRejectBadge = reveal.partnerRejected
      ? "对方选择了先不见啦，系统会继续为你寻找更合拍的人"
      : data.feedback?.consentSubmitted && data.feedback?.decision === "reject"
        ? data.reveal?.selfRejectKind === "no_rematch"
          ? "您已选择：不再安排与对方见面"
          : data.reveal?.selfRejectKind === "busy"
            ? "您已选择：有事无法赴约"
            : ""
        : "";
    const consentRemaining = formatConsentRemaining(data.consentRemainingMs);
    const rawScore = match.score != null ? match.score : reveal.matchScore;
    const matchScore =
      rawScore != null && rawScore !== "" && Number.isFinite(Number(rawScore))
        ? Math.round(Number(rawScore))
        : "";
    const partnerPersonalityTags = (
      match.partnerPersonalityTags ||
      reveal.partnerPersonalityTags ||
      []
    )
      .map((t) => String(t || "").trim())
      .filter(Boolean)
      .slice(0, 5);
    const resultChrome = buildMatchedResultChrome(data, feedback);
    /* ------------------------------------------------------------------
     * ⚠️ 临时模式「关闭时间限制」：
     *   本期派对反馈已提交 → 立刻回到「报名」界面（报名下一期）。
     *   正常流程要等见面时段结束、报名窗口开启才会回到报名页。
     * ---------------------------------------------------------------- */
    if (config.isMatchTimeRelaxed() && feedback.step === "done") {
      return {
        view: "form",
        weekLabel,
        enrollHint: weekLabel
          ? `反馈已提交 · 可报名下一期（本期 ${weekLabel}）`
          : "反馈已提交 · 可报名下一期",
        phase: data.phase || resolveDisplayPhase(data),
        canEnroll: true,
        enrollButtonText: "立即报名",
        feedbackDone: true
      };
    }
    return {
      view: "matched",
      weekLabel: data.weekLabel || (data.weekKey ? `本期配对 · ${weekLabel}` : "本期配对结果"),
      pendingBanner:
        data.pendingDateFeedback && data.pendingForWeekKey
          ? data.message ||
            `请先完成 ${data.pendingForWeekKey} 周的派对反馈，再查看新的专场结果`
          : "",
      revealLines,
      feedback,
      resultChrome,
      recommendReason,
      meetNo,
      partnerRejectBadge,
      consentRemaining,
      matchScore,
      partnerPersonalityTags,
      emojis: (data.feedbackOptions && data.feedbackOptions.emojis) || ["😞", "😕", "😐", "🙂", "😊"],
      showReport: true,
      activityEnded: isActivityEnded(data)
    };
  }

  if (data.status === "waiting") {
    const dp = resolveDisplayPhase(data);
    const revealLine = resolveResultsRevealText(data);
    const enrollWindow = resolveEnrollWindowText(data);
    let title = data.message || "位子已留好";
    let sub = revealLine || "结果公布时间以后台为准";
    if (dp === "compute") {
      title = "你在名单里";
      sub = revealLine || "结果公布时间以后台为准";
    } else if (dp === "results" && !data.enrolled) {
      title = data.message || "未报名本次活动";
      sub = data.phaseSchedule || `下次报名：${enrollWindow}`;
    } else if (dp === "results" && data.enrolled) {
      // 正常应已进 unmatched/matched；兜底文案保持柔和
      title = "结果公布中";
      sub = "座位号即将揭晓 · 请稍候";
    } else if (dp === "meeting" && data.enrolled) {
      title = "见面进行中";
      sub = data.meetingLabel || resolveMeetingText(data);
    } else if (dp === "idle" && data.enrolled) {
      title = "本期已落定";
      sub = `下轮报名：${enrollWindow}`;
    } else if (dp === "idle" && !data.enrolled) {
      title = data.message || "当前不在报名时段";
      sub = data.phaseWindow || `开放：${enrollWindow}`;
    } else if (dp === "enroll" && data.enrolled) {
      title = "位子已留好";
      sub = revealLine || "结果公布时间以后台为准";
    } else if (/已报名|等待/.test(String(title))) {
      title = "位子已留好";
      sub = revealLine || "结果公布时间以后台为准";
    }
    return {
      view: "waiting",
      weekLabel,
      title,
      sub,
      icon: dp === "compute" ? "⏳" : data.autoEnroll ? "✨" : "💛",
      canCancel: data.enrolled && dp === "enroll",
      autoEnroll: !!data.autoEnroll,
      canToggleAuto: canToggleAutoEnroll(data)
    };
  }

  const displayPhase = resolveDisplayPhase(data);
  /* ⚠️ 临时模式「关闭时间限制」：任何时候都能报名 */
  const relaxed = config.isMatchTimeRelaxed();
  const phaseAllowsEnroll =
    relaxed ||
    isDevEnrollOpen() ||
    (displayPhase === "enroll" && !isMissedEnrollmentWindow(data));
  const serverAllowsEnroll = data.canEnroll !== false;
  const canEnrollNow =
    relaxed ||
    (phaseAllowsEnroll && (isDevEnrollOpen() || serverAllowsEnroll));
  let enrollButtonText = "立即报名";
  if (!canEnrollNow) {
    if (displayPhase === "results") enrollButtonText = "结果公布中，暂不可报名";
    else if (displayPhase === "compute") enrollButtonText = "计算中，暂不可报名";
    else if (!serverAllowsEnroll && displayPhase === "enroll") {
      enrollButtonText = "当前暂不可报名";
    } else enrollButtonText = "报名暂未开放";
  }
  return {
    view: "form",
    weekLabel,
    enrollHint,
    phase: displayPhase,
    canEnroll: canEnrollNow,
    enrollButtonText
  };
}

function shouldPoll(data) {
  if (!data || !data.ok) return false;
  // 已出专场结果且确认/取消后不再轮询对方状态或后续流程
  if (data.status === "waiting") return true;
  return false;
}

module.exports = {
  formatWeekLabel,
  formatResultsRevealLabel,
  formatConsentRemaining,
  isMatchDisabled,
  isProfileReviewBlocked,
  resolveProfileReviewFromData,
  MATCH_DISABLED_BTN_TEXT,
  phaseEnrollHint,
  phaseHeaderCopy,
  phaseScheduleLines,
  resolveDisplayPhase,
  getWeekPhaseAt,
  computeCycleProgress,
  resolveProgressLabel,
  resolveProgressStatusText,
  resolveProgressBallMode,
  buildProgressBalls,
  shouldShowWeeklyMood,
  buildEnrolledSeat,
  blockedMetaText,
  canToggleAutoEnroll,
  isDevEnrollOpen,
  isEnrollSuccess,
  normalizeMatchData,
  applyTuesdayMatchTestMode,
  resolveEnrollActions,
  buildPageState,
  shouldPoll,
  isMeetingPeriodElapsed,
  resolveMeetingStartedAt,
  resolveFeedbackStep,
  resolvePartnerColor,
  buildFitPoints,
  buildMissedEnrollmentCard,
  buildUnmatchedCard,
  buildMatchedResultChrome,
  buildFridayPreviewData,
  buildUnmatchedPreviewData,
  isMissedEnrollmentWindow,
  isUnmatchedThisWeek,
  resolveNextWeekLabel,
  formatEnrollWindowLabel,
  formatMeetingWindowLabel,
  resolveEnrollWindowText,
  resolveMeetingText,
  resolveResultsRevealText,
  resolveNextEnrollOpenText,
  resolvePhaseBySchedule,
  getMatchRuleLines,
  FRIDAY_MATCH_RULE_LINES
};
