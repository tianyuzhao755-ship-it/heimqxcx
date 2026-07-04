import {
  countEnrollments,
  deleteEnrollment,
  ensureTuesdayMatchTables,
  findUnconsentedEnrollmentWeeks,
  getConsent,
  getEnrollment,
  getFeedback,
  getPairing,
  getPartnerConsent,
  getPrefs,
  findPendingDateFeedbackWeek,
  resolveMember,
  sanitizeMood,
  sanitizePhone,
  setAutoEnroll,
  setBlocked,
  upsertConsent,
  upsertEnrollment,
  upsertFeedback,
  upsertPairing,
  upsertArrival,
  setPairingMeetingStarted,
} from "./tuesdayMatchDb.js";

const PARTNER_POOL = [
  {
    name: "微风不燥",
    score: 92,
    customColor: "#00F5D4",
    commonInterests: ["户外活动", "音乐", "桌游"],
    weeklyMood: "这周想认识能一起散步的人",
  },
  {
    name: "焦糖布丁",
    score: 88,
    customColor: "#FF6B9D",
    commonInterests: ["爵士乐", "露营", "猫咖"],
    weeklyMood: "慢热但真诚，希望遇见同频的你",
  },
  {
    name: "抹茶大福",
    score: 86,
    customColor: "#D9FF00",
    commonInterests: ["剧本杀", "桌游", "潮玩"],
    weeklyMood: "周末有空，想试试新的活动",
  },
];

type Phase = "enroll" | "compute" | "results" | "idle";

function isTestMode(): boolean {
  return process.env.TUESDAY_MATCH_TEST_MODE === "1";
}

function buildRecommendReason(score: number, interests: string[]): string {
  if (interests.length >= 2) {
    return `你们都感兴趣「${interests[0]}」和「${interests[1]}」，综合适配 ${score} 分`;
  }
  if (interests.length === 1) {
    return `你们都喜欢「${interests[0]}」，综合适配 ${score} 分`;
  }
  return `综合适配 ${score} 分，沟通节奏和价值观比较接近`;
}

interface CycleInfo {
  weekKey: string;
  weekLabel: string;
  phase: Phase;
  canEnroll: boolean;
  canManageEnrollment: boolean;
}

function chinaNow(): Date {
  return new Date(
    new Date().toLocaleString("en-US", { timeZone: "Asia/Shanghai" })
  );
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function formatDateKey(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function formatWeekLabel(weekKey: string): string {
  const parts = weekKey.split("-").map(Number);
  if (parts.length < 3) return weekKey;
  return `${parts[1]}月${parts[2]}日（周二）`;
}

function getPhaseWindowLabel(phase: Phase): string {
  switch (phase) {
    case "enroll":
      return "每周三 9:00 – 下周一 23:00";
    case "compute":
      return "每周一 23:00 – 周二 9:00";
    case "results":
      return "每周二 9:00 – 周三 9:00";
    default:
      return "";
  }
}

function atDate(hour: number, minute: number, base: Date): Date {
  const d = new Date(base);
  d.setHours(hour, minute, 0, 0);
  return d;
}

function addDays(base: Date, days: number): Date {
  const d = new Date(base);
  d.setDate(d.getDate() + days);
  return d;
}

function parseWeekKey(weekKey: string): Date {
  const parts = weekKey.split("-").map(Number);
  return new Date(parts[0], parts[1] - 1, parts[2]);
}

/** 结果公布时刻：周二 9:00 */
function getResultsStart(weekKey: string): Date {
  return atDate(9, 0, parseWeekKey(weekKey));
}

/** 结果处理截止：周三 9:00（24 小时窗口） */
function getResultsDeadline(weekKey: string): Date {
  return atDate(9, 0, addDays(parseWeekKey(weekKey), 1));
}

function isWithinResultsWindow(weekKey: string, now = chinaNow()): boolean {
  return now >= getResultsStart(weekKey) && now < getResultsDeadline(weekKey);
}

/** 超时未处理：自动拒绝并禁配 */
async function enforceConsentTimeouts(phone: string): Promise<void> {
  if (isTestMode()) return;
  const prefs = await getPrefs(phone);
  if (prefs.blocked) return;

  const now = chinaNow();
  const weeks = await findUnconsentedEnrollmentWeeks(phone);
  for (const weekKey of weeks) {
    const deadline = getResultsDeadline(weekKey);
    if (now >= deadline && now >= getResultsStart(weekKey)) {
      await upsertConsent(weekKey, phone, "reject", "consent_timeout");
      await setBlocked(phone, "consent_timeout");
      return;
    }
  }
}

/** 当前周期：weekKey = 公布结果的周二 */
function getCycle(now = chinaNow()): CycleInfo {
  if (isTestMode()) {
    const day = now.getDay();
    const targetTue = new Date(now);
    const diffToTue = (2 - day + 7) % 7;
    targetTue.setDate(targetTue.getDate() + (day === 2 ? 0 : diffToTue || 7));
    targetTue.setHours(0, 0, 0, 0);
    const weekKey = formatDateKey(targetTue);
    return {
      weekKey,
      weekLabel: formatWeekLabel(weekKey),
      phase: "enroll",
      canEnroll: true,
      canManageEnrollment: true,
    };
  }

  const day = now.getDay();
  const hour = now.getHours();
  const minute = now.getMinutes();
  const mins = hour * 60 + minute;

  let targetTue = new Date(now);
  const diffToTue = (2 - day + 7) % 7;
  targetTue.setDate(targetTue.getDate() + diffToTue);
  targetTue.setHours(0, 0, 0, 0);

  if (day === 2 && mins < 9 * 60) {
    // 周二 9:00 前仍属上一周期（计算中）
  } else if (day === 3 && mins < 9 * 60) {
    // 周三 9:00 前仍属结果期
    targetTue = addDays(targetTue, -7);
  } else if (day > 2 || (day === 2 && mins >= 9 * 60)) {
    // 已过本周二 9:00，若还在 Wed 9 前则 targetTue 正确；否则下一周期
    if (day === 3 && mins >= 9 * 60) {
      // 新周期报名已开始，weekKey 指向下周二
    } else if (day > 3 || (day === 3 && mins >= 9 * 60)) {
      // Wed 9 后至下周二前：weekKey = 即将到来的周二
    }
  }

  if (day === 3 && mins >= 9 * 60) {
    // 周三 9:00 后：报名下一期，weekKey = 下一个周二
    if (diffToTue === 0) targetTue = addDays(targetTue, 7);
  } else if (day > 3 || day === 0 || day === 1) {
    // 周四~周一：weekKey = 本周二或下周二
    if (day > 2) {
      // 已过周二，target 是 next Tue
    }
  } else if (day === 2 && mins >= 9 * 60) {
    // 周二结果公布后到周三 9 前
  } else if (day === 2 && mins < 9 * 60) {
    targetTue = addDays(targetTue, 0);
  }

  // 简化：用周期窗口反推 weekKey
  const candidates: Date[] = [];
  for (let offset = -1; offset <= 2; offset++) {
    const t = addDays(targetTue, offset * 7);
    candidates.push(t);
  }

  let weekKey = formatDateKey(targetTue);
  let phase: Phase = "idle";
  let canEnroll = false;
  let canManageEnrollment = false;

  for (const tue of candidates) {
    const wk = formatDateKey(tue);
    const enrollStart = atDate(9, 0, addDays(tue, -6)); // 上周三 9:00
    const enrollEnd = atDate(23, 0, addDays(tue, -1)); // 周一 23:00
    const computeEnd = atDate(9, 0, tue);
    const resultsEnd = atDate(9, 0, addDays(tue, 1)); // 周三 9:00

    if (now >= enrollStart && now < enrollEnd) {
      weekKey = wk;
      phase = "enroll";
      canEnroll = true;
      canManageEnrollment = true;
      break;
    }
    if (now >= enrollEnd && now < computeEnd) {
      weekKey = wk;
      phase = "compute";
      canManageEnrollment = false;
      break;
    }
    if (now >= computeEnd && now < resultsEnd) {
      weekKey = wk;
      phase = "results";
      canManageEnrollment = false;
      break;
    }
  }

  return {
    weekKey,
    weekLabel: formatWeekLabel(weekKey),
    phase,
    canEnroll,
    canManageEnrollment,
  };
}

function pickPartner(phone: string, weekKey: string) {
  let hash = 0;
  const seed = phone + weekKey;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return PARTNER_POOL[hash % PARTNER_POOL.length];
}

async function ensurePairing(weekKey: string, phone: string, selfMood: string) {
  let row = await getPairing(weekKey, phone);
  if (row) return row;
  const partner = pickPartner(phone, weekKey);
  await upsertPairing(weekKey, phone, {
    partnerPhone: "",
    partnerName: partner.name,
    partnerMood: partner.weeklyMood,
    score: partner.score,
    partnerColor: partner.customColor,
    commonInterests: partner.commonInterests,
  });
  row = await getPairing(weekKey, phone);
  return row;
}

function hasAssessment(member: Awaited<ReturnType<typeof resolveMember>>): boolean {
  if (!member) return false;
  const a = member.assessment as Record<string, unknown> | undefined;
  if (!a || typeof a !== "object") return false;
  if (a.completedAt || a.answeredAt || a.submittedAt) return true;
  const mt = a.meiqiuType as Record<string, unknown> | undefined;
  if (mt && (mt.name || mt.code)) return true;
  const cv = a.clientView as Record<string, unknown> | undefined;
  if (cv && cv.completed) return true;
  return !!(a.completed || a.result);
}

async function buildResultPayload(phone: string) {
  await ensureTuesdayMatchTables();
  await enforceConsentTimeouts(phone);
  const cycle = getCycle();
  const prefs = await getPrefs(phone);
  const enrollment = await getEnrollment(cycle.weekKey, phone);
  const enrollmentCount = await countEnrollments(cycle.weekKey);
  const pendingWeek = await findPendingDateFeedbackWeek(phone);

  const base = {
    ok: true,
    weekKey: cycle.weekKey,
    weekLabel: cycle.weekLabel,
    phase: cycle.phase,
    canEnroll: cycle.canEnroll && !prefs.blocked,
    enrolled: !!enrollment,
    autoEnroll: prefs.autoEnroll,
    enrollmentCount,
    canManageEnrollment: cycle.canManageEnrollment,
    blocked: prefs.blocked,
    blockedReason: prefs.blockedReason,
    pendingDateFeedback: !!pendingWeek,
    pendingForWeekKey: pendingWeek || "",
    phaseWindow: getPhaseWindowLabel(cycle.phase),
  };

  if (prefs.blocked) {
    return {
      ...base,
      status: "blocked",
      message: "您已被禁止匹配，请联系煤球管理员",
      phase: cycle.phase,
    };
  }

  if (pendingWeek && cycle.phase === "results") {
    return {
      ...base,
      status: "matched",
      message: `请先完成 ${formatWeekLabel(pendingWeek)} 的约会反馈，再查看新的匹配结果`,
      canEnroll: false,
    };
  }

  if (
    !isTestMode() &&
    enrollment &&
    cycle.phase === "compute"
  ) {
    return {
      ...base,
      status: "waiting",
      message: "系统正在计算匹配",
      phase: "compute",
    };
  }

  if (!isTestMode() && enrollment && cycle.phase === "enroll" && cycle.canEnroll) {
    return {
      ...base,
      status: "waiting",
      message: `已报名 · 等待 ${cycle.weekLabel} 9:00 公布结果`,
      phase: "enroll",
    };
  }

  const showResults =
    enrollment && (cycle.phase === "results" || isTestMode());

  if (showResults) {
    const pairing = await ensurePairing(cycle.weekKey, phone, enrollment.weeklyMood);
    const consent = await getConsent(cycle.weekKey, phone);
    const feedback = await getFeedback(cycle.weekKey, phone);
    const partnerConsent = pairing?.partner_phone
      ? await getPartnerConsent(cycle.weekKey, String(pairing.partner_phone))
      : null;

    const partnerName = String(pairing?.partner_name || "匹配对象");
    const partnerMood = String(pairing?.partner_mood || "");
    const score = parseInt(String(pairing?.score), 10) || 85;
    const interests = Array.isArray(pairing?.common_interests)
      ? pairing.common_interests
      : typeof pairing?.common_interests === "string"
        ? JSON.parse(pairing.common_interests || "[]")
        : [];

    const consentSubmitted = !!consent;
    const decision = consent ? String(consent.decision) : "";
    const partnerDecision = partnerConsent ? String(partnerConsent.decision) : "";
    const mutualAccept = decision === "accept" && partnerDecision === "accept";
    const selfArrival = consent ? String(consent.arrival_status || "") : "";
    const partnerArrival = partnerConsent ? String(partnerConsent.arrival_status || "") : "";
    const mutualArrival = selfArrival === "confirmed" && partnerArrival === "confirmed";
    const partnerRejected =
      decision === "accept" && partnerDecision === "reject";
    const waitingPartner =
      decision === "accept" && !mutualAccept && !partnerRejected;

    const now = chinaNow();
    const resultsDeadline = getResultsDeadline(cycle.weekKey);
    const consentRemainingMs = Math.max(0, resultsDeadline.getTime() - now.getTime());
    const consentTimedOut =
      !isTestMode() && !consentSubmitted && consentRemainingMs <= 0;

    const canSubmitDateFeedback =
      mutualAccept && !feedback && (cycle.phase === "results" || isTestMode());

    let meetingStartedAt: string | null = pairing?.meeting_started_at
      ? String(pairing.meeting_started_at)
      : null;
    if (mutualArrival && pairing?.partner_phone && !meetingStartedAt) {
      meetingStartedAt = await setPairingMeetingStarted(
        cycle.weekKey,
        phone,
        String(pairing.partner_phone)
      );
    }

    return {
      ...base,
      status: "matched",
      phase: "results",
      consentDeadline: resultsDeadline.toISOString(),
      consentRemainingMs,
      match: {
        name: partnerName,
        score,
        customColor: String(pairing?.partner_color || "#00F5D4"),
        commonInterests: interests,
        partnerWeeklyMood: partnerMood,
        fitPoints: interests.slice(0, 3),
      },
      reveal: {
        template: {
          greeting: "你好！本周二匹配结果已出：",
          objectLine: `✅ 你的本周匹配对象：【${partnerName}】`,
          scoreLine: `📊 综合适配分数：${score} 分（满分 100）`,
          highlightsLine: `合拍点：${interests.slice(0, 3).join(" · ") || "关系节奏接近 · 沟通同频"}`,
          footerLine: "如果有一点想认识，就点同意；不确定也没关系，听听自己的感觉。",
        },
        partnerWeeklyMood: partnerMood,
        recommendReason: buildRecommendReason(score, interests),
        mutualAccept,
        waitingPartner: !!waitingPartner,
        needsDateFeedback: mutualAccept && !feedback,
        partnerRejected: !!partnerRejected,
        selfRejectKind: consent?.reject_type || "",
        fitPoints: interests.slice(0, 3),
        waitingPartnerArrival:
          selfArrival === "confirmed" && !partnerArrival && partnerDecision === "accept",
        partnerArrivalStatus: partnerArrival,
        mutualArrival,
        meetingStartedAt,
      },
      feedback: {
        consentSubmitted,
        decision,
        rejectType: consent?.reject_type || "",
        dateFeedbackSubmitted: !!feedback,
        arrivalStatus: selfArrival,
        consentTimeout:
          consentTimedOut ||
          (decision === "reject" && String(consent?.reject_type || "") === "consent_timeout"),
      },
      canSubmitDateFeedback,
      feedbackOptions: { emojis: ["😞", "😕", "😐", "🙂", "😊"] },
    };
  }

  if (cycle.phase === "results" && !enrollment) {
    return {
      ...base,
      status: "waiting",
      message: "本期结果已公布，您未报名本期匹配",
      phase: "results",
      canEnroll: false,
    };
  }

  if (cycle.phase === "idle") {
    return {
      ...base,
      status: "waiting",
      message: "当前不在报名时段",
      phase: "idle",
      canEnroll: false,
    };
  }

  if (!enrollment && cycle.canEnroll) {
    return {
      ...base,
      phase: cycle.phase,
      status: "enroll",
      message: "开放报名中",
    };
  }

  if (!enrollment && cycle.phase === "compute") {
    return {
      ...base,
      status: "waiting",
      message: "报名已截止，系统正在计算匹配",
      phase: "compute",
      canEnroll: false,
    };
  }

  return {
    ...base,
    phase: cycle.phase,
  };
}

export async function getTuesdayMatchResult(phoneRaw: unknown) {
  const phone = sanitizePhone(phoneRaw);
  if (!/^1\d{10}$/.test(phone)) {
    return { ok: false, error: "请先完成会员登记并填写手机号" };
  }
  return buildResultPayload(phone);
}

export async function enrollTuesdayMatch(body: Record<string, unknown>) {
  const phone = sanitizePhone(body.phone);
  if (!/^1\d{10}$/.test(phone)) {
    return { ok: false, error: "请先完成会员登记并填写手机号" };
  }

  await ensureTuesdayMatchTables();
  const cycle = getCycle();
  const prefs = await getPrefs(phone);

  if (prefs.blocked) {
    return { ok: false, error: "您已被禁止匹配", blocked: true };
  }

  const pendingWeek = await findPendingDateFeedbackWeek(phone);
  if (pendingWeek) {
    return {
      ok: false,
      error: `请先完成 ${formatWeekLabel(pendingWeek)} 的约会反馈`,
      pendingDateFeedback: true,
    };
  }

  if (!cycle.canEnroll && !isTestMode()) {
    return { ok: false, error: "当前不在报名时段 · 开放：每周三 9:00 – 下周一 23:00" };
  }

  const member = await resolveMember(phone);
  if (!member) {
    return { ok: false, error: "请先完成会员资料登记" };
  }
  const meta = (member.meta || {}) as Record<string, unknown>;
  if (meta.profileReviewStatus === "pending") {
    return {
      ok: false,
      error: String(meta.profileReviewReason || "资料审核中，暂不可报名"),
      profileReviewPending: true,
    };
  }
  if (!hasAssessment(member)) {
    return { ok: false, error: "请先完成三观测评问卷后再报名", needAssessment: true };
  }

  const weeklyMood = sanitizeMood(body.weeklyMood);
  await upsertEnrollment(cycle.weekKey, phone, member.memberId, weeklyMood);

  if (prefs.autoEnroll) {
    await setAutoEnroll(phone, true);
  }

  return buildResultPayload(phone);
}

export async function cancelTuesdayEnrollment(body: Record<string, unknown>) {
  const phone = sanitizePhone(body.phone);
  if (!/^1\d{10}$/.test(phone)) {
    return { ok: false, error: "无效手机号" };
  }

  await ensureTuesdayMatchTables();
  const cycle = getCycle();
  if (!cycle.canManageEnrollment && !isTestMode()) {
    return { ok: false, error: "当前不可取消报名" };
  }

  const removed = await deleteEnrollment(cycle.weekKey, phone);
  if (!removed) {
    return { ok: false, error: "您尚未报名本期" };
  }

  return buildResultPayload(phone);
}

export async function setTuesdayPreferences(body: Record<string, unknown>) {
  const phone = sanitizePhone(body.phone);
  if (!/^1\d{10}$/.test(phone)) {
    return { ok: false, error: "无效手机号" };
  }

  await ensureTuesdayMatchTables();
  await setAutoEnroll(phone, !!body.autoEnroll);

  const cycle = getCycle();
  const prefs = await getPrefs(phone);

  if (prefs.autoEnroll && cycle.canEnroll) {
    const member = await resolveMember(phone);
    const existing = await getEnrollment(cycle.weekKey, phone);
    if (!existing && member && hasAssessment(member)) {
      await upsertEnrollment(cycle.weekKey, phone, member.memberId, "");
    }
  }

  return buildResultPayload(phone);
}

export async function submitTuesdayConsent(body: Record<string, unknown>) {
  const phone = sanitizePhone(body.phone);
  const weekKey = String(body.weekKey || "").slice(0, 10);
  const decision = String(body.decision || "");
  const rejectType = String(body.rejectType || "");

  if (!/^1\d{10}$/.test(phone)) {
    return { ok: false, error: "无效手机号" };
  }
  if (!weekKey) return { ok: false, error: "缺少 weekKey" };
  if (!["accept", "reject"].includes(decision)) {
    return { ok: false, error: "无效 decision" };
  }

  await ensureTuesdayMatchTables();
  const cycle = getCycle();

  if (!isTestMode() && !isWithinResultsWindow(weekKey)) {
    const now = chinaNow();
    if (now < getResultsStart(weekKey)) {
      return { ok: false, error: "匹配结果尚未公布，请于周二 9:00 后查看" };
    }
    return { ok: false, error: "24 小时处理时间已结束，无法提交意向" };
  }

  await upsertConsent(weekKey, phone, decision, rejectType);

  return buildResultPayload(phone);
}

export async function submitTuesdayArrival(body: Record<string, unknown>) {
  const phone = sanitizePhone(body.phone);
  const weekKey = String(body.weekKey || "").slice(0, 10);
  const arrival = String(body.arrival || body.arrivalStatus || "").trim();

  if (!/^1\d{10}$/.test(phone)) {
    return { ok: false, error: "无效手机号" };
  }
  if (!weekKey) return { ok: false, error: "缺少 weekKey" };
  if (!["confirmed", "no_show"].includes(arrival)) {
    return { ok: false, error: "无效到场状态" };
  }

  await ensureTuesdayMatchTables();
  const consent = await getConsent(weekKey, phone);
  if (!consent || String(consent.decision) !== "accept") {
    return { ok: false, error: "请先双方确认愿意认识" };
  }

  await upsertArrival(weekKey, phone, arrival);
  const updated = await getConsent(weekKey, phone);
  if (!updated || String(updated.arrival_status) !== arrival) {
    return { ok: false, error: "到场确认失败" };
  }
  return buildResultPayload(phone);
}

export async function submitTuesdayFeedback(body: Record<string, unknown>) {
  const phone = sanitizePhone(body.phone);
  const weekKey = String(body.weekKey || "").slice(0, 10);

  if (!/^1\d{10}$/.test(phone)) {
    return { ok: false, error: "无效手机号" };
  }
  if (!weekKey) return { ok: false, error: "缺少 weekKey" };

  await ensureTuesdayMatchTables();
  await upsertFeedback(weekKey, phone, body);

  if (body.continueInterest) {
    await setAutoEnroll(phone, false);
  }

  return buildResultPayload(phone);
}

export { getCycle, ensureTuesdayMatchTables };
