/**
 * 婚恋风险分析器（原不匹配检测器）
 *
 * 输入：匹配 score、双方画像、66 题、心情、历史反馈
 * 输出：risk_level、warning_type、high_score_low_fit、low_score_high_potential 等
 *
 * 不参与配对、不调用 match engine、不修改 score。
 */

const db = require('../db');
const aiService = require('../ai-service');
const assessmentModel = require('../assessment');
const { buildMemberBundle } = require('../member-ai-match-reason');
const predictor = require('./relationship-success-predictor');
const mismatchPrompt = require('../ai-prompt/ai-mismatch-detector');

const MAX_PARSE_RETRY = 2;
const HISTORY_LIMIT = 12;

const HIGH_SCORE_THRESHOLD = 68;
const LOW_SCORE_THRESHOLD = 58;
const LOW_FIT_THRESHOLD = 52;
const HIGH_POTENTIAL_FIT = 62;
const SCORE_GAP_THRESHOLD = 18;
const WARNING_TYPES = ['emotional', 'values', 'communication', 'lifestyle'];

const ATTACHMENT_CLASH = [
  ['焦虑', '回避'],
  ['焦虑型', '回避型'],
  ['anxious', 'avoidant'],
  ['焦虑依恋', '回避依恋'],
];

const COMM_DIRECT = /直接|外向|主动|快节奏|直率|爽快/;
const COMM_INDIRECT = /内敛|慢热|被动|含蓄|内向|谨慎/;

function clampPct(n) {
  const x = parseInt(n, 10);
  if (!Number.isFinite(x)) return 0;
  return Math.max(0, Math.min(100, x));
}

function boundedString(value, max = 300) {
  const s = String(value || '').trim();
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

function normalizePairIds(memberAId, memberBId) {
  const a = String(memberAId || '').trim();
  const b = String(memberBId || '').trim();
  if (!a || !b) return null;
  return a <= b ? [a, b] : [b, a];
}

function pairKey(memberAId, memberBId, weekKey) {
  const ids = normalizePairIds(memberAId, memberBId);
  if (!ids) return null;
  const wk = weekKey ? String(weekKey).slice(0, 10) : '';
  return wk ? `${ids[0]}|${ids[1]}|${wk}` : `${ids[0]}|${ids[1]}`;
}

function mapFeedbackRow(row) {
  if (!row) return null;
  return {
    memberId: row.member_id,
    partnerId: row.partner_id,
    decision: row.decision,
    overallScore: row.overall_score,
    continueInterest: row.continue_interest,
    scoreAppearance: row.score_appearance,
    scoreCommunication: row.score_communication,
    scoreValues: row.score_values,
    interestedPoints: row.interested_points || '',
    concernPoints: row.concern_points || '',
    rejectReasons: row.reject_reasons || [],
    complaintStatus: row.complaint_status,
    updatedAt: row.updated_at?.toISOString?.() || row.updated_at,
  };
}

function buildAiProfileSnapshot(aiProfile) {
  if (!aiProfile || aiProfile.status !== 'success') {
    return {
      available: false,
      status: aiProfile?.status || 'missing',
      note: aiProfile?.status === 'failed'
        ? boundedString(aiProfile.errorMessage || 'AI 画像生成失败', 120)
        : '尚未生成 AI 画像',
    };
  }
  return {
    available: true,
    summary: boundedString(aiProfile.summary, 200),
    personalityTags: (aiProfile.personalityTags || []).slice(0, 8),
    growthTags: (aiProfile.growthTags || []).slice(0, 6),
    emotionTags: (aiProfile.emotionTags || []).slice(0, 6),
    communicationStyle: aiProfile.communicationStyle || '',
    attachmentType: aiProfile.attachmentType || '',
    idealVsReal: (aiProfile.idealVsReal || []).slice(0, 4),
    learningNotes: boundedString(aiProfile.learningNotes, 160),
    generatedAt: aiProfile.generatedAt || null,
  };
}

function hasAttachmentClash(typeA, typeB) {
  const a = String(typeA || '').trim().toLowerCase();
  const b = String(typeB || '').trim().toLowerCase();
  if (!a || !b) return false;
  return ATTACHMENT_CLASH.some(([x, y]) => {
    const xl = x.toLowerCase();
    const yl = y.toLowerCase();
    return (a.includes(xl) && b.includes(yl)) || (a.includes(yl) && b.includes(xl));
  });
}

function hasCommunicationClash(styleA, styleB) {
  const a = String(styleA || '');
  const b = String(styleB || '');
  if (!a || !b) return false;
  const aDirect = COMM_DIRECT.test(a);
  const aIndirect = COMM_INDIRECT.test(a);
  const bDirect = COMM_DIRECT.test(b);
  const bIndirect = COMM_INDIRECT.test(b);
  return (aDirect && bIndirect) || (aIndirect && bDirect);
}

function scoreAiProfileFit(aiProfileA, aiProfileB) {
  const snapA = buildAiProfileSnapshot(aiProfileA);
  const snapB = buildAiProfileSnapshot(aiProfileB);
  const signals = [];

  if (!snapA.available || !snapB.available) {
    return {
      score: 50,
      confidence: '低',
      signals: [
        !snapA.available ? `会员 A ${snapA.note}` : null,
        !snapB.available ? `会员 B ${snapB.note}` : null,
      ].filter(Boolean),
      source: 'ai_profile_missing',
    };
  }

  let score = 68;

  if (hasAttachmentClash(snapA.attachmentType, snapB.attachmentType)) {
    score -= 18;
    signals.push(`依恋风格可能冲突：${snapA.attachmentType} × ${snapB.attachmentType}`);
  }

  if (hasCommunicationClash(snapA.communicationStyle, snapB.communicationStyle)) {
    score -= 12;
    signals.push(`沟通节奏差异：${snapA.communicationStyle} vs ${snapB.communicationStyle}`);
  }

  const tagsA = new Set([
    ...(snapA.personalityTags || []),
    ...(snapA.emotionTags || []),
  ].map((t) => String(t).trim()).filter(Boolean));
  const tagsB = new Set([
    ...(snapB.personalityTags || []),
    ...(snapB.emotionTags || []),
  ].map((t) => String(t).trim()).filter(Boolean));
  const sharedTags = [...tagsA].filter((t) => tagsB.has(t));
  if (sharedTags.length >= 2) score += 8;
  else if (!sharedTags.length && tagsA.size && tagsB.size) {
    score -= 6;
    signals.push('AI 人格/情绪标签重叠较少');
  }

  const idealConflicts = [...(snapA.idealVsReal || []), ...(snapB.idealVsReal || [])]
    .filter((item) => /差距|冲突|不符|难|风险/.test(String(item?.gap || item?.note || item)));
  if (idealConflicts.length) {
    score -= Math.min(15, idealConflicts.length * 5);
    signals.push(`理想与现实落差提示 ${idealConflicts.length} 条`);
  }

  const notes = `${snapA.learningNotes || ''} ${snapB.learningNotes || ''}`;
  if (/回避|冲突|不合|难相处|沟通困难/.test(notes)) {
    score -= 8;
    signals.push('AI 学习笔记含相处风险提示');
  }

  return {
    score: clampPct(score),
    confidence: '中',
    signals,
    source: 'ai_profile_heuristic',
  };
}

function scorePairWeekFeedback(feedbackA, feedbackB) {
  const signals = [];
  let penalty = 0;

  const rows = [feedbackA, feedbackB].filter(Boolean);
  if (!rows.length) {
    return { score: 60, signals: ['本周尚无双方反馈'], source: 'no_week_feedback' };
  }

  rows.forEach((fb) => {
    if (fb.decision === 'reject') {
      penalty += 35;
      signals.push(`${fb.memberId} 已拒绝`);
    }
    if (fb.overallScore != null && fb.overallScore <= 2) {
      penalty += 20;
      signals.push(`${fb.memberId} 整体评分偏低（${fb.overallScore}/5）`);
    }
    if (fb.concernPoints) {
      penalty += 10;
      signals.push(`${fb.memberId} 有顾虑：${boundedString(fb.concernPoints, 60)}`);
    }
    const reasons = Array.isArray(fb.rejectReasons) ? fb.rejectReasons : [];
    if (reasons.some((r) => /values_gap|personality|communication|appearance_mismatch/.test(String(r)))) {
      penalty += 12;
      signals.push(`${fb.memberId} 拒绝原因含契合度相关项`);
    }
    if (fb.complaintStatus === 'pending_review' || fb.complaintStatus === 'reviewed') {
      penalty += 25;
      signals.push(`${fb.memberId} 涉及举报/投诉`);
    }
    if (fb.continueInterest === false && fb.decision === 'accept') {
      penalty += 8;
      signals.push(`${fb.memberId} 同意但无继续意愿`);
    }
  });

  return {
    score: clampPct(100 - penalty),
    signals,
    source: 'week_feedback',
  };
}

function scoreHistoricalPattern(summaryA, summaryB) {
  const samples = (summaryA?.tuesdayCount || 0) + (summaryB?.tuesdayCount || 0);
  if (!samples) return { score: 55, signals: ['历史反馈样本不足'], source: 'history_sparse' };

  const rejectTotal = (summaryA?.rejectCount || 0) + (summaryB?.rejectCount || 0);
  const acceptTotal = (summaryA?.acceptCount || 0) + (summaryB?.acceptCount || 0);
  const decisions = rejectTotal + acceptTotal;
  const rejectRate = decisions ? rejectTotal / decisions : 0;

  const scores = [
    summaryA?.avgOverallScore,
    summaryB?.avgOverallScore,
    summaryA?.avgDateSatisfaction,
    summaryB?.avgDateSatisfaction,
  ].filter((v) => v != null);
  const avg = scores.length
    ? scores.reduce((s, n) => s + n, 0) / scores.length
    : 3;

  const histNorm = (avg / 5) * 100;
  const raw = histNorm * 0.55 + (1 - rejectRate) * 45;
  const signals = [];
  if (rejectRate >= 0.5) signals.push(`双方历史拒绝率偏高（${Math.round(rejectRate * 100)}%）`);
  if (avg <= 2.5) signals.push(`历史见面评分偏低（均分 ${avg.toFixed(1)}）`);

  return {
    score: clampPct(raw),
    signals,
    rejectRate: Math.round(rejectRate * 100),
    sampleCount: samples,
    source: 'historical_feedback',
  };
}

function computeAiFitScore({
  memberA,
  memberB,
  aiProfileA,
  aiProfileB,
  moodA,
  moodB,
  historicalFeedback,
  weekFeedbackA,
  weekFeedbackB,
}) {
  const rulePred = predictor.predictRuleBased({
    memberA,
    memberB,
    moodA,
    moodB,
    historicalFeedback,
  });

  const aiProf = scoreAiProfileFit(aiProfileA, aiProfileB);
  const weekFb = scorePairWeekFeedback(weekFeedbackA, weekFeedbackB);
  const histA = historicalFeedback?.memberA?.summary || {};
  const histB = historicalFeedback?.memberB?.summary || {};
  const hist = scoreHistoricalPattern(histA, histB);

  const predUnit = predictor.clamp01(rulePred.success_probability);
  const aiFitScore = clampPct(
    predUnit * 100 * 0.40
    + aiProf.score * 0.30
    + weekFb.score * 0.15
    + hist.score * 0.15
  );

  const signals = [
    ...rulePred.signals?.communication?.warnings || [],
    ...rulePred.signals?.communication?.reasons || [],
    ...aiProf.signals || [],
    ...weekFb.signals || [],
    ...hist.signals || [],
  ].filter(Boolean);

  return {
    aiFitScore,
    components: {
      predictor: Math.round(predUnit * 100),
      aiProfile: aiProf.score,
      weekFeedback: weekFb.score,
      historical: hist.score,
    },
    signals: [...new Set(signals)].slice(0, 8),
    method: 'rule_heuristic',
  };
}

function inferWarningType(signals = [], fit = {}) {
  const text = [...signals, fit.components?.predictor || ''].join(' ');
  if (/沟通|表达|节奏|communication|话术/.test(text)) return 'communication';
  if (/价值|三观|values|测评|维度|同频/.test(text)) return 'values';
  if (/依恋|情绪|心情|情感|mood|sentiment|焦虑|回避/.test(text)) return 'emotional';
  return 'lifestyle';
}

function normalizeRiskAssessment(raw, pairMeta = {}) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('风险分析结果为空或格式无效');
  }
  return {
    ...pairMeta,
    risk_level: ['low', 'medium', 'high'].includes(raw.risk_level) ? raw.risk_level : 'medium',
    warning_type: WARNING_TYPES.includes(raw.warning_type) ? raw.warning_type : 'communication',
    high_score_low_fit: !!raw.high_score_low_fit,
    low_score_high_potential: !!raw.low_score_high_potential,
    reason: boundedString(raw.reason, 220),
    what_will_go_wrong: boundedString(raw.what_will_go_wrong, 220),
    what_could_make_it_work: boundedString(raw.what_could_make_it_work, 220),
    method: raw.method || 'ai_llm',
  };
}

function analyzeRelationshipRiskRuleBased({
  resultRow,
  memberA,
  memberB,
  aiProfileA,
  aiProfileB,
  moodA,
  moodB,
  historicalFeedback,
  weekFeedbackA,
  weekFeedbackB,
}) {
  const publishedScore = clampPct(resultRow?.score);
  const fit = computeAiFitScore({
    memberA,
    memberB,
    aiProfileA,
    aiProfileB,
    moodA,
    moodB,
    historicalFeedback,
    weekFeedbackA,
    weekFeedbackB,
  });

  const scoreGap = publishedScore - fit.aiFitScore;
  const highScoreLowFit = publishedScore >= HIGH_SCORE_THRESHOLD
    && (fit.aiFitScore <= LOW_FIT_THRESHOLD || scoreGap >= SCORE_GAP_THRESHOLD);
  const lowScoreHighPotential = publishedScore < LOW_SCORE_THRESHOLD
    && fit.aiFitScore >= HIGH_POTENTIAL_FIT
    && scoreGap <= -8;

  const rejectFb = [weekFeedbackA, weekFeedbackB].find((fb) => fb?.decision === 'reject');
  let riskLevel = 'low';
  if (highScoreLowFit || rejectFb) riskLevel = 'high';
  else if (scoreGap >= 12 || fit.aiFitScore < 55 || lowScoreHighPotential) riskLevel = 'medium';

  const warningType = inferWarningType(fit.signals, fit);
  const primarySignal = fit.signals[0] || '画像与相处信号需进一步观察';

  return {
    week_key: String(resultRow?.week_key || '').slice(0, 10),
    member_a: resultRow?.member_a_id,
    member_b: resultRow?.member_b_id,
    pair_key: pairKey(resultRow?.member_a_id, resultRow?.member_b_id, resultRow?.week_key),
    published_score: publishedScore,
    ai_fit_score: fit.aiFitScore,
    score_gap: scoreGap,
    risk_level: riskLevel,
    warning_type: warningType,
    high_score_low_fit: highScoreLowFit,
    low_score_high_potential: lowScoreHighPotential,
    reason: boundedString(
      highScoreLowFit
        ? `规则分 ${publishedScore} 偏高，但 AI 契合估算仅 ${fit.aiFitScore}（差 ${scoreGap}），存在高分低适配风险`
        : lowScoreHighPotential
          ? `规则分 ${publishedScore} 偏低，但 AI 契合估算 ${fit.aiFitScore}，存在低分高潜力可能`
          : `规则分 ${publishedScore}，AI 契合 ${fit.aiFitScore}，当前风险 ${riskLevel}`,
      160
    ),
    what_will_go_wrong: boundedString(
      highScoreLowFit
        ? `${primarySignal}；若按表面分数预期过高，见面后容易出现落差与沟通挫败`
        : rejectFb
          ? '一方已表达拒绝或顾虑，继续推进可能放大负面情绪'
          : warningType === 'communication'
            ? '沟通节奏或表达方式差异，可能导致误解累积'
            : warningType === 'values'
              ? '价值观或生活目标差异，可能在深入交往后显现摩擦'
              : '相处节奏与预期管理不当，可能削弱继续了解的意愿',
      180
    ),
    what_could_make_it_work: boundedString(
      lowScoreHighPotential
        ? '建议放慢节奏、围绕共同兴趣与价值观验证真实互动，低分未必代表无潜力'
        : highScoreLowFit
          ? '降低“分数即答案”的预期，先以轻松场景验证沟通与情绪安全感'
          : '保持真诚与耐心，围绕双方可接受的节奏逐步加深了解',
      180
    ),
    signals: fit.signals,
    components: fit.components,
    method: 'rule_heuristic',
  };
}

function buildPairMismatchEntry(ctx) {
  const risk = analyzeRelationshipRiskRuleBased(ctx);
  if (!risk.high_score_low_fit) return null;
  return {
    week_key: risk.week_key,
    member_a: risk.member_a,
    member_b: risk.member_b,
    pair_key: risk.pair_key,
    published_score: risk.published_score,
    ai_fit_score: risk.ai_fit_score,
    score_gap: risk.score_gap,
    severity: risk.risk_level === 'high' ? 'high' : 'medium',
    signals: risk.signals,
    components: risk.components,
    summary: risk.reason,
    method: risk.method,
  };
}

function collectBatchWarnings({
  results,
  aiProfilesByMember,
  weekFeedbacksByMember,
  highScoreLowFitPairs,
  riskAssessments = [],
}) {
  const warnings = [];
  const memberIds = new Set();
  results.forEach((r) => {
    memberIds.add(r.member_a_id);
    memberIds.add(r.member_b_id);
  });

  let missingProfiles = 0;
  memberIds.forEach((id) => {
    const p = aiProfilesByMember[id];
    if (!p || p.status !== 'success') {
      missingProfiles += 1;
      warnings.push({
        code: 'missing_ai_profile',
        level: 'warn',
        message: `会员 ${id} 尚无可用 AI 画像，不匹配检测置信度降低`,
        member_id: id,
        pair_key: '',
      });
    }
  });

  if (missingProfiles > memberIds.size / 2) {
    warnings.push({
      code: 'batch_low_ai_coverage',
      level: 'warn',
      message: `本周 ${missingProfiles}/${memberIds.size} 位会员缺少 AI 画像，批次检测以规则启发为主`,
      member_id: '',
      pair_key: '',
    });
  }

  results.forEach((r) => {
    const fbA = weekFeedbacksByMember[r.member_a_id];
    const fbB = weekFeedbacksByMember[r.member_b_id];
    const rejectFb = [fbA, fbB].find((fb) => fb?.decision === 'reject');
    if (rejectFb && clampPct(r.score) >= HIGH_SCORE_THRESHOLD) {
      warnings.push({
        code: 'high_score_with_reject_feedback',
        level: 'critical',
        message: `配对 ${r.member_a_id}|${r.member_b_id} 规则分 ${r.score}，但 ${rejectFb.member_id} 已提交拒绝反馈`,
        member_id: rejectFb.member_id,
        pair_key: pairKey(r.member_a_id, r.member_b_id, r.week_key),
      });
    }
  });

  if (highScoreLowFitPairs.length) {
    warnings.push({
      code: 'high_score_low_fit_detected',
      level: 'warn',
      message: `检测到 ${highScoreLowFitPairs.length} 对高分低契合可疑配对，建议红娘复核`,
      member_id: '',
      pair_key: '',
    });
  }

  const lowPotential = riskAssessments.filter((r) => r.low_score_high_potential);
  if (lowPotential.length) {
    warnings.push({
      code: 'low_score_high_potential_detected',
      level: 'info',
      message: `检测到 ${lowPotential.length} 对低分高潜力配对，可作慢热了解参考`,
      member_id: '',
      pair_key: '',
    });
  }

  return warnings.slice(0, 20);
}

function buildRiskContext({
  resultRow,
  memberA,
  memberB,
  aiProfileA,
  aiProfileB,
  moodA,
  moodB,
  historicalFeedback,
  weekFeedbackA,
  weekFeedbackB,
}) {
  const bundleA = buildMemberBundle(memberA, aiProfileA);
  const bundleB = buildMemberBundle(memberB, aiProfileB);
  const fit = computeAiFitScore({
    memberA,
    memberB,
    aiProfileA,
    aiProfileB,
    moodA,
    moodB,
    historicalFeedback,
    weekFeedbackA,
    weekFeedbackB,
  });

  return {
    matchContext: {
      weekKey: String(resultRow?.week_key || '').slice(0, 10),
      publishedScore: clampPct(resultRow?.score),
      aiFitScore: fit.aiFitScore,
      scoreGap: clampPct(resultRow?.score) - fit.aiFitScore,
      note: 'score 为系统已公布结果，只读对照，不得改写或评价打分逻辑',
    },
    memberA: {
      ...bundleA,
      weeklyMood: boundedString(moodA, 120),
    },
    memberB: {
      ...bundleB,
      weeklyMood: boundedString(moodB, 120),
    },
    assessmentSummary: {
      memberA: bundleA.assessment || null,
      memberB: bundleB.assessment || null,
    },
    weeklyMood: {
      memberA: boundedString(moodA, 120),
      memberB: boundedString(moodB, 120),
    },
    historicalFeedback: historicalFeedback || {},
    signals: fit.signals,
  };
}

function buildDetectorContext({
  weekKey,
  results,
  membersById,
  aiProfilesByMember,
  weekFeedbacksByMember,
  enrollmentsByMember,
  historicalFeedbackByMember,
}) {
  const wk = String(weekKey || '').slice(0, 10);
  const pairs = results.map((row) => {
    const memberA = membersById[row.member_a_id];
    const memberB = membersById[row.member_b_id];
    const ctx = buildRiskContext({
      resultRow: row,
      memberA,
      memberB,
      aiProfileA: aiProfilesByMember[row.member_a_id],
      aiProfileB: aiProfilesByMember[row.member_b_id],
      moodA: enrollmentsByMember[row.member_a_id]?.weekly_mood || '',
      moodB: enrollmentsByMember[row.member_b_id]?.weekly_mood || '',
      historicalFeedback: {
        memberA: historicalFeedbackByMember[row.member_a_id],
        memberB: historicalFeedbackByMember[row.member_b_id],
      },
      weekFeedbackA: mapFeedbackRow(weekFeedbacksByMember[row.member_a_id]),
      weekFeedbackB: mapFeedbackRow(weekFeedbacksByMember[row.member_b_id]),
    });

    return {
      week_key: wk,
      member_a: row.member_a_id,
      member_b: row.member_b_id,
      published_score: ctx.matchContext.publishedScore,
      ai_fit_score: ctx.matchContext.aiFitScore,
      score_gap: ctx.matchContext.scoreGap,
      signals: ctx.signals,
      memberA: ctx.memberA,
      memberB: ctx.memberB,
      assessmentSummary: ctx.assessmentSummary,
      weeklyMood: ctx.weeklyMood,
      historicalFeedback: ctx.historicalFeedback,
    };
  });

  return {
    batchContext: {
      weekKey: wk,
      pairCount: results.length,
      note: '仅输出风险判断，不参与配对决策，不改变 score',
    },
    pairs,
  };
}

function normalizeBatchRiskResult(raw, results = []) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('批次风险结果为空或格式无效');
  }

  const items = Array.isArray(raw.risk_assessments) ? raw.risk_assessments : [];
  const risk_assessments = items.map((item, idx) => {
    const row = results[idx] || {};
    const meta = {
      week_key: String(item.week_key || row.week_key || '').slice(0, 10),
      member_a: String(item.member_a || item.memberA || row.member_a_id || '').trim(),
      member_b: String(item.member_b || item.memberB || row.member_b_id || '').trim(),
      pair_key: item.pair_key || pairKey(
        item.member_a || item.memberA || row.member_a_id,
        item.member_b || item.memberB || row.member_b_id,
        item.week_key || row.week_key
      ),
    };
    return normalizeRiskAssessment(item, meta);
  }).filter((r) => r.member_a && r.member_b);

  return { risk_assessments };
}

function normalizeMismatchResult(raw, results = []) {
  const batch = normalizeBatchRiskResult(raw, results);
  const high_score_low_fit_pairs = batch.risk_assessments
    .filter((r) => r.high_score_low_fit)
    .map((r) => ({
      week_key: r.week_key,
      member_a: r.member_a,
      member_b: r.member_b,
      pair_key: r.pair_key,
      published_score: clampPct(r.published_score),
      ai_fit_score: clampPct(r.ai_fit_score),
      score_gap: clampPct(r.score_gap),
      severity: r.risk_level === 'high' ? 'high' : 'medium',
      signals: r.signals || [],
      summary: r.reason,
      method: r.method,
    }));

  const warnings = (Array.isArray(raw.warnings) ? raw.warnings : []).map((w) => ({
    code: boundedString(w.code || 'unknown', 40),
    level: ['info', 'warn', 'critical'].includes(w.level) ? w.level : 'warn',
    message: boundedString(w.message, 200),
    member_id: String(w.member_id || w.memberId || '').trim(),
    pair_key: String(w.pair_key || w.pairKey || '').trim(),
  })).slice(0, 20);

  return { risk_assessments: batch.risk_assessments, high_score_low_fit_pairs, warnings };
}

function detectMismatchRuleBased(context) {
  const {
    weekKey,
    results = [],
    membersById = {},
    aiProfilesByMember = {},
    weekFeedbacksByMember = {},
    enrollmentsByMember = {},
    historicalFeedbackByMember = {},
  } = context;

  const risk_assessments = [];
  const highScoreLowFitPairs = [];

  for (const row of results) {
    const pairCtx = {
      resultRow: row,
      memberA: membersById[row.member_a_id],
      memberB: membersById[row.member_b_id],
      aiProfileA: aiProfilesByMember[row.member_a_id],
      aiProfileB: aiProfilesByMember[row.member_b_id],
      moodA: enrollmentsByMember[row.member_a_id]?.weekly_mood || '',
      moodB: enrollmentsByMember[row.member_b_id]?.weekly_mood || '',
      historicalFeedback: {
        memberA: historicalFeedbackByMember[row.member_a_id],
        memberB: historicalFeedbackByMember[row.member_b_id],
      },
      weekFeedbackA: mapFeedbackRow(weekFeedbacksByMember[row.member_a_id]),
      weekFeedbackB: mapFeedbackRow(weekFeedbacksByMember[row.member_b_id]),
    };
    const risk = analyzeRelationshipRiskRuleBased(pairCtx);
    risk_assessments.push(risk);
    const legacy = buildPairMismatchEntry(pairCtx);
    if (legacy) highScoreLowFitPairs.push(legacy);
  }

  highScoreLowFitPairs.sort((a, b) => b.score_gap - a.score_gap);

  const warnings = collectBatchWarnings({
    results,
    aiProfilesByMember,
    weekFeedbacksByMember,
    highScoreLowFitPairs,
    riskAssessments: risk_assessments,
  });

  return {
    risk_assessments,
    high_score_low_fit_pairs: highScoreLowFitPairs,
    warnings,
    meta: {
      weekKey: String(weekKey || '').slice(0, 10),
      pairCount: results.length,
      flaggedCount: highScoreLowFitPairs.length,
      lowPotentialCount: risk_assessments.filter((r) => r.low_score_high_potential).length,
      method: 'rule_heuristic',
      thresholds: {
        highScore: HIGH_SCORE_THRESHOLD,
        lowScore: LOW_SCORE_THRESHOLD,
        lowFit: LOW_FIT_THRESHOLD,
        highPotentialFit: HIGH_POTENTIAL_FIT,
        scoreGap: SCORE_GAP_THRESHOLD,
      },
    },
  };
}

/**
 * @param {object} input
 * @param {string} [input.weekKey]
 * @param {object[]} input.tuesdayMatchResults
 * @param {Record<string, object>} [input.aiProfilesByMember]
 * @param {object} [input.feedbackHistory] { byMember, weekFeedbacksByMember }
 * @param {object} [input.membersById]
 * @param {object} [input.enrollmentsByMember]
 * @param {boolean} [input.preferAi]
 */
async function detectMismatch(input = {}) {
  const results = Array.isArray(input.tuesdayMatchResults) ? input.tuesdayMatchResults : [];
  if (!results.length) {
    return { error: '请提供 tuesday_match_results' };
  }

  const weekKey = String(input.weekKey || results[0]?.week_key || '').slice(0, 10);
  const memberIds = new Set();
  results.forEach((r) => {
    memberIds.add(r.member_a_id);
    memberIds.add(r.member_b_id);
  });

  const membersById = { ...(input.membersById || {}) };
  const aiProfilesByMember = { ...(input.aiProfilesByMember || {}) };
  const enrollmentsByMember = { ...(input.enrollmentsByMember || {}) };
  const weekFeedbacksByMember = { ...(input.feedbackHistory?.weekFeedbacksByMember || {}) };
  const historicalFeedbackByMember = { ...(input.feedbackHistory?.byMember || {}) };

  const missingMemberIds = [...memberIds].filter((id) => !membersById[id]);
  const missingAiIds = [...memberIds].filter((id) => !aiProfilesByMember[id]);
  const missingHistIds = [...memberIds].filter((id) => !historicalFeedbackByMember[id]);

  await Promise.all([
    ...missingMemberIds.map(async (id) => {
      membersById[id] = await db.findMemberById(id);
    }),
    ...missingAiIds.map(async (id) => {
      aiProfilesByMember[id] = await db.getUserAiProfile(id);
    }),
    ...missingHistIds.map(async (id) => {
      historicalFeedbackByMember[id] = await predictor.loadHistoricalFeedback(id, HISTORY_LIMIT);
    }),
    ...[...memberIds].filter((id) => !enrollmentsByMember[id] && weekKey).map(async (id) => {
      enrollmentsByMember[id] = await db.getTuesdayMatchEnrollment(id, weekKey);
    }),
  ]);

  if (!Object.keys(weekFeedbacksByMember).length && weekKey) {
    const weekRows = await db.listTuesdayMatchFeedbacks(weekKey);
    weekRows.forEach((row) => {
      weekFeedbacksByMember[row.member_id] = row;
    });
  }

  const ruleResult = detectMismatchRuleBased({
    weekKey,
    results,
    membersById,
    aiProfilesByMember,
    weekFeedbacksByMember,
    enrollmentsByMember,
    historicalFeedbackByMember,
  });

  const preferAi = input.preferAi !== false;
  if (!preferAi || !aiService.isConfigured()) {
    return { ok: true, ...ruleResult };
  }

  const detectorContext = buildDetectorContext({
    weekKey,
    results,
    membersById,
    aiProfilesByMember,
    weekFeedbacksByMember,
    enrollmentsByMember,
    historicalFeedbackByMember,
  });

  let lastError = null;
  for (let attempt = 1; attempt <= MAX_PARSE_RETRY; attempt += 1) {
    try {
      const result = await aiService.chatJson({
        scene: 'ai-mismatch-detector',
        system: mismatchPrompt.SYSTEM_PROMPT,
        user: mismatchPrompt.buildUserPrompt(detectorContext),
        temperature: 0.15,
        metadata: { weekKey, pairCount: results.length, attempt },
      });

      if (!result.ok) {
        throw new Error(result.error?.message || result.message || 'AI 调用失败');
      }

      const normalized = normalizeMismatchResult(result.data?.json, results);
      const risk_assessments = results.map((row, idx) => {
        const aiRow = normalized.risk_assessments.find(
          (r) => (r.member_a === row.member_a_id && r.member_b === row.member_b_id)
            || (r.member_a === row.member_b_id && r.member_b === row.member_a_id)
        ) || normalized.risk_assessments[idx];
        const ruleRow = ruleResult.risk_assessments[idx];
        if (!aiRow) return ruleRow;
        return {
          ...ruleRow,
          ...aiRow,
          published_score: ruleRow?.published_score,
          ai_fit_score: ruleRow?.ai_fit_score,
          score_gap: ruleRow?.score_gap,
          signals: ruleRow?.signals || aiRow.signals,
          components: ruleRow?.components || aiRow.components,
        };
      });

      const high_score_low_fit_pairs = risk_assessments
        .filter((r) => r.high_score_low_fit)
        .map((r) => ({
          week_key: r.week_key,
          member_a: r.member_a,
          member_b: r.member_b,
          pair_key: r.pair_key,
          published_score: clampPct(r.published_score),
          ai_fit_score: clampPct(r.ai_fit_score),
          score_gap: clampPct(r.score_gap),
          severity: r.risk_level === 'high' ? 'high' : 'medium',
          signals: r.signals || [],
          summary: r.reason,
          method: r.method,
        }));

      const mergedWarnings = [
        ...normalized.warnings,
        ...ruleResult.warnings.filter(
          (w) => !normalized.warnings.some((nw) => nw.code === w.code && nw.pair_key === w.pair_key)
        ),
      ].slice(0, 20);

      return {
        ok: true,
        risk_assessments,
        high_score_low_fit_pairs,
        warnings: mergedWarnings,
        meta: {
          ...ruleResult.meta,
          method: normalized.risk_assessments.length ? 'ai_llm' : 'ai_llm_fallback_rule_pairs',
          aiMeta: result.meta,
        },
        ruleFallback: ruleResult,
      };
    } catch (err) {
      lastError = err;
      console.warn(`[ai-mismatch-detector] AI failed attempt=${attempt}:`, err.message);
    }
  }

  console.warn('[ai-mismatch-detector] fallback to rule:', lastError?.message);
  return {
    ok: true,
    ...ruleResult,
    meta: { ...ruleResult.meta, aiError: lastError?.message || 'AI 调用失败' },
  };
}

/**
 * 按 weekKey 从 DB 加载并检测
 */
async function loadAndDetect(weekKey, opts = {}) {
  const wk = String(weekKey || '').trim().slice(0, 10);
  if (!wk) return { error: '请提供 weekKey' };

  const results = opts.tuesdayMatchResults || await db.listTuesdayMatchResults(wk);
  if (!results.length) {
    return {
      ok: true,
      risk_assessments: [],
      high_score_low_fit_pairs: [],
      warnings: [{
        code: 'empty_batch',
        level: 'info',
        message: `${wk} 周暂无匹配结果`,
        member_id: '',
        pair_key: '',
      }],
      meta: { weekKey: wk, pairCount: 0, flaggedCount: 0, method: 'empty' },
    };
  }

  return detectMismatch({
    weekKey: wk,
    tuesdayMatchResults: results,
    aiProfilesByMember: opts.aiProfilesByMember,
    feedbackHistory: opts.feedbackHistory,
    membersById: opts.membersById,
    enrollmentsByMember: opts.enrollmentsByMember,
    preferAi: opts.preferAi,
  });
}

/**
 * 单对关系风险分析
 */
async function analyzeRelationshipRisk(input = {}) {
  const resultRow = input.resultRow || input.tuesdayMatchResult;
  const memberA = input.memberA;
  const memberB = input.memberB;
  if (!resultRow?.member_a_id || !resultRow?.member_b_id) {
    return { error: '请提供匹配结果行' };
  }
  if (!memberA || !memberB) {
    return { error: '请提供双方会员资料' };
  }

  const weekKey = String(input.weekKey || resultRow.week_key || '').slice(0, 10);
  let aiProfileA = input.aiProfileA;
  let aiProfileB = input.aiProfileB;
  if (!aiProfileA || !aiProfileB) {
    const [profA, profB] = await Promise.all([
      aiProfileA ? Promise.resolve(aiProfileA) : db.getUserAiProfile(memberA.memberId),
      aiProfileB ? Promise.resolve(aiProfileB) : db.getUserAiProfile(memberB.memberId),
    ]);
    aiProfileA = profA;
    aiProfileB = profB;
  }

  let historicalFeedback = input.historicalFeedback;
  if (!historicalFeedback?.memberA || !historicalFeedback?.memberB) {
    const [histA, histB] = await Promise.all([
      predictor.loadHistoricalFeedback(memberA.memberId, HISTORY_LIMIT),
      predictor.loadHistoricalFeedback(memberB.memberId, HISTORY_LIMIT),
    ]);
    historicalFeedback = { memberA: histA, memberB: histB };
  }

  const pairCtx = {
    resultRow,
    memberA,
    memberB,
    aiProfileA,
    aiProfileB,
    moodA: input.moodA || '',
    moodB: input.moodB || '',
    historicalFeedback,
    weekFeedbackA: mapFeedbackRow(input.weekFeedbackA),
    weekFeedbackB: mapFeedbackRow(input.weekFeedbackB),
  };

  const ruleRisk = analyzeRelationshipRiskRuleBased(pairCtx);
  const preferAi = input.preferAi !== false;

  if (!preferAi || !aiService.isConfigured()) {
    return { ok: true, weekKey, risk: ruleRisk };
  }

  const riskContext = buildRiskContext(pairCtx);
  let lastError = null;

  for (let attempt = 1; attempt <= MAX_PARSE_RETRY; attempt += 1) {
    try {
      const result = await aiService.chatJson({
        scene: 'relationship-risk-analyzer',
        system: mismatchPrompt.SYSTEM_PROMPT,
        user: mismatchPrompt.buildUserPrompt(riskContext),
        temperature: 0.15,
        metadata: {
          memberA: memberA.memberId,
          memberB: memberB.memberId,
          weekKey,
          attempt,
        },
      });

      if (!result.ok) {
        throw new Error(result.error?.message || result.message || 'AI 调用失败');
      }

      const normalized = normalizeRiskAssessment(result.data?.json, {
        week_key: ruleRisk.week_key,
        member_a: ruleRisk.member_a,
        member_b: ruleRisk.member_b,
        pair_key: ruleRisk.pair_key,
        published_score: ruleRisk.published_score,
        ai_fit_score: ruleRisk.ai_fit_score,
        score_gap: ruleRisk.score_gap,
        signals: ruleRisk.signals,
        components: ruleRisk.components,
      });

      return {
        ok: true,
        weekKey,
        risk: normalized,
        meta: result.meta,
      };
    } catch (err) {
      lastError = err;
      console.warn(`[ai-mismatch-detector] pair risk AI failed attempt=${attempt}:`, err.message);
    }
  }

  return {
    ok: true,
    weekKey,
    risk: ruleRisk,
    meta: { provider: 'rule_heuristic', aiError: lastError?.message || 'AI 调用失败' },
  };
}

async function loadAndAnalyzeRisk(memberAId, memberBId, weekKey, opts = {}) {
  const ids = normalizePairIds(memberAId, memberBId);
  if (!ids) return { error: '请提供两位会员 ID' };
  const wk = String(weekKey || '').trim().slice(0, 10);
  if (!wk) return { error: '请提供 weekKey' };

  const [memberA, memberB, enrollA, enrollB] = await Promise.all([
    db.findMemberById(ids[0]),
    db.findMemberById(ids[1]),
    db.getTuesdayMatchEnrollment(ids[0], wk),
    db.getTuesdayMatchEnrollment(ids[1], wk),
  ]);
  if (!memberA || !memberB) return { error: '会员不存在' };

  let resultRow = opts.resultRow;
  if (!resultRow) {
    const rows = await db.listTuesdayMatchResults(wk);
    resultRow = rows.find(
      (r) => (r.member_a_id === ids[0] && r.member_b_id === ids[1])
        || (r.member_a_id === ids[1] && r.member_b_id === ids[0])
    );
  }
  if (!resultRow) return { error: `未找到 ${wk} 周的匹配结果` };

  const [fbA, fbB] = await Promise.all([
    db.getTuesdayMatchFeedback(ids[0], wk),
    db.getTuesdayMatchFeedback(ids[1], wk),
  ]);

  return analyzeRelationshipRisk({
    resultRow,
    memberA,
    memberB,
    weekKey: wk,
    moodA: opts.moodA ?? enrollA?.weekly_mood ?? '',
    moodB: opts.moodB ?? enrollB?.weekly_mood ?? '',
    weekFeedbackA: fbA,
    weekFeedbackB: fbB,
    preferAi: opts.preferAi,
    historicalFeedback: opts.historicalFeedback,
    aiProfileA: opts.aiProfileA,
    aiProfileB: opts.aiProfileB,
  });
}

module.exports = {
  HIGH_SCORE_THRESHOLD,
  LOW_SCORE_THRESHOLD,
  LOW_FIT_THRESHOLD,
  HIGH_POTENTIAL_FIT,
  SCORE_GAP_THRESHOLD,
  WARNING_TYPES,
  buildAiProfileSnapshot,
  scoreAiProfileFit,
  computeAiFitScore,
  inferWarningType,
  analyzeRelationshipRiskRuleBased,
  normalizeRiskAssessment,
  buildRiskContext,
  buildPairMismatchEntry,
  detectMismatchRuleBased,
  analyzeRelationshipRisk,
  loadAndAnalyzeRisk,
  detectMismatch,
  loadAndDetect,
  normalizeMismatchResult,
};
