/**
 * 周二匹配周期（北京时间 UTC+8）
 *
 * 以 weekKey（周二日期）为「结果发布日」：
 * - 上周三 9:00 – 本周一 23:00：报名
 * - 本周一 23:00 – 本周二 9:00：系统计算匹配
 * - 本周二 9:00 – 本周三 9:00：查看结果 + 24h 处理（超时自动拒绝并禁配）
 */
const TZ_OFFSET_MS = 8 * 60 * 60 * 1000;
const TUESDAY_MATCH_TIME_LIMIT_RELAXED = process.env.TUESDAY_MATCH_TEST_MODE === '1';

const PHASE_LABELS = {
  results: '查看结果 / 24h 处理',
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

function getWeekSchedule(weekKey) {
  const p = parseWeekKey(weekKey);
  if (!p) return null;
  const { y, m, d } = p;
  const prevTue = addDays(y, m, d, -7);
  const wedAfterPrev = addDays(prevTue.y, prevTue.m, prevTue.d, 1);
  const monBefore = addDays(y, m, d, -1);
  const wedAfter = addDays(y, m, d, 1);

  const resultsStart = chinaMs(y, m, d, 9);
  const resultsEnd = chinaMs(wedAfter.y, wedAfter.m, wedAfter.d, 9);
  const regStart = chinaMs(wedAfterPrev.y, wedAfterPrev.m, wedAfterPrev.d, 9);
  const regEnd = chinaMs(monBefore.y, monBefore.m, monBefore.d, 23);
  const computeStart = regEnd;
  const computeEnd = resultsStart;

  return {
    weekKey: String(weekKey).slice(0, 10),
    resultsStart,
    resultsEnd,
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
  else if (t >= sch.regStart && t < sch.regEnd) phase = 'registration';
  else if (t >= sch.computeStart && t < sch.computeEnd) phase = 'compute';

  if (TUESDAY_MATCH_TIME_LIMIT_RELAXED) {
    return {
      phase,
      label: '本地测试：时间限制已放宽',
      schedule: sch,
      canEnroll: phase === 'registration',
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
  if (info.schedule && now.getTime() >= info.schedule.resultsEnd) {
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
  const sch = getWeekSchedule(weekKey);
  if (!sch) {
    return {
      allowed: false,
      error: '当前不可提交约会反馈',
    };
  }
  if (now.getTime() < sch.resultsEnd) {
    return {
      allowed: false,
      opensAt: new Date(sch.resultsEnd).toISOString(),
      error: '约会反馈将在周三 9:00 后开放',
    };
  }
  return {
    allowed: true,
    opensAt: new Date(sch.resultsEnd).toISOString(),
  };
}

module.exports = {
  getWeekSchedule,
  getWeekPhase,
  getConsentDeadlineMs,
  isConsentPastDeadline,
  formatScheduleHint,
  canMemberViewMatchResult,
  canMemberSubmitConsent,
  canSubmitDateFeedback,
  TUESDAY_MATCH_TIME_LIMIT_RELAXED,
  PHASE_LABELS,
};
