const config = require("./config");

function normalizePhase(phase) {
  if (phase === "registration") return "enroll";
  return phase;
}

/** 展示用阶段：以 weekKey 时间段为准，避免 canManageEnrollment 误判为报名期 */
function resolveDisplayPhase(data, now) {
  if (!data || !data.ok) return "";
  now = now || new Date();
  if (data.weekKey) {
    const timePhase = getWeekPhaseAt(data.weekKey, now);
    if (timePhase === "compute" || timePhase === "results" || timePhase === "enroll") {
      return timePhase;
    }
  }
  const serverPhase = normalizePhase(data.phase || "");
  if (serverPhase === "compute" || serverPhase === "results" || serverPhase === "enroll") {
    return serverPhase;
  }
  if (data.canEnroll === true) return "enroll";
  return serverPhase || "idle";
}

/** 由周二 weekKey 推断当前所处阶段（报名 / 统计 / 公布） */
function getWeekPhaseAt(weekKey, now) {
  now = now || new Date();
  const p = parseWeekKeyParts(weekKey);
  if (!p) return "idle";
  const prevTue = addDaysParts(p.y, p.m, p.d, -7);
  const wedAfterPrev = addDaysParts(prevTue.y, prevTue.m, prevTue.d, 1);
  const monBefore = addDaysParts(p.y, p.m, p.d, -1);
  const wedAfter = addDaysParts(p.y, p.m, p.d, 1);
  const regStart = chinaMs(wedAfterPrev.y, wedAfterPrev.m, wedAfterPrev.d, 9);
  const regEnd = chinaMs(monBefore.y, monBefore.m, monBefore.d, 22);
  const computeEnd = chinaMs(p.y, p.m, p.d, 9);
  const resultsEnd = chinaMs(wedAfter.y, wedAfter.m, wedAfter.d, 9);
  const t = now.getTime();
  if (t >= regStart && t < regEnd) return "enroll";
  if (t >= regEnd && t < computeEnd) return "compute";
  if (t >= computeEnd && t < resultsEnd) return "results";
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

function chinaMs(y, m, d, hour, minute) {
  return Date.UTC(y, m - 1, d, hour - 8, minute || 0);
}

function addDaysParts(y, m, d, days) {
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

/** 周期进度 0–1：报名阶段为周三 9:00 → 周二 9:00 */
function computeCycleProgress(weekKey, phase, now) {
  now = now || new Date();
  const p = parseWeekKeyParts(weekKey);
  if (!p) return 0.38;
  const prevTue = addDaysParts(p.y, p.m, p.d, -7);
  const wedAfterPrev = addDaysParts(prevTue.y, prevTue.m, prevTue.d, 1);
  const monBefore = addDaysParts(p.y, p.m, p.d, -1);
  const wedAfter = addDaysParts(p.y, p.m, p.d, 1);

  const regStart = chinaMs(wedAfterPrev.y, wedAfterPrev.m, wedAfterPrev.d, 9);
  const regEnd = chinaMs(monBefore.y, monBefore.m, monBefore.d, 22);
  const computeEnd = chinaMs(p.y, p.m, p.d, 9);
  const resultsStart = computeEnd;
  const resultsEnd = chinaMs(wedAfter.y, wedAfter.m, wedAfter.d, 9);
  const t = now.getTime();
  const phaseNorm = normalizePhase(phase || "");

  if (phaseNorm === "enroll") {
    return clamp01((t - regStart) / (computeEnd - regStart));
  }
  if (phaseNorm === "compute") {
    return clamp01((t - regEnd) / (computeEnd - regEnd));
  }
  if (phaseNorm === "results") {
    return clamp01((t - resultsStart) / (resultsEnd - resultsStart));
  }
  return clamp01((t - regStart) / (computeEnd - regStart));
}

function phaseScheduleLines(phase) {
  const lines = [
    "周二 9:00 – 周三 9:00：查看结果 + 24 小时处理；超时未处理自动取消并禁配",
    "周三 9:00 – 下周一 22:00：会员报名时段",
    "下周一 22:00 – 周二 9:00：系统自动计算匹配"
  ];
  if (phase === "enroll") return lines[1];
  if (phase === "compute") return lines[2];
  if (phase === "results") return lines[0];
  return lines.join("\n");
}

function normalizeMatchData(data) {
  if (!data || !data.ok) return data;
  const phase = normalizePhase(data.phase);
  const normalized = phase === data.phase ? data : Object.assign({}, data, { phase });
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
  if (data && data.weekLabel) return data.weekLabel;
  const key = String((data && data.weekKey) || "").slice(0, 10);
  const parts = key.split("-").map(Number);
  if (parts.length < 3) return key;
  return `${parts[1]}月${parts[2]}日（周二）`;
}

function blockedMetaText(reason) {
  const r = String(reason || "");
  if (r === "consecutive_reject") {
    return "禁配原因：连续拒绝两次。如需恢复，请联系煤球管理员。";
  }
  if (r === "consent_timeout") {
    return "禁配原因：24 小时内未确认意向。如需恢复，请联系煤球管理员。";
  }
  if (r.startsWith("complaint_") || r === "complaint_reviewed") {
    return "因举报审核暂停匹配，如有疑问请联系煤球管理员。";
  }
  return "如需恢复匹配资格，请联系煤球管理员。";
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
  if (tpl) {
    return {
      greeting: tpl.greeting || "",
      objectLine: tpl.objectLine || "",
      scoreLine: tpl.scoreLine || "",
      highlightsLine: tpl.highlightsLine || "",
      footerLine: tpl.footerLine || "",
      adminLine: tpl.adminLine || "",
      moodLine:
        reveal.moodLine ||
        (reveal.partnerWeeklyMood ? `💬 对方本周心情：「${reveal.partnerWeeklyMood}」` : "") ||
        (match.partnerWeeklyMood ? `💬 对方本周心情：「${match.partnerWeeklyMood}」` : ""),
      isTopMatch: /TOP1|双向/.test(
        [reveal.matchKindLabel, match.matchKindLabel, tpl.objectLine].filter(Boolean).join(" ")
      )
    };
  }
  const name = match.name || "匹配对象";
  const score = match.score != null ? match.score : "—";
  return {
    greeting: "你好！本周二匹配结果已出：",
    objectLine: `✅ 你的本周匹配对象：【${name}】`,
    scoreLine: `📊 综合适配分数：${score} 分（满分 100）`,
    highlightsLine: "合拍点：你们的关系节奏比较接近，先聊起来不会太费力。",
    footerLine: "如果有一点想认识，就点同意；不确定也没关系，听听自己的感觉。",
    adminLine: "",
    moodLine:
      (reveal.partnerWeeklyMood ? `💬 对方本周心情：「${reveal.partnerWeeklyMood}」` : "") ||
      (match.partnerWeeklyMood ? `💬 对方本周心情：「${match.partnerWeeklyMood}」` : ""),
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
  const reveal = (data && data.reveal) || {};
  const fb = (data && data.feedback) || {};

  if (fb.dateFeedbackSubmitted) {
    return {
      step: "done",
      title: fb.complaintStatusLabel || "反馈已提交",
      message: buildFeedbackDoneMessage(fb)
    };
  }

  if (fb.consentSubmitted && fb.decision === "reject") {
    const kind = reveal.selfRejectKind;
    return {
      step: "done",
      title: fb.consentTimeout
        ? "已超时自动拒绝"
        : kind === "no_rematch"
          ? "已选择：不再匹配对方"
          : kind === "busy"
            ? "已选择：有事无法赴约"
            : "已选择先不见啦",
      message: fb.consentTimeout
        ? "24 小时内未处理，系统已自动拒绝并暂停您的匹配资格"
        : kind === "no_rematch"
          ? "后台已记录，以后不再与该对象配对"
          : kind === "busy"
            ? "已记录本期无法赴约，您仍可参与后续匹配"
            : "您已选择先不见啦"
    };
  }

  if (fb.consentSubmitted && fb.decision === "accept" && reveal.partnerRejected) {
    return {
      step: "consent",
      consentStatus: "partner_rejected",
      title: "对方选择了先不见啦",
      message: "没有关系，合适的人值得慢慢遇见，系统会继续为你寻找更合拍的人"
    };
  }

  if (fb.consentSubmitted && fb.decision === "accept" && reveal.waitingPartner) {
    return {
      step: "consent",
      consentStatus: "waiting_partner",
      title: "等待对方确认",
      message: "你已选择认识一下，等对方回应中"
    };
  }

  if (fb.consentSubmitted && fb.decision === "accept" && (reveal.mutualAccept || reveal.needsDateFeedback)) {
    if (fb.arrivalStatus === "no_show") {
      return {
        step: "done",
        title: "已确认未到场",
        message: "已记录本期未到场，您仍可参与后续匹配"
      };
    }
    if (!fb.arrivalStatus) {
      return {
        step: "pairing",
        message: "双方都愿意往前一步，请确认是否已到场见面"
      };
    }
    if (fb.arrivalStatus === "confirmed" && reveal.waitingPartnerArrival) {
      return {
        step: "waiting_arrival",
        title: "等待对方确认到场",
        message: "你已确认到场，等对方也确认后，将同时开始见面计时"
      };
    }
    if (fb.arrivalStatus === "confirmed" && reveal.partnerArrivalStatus === "no_show") {
      return {
        step: "done",
        title: "对方未到场",
        message: "对方已确认未到场，本期见面结束"
      };
    }
    const meetingStartedAt = resolveMeetingStartedAt(data);
    if (reveal.mutualArrival && meetingStartedAt && !isMeetingPeriodElapsed(meetingStartedAt)) {
      return {
        step: "meeting",
        meetingStartedAt,
        message: "双方已确认到场，见面计时进行中"
      };
    }
    if (reveal.mutualArrival && meetingStartedAt) {
      return { step: "date" };
    }
    if (fb.arrivalStatus === "confirmed") {
      return {
        step: "waiting_arrival",
        title: "等待对方确认到场",
        message: "你已确认到场，等对方也确认后，将同时开始见面计时"
      };
    }
    return { step: "date" };
  }

  if (!fb.consentSubmitted) {
    return { step: "consent", consentStatus: "pending" };
  }

  return { step: "done", title: "已处理", message: "" };
}

function buildFeedbackDoneMessage(fb) {
  const parts = [];
  if (fb.arrivalStatus === "no_show") {
    parts.push("已记录未到场");
  } else if (fb.decision === "reject" || fb.consentTimeout) {
    parts.push(fb.consentTimeout ? "超时未处理，系统已自动拒绝" : "您已拒绝继续了解");
  } else if (fb.decision === "accept") {
    parts.push("约会反馈已记录");
  }
  if (fb.continueInterest) parts.push("已为您停止后续自动匹配");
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
  if (!p) return "周三 9:00 – 下周一 22:00";
  const prevTue = addDaysParts(p.y, p.m, p.d, -7);
  const wedAfterPrev = addDaysParts(prevTue.y, prevTue.m, prevTue.d, 1);
  const monBefore = addDaysParts(p.y, p.m, p.d, -1);
  const wdNames = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  const fmtPart = (y, m, d, hour) => {
    const wd = wdNames[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
    return `${m}/${d} ${wd} ${String(hour).padStart(2, "0")}:00`;
  };
  return `${fmtPart(wedAfterPrev.y, wedAfterPrev.m, wedAfterPrev.d, 9)} – ${fmtPart(monBefore.y, monBefore.m, monBefore.d, 22)}`;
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
    return phase === "compute" || phase === "results";
  }
  return false;
}

function isUnmatchedThisWeek(data) {
  if (!data || !data.ok || !data.enrolled) return false;
  if (data.status === "matched") return false;
  if (data.status === "unmatched") return true;
  return data.status === "waiting" && resolveDisplayPhase(data) === "results";
}

function buildMissedEnrollmentCard(data) {
  const phase = resolveDisplayPhase(data);
  const weekLabel = formatWeekLabel(data);
  const nextWeekLabel = data.nextWeekLabel || resolveNextWeekLabel(data.weekKey);
  const phaseSchedule =
    data.phaseSchedule ||
    (phase === "compute"
      ? "本轮计算 · 周一 22:00 – 周二 9:00"
      : "本轮公布 · 周二 9:00 – 周三 9:00");
  return {
    type: "missed",
    icon: phase === "compute" ? "🌙" : "📋",
    title: "未报名本次活动",
    subtitle:
      phase === "compute"
        ? "报名已在周一 22:00 截止。煤球这会儿正在为已报名的同学悄悄对对碰，你可以先完善资料，下次更容易进名单。"
        : "你已错过本期报名。同频的故事正在揭晓，完善资料后下次报名，煤球会优先把你放进匹配池。",
    scheduleTitle: "活动时间",
    scheduleLines: [
      phaseSchedule,
      data.nextEnrollWindow || "下次报名：每周三 9:00 – 下周一 22:00",
      nextWeekLabel ? `下轮结果：${nextWeekLabel} 9:00 公布` : ""
    ].filter(Boolean),
    footer: "资料越完整，下次被煤球选中的概率越高。",
    primaryLabel: "去完善资料",
    primaryAction: "profile"
  };
}

function buildUnmatchedCard(data) {
  const weekLabel = formatWeekLabel(data);
  const nextWeekLabel = data.nextWeekLabel || resolveNextWeekLabel(data.weekKey);
  return {
    type: "unmatched",
    icon: "💫",
    title: "本期暂未匹配成功",
    subtitle:
      "不是你不合适，只是这一桌还没拼齐。补全照片、偏好和测评，煤球下周会继续帮你留意同频的人。",
    scheduleTitle: "接下来",
    scheduleLines: [
      weekLabel ? `本期：${weekLabel} 匹配周期已结束` : "",
      "下次报名：每周三 9:00 – 下周一 22:00",
      nextWeekLabel ? `${nextWeekLabel} 9:00 公布新一轮结果` : "完善资料，下周继续"
    ].filter(Boolean),
    footer: "每一次完善资料，都是在帮煤球更懂你。",
    primaryLabel: "完善资料，下周继续",
    primaryAction: "profile"
  };
}

function phaseEnrollHint(data) {
  const phase = resolveDisplayPhase(data);
  const weekLabel = formatWeekLabel(data);

  if (phase === "enroll") {
    return weekLabel
      ? `会员报名中 · 本期 ${weekLabel} 9:00 公布结果`
      : "会员报名中 · 周三 9:00 – 下周一 22:00";
  }
  if (phase === "compute") {
    return weekLabel
      ? `系统计算匹配中 · ${weekLabel} 9:00 公布结果`
      : "系统计算匹配中 · 周一 22:00 – 周二 9:00";
  }
  if (phase === "results") {
    return "查看结果 + 24 小时处理 · 周二 9:00 – 周三 9:00（超时未处理自动取消并禁配）";
  }
  return phaseScheduleLines("");
}

function phaseHeaderCopy(data) {
  const phase = resolveDisplayPhase(data);
  const enrolled = !!(data && data.enrolled);
  const weekLabel = formatWeekLabel(data);
  if (phase === "enroll") {
    return {
      headerTime: data.weekKey ? formatEnrollWindowLabel(data.weekKey) : "周三 9:00 – 下周一 22:00",
      headerDesc: enrolled
        ? weekLabel
          ? `已报名 · ${weekLabel} 9:00 公布结果`
          : "已报名 · 等待周二公布结果"
        : "挑选本期是否参加，煤球会为你留意同频的人",
      statusText: enrolled ? "位子留好啦 · 等周二开盲盒" : "正在聚集同频的连接…"
    };
  }
  if (phase === "compute") {
    return {
      headerTime: "周一 22:00 – 周二 9:00",
      headerDesc: enrolled
        ? "你在这轮名单里 · 煤球正在帮你对对碰"
        : "本期报名已截止 · 可先完善资料，下轮周三来汇合",
      statusText: enrolled ? "你在这轮名单里" : "煤球崽悄悄对对碰"
    };
  }
  if (phase === "results") {
    return {
      headerTime: "周二 9:00 – 周三 9:00",
      headerDesc: enrolled
        ? "结果公布中 · 24 小时内回应，超时将暂停匹配"
        : "本期结果公布中 · 下轮周三 9:00 开放报名",
      statusText: enrolled ? "你的盲盒就快开启啦" : "同频的故事正在揭晓"
    };
  }
  return {
    headerTime: "周三 9:00 – 下周一 22:00",
    headerDesc: "当前不在匹配时段 · 可先完善资料",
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
      ? "报名已截止 · 煤球正在对对碰···"
      : "煤球崽悄悄对对碰···";
  }
  if (phase === "results") {
    if (isUnmatchedThisWeek(data)) return "这桌还没拼齐 · 下周继续···";
    if (isMissedEnrollmentWindow(data)) return "这轮先旁观 · 下次来汇合···";
    return enrolled ? "你的盲盒就快开启啦···" : "同频的故事正在揭晓···";
  }
  if (orbitKey === "enroll" || phase === "enroll") {
    return "煤球正为同频留座···";
  }
  return "";
}

/** 进度条副文案：轻情绪 + 轻提示，区分报名与否 */
function resolveProgressStatusText(data, now) {
  const phase = resolveDisplayPhase(data, now);
  const enrolled = !!(data && data.enrolled);
  if (phase === "compute") {
    return enrolled
      ? "你在这轮名单里 · 安心等就好"
      : "这轮还没上车 · 下次周三来汇合";
  }
  if (phase === "results") {
    if (isUnmatchedThisWeek(data)) {
      return "资料越完整 · 下周越容易遇见同频的人";
    }
    if (isMissedEnrollmentWindow(data)) {
      return "下轮周三 9:00 开放报名 · 记得来";
    }
    return enrolled
      ? "配对一出来 · 第一个叫你"
      : "没报这轮 · 合适的还会再来";
  }
  if (phase === "enroll" && enrolled) {
    return "位子留好啦 · 周二见分晓";
  }
  return "";
}

function shouldShowWeeklyMood(data, state) {
  if (!data || !data.ok || !state) return false;
  if (data.enrolled || isMatchDisabled(data)) return false;
  if (state.view !== "form" && state.view !== "waiting") return false;
  // 仅报名时段展示「本周心情」；统计/公布阶段（含周二未报名）隐藏
  return resolveDisplayPhase(data) === "enroll";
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
  return !!(
    data.blocked
    || data.adminBanned
    || data.status === "blocked"
    || data.status === "admin_banned"
  );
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
  const canEnroll = devOpen || state.canEnroll !== false && data.canEnroll !== false;
  const canManage = devOpen || data.canManageEnrollment === true;
  const phase = resolveDisplayPhase(data);
  const isComputePhase = phase === "compute";
  const isResultsPhase = phase === "results";
  const profileGate = !!opts.profileGateActive;
  const hasPhone = opts.hasPhone !== false;
  const submitting = !!opts.submitting;
  const inEnrollFlow = state.view === "form" || state.view === "waiting";
  const matchDisabled = isMatchDisabled(data);

  if (state.view === "missed" || state.view === "unmatched") {
    const card = state.infoCard || {};
    return {
      showEnrollBtn: false,
      enrollBtnText: card.primaryLabel || "去完善资料",
      enrollDisabled: false,
      showCancelBtn: false,
      showAutoSwitch: state.view === "missed" && resolveDisplayPhase(data) !== "results",
      showWaitingBtn: state.view === "missed" && resolveDisplayPhase(data) === "compute",
      showResultsClosedBtn: false,
      orbitStatusText: "",
      canCancel: false,
      canToggleAuto: canToggleAutoEnroll(data),
      orbitPrimaryBtn: card.primaryLabel || "去完善资料",
      orbitPrimaryAction: card.primaryAction || "profile",
      orbitPrimaryDisabled: false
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
      canToggleAuto: false
    };
  }

  // 统计阶段：未报名/已报名均展示统计等待态，隐藏立即报名
  const showWaitingBtn = !devOpen && isComputePhase;
  const manualCancelThisWeek = !!(data && data.manualCancelThisWeek);
  const showCancelBtn =
    inEnrollFlow && enrolled && canManage && (!isComputePhase || devOpen) && !profileGate;
  const showEnrollBtn =
    inEnrollFlow && !enrolled && !profileGate && hasPhone && (phase === "enroll" || isResultsPhase);
  const showResultsClosedBtn =
    !devOpen && isResultsPhase && !enrolled && !profileGate && inEnrollFlow;

  let enrollBtnText = "立即报名";
  if (!canEnroll && !enrolled && !manualCancelThisWeek) {
    if (isResultsPhase) enrollBtnText = "这轮先旁观 · 下周来汇合";
    else if (isComputePhase) enrollBtnText = "煤球还在碰头 · 稍等一下";
    else enrollBtnText = state.enrollButtonText || "报名暂未开放";
  }

  let orbitStatusText = "";
  if (showWaitingBtn) {
    orbitStatusText = "";
  } else if (enrolled) {
    if (phase === "enroll") {
      orbitStatusText = "位子留好啦 · 等周二开盲盒";
    } else {
      orbitStatusText = "";
    }
  } else if (isResultsPhase) {
    orbitStatusText = "";
  }

  return {
    showEnrollBtn: showEnrollBtn && !showResultsClosedBtn,
    enrollBtnText,
    enrollDisabled: devOpen
      ? submitting || !hasPhone
      : (!canEnroll && !manualCancelThisWeek) || submitting || !hasPhone || isResultsPhase || isComputePhase,
    showCancelBtn,
    showAutoSwitch: inEnrollFlow && !profileGate && phase === "enroll",
    showWaitingBtn,
    showResultsClosedBtn,
    resultsClosedBtnText: "这轮先旁观 · 下周来汇合",
    orbitWaitingText: "煤球崽核对同频名单···",
    orbitStatusText,
    canCancel: showCancelBtn,
    canToggleAuto: canToggleAutoEnroll(data)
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
      phase: "results",
      infoCard,
      canEnroll: false,
      enrollButtonText: infoCard.primaryLabel
    };
  }

  if (data.status === "matched") {
    const revealLines = buildRevealLines(data);
    const feedback = resolveFeedbackStep(data);
    const reveal = data.reveal || {};
    const recommendReason =
      reveal.recommendReason ||
      revealLines.highlightsLine.replace(/^[^：:]*[：:]/, "").trim() ||
      "";
    const partnerRejectBadge = reveal.partnerRejected
      ? "对方选择了先不见啦，系统会继续为你寻找更合拍的人"
      : data.feedback?.consentSubmitted && data.feedback?.decision === "reject"
        ? data.reveal?.selfRejectKind === "no_rematch"
          ? "您已选择：不再匹配对方"
          : data.reveal?.selfRejectKind === "busy"
            ? "您已选择：有事无法赴约"
            : ""
        : "";
    const consentRemaining = formatConsentRemaining(data.consentRemainingMs);
    return {
      view: "matched",
      weekLabel: data.weekLabel || (data.weekKey ? `本期配对 · ${weekLabel}` : "本期配对结果"),
      pendingBanner:
        data.pendingDateFeedback && data.pendingForWeekKey
          ? data.message ||
            `请先完成 ${data.pendingForWeekKey} 周的约会反馈，再查看新的匹配结果`
          : "",
      revealLines,
      feedback,
      recommendReason,
      partnerRejectBadge,
      consentRemaining,
      emojis: (data.feedbackOptions && data.feedbackOptions.emojis) || ["😞", "😕", "😐", "🙂", "😊"],
      showReport: true
    };
  }

  if (data.status === "waiting") {
    const dp = resolveDisplayPhase(data);
    let title = data.message || "已报名，等待本期配对结果";
    let sub = "";
    if (dp === "compute") {
      title = data.message || "系统正在计算匹配";
      sub = data.weekLabel
        ? `${data.weekLabel} 9:00 公布结果`
        : "周二 9:00 公布结果";
    } else if (dp === "results" && !data.enrolled) {
      title = data.message || "未报名本次活动";
      sub = data.phaseSchedule || "下次报名：每周三 9:00 – 下周一 22:00";
    } else if (dp === "results" && data.enrolled) {
      title = data.message || "结果公布中 · 请留意匹配通知";
      sub = data.weekLabel
        ? `${data.weekLabel} 结果已陆续公布 · 24 小时内回应`
        : "24 小时内回应 · 超时未处理会暂停匹配";
    } else if (dp === "idle") {
      title = data.message || "当前不在报名时段";
      sub = data.phaseWindow || "开放：每周三 9:00 – 下周一 22:00";
    } else if (dp === "enroll" && data.enrolled) {
      title = data.message || "已报名 · 等待公布结果";
      sub = data.weekLabel
        ? `请留意 ${data.weekLabel} 9:00 公布结果`
        : "请留意周二 9:00 公布结果";
    } else if (/已报名/.test(title)) {
      sub = data.weekLabel
        ? `请留意 ${data.weekLabel} 9:00 公布结果`
        : "请留意周二 9:00 公布结果";
    }
    return {
      view: "waiting",
      weekLabel,
      title,
      sub,
      icon: dp === "compute" ? "⏳" : data.autoEnroll ? "✨" : "💛",
      canCancel:
        data.enrolled &&
        data.canManageEnrollment === true &&
        dp === "enroll",
      autoEnroll: !!data.autoEnroll,
      canToggleAuto: canToggleAutoEnroll(data)
    };
  }

  const displayPhase = resolveDisplayPhase(data);
  return {
    view: "form",
    weekLabel,
    enrollHint,
    phase: displayPhase,
    canEnroll:
      isDevEnrollOpen() ||
      (displayPhase === "enroll" && !isMissedEnrollmentWindow(data)) ||
      !!data.manualCancelThisWeek,
    enrollButtonText:
      !isDevEnrollOpen() && displayPhase !== "enroll" && !data.manualCancelThisWeek
        ? displayPhase === "results"
          ? "结果公布中，暂不可报名"
          : displayPhase === "compute"
            ? "计算中，暂不可报名"
            : "报名暂未开放"
        : "立即报名"
  };
}

function shouldPoll(data) {
  if (!data || !data.ok) return false;
  if (data.status === "waiting") return true;
  if (data.status === "matched") {
    const reveal = data.reveal || {};
    const fb = data.feedback || {};
    if (reveal.waitingPartner) return true;
    if (reveal.waitingPartnerArrival) return true;
    const meetingStartedAt = resolveMeetingStartedAt(data);
    if (reveal.mutualArrival && meetingStartedAt && !isMeetingPeriodElapsed(meetingStartedAt)) {
      return false;
    }
    return !!(reveal.needsDateFeedback && !fb.dateFeedbackSubmitted);
  }
  return false;
}

module.exports = {
  formatWeekLabel,
  formatConsentRemaining,
  isMatchDisabled,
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
  isMissedEnrollmentWindow,
  isUnmatchedThisWeek,
  resolveNextWeekLabel,
  formatEnrollWindowLabel
};
