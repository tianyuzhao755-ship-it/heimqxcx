const crypto = require('crypto');
const members = require('./members');
const assessment = require('./assessment');
const partnerMatching = require('./partner-matching');
const aiJudge = require('./partner-ai-judge');
const marriageMatchLogic = require('./marriage-match-logic');
const heartpickTags = require('./heartpick-tags');
const db = require('./db');
const memberPhotos = require('./member-photos');
const photoThumb = require('./photo-thumb');
const memberAccess = require('./member-access');
const memberMaterials = require('./member-materials');
const memberSystem = require('./member-system');
const employmentType = require('./employment-type');
const prefCompleteness = require('./partner-pref-completeness');
const ASSESSMENT_QUESTIONS = assessment.QUESTIONS || require('./assessment-questions');
const behaviorLoop = require('./member-ai-behavior-loop');
const growthSignals = require('./member-ai-match-signals');
const adminMatchLearning = require('./services/admin-match-learning-service');
const decisionReportService = require('./services/match-decision-report-service');
const copilotQueue = require('./services/match-copilot-queue');
const copilotAnalytics = require('./services/match-copilot-analytics');
const caseRetriever = require('./services/match-case-retriever');
const adminPermissions = require('./admin-permissions');
const matchPolicy = require('./match-policy');
const astrology = require('./astrology');

function adminUser(req) {
  return req?.auth?.adminUser || null;
}

async function requireMemberPerm(req, memberId, permKey) {
  const user = adminUser(req);
  if (!adminPermissions.hasPermission(user, permKey)) {
    return { error: '权限不足', code: 'FORBIDDEN' };
  }
  const member = await members.findMember(memberId);
  if (!member) return { error: '会员不存在' };
  if (!adminPermissions.canAccessMember(user, member)) {
    return { error: '无权访问该会员', code: 'FORBIDDEN' };
  }
  return { member };
}

function applyAdminMemberScope(req, filters = {}) {
  const user = adminUser(req);
  if (adminPermissions.memberScope(user) === adminPermissions.MEMBER_SCOPES.OWN) {
    const id = String(user?.adminId || '').trim();
    if (id && id !== 'legacy-pin') {
      return { ...filters, registeredByAdminId: id };
    }
  }
  return filters;
}

function filterMembersByAdminScope(req, list) {
  const user = adminUser(req);
  if (!user) return list;
  return list.filter((m) => adminPermissions.canAccessMember(user, m));
}

function sanitizeText(val, maxLen = 500) {
  if (val == null) return '';
  return String(val).trim().slice(0, maxLen);
}

function generateDateId() {
  const d = new Date();
  const ymd = [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('');
  return `D${ymd}${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

const getAge = partnerMatching.getAge;

const TIER_DATE_QUOTA = memberSystem.TIER_DATE_QUOTA;

/** datetime-local / naive strings → UTC ISO; naive values are China (Asia/Shanghai +08:00). */
function parseScheduledAt(input) {
  const s = String(input || '').trim();
  if (!s) return null;
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(s)) {
    const d = new Date(s);
    return isNaN(d.getTime()) ? null : d.toISOString();
  }
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (m) {
    const sec = m[6] || '00';
    const d = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${sec}+08:00`);
    return isNaN(d.getTime()) ? null : d.toISOString();
  }
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

function getDateQuotaTotal(member) {
  if (member?.meta?.dateQuotaTotal != null && member.meta.dateQuotaTotal !== '') {
    return Math.max(0, parseInt(member.meta.dateQuotaTotal, 10) || 0);
  }
  return TIER_DATE_QUOTA[member?.tier] ?? 1;
}

function getDateQuotaUsed(member) {
  return Math.max(0, parseInt(member?.meta?.dateQuotaUsed, 10) || 0);
}

function getDateQuotaRemaining(member) {
  return Math.max(0, getDateQuotaTotal(member) - getDateQuotaUsed(member));
}

function dateQuotaInfo(member) {
  const total = getDateQuotaTotal(member);
  const used = getDateQuotaUsed(member);
  return {
    dateQuotaTotal: total,
    dateQuotaUsed: used,
    dateQuotaRemaining: Math.max(0, total - used),
  };
}

async function adjustMemberDateQuota(memberId, delta, req = null) {
  const member = await members.findMember(memberId);
  if (!member) return { error: '会员不存在' };
  member.meta = member.meta || {};
  const used = getDateQuotaUsed(member);
  const next = Math.max(0, used + delta);
  member.meta.dateQuotaUsed = next;
  member.meta.updatedAt = new Date().toISOString();
  await db.upsertMember(member);
  return { ok: true, member: await enrichMemberWithAssets(req, member) };
}

function memberSummary(member) {
  const p = member.profile || {};
  return {
    memberId: member.memberId,
    name: p.name,
    gender: p.gender,
    city: p.city,
    age: getAge(member),
    tier: member.tier,
    expired: members.publicMember(member).expired,
    seekingType: member.match?.seekingType,
    ...dateQuotaInfo(member),
  };
}

async function getStats(req) {
  const user = adminUser(req);
  if (!adminPermissions.hasMemberManageTab(user, 'dashboard')) {
    return { error: '无权查看概览', code: 'FORBIDDEN' };
  }
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
  const weekStart = new Date(now);
  weekStart.setDate(weekStart.getDate() - 7);
  const weekEnd = new Date(now);
  weekEnd.setDate(weekEnd.getDate() + 7);

  const adminId = String(user?.adminId || '').trim();
  const scopedAdminId = (adminId && adminId !== 'legacy-pin') ? adminId : null;

  const [
    memberStats,
    tierRows,
    dateStats,
    pendingInterests,
    pendingSuggestions,
    myMemberStats,
  ] = await Promise.all([
    db.getMemberManageStats({ todayStart, weekStart: weekStart.toISOString() }),
    db.getMemberTierCounts(),
    db.getDateManageStats({ now: now.toISOString(), weekEnd: weekEnd.toISOString() }),
    db.countAssessmentMatchInterests({ status: 'pending' }),
    db.countAppSuggestions({ status: 'new' }),
    scopedAdminId
      ? db.getMemberManageStats({ todayStart, weekStart: weekStart.toISOString(), registeredByAdminId: scopedAdminId })
      : Promise.resolve(null),
  ]);

  const byTier = Object.fromEntries(memberSystem.MEMBER_TIERS.map((t) => [t, 0]));
  for (const row of tierRows) {
    const tierKey = memberSystem.normalizeTier(row.tier) || '体验会员';
    if (byTier[tierKey] != null) byTier[tierKey] += row.cnt;
    else byTier[tierKey] = row.cnt;
  }

  const totalMembers = memberStats.total;
  const assessed = memberStats.assessed;
  const assessmentRate = totalMembers
    ? Math.round((assessed / totalMembers) * 100)
    : 0;

  return {
    total: totalMembers,
    active: memberStats.active,
    expired: memberStats.expired,
    newToday: memberStats.new_today,
    newWeek: memberStats.new_week,
    myNewToday: myMemberStats?.new_today ?? null,
    myNewWeek: myMemberStats?.new_week ?? null,
    datesTotal: dateStats.total,
    datesUpcoming: dateStats.upcoming,
    datesUrgent: dateStats.urgent,
    datesPlanned: dateStats.planned,
    datesConfirmed: dateStats.confirmed,
    datesCompleted: dateStats.completed,
    expiringSoon: memberStats.expiring_soon,
    pendingInterests,
    pendingSuggestions,
    pendingProfileReviews: memberStats.pending_profile_reviews ?? 0,
    assessmentRate,
    assessedCount: assessed,
    byTier,
  };
}

/** Admin nav badge counts — interests since last visit, live date urgency, heartpick submissions. */
async function getNavBadges(opts = {}, req = null) {
  const heartpickHistory = require('./heartpick-history');
  const user = req ? adminUser(req) : null;
  const canInterests = !user || adminPermissions.canAccessNavPage(user, 'assessment-interests');
  const canDates = !user || adminPermissions.hasMemberManageTab(user, 'dates');
  const canHeartpick = !user || adminPermissions.canAccessNavPage(user, 'heartpick-live');
  const canHeartpickHistory = !user || adminPermissions.canAccessNavPage(user, 'heartpick-history');

  let interestsNew = 0;
  let interestsPending = 0;
  if (canInterests) {
    if (opts.sinceInterests) {
      interestsNew = await db.countAssessmentMatchInterests({
        status: 'pending',
        since: opts.sinceInterests,
      });
    }
    interestsPending = await db.countAssessmentMatchInterests({ status: 'pending' });
    if (!opts.sinceInterests) interestsNew = interestsPending;
  }

  let datesUrgent = 0;
  let datesUpcoming = 0;
  if (canDates) {
    const now = new Date();
    const weekEnd = new Date(now);
    weekEnd.setDate(weekEnd.getDate() + 7);
    const dateStats = await db.getDateManageStats({
      now: now.toISOString(),
      weekEnd: weekEnd.toISOString(),
    });
    datesUrgent = dateStats.urgent || 0;
    datesUpcoming = dateStats.upcoming || 0;
  }

  let heartpickNew = 0;
  let heartpickCount = 0;
  const heartpickEvent = opts.heartpickEvent ? String(opts.heartpickEvent).trim() : '';
  if (canHeartpick && heartpickEvent && await db.hasEventConfig(heartpickEvent)) {
    const subs = await db.listSubmissions(heartpickEvent);
    heartpickCount = subs.length;
    const seen = Math.max(0, parseInt(opts.heartpickSeenCount, 10) || 0);
    heartpickNew = Math.max(0, heartpickCount - seen);
  }

  const historyActivity = canHeartpickHistory
    ? await heartpickHistory.getHistoryActivitySince(opts.sinceHeartpickHistory || null)
    : { newSubmissions: 0, affectedEvents: 0 };

  return {
    interestsNew,
    interestsPending,
    datesUrgent,
    datesUpcoming,
    heartpickNew,
    heartpickCount,
    heartpickEvent: heartpickEvent || null,
    heartpickHistoryNew: historyActivity.newSubmissions,
    heartpickHistoryEvents: historyActivity.affectedEvents,
  };
}

function isDateActiveForSchedule(d) {
  return d.status !== 'cancelled' && d.status !== 'completed';
}

/** Default: upcoming active first (scheduled asc), then past/cancelled (scheduled desc). */
function compareDatesForList(a, b, sortMode = 'upcoming') {
  const ta = new Date(a.scheduledAt).getTime();
  const tb = new Date(b.scheduledAt).getTime();
  const ca = new Date(a.createdAt || 0).getTime();
  const cb = new Date(b.createdAt || 0).getTime();
  if (sortMode === 'scheduled_asc') return ta - tb || ca - cb;
  if (sortMode === 'scheduled_desc') return tb - ta || cb - ca;
  const now = Date.now();
  const ga = isDateActiveForSchedule(a) && ta >= now - 3600000 ? 0 : 1;
  const gb = isDateActiveForSchedule(b) && tb >= now - 3600000 ? 0 : 1;
  if (ga !== gb) return ga - gb;
  if (ga === 0) return ta - tb || ca - cb;
  return tb - ta || cb - ca;
}

async function filterAndEnrichDates(filters = {}) {
  let list = await db.listDatesRaw();
  if (filters.status) list = list.filter((d) => d.status === filters.status);
  if (filters.memberId) {
    list = list.filter(
      (d) => d.memberAId === filters.memberId || d.memberBId === filters.memberId
    );
  }
  if (filters.dateFrom) {
    const from = new Date(filters.dateFrom).getTime();
    if (!isNaN(from)) list = list.filter((d) => new Date(d.scheduledAt).getTime() >= from);
  }
  if (filters.dateTo) {
    const toEnd = new Date(filters.dateTo);
    if (!isNaN(toEnd.getTime())) {
      toEnd.setHours(23, 59, 59, 999);
      list = list.filter((d) => new Date(d.scheduledAt).getTime() <= toEnd.getTime());
    }
  }

  const sortMode = filters.sort || 'upcoming';
  const sorted = [...list].sort((a, b) => compareDatesForList(a, b, sortMode));

  const enriched = [];
  for (const d of sorted) {
    const item = await enrichDate(d);
    if (filters.q) {
      const q = String(filters.q).trim().toLowerCase();
      const hay = [
        item.memberA?.name, item.memberB?.name,
        item.memberA?.memberId, item.memberB?.memberId,
        item.dateId, item.location, item.notes,
      ].join(' ').toLowerCase();
      if (!hay.includes(q)) continue;
    }
    if (filters.city) {
      const c = String(filters.city).trim().toLowerCase();
      const cities = [
        item.memberA?.city, item.memberB?.city,
      ].map((x) => String(x || '').toLowerCase());
      if (!cities.some((x) => x.includes(c))) continue;
    }
    enriched.push(item);
  }
  return enriched;
}

async function listDates(filters = {}) {
  const all = await filterAndEnrichDates(filters);
  const page = Math.max(1, parseInt(filters.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(filters.pageSize, 10) || 20));
  const total = all.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const start = (page - 1) * pageSize;
  return {
    dates: all.slice(start, start + pageSize),
    total,
    page,
    pageSize,
    totalPages,
  };
}

async function listMemberDates(memberId, limit = 50) {
  const member = await members.findMember(memberId);
  if (!member) return { error: '会员不存在' };
  const lim = Math.min(100, Math.max(1, parseInt(limit, 10) || 50));
  const raw = await db.listDatesByMemberId(memberId, lim);
  const dates = await Promise.all(raw.map((d) => enrichDate(d)));
  return {
    ok: true,
    memberId,
    dates,
    total: dates.length,
  };
}

async function enrichDate(d) {
  const a = await members.findMember(d.memberAId);
  const b = await members.findMember(d.memberBId);
  const interviews = await db.listDateInterviews(d.dateId);
  return {
    ...d,
    memberA: a ? memberSummary(a) : { memberId: d.memberAId, name: '已删除' },
    memberB: b ? memberSummary(b) : { memberId: d.memberBId, name: '已删除' },
    interviews,
  };
}

function enrichDateSummary(d, membersMap) {
  const a = membersMap.get(d.memberAId);
  const b = membersMap.get(d.memberBId);
  return {
    ...d,
    memberA: a ? memberSummary(a) : { memberId: d.memberAId, name: '已删除' },
    memberB: b ? memberSummary(b) : { memberId: d.memberBId, name: '已删除' },
  };
}

async function listUpcomingDates(windowMinutes = 30, opts = {}) {
  const raw = await db.listUpcomingDates(windowMinutes);
  const limit = parseInt(opts.limit, 10);
  const sliced = Number.isFinite(limit) && limit > 0 ? raw.slice(0, limit) : raw;
  if (opts.lite) {
    const ids = new Set();
    for (const d of sliced) {
      ids.add(d.memberAId);
      ids.add(d.memberBId);
    }
    const membersMap = await members.findMembersByIds([...ids]);
    return sliced.map((d) => enrichDateSummary(d, membersMap));
  }
  const out = [];
  for (const d of sliced) {
    out.push(await enrichDate(d));
  }
  return out;
}

async function getMemberSummaryStats(req) {
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
  const weekStart = new Date(now);
  weekStart.setDate(weekStart.getDate() - 7);
  const adminId = String(adminUser(req)?.adminId || '').trim();
  const scopedAdminId = (adminId && adminId !== 'legacy-pin') ? adminId : null;
  const [memberStats, myMemberStats] = await Promise.all([
    db.getMemberManageStats({ todayStart, weekStart: weekStart.toISOString() }),
    scopedAdminId
      ? db.getMemberManageStats({ todayStart, weekStart: weekStart.toISOString(), registeredByAdminId: scopedAdminId })
      : Promise.resolve(null),
  ]);
  return {
    total: memberStats.total,
    active: memberStats.active,
    expired: memberStats.expired,
    newToday: memberStats.new_today,
    myNewToday: myMemberStats?.new_today ?? null,
  };
}

async function getDateStats() {
  const dates = await db.listDatesRaw();
  const now = Date.now();
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayEnd = new Date(todayStart);
  todayEnd.setHours(23, 59, 59, 999);
  const weekEnd = new Date(todayStart);
  weekEnd.setDate(weekEnd.getDate() + 7);
  weekEnd.setHours(23, 59, 59, 999);

  let today = 0;
  let week = 0;
  let pending = 0;
  let completed = 0;
  for (const d of dates) {
    const t = new Date(d.scheduledAt).getTime();
    if (d.status === 'completed') completed++;
    if (d.status !== 'cancelled' && d.status !== 'completed' && t >= now) pending++;
    if (t >= todayStart.getTime() && t <= todayEnd.getTime()) today++;
    if (t >= todayStart.getTime() && t <= weekEnd.getTime()) week++;
  }
  return { today, week, pending, completed, total: dates.length };
}

async function getDateDetail(dateId) {
  const d = await db.findDateById(dateId);
  if (!d) return { error: '派对记录不存在' };
  return { ok: true, date: await enrichDate(d) };
}

async function saveDateInterview(dateId, body) {
  const d = await db.findDateById(dateId);
  if (!d) return { error: '派对记录不存在' };
  const memberId = sanitizeText(body.memberId, 32);
  if (!memberId) return { error: '请指定会员' };
  if (memberId !== d.memberAId && memberId !== d.memberBId) {
    return { error: '该会员不在此次派对中' };
  }
  const rawInterviewedAt = body.interviewedAt ?? body.interviewed_at;
  let interviewedAt = new Date().toISOString();
  if (rawInterviewedAt) {
    const parsed = parseScheduledAt(rawInterviewedAt);
    if (!parsed) return { error: '采访时间格式无效' };
    interviewedAt = parsed;
  }
  const interview = await db.upsertDateInterview({
    dateId,
    memberId,
    interviewNotes: sanitizeText(body.interviewNotes ?? body.interview_notes, 4000),
    satisfaction: body.satisfaction,
    followUp: sanitizeText(body.followUp ?? body.follow_up, 2000),
    interviewedAt,
    interviewer: sanitizeText(body.interviewer, 64),
  });

  behaviorLoop.trackBehaviorAsync(memberId, 'date_feedback', {
    dateId,
    partnerId: memberId === d.memberAId ? d.memberBId : d.memberAId,
    satisfaction: body.satisfaction,
    interviewNotes: sanitizeText(body.interviewNotes ?? body.interview_notes, 500),
    followUp: sanitizeText(body.followUp ?? body.follow_up, 300),
    summary: `见面回访满意度 ${body.satisfaction ?? '—'}`,
  });

  if (body.satisfaction != null && body.satisfaction !== '') {
    const partnerId = memberId === d.memberAId ? d.memberBId : d.memberAId;
    setImmediate(async () => {
      try {
        const seeker = await members.findMember(d.memberAId);
        const candidate = await members.findMember(d.memberBId);
        if (!seeker || !candidate) return;
        const scored = scorePairRuleOnly(seeker, candidate);
        const sat = parseInt(body.satisfaction, 10);
        const outcome = Number.isFinite(sat) && sat >= 4 ? 'success'
          : Number.isFinite(sat) && sat >= 3 ? 'partial' : 'failed';
        await caseRetriever.ingestCase({
          seeker,
          candidate,
          scored,
          outcome,
          failReasons: outcome === 'failed' ? ['回访满意度偏低'] : [],
          successFactors: outcome === 'success' ? ['回访满意度较高'] : [],
          source: 'date_interview',
        });
      } catch (err) {
        console.warn('[copilot] date interview case ingest failed:', err.message);
      }
    });
  }

  return { ok: true, interview, date: await enrichDate(d) };
}

async function saveDateInterviews(dateId, body) {
  const items = Array.isArray(body.interviews) ? body.interviews : [body];
  const saved = [];
  for (const item of items) {
    const result = await saveDateInterview(dateId, item);
    if (result.error) return result;
    saved.push(result.interview);
  }
  const detail = await getDateDetail(dateId);
  return { ok: true, interviews: saved, date: detail.date };
}

async function createDate(body) {
  const memberAId = sanitizeText(body.memberAId, 32);
  const memberBId = sanitizeText(body.memberBId, 32);
  const scheduledAt = body.scheduledAt;
  if (!memberAId || !memberBId) return { error: '请选择双方会员' };
  if (memberAId === memberBId) return { error: '不能选择同一位会员' };
  if (!scheduledAt) return { error: '请填写派对时间' };

  const scheduledIso = parseScheduledAt(scheduledAt);
  if (!scheduledIso) return { error: '派对时间格式无效' };

  const a = await members.findMember(memberAId);
  const b = await members.findMember(memberBId);
  if (!a || !b) return { error: '会员不存在' };
  if (a.profile?.gender === b.profile?.gender) return { error: '派对双方需为异性' };

  if (getDateQuotaRemaining(a) <= 0) {
    return { error: `${a.profile?.name || memberAId} 派对次数已用完（${getDateQuotaUsed(a)}/${getDateQuotaTotal(a)}）` };
  }
  if (getDateQuotaRemaining(b) <= 0) {
    return { error: `${b.profile?.name || memberBId} 派对次数已用完（${getDateQuotaUsed(b)}/${getDateQuotaTotal(b)}）` };
  }

  const date = {
    dateId: generateDateId(),
    memberAId,
    memberBId,
    scheduledAt: scheduledIso,
    location: sanitizeText(body.location, 128),
    status: 'planned',
    notes: sanitizeText(body.notes, 500),
    createdBy: sanitizeText(body.createdBy, 64),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  await db.upsertDate(date);
  await adjustMemberDateQuota(memberAId, 1);
  await adjustMemberDateQuota(memberBId, 1);
  return { ok: true, date: await enrichDate(date) };
}

async function updateDate(dateId, body) {
  const list = await db.listDatesRaw();
  const idx = list.findIndex((d) => d.dateId === dateId);
  if (idx < 0) return { error: '派对记录不存在' };

  const prev = list[idx];
  const d = { ...prev };
  if (body.scheduledAt) {
    const iso = parseScheduledAt(body.scheduledAt);
    if (!iso) return { error: '派对时间格式无效' };
    d.scheduledAt = iso;
  }
  if (body.location != null) d.location = sanitizeText(body.location, 128);
  if (body.notes != null) d.notes = sanitizeText(body.notes, 500);
  if (body.status) {
    const allowed = ['planned', 'confirmed', 'completed', 'cancelled'];
    if (allowed.includes(body.status)) d.status = body.status;
  }
  d.updatedAt = new Date().toISOString();
  await db.upsertDate(d);

  const wasActive = prev.status !== 'cancelled';
  const nowCancelled = d.status === 'cancelled';
  if (wasActive && nowCancelled) {
    await adjustMemberDateQuota(d.memberAId, -1);
    await adjustMemberDateQuota(d.memberBId, -1);
  }

  return { ok: true, date: await enrichDate(d) };
}

async function deleteDate(dateId) {
  const d = await db.findDateById(dateId);
  if (!d) return { error: '派对记录不存在' };
  const ok = await db.deleteDateById(dateId);
  if (!ok) return { error: '派对记录不存在' };
  if (d.status !== 'cancelled') {
    await adjustMemberDateQuota(d.memberAId, -1);
    await adjustMemberDateQuota(d.memberBId, -1);
  }
  return { ok: true, dateId };
}

function servicePrioritySortKey(member) {
  try {
    const svc = require('./member-service-priority');
    return svc.servicePriorityTotalScore(member);
  } catch (_) {
    const sp = member?.meta?.servicePriority;
    if (sp?.status === 'success' && Number.isFinite(sp.totalScore)) return sp.totalScore;
    return 0;
  }
}

function appearanceSortKey(member, appearanceScoreMap) {
  if (appearanceScoreMap && member?.memberId) {
    const mapped = appearanceScoreMap.get(member.memberId);
    if (Number.isFinite(mapped) && mapped > 0) return mapped;
  }
  const score = Number(member?.photoReview?.appearanceScore ?? member?.beautyAnalysis?.beautyScore);
  return Number.isFinite(score) && score > 0 ? score : 0;
}

function memberStatusSortKey(member) {
  return members.isExpired(member.expiresAt) ? 0 : 1;
}

function compareNullableNumber(a, b, ascending) {
  const na = a == null || Number.isNaN(a) ? null : Number(a);
  const nb = b == null || Number.isNaN(b) ? null : Number(b);
  if (na == null && nb == null) return 0;
  if (na == null) return 1;
  if (nb == null) return -1;
  return ascending ? na - nb : nb - na;
}

function profileCompleteness(member) {
  const p = member.profile || {};
  const v = member.values || {};
  const match = member.match || {};
  const checks = [
    p.name, p.phone, p.gender, p.birthYear, p.city, p.wechat,
    p.height, p.education, p.occupation, p.income, p.marital,
    p.workPace, p.careerLovePriority, p.nearTermFocus,
    p.children, p.housing, p.car, p.smoking, p.drinking, p.mbti, p.appearanceType,
    (v.personalityTags || []).length, v.personalityDesc, v.feelsLovedDesc, v.feelsInsecureDesc, v.hobbies,
    v.loveExperience, v.sincerityStyle, v.relationshipInsight, v.idealRelationship,
    v.loveLanguage, v.conflictStyle, v.communicationPace, v.familyBoundary, v.moneyStyle,
    match.seekingType, match.acceptLongDistance, match.marriagePlan, match.wantChildren,
    match.partnerPrefs?.ageMin, match.partnerPrefs?.ageMax,
    match.partnerPrefs?.heightMin, match.partnerPrefs?.heightMax,
    // 最低学历 / 期望收入：表单空值或「不限」表示无硬性要求，算已填
    prefCompleteness.isOpenOrBlankPartnerPrefFilled(match.partnerPrefs?.educationMin),
    prefCompleteness.isOpenOrBlankPartnerPrefFilled(match.partnerPrefs?.incomeMin),
    prefCompleteness.isCityPrefFilled(match.partnerPrefs),
    prefCompleteness.isPreferredCitiesFilled(match.partnerPrefs),
    match.partnerPrefs?.acceptMarital, match.partnerPrefs?.acceptPartnerChildren,
    match.partnerPrefs?.smokingTolerance, match.partnerPrefs?.drinkingTolerance,
    match.partnerPrefs?.housingPref, match.partnerPrefs?.carPref,
    prefCompleteness.isOccupationPrefFilled(match.partnerPrefs),
    (match.partnerPrefs?.personalityPrefs || []).length,
    (match.partnerPrefs?.niceToHave || []).length,
    prefCompleteness.isAppearanceTypePrefFilled(match.partnerPrefs),
  ];
  const filled = checks.filter((x) => {
    if (typeof x === 'boolean') return x;
    return x && (Array.isArray(x) ? x.length : String(x).trim());
  }).length;
  return Math.round((filled / checks.length) * 100);
}

async function enrichMemberWithAssets(req, member) {
  if (!req || !member) return enrichMember(member, { listView: false });
  const [enriched] = await enrichMemberPage(req, [member], null, { listView: false, includeMaterials: true });
  return enriched;
}

function enrichMember(member, opts = {}) {
  const listView = !!opts.listView;
  const pub = members.publicMember(member, { admin: true, listView });
  pub.age = getAge(member);
  pub.completeness = profileCompleteness(member);
  pub.profileTips = listView ? [] : buildMemberProfileTips(member);
  pub.listLite = listView;
  pub.meta = {
    ...pub.meta,
    followLogs: listView ? [] : (member.meta?.followLogs || []),
    followAiSuggestions: listView ? [] : (member.meta?.followAiSuggestions || []),
    hidden: !!member.meta?.hidden,
    lastFollowAt: member.meta?.lastFollowAt || null,
    verifyCount: Math.max(0, parseInt(member.meta?.verifyCount, 10) || 0),
    lastVerifiedAt: member.meta?.lastVerifiedAt || null,
    dateQuotaTotal: getDateQuotaTotal(member),
    dateQuotaUsed: getDateQuotaUsed(member),
  };
  Object.assign(pub, dateQuotaInfo(member));
  pub.planType = member.meta?.planType || '';
  try {
    const memberSvcPriority = require('./member-service-priority');
    const cached = memberSvcPriority.readServicePriority(member);
    if (listView && cached?.status === 'success') {
      pub.meta.servicePriority = cached;
    } else {
      pub.meta.servicePriority = memberSvcPriority.computeServicePriority(member);
    }
  } catch (_) {}
  return pub;
}

function attachAvatar(member, photoRow, maxAppearanceScore, req) {
  const maxScore = Math.max(0, parseInt(maxAppearanceScore, 10) || 0);
  if (!photoRow) {
    member.avatar = null;
    member.photoReview = {
      hasPhoto: false,
      faceVerified: false,
      verifyScore: 0,
      appearanceScore: maxScore,
      uploadSource: '',
    };
    return member;
  }
  const { photo_id: photoId, member_id: memberId } = photoRow;
  const signedAccess = memberAccess.shouldSignPhotoUrls(req);
  member.avatar = {
    photoId,
    url: memberPhotos.buildFileUrl(req, memberId, photoId, { signedAccess, photoRow }),
    thumbUrl: memberPhotos.buildFileUrl(req, memberId, photoId, {
      signedAccess,
      width: photoThumb.THUMB_DEFAULT_WIDTH,
      photoRow,
    }),
  };
  const rowScore = parseInt(photoRow.appearance_score, 10) || 0;
  member.photoReview = {
    hasPhoto: true,
    photoId,
    faceVerified: !!photoRow.face_verified,
    verifyScore: photoRow.verify_score || 0,
    appearanceScore: Math.max(maxScore, rowScore),
    uploadSource: memberPhotos.inferUploadSource(photoRow),
  };
  return member;
}

function attachBeautyAnalysis(member, beautyRow, summaryRow) {
  if (!member) return member;

  if (summaryRow) {
    const perPhoto = typeof summaryRow.per_photo_scores === 'string'
      ? JSON.parse(summaryRow.per_photo_scores)
      : (summaryRow.per_photo_scores || []);
    member.beautyAnalysis = {
      beautyScore: Number(summaryRow.final_beauty_score) || 0,
      beautyConfidence: Number(summaryRow.beauty_confidence) || 0,
      finalBeautyScore: Number(summaryRow.final_beauty_score) || 0,
      photoCount: summaryRow.photo_count || 0,
      aggregateMethod: summaryRow.aggregate_method || 'trimmed_mean',
      perPhotoScores: perPhoto,
      analysisVersion: summaryRow.analysis_version,
      updatedAt: summaryRow.updated_at?.toISOString?.() || summaryRow.updated_at,
      source: 'member_summary',
    };
  } else if (beautyRow) {
    const details = typeof beautyRow.details === 'string'
      ? JSON.parse(beautyRow.details)
      : (beautyRow.details || {});
    member.beautyAnalysis = {
      beautyScore: Number(beautyRow.beauty_score) || 0,
      beautyConfidence: Number(beautyRow.beauty_confidence) || 0,
      photoQualityScore: Number(beautyRow.photo_quality_score) || 0,
      styleScore: Number(beautyRow.style_score) || 0,
      facialScore: Number(beautyRow.facial_score) || 0,
      details,
      provider: beautyRow.provider || 'beauty-engine-v2',
      analysisVersion: beautyRow.analysis_version,
      analyzedAt: beautyRow.analyzed_at?.toISOString?.() || beautyRow.analyzed_at,
      photoId: beautyRow.photo_id,
      source: 'single_photo',
    };
  }

  if (member.photoReview && member.beautyAnalysis) {
    member.photoReview.beautyScore = member.beautyAnalysis.finalBeautyScore
      || member.beautyAnalysis.beautyScore;
    member.photoReview.beautyConfidence = member.beautyAnalysis.beautyConfidence;
    member.photoReview.beautyDetails = member.beautyAnalysis.details;
  }
  return member;
}

function attachMaterials(member, materialRows) {
  member.materials = memberMaterials.summaryFromRows(materialRows);
  return member;
}

function memberMaterialsCount(memberId, materialsMap) {
  const row = materialsMap?.get(memberId);
  if (!row) return 0;
  return (row.id_card ? 1 : 0) + (row.education ? 1 : 0) + (row.social_security ? 1 : 0);
}

function memberHasMaterialKind(memberId, kind, materialsMap) {
  const row = materialsMap?.get(memberId);
  if (!row) return false;
  return !!row[kind];
}

function buildMaterialsSummaryMap(rows) {
  const map = new Map();
  for (const row of rows || []) {
    const id = row.member_id;
    if (!map.has(id)) map.set(id, { id_card: false, education: false, social_security: false });
    const entry = map.get(id);
    if (row.kind === 'id_card') entry.id_card = true;
    if (row.kind === 'education') entry.education = true;
    if (row.kind === 'social_security') entry.social_security = true;
  }
  return map;
}

function parseFilterList(raw) {
  if (raw == null || raw === '') return [];
  if (Array.isArray(raw)) {
    return raw.map((s) => String(s).trim()).filter(Boolean);
  }
  return String(raw).split(',').map((s) => s.trim()).filter(Boolean);
}

function matchesFilterOneOf(actual, filterRaw, normalize) {
  const selected = parseFilterList(filterRaw);
  if (!selected.length) return true;
  const val = normalize ? normalize(actual) : String(actual ?? '').trim();
  return selected.some((s) => s === val);
}

function memberRegisteredByAdminId(meta) {
  return String(meta?.registeredByAdminId || '').trim();
}

function applyMemberChipFilter(list, chip) {
  switch (chip) {
    case 'active':
      return list.filter((m) => !members.publicMember(m).expired);
    case 'pending':
      return list.filter((m) => (m.meta?.followStatus || '新登记') === '新登记');
    case 'incomplete':
      return list.filter((m) => profileCompleteness(m) < 60);
    case 'expiring':
      return list.filter((m) => {
        const pub = members.publicMember(m);
        return !pub.expired && pub.daysLeft <= 7;
      });
    case 'today': {
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);
      return list.filter((m) => new Date(m.registeredAt).getTime() >= todayStart.getTime());
    }
    case 'tier-vip':
      return list.filter((m) => memberSystem.normalizeTier(m.tier) === 'VIP会员');
    case 'tier-trial':
      return list.filter((m) => memberSystem.normalizeTier(m.tier) === '体验会员');
    default:
      return list;
  }
}

function applyMemberFilters(list, filters = {}, ctx = {}) {
  let out = [...list];
  const viewArchived = filters.archived === 'true' || filters.archived === true || filters.archived === '1';
  if (viewArchived) {
    out = out.filter((m) => members.isMemberArchived(m));
  } else {
    out = out.filter((m) => !members.isMemberArchived(m));
  }
  const q = String(filters.q || '').trim().toLowerCase();
  if (filters.status === 'active') out = out.filter((m) => !members.publicMember(m).expired);
  if (filters.status === 'expired') out = out.filter((m) => members.publicMember(m).expired);
  if (filters.gender) {
    out = out.filter((m) => matchesFilterOneOf(m.profile?.gender, filters.gender));
  }
  if (filters.follow) {
    out = out.filter((m) => matchesFilterOneOf(m.meta?.followStatus || '新登记', filters.follow));
  }
    if (filters.city) {
    const c = String(filters.city).trim().toLowerCase();
    out = out.filter((m) => (m.profile?.city || '').toLowerCase().includes(c));
  }
  if (filters.hometown) {
    const h = String(filters.hometown).trim().toLowerCase();
    out = out.filter((m) => (m.profile?.hometown || '').toLowerCase().includes(h));
  }
  if (filters.occupation) {
    const o = String(filters.occupation).trim().toLowerCase();
    out = out.filter((m) => (m.profile?.occupation || '').toLowerCase().includes(o));
  }
  if (filters.address) {
    const a = String(filters.address).trim().toLowerCase();
    out = out.filter((m) => (m.profile?.address || '').toLowerCase().includes(a));
  }
  if (filters.phone) {
    const ph = String(filters.phone).trim().toLowerCase();
    out = out.filter((m) => (m.profile?.phone || '').toLowerCase().includes(ph));
  }
  if (filters.wechat) {
    const w = String(filters.wechat).trim().toLowerCase();
    out = out.filter((m) => (m.profile?.wechat || '').toLowerCase().includes(w));
  }
  if (filters.mbti) {
    const raw = String(filters.mbti).trim().toUpperCase();
    const parts = parseFilterList(filters.mbti).map((s) => s.toUpperCase());
    if (parts.length > 1) {
      out = out.filter((m) => parts.includes(String(m.profile?.mbti || '').trim().toUpperCase()));
    } else {
      out = out.filter((m) => String(m.profile?.mbti || '').trim().toUpperCase().includes(raw));
    }
  }
  if (filters.housing) {
    out = out.filter((m) => matchesFilterOneOf(m.profile?.housing, filters.housing));
  }
  if (filters.education) {
    out = out.filter((m) => matchesFilterOneOf(m.profile?.education, filters.education));
  }
  if (filters.income) {
    out = out.filter((m) => matchesFilterOneOf(m.profile?.income, filters.income));
  }
  if (filters.marital) {
    out = out.filter((m) => matchesFilterOneOf(m.profile?.marital, filters.marital));
  }
  if (filters.children) {
    out = out.filter((m) => matchesFilterOneOf(m.profile?.children, filters.children));
  }
  if (filters.appearanceType) {
    out = out.filter((m) => matchesFilterOneOf(m.profile?.appearanceType, filters.appearanceType));
  }
  if (filters.appearanceScoreMin != null || filters.appearanceScoreMax != null) {
    const min = parseInt(filters.appearanceScoreMin, 10);
    const max = parseInt(filters.appearanceScoreMax, 10);
    const scoreMap = filters.appearanceScoreMap;
    if (scoreMap instanceof Map) {
      out = out.filter((m) => {
        const score = scoreMap.get(m.memberId) || 0;
        if (!isNaN(min) && score < min) return false;
        if (!isNaN(max) && score > max) return false;
        return true;
      });
    }
  }
  if (filters.source) {
    out = out.filter((m) => matchesFilterOneOf(m.meta?.source, filters.source));
  }
  if (filters.registeredByAdminId) {
    const targetId = String(filters.registeredByAdminId).trim();
    if (!targetId) {
      out = [];
    } else {
      out = out.filter((m) => memberRegisteredByAdminId(m.meta) === targetId);
    }
  }
  if (filters.tier) {
    out = out.filter((m) => matchesFilterOneOf(
      m.tier,
      filters.tier,
      (v) => memberSystem.normalizeTier(v) || String(v || '').trim()
    ));
  }
  if (filters.planType) {
    const plan = memberSystem.normalizePlanType(filters.planType) || filters.planType;
    out = out.filter((m) => (memberSystem.normalizePlanType(m.meta?.planType) || m.meta?.planType) === plan);
  }
  if (filters.seeking) {
    out = out.filter((m) => matchesFilterOneOf(m.match?.seekingType, filters.seeking));
  }
  if (filters.loveExperience) {
    out = out.filter((m) => matchesFilterOneOf(m.values?.loveExperience, filters.loveExperience));
  }
  if (filters.sincerityStyle) {
    out = out.filter((m) => matchesFilterOneOf(m.values?.sincerityStyle, filters.sincerityStyle));
  }
  if (filters.workPace) {
    out = out.filter((m) => matchesFilterOneOf(m.profile?.workPace, filters.workPace));
  }
  if (filters.careerLovePriority) {
    out = out.filter((m) => matchesFilterOneOf(m.profile?.careerLovePriority, filters.careerLovePriority));
  }
  if (filters.nearTermFocus) {
    out = out.filter((m) => matchesFilterOneOf(m.profile?.nearTermFocus, filters.nearTermFocus));
  }
  const ageMin = parseInt(filters.ageMin, 10);
  const ageMax = parseInt(filters.ageMax, 10);
  if (!isNaN(ageMin)) out = out.filter((m) => { const a = getAge(m); return a != null && a >= ageMin; });
  if (!isNaN(ageMax)) out = out.filter((m) => { const a = getAge(m); return a != null && a <= ageMax; });
  const heightMin = parseInt(filters.heightMin, 10);
  const heightMax = parseInt(filters.heightMax, 10);
  if (!isNaN(heightMin)) out = out.filter((m) => { const h = parseInt(m.profile?.height, 10); return Number.isFinite(h) && h >= heightMin; });
  if (!isNaN(heightMax)) out = out.filter((m) => { const h = parseInt(m.profile?.height, 10); return Number.isFinite(h) && h <= heightMax; });
  const registeredFrom = String(filters.registeredFrom || '').trim();
  const registeredTo = String(filters.registeredTo || '').trim();
  if (registeredFrom) {
    const start = new Date(`${registeredFrom}T00:00:00`).getTime();
    if (!Number.isNaN(start)) {
      out = out.filter((m) => m.registeredAt && new Date(m.registeredAt).getTime() >= start);
    }
  }
  if (registeredTo) {
    const end = new Date(`${registeredTo}T23:59:59.999`).getTime();
    if (!Number.isNaN(end)) {
      out = out.filter((m) => m.registeredAt && new Date(m.registeredAt).getTime() <= end);
    }
  }
  const expiresFrom = String(filters.expiresFrom || '').trim();
  const expiresTo = String(filters.expiresTo || '').trim();
  if (expiresFrom) {
    const start = new Date(`${expiresFrom}T00:00:00`).getTime();
    if (!Number.isNaN(start)) {
      out = out.filter((m) => m.expiresAt && new Date(m.expiresAt).getTime() >= start);
    }
  }
  if (expiresTo) {
    const end = new Date(`${expiresTo}T23:59:59.999`).getTime();
    if (!Number.isNaN(end)) {
      out = out.filter((m) => m.expiresAt && new Date(m.expiresAt).getTime() <= end);
    }
  }
  if (filters.complete === '80') out = out.filter((m) => profileCompleteness(m) >= 80);
  if (filters.complete === '60') out = out.filter((m) => profileCompleteness(m) >= 60);
  if (filters.complete === 'low') out = out.filter((m) => profileCompleteness(m) < 60);
  const chipList = parseFilterList(filters.chips || filters.chip);
  if (chipList.length) {
    chipList.forEach((chip) => {
      if (chip && chip !== 'noAssessment' && chip !== 'all') {
        out = applyMemberChipFilter(out, chip);
      }
    });
  }
  const assessedFilter = filters.assessed;
  const wantsUnassessed = chipList.includes('noAssessment')
    || filters.chip === 'noAssessment'
    || assessedFilter === 'false'
    || assessedFilter === '0'
    || assessedFilter === false;
  const wantsAssessed = assessedFilter === 'true'
    || assessedFilter === '1'
    || assessedFilter === true;
  if (wantsUnassessed) {
    out = out.filter((m) => !(m.assessment?.completedAt || m.assessment?.dimensions));
  } else if (wantsAssessed) {
    out = out.filter((m) => !!(m.assessment?.completedAt || m.assessment?.dimensions));
  }
  const materialsMap = ctx.materialsMap;
  if (filters.profileReview) {
    const wants = parseFilterList(filters.profileReview);
    if (wants.length) {
      out = out.filter((m) => wants.includes(
        members.normalizeProfileReviewStatus(m.meta?.profileReviewStatus)
      ));
    }
  }
  if (filters.materials && materialsMap) {
    const parts = parseFilterList(filters.materials);
    const kinds = parts.filter((p) => ['id_card', 'education', 'social_security'].includes(p));
    if (parts.includes('none')) {
      out = out.filter((m) => memberMaterialsCount(m.memberId, materialsMap) === 0);
    } else if (parts.includes('any')) {
      out = out.filter((m) => memberMaterialsCount(m.memberId, materialsMap) > 0);
    } else if (kinds.length) {
      out = out.filter((m) => kinds.some((kind) => memberHasMaterialKind(m.memberId, kind, materialsMap)));
    }
  }
  if (q) {
    out = out.filter((m) => {
      const p = m.profile || {};
      const match = m.match || {};
      const hay = [
        p.name, p.phone, p.wechat, m.memberId, p.city, p.hometown,
        p.occupation, p.industry, p.education, p.school,
        p.income, p.marital, p.children, p.appearanceType,
        p.workPace, p.careerLovePriority, p.nearTermFocus,
        match.seekingType, m.meta?.adminNotes,
        (m.values?.personalityTags || []).join(''),
        m.values?.hobbies,
        m.values?.loveExperience,
        m.values?.sincerityStyle,
      ].join(' ').toLowerCase();
      return hay.includes(q);
    });
  }
  const sort = filters.sort || 'newest';
  const appearanceScoreMap = filters.appearanceScoreMap;
  out.sort((a, b) => {
    if (sort === 'oldest') return new Date(a.registeredAt) - new Date(b.registeredAt);
    if (sort === 'follow') return new Date(b.meta?.lastFollowAt || 0) - new Date(a.meta?.lastFollowAt || 0);
    if (sort === 'follow_asc') return new Date(a.meta?.lastFollowAt || 0) - new Date(b.meta?.lastFollowAt || 0);
    if (sort === 'expire') return new Date(a.expiresAt) - new Date(b.expiresAt);
    if (sort === 'expire_desc') return new Date(b.expiresAt) - new Date(a.expiresAt);
    if (sort === 'complete') return profileCompleteness(b) - profileCompleteness(a);
    if (sort === 'complete_asc') return profileCompleteness(a) - profileCompleteness(b);
    if (sort === 'name') return (a.profile?.name || '').localeCompare(b.profile?.name || '', 'zh');
    if (sort === 'name_desc') return (b.profile?.name || '').localeCompare(a.profile?.name || '', 'zh');
    if (sort === 'age') return compareNullableNumber(getAge(a), getAge(b), false);
    if (sort === 'age_asc') return compareNullableNumber(getAge(a), getAge(b), true);
    if (sort === 'city') return (a.profile?.city || '').localeCompare(b.profile?.city || '', 'zh');
    if (sort === 'city_desc') return (b.profile?.city || '').localeCompare(a.profile?.city || '', 'zh');
    if (sort === 'servicePriority') {
      return servicePrioritySortKey(b) - servicePrioritySortKey(a);
    }
    if (sort === 'servicePriority_asc') {
      return servicePrioritySortKey(a) - servicePrioritySortKey(b);
    }
    if (sort === 'appearance') {
      return appearanceSortKey(b, appearanceScoreMap) - appearanceSortKey(a, appearanceScoreMap);
    }
    if (sort === 'appearance_asc') {
      return appearanceSortKey(a, appearanceScoreMap) - appearanceSortKey(b, appearanceScoreMap);
    }
    if (sort === 'phone') return (a.profile?.phone || '').localeCompare(b.profile?.phone || '', 'zh');
    if (sort === 'phone_desc') return (b.profile?.phone || '').localeCompare(a.profile?.phone || '', 'zh');
    if (sort === 'wechat') return (a.profile?.wechat || '').localeCompare(b.profile?.wechat || '', 'zh');
    if (sort === 'wechat_desc') return (b.profile?.wechat || '').localeCompare(a.profile?.wechat || '', 'zh');
    if (sort === 'education') return (a.profile?.education || '').localeCompare(b.profile?.education || '', 'zh');
    if (sort === 'education_desc') return (b.profile?.education || '').localeCompare(a.profile?.education || '', 'zh');
    if (sort === 'occupation') return (a.profile?.occupation || '').localeCompare(b.profile?.occupation || '', 'zh');
    if (sort === 'occupation_desc') return (b.profile?.occupation || '').localeCompare(a.profile?.occupation || '', 'zh');
    if (sort === 'income') return (a.profile?.income || '').localeCompare(b.profile?.income || '', 'zh');
    if (sort === 'income_desc') return (b.profile?.income || '').localeCompare(a.profile?.income || '', 'zh');
    if (sort === 'mbti') return (a.profile?.mbti || '').localeCompare(b.profile?.mbti || '', 'zh');
    if (sort === 'mbti_desc') return (b.profile?.mbti || '').localeCompare(a.profile?.mbti || '', 'zh');
    if (sort === 'marital') return (a.profile?.marital || '').localeCompare(b.profile?.marital || '', 'zh');
    if (sort === 'marital_desc') return (b.profile?.marital || '').localeCompare(a.profile?.marital || '', 'zh');
    if (sort === 'hometown') return (a.profile?.hometown || '').localeCompare(b.profile?.hometown || '', 'zh');
    if (sort === 'hometown_desc') return (b.profile?.hometown || '').localeCompare(a.profile?.hometown || '', 'zh');
    if (sort === 'address') return (a.profile?.address || '').localeCompare(b.profile?.address || '', 'zh');
    if (sort === 'address_desc') return (b.profile?.address || '').localeCompare(a.profile?.address || '', 'zh');
    if (sort === 'height') {
      return (parseInt(b.profile?.height, 10) || 0) - (parseInt(a.profile?.height, 10) || 0);
    }
    if (sort === 'height_asc') {
      return (parseInt(a.profile?.height, 10) || 0) - (parseInt(b.profile?.height, 10) || 0);
    }
    if (sort === 'seeking') return (a.match?.seekingType || '').localeCompare(b.match?.seekingType || '', 'zh');
    if (sort === 'seeking_desc') return (b.match?.seekingType || '').localeCompare(a.match?.seekingType || '', 'zh');
    if (sort === 'loveExperience') return (a.values?.loveExperience || '').localeCompare(b.values?.loveExperience || '', 'zh');
    if (sort === 'loveExperience_desc') return (b.values?.loveExperience || '').localeCompare(a.values?.loveExperience || '', 'zh');
    if (sort === 'sincerityStyle') return (a.values?.sincerityStyle || '').localeCompare(b.values?.sincerityStyle || '', 'zh');
    if (sort === 'sincerityStyle_desc') return (b.values?.sincerityStyle || '').localeCompare(a.values?.sincerityStyle || '', 'zh');
    if (sort === 'workPace') return (a.profile?.workPace || '').localeCompare(b.profile?.workPace || '', 'zh');
    if (sort === 'workPace_desc') return (b.profile?.workPace || '').localeCompare(a.profile?.workPace || '', 'zh');
    if (sort === 'careerLovePriority') return (a.profile?.careerLovePriority || '').localeCompare(b.profile?.careerLovePriority || '', 'zh');
    if (sort === 'careerLovePriority_desc') return (b.profile?.careerLovePriority || '').localeCompare(a.profile?.careerLovePriority || '', 'zh');
    if (sort === 'nearTermFocus') return (a.profile?.nearTermFocus || '').localeCompare(b.profile?.nearTermFocus || '', 'zh');
    if (sort === 'nearTermFocus_desc') return (b.profile?.nearTermFocus || '').localeCompare(a.profile?.nearTermFocus || '', 'zh');
    if (sort === 'source') return (a.meta?.source || '').localeCompare(b.meta?.source || '', 'zh');
    if (sort === 'source_desc') return (b.meta?.source || '').localeCompare(a.meta?.source || '', 'zh');
    if (sort === 'tier') return (a.tier || '').localeCompare(b.tier || '', 'zh');
    if (sort === 'tier_desc') return (b.tier || '').localeCompare(a.tier || '', 'zh');
    if (sort === 'status') return memberStatusSortKey(b) - memberStatusSortKey(a);
    if (sort === 'status_desc') return memberStatusSortKey(a) - memberStatusSortKey(b);
    if (sort === 'profileReview') {
      return members.normalizeProfileReviewStatus(a.meta?.profileReviewStatus)
        .localeCompare(members.normalizeProfileReviewStatus(b.meta?.profileReviewStatus), 'zh');
    }
    if (sort === 'profileReview_desc') {
      return members.normalizeProfileReviewStatus(b.meta?.profileReviewStatus)
        .localeCompare(members.normalizeProfileReviewStatus(a.meta?.profileReviewStatus), 'zh');
    }
    if (sort === 'assessment') {
      return new Date(b.assessment?.completedAt || 0) - new Date(a.assessment?.completedAt || 0);
    }
    if (sort === 'assessment_asc') {
      return new Date(a.assessment?.completedAt || 0) - new Date(b.assessment?.completedAt || 0);
    }
    return new Date(b.registeredAt) - new Date(a.registeredAt);
  });
  return out;
}

function hasMemberListFilters(filters = {}) {
  const ignore = new Set(['page', 'pageSize', 'sort']);
  for (const [key, val] of Object.entries(filters)) {
    if (ignore.has(key)) continue;
    if (val == null || val === '') continue;
    return true;
  }
  return false;
}

async function enrichMemberPage(req, slice, materialsMap, opts = {}) {
  const listView = !!(opts.listView === true || opts.listView === '1');
  const includeMaterials = !!materialsMap || !!opts.includeMaterials || !listView;
  const includeBeauty = !listView;
  const memberIds = slice.map((m) => m.memberId);
  const [
    photoRows,
    maxScoreRows,
    beautyRows,
    summaryRows,
    materialRows,
  ] = await Promise.all([
    memberIds.length ? db.listFirstMemberPhotosForIds(memberIds) : [],
    memberIds.length ? db.listMaxAppearanceScoresForIds(memberIds) : [],
    memberIds.length && includeBeauty ? db.listBestBeautyAnalysisForIds(memberIds) : [],
    memberIds.length && includeBeauty ? db.listMemberBeautySummariesForIds(memberIds) : [],
    memberIds.length && includeMaterials ? db.listMemberMaterialsForIds(memberIds) : [],
  ]);
  const photoByMember = new Map(photoRows.map((r) => [r.member_id, r]));
  const maxScoreByMember = new Map(maxScoreRows.map((r) => [r.member_id, r.max_appearance_score || 0]));
  const beautyByMember = new Map(beautyRows.map((r) => [r.member_id, r]));
  const summaryByMember = new Map(summaryRows.map((r) => [r.member_id, r]));
  const materialsByMember = new Map();
  for (const row of materialRows) {
    const id = row.member_id;
    if (!materialsByMember.has(id)) materialsByMember.set(id, []);
    materialsByMember.get(id).push(row);
  }
  return slice.map((m) => {
    let row = enrichMember(m, { listView });
    row = attachAvatar(
      row,
      photoByMember.get(m.memberId),
      maxScoreByMember.get(m.memberId) || 0,
      req,
    );
    if (includeBeauty) {
      row = attachBeautyAnalysis(
        row,
        beautyByMember.get(m.memberId),
        summaryByMember.get(m.memberId),
      );
    }
    if (includeMaterials) {
      row = attachMaterials(row, materialsByMember.get(m.memberId) || []);
    }
    return row;
  });
}

async function listMembersEnriched(req, filters = {}) {
  const user = adminUser(req);
  if (!adminPermissions.hasMemberManageTab(user, 'members')) {
    return { error: '无权查看会员库', code: 'FORBIDDEN', members: [], total: 0, page: 1, pageSize: 20, totalPages: 0 };
  }
  if (!adminPermissions.hasPermission(user, adminPermissions.PERMISSION_KEYS.MEMBERS_VIEW)) {
    return { error: '无权查看会员', code: 'FORBIDDEN', members: [], total: 0, page: 1, pageSize: 20, totalPages: 0 };
  }
  filters = applyAdminMemberScope(req, { ...filters });
  const page = Math.max(1, parseInt(filters.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(filters.pageSize, 10) || 20));
  const listView = filters.lite !== '0' && filters.full !== '1';
  const enrichOpts = {
    listView,
    includeMaterials: !listView || !!filters.materials,
  };

  const useSql = db.canUseSqlMemberList(filters);
  if (useSql && (hasMemberListFilters(filters) || adminPermissions.memberScope(user) === adminPermissions.MEMBER_SCOPES.OWN)) {
    const total = await db.countMembersFiltered(filters);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const slice = await db.listMembersFiltered({
      page,
      pageSize,
      sort: filters.sort || 'newest',
      filters,
    });
    const membersPage = await enrichMemberPage(req, slice, null, enrichOpts);
    return {
      members: membersPage,
      total,
      page,
      pageSize,
      totalPages,
    };
  }

  if (!hasMemberListFilters(filters) && useSql) {
    if (adminPermissions.memberScope(user) !== adminPermissions.MEMBER_SCOPES.OWN) {
      const total = await db.countMembers();
      const totalPages = Math.max(1, Math.ceil(total / pageSize));
      const slice = await db.listMembersPaginated({
        page,
        pageSize,
        sort: filters.sort || 'newest',
      });
      const membersPage = await enrichMemberPage(req, slice, null, enrichOpts);
      return {
        members: membersPage,
        total,
        page,
        pageSize,
        totalPages,
      };
    }
    filters.registeredByAdminId = String(user?.adminId || '').trim();
  }

  const list = await members.readMembers();
  const materialsMap = filters.materials
    ? buildMaterialsSummaryMap(await db.listMemberMaterialsForIds(list.map((m) => m.memberId)))
    : null;

  let appearanceScoreMap = null;
  const needsAppearanceScore = filters.appearanceScoreMin != null
    || filters.appearanceScoreMax != null
    || ['appearance', 'appearance_asc', 'appearance_desc'].includes(filters.sort);
  if (needsAppearanceScore) {
    const allIds = list.map((m) => m.memberId);
    const scoreRows = allIds.length ? await db.listMaxAppearanceScoresForIds(allIds) : [];
    appearanceScoreMap = new Map(scoreRows.map((r) => [r.member_id, r.max_appearance_score || 0]));
  }

  const filtered = applyMemberFilters(list, {
    ...filters,
    appearanceScoreMap: appearanceScoreMap || undefined,
  }, { materialsMap });
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const start = (page - 1) * pageSize;
  const slice = filtered.slice(start, start + pageSize);
  const membersPage = await enrichMemberPage(req, slice, materialsMap, enrichOpts);

  return {
    members: membersPage,
    total,
    page,
    pageSize,
    totalPages,
  };
}

async function addFollowLog(memberId, body, req = null) {
  const access = await requireMemberPerm(req, memberId, adminPermissions.PERMISSION_KEYS.MEMBERS_FOLLOW);
  if (access.error) return access;
  const member = access.member;

  const content = sanitizeText(body.content, 500);
  if (!content) return { error: '请填写跟进内容' };

  const allowedTypes = ['电话', '微信', '面谈', '活动', '匹配', '备注', '系统'];
  const log = {
    id: crypto.randomBytes(4).toString('hex'),
    time: new Date().toISOString(),
    type: allowedTypes.includes(body.type) ? body.type : '备注',
    content,
  };
  member.meta = member.meta || {};
  member.meta.followLogs = member.meta.followLogs || [];
  member.meta.followLogs.unshift(log);
  if (member.meta.followLogs.length > 50) member.meta.followLogs.length = 50;
  member.meta.lastFollowAt = log.time;

  if (body.followStatus) {
    const allowed = ['新登记', '已联系', '匹配中', '派对中', '已成功', '暂停', '黑名单'];
    if (allowed.includes(body.followStatus)) member.meta.followStatus = body.followStatus;
  }
  member.meta.updatedAt = new Date().toISOString();
  await db.upsertMember(member);

  behaviorLoop.trackBehaviorAsync(memberId, 'follow_log', {
    type: log.type,
    content: log.content,
    summary: `跟进：${log.type}`,
  });

  return { ok: true, member: await enrichMemberWithAssets(req, member), log };
}

async function generateFollowLogAiSuggestions(memberId, followLogId, req = null, options = {}) {
  const access = await requireMemberPerm(req, memberId, adminPermissions.PERMISSION_KEYS.MEMBERS_FOLLOW);
  if (access.error) return access;
  const member = access.member;
  const logId = String(followLogId || '').trim();
  if (!logId) return { error: '缺少跟进记录 ID' };

  const followLog = (member.meta?.followLogs || []).find((l) => l.id === logId);
  if (!followLog) return { error: '跟进记录不存在' };

  const followAi = require('./member-ai-follow-suggestions');
  const existingList = member.meta?.followAiSuggestions || [];
  const existing = existingList.find((r) => r.followLogId === logId);
  if (existing?.suggestions?.length && !options.force) {
    return {
      ok: true,
      alreadyGenerated: true,
      member: await enrichMemberWithAssets(req, member),
      followLogId: logId,
      aiSuggestion: existing,
      suggestions: existing.suggestions,
    };
  }

  const aiResult = await followAi.generateFollowGrowthSuggestions(memberId, member, followLog, {
    replace: false,
  });
  if (!aiResult.ok) {
    return {
      error: aiResult.error || 'AI 红娘建议生成失败',
      code: aiResult.code || 'AI_FAILED',
    };
  }

  return {
    ok: true,
    member: await enrichMemberWithAssets(req, member),
    followLogId: logId,
    aiSuggestion: aiResult.aiSuggestion,
    suggestions: aiResult.suggestions,
  };
}

async function updateMember(memberId, body, req = null) {
  const access = await requireMemberPerm(req, memberId, adminPermissions.PERMISSION_KEYS.MEMBERS_EDIT);
  if (access.error) return access;
  const member = access.member;

  member.meta = member.meta || {};
  const logs = [];
  const reviewSensitiveKeys = [
    'name', 'gender', 'birthYear', 'birthMonth', 'phone', 'wechat', 'city', 'address',
    'hometown', 'height', 'weight', 'education', 'school', 'occupation', 'industry',
    'income', 'marital', 'children', 'smoking', 'drinking', 'sleepSchedule', 'dietHabit',
    'workPace', 'careerLovePriority', 'nearTermFocus',
    'personalityTags', 'personalityDesc', 'feelsLovedDesc', 'feelsInsecureDesc', 'hobbies', 'idealRelationship',
    'loveExperience', 'sincerityStyle', 'relationshipInsight', 'communicationPace',
    'partnerAgeMin', 'partnerAgeMax', 'partnerHeightMin', 'partnerHeightMax',
    'partnerEducationMin', 'partnerIncomeMin', 'partnerCityPreference',
    'partnerPreferredCities', 'partnerPersonalityPrefs',
  ];
  const shouldReviewAgain = reviewSensitiveKeys.some((key) => Object.prototype.hasOwnProperty.call(body || {}, key));
  const prevTier = memberSystem.normalizeTier(member.tier) || member.tier;
  const explicitQuota = body.dateQuotaTotal != null
    || body.dateQuotaUsed != null
    || body.dateQuotaRemaining != null;

  if (body.planType != null) {
    const plan = memberSystem.normalizePlanType(body.planType);
    const prev = member.meta.planType || '';
    if (plan) {
      if (plan !== prev) logs.push({ type: '系统', content: `套餐类型 → ${plan}` });
      member.meta.planType = plan;
      if (body.applyPlanPreset) {
        memberSystem.applyPlanPreset(member, plan, {
          fromNow: body.planPresetFromNow !== false,
          applyQuota: !explicitQuota,
        });
        if (!explicitQuota) {
          const t = memberSystem.normalizeTier(member.tier) || member.tier;
          logs.push({ type: '系统', content: `按套餐预设同步等级、到期与派对配额（${t}）` });
        }
      }
    } else if (body.planType === '') {
      delete member.meta.planType;
    }
  }

  if (body.tier != null) {
    const config = await members.readMemberConfig();
    const nextTier = memberSystem.normalizeTier(body.tier) || sanitizeText(body.tier, 32);
    if (!nextTier) return { error: '会员等级无效' };
    if (!memberSystem.tierExists(config.tierDefinitions, nextTier)) {
      return { error: `会员等级「${nextTier}」不在系统等级列表中，请先在「会员权益」页维护` };
    }
    if (nextTier !== prevTier) {
      logs.push({ type: '系统', content: `会员等级 → ${nextTier}` });
      member.tier = nextTier;
      if (body.resetQuotaFromTier) {
        delete member.meta.dateQuotaTotal;
      } else if (!explicitQuota && !body.applyPlanPreset) {
        memberSystem.applyTierDefaultQuotaFromDefs(member, nextTier, config.tierDefinitions);
      }
    }
  }

  if (body.expiresAt != null && body.expiresAt !== '') {
    const exp = members.parseExpiresAt(body.expiresAt);
    if (!exp) return { error: '到期时间无效，请填写有效日期' };
    const prev = member.expiresAt;
    member.expiresAt = exp.toISOString();
    member.status = members.publicMember(member).expired ? 'expired' : 'active';
    if (prev !== member.expiresAt) {
      logs.push({ type: '系统', content: `到期时间 → ${exp.toISOString().slice(0, 10)}` });
    }
  } else if (body.expiresAt === '') {
    return { error: '到期时间不能为空' };
  }

  if (body.hidden != null) member.meta.hidden = !!body.hidden;
  if (body.adminNotes != null) member.meta.adminNotes = sanitizeText(body.adminNotes, 2000);

  if (body.dateQuotaTotal != null) {
    member.meta.dateQuotaTotal = Math.max(0, parseInt(body.dateQuotaTotal, 10) || 0);
  }
  if (body.dateQuotaUsed != null) {
    member.meta.dateQuotaUsed = Math.max(0, parseInt(body.dateQuotaUsed, 10) || 0);
  }
  if (body.dateQuotaRemaining != null && body.dateQuotaUsed == null) {
    const totalForRem = getDateQuotaTotal(member);
    const rem = Math.max(0, parseInt(body.dateQuotaRemaining, 10) || 0);
    if (rem > totalForRem) {
      return { error: `剩余次数（${rem}）不能超过派对配额（${totalForRem}）` };
    }
    member.meta.dateQuotaUsed = Math.max(0, totalForRem - rem);
  }
  if (explicitQuota) {
    const total = getDateQuotaTotal(member);
    const used = getDateQuotaUsed(member);
    if (used > total) {
      return { error: `已安排派对次数（${used}）不能超过派对配额（${total}）` };
    }
    if (total - used < 0) {
      return { error: '剩余派对次数不能为负数' };
    }
  }

  if (body.followStatus != null) {
    const allowed = ['新登记', '已联系', '匹配中', '派对中', '已成功', '暂停', '黑名单'];
    if (allowed.includes(body.followStatus) && body.followStatus !== member.meta.followStatus) {
      logs.push({ type: '系统', content: `跟进状态 → ${body.followStatus}` });
      member.meta.followStatus = body.followStatus;
    }
  }

  if (body.archived != null) {
    const nextArchived = !!body.archived;
    const prevArchived = members.isMemberArchived(member);
    if (nextArchived !== prevArchived) {
      member.meta.archived = nextArchived;
      if (nextArchived) {
        member.meta.archivedAt = new Date().toISOString();
        logs.push({ type: '系统', content: '已归档（移出会员库主列表）' });
      } else {
        delete member.meta.archivedAt;
        logs.push({ type: '系统', content: '已取消归档（恢复至会员库）' });
      }
    }
  }

  if (body.profileReviewStatus != null) {
    const allowedReview = ['approved', 'pending', 'rejected'];
    const rawReview = String(body.profileReviewStatus || '').trim();
    const nextReview = allowedReview.includes(rawReview)
      ? rawReview
      : members.normalizeProfileReviewStatus(rawReview);
    const prevReview = members.normalizeProfileReviewStatus(member.meta.profileReviewStatus);
    if (nextReview !== prevReview) {
      const rejectReason = sanitizeText(
        body.profileReviewReason ?? body.reason ?? body.profileReviewNote,
        200,
      );
      if (nextReview === 'rejected' && !rejectReason) {
        return { error: '请填写未通过原因' };
      }
      member.meta.profileReviewStatus = nextReview;
      member.meta.profileReviewNote = nextReview === 'rejected' ? rejectReason : '';
      member.meta.profileReviewUpdatedAt = new Date().toISOString();
      const reviewLabels = { approved: '已审核', pending: '未审核', rejected: '未通过' };
      if (nextReview === 'approved') {
        member.meta.profileReviewReason = '后台审核通过，可参加周五专场';
        member.meta.profileReviewedAt = member.meta.profileReviewUpdatedAt;
        member.meta.profileReviewedBy = 'admin';
      } else if (nextReview === 'pending') {
        member.meta.profileReviewReason = '资料待后台审核';
        delete member.meta.profileReviewedAt;
        delete member.meta.profileReviewedBy;
      } else {
        member.meta.profileReviewReason = rejectReason;
        delete member.meta.profileReviewedAt;
        delete member.meta.profileReviewedBy;
      }
      const reviewLog = nextReview === 'rejected'
        ? `资料审核 → 未通过：${rejectReason}`
        : `资料审核 → ${reviewLabels[nextReview] || nextReview}`;
      logs.push({ type: '系统', content: reviewLog });
    }
  }

  if (body.logContent) {
    logs.push({
      type: sanitizeText(body.logType, 16) || '备注',
      content: sanitizeText(body.logContent, 500),
    });
  }

  for (const l of logs) {
    member.meta.followLogs = member.meta.followLogs || [];
    member.meta.followLogs.unshift({
      id: crypto.randomBytes(4).toString('hex'),
      time: new Date().toISOString(),
      type: ['电话', '微信', '面谈', '活动', '匹配', '备注', '系统'].includes(l.type) ? l.type : '备注',
      content: l.content,
    });
    member.meta.lastFollowAt = member.meta.followLogs[0].time;
  }
  if (member.meta.followLogs && member.meta.followLogs.length > 50) {
    member.meta.followLogs.length = 50;
  }

  if (shouldReviewAgain) {
    members.markProfileReviewPending(member, '资料更新后待后台审核');
    member.meta.followLogs = member.meta.followLogs || [];
    const reviewLogTime = new Date().toISOString();
    member.meta.followLogs.unshift({
      id: crypto.randomBytes(4).toString('hex'),
      time: reviewLogTime,
      type: '系统',
      content: '资料已更新，需重新审核后参加周五专场',
    });
    member.meta.lastFollowAt = reviewLogTime;
  }
  if (member.meta.followLogs && member.meta.followLogs.length > 50) {
    member.meta.followLogs.length = 50;
  }
  member.meta.updatedAt = new Date().toISOString();
  await db.upsertMember(member);

  behaviorLoop.trackMemberBodyChanges(memberId, body || {}, { source: 'admin' });

  return { ok: true, member: await enrichMemberWithAssets(req, member) };
}

async function batchSetMembersArchived(memberIds, archived, req = null) {
  const ids = [...new Set((memberIds || []).map((id) => String(id || '').trim()).filter(Boolean))];
  if (!ids.length) return { error: '请选择至少一名会员' };
  if (ids.length > 200) return { error: '单次最多处理 200 名会员' };
  const failed = [];
  let updated = 0;
  for (const memberId of ids) {
    const result = await updateMember(memberId, { archived: !!archived }, req);
    if (result.error) failed.push({ memberId, error: result.error });
    else updated += 1;
  }
  if (!updated && failed.length) {
    return { error: failed[0].error || '操作失败', failed, updated: 0 };
  }
  return { ok: true, updated, failed, archived: !!archived };
}

async function reviewMemberProfile(memberId, body = {}, req = null) {
  const access = await requireMemberPerm(req, memberId, adminPermissions.PERMISSION_KEYS.MEMBERS_REVIEW);
  if (access.error) return access;
  const member = access.member;
  const allowed = ['approved', 'pending', 'rejected'];
  const raw = String(body.status || body.profileReviewStatus || 'approved').trim();
  const status = allowed.includes(raw) ? raw : 'approved';
  const rejectReason = sanitizeText(
    body.profileReviewReason ?? body.reason ?? body.profileReviewNote,
    200,
  );
  if (status === 'rejected' && !rejectReason) {
    return { error: '请填写未通过原因' };
  }
  member.meta = member.meta || {};
  member.meta.profileReviewStatus = status;
  member.meta.profileReviewNote = status === 'rejected' ? rejectReason : '';
  member.meta.profileReviewUpdatedAt = new Date().toISOString();
  const reviewLabels = { approved: '已审核', pending: '未审核', rejected: '未通过' };
  if (status === 'approved') {
    member.meta.profileReviewReason = '后台审核通过，可参加周五专场';
    member.meta.profileReviewedAt = member.meta.profileReviewUpdatedAt;
    member.meta.profileReviewedBy = 'admin';
  } else if (status === 'pending') {
    member.meta.profileReviewReason = '资料待后台审核';
    delete member.meta.profileReviewedAt;
    delete member.meta.profileReviewedBy;
  } else {
    member.meta.profileReviewReason = rejectReason;
    delete member.meta.profileReviewedAt;
    delete member.meta.profileReviewedBy;
  }
  member.meta.updatedAt = member.meta.profileReviewUpdatedAt;
  member.meta.followLogs = member.meta.followLogs || [];
  const reviewLog = status === 'rejected'
    ? `资料审核 → 未通过：${rejectReason}`
    : `资料审核 → ${reviewLabels[status] || status}`;
  member.meta.followLogs.unshift({
    id: crypto.randomBytes(4).toString('hex'),
    time: member.meta.profileReviewUpdatedAt,
    type: '系统',
    content: reviewLog,
  });
  if (member.meta.followLogs.length > 50) member.meta.followLogs.length = 50;
  await db.upsertMember(member);
  return { ok: true, member: await enrichMemberWithAssets(req, member) };
}

const MIN_MATCH_SCORE = 52;
const MIN_DIM_COMPAT = assessment.MIN_DIM_COMPAT;

function assessmentSortRank(status) {
  if (status === 'complete') return 3;
  if (status === 'lowReliability') return 2;
  if (status === 'partial') return 1;
  return 0;
}

function confidenceSortRank(confidence) {
  if (confidence === '高') return 3;
  if (confidence === '中') return 2;
  if (confidence === '低') return 1;
  return 0;
}

function formatWeightPct(weight) {
  return `${Math.round((weight || 0) * 100)}%`;
}

function currentMatchDateCode() {
  const d = new Date(Date.now() + 8 * 60 * 60 * 1000);
  return [
    d.getUTCFullYear(),
    String(d.getUTCMonth() + 1).padStart(2, '0'),
    String(d.getUTCDate()).padStart(2, '0'),
  ].join('');
}

function buildMatchNo(a, b) {
  const dateCode = currentMatchDateCode();
  const seed = [a.memberId, b.memberId].sort().join('|');
  const n = parseInt(crypto.createHash('md5').update(`${dateCode}|${seed}`).digest('hex').slice(0, 6), 16) % 1000;
  return `MP${dateCode}${String(n + 1).padStart(3, '0')}`;
}

function displayProfileValue(value, fallback = '未填写') {
  const s = String(value ?? '').trim();
  return s || fallback;
}

function displayMemberName(member, fallback) {
  return member.profile?.name || member.memberId || fallback;
}

function displayAge(member) {
  const age = getAge(member);
  return age ? `${age} 岁` : '未填写';
}

function displayHousingCar(member) {
  const p = member.profile || {};
  return `${displayProfileValue(p.housing, '住房未填')} / ${displayProfileValue(p.car, '车辆未填')}`;
}

function formatHousingCarBrief(member) {
  const p = member.profile || {};
  const parts = [];
  const h = String(p.housing || '').trim();
  const c = String(p.car || '').trim();
  if (/有|自|购|全款|按揭/.test(h)) parts.push('有房');
  else if (h) parts.push(h);
  if (/有/.test(c) && !/无|没有/.test(c)) parts.push('有车');
  else if (/无|没有/.test(c)) parts.push('无车');
  else if (c) parts.push(c);
  return parts.length ? parts.join('') : displayHousingCar(member).replace(/\s*\/\s*/g, ' · ');
}

function formatRegionBrief(member) {
  const city = displayProfileValue(member.profile?.city);
  const remote = String(member.match?.acceptLongDistance || '').trim();
  if (city === '未填写') return '未填写';
  if (remote === '不接受' || remote === '否') return `${city}定居`;
  if (remote === '接受' || remote === '是' || remote === '看情况') return `${city}（可接受异地）`;
  return `${city}定居`;
}

function hardMatchLabel(hardScreen, items, fallback = '✅ 符合预期') {
  const matched = summarizeHardRows(items.flatMap((item) => hardRowsByItem(hardScreen, item)));
  if (matched === '未设置') return fallback;
  if (matched.startsWith('✅')) {
    return matched === '✅ 符合预期' ? fallback : matched;
  }
  return matched;
}

function hardGateLabel(hardChecks, hardStatus) {
  if (hardStatus === '明显不通过') return '存在未达标项，需人工复核';
  const bad = (hardChecks || []).some((r) => /❌|⚠️/.test(r.matched));
  if (bad) return '部分达标，个别项需确认';
  return '全部达标';
}

function statusRank(status) {
  if (!status || status === '未设置') return 0;
  if (status === '不限' || status === '看情况' || status === '无也可') return 0;
  if (status.includes('不满足')) return 4;
  if (status.includes('部分冲突')) return 3;
  if (status.includes('不确定')) return 2;
  if (status.includes('基本满足')) return 1;
  if (status.includes('满足')) return 0;
  return 0;
}

function summarizeHardRows(rows) {
  const active = (rows || []).filter((r) => r && r.satisfied && r.satisfied !== '未设置');
  if (!active.length) return '未设置';
  // 全部为开放偏好 → 视为符合（有车无车均可等）
  if (active.every((r) => /^(不限|看情况|无也可)$/.test(String(r.satisfied || '').trim()))) {
    return '✅ 符合预期';
  }
  const worst = active.reduce((acc, row) => statusRank(row.satisfied) > statusRank(acc.satisfied) ? row : acc, active[0]);
  if (statusRank(worst.satisfied) >= 4) return `❌ 不满足：${worst.note || worst.item}`;
  if (statusRank(worst.satisfied) >= 3) return `⚠️ 部分冲突：${worst.note || worst.item}`;
  if (statusRank(worst.satisfied) >= 2) return `⚠️ 需确认：${worst.item}`;
  return '✅ 符合预期';
}

function hardRowsByItem(hardScreen, item) {
  const rows = [
    ...(hardScreen?.aToBRows || []),
    ...(hardScreen?.bToARows || []),
  ];
  return rows.filter((r) => r.item === item);
}

function buildHardCheckRows(a, b, analysis) {
  const pA = a.profile || {};
  const pB = b.profile || {};
  const screen = analysis.hardScreen || {};
  const row = (dimension, memberA, memberB, items, matchedFallback) => ({
    dimension,
    memberA,
    memberB,
    matched: hardMatchLabel(screen, items, matchedFallback),
  });

  const sameCity = pA.city && pB.city && pA.city === pB.city;
  return [
    row('年龄', displayAge(a), displayAge(b), ['年龄'], '✅ 符合预期'),
    row('身高', displayProfileValue(pA.height), displayProfileValue(pB.height), ['身高'], '✅ 符合预期'),
    row('地域', formatRegionBrief(a), formatRegionBrief(b), ['城市/异地'], sameCity ? '✅ 无异地问题' : '✅ 符合预期'),
    row('学历', displayProfileValue(pA.education), displayProfileValue(pB.education), ['学历'], '✅ 匹配'),
    row('收入 / 单位', displayProfileValue(pA.income, '收入未填'), displayProfileValue(pB.income, '收入未填'), ['收入/单位'], '✅ 符合预期'),
    row('婚史', displayProfileValue(pA.marital), displayProfileValue(pB.marital), ['婚育情况'], '✅ 一致'),
    row('生育意愿', displayProfileValue(a.match?.wantChildren), displayProfileValue(b.match?.wantChildren), ['生育意愿'], '✅ 基本满足'),
    row('结婚意愿', displayProfileValue(a.match?.seekingType), displayProfileValue(b.match?.seekingType), ['结婚意愿'], '✅ 基本满足'),
    row('烟酒习惯', `${displayProfileValue(pA.smoking, '吸烟未填')} / ${displayProfileValue(pA.drinking, '饮酒未填')}`, `${displayProfileValue(pB.smoking, '吸烟未填')} / ${displayProfileValue(pB.drinking, '饮酒未填')}`, ['烟酒习惯'], '✅ 符合预期'),
    row('住房 / 车辆', formatHousingCarBrief(a), formatHousingCarBrief(b), [], '✅ 满足双方要求'),
  ];
}

function hardDirectionLabel(direction, a, b) {
  const nameA = displayMemberName(a, '会员 A');
  const nameB = displayMemberName(b, '会员 B');
  return direction === 'aToB' ? `${nameA} → ${nameB}` : `${nameB} → ${nameA}`;
}

function buildHardRequirementDetails(a, b, analysis) {
  const screen = analysis.hardScreen || {};
  const normalize = (row, direction) => ({
    direction,
    directionLabel: hardDirectionLabel(direction, a, b),
    item: row.item,
    requirement: displayProfileValue(row.requirement, '未设置'),
    actual: displayProfileValue(row.actual, '未填写'),
    satisfied: displayProfileValue(row.satisfied, '不确定'),
    note: row.note || '',
    statusRank: statusRank(row.satisfied),
  });
  return [
    ...(screen.aToBRows || []).map((r) => normalize(r, 'aToB')),
    ...(screen.bToARows || []).map((r) => normalize(r, 'bToA')),
  ].filter((r) => r.satisfied !== '未设置' || r.requirement !== '未设置' || r.note);
}

function formatWeightPercent(weight) {
  return `${Math.round((Number(weight) || 0) * 100)}%`;
}

function buildScoreComponents(analysis, breakdown) {
  const weights = marriageMatchLogic.MATCH_WEIGHTS || {};
  const rows = [
    ['personality', '核心层·性格匹配度', analysis.personalityScore, weights.personality, analysis.weighted?.personality],
    ['values', '核心层·价值观契合度', analysis.valuesScore, weights.values, analysis.weighted?.values],
    ['lifestyle', '核心层·生活习惯重合度', analysis.lifestyleScore, weights.lifestyle, analysis.weighted?.lifestyle],
    ['hard', '刚性层·硬性条件', analysis.hardScore, weights.hard, analysis.weighted?.hard],
    ['softTags', '软标签·兴趣/加分项/颜值偏好', analysis.softTagScore, weights.softTags, analysis.weighted?.softTags],
  ];
  return rows.map(([key, label, score, weight, contribution]) => ({
    key,
    label,
    score: Math.round(Number(score) || 0),
    weight: formatWeightPercent(weight),
    contribution: contribution ?? null,
  })).concat([{
    key: 'total',
    label: '最终得分',
    score: breakdown.total,
    weight: '封顶/扣分后',
    contribution: breakdown.total,
  }]);
}

function buildAnalysisHighlights(analysis) {
  const strong = [];
  const watch = [];
  for (const dim of (analysis.valuesDimensions || [])) {
    const line = `${dim.label}${dim.score}分：${dim.conclusion}${dim.evidence ? `｜${dim.evidence}` : ''}`;
    if (dim.score >= 80 && dim.confidence !== '低') strong.push(line);
    if (dim.score < 70 || dim.confidence === '低') watch.push(`${line}${dim.risk ? `｜${dim.risk}` : ''}`);
  }
  if (analysis.personality?.evidence) {
    const line = `性格适配${analysis.personality.score}分：${analysis.personality.evidence}`;
    (analysis.personality.score >= 75 ? strong : watch).push(line);
  }
  if (analysis.lifestyle?.evidence?.length) {
    const line = `生活方式${analysis.lifestyle.score}分：${analysis.lifestyle.evidence.slice(0, 2).join('；')}`;
    (analysis.lifestyle.score >= 75 ? strong : watch).push(line);
  }
  const pref = analysis.preferenceFit || {};
  const personalityHits = (pref.personalityHits || []).map((h) => h.term === h.matched ? h.term : `${h.term}→${h.matched}`);
  const softHits = (pref.softHits || []).map((h) => h.term === h.matched ? h.term : `${h.term}→${h.matched}`);
  if (personalityHits.length) {
    strong.push(`期待性格命中：${[...new Set(personalityHits)].slice(0, 4).join('、')}`);
  }
  if (softHits.length) {
    strong.push(`加分项/兴趣命中：${[...new Set(softHits)].slice(0, 4).join('、')}`);
  } else if (pref.missing?.length) {
    watch.push(`加分项/兴趣暂未明显命中：${pref.missing.slice(0, 3).join('、')}`);
  }
  return {
    conclusion: analysis.summary || '',
    strong: [...new Set(strong)].slice(0, 5),
    watch: [...new Set(watch)].slice(0, 5),
    priorityQuestions: analysis.priorityQuestions || [],
    scoreCaps: analysis.caps || [],
  };
}

function buildDataQuality(analysis) {
  const c = analysis.completeness || {};
  return {
    confidence: c.confidence || '中',
    confidenceScore: c.confidenceScore ?? null,
    knownCount: (c.known || []).length,
    missingCount: (c.missing || []).length,
    highImpactMissing: c.highImpactMissing || [],
    affectsReliability: !!c.affectsReliability,
  };
}

function reportScoreLevel(score) {
  if (score >= 90) return '卓越匹配';
  if (score >= 80) return '优秀匹配';
  if (score >= 70) return '良好匹配';
  if (score >= 60) return '谨慎匹配';
  return '不建议强推';
}

function reportMatchGrade(score, hardStatus) {
  if (hardStatus === '明显不通过' || score < 60) return '不建议优先推荐，需先复核关键冲突';
  if (score >= 85) return '高度契合，优先推荐见面';
  if (score >= 75) return '较高契合，可安排沟通或见面';
  if (score >= 65) return '可尝试了解，先确认关键问题';
  return '谨慎推荐，建议补充资料后再判断';
}

function summarizeValuesDimension(analysis) {
  const valueDims = analysis.valuesDimensions || [];
  const coreLabels = ['价值坐标', '生活规划', '金钱观', '事业与生活', '靠近方式', '同频吸引力', '煤球底线', '煤球画像', '家庭观', '冲突观', '亲密观', '测评三观'];
  const labels = valueDims
    .filter((d) => d.score >= 70 && coreLabels.includes(d.label))
    .map((d) => d.label);
  if (labels.length >= 2) {
    return `${labels.slice(0, 4).join('、')}高度统一，无明显分歧。`;
  }
  const top = valueDims
    .filter((d) => ['恋爱观', '家庭观', '金钱观'].includes(d.label))
    .sort((a, b) => b.score - a.score)[0];
  if (top) return `${top.label}${top.score}分，${top.conclusion}。`;
  return '现有三观资料整体接近，建议面谈补充婚后分工与家庭相处细节。';
}

function summarizePersonalityDimension(analysis, pairCompat) {
  const p = analysis.personality || {};
  if (p.risks?.length) {
    return `${p.evidence || '性格存在互补空间'}；需关注：${p.risks.slice(0, 2).join('；')}。`;
  }
  const prefHits = (p.preferenceHits || []).map((h) => h.term === h.matched ? h.term : `${h.term}对应${h.matched}`);
  if (prefHits.length) {
    return `期待性格与对方人格标签/自我描述有对应：${[...new Set(prefHits)].slice(0, 4).join('、')}；测评同时参考情绪稳定、共情、责任心和沟通表达。`;
  }
  const breakdown = pairCompat?.dimensionBreakdown || [];
  const comm = breakdown.find((d) => d.key === 'communicative');
  const indep = breakdown.find((d) => d.key === 'independent');
  if (comm && indep && Math.abs(comm.scoreA - comm.scoreB) >= 12) {
    return '一人偏外向主动，一人偏温和内敛，性格互补；矛盾处理方式相近，不易爆发冲突。';
  }
  return p.evidence
    ? `${p.evidence}。`
    : '双方性格资料可支撑基本相处预期，建议线下感受互动节奏。';
}

function summarizeLifestyleDimension(analysis) {
  const lifestyle = analysis.lifestyle || {};
  const shared = analysis.interests?.shared || [];
  const softShared = analysis.interests?.softShared || lifestyle.softShared || [];
  if (softShared.length) {
    return `加分项与兴趣/生活方式有对应，包括「${softShared.slice(0, 4).join('、')}」；适合作为初次沟通话题和红娘介绍亮点。`;
  }
  if (shared.length >= 2) {
    return `作息、饮食、休闲爱好重合度高，共同兴趣包括「${shared.slice(0, 3).join('、')}」，日常相处有共同话题。`;
  }
  const evidence = (lifestyle.evidence || []).filter(Boolean);
  if (evidence.length) return `${evidence.slice(0, 2).join('；')}。`;
  if (lifestyle.risks?.length) {
    return `${lifestyle.risks[0]}；兴趣差异可作为互相迁就的切入点。`;
  }
  return '生活习惯资料有限，建议从饮食作息与周末安排入手确认合拍度。';
}

function summarizeSoftTagsDimension(analysis) {
  const soft = analysis.softTags || {};
  const evidence = soft.evidence || [];
  if (evidence.length) return `${evidence.slice(0, 3).join('；')}。`;
  if (soft.warnings?.length) return `${soft.warnings.slice(0, 2).join('；')}。`;
  return '软标签资料有限，颜值类型只作为辅助偏好，不作为硬性否决项。';
}

function summarizeBoundaryDimension(analysis) {
  if (analysis.hardScreen?.status === '明显不通过') {
    return '硬性条件存在明显冲突，需先澄清双方接受度。';
  }
  const risks = (analysis.risks || []).filter((r) => r.level === '高' || r.level === '中');
  if (risks.length) {
    return `需关注${risks.slice(0, 2).map((r) => r.dimension).join('、')}；其余底线原则暂无明显雷区。`;
  }
  return '双方关键硬性条件暂无明显冲突，未填写项按不限制处理。';
}

function buildCoreDimensionReports(analysis, pairCompat) {
  const lifestyleScore = Math.round(((analysis.lifestyleScore ?? 60) * 0.7) + ((analysis.interestScore ?? 50) * 0.3));
  const boundaryScore = analysis.hardScreen?.status === '明显不通过' ? 50 : 100;

  return [
    {
      name: '三观契合度',
      score: analysis.valuesScore ?? 0,
      summary: summarizeValuesDimension(analysis),
    },
    {
      name: '性格适配度',
      score: analysis.personalityScore ?? 0,
      summary: summarizePersonalityDimension(analysis, pairCompat),
    },
    {
      name: '生活习惯 & 兴趣',
      score: lifestyleScore,
      summary: summarizeLifestyleDimension(analysis),
    },
    {
      name: '软标签 & 颜值偏好',
      score: analysis.softTagScore ?? 0,
      summary: summarizeSoftTagsDimension(analysis),
    },
    {
      name: '底线原则',
      score: boundaryScore,
      summary: summarizeBoundaryDimension(analysis),
    },
  ];
}

function compactRequirementRows(report) {
  const rows = report.hardRequirementDetails || [];
  return rows.map((r) => ({
    direction: r.direction,
    directionLabel: r.directionLabel,
    item: r.item,
    requirement: r.requirement,
    actual: r.actual,
    result: r.satisfied,
    note: r.note || '',
    statusRank: r.statusRank,
  }));
}

function dimensionGroupSummary(label, rows) {
  if (!rows?.length) {
    return {
      title: label,
      score: null,
      conclusion: '双方测评资料不足，建议先补测后再判断。',
      details: [],
      advice: '不建议用自述里的零散关键词替代三观测评结论。',
    };
  }
  const avgScore = Math.round(rows.reduce((sum, r) => {
    if (r.fit === '相近') return sum + 90;
    if (r.fit === '可磨合' || r.fit === '尚可') return sum + 76;
    if (r.fit === '需关注') return sum + 62;
    return sum + 48;
  }, 0) / rows.length);
  const close = rows.filter((r) => r.fit === '相近' || r.fit === '可磨合');
  const watch = rows.filter((r) => r.fit === '需关注' || r.fit === '差异大');
  const conclusion = avgScore >= 82
    ? '测评结果接近，可作为推荐亮点。'
    : avgScore >= 70
      ? '整体可磨合，建议见面时用具体场景校准。'
      : '差异较明显，推荐前需要红娘先沟通确认。';
  return {
    title: label,
    score: avgScore,
    conclusion,
    details: rows.slice(0, 6).map((r) => ({
      label: r.label,
      memberA: r.scoreA,
      memberB: r.scoreB,
      diff: r.diff,
      fit: r.fit,
      note: r.note || r.clientExplanation || '',
    })),
    advice: watch.length
      ? `重点确认：${watch.slice(0, 3).map((r) => `${r.label}差${r.diff}分`).join('、')}。`
      : `可重点介绍：${close.slice(0, 3).map((r) => r.label).join('、') || label}较同频。`,
  };
}

function normalizeMbti(value) {
  const s = String(value || '').trim().toUpperCase();
  return /^[EI][NS][TF][JP]$/.test(s) ? s : '';
}

function mbtiTemperament(type) {
  if (!type) return '';
  if (type[1] === 'N' && type[2] === 'F') return '理想共情型';
  if (type[1] === 'N' && type[2] === 'T') return '理性探索型';
  if (type[1] === 'S' && type[3] === 'J') return '务实稳定型';
  if (type[1] === 'S' && type[3] === 'P') return '体验行动型';
  return '沟通风格待观察';
}

function buildMbtiComparison(a, b) {
  const typeA = normalizeMbti(a.profile?.mbti);
  const typeB = normalizeMbti(b.profile?.mbti);
  if (!typeA && !typeB) {
    return {
      available: false,
      memberA: '未填写',
      memberB: '未填写',
      score: null,
      conclusion: '双方未填写 MBTI，不参与本次判断。',
      advice: '可引导会员补充 MBTI，但最终仍以煤球测评和线下互动为准。',
    };
  }
  if (!typeA || !typeB) {
    return {
      available: false,
      memberA: typeA || '未填写',
      memberB: typeB || '未填写',
      score: null,
      conclusion: '单方 MBTI 缺失，只能作为资料补齐提醒。',
      advice: '补齐后可辅助判断沟通风格，不建议单独据此推荐或否定。',
    };
  }
  const sameLetters = [...typeA].filter((ch, idx) => ch === typeB[idx]).length;
  const sameTemperament = mbtiTemperament(typeA) === mbtiTemperament(typeB);
  const score = Math.min(96, 58 + sameLetters * 8 + (sameTemperament ? 10 : 0));
  const conclusion = score >= 84
    ? 'MBTI 沟通风格较接近，初期理解成本较低。'
    : score >= 70
      ? 'MBTI 有相似也有互补，适合用具体相处场景验证。'
      : 'MBTI 风格差异较明显，介绍时需提示沟通节奏差异。';
  return {
    available: true,
    memberA: typeA,
    memberB: typeB,
    score,
    conclusion,
    advice: `甲方偏「${mbtiTemperament(typeA)}」，乙方偏「${mbtiTemperament(typeB)}」。MBTI 仅作辅助，不替代三观测评。`,
  };
}

function memberStrengths(member) {
  const dims = member.assessment?.dimensions || {};
  const values = member.values || {};
  const profile = member.profile || {};
  const tags = values.personalityTags || [];
  const strengths = [];
  const add = (text) => {
    if (text && !strengths.includes(text)) strengths.push(text);
  };
  if ((dims.empathy ?? 0) >= 62) add('共情力较好，容易照顾对方感受');
  if ((dims.emotionalStability ?? 0) >= 62) add('情绪稳定，冲突中不容易失控');
  if ((dims.communicative ?? 0) >= 62) add('沟通意愿强，适合把问题摊开聊');
  if ((dims.conscientiousness ?? 0) >= 62) add('责任心强，承诺感和执行力较好');
  if ((dims.familyOriented ?? 0) >= 62) add('家庭导向明显，适合认真长期经营');
  if ((dims.romantic ?? 0) >= 62) add('情感表达较有温度，关系里有仪式感');
  if (tags.includes('顾家')) add('自我标签偏顾家，长期稳定感较强');
  if (tags.includes('幽默')) add('有幽默感，初期互动更容易放松');
  if (tags.includes('理性')) add('理性务实，遇事更容易讲逻辑');
  if (tags.includes('直球')) add('表达直接，减少猜测成本');
  if (tags.includes('细腻')) add('感受细腻，能捕捉相处细节');
  if (values.loveLanguage) add(`情感表达偏「${values.loveLanguage}」`);
  if (values.conflictStyle) add(`冲突处理偏「${values.conflictStyle}」`);
  if (values.communicationPace) add(`沟通节奏偏「${values.communicationPace}」`);
  if (values.sincerityStyle) add(`真诚期待偏「${values.sincerityStyle}」`);
  if (profile.workPace) add(`工作节奏偏「${profile.workPace}」`);
  if (profile.careerLovePriority) add(`事业感情优先级偏「${profile.careerLovePriority}」`);
  if (profile.nearTermFocus) add(`近几年轻重心偏「${profile.nearTermFocus}」`);
  return strengths.slice(0, 5);
}

function sharedStrengths(a, b, pairCompat, analysis) {
  const items = [];
  const dims = pairCompat?.dimensionBreakdown || [];
  const add = (text) => {
    if (text && !items.includes(text)) items.push(text);
  };
  for (const d of dims.filter((x) => x.fit === '相近').slice(0, 4)) {
    add(`${d.label}接近，双方在这个维度上理解成本较低`);
  }
  if (analysis.relationshipGoal?.score >= 80) add('婚恋目标接近，适合围绕长期关系推进');
  if (analysis.childbearing?.score >= 75) add('生育议题目前没有明显冲突，可继续细聊时间表和分工');
  for (const hit of analysis.preferenceFit?.personalityHits || []) {
    add(`性格期待有回应：${hit.term}${hit.matched && hit.matched !== hit.term ? `对应${hit.matched}` : ''}`);
  }
  for (const hit of (analysis.preferenceFit?.softHits || []).slice(0, 3)) {
    add(`软性加分有对应：${hit.term}${hit.matched && hit.matched !== hit.term ? `对应${hit.matched}` : ''}`);
  }
  return items.slice(0, 8);
}

function buildValuesFitInsights(a, b, analysis, pairCompat) {
  const dims = analysis.valuesDimensions || [];
  const core = dims.filter((d) => [
    '价值坐标', '生活规划', '金钱观', '事业与生活', '靠近方式', '同频吸引力', '煤球底线', '煤球画像',
    '家庭观', '事业观', '冲突观', '亲密观', '生活观', '测评三观',
  ].includes(d.label));
  const same = core
    .filter((d) => d.source === 'assessment' && d.score >= 72 && d.confidence !== '低')
    .sort((x, y) => y.score - x.score)
    .slice(0, 4)
    .map((d) => `${d.label}：${d.conclusion}。${d.evidence ? d.evidence.replace(/（测试题自动生成）/g, '') : ''}`);
  const watch = core
    .filter((d) => d.source === 'assessment' && (d.score < 70 || /差异|冲突/.test(d.conclusion || d.risk || '')))
    .sort((x, y) => x.score - y.score)
    .slice(0, 3)
    .map((d) => `${d.label}：${d.risk || d.conclusion}`);
  const dimRows = pairCompat?.dimensionBreakdown || [];
  const similarDims = dimRows
    .filter((d) => d.fit === '相近')
    .slice(0, 4)
    .map((d) => `${d.label}${d.scoreA}/${d.scoreB}，差${d.diff}分`);
  const conflictDims = dimRows
    .filter((d) => d.fit === '需关注' || d.fit === '差异大')
    .slice(0, 3)
    .map((d) => `${d.label}${d.scoreA}/${d.scoreB}，${d.note}`);
  const questions = [
    ...(analysis.priorityQuestions || []),
    ...(pairCompat?.introTopics || []),
  ].filter(Boolean).slice(0, 4);
  const names = `${displayMemberName(a, '甲方')} × ${displayMemberName(b, '乙方')}`;
  const summary = same.length
    ? `${names}的三观同频点主要落在${same.map((x) => x.split('：')[0]).join('、')}；这些维度来自测评题结论，可作为推进介绍的主依据。`
    : pairCompat
      ? `${names}测评契合度 ${pairCompat.score}%，暂无足够强的同频维度，需要红娘先复核关键差异再推进。`
      : `${names}测评资料不足，不能用手填标签替代三观判断。`;
  return {
    summary,
    same,
    watch: watch.length ? watch : conflictDims,
    similarDims,
    conflictDims,
    questions,
  };
}

function buildReadinessSummary(analysis) {
  const c = analysis.completeness || {};
  const ar = analysis.assessmentReadiness || {};
  const caps = analysis.caps || [];
  const precision = analysis.precision || {};
  return {
    confidence: c.confidence || '中',
    confidenceScore: c.confidenceScore ?? null,
    precisionScore: precision.precisionScore ?? null,
    evidenceLevel: precision.evidenceLevel || '',
    precisionSignals: precision.signals || [],
    assessmentStatus: ar.status || 'unknown',
    assessmentLabel: ar.status === 'complete'
      ? '双方已完成测评'
      : ar.status === 'lowReliability'
        ? '测评信度不足'
        : ar.status === 'partial'
          ? '一方未测评'
          : '双方未测评',
    missing: [
      ...(c.highImpactMissing || []),
      ...(ar.missing || []),
    ].filter(Boolean).slice(0, 8),
    caps: caps.map((c0) => `${c0.reason}，最高 ${c0.cap} 分`).slice(0, 6),
  };
}

function buildValuesComparison(a, b, analysis, pairCompat) {
  const dims = pairCompat?.dimensionBreakdown || [];
  const pick = (keys) => dims.filter((d) => keys.includes(d.key));
  const groups = [
    dimensionGroupSummary('价值坐标', pick(['familyOriented', 'traditional', 'valueIntegrity', 'pragmatic'])),
    dimensionGroupSummary('靠近与情绪', pick(['emotionalStability', 'empathy', 'optimism', 'communicative'])),
    dimensionGroupSummary('节奏与能量', pick(['independent', 'conscientiousness', 'socialEnergy', 'stable', 'adventurous', 'romantic'])),
  ];
  const relationshipItems = [];
  if (analysis.relationshipGoal) {
    relationshipItems.push({
      label: '婚恋目标',
      memberA: displayProfileValue(a.match?.seekingType, '未填写'),
      memberB: displayProfileValue(b.match?.seekingType, '未填写'),
      result: analysis.relationshipGoal.conclusion,
      advice: analysis.relationshipGoal.conflict ? analysis.relationshipGoal.risk : '目标接近时，可作为推进见面的核心理由。',
    });
  }
  if (analysis.childbearing) {
    relationshipItems.push({
      label: '生育意愿',
      memberA: displayProfileValue(a.match?.wantChildren, '未填写'),
      memberB: displayProfileValue(b.match?.wantChildren, '未填写'),
      result: analysis.childbearing.conclusion,
      advice: analysis.childbearing.conflict ? analysis.childbearing.risk : '不作为泛化风险，只在双方表达冲突时重点提示。',
    });
  }
  const extraValueRows = [
    ['恋爱经历', a.values?.loveExperience, b.values?.loveExperience, '用于判断相处节奏与情感成熟度，不作道德评判'],
    ['真诚期待', a.values?.sincerityStyle, b.values?.sincerityStyle, '用于判断双方如何认真对待关系'],
    ['工作节奏', a.profile?.workPace, b.profile?.workPace, '用于判断加班出差与陪伴时间是否同频'],
    ['事业感情优先级', a.profile?.careerLovePriority, b.profile?.careerLovePriority, '用于判断当前人生阶段目标是否合拍'],
    ['近几年轻重心', a.profile?.nearTermFocus, b.profile?.nearTermFocus, '用于判断成家/冲刺/换城等近期窗口是否冲突'],
    ['沟通节奏', a.values?.communicationPace, b.values?.communicationPace, '用于判断是否容易「聊得来」'],
    ['理想相处', a.values?.idealRelationship, b.values?.idealRelationship, '用于判断日常相处画面是否同频'],
    ['情感表达', a.values?.loveLanguage, b.values?.loveLanguage, '用于判断亲密需求和表达方式是否容易互相接住'],
    ['冲突处理', a.values?.conflictStyle, b.values?.conflictStyle, '用于判断争执后的修复方式是否接近'],
    ['家庭边界', a.values?.familyBoundary, b.values?.familyBoundary, '用于判断父母参与和小家庭边界'],
    ['金钱安排', a.values?.moneyStyle, b.values?.moneyStyle, '用于判断婚后财务协商模式'],
  ];
  for (const [label, va, vb, advice] of extraValueRows) {
    if (va || vb) {
      relationshipItems.push({
        label,
        memberA: displayProfileValue(va, '未填写'),
        memberB: displayProfileValue(vb, '未填写'),
        result: va && vb ? (va === vb ? '表达一致' : '需场景确认') : '单方未填写',
        advice,
      });
    }
  }

  const pref = analysis.preferenceFit || {};
  const prefHits = [
    ...(pref.personalityHits || []).map((h) => `性格期待：${h.term}${h.matched && h.matched !== h.term ? `→${h.matched}` : ''}`),
    ...(pref.softHits || []).map((h) => `加分项/兴趣：${h.term}${h.matched && h.matched !== h.term ? `→${h.matched}` : ''}`),
    ...((analysis.softTags?.appearanceRows || []).map((r) => `颜值偏好：${r.seeker}看${r.candidate}，期待「${r.requirement}」，当前「${r.actual}」-${r.status === 'pass' ? '符合' : r.status === 'miss' ? '需确认' : '待后台标注'}`)),
  ];

  return {
    summary: pairCompat
      ? `测评契合度 ${pairCompat.score}%：${pairCompat.passesThreshold ? '达到推荐参考线' : '未达推荐参考线，需红娘复核'}。`
      : '双方测评资料不足，三观结论建议等测评补齐后再精细判断。',
    fitInsights: buildValuesFitInsights(a, b, analysis, pairCompat),
    groups,
    relationshipItems,
    mbti: buildMbtiComparison(a, b),
    relationshipStrengths: {
      memberA: memberStrengths(a),
      memberB: memberStrengths(b),
      shared: sharedStrengths(a, b, pairCompat, analysis),
    },
    preferenceHits: [...new Set(prefHits)].slice(0, 8),
    matchmakerAdvice: [
      ...(pairCompat?.introTopics || []).slice(0, 3),
      ...(analysis.priorityQuestions || []).slice(0, 2).map((q) => `见面前确认：${q}`),
    ].slice(0, 4),
  };
}

function buildStandardReportMarkdown(report) {
  const hardDetails = (report.hardwareComparison?.rows || []).map((r) =>
    `| ${r.directionLabel} | ${r.item} | ${r.requirement} | ${r.actual} | ${r.result} | ${r.note || '—'} |`
  ).join('\n');
  const valueGroups = (report.valuesComparison?.groups || []).map((g) => {
    const detail = (g.details || []).map((d) => `  - ${d.label}：甲方${d.memberA} / 乙方${d.memberB}，差${d.diff}分，${d.fit}`).join('\n');
    return `### ${g.title}${g.score != null ? `（${g.score}分）` : ''}\n${g.conclusion}\n${detail || '- 测评资料不足'}\n红娘建议：${g.advice}`;
  }).join('\n\n');
  const relationRows = (report.valuesComparison?.relationshipItems || []).map((r) =>
    `| ${r.label} | ${r.memberA} | ${r.memberB} | ${r.result} | ${r.advice} |`
  ).join('\n');
  const prefHits = (report.valuesComparison?.preferenceHits || []).map((x) => `- ${x}`).join('\n');
  const advice = (report.valuesComparison?.matchmakerAdvice || []).map((x) => `- ${x}`).join('\n');
  const missing = (report.readiness?.missing || []).map((x) => `- ${x}`).join('\n');
  const caps = (report.readiness?.caps || []).map((x) => `- ${x}`).join('\n');
  const mbti = report.valuesComparison?.mbti || {};
  const rs = report.valuesComparison?.relationshipStrengths || {};
  const strengthsA = (rs.memberA || []).map((x) => `- 甲方：${x}`).join('\n');
  const strengthsB = (rs.memberB || []).map((x) => `- 乙方：${x}`).join('\n');
  const sharedStrengthsText = (rs.shared || []).map((x) => `- ${x}`).join('\n');
  return `煤球匹配报告

匹配编号：${report.matchNo}
匹配双方：甲方（${report.memberA.name}） | 乙方（${report.memberB.name}）
综合匹配得分：${report.score} 分（${report.scoreLevel}）
匹配等级：${report.matchGrade}
资料可信度：${report.readiness?.confidence || '中'}；测评状态：${report.readiness?.assessmentLabel || '待确认'}

补齐/降权说明：
${missing || '- 暂无高影响缺失项'}
${caps ? `\n评分封顶：\n${caps}` : ''}

一、硬件对比（双方择偶要求是否达标）

| 方向 | 条件 | 要求 | 对方实际 | 判断 | 说明 |
|---|---|---|---|---|---|
${hardDetails}

二、三观对比分析

${report.valuesComparison?.summary || '测评资料不足'}

${valueGroups}

关键关系议题：

| 议题 | 甲方 | 乙方 | 结论 | 红娘建议 |
|---|---|---|---|---|
${relationRows || '| — | — | — | 暂无 | 建议补充资料 |'}

MBTI 辅助匹配：
- 甲方：${mbti.memberA || '未填写'}；乙方：${mbti.memberB || '未填写'}
- ${mbti.conclusion || '未形成 MBTI 判断'}
- ${mbti.advice || 'MBTI 仅作辅助参考'}

情感与性格契合点：
${strengthsA || '- 甲方情感/性格优点需补充测评或资料'}
${strengthsB || '- 乙方情感/性格优点需补充测评或资料'}
共同契合点：
${sharedStrengthsText || '- 暂无足够证据形成共同契合点'}

性格/加分项/颜值偏好对应：
${prefHits || '- 暂无明显命中，不作为扣分项'}

红娘建议：
${advice || '- 先补齐测评或关键关系资料后再推进'}`;
}

function buildStandardAdvantages(a, b, breakdown, analysis, prefsResult, pairCompat) {
  const items = [];
  if (prefsResult.hardPass && analysis.hardScreen?.status !== '明显不通过') {
    items.push('硬性条件完全满足彼此择偶门槛，家长接受度高');
  }
  const goal = analysis.relationshipGoal;
  if (goal?.score >= 75) {
    items.push('婚恋诉求同步，都以结婚为导向，恋爱节奏契合');
  } else if (a.match?.seekingType && b.match?.seekingType && a.match.seekingType === b.match.seekingType) {
    items.push(`双方都在寻找「${a.match.seekingType}」，交往目标一致`);
  }
  if (analysis.personalityScore >= 75) {
    items.push('性格互补，既能聊到一起，也能互相包容');
  } else if (pairCompat?.reasons?.length) {
    items.push(`测评同频：${pairCompat.reasons.slice(0, 2).join('、')}`);
  }
  if (analysis.interests?.shared?.length) {
    items.push(`共同兴趣「${analysis.interests.shared.slice(0, 2).join('、')}」，日常话题充足`);
  }
  const softHits = analysis.interests?.softShared || analysis.lifestyle?.softShared || [];
  if (softHits.length) {
    items.push(`加分项与对方资料有对应：${softHits.slice(0, 3).join('、')}`);
  }
  if (breakdown.total >= 80) {
    items.push('综合匹配分较高，值得优先牵线了解');
  }
  return [...new Set(items)].slice(0, 4);
}

function hobbyRiskSnippet(text, maxLen = 18) {
  const t = String(text || '').trim().replace(/[；;，,、]/g, '、').split('、')[0] || '';
  if (!t) return '';
  return t.length > maxLen ? `${t.slice(0, maxLen)}…` : t;
}

function riskDedupeKey(text) {
  return String(text || '')
    .replace(/^高风险[·｜|:：]?/, '')
    .replace(/^中风险[·｜|:：]?/, '')
    .replace(/^低风险[·｜|:：]?/, '')
    .replace(/^硬性条件\/择偶要求[·｜|:：]?/, '')
    .replace(/^软性偏好[·｜|:：]?/, '')
    .replace(/影响：.*$/, '')
    .replace(/建议：.*$/, '')
    .replace(/\s+/g, '')
    .trim();
}

function uniqueRiskTexts(items, limit = 3) {
  const seen = new Set();
  return (items || []).filter(Boolean).filter((x) => {
    const key = riskDedupeKey(x);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, limit);
}

function buildStandardRisks(analysis, suggestionDraft = {}, a, b) {
  const items = [];
  const lifestyle = analysis.lifestyle || {};
  if (lifestyle.risks?.length) {
    items.push(lifestyle.risks[0]);
  } else if (analysis.interests?.shared?.length === 0 && analysis.interestScore < 65) {
    const hobbiesA = sanitizeText(a?.values?.hobbies, 120);
    const hobbiesB = sanitizeText(b?.values?.hobbies, 120);
    const nameA = displayMemberName(a, '会员 A');
    const nameB = displayMemberName(b, '会员 B');
    const snippetA = hobbyRiskSnippet(hobbiesA);
    const snippetB = hobbyRiskSnippet(hobbiesB);
    if (snippetA && snippetB) {
      items.push(`仅兴趣偏好略有差异：${nameA}偏爱${snippetA}，${nameB}更喜欢${snippetB}，可引导双方互相迁就`);
    } else {
      items.push('仅兴趣偏好略有差异，可引导双方互相迁就');
    }
  }
  const softFlags = (suggestionDraft.redFlags || [])
    .filter((x) => !/硬性条件|未达推荐阈值|评分上限|性格偏好.+未在资料中找到同义表述/.test(x))
    .slice(0, 2);
  items.push(...softFlags);
  const medRisks = (analysis.risks || [])
    .filter((r) => r.level === '中' || r.level === '高')
    .filter((r) => r.dimension !== '软性偏好')
    .map((r) => `${r.dimension}：${r.manifestation}`);
  items.push(...medRisks.slice(0, 2));
  const text = uniqueRiskTexts(items, 4);
  if (!text.length) return ['暂未识别明显原则性矛盾，无原则性矛盾。'];
  if (!/无原则|原则性/.test(text.join(''))) text.push('无原则性矛盾。');
  return text.slice(0, 3);
}

function buildStandardFollowUp(analysis, a, b) {
  const priorityQuestions = analysis.priorityQuestions || [];
  const pA = a.profile || {};
  const pB = b.profile || {};
  const items = [];
  if (analysis.finalScore >= 75 && analysis.hardScreen?.status !== '明显不通过') {
    items.push('综合分达标，可以推进初次牵线');
  } else {
    items.push('先由红娘确认关键问题，通过后再推进见面');
  }
  const focus = ['三观', displayProfileValue(pA.city), displayProfileValue(pA.marital)]
    .filter((x) => x && x !== '未填写')
    .slice(0, 3);
  items.push(`沟通时重点强调${focus.join('、')}等核心匹配点`);
  if (priorityQuestions.length) {
    items.push(...priorityQuestions.slice(0, 2).map((q) => `见面前确认：${q}`));
  } else {
    items.push('初次见面后 24 小时内跟进双方反馈，推进后续接触');
  }
  return [...new Set(items)].slice(0, 4);
}

function buildStandardMatchReport(a, b, prefsResult, criticalResult, pairCompat, breakdown, analysis, suggestionDraft = {}) {
  const nameA = displayMemberName(a, '会员 A');
  const nameB = displayMemberName(b, '会员 B');
  const hardChecks = buildHardCheckRows(a, b, analysis);
  const hardStatus = analysis.hardScreen?.status || '';
  const advantages = buildStandardAdvantages(a, b, breakdown, analysis, prefsResult, pairCompat);
  const risks = buildStandardRisks(analysis, suggestionDraft, a, b);
  const followUp = buildStandardFollowUp(analysis, a, b);
  const hardRequirementDetails = buildHardRequirementDetails(a, b, analysis);

  const report = {
    title: '煤球匹配报告',
    matchNo: buildMatchNo(a, b),
    memberA: { memberId: a.memberId, name: nameA },
    memberB: { memberId: b.memberId, name: nameB },
    score: breakdown.total,
    scoreLevel: reportScoreLevel(breakdown.total),
    matchGrade: reportMatchGrade(breakdown.total, hardStatus),
    hardStatus,
    hardGateLabel: hardGateLabel(hardChecks, hardStatus),
    hardChecks,
    hardRequirementDetails,
    readiness: buildReadinessSummary(analysis),
    hardwareComparison: {
      status: hardStatus,
      summary: analysis.hardScreen?.conclusion || '',
      rows: compactRequirementRows({ hardRequirementDetails }),
    },
    valuesComparison: buildValuesComparison(a, b, analysis, pairCompat),
    coreDimensions: buildCoreDimensionReports(analysis, pairCompat),
    scoreComponents: buildScoreComponents(analysis, breakdown),
    analysisHighlights: buildAnalysisHighlights(analysis),
    dataQuality: buildDataQuality(analysis),
    detailedRisks: (analysis.risks || []).map((r) => ({
      level: r.level,
      dimension: r.dimension,
      manifestation: r.manifestation,
      impact: r.impact,
      advice: r.advice,
    })).slice(0, 6),
    advantages,
    risks,
    followUp,
    confidence: analysis.completeness?.confidence || '中',
    generatedAt: new Date().toISOString(),
  };
  return {
    ...report,
    markdown: buildStandardReportMarkdown(report),
  };
}

function buildMatchSuggestion(a, b, prefsResult, valuesResult, criticalResult, pairCompat, breakdown, marriageAnalysis) {
  const whyRecommended = [];
  const redFlags = [];
  const nameA = a.profile?.name || '会员';
  const nameB = b.profile?.name || '对方';
  const analysis = marriageAnalysis || {};
  const level = analysis.recommendationLevel || '';

  if (breakdown.total >= 80) {
    whyRecommended.push(`从现有资料看，综合匹配 ${breakdown.total} 分（${level}），值得认真了解`);
  } else if (breakdown.total >= 70) {
    whyRecommended.push(`从现有资料看，综合匹配 ${breakdown.total} 分，可尝试推进，但需先确认磨合点`);
  } else if (breakdown.total >= 60) {
    whyRecommended.push(`综合匹配 ${breakdown.total} 分，属于谨慎推荐，需要先确认关键问题`);
  } else {
    whyRecommended.push(`综合匹配 ${breakdown.total} 分，不建议强推，需红娘人工复核`);
  }

  if (analysis.summary) {
    whyRecommended.push(analysis.summary);
  }
  if (analysis.languageAnalysis?.recommendationCopy?.length) {
    whyRecommended.push(...analysis.languageAnalysis.recommendationCopy.slice(0, 4));
  }

  if (analysis.hardScreen?.status) {
    const hardLine = `硬性条件筛选：${analysis.hardScreen.status}（硬筛 ${analysis.hardScore ?? '—'} 分）`;
    if (analysis.hardScreen.status === '完全通过' || analysis.hardScreen.status === '基本通过') {
      whyRecommended.push(hardLine);
    } else {
      redFlags.push(hardLine);
    }
  }

  if (prefsResult.bidirectional?.seekerToCandidate >= 65 && prefsResult.bidirectional?.candidateToSeeker >= 65) {
    whyRecommended.push(`双向择偶均达标（${nameA}→${nameB} ${prefsResult.bidirectional.seekerToCandidate}% / ${nameB}→${nameA} ${prefsResult.bidirectional.candidateToSeeker}%）`);
  } else if (prefsResult.bidirectional) {
    const lo = Math.min(prefsResult.bidirectional.seekerToCandidate, prefsResult.bidirectional.candidateToSeeker);
    if (lo < 55) {
      redFlags.push(`双向择偶偏弱（${prefsResult.bidirectional.seekerToCandidate}% / ${prefsResult.bidirectional.candidateToSeeker}%）`);
    }
  }
  const prefDetail = [
    ...(prefsResult.aToB?.reasons || []),
    ...(prefsResult.bToA?.reasons || []),
  ].filter((r) => !r.startsWith('⚠') && !/择偶匹配 \d+%/.test(r));
  whyRecommended.push(...[...new Set(prefDetail)].slice(0, 3));
  whyRecommended.push(...prefsResult.reasons.filter((r) => !r.startsWith('⚠')).slice(0, 1));
  whyRecommended.push(...valuesResult.reasons.filter((r) => !r.startsWith('⚠')).slice(0, 1));

  const strongValues = (analysis.valuesDimensions || [])
    .filter((d) => d.score >= 80 && d.confidence !== '低')
    .slice(0, 3);
  for (const d of strongValues) {
    whyRecommended.push(`${d.label}${d.score}分：${d.conclusion}，证据：${d.evidence}`);
  }

  if (pairCompat?.dimensionBreakdown?.length) {
    const strong = pairCompat.dimensionBreakdown
      .filter((d) => d.fit === '相近')
      .slice(0, 2);
    for (const d of strong) {
      whyRecommended.push(`${d.label}相近（${nameA} ${d.scoreA} / ${nameB} ${d.scoreB}，差${d.diff}）`);
    }
    const risky = pairCompat.dimensionBreakdown
      .filter((d) => d.fit === '差异大' || (d.critical && (d.fit === '需关注' || d.fit === '差异大')))
      .slice(0, 2);
    for (const d of risky) {
      redFlags.push(`${d.label}差距较大（${d.scoreA} vs ${d.scoreB}，差${d.diff}分）`);
    }
  }

  if (pairCompat?.reasons?.length) {
    whyRecommended.push(`测评契合 ${pairCompat.score}%：${pairCompat.reasons.slice(0, 2).join('、')}`);
  }
  if (pairCompat?.complementaryAreas?.length) {
    whyRecommended.push(`互补空间：${pairCompat.complementaryAreas.slice(0, 1).join('；')}`);
  }

  if (analysis.personality?.score >= 75) {
    whyRecommended.push(`人格与相处模式 ${analysis.personality.score} 分：${analysis.personality.evidence}`);
  }
  if (analysis.lifestyle?.score >= 75) {
    whyRecommended.push(`生活方式兼容 ${analysis.lifestyle.score} 分：${(analysis.lifestyle.evidence || []).slice(0, 2).join('；')}`);
  }
  if (analysis.interests?.shared?.length) {
    whyRecommended.push(`兴趣爱好有交集：${analysis.interests.shared.slice(0, 3).join('、')}（仅作为日常话题辅助，不替代三观判断）`);
  }

  if (!prefsResult.hardPass) redFlags.push('择偶硬性条件未完全满足');
  redFlags.push(...prefsResult.warnings.slice(0, 3));
  redFlags.push(...(criticalResult?.warnings || []));
  if (pairCompat?.warnings?.length) redFlags.push(...pairCompat.warnings.map((w) => (w.includes('差异') ? w : `测评：${w}`)));
  if (pairCompat?.conflictAreas?.length) {
    redFlags.push(...pairCompat.conflictAreas.slice(0, 2));
  }
  if (pairCompat && !pairCompat.passesThreshold) {
    redFlags.push(`三观契合 ${pairCompat.score}% 未达推荐阈值 ${MIN_DIM_COMPAT}%`);
  }
  if (criticalResult?.hardFail) {
    redFlags.unshift('存在关键价值冲突（婚育/婚史），需红娘重点复核');
  }
  for (const r of (analysis.risks || []).slice(0, 5)) {
    const prefix = r.level === '高' ? '高风险' : r.level === '中' ? '中风险' : '低风险';
    redFlags.push(`${prefix}·${r.dimension}：${r.manifestation}`);
  }
  if (analysis.languageAnalysis?.riskCopy?.length) {
    redFlags.push(...analysis.languageAnalysis.riskCopy.slice(0, 5));
  }
  for (const cap of (analysis.caps || [])) {
    redFlags.push(`评分上限：${cap.reason}，最高 ${cap.cap} 分`);
  }

  let introTopics = pairCompat?.introTopics || [];
  if (!introTopics.length && pairCompat?.dimensionBreakdown?.length) {
    const mid = pairCompat.dimensionBreakdown.find((d) => d.fit === '可磨合' || d.fit === '尚可');
    if (mid) introTopics = [`可聊「${mid.label}」相关话题，双方得分 ${mid.scoreA}/${mid.scoreB}，差${mid.diff}分，适合见面试探契合度`];
  }
  introTopics = [
    ...(analysis.priorityQuestions || []),
    ...introTopics,
  ].slice(0, 6);

  const weights = marriageMatchLogic.MATCH_WEIGHTS;
  const scoreBreakdown = {
    ...breakdown,
    weights,
    weightLabels: Object.fromEntries(Object.entries(weights).map(([k, v]) => [k, formatWeightPct(v)])),
    weighted: {
      hard: breakdown.weighted?.hard ?? null,
      partnerSatisfaction: breakdown.weighted?.partnerSatisfaction ?? null,
      assessment: breakdown.weighted?.assessment ?? null,
      values: breakdown.weighted?.values ?? null,
      relationshipGoal: breakdown.weighted?.relationshipGoal ?? null,
      personality: breakdown.weighted?.personality ?? null,
      lifestyle: breakdown.weighted?.lifestyle ?? null,
      softTags: breakdown.weighted?.softTags ?? null,
      interests: breakdown.weighted?.interests ?? null,
      prefs: breakdown.prefsScore != null ? Math.round(breakdown.prefsScore * 0.15) : null,
      assessmentLegacy: breakdown.assessmentScore != null ? Math.round(breakdown.assessmentScore * 0.20) : null,
      valuesLegacy: breakdown.valuesScore != null ? Math.round(breakdown.valuesScore * 0.20) : null,
    },
    bidirectionalPrefs: prefsResult.bidirectional || null,
    prefFieldBreakdown: prefsResult.fieldBreakdown || null,
    assessmentBlend: pairCompat?.assessmentBlend || null,
    criticalPenalty: criticalResult?.penalty || 0,
    totalPenalty: breakdown.totalPenalty || 0,
    caps: analysis.caps || [],
    hardScreenStatus: analysis.hardScreen?.status || '',
    confidence: analysis.completeness?.confidence || '中',
    precision: analysis.precision || null,
    assessmentReadiness: analysis.assessmentReadiness || null,
  };

  const uniqueWhy = [...new Set(whyRecommended)].slice(0, 9);
  const uniqueRedFlags = [...new Set(redFlags)].slice(0, 9);
  const standardReport = buildStandardMatchReport(
    a,
    b,
    prefsResult,
    criticalResult,
    pairCompat,
    breakdown,
    analysis,
    { whyRecommended: uniqueWhy, redFlags: uniqueRedFlags }
  );

  return {
    whyRecommended: standardReport.advantages.length ? standardReport.advantages : uniqueWhy,
    redFlags: standardReport.risks.length ? standardReport.risks : uniqueRedFlags,
    introTopics,
    scoreBreakdown,
    matchmakerNotes: pairCompat?.matchmakerNotes || '',
    recommendationLevel: analysis.recommendationLevel || '',
    confidence: analysis.completeness?.confidence || '中',
    precision: analysis.precision || null,
    assessmentReadiness: analysis.assessmentReadiness || null,
    completeness: analysis.completeness || null,
    hardScreen: analysis.hardScreen || null,
    valuesDimensions: analysis.valuesDimensions || [],
    risks: analysis.risks || [],
    priorityQuestions: analysis.priorityQuestions || [],
    languageAnalysis: analysis.languageAnalysis || null,
    customerIntro: analysis.languageAnalysis?.customerIntro || '',
    recommendationCopy: analysis.languageAnalysis?.recommendationCopy || [],
    riskCopy: analysis.languageAnalysis?.riskCopy || [],
    standardReport,
    reportMarkdown: standardReport.markdown || analysis.reportMarkdown || '',
    detailedReportMarkdown: analysis.reportMarkdown || '',
  };
}

function scorePair(a, b) {
  const pa = a.profile || {};
  const pb = b.profile || {};
  const reasons = [];

  const prefsResult = partnerMatching.scoreBidirectional(a, b);
  const prefsScore = prefsResult.score;
  if (!prefsResult.hardPass) {
    reasons.push('⚠ 择偶硬性条件未完全满足');
  }
  reasons.push(...prefsResult.reasons.slice(0, 4));
  if (prefsResult.warnings.length) {
    reasons.push(...prefsResult.warnings.slice(0, 2).map((w) => `⚠ ${w}`));
  }

  const valuesResult = partnerMatching.scoreValuesFit(a, b);
  let valuesScore = valuesResult.score;
  reasons.push(...valuesResult.reasons.slice(0, 3));

  const criticalResult = partnerMatching.scoreCriticalValues(a, b);
  if (criticalResult.penalty > 0) {
    valuesScore = Math.max(0, valuesScore - Math.round(criticalResult.penalty * 0.4));
    reasons.push(...criticalResult.reasons.slice(0, 2));
    if (criticalResult.warnings.length) {
      reasons.push(...criticalResult.warnings.slice(0, 2).map((w) => `⚠ ${w}`));
    }
  }

  const ageA = getAge(a);
  const ageB = getAge(b);
  if (ageA && ageB) {
    const diff = Math.abs(ageA - ageB);
    if (diff <= 3) reasons.push(`年龄差 ${diff} 岁，较为接近`);
    else if (diff <= 5) reasons.push(`年龄差 ${diff} 岁，可接受`);
    else if (diff > 8) reasons.push(`⚠ 年龄差 ${diff} 岁，需确认双方接受度`);
  }

  const dimA = a.assessment?.dimensions;
  const dimB = b.assessment?.dimensions;
  let pairCompat = null;
  let assessmentScore = null;
  if (dimA && dimB) {
    pairCompat = assessment.buildPairCompatibility(dimA, dimB, {
      nameA: pa.name,
      nameB: pb.name,
      answersA: a.assessment?.answers,
      answersB: b.assessment?.answers,
    });
    assessmentScore = pairCompat.score;
    if (pairCompat.reasons.length) {
      reasons.push(`测评维度：${pairCompat.reasons.join('、')}`);
    }
    if (pairCompat.warnings?.length) {
      reasons.push(`⚠ ${pairCompat.warnings.join('、')}`);
    }
    if (!pairCompat.passesThreshold) {
      reasons.push(`三观契合 ${pairCompat.score}% 未达 ${MIN_DIM_COMPAT}% 推荐线，建议人工复核`);
    }
  } else if (dimA || dimB) {
    assessmentScore = 45;
    reasons.push('一方未完成煤球测评，建议补充后再精准匹配');
  }

  const marriageAnalysis = marriageMatchLogic.buildMarriageMatchAnalysis(a, b, {
    prefsResult,
    valuesResult,
    criticalResult,
    pairCompat,
  });

  const breakdown = {
    prefsScore,
    assessmentScore: marriageAnalysis.assessmentScore ?? assessmentScore,
    valuesScore: marriageAnalysis.valuesScore,
    hardScore: marriageAnalysis.hardScore,
    relationshipGoalScore: marriageAnalysis.relationshipGoalScore,
    personalityScore: marriageAnalysis.personalityScore,
    lifestyleScore: marriageAnalysis.lifestyleScore,
    partnerSatisfactionScore: marriageAnalysis.partnerSatisfactionScore,
    interestScore: marriageAnalysis.interestScore,
    softTagScore: marriageAnalysis.softTagScore,
    weighted: marriageAnalysis.weighted,
    total: marriageAnalysis.finalScore,
    rawTotal: marriageAnalysis.rawTotal,
    totalPenalty: Math.max(0, marriageAnalysis.rawTotal - marriageAnalysis.finalScore),
    scoreCaps: marriageAnalysis.caps,
    hardPass: prefsResult.hardPass && !criticalResult.hardFail && marriageAnalysis.hardScreen?.status !== '明显不通过',
    recommendationLevel: marriageAnalysis.recommendationLevel,
    confidence: marriageAnalysis.completeness?.confidence || '中',
    precisionScore: marriageAnalysis.precision?.precisionScore ?? null,
    evidenceLevel: marriageAnalysis.precision?.evidenceLevel || '',
    rankPriority: marriageAnalysis.precision?.rankPriority ?? null,
    assessmentStatus: marriageAnalysis.assessmentReadiness?.status || 'unknown',
  };

  const matchSuggestion = buildMatchSuggestion(
    a, b, prefsResult, valuesResult, criticalResult, pairCompat, breakdown, marriageAnalysis
  );

  reasons.push(marriageAnalysis.summary);
  reasons.push(`推荐等级：${marriageAnalysis.recommendationLevel}；可信度：${marriageAnalysis.completeness.confidence}`);
  for (const risk of marriageAnalysis.risks.slice(0, 2)) {
    if (risk.level !== '低') reasons.push(`⚠ ${risk.level}风险·${risk.dimension}：${risk.manifestation}`);
  }

  return {
    score: breakdown.total,
    reasons: [...new Set(reasons)].slice(0, 12),
    pairCompat,
    breakdown,
    matchSuggestion,
    marriageAnalysis,
  };
}

async function scorePairResolved(a, b, opts = {}) {
  let scored = scorePair(a, b);
  if (opts.allowLiveLlm === true && aiJudge.isEnabled()) {
    scored = await aiJudge.enhanceScorePair(a, b, scored);
  }
  return scored;
}

/** 规则引擎评分（不含 AI 语言分析），供 AI 解读模块参考 */
function scorePairRuleOnly(a, b) {
  return scorePair(a, b);
}

async function matchPair(memberAId, memberBId, options = {}) {
  // GET 读路径：仅规则引擎评分，禁止 request lifecycle 内调用 partner-ai-judge LLM
  const idA = String(memberAId || '').trim();
  const idB = String(memberBId || '').trim();
  if (!idA || !idB) return { error: '请提供两位会员 ID' };
  if (idA === idB) return { error: '请选择两位不同会员' };

  const a = await members.findMember(idA);
  const b = await members.findMember(idB);
  if (!a) return { error: '会员 A 不存在' };
  if (!b) return { error: '会员 B 不存在' };

  const policy = options.policy || await matchPolicy.readMatchPolicy();
  const force = !!options.force;
  if (!(force && policy.adminOverride)) {
    for (const [member, label] of [[a, '会员 A'], [b, '会员 B']]) {
      const check = matchPolicy.checkMatchEligibility(
        member,
        profileCompleteness(member),
        policy,
        'seeker',
      );
      if (!check.ok) {
        return {
          error: matchPolicy.buildMatchEligibilityError(check, `${label} ${member.profile?.name || ''}`.trim()),
          code: 'MATCH_PROFILE_INCOMPLETE',
          eligibility: check,
          matchPolicy: policy,
        };
      }
    }
  }

  const scored = scorePairRuleOnly(a, b);
  const pubA = members.publicMember(a, { admin: true });
  const pubB = members.publicMember(b, { admin: true });
  const [astroA, astroB] = await Promise.all([
    db.getAstrologyProfile(idA),
    db.getAstrologyProfile(idB),
  ]);

  return {
    ok: true,
    memberA: {
      ...pubA,
      assessment: a.assessment
        ? assessment.enrichAssessment(a.assessment, {
          admin: true,
          partnerPrefs: a.match?.partnerPrefs,
          seekingType: a.match?.seekingType,
          profile: a.profile,
          values: a.values,
        })
        : null,
    },
    memberB: {
      ...pubB,
      assessment: b.assessment
        ? assessment.enrichAssessment(b.assessment, {
          admin: true,
          partnerPrefs: b.match?.partnerPrefs,
          seekingType: b.match?.seekingType,
          profile: b.profile,
          values: b.values,
        })
        : null,
    },
    score: scored.score,
    reasons: scored.reasons,
    breakdown: scored.breakdown,
    dimensionCompat: scored.pairCompat,
    matchSuggestion: scored.matchSuggestion,
    marriageAnalysis: scored.marriageAnalysis || null,
    hardPass: scored.breakdown?.hardPass ?? true,
    astrology: astrology.buildAstrologyMatch(a, b, { a: astroA, b: astroB }),
  };
}

async function suggestMatches(memberId, limit = 8, options = {}) {
  const target = await members.findMember(memberId);
  if (!target) return { error: '会员不存在' };

  const policy = options.policy || await matchPolicy.readMatchPolicy();
  const force = !!options.force;
  const targetPct = profileCompleteness(target);
  const seekerCheck = matchPolicy.checkMatchEligibility(target, targetPct, policy, 'seeker');
  if (!seekerCheck.ok && !(force && policy.adminOverride)) {
    return {
      error: matchPolicy.buildMatchEligibilityError(seekerCheck, target.profile?.name),
      code: 'MATCH_PROFILE_INCOMPLETE',
      eligibility: seekerCheck,
      matchPolicy: policy,
    };
  }

  const pub = members.publicMember(target, { admin: true });
  if (pub.expired) return { error: '该会员已过期，建议先续期' };

  const gender = target.profile?.gender;
  const all = await members.readMembers();
  const candidates = [];
  const blockerCounts = new Map();
  let sameGenderCount = 0;
  let expiredCount = 0;
  let prefRejectedCount = 0;
  let eligibilityRejectedCount = 0;
  for (const m of all) {
    if (m.memberId === memberId) continue;
    if (m.profile?.gender === gender) {
      sameGenderCount += 1;
      continue;
    }
    if (members.publicMember(m).expired) {
      expiredCount += 1;
      continue;
    }
    const prefFailures = partnerMatching.quickPrefFailures(target, m);
    if (prefFailures.length) {
      prefRejectedCount += 1;
      for (const f of prefFailures) {
        const key = `${f.label}：${f.detail}`;
        blockerCounts.set(key, (blockerCounts.get(key) || 0) + 1);
      }
      continue;
    }
    if (!(force && policy.adminOverride)) {
      const candCheck = matchPolicy.checkMatchEligibility(
        m,
        profileCompleteness(m),
        policy,
        'candidate',
      );
      if (!candCheck.ok) {
        eligibilityRejectedCount += 1;
        continue;
      }
    }
    candidates.push(m);
  }

  const astrologyProfiles = await db.listAstrologyProfiles([
    memberId,
    ...candidates.map((m) => m.memberId),
  ]);

  const seekerGrowthCtx = growthSignals.isGrowthMatchEnabled()
    ? await growthSignals.loadMemberGrowthContext(memberId)
    : null;

  const scored = (await Promise.all(candidates.map(async (c) => {
    const result = scorePairRuleOnly(target, c);
    const { score, reasons, pairCompat, breakdown, matchSuggestion, marriageAnalysis } = result;
    const growthDetail = seekerGrowthCtx
      ? growthSignals.computePairGrowthBoostDetailed(seekerGrowthCtx, c)
      : { boost: 0, prefHits: [], memoryHits: [] };
    return {
      member: members.publicMember(c, { admin: true }),
      score,
      reasons,
      breakdown,
      dimensionCompat: pairCompat,
      matchSuggestion,
      marriageAnalysis,
      dimPassesThreshold: pairCompat?.passesThreshold ?? null,
      hardPass: breakdown?.hardPass ?? true,
      aiCorrected: result.aiCorrected || false,
      growthBoost: growthDetail.boost,
      growthDetail,
      astrology: astrology.buildAstrologyMatch(target, c, {
        a: astrologyProfiles.get(memberId),
        b: astrologyProfiles.get(c.memberId),
      }),
    };
  })))
    .filter((s) => {
      if (s.score < MIN_MATCH_SCORE) return false;
      if (s.hardPass === false && s.score < 60) return false;
      if (s.dimPassesThreshold === false && s.score < 60) return false;
      const dimScore = s.dimensionCompat?.score;
      if (dimScore != null && dimScore < 35 && s.score < 62) return false;
      const precisionScore = s.breakdown?.precisionScore ?? s.marriageAnalysis?.precision?.precisionScore ?? 0;
      if (precisionScore < 40 && s.score < 66) return false;
      const minDirection = s.breakdown?.weighted
        ? s.matchSuggestion?.scoreBreakdown?.bidirectionalPrefs?.minDirection
        : s.marriageAnalysis?.precision?.minDirection;
      if (minDirection != null && minDirection < 45 && s.score < 68) return false;
      if (s.matchSuggestion?.recommendationLevel === '不推荐') return false;
      return true;
    })
    .sort((a, b) => {
      if (a.hardPass !== b.hardPass) return (b.hardPass ? 1 : 0) - (a.hardPass ? 1 : 0);
      if (a.dimPassesThreshold !== b.dimPassesThreshold) {
        return (b.dimPassesThreshold ? 1 : 0) - (a.dimPassesThreshold ? 1 : 0);
      }
      const rankScore = (s) => (
        s.score
        + (s.growthBoost || 0)
        + (s.breakdown?.rankPriority ?? s.breakdown?.precisionScore ?? 0) * 0.18
        + assessmentSortRank(s.breakdown?.assessmentStatus) * 2
        + confidenceSortRank(s.breakdown?.confidence) * 1.5
      );
      const diff = rankScore(b) - rankScore(a);
      if (Math.abs(diff) >= 0.5) return diff;
      return b.score - a.score;
    });

  const finalScored = scored.slice(0, limit);

  let biasResult;
  let learningContext;
  try {
    biasResult = await adminMatchLearning.applyLearningBiasToSuggestions(memberId, finalScored);
  } catch (err) {
    console.warn('[suggestMatches] learning bias failed:', err.message || err);
    biasResult = { suggestions: finalScored, preferenceVector: null, rankingMeta: { skipped: true } };
  }
  const rankedSuggestions = biasResult.suggestions || finalScored;
  try {
    learningContext = await adminMatchLearning.buildAdminMatchLearningContext(memberId, target);
  } catch (err) {
    console.warn('[suggestMatches] learning context failed:', err.message || err);
    learningContext = { preferenceVector: null, profileCompleteness: null, learningBiasEnabled: false };
  }
  const seekerName = target.profile?.name || '该会员';
  const suggestionsWithDisplay = rankedSuggestions.map((s) => ({
    ...s,
    displayPack: buildSuggestionDisplayPack(s, seekerName),
  }));

  let suggestionsWithCopilot = suggestionsWithDisplay;
  if (options.skipAi === true) {
    suggestionsWithCopilot = suggestionsWithDisplay.map((s) => ({
      ...s,
      decisionReport: { status: 'disabled' },
    }));
  } else {
    const aiTopN = Math.max(1, Math.min(6, parseInt(options.aiTopN, 10) || 3));
    try {
      suggestionsWithCopilot = await decisionReportService.attachDecisionReports(
        target,
        suggestionsWithDisplay,
        {
          topN: aiTopN,
          forceRegenerate: force,
          scorePairFn: scorePairRuleOnly,
          profileCompleteness: learningContext.profileCompleteness,
        }
      );
    } catch (err) {
      console.warn('[suggestMatches] decision reports failed:', err.message || err);
    }

    try {
      await copilotQueue.enqueueFromSuggestions(memberId, suggestionsWithCopilot, 3);
      copilotQueue.processQueue({ scorePairFn: scorePairRuleOnly }).catch(() => {});
    } catch (err) {
      console.warn('[copilot] queue enqueue failed:', err.message);
    }
  }

  const adminInsights = generateAdminMatchInsights(target, suggestionsWithDisplay, {
    preferenceVector: biasResult.preferenceVector,
    profileCompleteness: learningContext.profileCompleteness,
  });

  return {
    ok: true,
    target: {
      ...pub,
      assessment: target.assessment
        ? assessment.enrichAssessment(target.assessment, {
          admin: true,
          partnerPrefs: target.match?.partnerPrefs,
          seekingType: target.match?.seekingType,
          profile: target.profile,
          values: target.values,
        })
        : null,
    },
    suggestions: suggestionsWithCopilot,
    copilotBrief: decisionReportService.buildCopilotBrief(target, suggestionsWithCopilot, {
      profileCompleteness: learningContext.profileCompleteness,
      preferenceVector: biasResult.preferenceVector || learningContext.preferenceVector,
      adminInsights,
    }),
    growthContext: growthSignals.summarizeGrowthContext(seekerGrowthCtx),
    preferenceVector: biasResult.preferenceVector || learningContext.preferenceVector,
    profileCompleteness: learningContext.profileCompleteness,
    rankingMeta: biasResult.rankingMeta,
    adminInsights,
    matchPolicy: policy,
    seekerEligibility: seekerCheck,
    diagnostics: {
      scanned: all.length,
      sameGender: sameGenderCount,
      expired: expiredCount,
      prefRejected: prefRejectedCount,
      eligibilityRejected: eligibilityRejectedCount,
      candidatePool: candidates.length,
      scoreFiltered: Math.max(0, candidates.length - scored.length),
      minMatchScore: MIN_MATCH_SCORE,
      topBlockers: [...blockerCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([reason, count]) => ({ reason, count })),
    },
    forced: force && policy.adminOverride && !seekerCheck.ok,
  };
}

async function getMemberMatchEligibility(memberId, role = 'seeker') {
  const member = await members.findMember(memberId);
  if (!member) return { error: '会员不存在' };
  const policy = await matchPolicy.readMatchPolicy();
  const completeness = profileCompleteness(member);
  const eligibility = matchPolicy.checkMatchEligibility(member, completeness, policy, role);
  return {
    ok: eligibility.ok,
    memberId,
    role,
    completeness,
    eligibility,
    matchPolicy: policy,
  };
}

function getLatestAssessment(member) {
  const a = member?.assessment;
  if (!a?.dimensions && !a?.rawDimensions) return null;
  if (!a.completedAt && !a.answeredAt && !a.dimensions) return null;
  return a;
}

function getEnrichedAssessment(member) {
  const raw = getLatestAssessment(member);
  if (!raw) return null;
  return assessment.enrichAssessment(raw, { member, admin: true });
}

function analyzePartnerPrefGaps(member) {
  const prefs = partnerMatching.getPartnerPrefs(member);
  const p = member.profile || {};
  const pp = member.match?.partnerPrefs || {};
  const name = p.name || '该会员';
  const scored = [];
  const tags = [];

  const ppFilled = Object.keys(pp).filter((k) => {
    const v = pp[k];
    return v != null && v !== '' && !(Array.isArray(v) && !v.length);
  }).length;

  const push = (priority, text, tag) => {
    scored.push({ priority, text });
    if (tag) tags.push(tag);
  };

  if (prefs.educationMin && !p.education) {
    push(10, `${name} 要求对方学历 ${prefs.educationMin}+，但本人学历未填，择偶打分易失真`, '补本人学历');
  }
  if (prefs.incomeMin && !p.income) {
    push(10, `${name} 设了收入下限 ${prefs.incomeMin}，但本人收入未填`, '补本人收入');
  }
  if ((prefs.heightMin || prefs.heightMax) && !p.height) {
    push(9, `${name} 设了身高区间，但本人身高未填，双向身高匹配不可信`, '补本人身高');
  }
  if (!getAge(member)) {
    push(9, `${name} 出生年/年龄不完整，双向年龄匹配可信度偏低`, '补出生年');
  }
  if (prefs.ageMin == null && prefs.ageMax == null && !member.match?.ageRange) {
    push(8, `${name} 未填写期望年龄，匹配池年龄筛选偏宽`, '补年龄期望');
  } else if (prefs.ageMin == null && prefs.ageMax == null && member.match?.ageRange) {
    push(7, `${name} 年龄期望写在旧字段 ageRange，建议在库内补全 partnerPrefs 上下限`, '补年龄期望');
  }
  if (ppFilled < 3) {
    push(7, `${name} 结构化择偶字段较少（${ppFilled} 项），系统会更依赖测评与三观标签`, '补择偶清单');
  }
  if (!member.values?.hobbies) {
    push(6, `${name} 兴趣爱好未填，共同话题和生活方式加分依据不足`, '补兴趣');
  }
  if (!prefs.cityPreference && !prefs.preferredCities && p.city && member.match?.acceptLongDistance === '不接受') {
    push(6, `${name} 常住 ${p.city} 且不接受异地，但未标注地域偏好`, '补地域偏好');
  }
  if (prefs.acceptMarital === '仅未婚' && p.marital && p.marital !== '未婚') {
    push(8, `${name} 本人婚史为「${p.marital}」，但择偶要求仅未婚，需红娘人工确认`, '核婚史');
  }
  if (prefs.smokingTolerance === '不接受' && p.smoking && p.smoking !== '不吸') {
    push(7, `${name} 本人吸烟「${p.smoking}」，择偶却不接受吸烟，需提前说明`, '核吸烟');
  }
  if (prefs.drinkingTolerance === '不接受' && p.drinking && !/不喝|很少/.test(String(p.drinking))) {
    push(7, `${name} 本人饮酒「${p.drinking}」，择偶却不接受饮酒，需提前说明`, '核饮酒');
  }

  if (ppFilled >= 3) {
    if (!(prefs.personalityPrefs || []).length) {
      push(5, `${name} 已填部分择偶条件，可补性格偏好以提升同频推荐`, '补性格偏好');
    }
    if (!(prefs.niceToHave || []).length) {
      push(4, `${name} 可补充 1～2 项加分项，便于红娘找话题切入点`, '补加分项');
    }
  }

  if (!prefs.heightMin && !prefs.heightMax && ppFilled >= 5) {
    push(3, `${name} 其他条件较完整，身高区间未设时仅作软参考`);
  }
  if (!prefs.incomeMin && ppFilled >= 5) {
    push(2, `${name} 未设收入下限，收入维度不参与择偶硬性打分`);
  }

  scored.sort((a, b) => b.priority - a.priority);
  const gaps = scored.slice(0, 6).map((x) => x.text);
  if (!gaps.length) {
    gaps.push(`${name} 择偶与基础资料较完整，可重点看测评维度与候选双向分`);
  }
  return { gaps, tags: [...new Set(tags)].slice(0, 6) };
}

function buildMemberProfileTips(member) {
  const p = member.profile || {};
  const v = member.values || {};
  const m = member.match || {};
  const name = p.name || '该会员';
  const tips = [];
  const completeness = profileCompleteness(member);

  if (completeness < 55) {
    tips.push(`${name} 资料完成度 ${completeness}%，建议优先补全基础信息、三观与择偶条件`);
  }
  if (!p.wechat) tips.push(`${name} 未填微信，红娘后续沟通需补联系方式`);
  if (!v.personalityDesc) tips.push(`${name} 自我描述为空，匹配推介时缺少个性化素材`);
  if (!v.loveExperience) tips.push(`${name} 未填恋爱经历，真诚与节奏判断依据不足`);
  if (!v.sincerityStyle) tips.push(`${name} 未填真诚期待，同频判断缺少关键锚点`);
  if (!p.workPace) tips.push(`${name} 未填工作节奏，陪伴时间与忙碌度难评估`);
  if (!p.careerLovePriority) tips.push(`${name} 未填事业感情优先级，人生阶段合拍度缺少依据`);
  if (!p.nearTermFocus) tips.push(`${name} 未填近几年轻重心，成家/冲刺窗口需口头确认`);
  if (!v.communicationPace) tips.push(`${name} 未填沟通节奏，「聊得来」依据不足`);
  if (!v.idealRelationship) tips.push(`${name} 未写理想相处，红娘缺少可复述的相处画面`);
  if (!v.hobbies) tips.push(`${name} 未填兴趣爱好，共同话题加分依据不足`);
  if (!p.appearanceType) tips.push(`${name} 未选气质风格，形象匹配只能依赖照片`);
  if (!getEnrichedAssessment(member)) {
    tips.push(`${name} 尚未完成煤球三观测评，精准匹配与洞察会偏弱`);
  }
  if (!m.seekingType) tips.push(`${name} 未填交往目标，红娘推人前需先确认意向`);
  if (m.acceptLongDistance === '不接受' && !p.city) {
    tips.push(`${name} 不接受异地但未填常住城市，地域策略需人工确认`);
  }
  if (members.publicMember(member).expired) {
    tips.push(`${name} 会员已过期，牵线前需续期`);
  }
  if (tips.length === 0) {
    tips.push(`${name} 基础资料较完整，可结合测评页「主理人参考」查看匹配洞察`);
  }
  return tips.slice(0, 6);
}

function analyzeDimensionInsights(member) {
  const assess = getEnrichedAssessment(member);
  if (!assess?.dimensions) {
    return { notes: ['尚未完成煤球测评，维度互补分析不可用'], tags: ['催测评'] };
  }
  const notes = [];
  const tags = [];

  if (assess.meiqiuType?.name) {
    notes.push(`煤球类型 · ${assess.meiqiuType.name}（${assess.meiqiuType.code || '—'}）`);
    tags.push(assess.meiqiuType.name);
  }

  const modules = assess.adminView?.eightModules || assess.report?.eightModules || [];
  for (const mod of modules.slice(0, 4)) {
    const hint = mod.summary || (mod.items && mod.items[0]) || (mod.sections && mod.sections[0]?.text);
    if (hint) notes.push(`${mod.title} · ${String(hint).slice(0, 56)}`);
  }

  const domains = assess.adminView?.valueDomains || assess.valueProfile?.domains || [];
  for (const d of domains.filter((x) => x.score >= 68).slice(0, 2)) {
    tags.push(d.label);
  }

  const dims = assess.dimensions;
  const sorted = assessment.DIMENSIONS
    .map((k) => ({
      key: k,
      label: assessment.DIMENSION_LABELS[k],
      score: dims[k] ?? 0,
    }))
    .sort((a, b) => b.score - a.score);
  const tops = sorted.slice(0, 2);
  for (const d of tops) {
    if (!tags.includes(d.label)) notes.push(`突出维度 · ${d.label} ${d.score} 分`);
  }
  const lows = sorted.filter((d) => d.score < 42).slice(0, 1);
  if (lows.length) {
    notes.push(`偏低维度 · ${lows[0].label} ${lows[0].score}，适合找互补型`);
  }

  return { notes: notes.slice(0, 6), tags: [...new Set(tags)].slice(0, 6) };
}

function buildOutreachTagsFromSuggestion(s) {
  const tags = [];
  const p = s.member?.profile || {};
  if (p.city) tags.push(p.city);
  if (p.education) tags.push(p.education);
  const why = (s.matchSuggestion?.whyRecommended || [])[0] || '';
  if (/双向择偶/.test(why)) tags.push('双向择偶达标');
  if (s.breakdown?.assessmentScore >= 70) tags.push('测评契合高');
  if (s.hardPass === false) tags.push('硬性待核');
  return tags.slice(0, 4);
}

function buildPreferenceInsights(member) {
  const prefs = partnerMatching.getPartnerPrefs(member);
  const values = member.values || {};
  const match = member.match || {};
  const caresAbout = [];
  const bonusPoints = [];
  const mustConfirm = [];

  if (match.seekingType) caresAbout.push(`交往目标：${match.seekingType}`);
  if (prefs.ageMin != null || prefs.ageMax != null) {
    caresAbout.push(`年龄 ${prefs.ageMin ?? '?'}-${prefs.ageMax ?? '?'} 岁`);
  }
  if (prefs.heightMin || prefs.heightMax) {
    caresAbout.push(`身高 ${prefs.heightMin ?? '?'}-${prefs.heightMax ?? '?'} cm`);
  }
  if (prefs.educationMin) caresAbout.push(`学历 ${prefs.educationMin} 及以上`);
  if (prefs.incomeMin) caresAbout.push(`收入 ${prefs.incomeMin} 及以上`);
  if (prefs.cityPreference) caresAbout.push(`地域偏好：${prefs.cityPreference}`);
  else if (prefs.preferredCities) caresAbout.push(`期望城市：${prefs.preferredCities}`);
  if (prefs.acceptMarital && !partnerMatching.isOpenPreference(prefs.acceptMarital)) caresAbout.push(`婚史要求：${prefs.acceptMarital}`);
  if (prefs.smokingTolerance && !partnerMatching.isOpenPreference(prefs.smokingTolerance)) caresAbout.push(`吸烟容忍：${prefs.smokingTolerance}`);
  if (prefs.drinkingTolerance && !partnerMatching.isOpenPreference(prefs.drinkingTolerance)) caresAbout.push(`饮酒容忍：${prefs.drinkingTolerance}`);
  if (prefs.housingPref && !partnerMatching.isOpenPreference(prefs.housingPref)) caresAbout.push(`住房偏好：${prefs.housingPref}`);
  if (prefs.carPref && !partnerMatching.isOpenPreference(prefs.carPref)) caresAbout.push(`车辆偏好：${prefs.carPref}`);
  if (match.wantChildren) caresAbout.push(`生育观念：${match.wantChildren}`);
  if (match.acceptLongDistance) caresAbout.push(`异地接受度：${match.acceptLongDistance}`);
  if ((prefs.personalityPrefs || []).length) {
    caresAbout.push(`性格偏好：${prefs.personalityPrefs.join('、')}`);
  }
  if (values.hobbies) caresAbout.push(`兴趣爱好：${String(values.hobbies).slice(0, 60)}`);

  if (prefs.educationMin) mustConfirm.push(`对方需满足：学历 ${prefs.educationMin}+`);
  if (prefs.incomeMin) mustConfirm.push(`对方需满足：收入 ${prefs.incomeMin}+`);
  if (prefs.acceptMarital === '仅未婚') mustConfirm.push('婚史仅接受未婚');
  if (prefs.acceptPartnerChildren === '不接受') mustConfirm.push('子女情况需提前确认');
  if (prefs.smokingTolerance === '不接受') mustConfirm.push('吸烟习惯需提前确认');
  if (prefs.drinkingTolerance === '不接受') mustConfirm.push('饮酒习惯需提前确认');
  if (prefs.housingPref && prefs.housingPref === '自有') mustConfirm.push('住房偏好要求自有，需提前确认');
  if (prefs.carPref && prefs.carPref === '须有') mustConfirm.push('车辆偏好要求须有，需提前确认');

  if (values.hobbies) bonusPoints.push(`兴趣/话题加分：${String(values.hobbies).slice(0, 60)}`);
  for (const t of (prefs.niceToHave || []).slice(0, 6)) bonusPoints.push(t);
  if ((prefs.occupationPrefs || []).length) bonusPoints.push(`单位性质偏好：${employmentType.formatOccupationPrefList(prefs.occupationPrefs)}`);
  for (const t of (values.personalityTags || []).slice(0, 4)) {
    bonusPoints.push(`自身标签「${t}」，可找互补或同频对象`);
  }
  if (match.marriagePlan) bonusPoints.push(`婚姻规划：${match.marriagePlan}`);

  return {
    caresAbout: caresAbout.slice(0, 10),
    bonusPoints: bonusPoints.slice(0, 8),
    mustConfirm: [...new Set(mustConfirm)].slice(0, 8),
  };
}

function buildHowToRecommend(member, dim, assess, prefInsights, suggestions) {
  const name = member.profile?.name || '该会员';
  const strengths = [];
  const avoid = [];
  const enriched = assess?.adminView ? assess : getEnrichedAssessment(member);

  if (enriched?.meiqiuType?.name) {
    strengths.push(`煤球类型 ${enriched.meiqiuType.name}（${enriched.meiqiuType.code || '—'}），介绍时可先讲「${enriched.meiqiuType.tagline || '同频底色'}」`);
  } else if (enriched?.dimensions) {
    const dims = enriched.dimensions;
    const sorted = assessment.DIMENSIONS
      .map((k) => ({ label: assessment.DIMENSION_LABELS[k], score: dims[k] ?? 0 }))
      .sort((a, b) => b.score - a.score);
    for (const t of sorted.slice(0, 2)) {
      strengths.push(`突出 ${t.label}（${t.score} 分）`);
    }
  } else {
    strengths.push('尚未完成测评，可先以硬件条件与自述亮点切入');
  }

  const modules = enriched?.adminView?.eightModules || [];
  const attraction = modules.find((m) => m.key === 'attraction');
  if (attraction?.summary || attraction?.items?.length) {
    strengths.push(`同频吸引力 · ${attraction.summary || attraction.items[0]}`.slice(0, 72));
  }

  const tags = member.values?.personalityTags || [];
  if (tags.length) {
    strengths.push(`人格标签 ${tags.slice(0, 4).join('、')}，适合作为破冰话题`);
  }

  const topLine = suggestions[0];
  if (topLine?.matchSuggestion?.whyRecommended?.length) {
    strengths.push(`当前最佳匹配方向：${topLine.matchSuggestion.whyRecommended[0]}`);
  }

  for (const r of (prefInsights.mustConfirm || []).slice(0, 3)) {
    avoid.push(`硬性要求「${r}」未确认前不要强推`);
  }
  if (member.match?.acceptLongDistance === '不接受') {
    avoid.push('非同城且双方均不接受异地的安排');
  }
  for (const note of (dim.notes || [])) {
    if (/偏低维度/.test(note)) {
      avoid.push(`${note.replace('偏低维度 · ', '避免同质型：')}的对象`);
    }
  }
  for (const s of suggestions.slice(0, 2)) {
    for (const f of (s.matchSuggestion?.redFlags || []).slice(0, 2)) {
      const line = `对 ${s.member?.profile?.name || '候选'}：${f}`;
      if (!avoid.includes(line)) avoid.push(line);
    }
  }

  const seeking = member.match?.seekingType || '认真交往';
  let introAngle = `以「${seeking}」为基调，先呈现 ${name} 的煤球画像`;
  if (enriched?.adminView?.summaryForMatchmaker) {
    introAngle += `（${String(enriched.adminView.summaryForMatchmaker).slice(0, 48)}…）`;
  }
  introAngle += '，再说明与候选的同频点';
  if (prefInsights.caresAbout.length) {
    introAngle += `；介绍前务必确认候选满足：${prefInsights.caresAbout.slice(0, 2).join('、')}`;
  }

  return {
    strengths: strengths.slice(0, 5),
    introAngle,
    avoid: avoid.slice(0, 5),
  };
}

function buildMatchingGuide(member, dim, assess, suggestions) {
  const p = member.profile || {};
  const name = p.name || '该会员';
  const prefs = partnerMatching.getPartnerPrefs(member);
  const poolFilters = [];
  const prioritize = [];
  const conversationTopics = [];
  const steps = [];

  const oppGender = p.gender === '男' ? '女' : p.gender === '女' ? '男' : '异性';
  poolFilters.push(`性别：${oppGender}`);
  if (prefs.ageMin != null || prefs.ageMax != null) {
    poolFilters.push(`年龄 ${prefs.ageMin ?? '?'}-${prefs.ageMax ?? '?'} 岁`);
  }
  if (p.city) {
    if (prefs.cityPreference === '同城' || member.match?.acceptLongDistance === '不接受') {
      poolFilters.push(`城市：${p.city}（同城优先）`);
    } else if (prefs.cityPreference) {
      poolFilters.push(`地域：${prefs.cityPreference}${prefs.preferredCities ? `（${prefs.preferredCities}）` : ''}`);
    } else {
      poolFilters.push(`参考常住：${p.city}`);
    }
  }
  if (prefs.educationMin) poolFilters.push(`对方需满足：学历 ${prefs.educationMin}+`);
  if (prefs.incomeMin) poolFilters.push(`对方需满足：收入 ${prefs.incomeMin}+`);
  if (prefs.heightMin || prefs.heightMax) {
    poolFilters.push(`对方需满足：身高 ${prefs.heightMin ?? '?'}-${prefs.heightMax ?? '?'} cm`);
  }
  if (prefs.acceptMarital && !partnerMatching.isOpenPreference(prefs.acceptMarital)) {
    poolFilters.push(`婚史：${prefs.acceptMarital}`);
  }

  suggestions.slice(0, 3).forEach((s, i) => {
    const nm = s.member?.profile?.name || s.member?.memberId;
    const bd = s.breakdown || {};
    const why = (s.matchSuggestion?.whyRecommended || [])[0] || '';
    prioritize.push(`#${i + 1} ${nm}（${s.score} 分）— 择偶 ${bd.prefsScore ?? '—'} / 测评 ${bd.assessmentScore ?? '—'}${why ? `；${why}` : ''}`);
  });
  if (!prioritize.length) {
    prioritize.push(`${name} 库内暂无达线候选，建议放宽年龄/地域或补全择偶条件后重跑`);
  }

  if (assess?.dimensions) {
    const dims = assess.dimensions;
    const tops = assessment.DIMENSIONS
      .map((k) => ({ key: k, label: assessment.DIMENSION_LABELS[k], score: dims[k] ?? 0 }))
      .sort((a, b) => b.score - a.score);
    for (const t of tops.slice(0, 3)) {
      conversationTopics.push(`${t.label}（${t.score} 分）：可聊相关生活场景，观察对方是否同频`);
    }
    const romantic = dims.romantic ?? 50;
    const pragmatic = dims.pragmatic ?? 50;
    if (Math.abs(romantic - pragmatic) >= 22) {
      conversationTopics.push(`浪漫 ${romantic} vs 务实 ${pragmatic}：面谈时区分「感性需求」与「现实底线」`);
    }
  }
  for (const s of suggestions.slice(0, 1)) {
    for (const t of (s.matchSuggestion?.introTopics || [])) {
      if (!conversationTopics.includes(t)) conversationTopics.push(t);
    }
  }
  for (const note of (dim.notes || []).slice(0, 2)) {
    if (!conversationTopics.includes(note)) conversationTopics.push(note);
  }

  steps.push(`核对 ${name} 的资料完成度与择偶缺口，先补再推`);
  steps.push(`筛选池：${poolFilters.slice(0, 4).join(' · ')}`);
  steps.push('跑双向择偶分：双方 hardPass 均达标再进入推荐池');
  steps.push(`结合 ${name} 的十四维测评：优先「维度相近」或「互补可磨合」组合`);
  steps.push(`见面前用「如何推荐 ${name}」话术铺垫，并核对硬性要求`);

  return {
    poolFilters: poolFilters.slice(0, 8),
    prioritize: prioritize.slice(0, 4),
    conversationTopics: conversationTopics.slice(0, 6),
    steps: steps.slice(0, 5),
  };
}

function pickSuggestionHighlight(suggestion) {
  const ms = suggestion?.matchSuggestion || {};
  const why = ms.whyRecommended || [];
  const generic = /^(从现有资料看，)?综合匹配 \d+ 分|^硬性条件完全满足/;
  const picked = why.find((r) => r && !generic.test(String(r).trim()));
  if (picked) return picked;
  const pref = why.find((r) => /双向择偶|硬性条件|测评契合|价值观|相近|契合|符合|达标/.test(String(r)));
  if (pref) return pref;
  return why[0] || (suggestion.reasons || []).find((r) => !String(r).startsWith('⚠')) || '';
}

function buildLearningInsightFromBias(suggestion) {
  const parts = [];
  if (suggestion.learningBias >= 0.08) parts.push('与学习偏好向量契合');
  if (suggestion.rankDelta > 0) parts.push(`展示顺位上调 ${suggestion.rankDelta}（规则分不变）`);
  else if (suggestion.rankDelta < 0) parts.push(`同分桶内让步 ${Math.abs(suggestion.rankDelta)} 位`);
  if (suggestion.growthBoost > 0) parts.push(`成长信号 +${Math.round(suggestion.growthBoost * 100)}%`);
  return parts.join(' · ');
}

function pickEffectiveRecommendationReasons(suggestion) {
  const ms = suggestion?.matchSuggestion || {};
  const la = ms.languageAnalysis || {};
  const pool = [
    la.overallSummary,
    ...(ms.recommendationCopy || []),
    ...(la.recommendationCopy || []),
    ...(ms.standardReport?.advantages || []),
    ...(ms.whyRecommended || []),
  ].map((x) => String(x || '').trim()).filter(Boolean);

  const unique = [...new Set(pool)].filter((line) => !isLowValueReasonLine(line));
  if (unique.length) return unique.slice(0, 3);

  const fallback = pickSuggestionHighlight(suggestion);
  return fallback ? [fallback] : [];
}

function isLowValueReasonLine(line) {
  const s = String(line || '').trim();
  if (!s || s.length < 6) return true;
  if (/^(从现有资料看，)?综合匹配 \d+ 分/.test(s)) return true;
  if (/^推荐等级：|^可信度：/.test(s)) return true;
  if (/^硬性条件完全满足/.test(s)) return true;
  if (/^硬性条件方面：/.test(s)) return true;
  if (/^生活方式方面：系统评估/.test(s)) return true;
  if (/^相处模式方面：系统评估/.test(s)) return true;
  if (/^双向软偏好方面：/.test(s)) return true;
  if (/^可以这样介绍：/.test(s)) return true;
  if (/仅作为日常话题辅助/.test(s)) return true;
  if (/^测评契合 \d+%：/.test(s)) return true;
  if (/分：.*证据：/.test(s)) return true;
  return false;
}

function pickEffectiveRisks(suggestion) {
  const ms = suggestion?.matchSuggestion || {};
  const la = ms.languageAnalysis || {};
  return uniqueRiskTexts([
    ...(ms.riskCopy || []),
    ...(la.riskCopy || []),
    ...(ms.redFlags || []),
  ], 2);
}

function buildSuggestionDisplayPack(suggestion, seekerName) {
  const ms = suggestion?.matchSuggestion || {};
  const bd = suggestion?.breakdown || {};
  return {
    highlight: pickSuggestionHighlight(suggestion),
    effectiveReasons: pickEffectiveRecommendationReasons(suggestion),
    effectiveRisks: pickEffectiveRisks(suggestion),
    prefOverlap: buildCandidatePrefOverlap(suggestion, seekerName),
    dimensions: {
      prefs: bd.prefsScore,
      assessment: bd.assessmentScore,
      values: bd.valuesScore,
      hard: bd.hardScore,
      precision: bd.precisionScore,
      personality: bd.personalityScore,
      lifestyle: bd.lifestyleScore,
    },
    recommendationLevel: ms.recommendationLevel || bd.recommendationLevel || '',
    confidence: ms.confidence || bd.confidence || '',
    evidenceLevel: bd.evidenceLevel || ms.precision?.evidenceLevel || '',
    introTopics: (ms.introTopics || []).slice(0, 3),
    growthHits: [
      ...(suggestion.growthDetail?.prefHits || []),
      ...(suggestion.growthDetail?.memoryHits || []),
    ].slice(0, 4),
    learningInsight: buildLearningInsightFromBias(suggestion),
    engineRank: suggestion.engineRank,
    displayRank: suggestion.displayRank,
    rankDelta: suggestion.rankDelta,
    learningBias: suggestion.learningBias,
  };
}

function buildCandidatePrefOverlap(suggestion, seekerName) {
  const nameB = suggestion.member?.profile?.name || '对方';
  const ms = suggestion.matchSuggestion || {};
  const bullets = [];
  const bid = ms.scoreBreakdown?.bidirectionalPrefs;
  if (bid) {
    bullets.push(`双向择偶 ${bid.seekerToCandidate}%（${seekerName}→${nameB}）/ ${bid.candidateToSeeker}%（${nameB}→${seekerName}）`);
  }
  const prefReasons = (ms.whyRecommended || []).filter((r) =>
    /符合|达标|契合|满足|年龄|身高|学历|收入|城市|性格|双向|硬性|加分|相近|同样/.test(r)
  );
  for (const r of prefReasons.slice(0, 4)) {
    if (!bullets.includes(r)) bullets.push(r);
  }
  for (const f of (ms.redFlags || [])) {
    if (/择偶|学历|年龄|身高|收入|婚史|硬性|双向|差距|冲突/.test(f)) {
      const line = `对方需满足 / 注意：${f}`;
      if (!bullets.includes(line)) bullets.push(line);
    }
  }
  return bullets.slice(0, 6);
}

function generateAdminMatchInsights(member, suggestions = [], extra = {}) {
  const pref = analyzePartnerPrefGaps(member);
  const dim = analyzeDimensionInsights(member);
  const risks = [];
  const completeness = profileCompleteness(member);

  const pv = extra.preferenceVector?.user_preference_vector;
  const learningCompleteness = extra.profileCompleteness;

  if (completeness < 55) risks.push(`资料完成度 ${completeness}%，匹配前建议补全硬件与三观`);
  if (members.publicMember(member).expired) risks.push('会员已过期，牵线前需续期');
  const assess = getEnrichedAssessment(member);
  if (!assess) risks.push('未完成煤球测评，当前推荐主要依赖择偶与三观文本');

  if (pv?.volatility != null && pv.volatility > 0.22) {
    risks.push(`偏好向量波动偏高（${Math.round(pv.volatility * 100)}%），建议结合近期反馈再推`);
  }
  if (learningCompleteness?.score != null && learningCompleteness.score < 0.55) {
    risks.push(`学习画像完整度 ${Math.round(learningCompleteness.score * 100)}%，可引导会员补全偏好反馈`);
  }

  const match = member.match || {};
  if (match.acceptLongDistance === '不接受' && !member.profile?.city) {
    risks.push('不接受异地但未填常住城市，地域策略需人工确认');
  }

  const seekerName = member.profile?.name || '该会员';
  const preferenceInsights = buildPreferenceInsights(member);
  const howToRecommend = buildHowToRecommend(member, dim, assess, preferenceInsights, suggestions);
  const matchingGuide = buildMatchingGuide(member, dim, assess, suggestions);

  const topCandidates = suggestions.slice(0, 3).map((s) => ({
    memberId: s.member?.memberId,
    name: s.member?.profile?.name,
    gender: s.member?.profile?.gender,
    city: s.member?.profile?.city,
    score: s.score,
    engineRank: s.engineRank,
    displayRank: s.displayRank,
    learningBias: s.learningBias,
    rankDelta: s.rankDelta,
    breakdown: s.breakdown,
    hardPass: s.hardPass,
    whyRecommended: s.matchSuggestion?.whyRecommended?.slice(0, 3) || [],
    redFlags: s.matchSuggestion?.redFlags?.slice(0, 3) || [],
    prefOverlap: buildCandidatePrefOverlap(s, seekerName),
    introTopics: s.matchSuggestion?.introTopics?.slice(0, 2) || [],
    outreachTags: buildOutreachTagsFromSuggestion(s),
  }));

  for (const s of suggestions.slice(0, 3)) {
    for (const f of (s.matchSuggestion?.redFlags || []).slice(0, 1)) {
      if (f && !risks.includes(f)) risks.push(f);
    }
  }
  risks.push(...pref.gaps.filter((g) => /硬性|冲突|未完全|偏弱/.test(g)).slice(0, 2));

  const outreachTags = [...new Set([
    ...pref.tags,
    ...dim.tags,
    ...topCandidates.flatMap((c) => c.outreachTags || []),
  ])].slice(0, 8);

  const name = member.profile?.name || '该会员';
  const topLine = topCandidates[0];
  let matchmakerSummary = `${name}：资料 ${completeness}%`;
  if (assess?.completedAt) {
    matchmakerSummary += `，测评已完成（${new Date(assess.completedAt).toLocaleDateString('zh-CN')}）`;
    if (assess.meiqiuType?.name) {
      matchmakerSummary += ` · ${assess.meiqiuType.name}${assess.meiqiuType.code ? ` ${assess.meiqiuType.code}` : ''}`;
    }
  } else {
    matchmakerSummary += '，尚未测评';
  }
  if (topLine) {
    matchmakerSummary += `。当前首推 ${topLine.name || topLine.memberId}（${topLine.score} 分）`;
    const w = topLine.whyRecommended?.[0];
    if (w) matchmakerSummary += ` — ${w}`;
  } else {
    matchmakerSummary += '。库内暂无达线候选，建议先补择偶条件或放宽硬性项';
  }

  return {
    generatedAt: new Date().toISOString(),
    howToRecommend,
    preferenceInsights,
    matchingGuide,
    partnerPrefGaps: pref.gaps,
    dimensionNotes: dim.notes,
    preferenceVector: pv ? {
      communication: pv.communication,
      emotional_sync: pv.emotional_sync,
      initiative: pv.initiative,
      stability: pv.stability,
      attraction_pattern: pv.attraction_pattern,
      confidence: pv.confidence,
      volatility: pv.volatility,
      last_updated: pv.last_updated,
    } : null,
    learningProfileCompleteness: learningCompleteness || null,
    riskFlags: [...new Set(risks)].slice(0, 6),
    outreachTags,
    topCandidates,
    matchmakerSummary,
    profileTips: buildMemberProfileTips(member),
  };
}

async function getMemberAdminInsights(memberId) {
  const member = await members.findMember(memberId);
  if (!member) return { error: '会员不存在' };

  const suggest = await suggestMatches(memberId, 8, { skipAi: true });
  if (suggest.error) return suggest;

  return {
    ok: true,
    memberId,
    insights: generateAdminMatchInsights(member, suggest.suggestions || []),
  };
}

async function getMemberAssessmentReport(memberId) {
  const member = await members.findMember(memberId);
  if (!member) return { error: '会员不存在' };
  const latest = getLatestAssessment(member);
  if (!latest) return { ok: true, assessment: null };
  return {
    ok: true,
    memberId,
    assessment: assessment.enrichAssessment(latest, {
      admin: true,
      partnerPrefs: member.match?.partnerPrefs,
      seekingType: member.match?.seekingType,
      profile: member.profile,
      values: member.values,
    }),
  };
}

async function listRecentMembers(sinceIso, limit = 20, req = null) {
  const user = adminUser(req);
  if (!adminPermissions.hasMemberManageTab(user, 'live')) {
    return { error: '无权查看现场录入', code: 'FORBIDDEN', members: [], stats: null };
  }
  const adminId = String(user?.adminId || '').trim();
  const scopedAdminId = (adminId && adminId !== 'legacy-pin') ? adminId : null;
  const since = sinceIso || null;
  const [stats, list] = await Promise.all([
    db.getRecentMembersStats({ since, registeredByAdminId: scopedAdminId || undefined }),
    db.listRecentMembers({
      since,
      limit,
      registeredByAdminId: scopedAdminId || undefined,
    }),
  ]);
  const feedMembers = list.map((m) => members.publicMember(m));
  const insight = buildLiveFeedRuleInsight(stats);
  const aiTip = getLiveFeedAiTipCached(stats, feedMembers, scopedAdminId);
  scheduleLiveFeedAiTipRefresh(stats, feedMembers, scopedAdminId);
  return {
    members: feedMembers,
    stats,
    insight,
    aiTip,
    since,
  };
}

const liveFeedAiCache = new Map();

function getLiveFeedAiTipCached(stats, members, adminId) {
  const total = stats?.total || 0;
  if (total < 2) return null;
  const cacheKey = `${adminId || 'all'}:${total}:${stats.male}:${stats.female}:${stats.onsite}:${stats.onlineScan}`;
  const cached = liveFeedAiCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 120000) return cached.tip;
  return null;
}

function scheduleLiveFeedAiTipRefresh(stats, members, adminId) {
  const total = stats?.total || 0;
  if (total < 2) return;
  setImmediate(() => {
    maybeLiveFeedAiTip(stats, members, adminId).catch(() => {});
  });
}

function buildLiveFeedRuleInsight(stats) {
  const total = stats?.total || 0;
  if (total === 0) {
    return {
      level: 'idle',
      title: '等待登记',
      text: '展示专属二维码或帮客户现场快速录入，登记将实时出现在此处。',
    };
  }
  const male = stats.male || 0;
  const female = stats.female || 0;
  const known = male + female;
  const malePct = known ? Math.round((male / known) * 100) : 0;
  const femalePct = known ? Math.round((female / known) * 100) : 0;
  const parts = [`共 ${total} 人`];
  if (male || female) parts.push(`男 ${male} / 女 ${female}`);
  if (stats.unknownGender) parts.push(`未填性别 ${stats.unknownGender}`);
  if (stats.onsite || stats.onlineScan) {
    parts.push(`扫码 ${stats.onlineScan || 0} · 现场 ${stats.onsite || 0}`);
  }
  let tip = parts.join(' · ');
  if (known >= 3) {
    if (male >= female * 1.4 && female > 0) {
      tip += '。男性偏多，可优先邀请女嘉宾或调整宣传渠道。';
    } else if (female >= male * 1.4 && male > 0) {
      tip += '。女性偏多，可补充男性嘉宾或加强男性向曝光。';
    } else if (Math.abs(male - female) <= 1) {
      tip += '。男女比例较均衡，适合推进互选环节。';
    }
  }
  if (total >= 5 && stats.today === total) {
    tip += ' 今日登记活跃，建议及时跟进资料审核。';
  }
  return {
    level: 'active',
    title: '现场概况',
    text: tip,
    malePct,
    femalePct,
  };
}

async function maybeLiveFeedAiTip(stats, members, adminId) {
  const total = stats?.total || 0;
  if (total < 2) return null;
  let aiService;
  try {
    aiService = require('./ai-service');
  } catch {
    return null;
  }
  if (!aiService.isConfigured()) return null;

  const cacheKey = `${adminId || 'all'}:${total}:${stats.male}:${stats.female}:${stats.onsite}:${stats.onlineScan}`;
  const cached = liveFeedAiCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 120000) return cached.tip;

  try {
    const result = await aiService.chatJson({
      scene: 'live-registration-insight',
      system: '你是相亲活动现场报名助手。根据 JSON 统计数据，给主理人一句简短、可执行的现场运营建议（60字以内，口语化，不要 markdown）。返回 JSON：{"tip":"..."}',
      user: JSON.stringify({
        total: stats.total,
        male: stats.male,
        female: stats.female,
        unknownGender: stats.unknownGender,
        onsite: stats.onsite,
        onlineScan: stats.onlineScan,
        today: stats.today,
        recentNames: (members || []).slice(0, 6).map((m) => m.profile?.name).filter(Boolean),
      }),
      temperature: 0.4,
      maxTokens: 120,
    });
    if (!result.ok) return null;
    const tip = String(result.data?.json?.tip || result.data?.text || '').trim().slice(0, 120);
    if (!tip) return null;
    liveFeedAiCache.set(cacheKey, { tip, at: Date.now() });
    return tip;
  } catch {
    return null;
  }
}

async function quickRegister(body, req) {
  const user = adminUser(req);
  if (!adminPermissions.hasPermission(user, adminPermissions.PERMISSION_KEYS.MEMBERS_CREATE)) {
    return { error: '无权登记会员', code: 'FORBIDDEN' };
  }
  const admin = user;
  const extra = {
    source: '现场录入',
    registrationMode: 'onsite',
    skipRegistrationLinkCheck: true,
  };
  if (admin?.adminId && admin.adminId !== 'legacy-pin') {
    extra.registeredByAdminId = admin.adminId;
    extra.registeredByAdminName = admin.displayName || admin.username || '';
  }
  return members.registerMember({ ...body, ...extra });
}

function maskPhone(phone) {
  const s = String(phone || '').replace(/\s/g, '');
  if (/^1\d{10}$/.test(s)) return `${s.slice(0, 3)}****${s.slice(7)}`;
  if (s.length >= 7) return `${s.slice(0, 2)}****${s.slice(-2)}`;
  return s ? '***' : '—';
}

async function searchMembersByIdSuffix(suffix) {
  const s = String(suffix || '').trim();
  if (s.length !== 5) return { error: '请提供会员号后 5 位' };
  const list = await db.findMembersByIdSuffix(s);
  return {
    count: list.length,
    suffix: s.toUpperCase(),
    members: list.map((m) => {
      const p = m.profile || {};
      const pub = members.publicMember(m);
      return {
        memberId: m.memberId,
        name: p.name || '—',
        gender: p.gender || '—',
        phoneMasked: maskPhone(p.phone),
        registeredAt: m.registeredAt,
        expired: pub.expired,
        tier: m.tier,
      };
    }),
  };
}

function memberSearchSummary(m) {
  const p = m.profile || {};
  const pub = members.publicMember(m);
  return {
    memberId: m.memberId,
    name: p.name || '—',
    gender: p.gender || '—',
    phoneMasked: maskPhone(p.phone),
    registeredAt: m.registeredAt,
    expired: pub.expired,
    tier: m.tier,
  };
}

async function searchMembersByPhone(phone) {
  const normalized = members.sanitizePhone(phone);
  if (!normalized) return { error: '请输入正确的 11 位手机号' };
  const member = await db.findMemberByPhone(normalized);
  if (!member) {
    return { count: 0, phone: normalized, members: [] };
  }
  return {
    count: 1,
    phone: normalized,
    members: [memberSearchSummary(member)],
  };
}

async function searchMembersByPhoneSuffix(suffix) {
  const s = String(suffix || '').trim().replace(/\D/g, '');
  if (!/^\d{4}$/.test(s)) return { error: '请提供手机号后 4 位' };
  const list = await db.findMembersByPhoneSuffix(s);
  return {
    count: list.length,
    phoneSuffix: s,
    members: list.map(memberSearchSummary),
  };
}

function memberToExportRow(member) {
  const pub = enrichMember(member);
  const p = pub.profile || {};
  const v = pub.values || {};
  const match = pub.match || {};
  const partnerPrefs = { ...(match.partnerPrefs || {}) };
  delete partnerPrefs.mustHave;
  const assess = pub.assessment;
  return {
    memberId: pub.memberId,
    name: p.name,
    gender: p.gender,
    birthYear: p.birthYear,
    age: pub.age,
    phone: p.phone,
    wechat: p.wechat,
    city: p.city,
    address: p.address || '',
    hometown: p.hometown,
    height: p.height,
    weight: p.weight,
    education: p.education,
    school: p.school,
    occupation: p.occupation,
    industry: p.industry,
    income: p.income,
    workPace: p.workPace,
    careerLovePriority: p.careerLovePriority,
    nearTermFocus: p.nearTermFocus,
    marital: p.marital,
    children: p.children,
    housing: p.housing,
    car: p.car,
    smoking: p.smoking,
    drinking: p.drinking,
    sleepSchedule: p.sleepSchedule || '',
    dietHabit: p.dietHabit || '',
    fitnessHabit: p.fitnessHabit || '',
    petAttitude: p.petAttitude || '',
    socialHabit: p.socialHabit || '',
    photoNote: p.photoNote || '',
    mbti: p.mbti,
    appearanceType: p.appearanceType,
    appearanceTypePrefs: (partnerPrefs.appearanceTypePrefs || []).join('、'),
    personalityTags: (v.personalityTags || []).join('、'),
    profileReviewStatus: pub.meta?.profileReviewStatus || 'pending',
    profileReviewReason: pub.meta?.profileReviewReason || '',
    personalityDesc: v.personalityDesc,
    feelsLovedDesc: v.feelsLovedDesc,
    feelsInsecureDesc: v.feelsInsecureDesc,
    loveExperience: v.loveExperience,
    sincerityStyle: v.sincerityStyle,
    relationshipInsight: v.relationshipInsight,
    idealRelationship: v.idealRelationship,
    hobbies: v.hobbies,
    socialPrefStyle: v.socialPrefStyle,
    socialMeetupPref: v.socialMeetupPref,
    favoriteOfflineActivities: v.favoriteOfflineActivities,
    onlineSocialStyle: v.onlineSocialStyle,
    duoCommModes: v.duoCommModes,
    datingSpendStyle: v.datingSpendStyle,
    socialAvoidPrefs: v.socialAvoidPrefs,
    loveLanguage: v.loveLanguage,
    conflictStyle: v.conflictStyle,
    communicationPace: v.communicationPace,
    familyBoundary: v.familyBoundary,
    moneyStyle: v.moneyStyle,
    seekingType: match.seekingType,
    acceptLongDistance: match.acceptLongDistance,
    marriagePlan: match.marriagePlan,
    wantChildren: match.wantChildren,
    partnerPrefs,
    assessmentSummary: assess?.report?.summaryForMatchmaker
      || assess?.analysis?.loveStyle
      || (assess?.completedAt ? '已完成测评' : ''),
    assessmentScore: assess?.report?.reliabilityScore ?? assess?.analysis?.reliabilityScore ?? '',
    tier: pub.tier,
    planType: pub.planType || pub.meta?.planType || '',
    followStatus: pub.meta?.followStatus || '新登记',
    adminNotes: pub.meta?.adminNotes || '',
    source: pub.meta?.source || '',
    registeredAt: pub.registeredAt,
    expiresAt: pub.expiresAt,
    status: pub.expired ? '已过期' : '有效',
    daysLeft: pub.daysLeft,
    completeness: pub.completeness,
    servicePriorityScore: pub.meta?.servicePriority?.totalScore ?? '',
    servicePriorityStars: pub.meta?.servicePriority?.starsLabel || '',
    servicePriorityReason: pub.meta?.servicePriority?.reason || '',
  };
}

function csvEscape(val) {
  const s = val == null ? '' : String(val);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function membersToCsv(rows) {
  const headers = [
    '会员ID', '姓名', '性别', '出生年', '年龄', '手机', '微信', '城市', '地址', '籍贯',
    '身高', '体重', '学历', '院校', '职业', '单位性质', '收入', '工作节奏', '事业感情优先级', '近几年轻重心', '婚姻', '子女', '住房', '车辆', '吸烟', '饮酒',
    '作息', '饮食', '运动', '宠物', '社交', '照片备注', 'MBTI', '颜值类型',
    '资料审核', '审核说明',
    '人格标签', '自我描述', '感受到被爱', '失望与不安', '恋爱经历', '真诚期待', '过往沉淀', '理想相处', '兴趣',
    '社交偏好', '见面形式偏好', '喜欢的线下活动', '线上社交方式', '相处沟通模式', '派对消费观念', '避雷社交方式',
    '情感表达', '冲突处理', '沟通节奏', '家庭边界', '金钱安排',
    '寻找类型', '接受异地', '婚姻计划', '生育意愿', '期待TA的颜值类型', '择偶偏好JSON', '测评摘要', '测评可靠度',
    '会员等级', '套餐类型', '跟进状态', '管理员备注', '来源', '登记日期', '到期日期', '状态', '剩余天数', '资料完整度',
    '服务优先级', '服务优先级分数', '服务优先级星级', '服务优先级说明',
  ];
  const body = rows.map((r) => [
    r.memberId, r.name, r.gender, r.birthYear, r.age, r.phone, r.wechat, r.city, r.address, r.hometown,
    r.height, r.weight, r.education, r.school, r.occupation, r.industry, r.income, r.workPace, r.careerLovePriority, r.nearTermFocus, r.marital, r.children, r.housing, r.car, r.smoking, r.drinking,
    r.sleepSchedule, r.dietHabit, r.fitnessHabit, r.petAttitude, r.socialHabit, r.photoNote, r.mbti, r.appearanceType,
    r.profileReviewStatus, r.profileReviewReason,
    r.personalityTags, r.personalityDesc, r.feelsLovedDesc, r.feelsInsecureDesc, r.loveExperience, r.sincerityStyle, r.relationshipInsight, r.idealRelationship, r.hobbies,
    r.socialPrefStyle, r.socialMeetupPref, r.favoriteOfflineActivities, r.onlineSocialStyle, r.duoCommModes, r.datingSpendStyle, r.socialAvoidPrefs,
    r.loveLanguage, r.conflictStyle, r.communicationPace, r.familyBoundary, r.moneyStyle,
    r.seekingType, r.acceptLongDistance, r.marriagePlan, r.wantChildren, r.appearanceTypePrefs,
    JSON.stringify(r.partnerPrefs || {}), r.assessmentSummary, r.assessmentScore,
    r.tier, r.planType, r.followStatus, r.adminNotes, r.source, r.registeredAt, r.expiresAt, r.status, r.daysLeft, r.completeness,
    r.servicePriorityScore, r.servicePriorityStars, r.servicePriorityReason,
  ].map(csvEscape).join(','));
  return '\uFEFF' + headers.map(csvEscape).join(',') + '\n' + body.join('\n');
}

async function resolveExportMembers(body = {}, req = null) {
  const memberIds = Array.isArray(body.memberIds)
    ? body.memberIds.map((id) => sanitizeText(id, 32)).filter(Boolean)
    : [];
  if (memberIds.length) {
    const list = [];
    for (const id of memberIds) {
      const m = await members.findMember(id);
      if (m) list.push(m);
    }
    return filterMembersByAdminScope(req, list);
  }

  const filters = applyAdminMemberScope(req, body.filters && typeof body.filters === 'object' ? body.filters : {});
  const all = await members.readMembers();
  const materialsMap = filters.materials
    ? buildMaterialsSummaryMap(await db.listMemberMaterialsForIds(all.map((m) => m.memberId)))
    : null;
  let filtered = applyMemberFilters(all, filters, { materialsMap });
  filtered = filterMembersByAdminScope(req, filtered);

  if (body.scope === 'page') {
    const page = Math.max(1, parseInt(body.page, 10) || 1);
    const pageSize = Math.min(100, Math.max(1, parseInt(body.pageSize, 10) || 20));
    const start = (page - 1) * pageSize;
    filtered = filtered.slice(start, start + pageSize);
  }

  return filtered;
}

async function exportMembers(body = {}, req = null) {
  const user = adminUser(req);
  if (!adminPermissions.hasPermission(user, adminPermissions.PERMISSION_KEYS.MEMBERS_EXPORT)) {
    return { error: '无权导出会员', code: 'FORBIDDEN' };
  }
  const format = body.format === 'json' ? 'json' : 'csv';
  const list = await resolveExportMembers(body, req);
  const rows = list.map(memberToExportRow);
  if (format === 'json') {
    return {
      ok: true,
      format,
      count: rows.length,
      exportedAt: new Date().toISOString(),
      members: rows,
    };
  }
  return {
    ok: true,
    format,
    count: rows.length,
    exportedAt: new Date().toISOString(),
    csv: membersToCsv(rows),
    members: rows,
  };
}

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') inQ = false;
      else cur += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ',') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

function parseCsvText(text) {
  const raw = String(text || '').replace(/^\uFEFF/, '').trim();
  if (!raw) return [];
  const lines = raw.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const headers = parseCsvLine(lines[0]);
  return lines.slice(1).map((line, idx) => {
    const cols = parseCsvLine(line);
    const row = { _row: idx + 2 };
    headers.forEach((h, i) => { row[h.trim()] = cols[i] ?? ''; });
    return row;
  });
}

const IMPORT_HEADER_ALIASES = {
  会员ID: ['memberId', '会员号', 'ID'],
  姓名: ['name', '名字'],
  性别: ['gender', '男女'],
  出生年: ['birthYear', '出生年份'],
  手机: ['phone', '手机号', '联系电话'],
  微信: ['wechat', '微信号'],
  城市: ['city', '所在城市'],
  地址: ['address'],
  籍贯: ['hometown'],
  身高: ['height'],
  体重: ['weight'],
  学历: ['education'],
  院校: ['school', '毕业院校'],
  职业: ['occupation'],
  行业: ['industry'],
  收入: ['income'],
  工作节奏: ['workPace'],
  事业感情优先级: ['careerLovePriority'],
  近几年轻重心: ['nearTermFocus'],
  婚姻: ['marital', '婚姻状况'],
  住房: ['housing'],
  车辆: ['car'],
  MBTI: ['mbti'],
  颜值类型: ['appearanceType'],
  情感表达: ['loveLanguage'],
  冲突处理: ['conflictStyle'],
  沟通节奏: ['communicationPace'],
  家庭边界: ['familyBoundary'],
  金钱安排: ['moneyStyle'],
  恋爱经历: ['loveExperience'],
  真诚期待: ['sincerityStyle'],
  过往沉淀: ['relationshipInsight'],
  理想相处: ['idealRelationship'],
  寻找类型: ['seekingType'],
  接受异地: ['acceptLongDistance'],
  会员等级: ['tier', '等级'],
  套餐类型: ['planType', 'packageType'],
  到期日期: ['expiresAt'],
  来源: ['source'],
  跟进状态: ['followStatus'],
  管理员备注: ['adminNotes'],
};

function pickRowVal(row, ...keys) {
  for (const k of keys) {
    if (row[k] != null && String(row[k]).trim() !== '') return String(row[k]).trim();
  }
  for (const [cn, aliases] of Object.entries(IMPORT_HEADER_ALIASES)) {
    if (keys.includes(cn) || keys.some((x) => aliases.includes(x))) {
      if (row[cn] != null && String(row[cn]).trim() !== '') return String(row[cn]).trim();
      for (const a of aliases) {
        if (row[a] != null && String(row[a]).trim() !== '') return String(row[a]).trim();
      }
    }
  }
  return '';
}

function partnerPrefsFromRow(row) {
  let partnerPrefs = {};
  const ppRaw = pickRowVal(row, '择偶偏好JSON', 'partnerPrefs');
  if (ppRaw) {
    try { partnerPrefs = JSON.parse(ppRaw); } catch (_) {}
  }
  const flatMap = [
    ['ageMin', '择偶年龄最小', 'partnerAgeMin'],
    ['ageMax', '择偶年龄最大', 'partnerAgeMax'],
    ['heightMin', '择偶身高最小', 'partnerHeightMin'],
    ['heightMax', '择偶身高最大', 'partnerHeightMax'],
    ['educationMin', '择偶学历', 'partnerEducationMin'],
    ['incomeMin', '择偶收入', 'partnerIncomeMin'],
    ['cityPreference', '择偶城市', 'partnerCity', 'partnerCityPref'],
    ['preferredCities', '具体城市', 'preferredCities'],
    ['acceptMarital', '接受婚史', 'partnerAcceptMarital'],
    ['acceptPartnerChildren', '接受对方有孩', 'partnerAcceptChildren'],
    ['smokingTolerance', '对方吸烟', 'smokingTolerance'],
    ['drinkingTolerance', '对方饮酒', 'drinkingTolerance'],
    ['housingPref', '对方住房', 'partnerHousingPref'],
    ['carPref', '对方车辆', 'partnerCarPref'],
    ['occupationPrefs', '单位性质偏好', 'partnerOccupationPref', 'partnerOccupationPrefs', 'occupationPrefs'],
    ['personalityPrefs', '期待TA的性格标签', 'partnerPersonalityPrefs'],
    ['niceToHave', '加分项', 'niceToHaveTraits'],
    ['appearanceTypePrefs', '期待TA的颜值类型', '期待他的颜值类型', '期待她的颜值类型', 'appearanceTypePrefs'],
  ];
  for (const [key, ...labels] of flatMap) {
    const v = pickRowVal(row, ...labels);
    if (v) {
      if (key === 'ageMin' || key === 'ageMax' || key === 'heightMin' || key === 'heightMax') {
        const n = parseInt(v, 10);
        if (!isNaN(n)) partnerPrefs[key] = n;
      } else if (key === 'occupationPrefs' || key === 'personalityPrefs' || key === 'niceToHave' || key === 'appearanceTypePrefs') {
        partnerPrefs[key] = v.split(/[、，,]/).map((s) => s.trim()).filter(Boolean);
      } else {
        partnerPrefs[key] = v;
      }
    }
  }
  return partnerPrefs;
}

function csvRowToImportBody(row) {
  const partnerPrefs = partnerPrefsFromRow(row);
  return {
    memberId: pickRowVal(row, '会员ID', 'memberId'),
    name: pickRowVal(row, '姓名', 'name'),
    gender: pickRowVal(row, '性别', 'gender'),
    birthYear: pickRowVal(row, '出生年', 'birthYear'),
    phone: pickRowVal(row, '手机', 'phone'),
    wechat: pickRowVal(row, '微信', 'wechat'),
    city: pickRowVal(row, '城市', 'city'),
    address: pickRowVal(row, '地址', 'address'),
    hometown: pickRowVal(row, '籍贯', 'hometown'),
    height: pickRowVal(row, '身高', 'height'),
    weight: pickRowVal(row, '体重', 'weight'),
    education: pickRowVal(row, '学历', 'education'),
    school: pickRowVal(row, '院校', 'school'),
    occupation: pickRowVal(row, '职业', 'occupation'),
    industry: pickRowVal(row, '单位性质', 'industry') || pickRowVal(row, '行业', 'industry'),
    income: pickRowVal(row, '收入', 'income'),
    workPace: pickRowVal(row, '工作节奏', 'workPace'),
    careerLovePriority: pickRowVal(row, '事业感情优先级', 'careerLovePriority'),
    nearTermFocus: pickRowVal(row, '近几年轻重心', 'nearTermFocus'),
    marital: pickRowVal(row, '婚姻', 'marital'),
    children: pickRowVal(row, '子女', 'children'),
    housing: pickRowVal(row, '住房', 'housing'),
    car: pickRowVal(row, '车辆', 'car'),
    smoking: pickRowVal(row, '吸烟', 'smoking'),
    drinking: pickRowVal(row, '饮酒', 'drinking'),
    mbti: pickRowVal(row, 'MBTI', 'mbti'),
    appearanceType: pickRowVal(row, '颜值类型', 'appearanceType'),
    personalityTags: pickRowVal(row, '人格标签', 'personalityTags').split(/[、，,]/).filter(Boolean),
    personalityDesc: pickRowVal(row, '自我描述', 'personalityDesc'),
    feelsLovedDesc: pickRowVal(row, '感受到被爱', 'feelsLovedDesc'),
    feelsInsecureDesc: pickRowVal(row, '失望与不安', 'feelsInsecureDesc'),
    loveExperience: pickRowVal(row, '恋爱经历', 'loveExperience'),
    sincerityStyle: pickRowVal(row, '真诚期待', 'sincerityStyle'),
    relationshipInsight: pickRowVal(row, '过往沉淀', 'relationshipInsight'),
    idealRelationship: pickRowVal(row, '理想相处', 'idealRelationship'),
    hobbies: pickRowVal(row, '兴趣', 'hobbies'),
    loveLanguage: pickRowVal(row, '情感表达', 'loveLanguage'),
    conflictStyle: pickRowVal(row, '冲突处理', 'conflictStyle'),
    communicationPace: pickRowVal(row, '沟通节奏', 'communicationPace'),
    familyBoundary: pickRowVal(row, '家庭边界', 'familyBoundary'),
    moneyStyle: pickRowVal(row, '金钱安排', 'moneyStyle'),
    seekingType: pickRowVal(row, '寻找类型', 'seekingType'),
    acceptLongDistance: pickRowVal(row, '接受异地', 'acceptLongDistance'),
    marriagePlan: pickRowVal(row, '婚姻计划', 'marriagePlan'),
    wantChildren: pickRowVal(row, '生育意愿', 'wantChildren'),
    partnerPrefs,
    tier: pickRowVal(row, '会员等级', 'tier'),
    expiresAt: pickRowVal(row, '到期日期', 'expiresAt'),
    source: pickRowVal(row, '来源', 'source') || '批量导入',
    meta: {
      followStatus: pickRowVal(row, '跟进状态', 'followStatus') || '新登记',
      adminNotes: pickRowVal(row, '管理员备注', 'adminNotes') || '',
      planType: pickRowVal(row, '套餐类型', 'planType', 'packageType'),
    },
  };
}

function validateImportBody(body, seenPhones) {
  const phone = sanitizeText(body.phone, 20).replace(/\s/g, '');
  if (!phone) return '缺少手机号';
  if (!/^1\d{10}$/.test(phone)) return '手机号无效';
  if (seenPhones.has(phone)) return '文件内手机号重复';
  seenPhones.add(phone);
  if (!sanitizeText(body.name, 32)) return '姓名为空';
  const gender = sanitizeText(body.gender, 4);
  if (!['男', '女'].includes(gender)) return '性别无效（需为男/女）';
  return null;
}

function importTemplateCsv() {
  const headers = [
    '会员ID', '姓名', '性别', '出生年', '手机', '微信', '城市', '地址', '籍贯',
    '身高', '体重', '学历', '院校', '职业', '单位性质', '收入', '婚姻', '子女', '住房', '车辆', '吸烟', '饮酒', 'MBTI', '颜值类型',
    '人格标签', '自我描述', '感受到被爱', '失望与不安', '兴趣', '情感表达', '冲突处理', '家庭边界', '金钱安排',
    '寻找类型', '接受异地', '婚姻计划', '生育意愿',
    '择偶年龄最小', '择偶年龄最大', '择偶身高最小', '择偶身高最大', '择偶学历', '择偶收入', '择偶城市', '具体城市',
    '接受婚史', '接受对方有孩', '对方吸烟', '对方饮酒', '对方住房', '对方车辆', '单位性质偏好', '期待TA的性格标签', '加分项', '期待TA的颜值类型',
    '择偶偏好JSON',
    '会员等级', '套餐类型', '跟进状态', '管理员备注', '来源', '到期日期',
  ];
  const sample = [
    '', '张三', '男', '1992', '13800138000', 'zhang_wx', '太原', '', '山西',
    '175', '70', '本科', '', '工程师', '互联网', '20-30万', '未婚', '无', '自有', '有', '不吸烟', '社交场合', 'INFJ', '阳光清爽型',
    '开朗、稳重', '真诚负责，愿意沟通', '被认真倾听、被记得细节', '长期冷处理、承诺变卦', '阅读、跑步', '行动照顾', '先冷静再复盘', '尊重父母但保持边界', '重大支出一起商量',
    '以结婚为前提交往', '短期可以', '1-2年内', '想要',
    '28', '35', '165', '180', '本科', '15万+', '同城', '太原',
    '仅未婚', '看情况', '不接受', '社交可', '自有', '须有', '国企/事业单位', '真诚、稳重', '爱运动、会沟通', '甜美可爱型、清纯气质型',
    '',
    '体验会员', '单次体验', '新登记', '', '批量导入', '',
  ];
  return '\uFEFF' + headers.map(csvEscape).join(',') + '\n' + sample.map(csvEscape).join(',') + '\n';
}

async function importMembers(payload = {}, req = null) {
  const user = adminUser(req);
  if (!adminPermissions.hasPermission(user, adminPermissions.PERMISSION_KEYS.MEMBERS_IMPORT)) {
    return { error: '无权导入会员', code: 'FORBIDDEN' };
  }
  let rows = [];
  if (Array.isArray(payload.members)) {
    rows = payload.members;
  } else if (typeof payload.csv === 'string') {
    rows = parseCsvText(payload.csv);
  } else if (typeof payload.text === 'string') {
    rows = parseCsvText(payload.text);
  } else {
    return { error: '请提供 members 数组或 CSV 文本' };
  }
  if (!rows.length) return { error: '没有可导入的数据行' };

  const dryRun = !!payload.dryRun;
  const results = { success: 0, failed: [], updated: 0, created: 0, dryRun, preview: [] };
  const seenPhones = new Set();

  for (let i = 0; i < rows.length; i++) {
    const raw = rows[i];
    const rowNum = raw._row || i + 1;
    const body = raw.phone || raw.name ? raw : csvRowToImportBody(raw);
    const reason = validateImportBody(body, seenPhones);
    const previewItem = {
      row: rowNum,
      status: reason ? 'error' : 'ok',
      reason: reason || '',
      name: body.name,
      phone: body.phone,
      gender: body.gender,
      city: body.city,
    };
    if (results.preview.length < 10) results.preview.push(previewItem);

    if (reason) {
      results.failed.push({ row: rowNum, reason, data: body });
      continue;
    }

    if (dryRun) {
      results.success++;
      continue;
    }
    const result = await members.adminImportMember(body);
    if (result.error) {
      results.failed.push({ row: rowNum, reason: result.error, data: body });
      if (results.preview.length <= 10) {
        const last = results.preview[results.preview.length - 1];
        if (last && last.row === rowNum) {
          last.status = 'error';
          last.reason = result.error;
        }
      }
    } else {
      results.success++;
      if (result.updated) results.updated++;
      else results.created++;
    }
  }

  return { ok: true, ...results, total: rows.length };
}

function vagueAgeLabel(age) {
  if (!age || age < 18) return '适龄';
  const decade = Math.floor(age / 10) * 10;
  return `${decade}代`;
}

function preciseAgeLabel(age) {
  const n = Number(age);
  if (!Number.isFinite(n) || n < 18) return '';
  return `${Math.floor(n)}\u5c81`;
}

function blurOccupation(occupation) {
  const s = String(occupation || '').trim();
  if (!s) return '职业保密';
  if (s.length <= 1) return `${s}*`;
  return `${s.slice(0, 1)}**`;
}

function blurEducation(education) {
  const s = String(education || '').trim();
  if (!s) return '学历保密';
  if (s.length <= 2) return `${s.slice(0, 1)}*`;
  return `${s.slice(0, 2)}*`;
}

const PROFILE_MATCH_MIN = 60;

const TEASER_HOOK_BY_DIM = {
  familyOriented: ['都想认真一点 · 不爱随便消耗', '安稳感同频 · 适合慢慢走近'],
  traditional: ['底线都清楚 · 相处更踏实', '对承诺不含糊 · 关系感很稳'],
  stable: ['节奏都偏稳 · 靠近不费力', '都吃稳定陪伴 · 不用反复猜'],
  communicative: ['有话能聊开 · 误会不容易过夜', '表达频道接近 · 沟通不绕弯'],
  romantic: ['都在意细节 · 小心动能被接住', '心动方式对味 · 会记得小期待'],
  pragmatic: ['都看重靠谱 · 喜欢落到行动', '现实感接近 · 相处更安心'],
  adventurous: ['都需要新鲜空气 · 聊天不闷', '生活半径接近 · 一起试试也自然'],
  independent: ['都懂边界 · 靠近也有呼吸感', '独立但不疏远 · 相处有分寸'],
};

const TEASER_HOOK_FALLBACKS = [
  '合拍感很自然 · 值得聊聊',
  '节奏对得上 · 靠近不费劲',
  '底色相近 · 聊起来会舒服',
  '不用硬凑 · 有继续了解的空间',
  '同频感在线 · 可以多看一眼',
  '慢慢聊 · 可能会有惊喜',
];

const TEASER_CTA_HINTS = [
  '有一点心动，就让煤球帮你递句话',
  '不用马上确定，先从认识一下开始',
  '合适的人值得慢慢聊，别急着错过',
];

const DIM_RECOMMEND_PHRASES = {
  familyOriented: [
    '你们都不是随便玩玩的人，认真感能对上',
    '都更看重安稳和长期，相处里会少一点漂浮感',
  ],
  traditional: [
    '你们对边界和承诺都比较在意，不容易把关系弄得含糊',
    '底线感接近，很多原则问题不用反复解释',
  ],
  stable: [
    '都喜欢稳定一点的陪伴，靠近起来没那么累',
    '节奏都偏稳，不需要用忽冷忽热制造心动',
  ],
  communicative: [
    '有事更愿意说开，误会不太容易憋成结',
    '沟通方式接近，彼此的情绪更容易被听见',
  ],
  romantic: [
    '都吃细节和被惦记，小小的回应就能加很多分',
    '心动方式接近，喜欢不是只停在嘴上',
  ],
  pragmatic: [
    '都更看重行动和靠谱感，漂亮话不是唯一答案',
    '现实感接近，聊未来时更容易落到具体生活',
  ],
  adventurous: [
    '都需要一点新鲜感，关系里不会只有重复日常',
    '生活半径搭得上，见面不容易冷场',
  ],
  independent: [
    '都懂得给彼此空间，靠近不会变成压迫',
    '独立感相近，不黏腻，也不冷淡',
  ],
};

const TEASER_REASON_FALLBACKS = [
  '一个慢慢靠近也舒服的人，值得多聊一轮',
  '相处节奏不拧巴，不用刻意找话题',
  '你们的关系底色接近，开始认识不会太费力',
];

const SOFT_TRAIT_BY_DIM = {
  pragmatic: ['理智独立', '择偶看重靠谱'],
  independent: ['理智独立', '慢热不盲从'],
  valueIntegrity: ['有明确底线', '真诚感很强'],
  stable: ['渴望安稳陪伴', '慢热但长情'],
  familyOriented: ['很重感情', '认真看待关系'],
  communicative: ['愿意好好沟通', '不爱冷处理'],
  romantic: ['内心细腻', '期待被惦记'],
  empathy: ['共感力强', '容易替人着想'],
  emotionalStability: ['情绪底盘稳', '相处不拧巴'],
  adventurous: ['有新鲜感', '不喜欢太无聊'],
  conscientiousness: ['责任感强', '说到做到'],
};

const QUESTION_BY_ID = new Map(ASSESSMENT_QUESTIONS.map((q) => [q.id, q]));

const ANSWER_EVIDENCE_PRIORITY = [
  'q05', 'q02', 'q04', 'q06', 'q16',
  'q19', 'q21', 'q28',
  'q41', 'q42', 'q47', 'q48',
  'q53', 'q55', 'q57', 'q58', 'q60',
];

const EVIDENCE_MODULE_LABELS = {
  personality: '靠近方式',
  values: '价值坐标',
  family: '生活规划',
  bottomline: '相处价值',
  habits: '同频习惯',
};

function answerValue(member, qid) {
  const answers = member?.assessment?.answers || {};
  return answers[qid];
}

function choiceLabel(q, val) {
  if (!q || q.type !== 'choice') return '';
  const idx = parseInt(val, 10);
  return q.options?.[idx]?.label || '';
}

function likertLevel(val) {
  const n = parseInt(val, 10);
  if (!Number.isFinite(n)) return null;
  if (n >= 4) return 'high';
  if (n <= 2) return 'low';
  return 'mid';
}

function cleanOptionLabel(label) {
  return String(label || '')
    .replace(/[（）()]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function sameChoiceEvidence(q, label) {
  const v = cleanOptionLabel(label);
  const map = {
    q52: `对孩子期待都落在「${v}」，家庭规划预期比较接近。`,
    q53: `沟通节奏都认同「${v}」。`,
    q54: `异性社交边界都认同「${v}」。`,
    q55: `吵架后处理方式都认同「${v}」。`,
    q56: `朋友金钱往来都认同「${v}」。`,
    q57: `隐私与透明都认同「${v}」。`,
    q58: `承诺与守信都认同「${v}」。`,
    q59: `外人面前评价都认同「${v}」。`,
    q60: `做决定的方式都认同「${v}」。`,
    q61: `日常联系与报备都认同「${v}」。`,
    q62: `分担与照顾都认同「${v}」。`,
  };
  const modLabel = EVIDENCE_MODULE_LABELS[q.module] || '测评';
  return map[q.id] || `你们在「${modLabel}」里都选了「${v}」，具体选择对上了。`;
}

function sameLikertEvidence(q, level) {
  const high = level === 'high';
  const map = {
    q02: high ? '周末都爱热闹社交，见面时气氛容易热起来。' : '都需要独处回血，不适合天天黏在一起。',
    q04: high ? '对方难过时都会先顾情绪，温柔会被接住。' : '都更习惯就事论事，表达感受时需要讲清楚一点。',
    q05: high ? '有分歧都会主动摊开讲，误会不容易过夜。' : '都需要一点缓冲，不适合被逼着立刻表态。',
    q06: high ? '都不太容易内耗，小事不会反复想。' : '遇到压力时都需要被温柔接住，先安抚比讲道理更有用。',
    q16: high ? '对人心都挺有信任感，靠近不需要太多试探。' : '靠近都需要一点时间，急不来反而更稳。',
    q19: high ? '都偏储蓄防守，花钱节奏不容易打架。' : '花钱观都偏享受当下，适合把预算聊具体。',
    q21: high ? '都愿意为生活稳一点而放弃部分冒险。' : '都不排斥尝试新可能，适合一起规划节奏。',
    q28: high ? '都把开心放前面，不太想把日子过成只有 KPI。' : '都愿意为长期目标多投入一点，节奏可以对齐。',
    q41: high ? '都理解不生孩子的选择，生育观比较开放。' : '对生育都有明确倾向，适合早点聊清楚。',
    q42: high ? '都能接受和长辈同住，家庭边界预期接近。' : '都更看重小家庭独立空间，边界感合拍。',
    q47: high ? '都认为生孩子是人生重要阶段，家庭规划同向。' : '都不把生孩子当必修课，可以慢慢对齐节奏。',
    q48: high ? '都希望长辈少插手，小家庭边界比较清晰。' : '都能接受长辈适度参与，家庭角色预期接近。',
  };
  return map[q.id] || '';
}

function buildAnswerEvidence(targetMember, candidateMember, cardIndex = 0) {
  const rows = [];
  ANSWER_EVIDENCE_PRIORITY.forEach((qid, idx) => {
    const q = QUESTION_BY_ID.get(qid);
    if (!q) return;
    const av = answerValue(targetMember, qid);
    const bv = answerValue(candidateMember, qid);
    if (av == null || bv == null || av === '' || bv === '') return;

    if (q.type === 'choice' && String(av) === String(bv)) {
      const label = choiceLabel(q, av);
      if (label) rows.push({ text: sameChoiceEvidence(q, label), weight: 20 - idx, qid });
      return;
    }

    if (q.type === 'likert') {
      const al = likertLevel(av);
      const bl = likertLevel(bv);
      if (al && al === bl && al !== 'mid') {
        const text = sameLikertEvidence(q, al);
        if (text) rows.push({ text, weight: 16 - idx, qid });
      }
    }
  });

  rows.sort((a, b) => b.weight - a.weight);
  if (!rows.length) return [];
  const start = cardIndex % rows.length;
  return rows.slice(start).concat(rows.slice(0, start)).map((r) => r.text);
}

function scoreFramingLabel(score) {
  if (score >= 85) return '适配度极高';
  if (score >= 75) return '越聊越合拍';
  if (score >= 68) return '相处很顺';
  return '值得认识';
}

function adaptLevelLabel(score) {
  if (score >= 85) return '极高';
  if (score >= 75) return '很高';
  if (score >= 68) return '不错';
  return '值得聊聊';
}

function extractTeaserSignals(targetMember, suggestion, candidateOverride = null) {
  const tv = targetMember?.values || {};
  const candidate = candidateOverride || suggestion.member || {};
  const cv = candidate.values || {};
  const tm = targetMember?.match || {};
  const cm = candidate.match || {};
  const breakdown = suggestion.dimensionCompat?.dimensionBreakdown || [];
  const strongDimItems = breakdown
    .filter((d) => d.fit === '相近')
    .sort((a, b) => {
      const avgB = ((b.scoreA || 0) + (b.scoreB || 0)) / 2;
      const avgA = ((a.scoreA || 0) + (a.scoreB || 0)) / 2;
      if (avgB !== avgA) return avgB - avgA;
      return (a.diff || 0) - (b.diff || 0);
    });
  const strongDims = strongDimItems.map((d) => d.label);
  const strongKeys = strongDimItems.map((d) => d.key);
  const score = suggestion.score ?? 0;
  const hobbiesA = splitProfileList(tv.hobbies);
  const hobbiesB = splitProfileList(cv.hobbies);
  const sharedHobbies = hobbiesA.filter((h) => hobbiesB.some((b) => b.includes(h) || h.includes(b)));
  const tagsA = new Set(tv.personalityTags || []);
  const sharedTags = (cv.personalityTags || []).filter((t) => tagsA.has(t));
  const seekingSerious = [tm.seekingType, cm.seekingType].some((s) => /结婚|成家|相亲|长期|稳定/.test(String(s || '')));
  return {
    strongDimItems,
    strongDims,
    strongKeys,
    score,
    sharedHobbies,
    sharedTags,
    seekingSerious,
    targetAge: getAge(targetMember),
    targetTraits: buildAssessmentTraitTags(targetMember?.assessment?.dimensions),
    candidateTraits: buildAssessmentTraitTags(candidate?.assessment?.dimensions),
    answerEvidence: buildAnswerEvidence(targetMember, candidate, 0),
  };
}

function pickTeaserTone(signals, cardIndex) {
  if (signals.seekingSerious || (signals.targetAge != null && signals.targetAge >= 30)) return 'steady';
  if (signals.sharedHobbies.length || signals.sharedTags.length) return 'trendy';
  return cardIndex % 2 === 1 ? 'trendy' : 'gentle';
}

function buildDimPhrase(strongDims) {
  if (strongDims.length >= 2) return `${strongDims[0]}、${strongDims[1]}都很合拍`;
  if (strongDims.length === 1) return `${strongDims[0]}格外一致`;
  return '性格、爱好与三观整体很对味';
}

function buildAssessmentTraitTags(dimensions = {}) {
  const d = dimensions || {};
  const hits = [];
  const add = (cond, key) => {
    if (!cond) return;
    (SOFT_TRAIT_BY_DIM[key] || []).forEach((tag) => {
      if (!hits.includes(tag)) hits.push(tag);
    });
  };
  add((d.pragmatic ?? 0) >= 62, 'pragmatic');
  add((d.independent ?? 0) >= 62, 'independent');
  add((d.valueIntegrity ?? 0) >= 62, 'valueIntegrity');
  add((d.stable ?? 0) >= 62, 'stable');
  add((d.familyOriented ?? 0) >= 62, 'familyOriented');
  add((d.communicative ?? 0) >= 62, 'communicative');
  add((d.romantic ?? 0) >= 62, 'romantic');
  add((d.empathy ?? 0) >= 62, 'empathy');
  add((d.emotionalStability ?? 0) >= 62, 'emotionalStability');
  add((d.adventurous ?? 0) >= 62, 'adventurous');
  add((d.conscientiousness ?? 0) >= 62, 'conscientiousness');
  if (!hits.length) hits.push('慢热不盲从', '择偶看重合拍');
  return hits.slice(0, 4);
}

function buildSharedTraitLine(signals, offset = 0) {
  const shared = (signals.targetTraits || []).filter((t) => (signals.candidateTraits || []).includes(t));
  const left = shared.length ? shared : [...(signals.targetTraits || []), ...(signals.candidateTraits || [])];
  const unique = [...new Set(left)];
  const rotated = unique.length
    ? unique.slice(offset % unique.length).concat(unique.slice(0, offset % unique.length))
    : [];
  const tags = rotated.slice(0, 3);
  return tags.length ? `你们身上都有一点「${tags.join('、')}」的气质` : '';
}

function selectTeaserAxes(signals, cardIndex = 0) {
  const items = signals.strongDimItems?.length
    ? signals.strongDimItems
    : (signals.strongKeys || []).map((key, idx) => ({ key, label: signals.strongDims[idx] || softDimHookLabel(key), fit: '相近' }));
  if (!items.length) return [];
  const start = Math.min(items.length - 1, cardIndex % items.length);
  const rotated = items.slice(start).concat(items.slice(0, start));
  return rotated.slice(0, Math.min(2, rotated.length));
}

function axisIntroText(axis) {
  const map = {
    pragmatic: '都更看重行动和靠谱感，不太会被空话轻易带走',
    independent: '都需要一点自己的空间，靠近也不会变成压迫',
    valueIntegrity: '对真诚和底线的要求接近，原则问题不用反复解释',
    stable: '都喜欢稳定一点的陪伴，不太适合忽冷忽热',
    familyOriented: '都把关系看得比较认真，心态不容易错位',
    traditional: '对承诺和关系边界都比较在意，暧昧不会拖太久',
    communicative: '有事更愿意聊开，误会不容易憋成心结',
    romantic: '都能接住细节里的在意，小期待不容易落空',
    adventurous: '都需要一点新鲜空气，关系里不会只有重复日常',
    empathy: '都比较能感受到对方情绪，温柔会被看见',
    emotionalStability: '情绪节奏接近，相处里不太容易互相拉扯',
    conscientiousness: '责任感都不弱，说出口的事更愿意放在心上',
    socialEnergy: '社交节奏接近，热闹和安静都比较好商量',
    optimism: '看事情的心态接近，遇到小波折也比较能往前走',
  };
  return map[axis?.key] || `${softDimHookLabel(axis?.key)}比较接近，相处里更容易互相理解`;
}

function buildAxisPhrase(signals, cardIndex = 0) {
  const axes = selectTeaserAxes(signals, cardIndex);
  if (!axes.length) return '关系底色比较接近，先聊起来不会太费力';
  if (axes.length === 1) return axisIntroText(axes[0]);
  return `${axisIntroText(axes[0])}；${axisIntroText(axes[1])}`;
}

function trimSentenceEnd(text) {
  return String(text || '').replace(/[。！？!?]+$/g, '');
}

function buildInterestPhrase(signals) {
  if (signals.sharedHobbies.length >= 2) {
    return `兴趣撞上了「${signals.sharedHobbies.slice(0, 2).join('」「')}」`;
  }
  if (signals.sharedHobbies.length === 1) {
    return `都爱「${signals.sharedHobbies[0]}」，共同话题不难找`;
  }
  if (signals.sharedTags.length) {
    return `气质标签「${signals.sharedTags[0]}」同频，笑点和生活喜好都很像`;
  }
  return '生活喜好与相处节奏都很像，完全不用担心尴尬';
}

function buildTeaserIntro(targetMember, suggestion, opts = {}) {
  const signals = extractTeaserSignals(targetMember, suggestion, opts.candidateMember);
  const cardIndex = opts.cardIndex ?? 0;
  const tone = pickTeaserTone(signals, cardIndex);
  const dimPhrase = buildAxisPhrase(signals, cardIndex);
  const traitLine = buildSharedTraitLine(signals, cardIndex);
  const answerLine = (signals.answerEvidence || [])[0];
  const close = '不急着下结论，先轻轻聊一聊就好。';

  if (tone === 'trendy') {
    const interest = buildInterestPhrase(signals);
    return `${trimSentenceEnd(answerLine || interest)}。${dimPhrase}。${traitLine || '你们都更看重真实舒服的关系'}，相处里会比较容易接上话。${close}`;
  }

  if (tone === 'steady') {
    return `${trimSentenceEnd(answerLine || dimPhrase)}。${answerLine ? dimPhrase : (traitLine || '你们都不是很浮的人')}。可以慢慢了解。`;
  }

  const easePart = signals.sharedHobbies.length
    ? '有共同话题，不用很用力地找开场'
    : '相处节奏不拧巴，不用硬凑热闹';
  return `${trimSentenceEnd(answerLine || dimPhrase)}，${answerLine ? easePart : dimPhrase}。${traitLine || '两个人都更看重真实舒服的关系'}，先认识一下很合适。`;
}

function buildCompatibilityHook(breakdown, signals, tone, used, seed) {
  const dimHooks = [];
  const strongDims = breakdown.filter((d) => d.fit === '相近').slice(0, 2);
  if (strongDims.length >= 2) {
    dimHooks.push(`${softDimHookLabel(strongDims[0].key)} · ${softDimHookLabel(strongDims[1].key)} 很合拍`);
  } else if (strongDims.length === 1) {
    dimHooks.push(...(TEASER_HOOK_BY_DIM[strongDims[0].key] || []));
  }
  if (signals.score >= 85) dimHooks.push('合拍感很亮 · 值得认真看看');
  if (tone === 'trendy') dimHooks.push('有话题 · 也有轻松感');
  if (tone === 'steady') dimHooks.push('认真感相近 · 适合慢慢聊');
  let hook = pickUnused(dimHooks, used, seed);
  if (!hook) hook = pickUnused(TEASER_HOOK_FALLBACKS, used, seed);
  if (!hook) hook = TEASER_HOOK_FALLBACKS[seed % TEASER_HOOK_FALLBACKS.length];
  return hook;
}

function softDimHookLabel(key) {
  const map = {
    familyOriented: '安稳期待',
    traditional: '底线感',
    stable: '陪伴节奏',
    communicative: '沟通方式',
    romantic: '心动细节',
    pragmatic: '靠谱感',
    adventurous: '新鲜感',
    independent: '边界感',
    empathy: '柔软感知',
    emotionalStability: '情绪节奏',
    valueIntegrity: '真诚底线',
    conscientiousness: '责任感',
    socialEnergy: '社交节奏',
    optimism: '生活心态',
  };
  return map[key] || '关系底色';
}

function splitProfileList(text) {
  return String(text || '').split(/[、，,\/\s]+/).map((s) => s.trim()).filter((s) => s.length >= 2);
}

function buildRecommendReasons(targetMember, suggestion, opts = {}) {
  const used = opts.used || { reasons: new Set() };
  const cardIndex = opts.cardIndex ?? 0;
  const tv = targetMember?.values || {};
  const candidate = opts.candidateMember || suggestion.member || {};
  const cv = candidate.values || {};
  const tm = targetMember?.match || {};
  const cm = candidate.match || {};
  const tp = targetMember?.profile || {};
  const cp = candidate.profile || {};
  const breakdown = suggestion.dimensionCompat?.dimensionBreakdown || [];
  const candidates = [];

  breakdown.filter((d) => d.fit === '相近').forEach((dim, i) => {
    const phrases = DIM_RECOMMEND_PHRASES[dim.key] || [`${softDimHookLabel(dim.key)}接近，关系里更容易互相理解`];
    const phrase = phrases[(cardIndex + i) % phrases.length];
    candidates.push({ text: phrase, weight: 10 - i });
  });

  const signals = extractTeaserSignals(targetMember, suggestion, opts.candidateMember);
  const traitLine = buildSharedTraitLine(signals, cardIndex);
  (signals.answerEvidence || []).slice(0, 3).forEach((text, i) => {
    candidates.push({ text, weight: 14 - i });
  });
  if (traitLine) {
    candidates.push({ text: `${traitLine}，不是热闹型凑合，是底色上能互相懂`, weight: 11 });
  }

  const tagsA = new Set(tv.personalityTags || []);
  const sharedTags = (cv.personalityTags || []).filter((t) => tagsA.has(t));
  if (sharedTags.length) {
    const tag = sharedTags[0];
    candidates.push({
      text: `人格标签撞上了「${tag}」，气质很合拍`,
      weight: 8,
    });
  }

  const hobbiesA = splitProfileList(tv.hobbies);
  const hobbiesB = splitProfileList(cv.hobbies);
  const sharedHobbies = hobbiesA.filter((h) => hobbiesB.some((b) => b.includes(h) || h.includes(b)));
  if (sharedHobbies.length) {
    candidates.push({
      text: `爱好有交集：${sharedHobbies.slice(0, 2).join('、')}，共同话题不难找`,
      weight: 7,
    });
  }

  if (tm.seekingType && cm.seekingType) {
    if (tm.seekingType === cm.seekingType) {
      candidates.push({ text: `都在找「${tm.seekingType}」，心态不容易错位`, weight: 8 });
    } else if (
      (/结婚|成家|长期/.test(tm.seekingType) && /结婚|成家|长期/.test(cm.seekingType))
      || (/恋爱|了解|随缘/.test(tm.seekingType) && /恋爱|了解|随缘/.test(cm.seekingType))
    ) {
      candidates.push({ text: '想要的关系方向接近，不用一开始就互相拉扯', weight: 6 });
    }
  }

  (suggestion.reasons || []).forEach((r) => {
    if (r.startsWith('⚠')) return;
    if (/三观标签重合：/.test(r)) {
      const tags = r.replace('三观标签重合：', '').split('、').slice(0, 2);
      if (tags.length) {
        candidates.push({ text: `你们都有「${tags.join('」「')}」这类气质`, weight: 6 });
      }
    } else if (/恋爱观共识：/.test(r)) {
      candidates.push({ text: r.replace('恋爱观共识：', '恋爱观都看重「') + '」', weight: 6 });
    } else if (/同样寻找：/.test(r)) {
      candidates.push({ text: r.replace('同样寻找：', '同样在找「') + '」', weight: 6 });
    }
  });

  candidates.sort((a, b) => b.weight - a.weight);
  const picked = [];
  for (const c of candidates) {
    if (picked.length >= 3) break;
    const key = c.text.slice(0, 20);
    if (used.reasons.has(key)) continue;
    used.reasons.add(key);
    picked.push(c.text);
  }

  let fbIdx = 0;
  while (picked.length < 2 && fbIdx < TEASER_REASON_FALLBACKS.length + 2) {
    const fb = TEASER_REASON_FALLBACKS[(cardIndex + fbIdx) % TEASER_REASON_FALLBACKS.length];
    const key = fb.slice(0, 20);
    if (!used.reasons.has(key)) {
      used.reasons.add(key);
      picked.push(fb);
    }
    fbIdx += 1;
  }

  return picked.slice(0, 3);
}

function blurTagForTeaser(tag) {
  const s = String(tag || '').trim().replace(/^[\p{Emoji_Presentation}\p{Extended_Pictographic}]+\s*/u, '');
  if (!s) return '';
  if (s.length >= 2) return `${s.slice(0, 2)}*`;
  return `${s}*`;
}

function pickUnused(candidates, usedSet, seed = 0) {
  const pool = candidates.filter((c) => c && !usedSet.has(c));
  const list = pool.length ? pool : candidates.filter(Boolean);
  if (!list.length) return '';
  return list[seed % list.length];
}

function tokenizeHint(h) {
  return String(h || '').split(/[·\s]+/).map((t) => t.trim()).filter(Boolean);
}

function blurCitySafe(city) {
  if (typeof heartpickTags.blurCity === 'function') return heartpickTags.blurCity(city);
  const c = String(city || '').trim();
  if (!c) return '';
  if (c.length <= 1) return '*';
  return c.slice(0, 1) + '*';
}

function isProfileReadyForMatching(member, policy) {
  policy = matchPolicy.normalizeMatchPolicy(policy);
  return profileCompleteness(member) >= policy.seekerMin;
}

function buildAssessmentTeaserCopy(suggestion, opts = {}) {
  const used = opts.used || { hooks: new Set(), subtitles: new Set(), hintTokens: new Set(), framings: new Set(), reasons: new Set() };
  const cardIndex = opts.cardIndex ?? 0;
  const targetMember = opts.targetMember || null;
  const pairCompat = suggestion.dimensionCompat;
  const dimScore = pairCompat?.score ?? null;
  const score = suggestion.score ?? 0;
  const breakdown = pairCompat?.dimensionBreakdown || [];
  const signals = extractTeaserSignals(targetMember, suggestion, opts.candidateMember);
  const tone = pickTeaserTone(signals, cardIndex);

  const compatibilityHook = buildCompatibilityHook(breakdown, signals, tone, used.hooks, score + cardIndex);
  used.hooks.add(compatibilityHook);

  const scoreFraming = scoreFramingLabel(score);
  used.framings.add(scoreFraming);

  const teaserIntro = targetMember
    ? buildTeaserIntro(targetMember, suggestion, { cardIndex, candidateMember: opts.candidateMember })
    : `节奏和底色都还不错，值得先认识一下。`;
  used.subtitles.add(teaserIntro);

  const member = suggestion.member || {};
  const mv = member.values || {};
  const rawTags = (mv.personalityTags || []).slice(0, 3);
  const blurredTags = rawTags.map(blurTagForTeaser).filter(Boolean);
  const hintCandidates = [];
  blurredTags.forEach((t) => hintCandidates.push(t));
  if (mv.personalityDesc) {
    const pd = String(mv.personalityDesc).trim();
    if (pd.length >= 2) hintCandidates.push(`${pd.slice(0, 2)}*气质`);
  }

  const teaserHints = [];
  hintCandidates.forEach((hint) => {
    const tokens = tokenizeHint(hint);
    const overlaps = tokens.some((t) => used.hintTokens.has(t));
    if (overlaps && teaserHints.length >= 2) return;
    teaserHints.push(hint);
    tokens.forEach((t) => used.hintTokens.add(t));
  });

  const ctaHint = TEASER_CTA_HINTS[cardIndex % TEASER_CTA_HINTS.length];

  const recommendReasons = targetMember
    ? buildRecommendReasons(targetMember, suggestion, { used, cardIndex, candidateMember: opts.candidateMember })
    : [];

  return {
    compatibilityHook,
    teaserSubtitle: teaserIntro,
    teaserIntro,
    scoreFraming,
    dimScore,
    teaserHints: teaserHints.slice(0, 3),
    blurredTagLabels: blurredTags.slice(0, 2),
    ctaHint,
    recommendReasons,
  };
}

function toAssessmentPreviewItem(suggestion, rank, teaserCopy, photoRow, req) {
  const member = suggestion.member || {};
  const p = member.profile || {};
  const v = member.values || {};
  const isTeaser = rank >= 2;
  const copy = teaserCopy || buildAssessmentTeaserCopy(suggestion, { cardIndex: Math.max(0, rank - 2) });
  const age = getAge(member);
  const item = {
    rank,
    memberId: member.memberId,
    score: suggestion.score,
    dimScore: copy.dimScore,
    displayName: heartpickTags.blurDisplayName(p.name, p.gender),
    gender: p.gender || '',
    city: blurCitySafe(p.city),
    age: age || null,
    ageLabel: preciseAgeLabel(age),
    heightLabel: p.height ? `${String(p.height).replace(/[^\d.]/g, '') || p.height}cm` : '',
    occupation: blurOccupation(p.occupation),
    education: blurEducation(p.education),
    personalityTags: Array.isArray(v.personalityTags) ? v.personalityTags.slice(0, 3) : [],
    tagLabels: copy.blurredTagLabels || [],
    teaserHints: copy.teaserHints,
    compatibilityHook: copy.compatibilityHook,
    teaserSubtitle: copy.teaserSubtitle,
    teaserIntro: copy.teaserIntro || copy.teaserSubtitle,
    scoreFraming: copy.scoreFraming,
    recommendReasons: copy.recommendReasons || [],
    ctaHint: copy.ctaHint,
    blurred: isTeaser,
    teaser: isTeaser,
    rankLabel: rank === 1 ? '煤球首推 · 三观最合拍' : `同频嘉宾 #${rank}`,
    avatarInitial: (heartpickTags.blurDisplayName(p.name, p.gender) || '')[0] || (p.gender === '女' ? '她' : '他'),
    avatarEmoji: p.gender === '女' ? '👩' : '👨',
  };
  if (photoRow && member.memberId && req) {
    item.avatarPhotoId = photoRow.photo_id;
    item.avatarUrl = memberPhotos.buildFileUrl(req, member.memberId, photoRow.photo_id, { signedAccess: true });
  }
  return item;
}

async function buildAssessmentMatchItems(memberId, req) {
  const target = await members.findMember(memberId);
  if (!target) return { error: '会员不存在' };

  const policy = await matchPolicy.readMatchPolicy();
  const completeness = profileCompleteness(target);
  const seekerCheck = matchPolicy.checkMatchEligibility(target, completeness, policy, 'seeker');
  if (!seekerCheck.ok) {
    return {
      error: '请先完善资料',
      profileIncomplete: true,
      completeness,
      eligibility: seekerCheck,
      hint: `${target.profile?.name || '该会员'} 资料完成度 ${completeness}%（需 ≥ ${policy.seekerMin}%），补全：${seekerCheck.gaps.slice(0, 3).join('、')}`,
    };
  }

  if (policy.requireAssessment && !matchPolicy.hasCompletedAssessment(target)) {
    return { error: '请先完成三观测评' };
  }

  if (!target.assessment?.dimensions) {
    return { error: '请先完成三观测评' };
  }

  const pub = members.publicMember(target);
  if (pub.expired) return { error: '会员已过期，请联系主理人续期' };

  const matchResult = await suggestMatches(memberId, 3, { skipAi: true });
  if (matchResult.error) return matchResult;

  const memberIds = (matchResult.suggestions || [])
    .map((s) => s.member?.memberId)
    .filter(Boolean);
  const photoRows = memberIds.length
    ? await db.listFirstMemberPhotosForIds(memberIds)
    : [];
  const photoByMember = new Map(photoRows.map((r) => [r.member_id, r]));

  const used = { hooks: new Set(), subtitles: new Set(), hintTokens: new Set(), framings: new Set(), reasons: new Set() };
  const rawMembers = await members.readMembers();
  const rawById = new Map(rawMembers.map((m) => [m.memberId, m]));
  const items = (matchResult.suggestions || []).map((s, idx) => {
    const rank = idx + 1;
    const copyUsed = rank >= 2
      ? used
      : { hooks: new Set(), subtitles: new Set(), hintTokens: new Set(), framings: new Set(), reasons: new Set() };
    const rawCandidate = rawById.get(s.member?.memberId) || null;
    const teaserCopy = buildAssessmentTeaserCopy(s, {
      used: copyUsed,
      cardIndex: Math.max(0, rank - 2),
      targetMember: target,
      candidateMember: rawCandidate,
    });
    return toAssessmentPreviewItem(
      s,
      rank,
      teaserCopy,
      photoByMember.get(s.member?.memberId),
      req
    );
  });
  return { ok: true, memberId, items };
}

async function getAssessmentMatchPreview(memberId, opts = {}) {
  const built = await buildAssessmentMatchItems(memberId, opts.req);
  if (built.profileIncomplete) {
    return {
      ok: true,
      profileIncomplete: true,
      completeness: built.completeness,
      memberId,
      items: [],
      hasTopMatch: false,
      hint: built.hint,
      submittedInterests: [],
    };
  }
  if (built.error) return built;

  const { memberId: mid, items: allItems } = built;
  const submittedRows = await db.listAssessmentMatchInterestsByMember(memberId);
  const submittedInterests = submittedRows.map((r) => ({
    targetMemberId: r.target_member_id,
    rank: r.rank,
    status: r.status,
  }));

  if (!allItems.length) {
    return {
      ok: true,
      memberId: mid,
      items: [],
      hasTopMatch: false,
      hint: '同频的人还在路上，煤球会亲自为你留意最佳人选 🖤',
      submittedInterests,
    };
  }

  const teaserItems = allItems.filter((i) => i.rank >= 2);
  const hasTopMatch = allItems.some((i) => i.rank === 1);
  const hint = teaserItems.length
    ? '下面这几位，不是随便凑的。煤球看的是你们的关系底色、相处节奏和真实期待。'
    : hasTopMatch
      ? '最合拍的那位已单独留给你，煤球会帮你慢慢牵线。'
      : '同频的人还在路上，煤球会亲自为你留意最佳人选 🖤';
  return {
    ok: true,
    memberId: mid,
    items: teaserItems,
    hasTopMatch,
    hint,
    topMatchNote: hasTopMatch
      ? '🏆 最合拍的那位已单独留给你：不是分数好看，是相处底色真的接近。煤球会帮你慢慢牵线。'
      : null,
    eventId: opts.eventId || null,
    eventNumber: opts.eventNumber ?? null,
    submittedInterests,
  };
}

async function recordAssessmentMatchInterest(memberId, body = {}) {
  const targetMemberId = String(body.targetMemberId || '').trim();
  const rank = parseInt(body.rank, 10);
  if (!targetMemberId) return { error: '缺少目标会员' };
  if (isNaN(rank) || rank < 2 || rank > 3) return { error: '仅第 2、3 名匹配可登记了解意向' };

  const member = await members.findMember(memberId);
  if (!member) return { error: '会员不存在' };
  if (!member.assessment?.dimensions) return { error: '请先完成三观测评' };

  const built = await buildAssessmentMatchItems(memberId);
  if (built.error) return built;

  const item = built.items.find((i) => i.memberId === targetMemberId && i.rank === rank);
  if (!item || !item.teaser) return { error: '无效的匹配对象' };

  const eventId = body.eventId ? String(body.eventId).slice(0, 64) : null;
  const eventNumber = body.eventNumber != null ? parseInt(body.eventNumber, 10) : null;

  const prior = await db.listAssessmentMatchInterestsByMember(memberId);
  const alreadySubmitted = prior.some((r) => r.target_member_id === targetMemberId);

  const row = await db.upsertAssessmentMatchInterest({
    memberId,
    targetMemberId,
    rank,
    matchScore: item.score,
    eventId,
    eventNumber: !isNaN(eventNumber) ? eventNumber : null,
    context: {
      source: 'assessment_result',
      rankLabel: item.rankLabel,
      stage: 'assessment',
    },
    clickedAt: new Date().toISOString(),
  });

  behaviorLoop.trackBehaviorAsync(memberId, 'heartpick_interest', {
    targetMemberId,
    rank,
    matchScore: item.score,
    summary: `对测评推荐第 ${rank} 名表达心动`,
  });

  return {
    ok: true,
    interestId: row.id,
    message: alreadySubmitted
      ? '您已登记过该意向，煤球很快来联系您 ✨'
      : '已记录你的心意，煤球很快来牵线 ✨',
    alreadySubmitted,
  };
}

const INTEREST_STATUS_LABELS = {
  pending: '待处理',
  contacted: '已联系',
  matched: '已安排',
  dismissed: '已忽略',
};

function mapAssessmentMatchInterestRow(row) {
  const mp = row.member_profile || {};
  const tp = row.target_profile || {};
  const status = row.status || 'pending';
  return {
    id: row.id,
    memberId: row.member_id,
    memberName: mp.name || '—',
    memberGender: mp.gender || '',
    memberPhone: mp.phone || '',
    targetMemberId: row.target_member_id,
    targetName: tp.name || '—',
    targetGender: tp.gender || '',
    rank: row.rank,
    matchScore: row.match_score,
    eventId: row.event_id,
    eventNumber: row.event_number,
    context: row.context || {},
    clickedAt: row.clicked_at?.toISOString?.() || row.clicked_at,
    status,
    statusLabel: INTEREST_STATUS_LABELS[status] || status,
    notes: row.notes || '',
    processedAt: row.processed_at?.toISOString?.() || row.processed_at || null,
    processedBy: row.processed_by || '',
  };
}

async function listAssessmentMatchInterests(opts = {}) {
  const page = Math.max(1, parseInt(opts.page, 10) || 1);
  const legacyLimit = parseInt(opts.limit, 10);
  const pageSize = Math.min(
    100,
    Math.max(1, parseInt(opts.pageSize, 10) || (legacyLimit > 0 ? legacyLimit : 20))
  );
  const filterOpts = {
    since: opts.since || null,
    dateFrom: opts.dateFrom || null,
    dateTo: opts.dateTo || null,
    rank: opts.rank != null && opts.rank !== '' ? opts.rank : null,
    status: opts.status || null,
    q: opts.q || null,
  };
  const baseFilterOpts = {
    since: filterOpts.since,
    dateFrom: filterOpts.dateFrom,
    dateTo: filterOpts.dateTo,
    rank: filterOpts.rank,
    q: filterOpts.q,
  };
  const pendingFilterOpts = { ...baseFilterOpts, status: 'pending' };
  const [total, pendingTotal, grandTotal, todayNew, processedTotal, rows] = await Promise.all([
    db.countAssessmentMatchInterests(filterOpts),
    db.countAssessmentMatchInterests(pendingFilterOpts),
    db.countAssessmentMatchInterests({}),
    db.countAssessmentMatchInterests({ todayOnly: true }),
    db.countAssessmentMatchInterests({ ...baseFilterOpts, processedOnly: true }),
    db.listAssessmentMatchInterests({ ...filterOpts, page, pageSize }),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  return {
    ok: true,
    interests: rows.map(mapAssessmentMatchInterestRow),
    total,
    pendingTotal,
    grandTotal,
    todayNew,
    processedTotal,
    page,
    pageSize,
    totalPages,
  };
}

async function updateAssessmentMatchInterest(interestId, body = {}) {
  const id = parseInt(interestId, 10);
  if (isNaN(id) || id < 1) return { error: '无效的记录 ID' };

  const allowed = ['pending', 'contacted', 'matched', 'dismissed'];
  const patch = {};
  if (body.status != null) {
    const status = String(body.status).trim();
    if (!allowed.includes(status)) return { error: '无效的状态' };
    patch.status = status;
    patch.processedBy = 'admin';
  }
  if (body.notes != null) patch.notes = String(body.notes);

  if (!Object.keys(patch).length) return { error: '无更新内容' };

  const updated = await db.updateAssessmentMatchInterest(id, patch);
  if (!updated) return { error: '记录不存在' };
  const row = await db.findAssessmentMatchInterestById(id);
  if (!row) return { error: '记录不存在' };
  return { ok: true, interest: mapAssessmentMatchInterestRow(row) };
}

async function recordDecisionFeedback(body = {}) {
  const seekerId = String(body.seekerId || '').trim();
  const candidateId = String(body.candidateId || '').trim();
  const decision = String(body.decision || '').trim();
  if (!seekerId || !candidateId || !decision) {
    return { error: '缺少 seekerId / candidateId / decision' };
  }
  const allowed = [
    'arrange_date', 'phone_first', 'hold', 'reject', 'cancel_pool',
    'helpful', 'not_helpful',
  ];
  if (!allowed.includes(decision)) return { error: '无效的 decision' };
  const seeker = await members.findMember(seekerId);
  const candidate = await members.findMember(candidateId);
  const scored = seeker && candidate ? scorePairRuleOnly(seeker, candidate) : null;
  const row = await decisionReportService.recordFeedback({
    reportId: body.reportId || null,
    seekerId,
    candidateId,
    adminUser: String(body.adminUser || 'admin').trim(),
    decision,
    moduleTags: Array.isArray(body.moduleTags) ? body.moduleTags : [],
    freeText: String(body.freeText || '').trim(),
    outcome: String(body.outcome || '').trim(),
  }, {
    seeker,
    candidate,
    scored,
  });
  return { ok: true, feedback: row };
}

async function getDecisionReportForPair(seekerId, candidateId, opts = {}) {
  const sid = String(seekerId || '').trim();
  const cid = String(candidateId || '').trim();
  if (!sid || !cid) return { error: '缺少 seekerId / candidateId' };
  return decisionReportService.fetchReportForPair(sid, cid, {
    scorePairFn: scorePairRuleOnly,
    ranks: opts.ranks || {},
  });
}

async function getCopilotAnalytics() {
  return { ok: true, dashboard: await copilotAnalytics.getDashboard() };
}

async function listCopilotCaseLibrary(query = {}) {
  const result = await copilotAnalytics.listCaseLibrary({
    limit: query.limit,
    offset: query.offset,
    outcome: query.outcome,
  });
  return { ok: true, ...result };
}

async function backfillCopilotCaseLibrary() {
  const result = await copilotAnalytics.backfillCaseLibrary(scorePairRuleOnly, 300);
  return { ok: true, ...result };
}

async function getCopilotQueueStatus(seekerId) {
  const sid = String(seekerId || '').trim();
  if (!sid) return { error: '缺少 seekerId' };
  return { ok: true, ...(await copilotQueue.getQueueStatus(sid)) };
}

async function processCopilotQueue() {
  const result = await copilotQueue.processQueue({
    scorePairFn: scorePairRuleOnly,
    limit: 4,
    reclaimMinutes: 0,
  });
  return { ok: true, ...result };
}

module.exports = {
  getStats,
  getMemberSummaryStats,
  getNavBadges,
  listDates,
  listMemberDates,
  listUpcomingDates,
  getDateStats,
  getDateDetail,
  createDate,
  updateDate,
  deleteDate,
  saveDateInterview,
  saveDateInterviews,
  exportMembers,
  importMembers,
  importTemplateCsv,
  dateQuotaInfo,
  TIER_DATE_QUOTA,
  updateMember,
  batchSetMembersArchived,
  reviewMemberProfile,
  addFollowLog,
  generateFollowLogAiSuggestions,
  suggestMatches,
  getMemberMatchEligibility,
  matchPair,
  scorePairRuleOnly,
  getMemberAssessmentReport,
  getMemberAdminInsights,
  generateAdminMatchInsights,
  listRecentMembers,
  listMembersEnriched,
  memberSystem,
  applyMemberFilters,
  enrichMember,
  enrichMemberWithAssets,
  quickRegister,
  searchMembersByIdSuffix,
  searchMembersByPhone,
  searchMembersByPhoneSuffix,
  getMatchPolicy: () => matchPolicy.readMatchPolicy(),
  updateMatchPolicy: (patch) => matchPolicy.writeMatchPolicy(patch),
  checkMemberMatchEligibility: (member, role, policy) => {
    const p = policy || matchPolicy.DEFAULT_MATCH_POLICY;
    return matchPolicy.checkMatchEligibility(member, profileCompleteness(member), p, role);
  },
  profileCompleteness,
  getAge,
  getAssessmentMatchPreview,
  recordAssessmentMatchInterest,
  listAssessmentMatchInterests,
  updateAssessmentMatchInterest,
  recordDecisionFeedback,
  getDecisionReportForPair,
  getCopilotAnalytics,
  listCopilotCaseLibrary,
  backfillCopilotCaseLibrary,
  getCopilotQueueStatus,
  processCopilotQueue,
};
