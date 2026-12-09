/**
 * 煤球派对周期（北京时间 UTC+8）
 *
 * 以 weekKey（周二日期）为「结果发布日」：
 * - 本周一 23:00 – 本周二 8:00：系统自动洗“煤”、安排专场
 * - 本周二 9:00 – 本周三 9:00：查看结果 + 24h 处理（超时取消并禁配）
 * - 本周五 18:00 – 本周五 20:00：见面
 * - 本周五 21:00 – 下周一 22:00：报名下一周期
 */
const TZ_OFFSET_MS = 8 * 60 * 60 * 1000;
/**
 * 时间限制放宽开关（临时功能，可一键恢复）。
 *
 * ⚠️ 与 TUESDAY_MATCH_TEST_MODE 刻意分开：
 *   - TUESDAY_MATCH_TEST_MODE=1  → 同时放开时间限制 **并** 开放破坏性测试接口，生产禁用。
 *   - TUESDAY_MATCH_RELAX_TIME=1 → **只**放宽时间限制，不开放任何破坏性接口。
 */
const TUESDAY_MATCH_TIME_LIMIT_RELAXED = (
  process.env.TUESDAY_MATCH_RELAX_TIME === '1'
  || process.env.TUESDAY_MATCH_TEST_MODE === '1'
);

const PHASE_LABELS = {
  results: '查看结果 / 24h 处理',
  meeting: '见面时段',
  registration: '报名中',
  compute: '专场安排',
  idle: '周期间隙',
};

function parseWeekKey(weekKey) {
  const s = String(weekKey || '').slice(0, 10);
  const [y, m, d] = s.split('-').map(Number);
  if (!y || !m || !d) return null;
  return { y, m: m - 1, d };
}

function formatWeekKeyParts(y, m0, d) {
  return `${y}-${String(m0 + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * weekKey 必须是结果日（周二）。
 * 若误传入见面周五，回退 3 天，避免见面日被再 +3 显示成「下周一」。
 */
function normalizeWeekKeyToTuesday(weekKey) {
  const p = parseWeekKey(weekKey);
  if (!p) return String(weekKey || '').slice(0, 10);
  const wd = new Date(Date.UTC(p.y, p.m, p.d)).getUTCDay();
  if (wd === 2) return formatWeekKeyParts(p.y, p.m, p.d);
  if (wd === 5) {
    const tue = addDays(p.y, p.m, p.d, -3);
    return formatWeekKeyParts(tue.y, tue.m, tue.d);
  }
  const daysSinceTuesday = (wd + 5) % 7;
  const tue = addDays(p.y, p.m, p.d, -daysSinceTuesday);
  return formatWeekKeyParts(tue.y, tue.m, tue.d);
}

function chinaMs(y, m, d, hour, minute = 0) {
  return Date.UTC(y, m, d, hour, minute) - TZ_OFFSET_MS;
}

function addDays(y, m, d, days) {
  const t = new Date(Date.UTC(y, m, d + days));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth(), d: t.getUTCDate() };
}

function getWeekSchedule(weekKey) {
  const normalizedKey = normalizeWeekKeyToTuesday(weekKey);
  const p = parseWeekKey(normalizedKey);
  if (!p) return null;
  const { y, m, d } = p;
  // weekKey = 结果日（周二）
  const monBefore = addDays(y, m, d, -1);
  const wedAfter = addDays(y, m, d, 1);
  const friAfter = addDays(y, m, d, 3);
  const prevFri = addDays(y, m, d, -4);

  const resultsStart = chinaMs(y, m, d, 9);
  const resultsEnd = chinaMs(wedAfter.y, wedAfter.m, wedAfter.d, 9);
  const meetingStart = chinaMs(friAfter.y, friAfter.m, friAfter.d, 18);
  const meetingEnd = chinaMs(friAfter.y, friAfter.m, friAfter.d, 20);
  const regStart = chinaMs(prevFri.y, prevFri.m, prevFri.d, 21);
  const regEnd = chinaMs(monBefore.y, monBefore.m, monBefore.d, 22);
  const computeStart = chinaMs(monBefore.y, monBefore.m, monBefore.d, 23);
  const computeEnd = chinaMs(y, m, d, 8);

  return {
    weekKey: normalizedKey,
    resultsStart,
    resultsEnd,
    meetingStart,
    meetingEnd,
    regStart,
    regEnd,
    computeStart,
    computeEnd,
  };
}

/** 见面文案：结果周二 → 当周周五 18:00–20:00 */
function formatMeetingWindowLabel(weekKey) {
  const sch = getWeekSchedule(weekKey);
  if (!sch) return '周五 18:00 – 20:00';
  const fri = new Date(sch.meetingStart + TZ_OFFSET_MS);
  const m = fri.getUTCMonth() + 1;
  const d = fri.getUTCDate();
  return `${m}月${d}日 周五 18:00 – 20:00`;
}

function getWeekPhase(weekKey, now = new Date()) {
  const sch = getWeekSchedule(weekKey);
  if (!sch) {
    return {
      phase: 'idle',
      label: PHASE_LABELS.idle,
      schedule: null,
      canEnroll: false,
      canRunMatch: false,
      canViewResults: false,
    };
  }
  const t = now.getTime();
  let phase = 'idle';
  if (t >= sch.resultsStart && t < sch.resultsEnd) phase = 'results';
  else if (t >= sch.meetingStart && t < sch.meetingEnd) phase = 'meeting';
  else if (t >= sch.regStart && t < sch.regEnd) phase = 'registration';
  else if (t >= sch.computeStart && t < sch.computeEnd) phase = 'compute';

  if (TUESDAY_MATCH_TIME_LIMIT_RELAXED) {
    return {
      phase,
      label: '时间限制已放宽（可随时报名 / 匹配 / 查看结果）',
      schedule: sch,
      canEnroll: true,
      canRunMatch: true,
      canViewResults: true,
      relaxed: true,
    };
  }

  return {
    phase,
    label: PHASE_LABELS[phase] || PHASE_LABELS.idle,
    schedule: sch,
    canEnroll: phase === 'registration',
    canRunMatch: phase === 'compute',
    canViewResults: t >= sch.resultsStart && t < sch.resultsEnd,
  };
}

function getConsentDeadlineMs(resultCreatedAt, weekKey) {
  if (TUESDAY_MATCH_TIME_LIMIT_RELAXED) return Number.POSITIVE_INFINITY;
  const sch = getWeekSchedule(weekKey);
  const created = new Date(resultCreatedAt).getTime();
  const limit24 = created + 24 * 60 * 60 * 1000;
  if (!sch) return limit24;
  return Math.min(limit24, sch.resultsEnd);
}

function isConsentPastDeadline(resultCreatedAt, weekKey, now = new Date()) {
  if (TUESDAY_MATCH_TIME_LIMIT_RELAXED) return false;
  if (!resultCreatedAt) return false;
  return now.getTime() >= getConsentDeadlineMs(resultCreatedAt, weekKey);
}

function formatScheduleHint(weekKey, now = new Date()) {
  const info = getWeekPhase(weekKey, now);
  const sch = info.schedule;
  if (!sch) return info.label;
  const fmt = (ms) => new Date(ms).toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  if (info.phase === 'registration') {
    return `${info.label}（${fmt(sch.regStart)} – ${fmt(sch.regEnd)}）`;
  }
  if (info.phase === 'compute') {
    return `${info.label}（${fmt(sch.computeStart)} – ${fmt(sch.computeEnd)}）`;
  }
  if (info.phase === 'results') {
    return `${info.label}（${fmt(sch.resultsStart)} – ${fmt(sch.resultsEnd)}）`;
  }
  if (info.phase === 'meeting') {
    return `${info.label}（${fmt(sch.meetingStart)} – ${fmt(sch.meetingEnd)}）`;
  }
  return info.label;
}

function canMemberViewMatchResult(weekKey, feedbackRow = null, now = new Date()) {
  if (TUESDAY_MATCH_TIME_LIMIT_RELAXED) return { allowed: true, mode: 'local_testing' };
  const info = getWeekPhase(weekKey, now);
  if (info.canViewResults) return { allowed: true };
  // 结果公布后至见面结束前：可继续查看专场结果（确认意向仍仅限结果窗）
  if (info.schedule) {
    const t = now.getTime();
    if (t >= info.schedule.resultsStart && t < (info.schedule.meetingEnd || info.schedule.resultsEnd)) {
      return { allowed: true, mode: info.phase === 'meeting' ? 'meeting' : 'post_results' };
    }
  }
  if (feedbackRow?.decision === 'accept' && feedbackRow.overall_score == null) {
    return { allowed: true, mode: 'feedback_only' };
  }
  let message = '本周已安排，结果将于周二 9:00 公布，请届时查看';
  if (info.schedule && now.getTime() >= info.schedule.resultsEnd) {
    message = '本轮结果查看与处理已结束';
  }
  return {
    allowed: false,
    phase: info.phase,
    phaseHint: formatScheduleHint(weekKey, now),
    message,
  };
}

function canMemberSubmitConsent(weekKey, resultCreatedAt, now = new Date()) {
  if (TUESDAY_MATCH_TIME_LIMIT_RELAXED) return { allowed: true, mode: 'local_testing' };
  const info = getWeekPhase(weekKey, now);
  if (!info.canViewResults) {
    return {
      allowed: false,
      error: `当前不在结果处理时段（${formatScheduleHint(weekKey, now)}）`,
    };
  }
  if (isConsentPastDeadline(resultCreatedAt, weekKey, now)) {
    return { allowed: false, error: '已超过 24 小时处理时限' };
  }
  return { allowed: true };
}

function canSubmitDateFeedback(weekKey, now = new Date()) {
  if (TUESDAY_MATCH_TIME_LIMIT_RELAXED) {
    return {
      allowed: true,
      mode: 'relaxed',
      opensAt: new Date(now).toISOString(),
    };
  }
  const sch = getWeekSchedule(weekKey);
  if (!sch) {
    return {
      allowed: false,
      error: '当前不可提交派对反馈',
    };
  }
  // 见面时段结束后开放派对反馈
  const opensAtMs = sch.meetingEnd || sch.resultsEnd;
  if (now.getTime() < opensAtMs) {
    return {
      allowed: false,
      opensAt: new Date(opensAtMs).toISOString(),
      error: '派对反馈将在周五 20:00 后开放',
    };
  }
  return {
    allowed: true,
    opensAt: new Date(opensAtMs).toISOString(),
  };
}

/**
 * 把内置周历的时间戳转成小程序可解析的字符串（北京时间 'YYYY-MM-DD HH:mm'）。
 */
function formatSchedulePoint(ms) {
  if (!Number.isFinite(ms)) return '';
  const t = new Date(ms + TZ_OFFSET_MS);
  const y = t.getUTCFullYear();
  const mo = String(t.getUTCMonth() + 1).padStart(2, '0');
  const d = String(t.getUTCDate()).padStart(2, '0');
  const hh = String(t.getUTCHours()).padStart(2, '0');
  const mm = String(t.getUTCMinutes()).padStart(2, '0');
  return `${y}-${mo}-${d} ${hh}:${mm}`;
}

/**
 * 生成小程序侧使用的四段时间快照。
 *
 * 小程序 utils/tuesday-schedule.js 期望的结构：
 *   { registration, compute, results, confirm, meeting }，每段为 { start, end }。
 * confirm 是 results 的别名（意向确认窗口），小程序优先读 confirm。
 */
function buildSchedulePayload(weekKey) {
  const sch = getWeekSchedule(weekKey);
  if (!sch) return null;
  const results = { start: formatSchedulePoint(sch.resultsStart), end: formatSchedulePoint(sch.resultsEnd) };
  return {
    weekKey: sch.weekKey,
    registration: { start: formatSchedulePoint(sch.regStart), end: formatSchedulePoint(sch.regEnd) },
    compute: { start: formatSchedulePoint(sch.computeStart), end: formatSchedulePoint(sch.computeEnd) },
    results,
    // 意向确认窗口 = 结果公布窗口
    confirm: { ...results },
    meeting: { start: formatSchedulePoint(sch.meetingStart), end: formatSchedulePoint(sch.meetingEnd) },
  };
}

module.exports = {
  getWeekSchedule,
  getWeekPhase,
  getConsentDeadlineMs,
  isConsentPastDeadline,
  formatScheduleHint,
  formatMeetingWindowLabel,
  normalizeWeekKeyToTuesday,
  canMemberViewMatchResult,
  canMemberSubmitConsent,
  canSubmitDateFeedback,
  buildSchedulePayload,
  formatSchedulePoint,
  TUESDAY_MATCH_TIME_LIMIT_RELAXED,
  PHASE_LABELS,
};
