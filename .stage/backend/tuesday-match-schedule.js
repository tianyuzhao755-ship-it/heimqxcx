/**
 * 周五专场周期（北京时间 UTC+8）
 *
 * 以 weekKey（周五见面日）为一期标识：
 * - 周一 23:00 – 周二 8:00：系统自动计算匹配（后台可随时手动「开始匹配」）
 * - 周二 9:00 – 周三 9:00：查看结果 + 24h 处理（超时自动取消并禁配）
 * - 周五 18:00 – 周五 20:00：见面时间
 * - 周五 21:00 – 下周一 22:00：报名下一期（对应下一轮周一 23:00 起的匹配）
 */
const TZ_OFFSET_MS = 8 * 60 * 60 * 1000;
const TUESDAY_MATCH_TIME_LIMIT_RELAXED = process.env.TUESDAY_MATCH_TEST_MODE === '1';
/** 见面窗口时长（周五 18:00–20:00 = 2 小时），用于无 weekKey 时的兜底 */
const MEETING_DURATION_MS = 2 * 60 * 60 * 1000;

const PHASE_LABELS = {
  results: '查看结果 / 24h 处理',
  meeting: '见面时间',
  registration: '报名中',
  compute: '匹配计算',
  idle: '周期间隙',
};

function parseWeekKey(weekKey) {
  const s = String(weekKey || '').slice(0, 10);
  const [y, m, d] = s.split('-').map(Number);
  if (!y || !m || !d) return null;
  return { y, m: m - 1, d };
}

function chinaMs(y, m, d, hour, minute = 0) {
  return Date.UTC(y, m, d, hour, minute) - TZ_OFFSET_MS;
}

function addDays(y, m, d, days) {
  const t = new Date(Date.UTC(y, m, d + days));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth(), d: t.getUTCDate() };
}

function formatWeekKeyParts(y, m, d) {
  // 本模块内部月份为 0-based，输出时 +1
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * weekKey 归一化到「该期见面日（周五）」。
 *
 * 后端库表 week_key 与小程序都用周五锚点，但结果日是周二，
 * 因此周二与周五必须指向同一期，否则同一期会算出两套时段。
 */
function normalizeWeekKeyToFriday(weekKey) {
  const p = parseWeekKey(weekKey);
  if (!p) return String(weekKey || '').slice(0, 10);
  const wd = new Date(Date.UTC(p.y, p.m, p.d)).getUTCDay();
  if (wd === 5) return formatWeekKeyParts(p.y, p.m, p.d);
  // 周二 → 本周周五（+3）；周六/周日/周一 → 下一个周五
  const offset = (5 - wd + 7) % 7;
  const fri = addDays(p.y, p.m, p.d, offset);
  return formatWeekKeyParts(fri.y, fri.m, fri.d);
}

function getWeekSchedule(weekKey) {
  const normalizedKey = normalizeWeekKeyToFriday(weekKey);
  const p = parseWeekKey(normalizedKey);
  if (!p) return null;
  const { y, m, d } = p;
  // weekKey = 周五见面日
  const prevFriday = addDays(y, m, d, -7);
  const monday = addDays(y, m, d, -4);
  const tuesday = addDays(y, m, d, -3);
  const wednesday = addDays(y, m, d, -2);

  const resultsStart = chinaMs(tuesday.y, tuesday.m, tuesday.d, 9);
  const resultsEnd = chinaMs(wednesday.y, wednesday.m, wednesday.d, 9);
  const meetingStart = chinaMs(y, m, d, 18);
  const meetingEnd = chinaMs(y, m, d, 20);
  const regStart = chinaMs(prevFriday.y, prevFriday.m, prevFriday.d, 21);
  const regEnd = chinaMs(monday.y, monday.m, monday.d, 22);
  const computeStart = chinaMs(monday.y, monday.m, monday.d, 23);
  const computeEnd = chinaMs(tuesday.y, tuesday.m, tuesday.d, 8);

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
      label: '本地测试：时间限制已放宽（可随时报名 / 匹配 / 查看结果）',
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
    // 结果公布日至见面结束前均可查看配对信息
    canViewResults: t >= sch.resultsStart && t < sch.meetingEnd,
  };
}

function getConsentDeadlineMs(resultCreatedAt, weekKey) {
  if (TUESDAY_MATCH_TIME_LIMIT_RELAXED) return Number.POSITIVE_INFINITY;
  const sch = getWeekSchedule(weekKey);
  const created = new Date(resultCreatedAt).getTime();
  const limit24 = created + 24 * 60 * 60 * 1000;
  if (!sch) return limit24;
  // 同意截止不晚于结果处理窗结束（周三 9:00）
  return Math.min(limit24, sch.resultsEnd);
}

function isConsentPastDeadline(resultCreatedAt, weekKey, now = new Date()) {
  if (TUESDAY_MATCH_TIME_LIMIT_RELAXED) return false;
  if (!resultCreatedAt) return false;
  return now.getTime() >= getConsentDeadlineMs(resultCreatedAt, weekKey);
}

/**
 * 见面时段是否已结束。
 * 优先按本周日历窗（周五 20:00）；无 weekKey 时按到场计时起点 + 2 小时兜底。
 */
function isMeetingPeriodElapsed(meetingStartedAt, weekKey, now = new Date()) {
  if (TUESDAY_MATCH_TIME_LIMIT_RELAXED) return true;
  const sch = weekKey ? getWeekSchedule(weekKey) : null;
  if (sch) return now.getTime() >= sch.meetingEnd;
  if (!meetingStartedAt) return false;
  return now.getTime() >= new Date(meetingStartedAt).getTime() + MEETING_DURATION_MS;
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
  if (feedbackRow?.decision === 'accept' && feedbackRow.overall_score == null) {
    return { allowed: true, mode: 'feedback_only' };
  }
  let message = '本周已匹配，结果将于周二 9:00 公布，请届时查看';
  if (info.schedule && now.getTime() >= info.schedule.meetingEnd) {
    message = '本轮结果查看与处理已超时，当前不可操作';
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
  if (info.phase !== 'results') {
    return {
      allowed: false,
      error: info.phase === 'meeting'
        ? '见面时段已开始，意向确认已截止'
        : `当前不在结果处理时段（${formatScheduleHint(weekKey, now)}）`,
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
      mode: 'local_testing',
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
  // 见面结束后（周五 20:00）开放派对反馈
  if (now.getTime() < sch.meetingEnd) {
    return {
      allowed: false,
      opensAt: new Date(sch.meetingEnd).toISOString(),
      error: '派对反馈将在周五 20:00 后开放',
    };
  }
  return {
    allowed: true,
    opensAt: new Date(sch.meetingEnd).toISOString(),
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
  const results = {
    start: formatSchedulePoint(sch.resultsStart),
    end: formatSchedulePoint(sch.resultsEnd),
  };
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
  isMeetingPeriodElapsed,
  formatScheduleHint,
  canMemberViewMatchResult,
  canMemberSubmitConsent,
  canSubmitDateFeedback,
  buildSchedulePayload,
  formatSchedulePoint,
  normalizeWeekKeyToFriday,
  TUESDAY_MATCH_TIME_LIMIT_RELAXED,
  MEETING_DURATION_MS,
  PHASE_LABELS,
};
