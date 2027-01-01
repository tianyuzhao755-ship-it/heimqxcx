/**
 * 周五心动配对 — 报名、状态查询、管理端调度（API 路径仍为 /api/tuesday-match/*）
 * 匹配算法见 tuesday-match-engine.js（独立于 assessment-match 模块）
 */
const db = require('./db');
const members = require('./members');
const { profileCompleteness } = require('./profile-completeness');
const { QUESTIONS } = require('./assessment');
const assessmentModel = require('./assessment');
const tuesdayMatchEngine = require('./tuesday-match-engine');
const tuesdayFeedback = require('./tuesday-match-feedback');
const tuesdaySchedule = require('./tuesday-match-schedule');
const VECTOR_SIZE = QUESTIONS.length;

function getProfileReviewStatus(member) {
  return members.normalizeProfileReviewStatus(member?.meta?.profileReviewStatus);
}

function isProfileApprovedForTuesday(member) {
  return getProfileReviewStatus(member) === 'approved';
}

const GENERIC_PROFILE_REVIEW_REASONS = new Set([
  '',
  // 新文案（煤球派对）
  '后台审核通过，可参加煤球派对活动',
  '后台审核通过，可参加煤球派对',
  '资料审核未通过，请修改后重新提交',
  '资料审核未通过，请根据反馈修改后重新提交',
  '新登记资料待后台审核',
  '资料更新后待后台审核',
  '资料待后台审核，通过后即可报名煤球派对活动',
  '资料待后台审核，通过后即可报名煤球派对',
  '资料尚未审核通过，请联系管理员审核资料后再报名煤球派对活动',
  '资料尚未审核通过，请联系管理员审核资料后再报名煤球派对',
  '资料待后台审核，请联系管理员审核资料后再报名煤球派对活动',
  '资料待后台审核，请联系管理员审核资料后再报名煤球派对',
  // 旧文案（周五专场，历史后台数据）
  '后台审核通过，可参加周五专场活动',
  '后台审核通过，可参加周五专场',
  '资料待后台审核，通过后即可报名周五专场活动',
  '资料待后台审核，通过后即可报名周五专场',
  '资料尚未审核通过，请联系管理员审核资料后再报名周五专场活动',
  '资料尚未审核通过，请联系管理员审核资料后再报名周五专场',
  '资料待后台审核，请联系管理员审核资料后再报名周五专场活动',
  '资料待后台审核，请联系管理员审核资料后再报名周五专场',
]);

function isMeaningfulReviewReason(text) {
  const s = String(text || '').trim();
  if (!s) return false;
  if (GENERIC_PROFILE_REVIEW_REASONS.has(s)) return false;
  if (/^资料审核\s*[→\->]+\s*(通过|未通过)\s*$/.test(s)) return false;
  return true;
}

/** 从跟进时间轴解析未通过理由（主理人常写在 followLogs） */
function extractRejectReasonFromFollowLogs(member) {
  const logs = Array.isArray(member?.meta?.followLogs) ? member.meta.followLogs : [];
  for (const log of logs) {
    const content = String(log?.content || '').trim();
    if (!content) continue;
    let m = content.match(/资料审核\s*[→\->]+\s*未通过\s*[：:]\s*(.+)$/);
    if (m && isMeaningfulReviewReason(m[1])) return m[1].trim();
    m = content.match(/(?:审核)?未通过\s*[：:]\s*(.+)$/);
    if (m && isMeaningfulReviewReason(m[1])) return m[1].trim();
    m = content.match(/不通过\s*[：:]\s*(.+)$/);
    if (m && isMeaningfulReviewReason(m[1])) return m[1].trim();
  }
  for (const log of logs) {
    const content = String(log?.content || '').trim();
    const type = String(log?.type || '');
    if (!content) continue;
    if (type === '系统' && /审核\s*[→\->]+\s*通过/.test(content)) continue;
    if (type === '系统' && /资料已更新|新登记|待后台审核/.test(content)) continue;
    if (/(未通过|不通过|审核拒绝|需修改|请重新|不符合|资料问题)/.test(content)) {
      const cleaned = content
        .replace(/^资料审核\s*[→\->]+\s*/, '')
        .replace(/^未通过\s*[：:]\s*/, '')
        .trim();
      if (isMeaningfulReviewReason(cleaned)) return cleaned;
      if (isMeaningfulReviewReason(content)) return content;
    }
  }
  return '';
}

function profileReviewReasonText(member, status) {
  const note = String(member?.meta?.profileReviewNote || '').trim();
  const reason = String(member?.meta?.profileReviewReason || '').trim();
  const fromTimeline = extractRejectReasonFromFollowLogs(member);

  if (status === 'rejected') {
    if (isMeaningfulReviewReason(note)) return note;
    if (isMeaningfulReviewReason(reason)) return reason;
    if (fromTimeline) return fromTimeline;
    return '资料审核未通过，请根据反馈修改后重新提交';
  }
  if (status === 'pending') {
    if (isMeaningfulReviewReason(reason)) return reason;
    if (isMeaningfulReviewReason(note)) return note;
    return '资料待后台审核，通过后即可报名煤球派对';
  }
  return isMeaningfulReviewReason(reason) ? reason : '';
}

function profileReviewBlock(member) {
  const status = getProfileReviewStatus(member);
  if (status === 'approved') return null;
  return {
    blocked: true,
    blockedReason: `profile_review_${status}`,
    profileReviewStatus: status,
    profileReviewReason: profileReviewReasonText(member, status),
    message: profileReviewReasonText(member, status),
  };
}

function attachProfileReviewFields(payload, member) {
  if (!payload || !member) return payload;
  const status = getProfileReviewStatus(member);
  const reason = profileReviewReasonText(member, status);
  return {
    ...payload,
    profileCompleteness: profileCompleteness(member),
    profileReviewStatus: status,
    profileReviewPending: status === 'pending',
    profileReviewRejected: status === 'rejected',
    profileReviewReason: status === 'approved' ? '' : reason,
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

/** 当前匹配周标识（以周二为结果发布日，北京时间） */
function getWeekKey(date = new Date()) {
  const { y, m, d, day } = getChinaDateParts(date);
  const daysSinceTuesday = (day + 5) % 7;
  const t = new Date(Date.UTC(y, m - 1, d - daysSinceTuesday));
  return formatDateKey(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** 与当前时刻相关的候选周二（next / calendar / prev） */
function resolveWeekKeyCandidates(now = new Date()) {
  const cur = getWeekKey(now);
  return [weekKeyAddDays(cur, 7), cur, weekKeyAddDays(cur, -7)];
}

/** 会员报名目标周：优先处于「报名时段」的 upcoming 周二 */
function resolveEnrollmentWeekKey(now = new Date()) {
  const cur = getWeekKey(now);
  const next = weekKeyAddDays(cur, 7);
  for (const wk of [next, cur]) {
    if (tuesdaySchedule.getWeekPhase(wk, now).canEnroll) return wk;
  }
  return next;
}

/** 会员状态查询主周：结果/计算/见面期看对应周二；结果后至下期报名前仍挂当前周二 */
function resolveMemberStatusWeekKey(now = new Date()) {
  for (const wk of resolveWeekKeyCandidates(now)) {
    const phase = tuesdaySchedule.getWeekPhase(wk, now);
    if (phase.phase === 'results' || phase.phase === 'compute' || phase.phase === 'meeting') {
      return wk;
    }
  }
  // 专场安排开始后至下期报名前：仍属本周二周期
  // （含周二 8:00–9:00 空档、结果后至见面、见面后至周五 21:00）
  const cur = getWeekKey(now);
  const curSch = tuesdaySchedule.getWeekSchedule(cur);
  const next = weekKeyAddDays(cur, 7);
  const nextSch = tuesdaySchedule.getWeekSchedule(next);
  const t = now.getTime();
  if (curSch && t >= curSch.computeStart && (!nextSch || t < nextSch.regStart)) {
    return cur;
  }
  return resolveEnrollmentWeekKey(now);
}

/** 当前处于专场安排窗口的周二（若无则 null） */
function resolveComputeWeekKey(now = new Date()) {
  for (const wk of resolveWeekKeyCandidates(now)) {
    if (tuesdaySchedule.getWeekPhase(wk, now).canRunMatch) return wk;
  }
  return null;
}

/** 当前处于结果处理窗口的周二列表 */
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

/** 生成前后若干周的周二日期列表（降序） */
function generateTuesdayWeekKeys(centerDate = new Date(), pastWeeks = 8, futureWeeks = 8) {
  const d = new Date(centerDate);
  const day = d.getDay();
  const daysSinceTuesday = (day + 5) % 7;
  d.setDate(d.getDate() - daysSinceTuesday);
  d.setHours(0, 0, 0, 0);
  const keys = [];
  for (let i = futureWeeks; i >= -pastWeeks; i -= 1) {
    const t = new Date(d);
    t.setDate(t.getDate() + i * 7);
    keys.push(t.toISOString().slice(0, 10));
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

function hasCompletedAssessment(member) {
  const answers = member?.assessment?.answers;
  return !!answers && Object.keys(answers).length >= Math.ceil(QUESTIONS.length * 0.8);
}

function isEligibleForMatching(member) {
  if (!isProfileApprovedForTuesday(member) || profileCompleteness(member) < 60) return false;
  if (!hasCompletedAssessment(member)) return false;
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
      || '专场参与资格已暂停',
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
        ? '您的专场参与资格已暂停（24 小时未处理已自动拒绝并降权），请联系煤球管理员'
        : reason === 'consecutive_reject'
          ? '您已被暂停参与煤球派对（连续拒绝两次），请联系煤球管理员'
          : '您已被暂停参与煤球派对，请联系煤球管理员';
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
    const moodText = fallbackMoodForMember(m);
    const auto = tuesdayMatchEngine.analyzeWeeklyMood(moodText);
    if (auto?.blocked) continue;
    const inserted = await db.upsertTuesdayMatchEnrollment(m.memberId, weekKey, {
      weeklyMood: moodText,
      moodStatus: moodStatusFromAnalysis(auto),
      moodStatusSource: 'auto',
    });
    if (!inserted) continue;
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
  member.meta.updatedAt = new Date().toISOString();
  await members.saveMemberRow(member);
}

/** 取消次数改由小程序本地缓存统计，服务端不再记录/校验每日取消配额 */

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
  if (!result.error && reportReason) {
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
  return result;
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

async function runWeeklyMatching(weekKey, { force = false, now = new Date() } = {}) {
  const wk = weekKey || resolveComputeWeekKey(now) || resolveDefaultWeekKey(now);
  const phase = tuesdaySchedule.getWeekPhase(wk);
  if (!force && !phase.canRunMatch) {
    return {
      ok: false,
      error: `当前不在专场安排时段（${phase.label}）。允许时段：周一 23:00 – 周二 8:00（北京时间）`,
      weekKey: wk,
      matched: 0,
      phase: phase.phase,
    };
  }

  await ensureAutoEnrollments(wk);
  const enrollments = await db.listTuesdayMatchEnrollments(wk);
  if (enrollments.length < 2) {
    return { ok: true, weekKey: wk, matched: 0, message: '报名人数不足，待凑齐后安排专场' };
  }

  const memberMap = new Map();
  const moodMap = new Map();
  const moodAnalysisMap = new Map();
  const complaintBlockMap = await buildComplaintBlockMap();
  for (const e of enrollments) {
    const m = await db.findMemberById(e.member_id);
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
  const { men, women } = splitByGender(pool);
  if (!men.length || !women.length) {
    return { ok: true, weekKey: wk, matched: 0, message: '需男女均有报名且完成问卷' };
  }

  const historicalKeys = await db.listTuesdayMatchBlockedPairKeys(wk);
  const blockedPairs = new Set(historicalKeys);
  const engineResult = tuesdayMatchEngine.runTuesdayMatching(pool, moodMap, moodAnalysisMap, blockedPairs);
  await db.clearTuesdayMatchResults(wk);

  const { packReasonsForStorage } = require('./tuesday-match-reasons');
  for (const pair of engineResult.pairs) {
    await db.insertTuesdayMatchResult({
      weekKey: wk,
      memberAId: pair.memberAId,
      memberBId: pair.memberBId,
      score: pair.score,
      reasons: packReasonsForStorage(pair),
    });
  }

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
  };
}

function formatMatchPayload(member, result) {
  const partnerId = result.member_a_id === member.memberId
    ? result.member_b_id
    : result.member_a_id;
  return {
    partnerId,
    name: null,
    score: result.score,
    reasons: parseReasons(result.reasons),
  };
}

async function resolveMemberWeekStatus(member, opts = {}) {
  const weekKey = opts.weekKey || resolveMemberStatusWeekKey();
  let current = member;

  const blockInfo = await getMemberMatchBlockInfo(current);
  if (blockInfo.blocked) {
    const isProfileReview = String(blockInfo.blockedReason || '').startsWith('profile_review_');
    return attachProfileReviewFields({
      ok: true,
      status: isProfileReview ? 'profile_review' : 'blocked',
      weekKey,
      memberId: current.memberId,
      blocked: !isProfileReview,
      profileReviewBlocked: isProfileReview,
      blockedReason: blockInfo.blockedReason || 'blocked',
      complaintStatus: blockInfo.complaintStatus,
      message: blockInfo.message,
    }, current);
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

  const pendingDateFeedback = await tuesdayFeedback.findPendingDateFeedback(current.memberId);
  if (pendingDateFeedback.blocked && !opts.ignorePendingFeedback) {
    return tuesdayFeedback.buildMatchedStatusResponse(
      current,
      pendingDateFeedback.weekKey,
      pendingDateFeedback.result,
      {
        pendingDateFeedback: true,
        pendingForWeekKey: pendingDateFeedback.weekKey,
        message: '请先完成派对反馈，再继续使用煤球派对',
      },
    );
  }

  const pendingGate = await tuesdayFeedback.checkPendingDateFeedbackGate(
    current.memberId,
    weekKey,
  );
  if (pendingGate.blocked && !opts.ignorePendingFeedback) {
    return tuesdayFeedback.buildMatchedStatusResponse(
      current,
      pendingGate.weekKey,
      pendingGate.result,
      {
        pendingDateFeedback: true,
        pendingForWeekKey: pendingGate.weekKey,
        message: `请先提交 ${pendingGate.weekKey} 周的派对反馈，再查看新的专场结果`,
      },
    );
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
      const moodText = opts.weeklyMood != null
        ? String(opts.weeklyMood).trim()
        : String(existing?.weekly_mood || '').trim() || fallbackMoodForMember(current);
      const autoAnalysis = tuesdayMatchEngine.analyzeWeeklyMood(moodText);
      const inserted = await db.upsertTuesdayMatchEnrollment(current.memberId, weekKey, {
        weeklyMood: opts.weeklyMood != null ? opts.weeklyMood : undefined,
        moodStatus: moodStatusFromAnalysis(autoAnalysis),
        moodStatusSource: opts.weeklyMood != null ? 'member' : 'auto',
      });
      if (!inserted) return { error: '本期报名已满', isFull: true, weekKey };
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
      // 结果未到可查看窗：仍返回报名管理标记，否则小程序端取消/报名按钮会消失
      return withEnrollmentManageFlags({
        ok: true,
        status: 'waiting',
        weekKey,
        memberId: current.memberId,
        enrolled: enrolled || true,
        autoEnroll: auto,
        phase: access.phase,
        phaseHint: access.phaseHint,
        message: access.message,
      }, weekKey, refreshed);
    }
    return withEnrollmentManageFlags(
      tuesdayFeedback.buildMatchedStatusResponse(current, weekKey, result),
      weekKey,
      refreshed,
    );
  }

  if (enrolled) {
    const phaseInfo = tuesdaySchedule.getWeekPhase(weekKey);
    const weekLabel = formatEnrollmentWeekLabel(weekKey);
    if (phaseInfo.phase === 'results') {
      const nextEnrollWeek = resolveEnrollmentWeekKey();
      return withEnrollmentManageFlags({
        ok: true,
        status: 'unmatched',
        weekKey,
        weekLabel,
        memberId: current.memberId,
        enrolled: true,
        autoEnroll: auto,
        phase: 'results',
        phaseSchedule: tuesdaySchedule.formatScheduleHint(weekKey),
        nextEnrollWindow: '每周五 21:00 – 下周一 22:00',
        nextWeekLabel: formatEnrollmentWeekLabel(nextEnrollWeek),
        message: '本期未留座成功：这一桌刚好没拼齐，下轮再来，煤球会继续帮你留意',
      }, weekKey, refreshed);
    }
    let waitingMessage = `已报名，等待 ${weekLabel} 9:00 公布结果`;
    if (phaseInfo.phase === 'compute') {
      waitingMessage = '报名已截止，系统正在自动匹配，周二 9:00 公布结果';
    } else if (phaseInfo.phase === 'meeting') {
      waitingMessage = '本期见面进行中（周五 18:00 – 20:00）';
    } else if (phaseInfo.phase === 'idle' || phaseInfo.phase === 'registration') {
      waitingMessage = `已报名本期专场，结果于 ${weekLabel} 9:00 公布`;
    }
    return withEnrollmentManageFlags({
      ok: true,
      status: 'waiting',
      weekKey,
      weekLabel,
      memberId: current.memberId,
      enrolled: true,
      autoEnroll: auto,
      phase: phaseInfo.phase,
      phaseSchedule: tuesdaySchedule.formatScheduleHint(weekKey),
      message: waitingMessage,
    }, weekKey, refreshed);
  }

  const enrollTargetWeek = resolveEnrollmentWeekKey();
  const statusPhaseInfo = tuesdaySchedule.getWeekPhase(weekKey);
  if (
    statusPhaseInfo.phase === 'compute' ||
    statusPhaseInfo.phase === 'results' ||
    statusPhaseInfo.phase === 'meeting'
  ) {
    const weekLabel = formatEnrollmentWeekLabel(weekKey);
    const nextEnrollWeek = resolveEnrollmentWeekKey();
    return withEnrollmentManageFlags({
      ok: true,
      status: 'missed_enrollment',
      weekKey,
      weekLabel,
      memberId: current.memberId,
      enrolled: false,
      autoEnroll: auto,
      phase: statusPhaseInfo.phase,
      canEnroll: false,
      phaseSchedule: tuesdaySchedule.formatScheduleHint(weekKey),
      nextEnrollWindow: '每周五 21:00 – 下周一 22:00',
      nextWeekLabel: formatEnrollmentWeekLabel(nextEnrollWeek),
      message: statusPhaseInfo.phase === 'compute'
        ? '未报名本次活动，报名已于周一 22:00 截止'
        : statusPhaseInfo.phase === 'meeting'
          ? '未报名本次活动，本期见面进行中，可参与下次活动'
          : '未报名本次活动，可参与下次活动',
    }, weekKey, refreshed);
  }

  const capacity = await db.getTuesdayMatchCapacity(enrollTargetWeek);
  const enrollPhase = tuesdaySchedule.getWeekPhase(enrollTargetWeek);
  const canEnroll = enrollPhase.canEnroll;
  const weekLabel = formatEnrollmentWeekLabel(enrollTargetWeek);
  const effectiveFrom = refreshed.meta?.tuesdayMatchAutoEnrollFromWeekKey;
  const autoMessage = effectiveFrom && effectiveFrom > enrollTargetWeek
    ? `已开启自动报名，不影响本期操作；${formatEnrollmentWeekLabel(effectiveFrom)} 起报名时段自动续报`
    : '已开启自动报名，不影响本期操作；下次报名时段（周五 21:00 – 下周一 22:00）自动续报';
  return withEnrollmentManageFlags({
    ok: true,
    status: 'not_enrolled',
    ...capacity,
    weekKey: enrollTargetWeek,
    weekLabel,
    memberId: current.memberId,
    enrolled: false,
    autoEnroll: auto,
    phase: enrollPhase.phase,
    canEnroll,
    message: auto
      ? autoMessage
      : canEnroll
        ? `报名开放中，本期结果将于 ${weekLabel} 9:00 公布`
        : '当前不在报名时段，开放时间为每周五 21:00 – 下周一 22:00',
  }, enrollTargetWeek, refreshed);
}

function formatEnrollmentWeekLabel(weekKey) {
  const parts = String(weekKey || '').slice(0, 10).split('-').map(Number);
  if (parts.length < 3) return weekKey || '';
  return `${parts[1]}月${parts[2]}日（周二）`;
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
  const meetingWeekKey = tuesdaySchedule.normalizeWeekKeyToTuesday(weekKey);
  const base = {
    ...payload,
    ...extras,
    weekKey: payload.weekKey ? tuesdaySchedule.normalizeWeekKeyToTuesday(payload.weekKey) : payload.weekKey,
    canEnroll: phaseInfo.canEnroll,
    canManageEnrollment: canManageEnrollmentForWeek(weekKey, now),
    phaseWindow: '每周五 21:00 – 下周一 22:00',
    meetingLabel: tuesdaySchedule.formatMeetingWindowLabel(meetingWeekKey),
  };
  return member ? attachProfileReviewFields(base, member) : base;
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
    const isProfileReview = String(blockInfo.blockedReason || '').startsWith('profile_review_');
    return {
      error: blockInfo.message || '您的专场参与资格已暂停，请联系主理人',
      blocked: !isProfileReview,
      profileReviewPending: blockInfo.profileReviewStatus === 'pending',
      profileReviewRejected: blockInfo.profileReviewStatus === 'rejected',
      profileReviewStatus: blockInfo.profileReviewStatus || '',
      profileReviewReason: blockInfo.profileReviewReason || blockInfo.message || '',
      blockedReason: blockInfo.blockedReason,
      complaintStatus: blockInfo.complaintStatus,
    };
  }

  const completeness = profileCompleteness(member);
  if (completeness < 60) {
    return { error: '资料完整度需达到60%才能报名，请先完善资料', profileIncomplete: true, profileCompleteness: completeness };
  }

  const pendingGate = await tuesdayFeedback.checkPendingDateFeedbackGate(
    member.memberId,
    resolveEnrollmentWeekKey(),
  );
  if (pendingGate.blocked) {
    return {
      error: `请先提交 ${pendingGate.weekKey} 周的派对反馈后再报名`,
      pendingDateFeedback: true,
      pendingForWeekKey: pendingGate.weekKey,
    };
  }

  if (!isEligibleForMatching(member)) {
    return {
      error: '请先完成三观测评问卷',
      memberId: member.memberId,
      needAssessment: true,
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

  const result = await resolveMemberWeekStatus(member, {
    weekKey,
    forceEnroll: true,
    weeklyMood: opts.weeklyMood,
  });
  if (!result.error) {
    await clearManualCancelForWeek(member, weekKey);
    result.manualCancelThisWeek = false;
  }
  await logEnrollApplication(member, weekKey, {
    weeklyMood: moodText,
    applySource: 'member',
    autoEnroll: opts.autoEnroll,
  }, result);
  return result;
}

async function getResultByPhone(phone) {
  const digits = String(phone || '').replace(/\s/g, '').replace(/\D/g, '');
  if (!/^1\d{10}$/.test(digits)) {
    return { error: '请输入正确的 11 位手机号' };
  }

  const member = await db.findMemberByPhone(digits);
  if (!member) return { error: '未找到该手机号' };

  return resolveMemberWeekStatus(member, {
    forceEnroll: false,
  });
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

  // 资料待审核 / 未通过：不允许开启自动报名（与小程序端开关置灰一致）
  if (enabled) {
    const reviewBlock = profileReviewBlock(member);
    if (reviewBlock?.blocked) {
      const status = reviewBlock.profileReviewStatus;
      return {
        error:
          status === 'rejected'
            ? '资料审核未通过，请修改资料后重新提交'
            : '资料审核通过后才能开启自动报名',
        blocked: true,
        profileReviewPending: status === 'pending',
        profileReviewRejected: status === 'rejected',
        profileReviewStatus: status || '',
        blockedReason: reviewBlock.blockedReason,
      };
    }
  }

  if (enabled && profileCompleteness(member) < 60) {
    return { error: '资料完整度需达到60%才能开启自动报名', profileIncomplete: true, profileCompleteness: profileCompleteness(member) };
  }

  if (enabled && !hasCompletedAssessment(member)) {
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

  if (enabled && !['男', '女'].includes(member.profile?.gender)) {
    return { error: '请先完善性别资料后再开启自动报名', profileIncomplete: true };
  }

  if (enabled) {
    const blockInfo = await getMemberMatchBlockInfo(member);
    if (blockInfo.blocked) {
      return {
        error: blockInfo.message || '您的专场参与资格已暂停，请联系主理人',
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

  return result;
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
  const { parseReasonsPayload } = require('./tuesday-match-reasons');
  return parseReasonsPayload(raw).all;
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
            ? '暂停参与'
            : eligible
              ? '可参与'
              : baseEligible
                ? '暂停参与'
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
    const { parseReasonsPayload, formatMeetNoLabel, reasonsForMember } = require('./tuesday-match-reasons');
    const reasonPack = parseReasonsPayload(row.reasons);
    const reasons = reasonPack.all;
    const matchKind = reasons.some((r) => String(r).includes('双向 TOP1')) ? 'mutual-top1' : 'score-greedy';
    const aAccepted = !!(feedbackA?.consentSubmitted && feedbackA.decision === 'accept');
    const bAccepted = !!(feedbackB?.consentSubmitted && feedbackB.decision === 'accept');
    const aRejected = !!(feedbackA?.consentSubmitted && feedbackA.decision === 'reject');
    const bRejected = !!(feedbackB?.consentSubmitted && feedbackB.decision === 'reject');
    // meet_no = 序号列数字，与小程序煤球座位号同源
    const pairRank = Number(row.meet_no);
    const meetNo = Number.isFinite(pairRank) && pairRank >= 1
      ? formatMeetNoLabel(pairRank)
      : '';
    // 表头为男方/女方：按性别摆列
    const aIsMale = ma?.profile?.gender === '男';
    const bIsMale = mb?.profile?.gender === '男';
    const maleSide = aIsMale && !bIsMale ? 'a' : (!aIsMale && bIsMale ? 'b' : 'a');
    const left = maleSide === 'a' ? ma : mb;
    const right = maleSide === 'a' ? mb : ma;
    const feedbackLeft = maleSide === 'a' ? feedbackA : feedbackB;
    const feedbackRight = maleSide === 'a' ? feedbackB : feedbackA;
    const reasonsLeft = reasonsForMember(
      row.reasons,
      left?.memberId,
      row.member_a_id,
      row.member_b_id,
      left?.profile?.name,
    );
    const reasonsRight = reasonsForMember(
      row.reasons,
      right?.memberId,
      row.member_a_id,
      row.member_b_id,
      right?.profile?.name,
    );
    pairRows.push({
      id: row.id,
      pairRank: Number.isFinite(pairRank) && pairRank >= 1 ? Math.floor(pairRank) : null,
      meetNo,
      memberAId: row.member_a_id,
      memberBId: row.member_b_id,
      nameA: left?.profile?.name || '—',
      nameB: right?.profile?.name || '—',
      genderA: left?.profile?.gender || '—',
      genderB: right?.profile?.gender || '—',
      wechatA: String(left?.profile?.wechat || '').trim() || '—',
      wechatB: String(right?.profile?.wechat || '').trim() || '—',
      meiqiuTypeA: left?.assessment?.meiqiuType?.name || left?.values?.meiqiuType?.name || '',
      meiqiuTypeB: right?.assessment?.meiqiuType?.name || right?.values?.meiqiuType?.name || '',
      score: row.score,
      reasons,
      reasonsA: reasonsLeft,
      reasonsB: reasonsRight,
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
      feedbackA: feedbackLeft,
      feedbackB: feedbackRight,
    });
  }
  pairRows.sort((a, b) => {
    const ra = a.pairRank == null ? Number.MAX_SAFE_INTEGER : a.pairRank;
    const rb = b.pairRank == null ? Number.MAX_SAFE_INTEGER : b.pairRank;
    return ra - rb;
  });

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

  return {
    ok: true,
    weekKey: wk,
    currentWeekKey,
    ...(await db.getTuesdayMatchCapacity(wk)),
    hasResults: results.length > 0,
    phase: phaseInfo.phase,
    phaseLabel: phaseInfo.label,
    phaseHint: tuesdaySchedule.formatScheduleHint(wk),
    canRunMatch: phaseInfo.canRunMatch,
    canAutoRunMatch: phaseInfo.canRunMatch,
    canEnroll: phaseInfo.canEnroll,
    stats: {
      enrolled: enrollments.length,
      eligible: enrollmentRows.filter((r) => r.eligible).length,
      eligibleMen,
      eligibleWomen,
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
      skipped.push({ memberId: id, reason: blockInfo.message || '举报审核中，暂停参与' });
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
    const inserted = await db.upsertTuesdayMatchEnrollment(id, wk, {
      weeklyMood: moodText,
      moodStatus: moodStatusFromAnalysis(auto),
      moodStatusSource: 'auto',
    });
    if (!inserted) { skipped.push({ memberId: id, reason: '本期报名已满' }); continue; }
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
        matched: '已安排',
        waiting: '等待专场安排',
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
      message: '审核成立已恢复为正常，可参与煤球派对活动',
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

/**
 * 清掉某期某些会员的意向/到场/反馈记录（仅测试模式）。
 *
 * 见 db.deleteTuesdayMatchFeedbacks 的说明：
 * 线上「24 小时未处理自动拒绝」留下的 reject 行会让会员这一期
 * 再也点不了「确认留座」。手动测试需要重置到干净起点。
 *
 * ⚠️ 只在 TUESDAY_MATCH_TEST_MODE=1 时允许调用。
 */
async function adminResetMatchFeedbacks(weekKey, memberIds) {
  if (process.env.TUESDAY_MATCH_TEST_MODE !== '1') {
    return { error: '仅测试模式可用' };
  }
  const wk = weekKey || resolveDefaultWeekKey();
  const ids = normalizeMemberIds(memberIds);
  if (!ids.length) return { error: '请选择要清理的会员' };

  const result = await db.deleteTuesdayMatchFeedbacks(wk, ids);
  return {
    ok: true,
    weekKey: wk,
    removed: result.removed,
    memberIds: result.memberIds,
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
    ? `已恢复为正常，${reported?.profile?.name || '被举报人'} 可参与煤球派对活动`
    : status === 'reviewed'
      ? `审核成立，${reported?.profile?.name || '被举报人'} 暂停参与`
      : `举报不成立，${reported?.profile?.name || '被举报人'} 可参与煤球派对活动`;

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
      statusLabel = complaintBlock?.statusLabel || '暂停参与';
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
      profileReviewReason: reviewBlock?.profileReviewReason || reviewBlock?.message || '',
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
      statusLabel = '暂停参与';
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
  cancelEnrollmentByPhone,
  resolveAutoEnrollEffectiveWeekKey,
  canAutoEnrollMemberForWeek,
  ensureAutoEnrollments,
  getAdminOverview,
  adminEnrollMembers,
  adminCancelEnrollments,
  adminDeletePairs,
  adminBanMemberFromWeek,
  adminRestoreMemberNormal,
  adminResetMatchFeedbacks,
  adminSetEnrollmentMoodStatus,
  getAdminApplicationLogs,
  getAdminCandidates,
  listAdminAbnormalMembers,
  submitMatchConsent,
  submitMatchFeedback,
  adminSetComplaintStatus,
};
