/**
 * 跨用户可复用的失败/隐藏信号模式代码
 *
 * 规则：
 * 1. 可跨用户复用（禁止个案描述）
 * 2. 必须是「模式」，不是「事件」
 * 3. 可用于未来匹配预测
 *
 * ❌ 他觉得她不好看
 * ✅ attraction_gap_low_visual_preference_match
 */

const PATTERN_CODE_RE = /^[a-z][a-z0-9_]{2,96}$/;

/** @type {Set<string>} */
const FAILURE_TYPE_PATTERNS = new Set([
  'consent_reject_after_high_score',
  'consent_reject_attraction_gap',
  'consent_reject_communication_gap',
  'consent_reject_personality_clash',
  'consent_reject_reality_gap',
  'consent_reject_values_gap',
  'consent_no_rematch_pattern',
  'no_show_or_consent_timeout',
  'date_feedback_low_overall_score',
  'date_feedback_low_communication_score',
  'date_feedback_low_values_alignment',
  'repeat_reject_cross_match_history',
  'repeat_concern_same_theme_history',
  'mutual_accept_low_engagement_followup',
  'engine_overestimated_match_outcome',
  'engine_underestimated_match_outcome',
  'mood_positive_outcome_negative',
  'preference_declared_outcome_rejected',
]);

/** @type {Set<string>} */
const HIDDEN_SIGNAL_PATTERNS = new Set([
  'attraction_gap_low_visual_preference_match',
  'communication_speed_mismatch_async_vs_fast',
  'communication_speed_mismatch_fast_vs_slow',
  'communication_energy_low_mutual',
  'values_conflict_lifestyle_pace',
  'values_conflict_family_timeline',
  'values_conflict_money_or_priority',
  'emotional_availability_mismatch',
  'personality_introvert_extrovert_clash',
  'personality_control_vs_autonomy_clash',
  'geographic_or_life_stage_gap',
  'commitment_readiness_mismatch',
  'appearance_expectation_reality_gap',
  'mood_positive_vs_reject_behavior',
  'score_high_fit_low_feedback',
  'score_low_fit_high_feedback',
  'preference_declared_vs_accepted_behavior',
  'assessment_similarity_vs_live_chemistry_gap',
  'insufficient_interaction_signal_data',
]);

const ALL_PATTERN_CODES = new Set([...FAILURE_TYPE_PATTERNS, ...HIDDEN_SIGNAL_PATTERNS]);

const REJECT_REASON_TO_FAILURE = {
  appearance_mismatch: ['consent_reject_attraction_gap', 'consent_reject_reality_gap'],
  reality_gap: ['consent_reject_reality_gap', 'appearance_expectation_reality_gap'],
  personality: ['consent_reject_personality_clash', 'personality_introvert_extrovert_clash'],
  values_gap: ['consent_reject_values_gap', 'values_conflict_lifestyle_pace'],
  communication: ['consent_reject_communication_gap', 'communication_speed_mismatch_async_vs_fast'],
  not_interested: ['emotional_availability_mismatch', 'consent_reject_after_high_score'],
  not_attracted: ['consent_reject_attraction_gap', 'attraction_gap_low_visual_preference_match'],
  consent_declined: ['consent_reject_after_high_score'],
  consent_no_rematch: ['consent_no_rematch_pattern'],
  consent_timeout: ['no_show_or_consent_timeout'],
  consent_busy: ['commitment_readiness_mismatch'],
  other: ['preference_declared_outcome_rejected'],
};

const REJECT_LABEL_TO_CODE = {
  超时未处理: 'consent_timeout',
  拒绝继续: 'consent_declined',
  不再匹配对方: 'consent_no_rematch',
  有事无法赴约: 'consent_busy',
  外貌不符: 'appearance_mismatch',
  现实差距: 'reality_gap',
  性格不合: 'personality',
  不感兴趣: 'not_interested',
  价值观差异: 'values_gap',
  其他: 'other',
  沟通不顺: 'communication',
  不吸引: 'not_attracted',
};

function resolveRejectReasonCode(reason) {
  const key = String(reason || '').trim();
  if (REJECT_REASON_TO_FAILURE[key]) return key;
  return REJECT_LABEL_TO_CODE[key] || null;
}

const CONCERN_TEXT_TO_HIDDEN = [
  { re: /外貌|好看|外表|颜值|形象|丑|顺眼|眼缘|不满意.*(看|貌)/, codes: ['attraction_gap_low_visual_preference_match', 'appearance_expectation_reality_gap'] },
  { re: /沟通|聊天|回复|节奏|冷淡|尬|话题/, codes: ['communication_speed_mismatch_async_vs_fast', 'communication_energy_low_mutual'] },
  { re: /价值观|三观|理念|人生目标|婚|育|孩子|家庭/, codes: ['values_conflict_lifestyle_pace', 'values_conflict_family_timeline'] },
  { re: /性格|内向|外向|控制|脾气|情绪/, codes: ['personality_introvert_extrovert_clash', 'emotional_availability_mismatch'] },
  { re: /异地|城市|距离|阶段|工作|忙/, codes: ['geographic_or_life_stage_gap', 'commitment_readiness_mismatch'] },
  { re: /现实|落差|差距|不符|预期/, codes: ['appearance_expectation_reality_gap', 'preference_declared_vs_accepted_behavior'] },
  { re: /慢|快|推进|压力/, codes: ['communication_speed_mismatch_fast_vs_slow', 'commitment_readiness_mismatch'] },
  { re: /钱|收入|消费|经济/, codes: ['values_conflict_money_or_priority'] },
];

const PATTERN_RULES_DOC = `failure_type / hidden_signals 必须使用 snake_case 模式代码（可跨用户复用、可预测），禁止个案描述。
failure_type 示例：consent_reject_attraction_gap、engine_overestimated_match_outcome
hidden_signals 示例：attraction_gap_low_visual_preference_match、communication_speed_mismatch_async_vs_fast`;

function isValidPatternCode(code) {
  const s = String(code || '').trim();
  return PATTERN_CODE_RE.test(s) && ALL_PATTERN_CODES.has(s);
}

function inferHiddenSignalsFromText(...texts) {
  const out = new Set();
  for (const raw of texts) {
    const t = String(raw || '').trim();
    if (!t) continue;
    if (isValidPatternCode(t)) {
      out.add(t);
      continue;
    }
    for (const row of CONCERN_TEXT_TO_HIDDEN) {
      if (row.re.test(t)) row.codes.forEach((c) => out.add(c));
    }
  }
  return [...out].filter((c) => HIDDEN_SIGNAL_PATTERNS.has(c));
}

function inferFailureTypesFromFeedback(fb, { highScore = false } = {}) {
  if (!fb) return [];
  const out = new Set();
  for (const reason of fb.rejectReasonCodes || fb.rejectReasons || []) {
    const code = resolveRejectReasonCode(reason);
    if (code && REJECT_REASON_TO_FAILURE[code]) {
      REJECT_REASON_TO_FAILURE[code].forEach((c) => out.add(c));
    }
  }
  if (fb.rejected || fb.noShow) {
    if (highScore) out.add('consent_reject_after_high_score');
    if (fb.noShow) out.add('no_show_or_consent_timeout');
  }
  if (fb.overallScore != null && fb.overallScore <= 2) {
    out.add('date_feedback_low_overall_score');
  }
  if (fb.scoreCommunication != null && fb.scoreCommunication <= 2) {
    out.add('date_feedback_low_communication_score');
  }
  if (fb.scoreValues != null && fb.scoreValues <= 2) {
    out.add('date_feedback_low_values_alignment');
  }
  inferHiddenSignalsFromText(fb.concernPoints).forEach((h) => {
    if (h.startsWith('attraction_') || h.includes('appearance')) {
      out.add('consent_reject_attraction_gap');
    } else if (h.includes('communication')) {
      out.add('consent_reject_communication_gap');
    } else if (h.includes('values')) {
      out.add('consent_reject_values_gap');
    }
  });
  return [...out].filter((c) => FAILURE_TYPE_PATTERNS.has(c));
}

function inferPatternsFromPairContext({
  weekFeedbackA,
  weekFeedbackB,
  publishedScore,
  moodA,
  moodB,
  quality,
  risk,
  historicalFeedback,
} = {}) {
  const failure_type = new Set();
  const hidden_signals = new Set();
  const highScore = (publishedScore || 0) >= 68;

  for (const fb of [weekFeedbackA, weekFeedbackB].filter(Boolean)) {
    inferFailureTypesFromFeedback(fb, { highScore }).forEach((c) => failure_type.add(c));
    inferHiddenSignalsFromText(fb.concernPoints, fb.interestedPoints).forEach((c) => hidden_signals.add(c));
    for (const code of fb.rejectReasonCodes || fb.rejectReasons || []) {
      const mapped = mapRejectReasonCode(code);
      mapped.failure_type.forEach((c) => failure_type.add(c));
      mapped.hidden_signals.forEach((c) => hidden_signals.add(c));
    }
  }

  if (weekFeedbackA?.accepted && weekFeedbackB?.accepted) {
    /* mutual accept — no failure types unless low scores already added */
  }

  const rejectFb = [weekFeedbackA, weekFeedbackB].find((fb) => fb?.rejected || fb?.noShow);
  const positiveMood = /开心|期待|不错|放松|积极|好/.test(`${moodA || ''} ${moodB || ''}`);
  if (positiveMood && rejectFb) {
    failure_type.add('mood_positive_outcome_negative');
    hidden_signals.add('mood_positive_vs_reject_behavior');
  }

  if (highScore && rejectFb) {
    failure_type.add('engine_overestimated_match_outcome');
    hidden_signals.add('score_high_fit_low_feedback');
  }

  if ((publishedScore || 0) < 58 && (weekFeedbackA?.accepted || weekFeedbackB?.accepted)) {
    failure_type.add('engine_underestimated_match_outcome');
    hidden_signals.add('score_low_fit_high_feedback');
  }

  if (quality?.is_false_positive_match) {
    failure_type.add('engine_overestimated_match_outcome');
    hidden_signals.add('score_high_fit_low_feedback');
  }
  if (quality?.is_hidden_potential_match) {
    failure_type.add('engine_underestimated_match_outcome');
    hidden_signals.add('score_low_fit_high_feedback');
  }

  for (const c of quality?.signal_conflicts || []) {
    if (c?.type === 'mood_vs_behavior') hidden_signals.add('mood_positive_vs_reject_behavior');
    if (c?.type === 'score_vs_rejection') hidden_signals.add('score_high_fit_low_feedback');
    if (c?.type === 'preference_vs_reality') {
      hidden_signals.add('preference_declared_vs_accepted_behavior');
      failure_type.add('preference_declared_outcome_rejected');
    }
  }

  if (risk?.high_score_low_fit) hidden_signals.add('score_high_fit_low_feedback');
  if (risk?.low_score_high_potential) hidden_signals.add('score_low_fit_high_feedback');

  for (const side of ['memberA', 'memberB']) {
    const summary = historicalFeedback?.[side]?.summary || {};
    if ((summary.rejectCount || 0) >= 2) {
      failure_type.add('repeat_reject_cross_match_history');
    }
    if ((summary.recentConcernSamples || []).length >= 2) {
      failure_type.add('repeat_concern_same_theme_history');
      inferHiddenSignalsFromText(...summary.recentConcernSamples).forEach((c) => hidden_signals.add(c));
    }
  }

  if (!failure_type.size && !hidden_signals.size) {
    hidden_signals.add('insufficient_interaction_signal_data');
  }

  return {
    failure_type: [...failure_type].filter((c) => FAILURE_TYPE_PATTERNS.has(c)),
    hidden_signals: [...hidden_signals].filter((c) => HIDDEN_SIGNAL_PATTERNS.has(c)),
  };
}

function normalizePatternCodeList(list, { kind = 'any' } = {}) {
  const arr = Array.isArray(list) ? list : (list ? [list] : []);
  const allowed = kind === 'failure'
    ? FAILURE_TYPE_PATTERNS
    : kind === 'hidden'
      ? HIDDEN_SIGNAL_PATTERNS
      : ALL_PATTERN_CODES;
  const out = new Set();

  for (const item of arr) {
    const s = String(item || '').trim();
    if (!s) continue;
    if (isValidPatternCode(s) && allowed.has(s)) {
      out.add(s);
      continue;
    }
    const inferredHidden = inferHiddenSignalsFromText(s);
    inferredHidden.forEach((c) => { if (allowed.has(c)) out.add(c); });
    if (kind === 'failure' || kind === 'any') {
      for (const row of CONCERN_TEXT_TO_HIDDEN) {
        if (row.re.test(s)) {
          row.codes.forEach((c) => {
            const fail = REJECT_REASON_TO_FAILURE[c];
            /* text won't match keys */
          });
        }
      }
    }
  }

  return [...out].slice(0, kind === 'hidden' ? 10 : 8);
}

/** hidden_incompatibility_signals 与 hidden_signals 同义，仅模式代码 */
function normalizeHiddenSignals(list) {
  return normalizePatternCodeList(list, { kind: 'hidden' });
}

function normalizeFailureTypes(list) {
  return normalizePatternCodeList(list, { kind: 'failure' });
}

function mapRejectReasonCode(reason) {
  const code = resolveRejectReasonCode(reason);
  if (!code) return { failure_type: [], hidden_signals: [] };
  const failure = REJECT_REASON_TO_FAILURE[code] || [];
  const hidden = [];
  if (code === 'appearance_mismatch' || code === 'not_attracted') {
    hidden.push('attraction_gap_low_visual_preference_match');
  }
  if (code === 'communication') {
    hidden.push('communication_speed_mismatch_async_vs_fast');
  }
  if (code === 'values_gap') hidden.push('values_conflict_lifestyle_pace');
  if (code === 'personality') hidden.push('personality_introvert_extrovert_clash');
  if (code === 'reality_gap') hidden.push('appearance_expectation_reality_gap');
  return {
    failure_type: failure.filter((c) => FAILURE_TYPE_PATTERNS.has(c)),
    hidden_signals: hidden.filter((c) => HIDDEN_SIGNAL_PATTERNS.has(c)),
  };
}

const WEEK_LEVEL_FAILURE_PATTERNS = {
  overestimated: 'engine_overestimated_match_outcome',
  underestimated: 'engine_underestimated_match_outcome',
  bad_match: 'consent_reject_after_high_score',
  good_match: 'mutual_accept_low_engagement_followup',
};

module.exports = {
  PATTERN_CODE_RE,
  PATTERN_RULES_DOC,
  FAILURE_TYPE_PATTERNS,
  HIDDEN_SIGNAL_PATTERNS,
  REJECT_REASON_TO_FAILURE,
  isValidPatternCode,
  inferHiddenSignalsFromText,
  inferFailureTypesFromFeedback,
  inferPatternsFromPairContext,
  normalizePatternCodeList,
  normalizeHiddenSignals,
  normalizeFailureTypes,
  mapRejectReasonCode,
  WEEK_LEVEL_FAILURE_PATTERNS,
};
