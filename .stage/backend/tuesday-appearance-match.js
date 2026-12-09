/**
 * 周二匹配 — 颜值气质偏好（仅 Tuesday Match，与红娘 partner-matching 隔离）
 *
 * 候选人颜值类型读 profile.appearanceType（会员自填）；
 * 求偶侧读 partnerPrefs.appearanceTypePrefs（可选「不限」）。
 */

const appearanceTypes = require('./appearance-types');

const APPEARANCE_PREF_POINTS = 3;
const PREF_WEIGHTS_WITH_APPEARANCE = {
  nice: 5,
  personality: 7,
  appearance: APPEARANCE_PREF_POINTS,
};
const PREF_WEIGHTS_LEGACY = {
  nice: 6,
  personality: 9,
  appearance: 0,
};

const MATCH_RATIO = 1;
const MISMATCH_RATIO = 0.15;
const UNKNOWN_RATIO = 0.45;

function envBool(name, defaultValue = true) {
  const raw = process.env[name];
  if (raw == null || raw === '') return defaultValue;
  const v = String(raw).trim().toLowerCase();
  return v === 'true' || v === '1' || v === 'yes';
}

function isAppearanceMatchEnabled() {
  return envBool('TUESDAY_APPEARANCE_MATCH_ENABLED', true);
}

function resolveCandidateAppearanceType(candidate) {
  if (!candidate) return '';
  return String(
    candidate.tuesdayAppearanceType
    || candidate.profile?.appearanceType
    || ''
  ).trim();
}

function resolveViewerAppearancePrefs(viewer) {
  const pp = viewer?.match?.partnerPrefs || {};
  const raw = pp.appearanceTypePrefs;
  const list = Array.isArray(raw)
    ? raw
    : String(raw || '').split(/[,，、；;\n/|]+/).map((x) => x.trim()).filter(Boolean);
  return appearanceTypes.normalizeAppearancePrefs(list);
}

/**
 * @returns {{ score: number, max: number, status: string, matched: boolean|null, candidateType: string, prefs: string[], reasons: string[], warnings: string[], enabled: boolean }}
 */
function scoreAppearancePreference(viewer, candidate) {
  const max = APPEARANCE_PREF_POINTS;
  const rawPrefs = viewer?.match?.partnerPrefs?.appearanceTypePrefs || [];
  const prefs = resolveViewerAppearancePrefs(viewer);
  const candidateType = resolveCandidateAppearanceType(candidate);
  const hasUnlimited = (Array.isArray(rawPrefs) ? rawPrefs : []).some(
    (p) => String(p).trim() === appearanceTypes.APPEARANCE_UNLIMITED
  );

  if (!isAppearanceMatchEnabled()) {
    return {
      score: 0,
      max: 0,
      status: 'neutral',
      matched: null,
      candidateType,
      prefs,
      reasons: [],
      warnings: [],
      enabled: false,
    };
  }

  if (!prefs.length) {
    return {
      score: max,
      max,
      status: 'neutral',
      matched: null,
      candidateType,
      prefs,
      reasons: [hasUnlimited ? '已选择「不限」，不做颜值气质限制' : '未设置颜值气质偏好，中性计分'],
      warnings: [],
      enabled: true,
    };
  }

  const matched = appearanceTypes.appearanceTypeMatches(candidateType, prefs);
  const reasons = [];
  const warnings = [];

  let score;
  let status;
  if (matched === true) {
    score = Math.round(max * MATCH_RATIO);
    status = 'pass';
    reasons.push(`颜值气质「${candidateType}」符合偏好「${prefs.slice(0, 2).join('、')}」`);
  } else if (matched === false) {
    score = Math.round(max * MISMATCH_RATIO);
    status = 'miss';
    warnings.push(`颜值气质「${candidateType || '未填写'}」不在偏好「${prefs.slice(0, 2).join('、')}」内`);
  } else {
    score = Math.round(max * UNKNOWN_RATIO);
    status = 'unknown';
    warnings.push('对方尚未填写颜值气质自评，已按待确认计分');
  }

  return {
    score,
    max,
    status,
    matched,
    candidateType,
    prefs,
    reasons,
    warnings,
    enabled: true,
  };
}

/** 同步写入 tuesdayAppearanceType，并加载 AI 综合颜值分（照片分析） */
async function enrichPoolWithAppearance(pool = []) {
  const db = require('./db');
  const ids = pool.map((m) => m.memberId).filter(Boolean);
  const beautyRows = ids.length ? await db.listBestBeautyAnalysisForIds(ids) : [];
  const beautyMap = new Map(beautyRows.map((r) => [r.member_id, r]));
  const summaryRows = ids.length ? await db.listMemberBeautySummariesForIds(ids) : [];
  const summaryMap = new Map(summaryRows.map((r) => [r.member_id, r]));

  for (const member of pool) {
    member.tuesdayAppearanceType = resolveCandidateAppearanceType(member);
    const summary = summaryMap.get(member.memberId);
    const row = beautyMap.get(member.memberId);
    if (summary) {
      member.tuesdayBeautyScore = Number(summary.final_beauty_score) || 0;
      member.tuesdayBeautyDetails = null;
    } else if (row) {
      member.tuesdayBeautyScore = Number(row.beauty_score) || 0;
      member.tuesdayBeautyDetails = typeof row.details === 'string'
        ? JSON.parse(row.details)
        : (row.details || {});
    } else {
      member.tuesdayBeautyScore = 0;
      member.tuesdayBeautyDetails = null;
    }
  }
  return pool;
}

const BEAUTY_SCORE_BONUS_MAX = 2;

function isBeautyScoreMatchEnabled() {
  return envBool('TUESDAY_BEAUTY_SCORE_ENABLED', false);
}

function resolveCandidateBeautyScore(candidate) {
  if (!candidate) return 0;
  const n = Number(
    candidate.tuesdayBeautyScore
    || candidate.beautyAnalysis?.beautyScore
    || candidate.photoReview?.beautyScore
    || 0
  );
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * 可选软参考：最多 +2 分，默认关闭；不作为唯一决策依据
 */
function scoreBeautyScoreReference(viewer, candidate) {
  const max = BEAUTY_SCORE_BONUS_MAX;
  const candidateScore = resolveCandidateBeautyScore(candidate);
  if (!isBeautyScoreMatchEnabled()) {
    return {
      score: 0,
      max: 0,
      enabled: false,
      candidateScore,
      status: 'disabled',
    };
  }

  if (candidateScore <= 0) {
    return {
      score: 0,
      max,
      enabled: true,
      candidateScore: 0,
      status: 'unknown',
      reason: '暂无 AI 颜值分析',
    };
  }

  const pp = viewer?.match?.partnerPrefs || {};
  const minPref = Number(pp.appearanceScoreMin);
  if (Number.isFinite(minPref) && minPref > 0 && candidateScore < minPref) {
    return {
      score: 0,
      max,
      enabled: true,
      candidateScore,
      status: 'below_pref',
      reason: `综合颜值 ${candidateScore} 低于偏好下限 ${minPref}`,
    };
  }

  let bonus = 0;
  if (candidateScore >= 82) bonus = 2;
  else if (candidateScore >= 72) bonus = 1;

  return {
    score: bonus,
    max,
    enabled: true,
    candidateScore,
    status: 'scored',
    reason: bonus > 0 ? `AI 综合颜值 ${candidateScore}（参考 +${bonus}）` : `AI 综合颜值 ${candidateScore}`,
  };
}

function getPreferenceWeights() {
  return isAppearanceMatchEnabled() ? PREF_WEIGHTS_WITH_APPEARANCE : PREF_WEIGHTS_LEGACY;
}

function computeAppearanceAffinity(viewer, candidate, observedPref = null) {
  if (!isAppearanceMatchEnabled()) return 0.5;

  const declared = scoreAppearancePreference(viewer, candidate);
  let declaredNorm = 0.5;
  if (declared.status === 'pass') declaredNorm = 1;
  else if (declared.status === 'miss') declaredNorm = 0.2;
  else if (declared.status === 'unknown') declaredNorm = 0.55;
  else if (declared.status === 'neutral') declaredNorm = 0.65;

  if (!observedPref) return declaredNorm;

  const obsPos = observedPref.positivePreference || observedPref.positive_preference || {};
  const obsNeg = observedPref.negativePreference || observedPref.negative_preference || {};
  const candidateType = resolveCandidateAppearanceType(candidate);
  const typeKey = candidateType.replace(/\s/g, '_').toLowerCase();

  let observedNorm = 0.5;
  if (candidateType && obsPos[typeKey]) observedNorm = 0.85;
  if (candidateType && obsNeg[typeKey]) observedNorm = 0.15;

  const dw = observedPref.declaredWeight ?? observedPref.declared_weight ?? 0.6;
  const ow = observedPref.observedWeight ?? observedPref.observed_weight ?? 0.4;

  return Math.max(0, Math.min(1, declaredNorm * dw + observedNorm * ow));
}

module.exports = {
  APPEARANCE_PREF_POINTS,
  PREF_WEIGHTS_WITH_APPEARANCE,
  PREF_WEIGHTS_LEGACY,
  isAppearanceMatchEnabled,
  resolveCandidateAppearanceType,
  resolveViewerAppearancePrefs,
  scoreAppearancePreference,
  enrichPoolWithAppearance,
  isBeautyScoreMatchEnabled,
  resolveCandidateBeautyScore,
  scoreBeautyScoreReference,
  getPreferenceWeights,
  computeAppearanceAffinity,
};
