const config = require("./config");
const cancelQuotaUtil = require("./tuesday-match-cancel-quota");

const DAILY_CANCEL_LIMIT_FALLBACK = cancelQuotaUtil.DAILY_LIMIT || 3;
const DAILY_ENROLL_LIMIT_BTN_TEXT = cancelQuotaUtil.LIMIT_EXCEEDED_BTN_TEXT;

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

/** 由周二 weekKey 推断当前所处阶段（报名 / 计算 / 公布 / 见面） */
function getWeekPhaseAt(weekKey, now) {
  now = now || new Date();
  const p = parseWeekKeyParts(normalizeWeekKeyToTuesday(weekKey));
  if (!p) return "idle";
  const monBefore = addDaysParts(p.y, p.m, p.d, -1);
  const wedAfter = addDaysParts(p.y, p.m, p.d, 1);
  const friAfter = addDaysParts(p.y, p.m, p.d, 3);
  const prevFri = addDaysParts(p.y, p.m, p.d, -4);
  const regStart = chinaMs(prevFri.y, prevFri.m, prevFri.d, 21);
  const regEnd = chinaMs(monBefore.y, monBefore.m, monBefore.d, 22);
  const computeStart = chinaMs(monBefore.y, monBefore.m, monBefore.d, 23);
  const computeEnd = chinaMs(p.y, p.m, p.d, 8);
  const resultsStart = chinaMs(p.y, p.m, p.d, 9);
  const resultsEnd = chinaMs(wedAfter.y, wedAfter.m, wedAfter.d, 9);
  const meetingStart = chinaMs(friAfter.y, friAfter.m, friAfter.d, 18);
  const meetingEnd = chinaMs(friAfter.y, friAfter.m, friAfter.d, 20);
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

/**
 * weekKey = 结果日（周二）。若误传见面周五，回退到当周周二，
 * 避免再 +3 天显示成 7月27日（周一）却标成「周五」。
 */
function normalizeWeekKeyToTuesday(weekKey) {
  const p = parseWeekKeyParts(weekKey);
  if (!p) return String(weekKey || "").slice(0, 10);
  const wd = new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay();
  if (wd === 2) return formatWeekKeyParts(p.y, p.m, p.d);
  if (wd === 5) {
    const tue = addDaysParts(p.y, p.m, p.d, -3);
    return formatWeekKeyParts(tue.y, tue.m, tue.d);
  }
  const daysSinceTuesday = (wd + 5) % 7;
  const tue = addDaysParts(p.y, p.m, p.d, -daysSinceTuesday);
  return formatWeekKeyParts(tue.y, tue.m, tue.d);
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
 * 报名下一周期：周五 21:00 → 见面：结果周五 20:00
 */
function computeCycleProgress(weekKey, phase, now) {
  now = now || new Date();
  const p = parseWeekKeyParts(normalizeWeekKeyToTuesday(weekKey));
  if (!p) return 0.08;
  const prevFri = addDaysParts(p.y, p.m, p.d, -4);
  const friAfter = addDaysParts(p.y, p.m, p.d, 3);
  const regStart = chinaMs(prevFri.y, prevFri.m, prevFri.d, 21);
  const meetingEnd = chinaMs(friAfter.y, friAfter.m, friAfter.d, 20);
  const t = now.getTime();
  const ratio = clamp01((t - regStart) / Math.max(1, meetingEnd - regStart));
  // 已进入本期排期时至少露出一点进度，避免周五 21:00 刚开时报名看起来像坏了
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

/** 与 heartpick-backend/tuesday-match-schedule.js（8080 真源）四段周期严格一致 */
const FRIDAY_MATCH_RULE_LINES = [
  "煤球后台：周一 23:00 – 周二 8:00",
  "查看结果 + 24h 处理：周二 9:00 – 周三 9:00",
  "线下活动：周五 18:00 – 20:00（地点：嘿！煤球社交）",
  "报名下一周期：周五 21:00 – 下周一 22:00",
  "超时未确认将自动取消留座，并暂停参与资格",
  "拒绝留座后，管理员将同步通知对方",
  "每日最多取消报名 3 次；当日次数用尽后，当天不可再报名",
  "请先完成三观测评与资料完善；资料越完整，越容易安排到合适活动"
];

function phaseScheduleLines(phase) {
  if (phase === "compute") return FRIDAY_MATCH_RULE_LINES[0];
  if (phase === "results") return FRIDAY_MATCH_RULE_LINES[1];
  if (phase === "meeting") return FRIDAY_MATCH_RULE_LINES[2];
  if (phase === "enroll") return FRIDAY_MATCH_RULE_LINES[3];
  return FRIDAY_MATCH_RULE_LINES.slice(0, 4).join("\n");
}

/** 煤球派对规则（报名成功页问号弹窗） */
function getMatchRuleLines() {
  return FRIDAY_MATCH_RULE_LINES.slice();
}

function normalizeMatchData(data) {
  if (!data || !data.ok) return data;
  const phase = normalizePhase(data.phase);
  let normalized = phase === data.phase ? data : Object.assign({}, data, { phase });
  if (normalized.weekKey) {
    const tueKey = normalizeWeekKeyToTuesday(normalized.weekKey);
    if (tueKey && tueKey !== String(normalized.weekKey).slice(0, 10)) {
      normalized = Object.assign({}, normalized, { weekKey: tueKey });
    }
    if (!normalized.meetingLabel) {
      normalized = Object.assign({}, normalized, {
        meetingLabel: formatMeetingWindowLabel(tueKey || normalized.weekKey)
      });
    }
  }
  if (!config.TUESDAY_MATCH_TEST_MODE) return normalized;
  return Object.assign({}, normalized, {
    canEnroll: true,
    canManageEnrollment: true,
    testMode: true
  });
}

function applyTuesdayMatchTestMode(data) {
  return normalizeMatchData(data);
}

function isDevEnrollOpen() {
  return !!config.TUESDAY_MATCH_TEST_MODE;
}

function isEnrollSuccess(data) {
  if (!data || !data.ok || data.error) return false;
  if (data.enrolled === true) return true;
  return data.status === "waiting" || data.status === "matched";
}

function formatWeekLabel(data) {
  // 以归一后的结果周二 weekKey 为准，避免误用见面周五日期
  if (data && data.weekKey) {
    const key = normalizeWeekKeyToTuesday(data.weekKey);
    const parts = String(key || "").slice(0, 10).split("-").map(Number);
    if (parts.length >= 3 && parts[0]) {
      return `${parts[1]}月${parts[2]}日（周二）`;
    }
  }
  if (data && data.weekLabel && /周二/.test(String(data.weekLabel))) {
    return data.weekLabel;
  }
  return (data && data.weekLabel) || "";
}

/** 报名成功 / 入座：结果公布时间（周二 9:00） */
function formatResultsRevealLabel(data) {
  const weekLabel = formatWeekLabel(data);
  return weekLabel ? `${weekLabel} 9:00 公布` : "周二 9:00 公布结果";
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

function resolveFeedbackStep(data) {
  const fb = (data && data.feedback) || {};
  const reveal = (data && data.reveal) || {};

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
  const totalMin = Math.ceil(ms / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h > 0) return `剩余 ${h} 小时 ${m} 分钟`;
  return `剩余 ${m} 分钟`;
}

function formatEnrollWindowLabel(weekKey) {
  const p = parseWeekKeyParts(weekKey);
  if (!p) return "周五 21:00 – 下周一 22:00";
  const prevFri = addDaysParts(p.y, p.m, p.d, -4);
  const monBefore = addDaysParts(p.y, p.m, p.d, -1);
  const wdNames = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  const fmtPart = (y, m, d, hour) => {
    const wd = wdNames[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
    return `${m}/${d} ${wd} ${String(hour).padStart(2, "0")}:00`;
  };
  return `${fmtPart(prevFri.y, prevFri.m, prevFri.d, 21)} – ${fmtPart(monBefore.y, monBefore.m, monBefore.d, 22)}`;
}

/** 见面时段文案：结果周二 → 当周周五 18:00–20:00（误传周五 weekKey 时不再 +3） */
function formatMeetingWindowLabel(weekKey) {
  const p = parseWeekKeyParts(normalizeWeekKeyToTuesday(weekKey));
  if (!p) return "周五 18:00 – 20:00";
  const fri = addDaysParts(p.y, p.m, p.d, 3);
  return `${fri.m}月${fri.d}日 周五 18:00 – 20:00`;
}

function resolveNextWeekLabel(weekKey) {
  const p = parseWeekKeyParts(weekKey);
  if (!p) return "";
  const next = addDaysParts(p.y, p.m, p.d, 7);
  return `${next.m}月${next.d}日（周二）`;
}

function isMissedEnrollmentWindow(data) {
  if (!data || !data.ok || data.enrolled) return false;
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
    return phase === "results" || phase === "meeting" || phase === "idle";
  }
  return false;
}

function buildMissedEnrollmentCard(data) {
  const phase = resolveDisplayPhase(data);
  const nextWeekLabel = data.nextWeekLabel || resolveNextWeekLabel(data.weekKey);
  const nextEnroll = data.nextEnrollWindow || "每周五 21:00 – 下周一 22:00";
  const reveal = formatResultsRevealLabel(data);

  const byPhase = {
    compute: {
      title: "这轮还没上车",
      subtitle: "报名已截止，小煤球正在为已报名的同学核对名单。",
      lines: [reveal || "周二 9:00 公布结果", `下次报名 ${nextEnroll}`]
    },
    results: {
      title: "这轮先旁观",
      subtitle: "你未报名本期，结果正在揭晓。完善资料后，下周五再来汇合。",
      lines: [`下次报名 ${nextEnroll}`, nextWeekLabel ? `下轮 ${nextWeekLabel} 9:00 公布` : ""]
    },
    meeting: {
      title: "本期见面进行中",
      subtitle: "你未报名本期，无需到店。下期报名窗打开时再来。",
      lines: [`下次报名 ${nextEnroll}`]
    },
    idle: {
      title: "本期已过",
      subtitle: "空隙正好打磨资料，下个周五 21:00 开放报名。",
      lines: [`下次报名 ${nextEnroll}`, nextWeekLabel ? `下轮 ${nextWeekLabel} 9:00 公布` : ""]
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
  const nextWeekLabel = data.nextWeekLabel || resolveNextWeekLabel(data.weekKey);
  const nextEnroll = data.nextEnrollWindow || "每周五 21:00 – 下周一 22:00";

  const byPhase = {
    results: {
      title: "本期未留座成功",
      subtitle: "这一桌刚好没拼齐。补全照片与测评，下轮更容易留座。",
      lines: [`下次报名 ${nextEnroll}`, nextWeekLabel ? `下轮 ${nextWeekLabel} 9:00 公布` : ""]
    },
    meeting: {
      title: "本期未入座",
      subtitle: "见面进行中，你无需到店。下期周五 21:00 再来。",
      lines: [`下次报名 ${nextEnroll}`]
    },
    idle: {
      title: "本期未留座成功",
      subtitle: "座位已落定。利用空隙完善资料，下轮更有胜算。",
      lines: [`下次报名 ${nextEnroll}`, nextWeekLabel ? `下轮 ${nextWeekLabel} 9:00 公布` : ""]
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
    nextEnrollWindow: "每周五 21:00 – 下周一 22:00",
    nextWeekLabel: resolveNextWeekLabel(weekKey),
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
    (data && data.meetingLabel) ||
    (data && data.weekKey ? formatMeetingWindowLabel(data.weekKey) : "周五 18:00 – 20:00");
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
        : "座位留给更合适的时候 · 下轮周五 21:00 再来",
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

  if (phase === "enroll") {
    return weekLabel
      ? `报名下一周期：周五 21:00 – 下周一 22:00 · ${weekLabel} 9:00 公布`
      : "报名下一周期：周五 21:00 – 下周一 22:00";
  }
  if (phase === "compute") {
    return "煤球后台：周一 23:00 – 周二 8:00";
  }
  if (phase === "results") {
    return "查看结果 + 24h 处理：周二 9:00 – 周三 9:00";
  }
  if (phase === "meeting") {
    return data && data.weekKey
      ? `线下活动：${formatMeetingWindowLabel(data.weekKey)}`
      : "线下活动：周五 18:00 – 20:00";
  }
  return phaseScheduleLines("");
}

function phaseHeaderCopy(data) {
  const phase = resolveDisplayPhase(data);
  const enrolled = !!(data && data.enrolled);
  const meetingTime =
    (data && data.meetingLabel) ||
    (data && data.weekKey
      ? formatMeetingWindowLabel(data.weekKey)
      : "周五 18:00 – 20:00");

  // 头部只保留见面档期；时段说明交给进度条，明细交给下方状态卡（避免重复）
  if (phase === "enroll" && !enrolled && !isMissedEnrollmentWindow(data)) {
    return {
      headerTime: meetingTime,
      headerDesc: "报名下一周期：周五 21:00 – 下周一 22:00",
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
  const revealLabel = formatResultsRevealLabel(data);
  if (phase === "compute") {
    return enrolled
      ? revealLabel
      : "这轮还没上车 · 下次周五来汇合";
  }
  if (phase === "results") {
    if (isUnmatchedThisWeek(data)) {
      return "完善资料 · 下周五 21:00 再来报名";
    }
    if (isMissedEnrollmentWindow(data)) {
      return "下轮周五 21:00 开放报名 · 记得来";
    }
    return enrolled
      ? "结果一出就通知你"
      : "没报这轮 · 合适的还会再来";
  }
  if (phase === "meeting") {
    if (isUnmatchedThisWeek(data)) return "下期周五 21:00 再来报名";
    if (isMissedEnrollmentWindow(data)) return "下期周五 21:00 开放报名";
    return enrolled ? "报座位号 · 轻松入座" : "";
  }
  if (phase === "idle") {
    if (isUnmatchedThisWeek(data) || isMissedEnrollmentWindow(data)) {
      return "下个周五 21:00 开放报名";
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
  const revealLabel = formatResultsRevealLabel(data);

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

function canToggleAutoEnroll(data) {
  if (!data || !data.ok) return false;
  if (isMatchDisabled(data)) return false;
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
  } else if (!canEnroll && !enrolled && !manualCancelThisWeek) {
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
      : (!canEnroll && !manualCancelThisWeek) ||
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
  const enrollHint = config.TUESDAY_MATCH_TEST_MODE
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
      showReport: true
    };
  }

  if (data.status === "waiting") {
    const dp = resolveDisplayPhase(data);
    const revealLine = formatResultsRevealLabel(data);
    let title = data.message || "位子已留好";
    let sub = revealLine || "周二 9:00 公布结果";
    if (dp === "compute") {
      title = "你在名单里";
      sub = revealLine || (data.weekLabel ? `${data.weekLabel} 9:00 公布结果` : "周二 9:00 公布结果");
    } else if (dp === "results" && !data.enrolled) {
      title = data.message || "未报名本次活动";
      sub = data.phaseSchedule || "下次报名：每周五 21:00 – 下周一 22:00";
    } else if (dp === "results" && data.enrolled) {
      // 正常应已进 unmatched/matched；兜底文案保持柔和
      title = "结果公布中";
      sub = "座位号即将揭晓 · 请稍候";
    } else if (dp === "meeting" && data.enrolled) {
      title = "见面进行中";
      sub = data.meetingLabel || formatMeetingWindowLabel(data.weekKey) || "周五 18:00 – 20:00";
    } else if (dp === "idle" && data.enrolled) {
      title = "本期已落定";
      sub = "下轮报名：每周五 21:00 – 下周一 22:00";
    } else if (dp === "idle" && !data.enrolled) {
      title = data.message || "当前不在报名时段";
      sub = data.phaseWindow || "开放：每周五 21:00 – 下周一 22:00";
    } else if (dp === "enroll" && data.enrolled) {
      title = "位子已留好";
      sub = revealLine || (data.weekLabel ? `${data.weekLabel} 9:00 公布结果` : "周二 9:00 公布结果");
    } else if (/已报名|等待/.test(String(title))) {
      title = "位子已留好";
      sub = revealLine || "周二 9:00 公布结果";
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
  const phaseAllowsEnroll =
    isDevEnrollOpen() ||
    (displayPhase === "enroll" && !isMissedEnrollmentWindow(data)) ||
    !!data.manualCancelThisWeek;
  const serverAllowsEnroll = data.canEnroll !== false;
  const canEnrollNow = phaseAllowsEnroll && (isDevEnrollOpen() || serverAllowsEnroll);
  let enrollButtonText = "立即报名";
  if (!canEnrollNow && !data.manualCancelThisWeek) {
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
  getMatchRuleLines,
  FRIDAY_MATCH_RULE_LINES
};
