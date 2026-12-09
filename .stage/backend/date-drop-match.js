/**
 * 周五专场 — 报名、状态查询、管理端调度
 * 匹配算法见 tuesday-match-engine.js（独立于 assessment-match 模块）
 */
const db = require('./db');
const members = require('./members');
const { QUESTIONS } = require('./assessment');
const { ASSESSMENT_VERSION, needsReportRefresh } = require('./assessment-modules');
const assessmentModel = require('./assessment');
const tuesdayMatchEngine = require('./tuesday-match-engine');
const tuesdayAppearance = require('./tuesday-appearance-match');
const tuesdayFeedback = require('./tuesday-match-feedback');
const tuesdaySchedule = require('./tuesday-match-schedule');
const enrollmentService = require('./services/tuesday-match-enrollment.service');
const VECTOR_SIZE = QUESTIONS.length;

function getProfileReviewStatus(member) {
  const raw = member?.meta?.profileReviewStatus;
  // 历史会员未写入审核字段：视为已通过，避免全员被挡在周五报名门外
  if (raw == null || String(raw).trim() === '') return 'approved';
  return members.normalizeProfileReviewStatus(raw);
}

function isProfileApprovedForTuesday(member) {
  return getProfileReviewStatus(member) === 'approved';
}

function profileReviewBlock(member) {
  const raw = member?.meta?.profileReviewStatus;
  if (raw == null || String(raw).trim() === '') return null;
  const status = members.normalizeProfileReviewStatus(raw);
  if (status === 'approved') return null;
  return {
    blocked: true,
    blockedReason: `profile_review_${status}`,
    profileReviewStatus: status,
    message: status === 'rejected'
      ? '资料尚未审核通过，请联系管理员审核资料后再报名周五专场'
      : '资料待后台审核，请联系管理员审核资料后再报名周五专场',
  };
}

function likertNorm(val, reversed) {
  const n = (val - 1) / 4;
  return reversed ? 1 - n : n;
}

function encodeQuestionAnswer(q, ans) {
  if (ans == null || ans === '') return 0.5;
  if (q.type === 'likert') {
    const val = parseInt(ans, 10);
    if (val < 1 || val > 5) return 0.5;
    return likertNorm(val, !!q.reversed);
  }
  if (q.type === 'choice') {
    const idx = parseInt(ans, 10);
    const n = (q.options || []).length;
    if (n <= 1) return 0.5;
    if (isNaN(idx) || idx < 0 || idx >= n) return 0.5;
    return idx / (n - 1);
  }
  return 0.5;
}

/** 将 66 道问卷答案转为特征向量（价值坐标·生活规划·煤球底线·同频习惯） */
function answersToFeatureVector(member) {
  const answers = member.assessment?.answers || {};
  return QUESTIONS.map((q) => encodeQuestionAnswer(q, answers[q.id]));
}

function cosineSimilarity(vecA, vecB) {
  if (!vecA?.length || !vecB?.length) return 0;
  const n = Math.min(vecA.length, vecB.length);
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < n; i++) {
    const a = vecA[i] ?? 0.5;
    const b = vecB[i] ?? 0.5;
    dot += a * b;
    na += a * a;
    nb += b * b;
  }
  if (!na || !nb) return 0;
  return Math.round((dot / (Math.sqrt(na) * Math.sqrt(nb))) * 100);
}

function bidirectionalScore(vecA, vecB) {
  const ab = cosineSimilarity(vecA, vecB);
  const ba = cosineSimilarity(vecB, vecA);
  return Math.round((ab + ba) / 2);
}

const MODULE_LABELS = {
  personality: '靠近方式',
  values: '价值坐标',
  family: '生活规划',
  bottomline: '煤球底线',
  habits: '同频习惯',
};

function moduleLabel(q) {
  return MODULE_LABELS[q?.module] || q?.module || '同频三观';
}

function questionAlignment(q, ansA, ansB) {
  if (ansA == null || ansB == null || ansA === '' || ansB === '') return null;
  const label = moduleLabel(q);
  if (q.type === 'likert') {
    const va = parseInt(ansA, 10);
    const vb = parseInt(ansB, 10);
    if (va < 1 || va > 5 || vb < 1 || vb > 5) return null;
    const na = likertNorm(va, !!q.reversed);
    const nb = likertNorm(vb, !!q.reversed);
    const diff = Math.abs(na - nb);
    return { score: 100 - diff * 100, label, text: q.text, detail: `双方均${va === vb ? '选择相同程度' : '倾向接近'}` };
  }
  if (q.type === 'choice') {
    const ia = parseInt(ansA, 10);
    const ib = parseInt(ansB, 10);
    if (isNaN(ia) || isNaN(ib)) return null;
    const optA = q.options?.[ia];
    const optB = q.options?.[ib];
    if (!optA || !optB) return null;
    const same = ia === ib;
    return {
      score: same ? 100 : 55 - Math.abs(ia - ib) * 12,
      label,
      text: q.text,
      detail: same ? `双方都选择「${optA.label}」` : `选择相近（${optA.label} / ${optB.label}）`,
    };
  }
  return null;
}

function buildCompatibilityReasons(memberA, memberB, limit = 3) {
  const candidates = [];
  const answersA = memberA.assessment?.answers || {};
  const answersB = memberB.assessment?.answers || {};

  for (const q of QUESTIONS) {
    const align = questionAlignment(q, answersA[q.id], answersB[q.id]);
    if (align && align.score >= 70) candidates.push(align);
  }

  for (const mod of ['family', 'bottomline', 'values']) {
    for (const q of QUESTIONS.filter((item) => item.module === mod)) {
      const align = questionAlignment(q, answersA[q.id], answersB[q.id]);
      if (align && align.score >= 85) candidates.push(align);
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const seen = new Set();
  const reasons = [];
  for (const c of candidates) {
    const key = `${c.label}:${c.text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    reasons.push(`${c.label} · ${c.text.slice(0, 28)}${c.text.length > 28 ? '…' : ''}：${c.detail}`);
    if (reasons.length >= limit) break;
  }

  while (reasons.length < limit) {
    const fallbacks = [
      '价值坐标与生活节奏整体相近，问卷向量余弦相似度较高',
      '生活规划与煤球底线存在多处一致答案',
      '靠近方式与情绪特质在问卷中呈现同向特征',
    ];
    for (const f of fallbacks) {
      if (reasons.length >= limit) break;
      if (!reasons.includes(f)) reasons.push(f);
    }
    break;
  }

  return reasons.slice(0, limit);
}

function oppositeGender(a, b) {
  const ga = a.profile?.gender;
  const gb = b.profile?.gender;
  if (!ga || !gb) return false;
  return (ga === '男' && gb === '女') || (ga === '女' && gb === '男');
}

function formatDateKey(y, m, d) {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function getChinaDateParts(date = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const [y, m, d] = fmt.format(date).split('-').map(Number);
  const wdStr = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai',
    weekday: 'short',
  }).format(date);
  const wdMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return { y, m, d, day: wdMap[wdStr] ?? 0 };
}

/** 当前匹配周标识（以周五见面日为 weekKey，北京时间） */
function getWeekKey(date = new Date()) {
  const { y, m, d, day } = getChinaDateParts(date);
  const daysSinceFriday = (day + 2) % 7;
  const t = new Date(Date.UTC(y, m - 1, d - daysSinceFriday));
  return formatDateKey(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** 与当前时刻相关的候选周五（next / calendar / prev） */
function resolveWeekKeyCandidates(now = new Date()) {
  const cur = getWeekKey(now);
  return [weekKeyAddDays(cur, 7), cur, weekKeyAddDays(cur, -7)];
}

/** 会员报名目标周：优先处于「报名时段」的 upcoming 周五；测试模式优先当前周便于联调 */
function resolveEnrollmentWeekKey(now = new Date()) {
  const cur = getWeekKey(now);
  const next = weekKeyAddDays(cur, 7);
  const order = tuesdaySchedule.TUESDAY_MATCH_TIME_LIMIT_RELAXED
    ? [cur, next]
    : [next, cur];
  for (const wk of order) {
    if (tuesdaySchedule.getWeekPhase(wk, now).canEnroll) return wk;
  }
  return tuesdaySchedule.TUESDAY_MATCH_TIME_LIMIT_RELAXED ? cur : next;
}

/** 会员状态查询主周：计算/结果/见面/可查看结果期看对应周五，其余看报名目标周 */
function resolveMemberStatusWeekKey(now = new Date()) {
  // 测试放宽模式下 canViewResults 恒为 true，若仍按「下一周优先」会与报名目标周错位
  if (tuesdaySchedule.TUESDAY_MATCH_TIME_LIMIT_RELAXED) {
    return resolveEnrollmentWeekKey(now);
  }
  for (const wk of resolveWeekKeyCandidates(now)) {
    const phase = tuesdaySchedule.getWeekPhase(wk, now);
    if (
      phase.phase === 'results'
      || phase.phase === 'compute'
      || phase.phase === 'meeting'
      || phase.canViewResults
    ) return wk;
  }
  return resolveEnrollmentWeekKey(now);
}

/** 当前处于匹配计算窗口的周五（若无则 null） */
function resolveComputeWeekKey(now = new Date()) {
  for (const wk of resolveWeekKeyCandidates(now)) {
    if (tuesdaySchedule.getWeekPhase(wk, now).canRunMatch) return wk;
  }
  return null;
}

/** 当前处于结果处理窗口的周五列表 */
function resolveActiveResultsWeekKeys(now = new Date()) {
  return resolveWeekKeyCandidates(now).filter((wk) => {
    return tuesdaySchedule.getWeekPhase(wk, now).phase === 'results';
  });
}

/** 管理后台 / 会员接口默认 weekKey */
function resolveDefaultWeekKey(now = new Date()) {
  return resolveMemberStatusWeekKey(now);
}

function weekKeyAddDays(weekKey, days) {
  const parts = String(weekKey || '').slice(0, 10).split('-').map(Number);
  if (parts.length < 3) return weekKey;
  const t = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + days));
  return formatDateKey(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** 生成前后若干周的周五日期列表（降序） */
function generateTuesdayWeekKeys(centerDate = new Date(), pastWeeks = 8, futureWeeks = 8) {
  const center = getWeekKey(centerDate);
  const keys = [];
  for (let i = futureWeeks; i >= -pastWeeks; i -= 1) {
    keys.push(weekKeyAddDays(center, i * 7));
  }
  return keys;
}

function weekKeyOffset(fromKey, toKey) {
  const a = new Date(`${fromKey}T00:00:00`);
  const b = new Date(`${toKey}T00:00:00`);
  return Math.round((b - a) / (7 * 24 * 60 * 60 * 1000));
}

function formatWeekOptionLabel(weekKey, currentWeekKey) {
  const offset = weekKeyOffset(currentWeekKey, weekKey);
  if (offset === 0) return '当前周';
  if (offset === 1) return '下周';
  if (offset === -1) return '上周';
  if (offset > 1) return `${offset} 周后`;
  return `${Math.abs(offset)} 周前`;
}

function buildWeekOptions(dbWeeks, selectedWeekKey, currentWeekKey) {
  const countMap = new Map((dbWeeks || []).map((w) => [w.week_key, w]));
  const generated = generateTuesdayWeekKeys(new Date(), 12, 12);
  const allKeys = [...new Set([selectedWeekKey, currentWeekKey, ...generated, ...(dbWeeks || []).map((w) => w.week_key)])]
    .filter(Boolean)
    .sort((a, b) => b.localeCompare(a));

  return allKeys.map((weekKey) => {
    const row = countMap.get(weekKey);
    return {
      weekKey,
      enrollCount: row?.enroll_count ?? 0,
      pairCount: row?.pair_count ?? 0,
      lastActivity: row?.last_activity || null,
      weekLabel: formatWeekOptionLabel(weekKey, currentWeekKey),
      isCurrent: weekKey === currentWeekKey,
    };
  });
}

function buildPreferenceLists(group, scoreMatrix, candidates) {
  const prefs = new Map();
  for (const person of group) {
    const id = person.memberId;
    const ranked = candidates
      .filter((other) => other.memberId !== id && oppositeGender(person, other))
      .map((other) => ({ id: other.memberId, score: scoreMatrix.get(`${id}:${other.memberId}`) || 0 }))
      .sort((a, b) => b.score - a.score);
    prefs.set(id, ranked.map((r) => r.id));
  }
  return prefs;
}

/** Gale-Shapley：男方提议，女方接受/拒绝 */
function galeShapleyStableMatch(men, women, scoreMatrix) {
  const fullPool = [...men, ...women];
  const menPrefs = buildPreferenceLists(men, scoreMatrix, fullPool);
  const womenPrefs = buildPreferenceLists(women, scoreMatrix, fullPool);
  const freeMen = [...men.map((m) => m.memberId)];
  const engaged = new Map();

  const womanRank = new Map();
  for (const w of women) {
    const pref = womenPrefs.get(w.memberId) || [];
    const rank = new Map();
    pref.forEach((id, idx) => rank.set(id, idx));
    womanRank.set(w.memberId, rank);
  }

  while (freeMen.length) {
    const mId = freeMen.shift();
    const prefList = menPrefs.get(mId) || [];
    let matched = false;

    for (const wId of prefList) {
      const current = engaged.get(wId);
      if (!current) {
        engaged.set(wId, mId);
        matched = true;
        break;
      }
      const rank = womanRank.get(wId);
      const curRank = rank?.get(current) ?? Infinity;
      const newRank = rank?.get(mId) ?? Infinity;
      if (newRank < curRank) {
        freeMen.push(current);
        engaged.set(wId, mId);
        matched = true;
        break;
      }
    }
  }

  const pairs = [];
  for (const [wId, mId] of engaged) {
    const score = scoreMatrix.get(`${mId}:${wId}`) || scoreMatrix.get(`${wId}:${mId}`) || 0;
    pairs.push({ memberAId: mId, memberBId: wId, score });
  }
  return pairs;
}

function splitByGender(pool) {
  const men = pool.filter((m) => m.profile?.gender === '男');
  const women = pool.filter((m) => m.profile?.gender === '女');
  return { men, women };
}

function assessmentEligibilityIssue(member) {
  if (!member?.assessment?.answers) {
    return { error: '请先完成三观测评问卷', needAssessment: true };
  }
  const answered = Object.keys(member.assessment.answers).length;
  const minAnswers = Math.ceil(QUESTIONS.length * 0.8);
  if (answered < minAnswers) {
    return {
      error: `请先完成三观测评问卷（至少 ${minAnswers} 题，当前 ${answered} 题）`,
      needAssessment: true,
    };
  }
  if (needsReportRefresh(member.assessment) || (member.assessment.version || 0) < ASSESSMENT_VERSION) {
    return {
      error: '测评题库已更新，请重新完成最新版测评后再报名周五专场',
      needAssessment: true,
      needRetake: true,
      assessmentVersion: ASSESSMENT_VERSION,
    };
  }
  return null;
}

function isEligibleForMatching(member) {
  if (!isProfileApprovedForTuesday(member)) return false;
  if (assessmentEligibilityIssue(member)) return false;
  const gender = member.profile?.gender;
  if (gender !== '男' && gender !== '女') return false;
  return true;
}

function complaintBlockFromMap(complaintBlockMap, memberId) {
  const row = complaintBlockMap?.get(memberId);
  if (!row) return null;
  return {
    blocked: true,
    complaintStatus: row.complaint_status,
    statusLabel: tuesdayFeedback.formatComplaintStatusLabel(row.complaint_status),
    message: tuesdayFeedback.COMPLAINT_BLOCK_MESSAGES?.[row.complaint_status]
      || '匹配资格已暂停',
  };
}

async function buildComplaintBlockMap() {
  return db.listTuesdayMatchComplaintBlockMap();
}

async function getMemberMatchBlockInfo(member) {
  if (!member) return { blocked: false };
  const review = profileReviewBlock(member);
  if (review?.blocked) return review;
  if (tuesdayFeedback.isMemberMatchBlocked(member)) {
    const reason = member.meta?.tuesdayMatchBlockedReason || 'blocked';
    const message = reason === 'complaint_reviewed'
      ? tuesdayFeedback.COMPLAINT_BLOCK_MESSAGES.reviewed
      : reason === 'consent_timeout'
        ? '您的匹配资格已暂停（24 小时未处理已自动拒绝并降权），请联系煤球管理员'
        : reason === 'consecutive_reject'
          ? '您已被禁止匹配（连续拒绝两次），请联系煤球管理员'
          : '您已被禁止匹配，请联系煤球管理员';
    return { blocked: true, blockedReason: reason, message };
  }
  const complaint = await tuesdayFeedback.getComplaintMatchBlock(member.memberId);
  if (complaint.blocked) {
    return {
      blocked: true,
      blockedReason: `complaint_${complaint.complaintStatus}`,
      complaintStatus: complaint.complaintStatus,
      message: complaint.message,
    };
  }
  return { blocked: false };
}

async function ensureAutoEnrollments(weekKey, now = new Date()) {
  const enrollPhase = tuesdaySchedule.getWeekPhase(weekKey, now);
  if (!enrollPhase.canEnroll) {
    return { enrolled: 0, skipped: true, weekKey, phase: enrollPhase.phase };
  }
  const complaintBlockMap = await buildComplaintBlockMap();
  const all = await db.listMembersRaw();
  let enrolled = 0;
  for (const m of all) {
    if (!canAutoEnrollMemberForWeek(m, weekKey)) continue;
    if (!isEligibleForMatching(m)) continue;
    if (tuesdayFeedback.isMemberMatchBlocked(m)) continue;
    if (complaintBlockFromMap(complaintBlockMap, m.memberId)?.blocked) continue;
    if (isMemberTuesdayAdminBanned(m)) continue;
    if (await db.isTuesdayMatchWeekExcluded(m.memberId, weekKey)) continue;
    if (await db.isTuesdayMatchEnrolled(m.memberId, weekKey)) continue;
    const limitCheck = await checkEnrollGenderLimit(weekKey, m.profile?.gender, {
      memberId: m.memberId,
    });
    if (!limitCheck.ok) continue;
    const moodText = fallbackMoodForMember(m);
    const auto = tuesdayMatchEngine.analyzeWeeklyMood(moodText);
    if (auto?.blocked) continue;
    await db.upsertTuesdayMatchEnrollment(m.memberId, weekKey, {
      weeklyMood: moodText,
      moodStatus: moodStatusFromAnalysis(auto),
      moodStatusSource: 'auto',
    });
    await logTuesdayApplication({
      memberId: m.memberId,
      weekKey,
      weeklyMood: moodText,
      applySource: 'auto',
      outcome: 'success',
      autoMoodStatus: moodStatusFromAnalysis(auto),
      effectiveMoodStatus: moodStatusFromAnalysis(auto),
      message: '自动报名',
      autoEnroll: true,
    });
    enrolled += 1;
  }
  return { enrolled, skipped: false, weekKey, phase: enrollPhase.phase };
}

/** 自动报名生效周：报名时段内开启 → 跳过本期，从下一期报名周起；否则从 upcoming 报名周起 */
function resolveAutoEnrollEffectiveWeekKey(now = new Date()) {
  const enrollWk = resolveEnrollmentWeekKey(now);
  const phase = tuesdaySchedule.getWeekPhase(enrollWk, now);
  if (phase.canEnroll) return weekKeyAddDays(enrollWk, 7);
  return enrollWk;
}

function canAutoEnrollMemberForWeek(member, weekKey) {
  if (!member?.meta?.tuesdayMatchAutoEnroll) return false;
  const effectiveFrom = member.meta?.tuesdayMatchAutoEnrollFromWeekKey;
  if (effectiveFrom && weekKey < effectiveFrom) return false;
  if (member.meta?.tuesdayMatchManualCancelWeekKey === weekKey) return false;
  return true;
}

async function setMemberAutoEnroll(member, enabled, now = new Date()) {
  member.meta = member.meta || {};
  member.meta.tuesdayMatchAutoEnroll = !!enabled;
  if (enabled) {
    member.meta.tuesdayMatchAutoEnrollFromWeekKey = resolveAutoEnrollEffectiveWeekKey(now);
  } else {
    delete member.meta.tuesdayMatchAutoEnrollFromWeekKey;
  }
  member.meta.updatedAt = new Date().toISOString();
  await members.saveMemberRow(member);
  return !!member.meta.tuesdayMatchAutoEnroll;
}

async function markManualCancelForWeek(member, weekKey) {
  member.meta = member.meta || {};
  member.meta.tuesdayMatchManualCancelWeekKey = weekKey;
  // 清理历史「每日取消次数」字段（功能已移除）
  delete member.meta.tuesdayMatchCancelDayKey;
  delete member.meta.tuesdayMatchCancelDayCount;
  member.meta.updatedAt = new Date().toISOString();
  await members.saveMemberRow(member);
}

async function clearManualCancelForWeek(member, weekKey) {
  if (member.meta?.tuesdayMatchManualCancelWeekKey !== weekKey) return;
  member.meta = member.meta || {};
  delete member.meta.tuesdayMatchManualCancelWeekKey;
  member.meta.updatedAt = new Date().toISOString();
  await members.saveMemberRow(member);
}

const FALLBACK_MOODS = [
  '这周心情不错，期待认识同频的人',
  '想慢慢了解一个聊得来的对象',
  '周末想放松，也期待一点小惊喜',
  '最近状态稳定，认真找对象',
  '希望遇见真诚、情绪稳定的另一半',
  '这周有点忙，但愿意为对的人留时间',
  '想找一个能一起分享日常的人',
  '今天阳光很好，心情也跟着亮起来',
];

function fallbackMoodForMember(member) {
  const seed = member?.memberId || member?.profile?.name || '';
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return member?.meta?.tuesdayMatchMood
    || FALLBACK_MOODS[h % FALLBACK_MOODS.length];
}

const MOOD_STATUS_LABELS = { ok: '正常', warn: '降权提醒', blocked: '违规禁配' };

let legacyBanMetaSynced = false;

function isMemberTuesdayAdminBanned(member) {
  return !!member?.meta?.tuesdayMatchAdminBanned;
}

async function isTuesdayMatchBlockedByAdmin(memberId, weekKey, member) {
  const m = member || await db.findMemberById(memberId);
  if (isMemberTuesdayAdminBanned(m)) {
    return {
      banned: true,
      reason: m?.meta?.tuesdayMatchAdminBanReason || '管理员禁配',
      global: true,
    };
  }
  if (await db.isTuesdayMatchWeekExcluded(memberId, weekKey)) {
    return { banned: true, reason: '管理员禁配', global: false };
  }
  return { banned: false };
}

async function setMemberTuesdayAdminBan(member, banned, note = '') {
  member.meta = member.meta || {};
  if (banned) {
    member.meta.tuesdayMatchAdminBanned = true;
    member.meta.tuesdayMatchAdminBanReason = String(note || '管理员禁配').slice(0, 200);
    member.meta.tuesdayMatchAdminBannedAt = new Date().toISOString();
  } else {
    member.meta.tuesdayMatchAdminBanned = false;
    delete member.meta.tuesdayMatchAdminBanReason;
    delete member.meta.tuesdayMatchAdminBannedAt;
  }
  member.meta.updatedAt = new Date().toISOString();
  await members.saveMemberRow(member);
}

async function clearMemberTuesdayAdminBan(memberId) {
  const m = await db.findMemberById(memberId);
  if (m) await setMemberTuesdayAdminBan(m, false);
  await db.deleteAllTuesdayMatchWeekExclusionsForMember(memberId);
}

async function ensureLegacyBanMetaSynced() {
  if (legacyBanMetaSynced) return;
  legacyBanMetaSynced = true;
  const rows = await db.listAllTuesdayMatchWeekExclusions();
  for (const row of rows) {
    const m = await db.findMemberById(row.member_id);
    if (m && !isMemberTuesdayAdminBanned(m)) {
      await setMemberTuesdayAdminBan(m, true, row.reason || '管理员禁配');
    }
  }
}

async function purgeBannedEnrollmentsForWeek(weekKey) {
  const enrollments = await db.listTuesdayMatchEnrollments(weekKey);
  for (const e of enrollments) {
    const block = await isTuesdayMatchBlockedByAdmin(e.member_id, weekKey);
    if (!block.banned) continue;
    const hadPair = await db.findTuesdayMatchResultForMember(e.member_id, weekKey);
    if (hadPair) await db.deleteTuesdayMatchResultForMember(e.member_id, weekKey);
    await db.deleteTuesdayMatchEnrollment(e.member_id, weekKey);
  }
}

function moodStatusFromAnalysis(analysis) {
  if (analysis?.blocked) return 'blocked';
  if (analysis?.warned) return 'warn';
  return 'ok';
}

function analysisFromMoodStatus(status, note, baseAnalysis = {}) {
  const blocked = status === 'blocked';
  const warned = status === 'warn';
  return {
    blocked,
    warned,
    severity: blocked ? 100 : warned ? 55 : 0,
    labels: note ? [note] : (baseAnalysis.labels || []),
    message: note || baseAnalysis.message || '',
    themes: baseAnalysis.themes || [],
    sentiment: baseAnalysis.sentiment || 0,
    vector: baseAnalysis.vector || {},
    moodScoreCap: blocked ? 0 : warned ? 0.4 : 1,
    adminOverride: true,
  };
}

function effectiveMoodStatus(enrollment, autoAnalysis) {
  if (enrollment?.mood_status_source === 'admin' && enrollment?.mood_status) {
    return enrollment.mood_status;
  }
  if (enrollment?.mood_status) return enrollment.mood_status;
  return moodStatusFromAnalysis(autoAnalysis);
}

function effectiveMoodAnalysis(enrollment, moodText) {
  const auto = tuesdayMatchEngine.analyzeWeeklyMood(moodText);
  const status = effectiveMoodStatus(enrollment, auto);
  if (enrollment?.mood_status_source === 'admin') {
    return analysisFromMoodStatus(status, enrollment.mood_status_note, auto);
  }
  return analysisFromMoodStatus(status, '', auto);
}

function isMemberMoodAdminOk(member) {
  return member?.meta?.tuesdayMatchMoodAdminOverride === 'ok';
}

function resolveMemberMoodBlocked(member, enrollment = null) {
  if (!member || isMemberMoodAdminOk(member)) return false;
  const moodText = enrollment?.weekly_mood || fallbackMoodForMember(member);
  if (enrollment) {
    return !!effectiveMoodAnalysis(enrollment, moodText).blocked;
  }
  return !!tuesdayMatchEngine.analyzeWeeklyMood(moodText)?.blocked;
}

async function logTuesdayApplication(entry) {
  await db.insertTuesdayMatchApplicationLog({
    memberId: entry.memberId,
    weekKey: entry.weekKey,
    weeklyMood: entry.weeklyMood,
    applySource: entry.applySource || 'member',
    outcome: entry.outcome,
    autoMoodStatus: entry.autoMoodStatus,
    effectiveMoodStatus: entry.effectiveMoodStatus,
    message: entry.message,
    autoEnroll: entry.autoEnroll,
    adminNote: entry.adminNote,
  });
}

async function logComplaintReport(memberId, weekKey, { partnerId, reportReason, phase }) {
  const [member, partner] = await Promise.all([
    db.findMemberById(memberId),
    db.findMemberById(partnerId),
  ]);
  const reporterName = member?.profile?.name || memberId;
  const targetName = partner?.profile?.name || partnerId;
  const phaseLabel = phase === 'date' ? '派对反馈阶段' : '意向确认阶段';
  await logTuesdayApplication({
    memberId,
    weekKey,
    weeklyMood: '',
    applySource: 'member',
    outcome: 'complaint_report',
    message: `${reporterName} 举报 ${targetName}：${String(reportReason || '').slice(0, 400)}`,
    adminNote: `${phaseLabel} · 被举报审核中`,
  });
}

function normReportReason(raw) {
  return String(raw || '').trim().slice(0, 800);
}

async function submitMatchConsent(phone, body) {
  const reportReason = normReportReason(body?.reportReason);
  const result = await tuesdayFeedback.submitConsentByPhone(phone, body, getWeekKey);
  if (!result.error && reportReason) {
    const digits = String(phone || '').replace(/\s/g, '').replace(/\D/g, '');
    const member = await db.findMemberByPhone(digits);
    const weekKey = body?.weekKey || resolveMemberStatusWeekKey();
    if (member) {
      const match = await db.findTuesdayMatchResultForMember(member.memberId, weekKey);
      if (match) {
        const partnerId = match.member_a_id === member.memberId
          ? match.member_b_id
          : match.member_a_id;
        await logComplaintReport(member.memberId, weekKey, {
          partnerId,
          reportReason,
          phase: 'consent',
        });
      }
    }
  }
  return result;
}

async function submitMatchFeedback(phone, body) {
  const reportReason = normReportReason(body?.reportReason);
  const result = await tuesdayFeedback.submitDateFeedbackByPhone(phone, body, getWeekKey);
  if (result.error) return result;
  const insights = require('./routes/tuesday-match');
  const merged = await insights.mergeAiInsightsIntoResult(result);
  if (reportReason) {
    const digits = String(phone || '').replace(/\s/g, '').replace(/\D/g, '');
    const member = await db.findMemberByPhone(digits);
    const weekKey = body?.weekKey || resolveMemberStatusWeekKey();
    if (member) {
      const fb = await db.getTuesdayMatchFeedback(member.memberId, weekKey);
      if (fb?.partner_id) {
        await logComplaintReport(member.memberId, weekKey, {
          partnerId: fb.partner_id,
          reportReason,
          phase: 'date',
        });
      }
    }
  }
  return merged;
}

async function submitMatchArrival(phone, body) {
  const result = await tuesdayFeedback.submitArrivalByPhone(phone, body, getWeekKey);
  if (result.error) return result;
  const insights = require('./routes/tuesday-match');
  return insights.mergeAiInsightsIntoResult(result);
}

async function logEnrollApplication(member, weekKey, opts, result) {
  const moodText = opts.weeklyMood != null
    ? String(opts.weeklyMood).trim()
    : fallbackMoodForMember(member);
  const auto = tuesdayMatchEngine.analyzeWeeklyMood(moodText);
  const enrollment = await db.getTuesdayMatchEnrollment(member.memberId, weekKey);
  const effective = enrollment ? effectiveMoodStatus(enrollment, auto) : moodStatusFromAnalysis(auto);
  let outcome = 'rejected';
  if (result?.status === 'matched') outcome = 'matched';
  else if (result?.status === 'waiting') outcome = 'success';
  else if (result?.status === 'not_enrolled') outcome = 'pending';
  else if (result?.error) outcome = 'rejected';

  await logTuesdayApplication({
    memberId: member.memberId,
    weekKey,
    weeklyMood: moodText,
    applySource: opts.applySource || 'member',
    outcome,
    autoMoodStatus: moodStatusFromAnalysis(auto),
    effectiveMoodStatus: effective,
    message: result?.error || result?.message || '',
    autoEnroll: !!opts.autoEnroll,
    adminNote: opts.adminNote || '',
  });
}

async function runWeeklyMatching(weekKey, { force = false, now = new Date(), scoreConfig: scoreConfigOverride = null } = {}) {
  const wk = weekKey || resolveComputeWeekKey(now) || resolveDefaultWeekKey(now);
  const phase = tuesdaySchedule.getWeekPhase(wk);
  if (!force && !phase.canRunMatch) {
    return {
      ok: false,
      error: `当前不在匹配计算时段（${phase.label}）。系统自动匹配：周一 23:00 – 周二 8:00（北京时间）；后台可随时手动开始匹配`,
      weekKey: wk,
      matched: 0,
      phase: phase.phase,
    };
  }

  await ensureAutoEnrollments(wk);
  const enrollments = await db.listTuesdayMatchEnrollments(wk);
  if (enrollments.length < 2) {
    return { ok: true, weekKey: wk, matched: 0, message: '报名人数不足，待凑齐后匹配' };
  }

  const memberMap = new Map();
  const moodMap = new Map();
  const moodAnalysisMap = new Map();
  const complaintBlockMap = await buildComplaintBlockMap();
  // 批量取会员资料：原实现按报名人数逐条 await，50 人就要 50 次数据库往返
  const enrolledById = await db.findMembersByIds(enrollments.map((e) => e.member_id));
  for (const e of enrollments) {
    const m = enrolledById.get(e.member_id);
    if (!m || !isEligibleForMatching(m)) continue;
    if (m.assessment?.answers && !m.assessment?.meiqiuType) {
      const enriched = assessmentModel.enrichAssessment(m.assessment);
      if (enriched) m.assessment = { ...m.assessment, ...enriched };
    }
    if (tuesdayFeedback.isMemberMatchBlocked(m)) continue;
    if (complaintBlockFromMap(complaintBlockMap, e.member_id)?.blocked) continue;
    const mood = String(e.weekly_mood || '').trim() || fallbackMoodForMember(m);
    const analysis = effectiveMoodAnalysis(e, mood);
    moodMap.set(e.member_id, mood);
    moodAnalysisMap.set(e.member_id, analysis);
    if (!analysis.blocked) memberMap.set(e.member_id, m);
  }

  const pool = [...memberMap.values()];
  if (tuesdayAppearance.isAppearanceMatchEnabled()) {
    await tuesdayAppearance.enrichPoolWithAppearance(pool);
  }
  const { men, women } = splitByGender(pool);
  if (!men.length || !women.length) {
    return { ok: true, weekKey: wk, matched: 0, message: '需男女均有报名且完成问卷' };
  }

  const historicalKeys = await db.listTuesdayMatchBlockedPairKeys(wk);
  const blockedPairs = new Set(historicalKeys);
  let scoreConfig = await getTuesdayMatchScoreConfig();
  if (scoreConfigOverride && typeof scoreConfigOverride === 'object') {
    // 管理端「开始匹配」可带上表单里的即时配置，避免只改未保存导致门槛未生效
    try {
      scoreConfig = db.normalizeTuesdayMatchScoreConfig(scoreConfigOverride, { strict: true });
      await setTuesdayMatchScoreConfig(scoreConfig);
    } catch (e) {
      return {
        ok: false,
        error: e.message || '评分配置无效',
        code: e.code,
        weekKey: wk,
        matched: 0,
      };
    }
  }
  const engineResult = tuesdayMatchEngine.runTuesdayMatching(
    pool,
    moodMap,
    moodAnalysisMap,
    blockedPairs,
    scoreConfig,
  );
  await db.clearTuesdayMatchResults(wk);

  const insertedResults = [];
  const pairBreakdowns = {};
  const scoreExplanation = require('./tuesday-score-explanation');
  for (const pair of engineResult.pairs) {
    const scoreBreakdownSnapshot = scoreExplanation.buildScoreBreakdownSnapshot(pair);
    const row = await db.insertTuesdayMatchResult({
      weekKey: wk,
      memberAId: pair.memberAId,
      memberBId: pair.memberBId,
      score: pair.score,
      reasons: pair.reasons,
      scoreBreakdownSnapshot,
    });
    if (row) {
      insertedResults.push(row);
      if (pair.breakdown) {
        const pk = db.buildTuesdayAiMatchPairKey(pair.memberAId, pair.memberBId, wk);
        pairBreakdowns[pk] = {
          ...pair.breakdown,
          score_breakdown_snapshot: scoreBreakdownSnapshot,
        };
      }
    }
  }

  await db.assignTuesdayMatchSeqNos(wk);
  const withSeq = await db.listTuesdayMatchResults(wk);
  const seqById = new Map(withSeq.map((r) => [r.id, r.seq_no]));
  for (const row of insertedResults) {
    if (seqById.has(row.id)) row.seq_no = seqById.get(row.id);
  }

  setImmediate(() => {
    const intelligenceOrchestrator = require('./services/tuesday-ai-intelligence-orchestrator');
    intelligenceOrchestrator.generateBatch({
      weekKey: wk,
      results: insertedResults,
      membersById: memberMap,
      moodMap,
      moodAnalysisMap,
      pool,
      pairBreakdowns,
      preferAi: true,
    }).catch((err) => {
      console.warn('[date-drop-match] tuesday-ai intelligence batch failed:', err.message);
    });
  });

  setImmediate(() => {
    const tuesdayAiOrchestrator = require('./services/tuesday-ai-orchestrator');
    tuesdayAiOrchestrator.onMatchFinishedV2_2(wk, {
      results: insertedResults,
      membersById: memberMap,
      moodMap,
      moodAnalysisMap,
      pool,
    }).catch((err) => {
      console.warn('[date-drop-match] learning v2.2 batch failed:', err.message);
    });
  });

  setImmediate(() => {
    const fitBatch = require('./tuesday-ai/tuesday-fit-reason-batch');
    fitBatch.generateFitReasonsForWeek(wk, {
      force: true,
      membersById: memberMap,
    }).catch((err) => {
      console.warn('[date-drop-match] fit-reason batch failed:', err.message);
    });
  });

  return {
    ok: true,
    weekKey: wk,
    matched: engineResult.pairs.length,
    pairs: engineResult.pairs.length,
    message: engineResult.message,
    stats: engineResult.stats,
    algorithm: 'tuesday-soul-v3',
    phase: phase.phase,
    excludedHistoricalPairs: historicalKeys.length,
    scoreConfig,
  };
}

function formatMatchPayload(member, result) {
  const isA = result.member_a_id === member.memberId;
  const partnerId = isA ? result.member_b_id : result.member_a_id;
  const fitReasonLlm = require('./tuesday-ai/tuesday-fit-reason-llm');
  const aiFit = fitReasonLlm.normalizeStored(result.ai_fit_reasons);
  const personal = isA ? aiFit.reasonsA : aiFit.reasonsB;
  const seqNo = Number(result.seq_no) || null;
  const seqLabel = seqNo ? String(seqNo).padStart(2, '0') : '';
  const meetNo = seqLabel ? `#${seqLabel}` : '';
  return {
    partnerId,
    name: null,
    score: result.score,
    reasons: personal.length ? personal : parseReasons(result.reasons),
    aiFitReasons: personal,
    aiFitStatus: aiFit.status,
    recommendReason: personal.length ? personal.join('\n') : '',
    seqNo,
    seqLabel,
    pairRank: seqNo,
    meetNo,
  };
}

async function resolveMemberWeekStatus(member, opts = {}) {
  const weekKey = opts.weekKey || resolveMemberStatusWeekKey();
  let current = member;

  const blockInfo = await getMemberMatchBlockInfo(current);
  if (blockInfo.blocked) {
    return {
      ok: true,
      status: 'blocked',
      weekKey,
      memberId: current.memberId,
      blocked: true,
      blockedReason: blockInfo.blockedReason || 'blocked',
      complaintStatus: blockInfo.complaintStatus,
      message: blockInfo.message,
    };
  }

  if ((await isTuesdayMatchBlockedByAdmin(current.memberId, weekKey, current)).banned) {
    const autoEnrollFlag = !!current.meta?.tuesdayMatchAutoEnroll;
    return {
      ok: true,
      status: 'admin_banned',
      weekKey,
      memberId: current.memberId,
      enrolled: false,
      adminBanned: true,
      autoEnroll: autoEnrollFlag,
      message: '已被管理员禁配，请联系主理人恢复',
    };
  }

  if (opts.setAutoEnroll != null) {
    await setMemberAutoEnroll(current, opts.setAutoEnroll);
    current = await db.findMemberById(member.memberId) || current;
  }

  const autoEnroll = !!current.meta?.tuesdayMatchAutoEnroll;

  if (opts.forceEnroll && isEligibleForMatching(current)) {
    const adminBlock = await isTuesdayMatchBlockedByAdmin(current.memberId, weekKey, current);
    if (!adminBlock.banned) {
      const existing = await db.getTuesdayMatchEnrollment(current.memberId, weekKey);
      const draftMood = current.meta?.tuesdayMatchDraftWeeklyMoodWeekKey === weekKey
        ? String(current.meta?.tuesdayMatchDraftWeeklyMood || '').trim()
        : '';
      const moodText = opts.weeklyMood != null
        ? String(opts.weeklyMood).trim()
        : String(existing?.weekly_mood || '').trim() || draftMood || fallbackMoodForMember(current);
      const autoAnalysis = tuesdayMatchEngine.analyzeWeeklyMood(moodText);
      await db.upsertTuesdayMatchEnrollment(current.memberId, weekKey, {
        weeklyMood: opts.weeklyMood != null ? opts.weeklyMood : undefined,
        moodStatus: moodStatusFromAnalysis(autoAnalysis),
        moodStatusSource: opts.weeklyMood != null ? 'member' : 'auto',
      });
    }
  }

  let result = await db.findTuesdayMatchResultForMember(current.memberId, weekKey);
  if (opts.adminRun && !result && !(await db.hasTuesdayMatchResults(weekKey))) {
    await runWeeklyMatching(weekKey, { force: true });
    result = await db.findTuesdayMatchResultForMember(current.memberId, weekKey);
  }

  const refreshed = await db.findMemberById(current.memberId) || current;
  const auto = !!refreshed.meta?.tuesdayMatchAutoEnroll;
  const enrolled = await db.isTuesdayMatchEnrolled(current.memberId, weekKey);

  if (result) {
    const feedbackRow = await db.getTuesdayMatchFeedback(current.memberId, weekKey);
    const access = tuesdaySchedule.canMemberViewMatchResult(weekKey, feedbackRow);
    if (!access.allowed && !opts.adminPreview) {
      return {
        ok: true,
        status: 'waiting',
        weekKey,
        memberId: current.memberId,
        enrolled: enrolled || true,
        autoEnroll: auto,
        phase: access.phase,
        phaseHint: access.phaseHint,
        message: access.message,
      };
    }
    return tuesdayFeedback.buildMatchedStatusResponse(current, weekKey, result);
  }

  if (enrolled) {
    const phaseInfo = tuesdaySchedule.getWeekPhase(weekKey);
    const weekLabel = formatEnrollmentWeekLabel(weekKey);
    return withEnrollmentManageFlags({
      ok: true,
      status: 'waiting',
      weekKey,
      weekLabel,
      memberId: current.memberId,
      enrolled: true,
      autoEnroll: auto,
      phase: phaseInfo.phase,
      message: phaseInfo.phase === 'compute'
        ? '报名已截止，系统正在计算匹配，周二 9:00 公布结果'
        : '已报名，等待周二 9:00 公布配对结果',
    }, weekKey, refreshed);
  }

  // 状态周无报名时，回看报名目标周（避免测试模式/周期切换边界误报未报名）
  const enrollTargetWeek = resolveEnrollmentWeekKey();
  if (enrollTargetWeek !== weekKey) {
    const enrolledOnEnrollWeek = await db.isTuesdayMatchEnrolled(current.memberId, enrollTargetWeek);
    if (enrolledOnEnrollWeek) {
      return resolveMemberWeekStatus(refreshed, { ...opts, weekKey: enrollTargetWeek });
    }
    const resultOnEnrollWeek = await db.findTuesdayMatchResultForMember(current.memberId, enrollTargetWeek);
    if (resultOnEnrollWeek) {
      return resolveMemberWeekStatus(refreshed, { ...opts, weekKey: enrollTargetWeek });
    }
  }

  const enrollPhase = tuesdaySchedule.getWeekPhase(enrollTargetWeek);
  const canEnroll = enrollPhase.canEnroll;
  const weekLabel = formatEnrollmentWeekLabel(enrollTargetWeek);
  const effectiveFrom = refreshed.meta?.tuesdayMatchAutoEnrollFromWeekKey;
  const autoMessage = effectiveFrom && effectiveFrom > enrollTargetWeek
    ? `已开启自动报名，不影响本期操作；${formatEnrollmentWeekLabel(effectiveFrom)} 起报名时段自动续报`
    : '已开启自动报名，不影响本期操作；下次报名时段（周五 21:00 – 下周一 22:00）自动续报';

  let uncertaintyPreview = null;
  if (enrollmentService.isEnabled() && canEnroll) {
    try {
      uncertaintyPreview = await enrollmentService.getMicroQuestionPreview(current.memberId, {
        member: refreshed,
        weekKey: enrollTargetWeek,
      });
    } catch (_) {}
  }

  return withEnrollmentManageFlags({
    ok: true,
    status: 'not_enrolled',
    weekKey: enrollTargetWeek,
    weekLabel,
    memberId: current.memberId,
    enrolled: false,
    autoEnroll: auto,
    phase: enrollPhase.phase,
    canEnroll,
    profileCompleteness: uncertaintyPreview?.profileCompleteness || null,
    needMicroQuestions: uncertaintyPreview?.needMicroQuestions || false,
    microQuestionSet: uncertaintyPreview?.microQuestionSet || null,
    missingMicroDimensions: uncertaintyPreview?.missingMicroDimensions || null,
    microGateHint: uncertaintyPreview?.microGateHint || null,
    message: auto
      ? autoMessage
      : canEnroll
        ? `报名开放中（${weekLabel} 专场），本期结果将于周二 9:00 公布`
        : '当前不在报名时段，开放时间为每周五 21:00 – 下周一 22:00',
  }, enrollTargetWeek, refreshed);
}

function formatEnrollmentWeekLabel(weekKey) {
  const parts = String(weekKey || '').slice(0, 10).split('-').map(Number);
  if (parts.length < 3) return weekKey || '';
  return `${parts[1]}月${parts[2]}日（周五）`;
}

async function getTuesdayEnrollLimits() {
  const cfg = await db.getMemberConfig();
  return db.normalizeTuesdayEnrollLimits(cfg?.tuesdayEnrollLimits);
}

async function setTuesdayEnrollLimits(limits) {
  const cfg = await db.updateTuesdayEnrollLimits(limits);
  return {
    ok: true,
    enrollLimits: db.normalizeTuesdayEnrollLimits(cfg?.tuesdayEnrollLimits),
  };
}

async function getTuesdayMatchScoreConfig() {
  const cfg = await db.getMemberConfig();
  return db.normalizeTuesdayMatchScoreConfig(cfg?.tuesdayMatchScoreConfig);
}

async function setTuesdayMatchScoreConfig(config) {
  const cfg = await db.updateTuesdayMatchScoreConfig(config);
  return {
    ok: true,
    scoreConfig: db.normalizeTuesdayMatchScoreConfig(cfg?.tuesdayMatchScoreConfig),
  };
}

async function countEnrolledByGender(weekKey) {
  const enrollments = await db.listTuesdayMatchEnrollments(weekKey);
  let men = 0;
  let women = 0;
  for (const e of enrollments) {
    const m = await db.findMemberById(e.member_id);
    const g = m?.profile?.gender;
    if (g === '男') men += 1;
    else if (g === '女') women += 1;
  }
  return { men, women, total: enrollments.length };
}

/**
 * 报名人数限制：menLimit/womenLimit > 0 时生效，0 表示不限制。
 * 已报名本人不计为超额。
 */
async function checkEnrollGenderLimit(weekKey, gender, { memberId } = {}) {
  // 本地测试模式：不限制男女报名人数
  if (tuesdaySchedule.TUESDAY_MATCH_TIME_LIMIT_RELAXED) {
    return { ok: true, limits: { menLimit: 0, womenLimit: 0 }, relaxed: true };
  }
  const g = String(gender || '').trim();
  if (g !== '男' && g !== '女') {
    return { ok: false, error: '性别未填写，无法报名' };
  }
  const limits = await getTuesdayEnrollLimits();
  const limit = g === '男' ? limits.menLimit : limits.womenLimit;
  if (!limit) {
    return { ok: true, limits, enrolled: await countEnrolledByGender(weekKey) };
  }
  if (memberId && await db.isTuesdayMatchEnrolled(memberId, weekKey)) {
    return { ok: true, limits, enrolled: await countEnrolledByGender(weekKey) };
  }
  const enrolled = await countEnrolledByGender(weekKey);
  const current = g === '男' ? enrolled.men : enrolled.women;
  if (current >= limit) {
    return {
      ok: false,
      error: `本周${g}性报名已满（上限 ${limit} 人），请等待下期或联系主理人`,
      enrollLimitReached: true,
      gender: g,
      limit,
      current,
      limits,
      enrolled,
    };
  }
  return { ok: true, limits, enrolled, remaining: limit - current };
}

function canManageEnrollmentForWeek(weekKey, now = new Date()) {
  return tuesdaySchedule.getWeekPhase(weekKey, now).canEnroll;
}

function withEnrollmentManageFlags(payload, weekKey, member = null, now = new Date()) {
  const enrollWk = resolveEnrollmentWeekKey(now);
  const phaseInfo = tuesdaySchedule.getWeekPhase(weekKey, now);
  const extras = member ? {
    manualCancelThisWeek: member.meta?.tuesdayMatchManualCancelWeekKey === enrollWk,
    autoEnrollEffectiveWeekKey: member.meta?.tuesdayMatchAutoEnrollFromWeekKey || null,
  } : {};
  return {
    ...payload,
    ...extras,
    canEnroll: phaseInfo.canEnroll,
    canManageEnrollment: canManageEnrollmentForWeek(weekKey, now),
    phaseWindow: '每周五 21:00 – 下周一 22:00',
  };
}

function validateWeeklyMoodText(text) {
  const analysis = tuesdayMatchEngine.analyzeWeeklyMood(text);
  if (analysis.blocked) {
    return {
      error: analysis.message,
      moodViolation: true,
      moodLabels: analysis.labels,
    };
  }
  return { ok: true, analysis };
}

async function enrollByPhone(phone, opts = {}) {
  // 周五专场不校验资料完整度（客户资料已在登记页维护），仅要求完成测评问卷
  const digits = String(phone || '').replace(/\s/g, '').replace(/\D/g, '');
  if (!/^1\d{10}$/.test(digits)) {
    return { error: '请输入正确的 11 位手机号' };
  }

  let member = await db.findMemberByPhone(digits);
  if (!member) {
    return { error: '未找到该手机号，请先完成资料登记与问卷', notFound: true };
  }

  const blockInfo = await getMemberMatchBlockInfo(member);
  if (blockInfo.blocked) {
    return {
      error: blockInfo.message || '您的匹配资格已暂停，请联系主理人',
      blocked: true,
      blockedReason: blockInfo.blockedReason,
      complaintStatus: blockInfo.complaintStatus,
    };
  }

  if (!isEligibleForMatching(member)) {
    const assessIssue = assessmentEligibilityIssue(member);
    return {
      error: assessIssue?.error || '请先完成三观测评问卷',
      memberId: member.memberId,
      needAssessment: true,
      needRetake: !!assessIssue?.needRetake,
      assessmentVersion: assessIssue?.assessmentVersion,
    };
  }

  const weekKey = resolveEnrollmentWeekKey();
  const enrollPhase = tuesdaySchedule.getWeekPhase(weekKey);
  if (!enrollPhase.canEnroll) {
    return {
      error: `当前不在报名时段（${enrollPhase.label}）。报名开放：周五 21:00 – 下周一 22:00（北京时间）`,
      weekKey,
      phase: enrollPhase.phase,
    };
  }
  if ((await isTuesdayMatchBlockedByAdmin(member.memberId, weekKey, member)).banned) {
    return {
      error: '已被管理员禁配，请联系主理人恢复',
      adminBanned: true,
      memberId: member.memberId,
      weekKey,
    };
  }
  const genderLimit = await checkEnrollGenderLimit(weekKey, member.profile?.gender, {
    memberId: member.memberId,
  });
  if (!genderLimit.ok) {
    return {
      error: genderLimit.error,
      enrollLimitReached: true,
      gender: genderLimit.gender,
      limit: genderLimit.limit,
      current: genderLimit.current,
      weekKey,
    };
  }
  await clearManualCancelForWeek(member, weekKey);
  member = await db.findMemberById(member.memberId) || member;
  const moodText = opts.weeklyMood != null ? String(opts.weeklyMood).trim() : '';

  if (moodText) {
    const moodCheck = validateWeeklyMoodText(opts.weeklyMood);
    if (moodCheck.error) {
      const auto = tuesdayMatchEngine.analyzeWeeklyMood(moodText);
      await logTuesdayApplication({
        memberId: member.memberId,
        weekKey,
        weeklyMood: moodText,
        applySource: 'member',
        outcome: 'rejected',
        autoMoodStatus: moodStatusFromAnalysis(auto),
        effectiveMoodStatus: 'blocked',
        message: moodCheck.error,
        autoEnroll: !!opts.autoEnroll,
      });
      return moodCheck;
    }
  }

  const preEnroll = await enrollmentService.runPreEnrollUncertaintyCheck(member, {
    weekKey,
    microAnswers: opts.microAnswers,
    skipMicroQuestions: opts.skipMicroQuestions,
  });
  if (!preEnroll.ok && preEnroll.needMicroQuestions) {
    return {
      ok: false,
      needMicroQuestions: true,
      profileCompleteness: preEnroll.profileCompleteness,
      microQuestionSet: preEnroll.microQuestionSet,
      message: preEnroll.message,
      weekKey,
      memberId: member.memberId,
    };
  }
  if (preEnroll.error) {
    return { error: preEnroll.error };
  }

  const result = await resolveMemberWeekStatus(member, {
    weekKey,
    forceEnroll: true,
    weeklyMood: opts.weeklyMood,
  });
  await logEnrollApplication(member, weekKey, {
    weeklyMood: moodText,
    applySource: 'member',
    autoEnroll: opts.autoEnroll,
  }, result);
  const refreshed = await db.findMemberById(member.memberId) || member;
  return attachEnrollmentContext(result, refreshed);
}

async function attachEnrollmentContext(result, member) {
  if (!result?.ok || !member?.memberId) return result;
  const weekKey = result.weekKey || resolveEnrollmentWeekKey();
  const enrollment = await db.getTuesdayMatchEnrollment(member.memberId, weekKey);
  let savedWeeklyMood = String(enrollment?.weekly_mood || '').trim();
  if (!savedWeeklyMood) {
    const meta = member.meta || {};
    if (meta.tuesdayMatchDraftWeeklyMoodWeekKey === weekKey) {
      savedWeeklyMood = String(meta.tuesdayMatchDraftWeeklyMood || '').trim();
    }
  }
  if (!savedWeeklyMood && result.savedWeeklyMood) return result;
  return { ...result, savedWeeklyMood };
}

async function saveWeeklyMoodDraft(member, weekKey, moodText) {
  member.meta = member.meta || {};
  member.meta.tuesdayMatchDraftWeeklyMood = moodText;
  member.meta.tuesdayMatchDraftWeeklyMoodWeekKey = weekKey;
  member.meta.updatedAt = new Date().toISOString();
  await members.saveMemberRow(member);
}

async function getResultByPhone(phone) {
  const digits = String(phone || '').replace(/\s/g, '').replace(/\D/g, '');
  if (!/^1\d{10}$/.test(digits)) {
    return { error: '请输入正确的 11 位手机号' };
  }

  const member = await db.findMemberByPhone(digits);
  if (!member) return { error: '未找到该手机号' };

  let result = await resolveMemberWeekStatus(member, {
    forceEnroll: false,
  });
  result = await attachEnrollmentContext(result, member);

  const insights = require('./routes/tuesday-match');
  return insights.mergeAiInsightsIntoResult(result);
}

async function saveWeeklyMoodOnlyByPhone(phone, weeklyMood) {
  const digits = String(phone || '').replace(/\s/g, '').replace(/\D/g, '');
  if (!/^1\d{10}$/.test(digits)) {
    return { error: '请输入正确的 11 位手机号' };
  }

  const member = await db.findMemberByPhone(digits);
  if (!member) return { error: '未找到该手机号' };

  const moodText = String(weeklyMood || '').trim();
  if (moodText) {
    const moodCheck = validateWeeklyMoodText(weeklyMood);
    if (moodCheck.error) return moodCheck;
  }

  const weekKey = resolveEnrollmentWeekKey();
  const enrolled = await db.isTuesdayMatchEnrolled(member.memberId, weekKey);
  if (enrolled) {
    const autoAnalysis = tuesdayMatchEngine.analyzeWeeklyMood(
      moodText || fallbackMoodForMember(member),
    );
    await db.upsertTuesdayMatchEnrollment(member.memberId, weekKey, {
      weeklyMood: moodText,
      moodStatus: moodStatusFromAnalysis(autoAnalysis),
      moodStatusSource: moodText ? 'member' : 'auto',
    });
  } else {
    await saveWeeklyMoodDraft(member, weekKey, moodText);
  }

  const refreshed = await db.findMemberById(member.memberId) || member;
  const result = await resolveMemberWeekStatus(refreshed, {
    weekKey: resolveMemberStatusWeekKey(),
  });
  return attachEnrollmentContext(result, refreshed);
}

async function savePreferencesByPhone(phone, opts = {}) {
  const hasAutoEnroll = Object.prototype.hasOwnProperty.call(opts, 'autoEnroll');
  const hasWeeklyMood = Object.prototype.hasOwnProperty.call(opts, 'weeklyMood');

  if (!hasAutoEnroll && !hasWeeklyMood) {
    return { error: '请提供 autoEnroll 或 weeklyMood' };
  }

  if (hasAutoEnroll) {
    const result = await setAutoEnrollByPhone(phone, !!opts.autoEnroll);
    if (result.error || !hasWeeklyMood) return result;
    const moodResult = await saveWeeklyMoodOnlyByPhone(phone, opts.weeklyMood);
    if (moodResult.error) return moodResult;
    return {
      ...result,
      savedWeeklyMood: moodResult.savedWeeklyMood,
    };
  }

  return saveWeeklyMoodOnlyByPhone(phone, opts.weeklyMood);
}

async function setAutoEnrollByPhone(phone, enabled) {
  const digits = String(phone || '').replace(/\s/g, '').replace(/\D/g, '');
  if (!/^1\d{10}$/.test(digits)) {
    return { error: '请输入正确的 11 位手机号' };
  }

  const member = await db.findMemberByPhone(digits);
  if (!member) return { error: '未找到该手机号' };

  const now = new Date();
  const weekKey = resolveEnrollmentWeekKey(now);
  const enrollPhase = tuesdaySchedule.getWeekPhase(weekKey, now);

  if (enabled && !isEligibleForMatching(member)) {
    await setMemberAutoEnroll(member, true, now);
    const refreshed = await db.findMemberById(member.memberId) || member;
    return withEnrollmentManageFlags({
      ok: true,
      status: 'not_enrolled',
      weekKey,
      weekLabel: formatEnrollmentWeekLabel(weekKey),
      memberId: refreshed.memberId,
      enrolled: false,
      autoEnroll: true,
      needAssessment: true,
      canEnroll: enrollPhase.canEnroll,
      message: '已开启自动报名，请先完成三观测评问卷；不影响本期手动报名',
    }, weekKey, refreshed, now);
  }

  if (enabled) {
    const blockInfo = await getMemberMatchBlockInfo(member);
    if (blockInfo.blocked) {
      return {
        error: blockInfo.message || '您的匹配资格已暂停，请联系主理人',
        blocked: true,
      };
    }
  }

  await setMemberAutoEnroll(member, enabled, now);
  const refreshed = await db.findMemberById(member.memberId) || member;
  const result = await resolveMemberWeekStatus(refreshed, {
    weekKey: resolveMemberStatusWeekKey(now),
  });

  if (result.ok && enabled) {
    await logTuesdayApplication({
      memberId: member.memberId,
      weekKey,
      weeklyMood: '',
      applySource: 'member',
      outcome: 'status_update',
      message: '会员开启自动报名（下次报名时段起生效，不影响本期）',
      autoEnroll: true,
    });
  } else if (result.ok && !enabled) {
    await logTuesdayApplication({
      memberId: member.memberId,
      weekKey,
      weeklyMood: '',
      applySource: 'member',
      outcome: 'status_update',
      message: '会员关闭自动报名',
      autoEnroll: false,
    });
  }

  return attachEnrollmentContext(result, refreshed);
}

async function cancelEnrollmentByPhone(phone) {
  const digits = String(phone || '').replace(/\s/g, '').replace(/\D/g, '');
  if (!/^1\d{10}$/.test(digits)) {
    return { error: '请输入正确的 11 位手机号' };
  }

  const member = await db.findMemberByPhone(digits);
  if (!member) return { error: '未找到该手机号' };

  const weekKey = resolveEnrollmentWeekKey();
  const enrollPhase = tuesdaySchedule.getWeekPhase(weekKey);
  if (!enrollPhase.canEnroll) {
    return {
      error: '当前不在报名时段，请于每周五 21:00 – 下周一 22:00 操作',
      weekKey,
      phase: enrollPhase.phase,
      canManageEnrollment: false,
    };
  }

  const enrolled = await db.isTuesdayMatchEnrolled(member.memberId, weekKey);
  if (!enrolled) {
    return { error: '您尚未报名本期配对', weekKey };
  }

  const hadPair = await db.findTuesdayMatchResultForMember(member.memberId, weekKey);
  const existing = await db.getTuesdayMatchEnrollment(member.memberId, weekKey);
  if (hadPair) {
    await db.deleteTuesdayMatchResultForMember(member.memberId, weekKey);
  }
  await db.deleteTuesdayMatchEnrollment(member.memberId, weekKey);
  await markManualCancelForWeek(member, weekKey);

  await logTuesdayApplication({
    memberId: member.memberId,
    weekKey,
    weeklyMood: existing?.weekly_mood || '',
    applySource: 'member',
    outcome: 'cancelled',
    message: '会员退出本期配对',
    autoEnroll: !!member.meta?.tuesdayMatchAutoEnroll,
  });

  const refreshed = await db.findMemberById(member.memberId) || member;
  return resolveMemberWeekStatus(refreshed, { forceEnroll: false });
}

function maskPhone(phone) {
  const s = String(phone || '').replace(/\s/g, '');
  if (/^1\d{10}$/.test(s)) return `${s.slice(0, 3)}****${s.slice(7)}`;
  return s || '—';
}

function parseReasons(raw) {
  if (Array.isArray(raw)) return raw;
  try {
    return JSON.parse(raw || '[]');
  } catch {
    return [];
  }
}

async function getAdminOverview(weekKey) {
  const wk = weekKey || resolveDefaultWeekKey();
  const currentWeekKey = resolveDefaultWeekKey();
  await ensureLegacyBanMetaSynced();
  await purgeBannedEnrollmentsForWeek(wk);
  const [enrollments, results, weeks, feedbacks, complaints] = await Promise.all([
    db.listTuesdayMatchEnrollments(wk),
    db.listTuesdayMatchResults(wk),
    db.listTuesdayMatchWeeks(20),
    db.listTuesdayMatchFeedbacks(wk),
    db.listTuesdayMatchComplaints(wk),
  ]);
  const feedbackByMember = new Map(feedbacks.map((f) => [f.member_id, f]));
  const complaintBlockMap = await buildComplaintBlockMap();

  const resultByMember = new Map();
  for (const row of results) {
    resultByMember.set(row.member_a_id, row);
    resultByMember.set(row.member_b_id, row);
  }

  const enrollmentRows = [];
  let eligibleMen = 0;
  let eligibleWomen = 0;
  let moodBlocked = 0;
  let moodWarned = 0;
  for (const e of enrollments) {
    const m = await db.findMemberById(e.member_id);
    const moodText = e.weekly_mood || (m ? fallbackMoodForMember(m) : '');
    const moodAnalysis = effectiveMoodAnalysis(e, moodText);
    const moodStatus = effectiveMoodStatus(e, tuesdayMatchEngine.analyzeWeeklyMood(moodText));
    const baseEligible = isEligibleForMatching(m);
    const reviewBlock = profileReviewBlock(m);
    const complaintBlock = complaintBlockFromMap(complaintBlockMap, e.member_id);
    const metaBlocked = tuesdayFeedback.isMemberMatchBlocked(m);
    const matchBlocked = metaBlocked || complaintBlock?.blocked || reviewBlock?.blocked;
    const eligible = baseEligible && !moodAnalysis.blocked && !matchBlocked;
    if (moodStatus === 'blocked') moodBlocked += 1;
    else if (moodStatus === 'warn') moodWarned += 1;
    if (eligible && m?.profile?.gender === '男') eligibleMen += 1;
    if (eligible && m?.profile?.gender === '女') eligibleWomen += 1;
    const result = resultByMember.get(e.member_id);
    let partnerName = '';
    let partnerId = '';
    let score = null;
    if (result) {
      partnerId = result.member_a_id === e.member_id ? result.member_b_id : result.member_a_id;
      const partner = await db.findMemberById(partnerId);
      partnerName = partner?.profile?.name || '—';
      score = result.score;
    }
    enrollmentRows.push({
      memberId: e.member_id,
      name: m?.profile?.name || '—',
      gender: m?.profile?.gender || '—',
      phone: maskPhone(m?.profile?.phone),
      enrolledAt: e.enrolled_at,
      weeklyMood: e.weekly_mood || '',
      moodStatus,
      moodStatusLabel: MOOD_STATUS_LABELS[moodStatus] || '正常',
      moodStatusSource: e.mood_status_source === 'admin' ? '人工' : '自动',
      moodStatusNote: e.mood_status_note || '',
      moodViolation: moodStatus === 'blocked' ? (e.mood_status_note || moodAnalysis.labels.join('、')) : '',
      moodWarn: moodStatus === 'warn' ? (e.mood_status_note || moodAnalysis.labels.join('、')) : '',
      eligible,
      profileReviewStatus: getProfileReviewStatus(m),
      profileReviewBlocked: !!reviewBlock?.blocked,
      complaintBlocked: !!complaintBlock?.blocked || metaBlocked,
      eligibleLabel: moodStatus === 'blocked'
        ? '违规禁配'
        : reviewBlock?.blocked
          ? reviewBlock.message
          : matchBlocked
            ? '暂停匹配'
            : eligible
              ? '可匹配'
              : baseEligible
                ? '暂停匹配'
                : '未完成问卷',
      matched: !!result,
      partnerId,
      partnerName,
      score,
    });
  }

  const pairRows = [];
  for (const row of results) {
    let ma = await db.findMemberById(row.member_a_id);
    let mb = await db.findMemberById(row.member_b_id);
    if (ma?.assessment?.answers && !ma.assessment?.meiqiuType) {
      const enriched = assessmentModel.enrichAssessment(ma.assessment);
      if (enriched) ma = { ...ma, assessment: { ...ma.assessment, ...enriched } };
    }
    if (mb?.assessment?.answers && !mb.assessment?.meiqiuType) {
      const enriched = assessmentModel.enrichAssessment(mb.assessment);
      if (enriched) mb = { ...mb, assessment: { ...mb.assessment, ...enriched } };
    }
    const fbA = feedbackByMember.get(row.member_a_id);
    const fbB = feedbackByMember.get(row.member_b_id);
    const feedbackA = fbA ? tuesdayFeedback.formatFeedbackRow(fbA) : null;
    const feedbackB = fbB ? tuesdayFeedback.formatFeedbackRow(fbB) : null;
    const reasons = parseReasons(row.reasons);
    const fitReasonLlm = require('./tuesday-ai/tuesday-fit-reason-llm');
    const aiFit = fitReasonLlm.normalizeStored(row.ai_fit_reasons);
    const matchKind = reasons.some((r) => String(r).includes('双向 TOP1')) ? 'mutual-top1' : 'score-greedy';
    const aAccepted = !!(feedbackA?.consentSubmitted && feedbackA.decision === 'accept');
    const bAccepted = !!(feedbackB?.consentSubmitted && feedbackB.decision === 'accept');
    const aRejected = !!(feedbackA?.consentSubmitted && feedbackA.decision === 'reject');
    const bRejected = !!(feedbackB?.consentSubmitted && feedbackB.decision === 'reject');
    pairRows.push({
      id: row.id,
      memberAId: row.member_a_id,
      memberBId: row.member_b_id,
      nameA: ma?.profile?.name || '—',
      nameB: mb?.profile?.name || '—',
      genderA: ma?.profile?.gender || '—',
      genderB: mb?.profile?.gender || '—',
      wechatA: String(ma?.profile?.wechat || '').trim() || '—',
      wechatB: String(mb?.profile?.wechat || '').trim() || '—',
      meiqiuTypeA: ma?.assessment?.meiqiuType?.name || ma?.values?.meiqiuType?.name || '',
      meiqiuTypeB: mb?.assessment?.meiqiuType?.name || mb?.values?.meiqiuType?.name || '',
      score: row.score,
      reasons,
      aiFitReasonsA: aiFit.reasonsA,
      aiFitReasonsB: aiFit.reasonsB,
      aiFitStatus: aiFit.status,
      aiFitProvider: aiFit.provider || '',
      matchKind,
      matchKindLabel: matchKind === 'mutual-top1' ? '双向 TOP1' : '综合补缺',
      mutualAccept: aAccepted && bAccepted,
      mutualConsentLabel: aAccepted && bAccepted
        ? '双方同意'
        : aRejected || bRejected
          ? '已拒绝'
          : aAccepted || bAccepted
            ? '等待对方'
            : '待表态',
      createdAt: row.created_at,
      feedbackA,
      feedbackB,
    });
  }

  // 按分数降序生成稳定序号（优先读库 seq_no，缺省时现场编号）
  pairRows.sort((a, b) => {
    const scoreDiff = (Number(b.score) || 0) - (Number(a.score) || 0);
    if (scoreDiff !== 0) return scoreDiff;
    return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
  });
  const missingSeq = results.some((r) => !r.seq_no);
  if (missingSeq && results.length) {
    await db.assignTuesdayMatchSeqNos(wk);
    const refreshed = await db.listTuesdayMatchResults(wk);
    const seqMap = new Map(refreshed.map((r) => [r.id, r.seq_no]));
    for (const row of results) {
      if (seqMap.has(row.id)) row.seq_no = seqMap.get(row.id);
    }
  }
  const seqByPairId = new Map(results.map((r) => [r.id, r.seq_no]));
  pairRows.forEach((p, i) => {
    const stored = Number(seqByPairId.get(p.id)) || 0;
    p.seqNo = stored || (i + 1);
    p.seqLabel = String(p.seqNo).padStart(2, '0');
  });
  pairRows.sort((a, b) => (Number(a.seqNo) || 0) - (Number(b.seqNo) || 0));

  const complaintRows = [];
  for (const c of complaints) {
    const reporter = await db.findMemberById(c.member_id);
    const reported = await db.findMemberById(c.partner_id);
    const phase = c.overall_score != null || c.interested_points || c.concern_points
      ? 'date'
      : 'consent';
    complaintRows.push({
      id: c.id,
      reportedId: c.partner_id,
      reportedName: reported?.profile?.name || '—',
      reportedPhone: maskPhone(reported?.profile?.phone),
      reportedGender: reported?.profile?.gender || '—',
      reporterId: c.member_id,
      reporterName: reporter?.profile?.name || '—',
      phase,
      phaseLabel: phase === 'date' ? '派对反馈' : '意向确认',
      reportReason: c.report_reason || '',
      adminNote: c.complaint_admin_note || '',
      complaintStatus: c.complaint_status,
      complaintStatusLabel: tuesdayFeedback.formatComplaintStatusLabel(c.complaint_status)
        || c.complaint_status,
      updatedAt: c.updated_at,
      createdAt: c.created_at,
    });
  }

  const weekOptions = buildWeekOptions(weeks, wk, currentWeekKey);
  const phaseInfo = tuesdaySchedule.getWeekPhase(wk);
  for (const opt of weekOptions) {
    if (opt.weekKey === wk) {
      opt.enrollCount = enrollments.length;
      opt.pairCount = results.length;
    }
  }

  const enrollLimits = await getTuesdayEnrollLimits();
  const scoreConfig = await getTuesdayMatchScoreConfig();
  const enrolledByGender = {
    men: enrollmentRows.filter((r) => r.gender === '男').length,
    women: enrollmentRows.filter((r) => r.gender === '女').length,
  };

  return {
    ok: true,
    weekKey: wk,
    currentWeekKey,
    hasResults: results.length > 0,
    phase: phaseInfo.phase,
    phaseLabel: phaseInfo.label,
    phaseHint: tuesdaySchedule.formatScheduleHint(wk),
    canRunMatch: true,
    canAutoRunMatch: phaseInfo.canRunMatch,
    canEnroll: phaseInfo.canEnroll,
    enrollLimits,
    scoreConfig,
    enrolledByGender,
    stats: {
      enrolled: enrollments.length,
      eligible: enrollmentRows.filter((r) => r.eligible).length,
      eligibleMen,
      eligibleWomen,
      enrolledMen: enrolledByGender.men,
      enrolledWomen: enrolledByGender.women,
      pairs: results.length,
      unmatched: enrollmentRows.filter((r) => r.eligible && !r.matched).length,
      moodBlocked,
      moodWarned,
      feedbacks: feedbacks.length,
      complaints: complaints.length,
      complaintsPending: complaints.filter((c) => c.complaint_status === 'pending_review').length,
    },
    weeks: weekOptions,
    enrollments: enrollmentRows,
    pairs: pairRows,
    complaints: complaintRows,
  };
}

function normalizeMemberIds(memberIds) {
  return [...new Set((memberIds || []).map((id) => String(id || '').trim()).filter(Boolean))];
}

async function adminEnrollMembers(weekKey, memberIds) {
  const wk = weekKey || resolveDefaultWeekKey();
  const ids = normalizeMemberIds(memberIds);
  if (!ids.length) return { error: '请选择要报名的会员' };

  const enrolled = [];
  const skipped = [];
  for (const id of ids) {
    const m = await db.findMemberById(id);
    if (!m) {
      skipped.push({ memberId: id, reason: '会员不存在' });
      continue;
    }
    const gender = m.profile?.gender;
    if (gender !== '男' && gender !== '女') {
      skipped.push({ memberId: id, reason: '性别未填写' });
      continue;
    }
    if (await db.isTuesdayMatchEnrolled(id, wk)) {
      skipped.push({ memberId: id, reason: '已报名' });
      continue;
    }
    if ((await isTuesdayMatchBlockedByAdmin(id, wk, m)).banned) {
      skipped.push({ memberId: id, reason: '已被管理员禁配' });
      continue;
    }
    const blockInfo = await getMemberMatchBlockInfo(m);
    if (blockInfo.blocked) {
      skipped.push({ memberId: id, reason: blockInfo.message || '举报审核中，暂停匹配' });
      continue;
    }
    const moodText = fallbackMoodForMember(m);
    const auto = tuesdayMatchEngine.analyzeWeeklyMood(moodText);
    if (auto?.blocked) {
      skipped.push({ memberId: id, reason: '心情违规' });
      continue;
    }
    if (!isEligibleForMatching(m)) {
      skipped.push({ memberId: id, reason: '未完成问卷' });
      continue;
    }
    const genderLimit = await checkEnrollGenderLimit(wk, gender, { memberId: id });
    if (!genderLimit.ok) {
      skipped.push({ memberId: id, reason: genderLimit.error || '报名人数已满' });
      continue;
    }
    await db.upsertTuesdayMatchEnrollment(id, wk, {
      weeklyMood: moodText,
      moodStatus: moodStatusFromAnalysis(auto),
      moodStatusSource: 'auto',
    });
    await clearMemberTuesdayAdminBan(id);
    await logTuesdayApplication({
      memberId: id,
      weekKey: wk,
      weeklyMood: moodText,
      applySource: 'admin',
      outcome: 'success',
      autoMoodStatus: moodStatusFromAnalysis(auto),
      effectiveMoodStatus: moodStatusFromAnalysis(auto),
      message: '管理员解除禁配并报名',
    });
    enrolled.push(id);
  }

  return { ok: true, weekKey: wk, enrolled: enrolled.length, enrolledIds: enrolled, skipped };
}

async function adminSetEnrollmentMoodStatus(weekKey, memberId, moodStatus, note) {
  const wk = weekKey || resolveDefaultWeekKey();
  const id = String(memberId || '').trim();
  if (!id) return { error: '缺少会员 ID' };
  if (!['ok', 'warn', 'blocked'].includes(moodStatus)) {
    return { error: '状态须为 ok / warn / blocked' };
  }

  const enrollment = await db.getTuesdayMatchEnrollment(id, wk);
  if (!enrollment) return { error: '该会员本周尚未报名' };

  const m = await db.findMemberById(id);
  const moodText = enrollment.weekly_mood || (m ? fallbackMoodForMember(m) : '');
  const auto = tuesdayMatchEngine.analyzeWeeklyMood(moodText);
  const updated = await db.setTuesdayMatchEnrollmentMoodStatus(id, wk, {
    moodStatus,
    moodStatusNote: note || MOOD_STATUS_LABELS[moodStatus],
  });
  if (!updated) return { error: '更新失败' };

  await logTuesdayApplication({
    memberId: id,
    weekKey: wk,
    weeklyMood: moodText,
    applySource: 'admin',
    outcome: 'status_update',
    autoMoodStatus: moodStatusFromAnalysis(auto),
    effectiveMoodStatus: moodStatus,
    message: `管理员设为${MOOD_STATUS_LABELS[moodStatus]}`,
    adminNote: note || '',
  });

  return {
    ok: true,
    weekKey: wk,
    memberId: id,
    moodStatus,
    moodStatusLabel: MOOD_STATUS_LABELS[moodStatus],
    moodStatusSource: 'admin',
  };
}

async function getAdminApplicationLogs(weekKey, limit) {
  const wk = weekKey || resolveDefaultWeekKey();
  const rows = await db.listTuesdayMatchApplicationLogs(wk, limit);
  const logs = [];
  for (const row of rows) {
    const m = await db.findMemberById(row.member_id);
    logs.push({
      id: row.id,
      memberId: row.member_id,
      name: m?.profile?.name || '—',
      gender: m?.profile?.gender || '—',
      phone: maskPhone(m?.profile?.phone),
      weekKey: row.week_key,
      weeklyMood: row.weekly_mood || '',
      applySource: row.apply_source,
      applySourceLabel: row.apply_source === 'admin' ? '后台' : row.apply_source === 'auto' ? '自动' : '会员',
      outcome: row.outcome,
      outcomeLabel: {
        success: '报名成功',
        matched: '已匹配',
        waiting: '等待匹配',
        rejected: '已拒绝',
        cancelled: '已取消',
        pending: '待处理',
        status_update: '状态变更',
        complaint_report: '举报提交',
        complaint_review: '举报审核',
      }[row.outcome] || row.outcome,
      autoMoodStatus: row.auto_mood_status,
      autoMoodStatusLabel: MOOD_STATUS_LABELS[row.auto_mood_status] || row.auto_mood_status || '—',
      effectiveMoodStatus: row.effective_mood_status,
      effectiveMoodStatusLabel: MOOD_STATUS_LABELS[row.effective_mood_status] || row.effective_mood_status || '—',
      message: row.message || '',
      autoEnroll: row.auto_enroll,
      adminNote: row.admin_note || '',
      createdAt: row.created_at,
    });
  }
  return { ok: true, weekKey: wk, logs };
}

async function adminCancelEnrollments(weekKey, memberIds) {
  const wk = weekKey || resolveDefaultWeekKey();
  const ids = normalizeMemberIds(memberIds);
  if (!ids.length) return { error: '请选择要取消的会员' };

  let removed = 0;
  let clearedPairs = 0;
  for (const id of ids) {
    const hadPair = await db.findTuesdayMatchResultForMember(id, wk);
    if (hadPair) {
      await db.deleteTuesdayMatchResultForMember(id, wk);
      clearedPairs += 1;
    }
    if (await db.deleteTuesdayMatchEnrollment(id, wk)) removed += 1;
  }

  return { ok: true, weekKey: wk, removed, clearedPairs };
}

async function adminDeletePairs(weekKey, pairIds) {
  const wk = weekKey || resolveDefaultWeekKey();
  const ids = [...new Set((pairIds || [])
    .map((id) => parseInt(id, 10))
    .filter((n) => Number.isInteger(n) && n > 0))];
  if (!ids.length) return { error: '请选择要删除的匹配记录' };

  const removed = await db.deleteTuesdayMatchResultsByIds(wk, ids);
  if (!removed) return { error: '未找到可删除的匹配记录' };

  return { ok: true, weekKey: wk, removed };
}

async function adminBanMemberFromWeek(weekKey, memberId, note) {
  const wk = weekKey || resolveDefaultWeekKey();
  const id = String(memberId || '').trim();
  if (!id) return { error: '缺少会员 ID' };

  const m = await db.findMemberById(id);
  if (!m) return { error: '会员不存在' };

  const enrollment = await db.getTuesdayMatchEnrollment(id, wk);
  const moodText = enrollment?.weekly_mood || fallbackMoodForMember(m);
  const auto = tuesdayMatchEngine.analyzeWeeklyMood(moodText);

  await db.upsertTuesdayMatchWeekExclusion(id, wk, note || '管理员禁配');
  await setMemberTuesdayAdminBan(m, true, note || '管理员禁配');

  const hadPair = await db.findTuesdayMatchResultForMember(id, wk);
  if (hadPair) await db.deleteTuesdayMatchResultForMember(id, wk);
  await db.deleteTuesdayMatchEnrollment(id, wk);

  await logTuesdayApplication({
    memberId: id,
    weekKey: wk,
    weeklyMood: moodText,
    applySource: 'admin',
    outcome: 'rejected',
    autoMoodStatus: moodStatusFromAnalysis(auto),
    effectiveMoodStatus: 'blocked',
    message: '管理员禁配并移出本周',
    adminNote: note || '',
  });

  return { ok: true, weekKey: wk, memberId: id, removed: true, clearedPair: !!hadPair };
}

async function adminRestoreMemberNormal(weekKey, memberId, note) {
  const wk = weekKey || resolveDefaultWeekKey();
  const id = String(memberId || '').trim();
  if (!id) return { error: '缺少会员 ID' };

  let m = await db.findMemberById(id);
  if (!m) return { error: '会员不存在' };

  const auditNote = String(note || '').trim();
  const restoreTypes = [];

  const complaintBlock = await db.findComplaintMatchBlockForMember(id);
  if (complaintBlock?.complaint_status === 'reviewed') {
    const complaintNote = auditNote || '管理员恢复为正常';
    const updated = await db.updateTuesdayMatchComplaintStatus(
      complaintBlock.id,
      'cleared',
      complaintNote,
    );
    if (!updated) return { error: '更新举报状态失败' };
    await tuesdayFeedback.clearComplaintReviewPenalty(id);
    await tuesdayFeedback.clearComplaintReviewPenaltyIfNeeded(id);
    await logTuesdayApplication({
      memberId: id,
      weekKey: wk,
      weeklyMood: '',
      applySource: 'admin',
      outcome: 'complaint_review',
      message: '审核成立已恢复为正常，可参与匹配',
      adminNote: complaintNote,
    });
    return { ok: true, weekKey: wk, memberId: id, restored: true, restoreType: 'complaint_reviewed' };
  }

  const adminBlock = await isTuesdayMatchBlockedByAdmin(id, wk, m);
  if (adminBlock.banned) {
    await clearMemberTuesdayAdminBan(id);
    restoreTypes.push('admin_ban');
    m = await db.findMemberById(id) || m;
  }

  if (tuesdayFeedback.isMemberMatchBlocked(m)) {
    m.meta = m.meta || {};
    m.meta.tuesdayMatchBlocked = false;
    m.meta.tuesdayMatchBlockedReason = '';
    delete m.meta.tuesdayMatchBlockedAt;
    delete m.meta.tuesdayMatchConsecutiveRejects;
    m.meta.updatedAt = new Date().toISOString();
    await members.saveMemberRow(m);
    restoreTypes.push('meta_block');
    m = await db.findMemberById(id) || m;
  }

  const enrollment = await db.getTuesdayMatchEnrollment(id, wk);
  if (resolveMemberMoodBlocked(m, enrollment)) {
    if (enrollment) {
      const updated = await db.setTuesdayMatchEnrollmentMoodStatus(id, wk, {
        moodStatus: 'ok',
        moodStatusNote: auditNote || '管理员设为正常',
      });
      if (!updated) return { error: '更新心情状态失败' };
    } else {
      m.meta = m.meta || {};
      m.meta.tuesdayMatchMoodAdminOverride = 'ok';
      m.meta.updatedAt = new Date().toISOString();
      await members.saveMemberRow(m);
    }
    restoreTypes.push('mood_block');
  }

  if (!restoreTypes.length) {
    return { ok: true, weekKey: wk, memberId: id, restored: false, message: '已是正常状态' };
  }

  await logTuesdayApplication({
    memberId: id,
    weekKey: wk,
    weeklyMood: enrollment?.weekly_mood || '',
    applySource: 'admin',
    outcome: 'status_update',
    effectiveMoodStatus: 'ok',
    message: '管理员设为正常',
    adminNote: auditNote || restoreTypes.join('+'),
  });

  return {
    ok: true,
    weekKey: wk,
    memberId: id,
    restored: true,
    restoreType: restoreTypes.join('+'),
    restoreTypes,
  };
}

async function adminSetComplaintStatus(weekKey, feedbackId, status, note) {
  const wk = weekKey || resolveDefaultWeekKey();
  const id = parseInt(feedbackId, 10);
  if (!Number.isFinite(id) || id <= 0) return { error: '无效记录 ID' };
  const allowed = ['reviewed', 'dismissed', 'cleared'];
  if (!allowed.includes(status)) return { error: '请选择审核结果' };

  const existing = await db.getTuesdayMatchFeedbackById(id);
  if (!existing) return { error: '举报记录不存在' };
  if (existing.week_key !== wk) return { error: '记录不属于当前匹配周' };

  const auditNote = String(note || '').trim();
  if ((status === 'reviewed' || status === 'dismissed') && !auditNote) {
    return { error: '请填写审核原因' };
  }
  if (status === 'cleared' && existing.complaint_status !== 'reviewed') {
    return { error: '仅审核成立后可恢复为正常' };
  }

  const updated = await db.updateTuesdayMatchComplaintStatus(id, status, auditNote);
  if (!updated) return { error: '更新失败' };

  const reported = await db.findMemberById(updated.partner_id);
  const reporter = await db.findMemberById(updated.member_id);
  const statusLabel = tuesdayFeedback.formatComplaintStatusLabel(status) || status;

  if (status === 'reviewed' && reported) {
    await tuesdayFeedback.applyComplaintReviewPenalty(reported);
  } else if ((status === 'cleared' || status === 'dismissed') && updated.partner_id) {
    await tuesdayFeedback.clearComplaintReviewPenaltyIfNeeded(updated.partner_id);
  }

  const outcomeMsg = status === 'cleared'
    ? `已恢复为正常，${reported?.profile?.name || '被举报人'} 可参与匹配`
    : status === 'reviewed'
      ? `审核成立，${reported?.profile?.name || '被举报人'} 暂停匹配`
      : `举报不成立，${reported?.profile?.name || '被举报人'} 可参与匹配`;

  await logTuesdayApplication({
    memberId: updated.partner_id,
    weekKey: wk,
    weeklyMood: '',
    applySource: 'admin',
    outcome: 'complaint_review',
    message: outcomeMsg,
    adminNote: auditNote || `举报人：${reporter?.profile?.name || updated.member_id}`,
  });

  return {
    ok: true,
    weekKey: wk,
    feedbackId: id,
    complaintStatus: status,
    complaintStatusLabel: statusLabel,
    reportedId: updated.partner_id,
    restored: status === 'cleared' || status === 'dismissed',
  };
}

async function getAdminCandidates(weekKey, q) {
  const wk = weekKey || resolveDefaultWeekKey();
  await ensureLegacyBanMetaSynced();
  const enrollments = await db.listTuesdayMatchEnrollments(wk);
  const enrolledSet = new Set(enrollments.map((e) => e.member_id));
  const exclusions = await db.listTuesdayMatchWeekExclusions(wk);
  const exclusionMap = new Map(exclusions.map((e) => [e.member_id, e]));
  const complaintBlockMap = await buildComplaintBlockMap();
  const query = String(q || '').trim().toLowerCase();
  const all = await db.listMembersRaw();

  const candidates = [];
  for (const m of all) {
    const id = m.memberId;
    if (!id || enrolledSet.has(id)) continue;
    const p = m.profile || {};
    if (p.gender !== '男' && p.gender !== '女') continue;
    const adminBanned = isMemberTuesdayAdminBanned(m) || exclusionMap.has(id);
    const banInfo = exclusionMap.get(id);
    const reviewBlock = profileReviewBlock(m);
    const complaintBlock = complaintBlockFromMap(complaintBlockMap, id);
    const metaBlocked = tuesdayFeedback.isMemberMatchBlocked(m);
    const matchBlocked = metaBlocked || complaintBlock?.blocked || reviewBlock?.blocked;
    const baseEligible = isEligibleForMatching(m);
    const moodText = fallbackMoodForMember(m);
    const moodAnalysis = tuesdayMatchEngine.analyzeWeeklyMood(moodText);
    const moodBlocked = resolveMemberMoodBlocked(m);
    const abnormal = adminBanned || !baseEligible || matchBlocked || moodBlocked;
    const complaintPending = complaintBlock?.complaintStatus === 'pending_review';
    const complaintReviewed = complaintBlock?.complaintStatus === 'reviewed';
    let statusLabel = '正常';
    let status = 'ok';
    if (adminBanned) {
      statusLabel = '禁配';
      status = 'banned';
    } else if (reviewBlock?.blocked) {
      statusLabel = reviewBlock.profileReviewStatus === 'rejected' ? '资料未通过' : '资料待审核';
      status = 'profile_review';
    } else if (complaintPending) {
      statusLabel = '举报审核中';
      status = 'complaint_pending';
    } else if (complaintReviewed) {
      statusLabel = '审核成立';
      status = 'complaint_reviewed';
    } else if (moodBlocked) {
      statusLabel = '心情违规';
      status = 'abnormal';
    } else if (matchBlocked) {
      statusLabel = complaintBlock?.statusLabel || '暂停匹配';
      status = 'abnormal';
    } else if (!baseEligible) {
      statusLabel = '未完成问卷';
      status = 'abnormal';
    }
    if (query) {
      const hay = `${p.name || ''} ${p.phone || ''} ${id}`.toLowerCase();
      if (!hay.includes(query)) continue;
    }
    const eligible = !adminBanned && baseEligible && !matchBlocked && !moodBlocked;
    if (!eligible) continue;
    candidates.push({
      memberId: id,
      name: p.name || '—',
      gender: p.gender,
      phone: maskPhone(p.phone),
      eligible,
      abnormal,
      adminBanned,
      banReason: m.meta?.tuesdayMatchAdminBanReason || banInfo?.reason || '',
      status,
      statusLabel,
      complaintPending,
      complaintReviewed,
      canRestoreNormal: adminBanned || complaintReviewed,
      autoEnroll: !!m.meta?.tuesdayMatchAutoEnroll,
      matchBlocked: !!matchBlocked,
      profileReviewStatus: getProfileReviewStatus(m),
      profileReviewBlocked: !!reviewBlock?.blocked,
      profileReviewReason: reviewBlock?.message || '',
    });
    if (candidates.length >= 100) break;
  }

  candidates.sort((a, b) => {
    if (a.adminBanned !== b.adminBanned) return Number(b.adminBanned) - Number(a.adminBanned);
    return Number(b.eligible) - Number(a.eligible);
  });
  return { ok: true, weekKey: wk, candidates };
}

async function listAdminAbnormalMembers(weekKey, opts = {}) {
  const wk = weekKey || resolveDefaultWeekKey();
  await ensureLegacyBanMetaSynced();
  const enrollments = await db.listTuesdayMatchEnrollments(wk);
  const enrolledSet = new Set(enrollments.map((e) => e.member_id));
  const exclusions = await db.listTuesdayMatchWeekExclusions(wk);
  const exclusionMap = new Map(exclusions.map((e) => [e.member_id, e]));
  const complaintBlockMap = await buildComplaintBlockMap();
  const query = String(opts.q || '').trim().toLowerCase();
  const page = Math.max(1, parseInt(opts.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(5, parseInt(opts.pageSize, 10) || 15));
  const rows = [];

  for (const m of await db.listMembersRaw()) {
    const id = m.memberId;
    if (!id) continue;
    const p = m.profile || {};
    if (p.gender !== '男' && p.gender !== '女') continue;

    const reviewBlock = profileReviewBlock(m);
    const complaintBlock = complaintBlockFromMap(complaintBlockMap, id);
    if (complaintBlock?.blocked) continue;

    const adminBanned = isMemberTuesdayAdminBanned(m) || exclusionMap.has(id);
    const banInfo = exclusionMap.get(id);
    const baseEligible = isEligibleForMatching(m);
    const enrollment = await db.getTuesdayMatchEnrollment(id, wk);
    const moodText = enrollment?.weekly_mood || fallbackMoodForMember(m);
    const moodAnalysis = tuesdayMatchEngine.analyzeWeeklyMood(moodText);
    const moodBlocked = resolveMemberMoodBlocked(m, enrollment);
    const metaBlocked = tuesdayFeedback.isMemberMatchBlocked(m);
    if (!adminBanned && baseEligible && !moodBlocked && !metaBlocked && !reviewBlock?.blocked) continue;

    let status = 'abnormal';
    let statusLabel = '状态异常';
    let reason = '';
    if (adminBanned) {
      status = 'banned';
      statusLabel = '禁配';
      reason = m.meta?.tuesdayMatchAdminBanReason || banInfo?.reason || '管理员禁配';
    } else if (reviewBlock?.blocked) {
      status = 'profile_review';
      statusLabel = reviewBlock.profileReviewStatus === 'rejected' ? '资料未通过' : '资料待审核';
      reason = reviewBlock.message;
    } else if (metaBlocked) {
      status = 'blocked';
      statusLabel = '暂停匹配';
      reason = m.meta?.tuesdayMatchBlockedReason || '状态异常';
    } else if (moodBlocked) {
      status = 'mood_blocked';
      statusLabel = '心情违规';
      reason = moodAnalysis?.message || '心情内容不符合规则';
    } else if (!baseEligible) {
      status = 'incomplete_assessment';
      statusLabel = '未完成问卷';
      reason = '未完成三观测评或基础性别信息';
    }

    if (query) {
      const hay = `${p.name || ''} ${p.phone || ''} ${id} ${statusLabel} ${reason}`.toLowerCase();
      if (!hay.includes(query)) continue;
    }

    rows.push({
      memberId: id,
      name: p.name || '—',
      gender: p.gender,
      phone: maskPhone(p.phone),
      status,
      statusLabel,
      reason,
      enrolled: enrolledSet.has(id),
      autoEnroll: !!m.meta?.tuesdayMatchAutoEnroll,
      canRestoreNormal: adminBanned || metaBlocked || moodBlocked,
      createdAt: m.meta?.tuesdayMatchAdminBannedAt || m.meta?.tuesdayMatchBlockedAt || m.meta?.updatedAt || m.registeredAt,
    });
  }

  rows.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;
  return {
    ok: true,
    weekKey: wk,
    page: safePage,
    pageSize,
    total,
    totalPages,
    members: rows.slice(start, start + pageSize),
  };
}

async function getAdminAiDashboard(weekKey, opts = {}) {
  const adminDashboard = require('./tuesday-ai/tuesday-ai-admin-dashboard');
  const wk = weekKey || resolveDefaultWeekKey();
  return adminDashboard.buildAdminAiDashboard(wk, opts);
}

async function getAdminAiIntelligence(weekKey, opts = {}) {
  const adminIntel = require('./tuesday-ai/tuesday-ai-admin-intelligence');
  const wk = weekKey || resolveDefaultWeekKey();
  return adminIntel.buildAdminAiIntelligenceReport(wk, opts);
}

async function getLearningV22Report(weekKey, opts = {}) {
  const learningRead = require('./tuesday-ai/v2.2/tuesday-ai-learning-read');
  const wk = weekKey || resolveDefaultWeekKey();
  return learningRead.buildPublicLearningReport(wk, opts);
}

async function getAdminLearningV22Report(weekKey, opts = {}) {
  const learningRead = require('./tuesday-ai/v2.2/tuesday-ai-learning-read');
  const wk = weekKey || resolveDefaultWeekKey();
  return learningRead.buildAdminLearningReport(wk, opts);
}

async function regenerateAdminLearningV22(weekKey, opts = {}) {
  const learningEngine = require('./tuesday-ai/v2.2/tuesday-ai-match-learning-engine');
  const wk = String(weekKey || resolveDefaultWeekKey()).slice(0, 10);
  if (!learningEngine.isLearningV22Enabled()) {
    return { skipped: true, reason: 'learning_v22_disabled', weekKey: wk };
  }
  if (opts.clearCache !== false) {
    await db.clearAiMatchLearningResultsByWeek(wk);
  }
  return learningEngine.runLearningBatch(wk, { recalcTrigger: 'admin' });
}

async function getAdminTuesdayAiReason(weekKey, memberAId, memberBId) {
  const reasonGen = require('./tuesday-ai/tuesday-ai-reason-generator');
  const wk = String(weekKey || resolveDefaultWeekKey()).slice(0, 10);
  const a = String(memberAId || '').trim();
  const b = String(memberBId || '').trim();
  if (!a || !b) return { error: '请提供 memberA 与 memberB' };
  return reasonGen.getTuesdayAiReason(a, b, wk);
}

async function regenerateAdminTuesdayAiReason(weekKey, memberAId, memberBId, opts = {}) {
  const orchestrator = require('./services/tuesday-ai-intelligence-orchestrator');
  if (opts.fullRecalc) {
    return orchestrator.regeneratePairIntelligence(weekKey, memberAId, memberBId, opts);
  }
  return orchestrator.regeneratePairAiReason(weekKey, memberAId, memberBId, opts);
}

async function regenerateAdminFitReasons(weekKey, opts = {}) {
  const fitBatch = require('./tuesday-ai/tuesday-fit-reason-batch');
  const wk = String(weekKey || resolveDefaultWeekKey()).slice(0, 10);
  return fitBatch.generateFitReasonsForWeek(wk, {
    force: opts.force !== false,
  });
}

module.exports = {
  VECTOR_SIZE,
  getWeekKey,
  resolveWeekKeyCandidates,
  resolveEnrollmentWeekKey,
  resolveMemberStatusWeekKey,
  resolveComputeWeekKey,
  resolveActiveResultsWeekKeys,
  resolveDefaultWeekKey,
  weekKeyAddDays,
  generateTuesdayWeekKeys,
  buildWeekOptions,
  answersToFeatureVector,
  cosineSimilarity,
  bidirectionalScore,
  buildCompatibilityReasons,
  galeShapleyStableMatch,
  runWeeklyMatching,
  enrollByPhone,
  getResultByPhone,
  setAutoEnrollByPhone,
  savePreferencesByPhone,
  cancelEnrollmentByPhone,
  resolveAutoEnrollEffectiveWeekKey,
  canAutoEnrollMemberForWeek,
  ensureAutoEnrollments,
  getAdminOverview,
  getTuesdayEnrollLimits,
  setTuesdayEnrollLimits,
  getTuesdayMatchScoreConfig,
  setTuesdayMatchScoreConfig,
  checkEnrollGenderLimit,
  getAdminAiDashboard,
  getAdminAiIntelligence,
  getLearningV22Report,
  getAdminLearningV22Report,
  regenerateAdminLearningV22,
  getAdminTuesdayAiReason,
  regenerateAdminTuesdayAiReason,
  regenerateAdminFitReasons,
  adminEnrollMembers,
  adminCancelEnrollments,
  adminDeletePairs,
  adminBanMemberFromWeek,
  adminRestoreMemberNormal,
  adminSetEnrollmentMoodStatus,
  getAdminApplicationLogs,
  getAdminCandidates,
  listAdminAbnormalMembers,
  submitMatchConsent,
  submitMatchArrival,
  submitMatchFeedback,
  adminSetComplaintStatus,
};
