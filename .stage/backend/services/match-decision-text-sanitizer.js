/**
 * Match Decision AI — 输出文本清洗与中文化
 * 去除 snake_case / 英文字段名泄漏，统一红娘可读表述
 */

const { DIMENSION_LABELS } = require('../assessment');

const FIELD_LABELS = {
  seeker: '会员A',
  candidate: '会员B',
  member_a: '会员A',
  member_b: '会员B',
  member_id: '会员',
  rule_engine: '规则引擎',
  ai_portrait: 'AI画像',
  feedback_history: '历史反馈',
  learning: '学习偏好',
  memory: '长期记忆',
  assessment: '测评',
  basics: '基础资料',
  communication: '沟通',
  emotional_sync: '情绪同频',
  initiative: '主动性',
  stability: '稳定性',
  attraction_pattern: '吸引模式',
  volatility: '情绪波动',
  preference_vector: '偏好向量',
  reject_signals: '拒绝倾向',
  success_signals: '偏好倾向',
  marriage_plan: '婚姻规划',
  want_children: '婚育意愿',
  conflict_style: '冲突处理方式',
  money_style: '消费观',
  love_language: '爱的语言',
  family_boundary: '家庭边界',
  personality_tags: '性格标签',
  communication_style: '沟通风格',
  attachment_type: '依恋类型',
  seeking_type: '择偶类型',
  hard_constraint_pass: '硬性条件',
  match_score: '匹配分',
  overall_match_score: '综合分',
  three_month_success_prob: '三月成功率',
  recommend_meet: '建议见面',
  confirm_before_meet: '见面前需确认',
  high: '高',
  medium: '中',
  low: '低',
  strong: '强',
  moderate: '中等',
  cautious: '谨慎',
  not_recommended: '不建议',
  balanced: '均衡',
  fast: '较快',
  slow: '较慢',
  moderate_pace: '适中',
};

const SNAKE_CAMEL_RE = /\b[a-z]+_[a-z0-9_]+\b|\b[a-z]+[A-Z][a-zA-Z]*\b/g;

const ENGLISH_DIMENSION_KEYS = Object.keys(DIMENSION_LABELS);

function translateToken(token) {
  const t = String(token || '').trim();
  if (!t) return '';
  if (FIELD_LABELS[t]) return FIELD_LABELS[t];
  if (DIMENSION_LABELS[t]) return DIMENSION_LABELS[t];
  return t;
}

function replaceKnownTokens(text) {
  let s = String(text || '');
  for (const [en, zh] of Object.entries(FIELD_LABELS)) {
    const re = new RegExp(`\\b${en}\\b`, 'gi');
    s = s.replace(re, zh);
  }
  for (const [en, zh] of Object.entries(DIMENSION_LABELS)) {
    const re = new RegExp(`\\b${en}\\b`, 'g');
    s = s.replace(re, zh);
  }
  return s;
}

function humanizeRole(text) {
  return String(text || '')
    .replace(/\bseeker\b/gi, '会员A')
    .replace(/\bcandidate\b/gi, '会员B')
    .replace(/会员A方|会员A的/g, '会员A')
    .replace(/会员B方|会员B的/g, '会员B');
}

function stripJsonArtifacts(text) {
  return String(text || '')
    .replace(/[{}\[\]"']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 清洗单条展示文本
 */
function sanitizeDisplayText(text, opts = {}) {
  if (text == null) return '';
  let s = typeof text === 'object'
    ? String(text.point || text.risk || text.text || text.question || text.note || '')
    : String(text);
  if (!s.trim()) return '';

  s = humanizeRole(s);
  s = replaceKnownTokens(s);

  if (opts.stripSnakeCase !== false) {
    s = s.replace(SNAKE_CAMEL_RE, (m) => translateToken(m) || '');
  }

  s = s
    .replace(/\b(true|false|null|undefined)\b/gi, '')
    .replace(/\b\d{1,3}\s*分?\s*(?=，|。|；|$)/g, (m) => m)
    .replace(/\s{2,}/g, ' ')
    .replace(/[，,]\s*[，,]+/g, '，')
    .trim();

  if (opts.maxLen) s = s.slice(0, opts.maxLen);
  return s;
}

function sanitizeStringArray(arr, max = 8) {
  if (!Array.isArray(arr)) return [];
  return arr
    .map((x) => sanitizeDisplayText(x, { maxLen: 220 }))
    .filter((x) => x.length >= 4);
}

function sanitizePointItem(item) {
  if (!item || typeof item !== 'object') {
    return { point: sanitizeDisplayText(item), evidence: '', strength: 'medium' };
  }
  return {
    point: sanitizeDisplayText(item.point || item.text || item.risk || '', { maxLen: 120 }),
    evidence: sanitizeDisplayText(item.evidence || '', { maxLen: 160 }),
    strength: item.strength || 'medium',
    confirm_before_meet: !!item.confirm_before_meet,
  };
}

function sanitizeRiskItem(item) {
  const base = sanitizePointItem(item);
  return {
    risk: base.point || sanitizeDisplayText(item.risk || item.text || ''),
    evidence: base.evidence,
    severity: item.severity || 'medium',
    confirm_before_meet: !!item.confirm_before_meet,
  };
}

function sanitizeCommunicationAnalysis(ca) {
  if (!ca || typeof ca !== 'object') return {};
  const initiatorMap = { seeker: '会员A', candidate: '会员B', balanced: '双方较均衡' };
  const paceMap = { fast: '推进偏快', moderate: '节奏适中', slow: '偏慢热' };
  return {
    initiator: initiatorMap[ca.initiator] || sanitizeDisplayText(ca.initiator),
    pace: paceMap[ca.pace] || sanitizeDisplayText(ca.pace),
    conflict_style_fit: sanitizeDisplayText(ca.conflict_style_fit || ca.conflictStyleFit || '', { maxLen: 200 }),
    tips: sanitizeStringArray(ca.tips || [], 4),
  };
}

function sanitizeDepthInsights(raw) {
  const d = raw?.depth_insights || raw || {};
  return {
    personality_fit: sanitizeDisplayText(d.personality_fit || '', { maxLen: 280 }),
    communication_dynamic: sanitizeDisplayText(d.communication_dynamic || '', { maxLen: 280 }),
    emotional_pattern: sanitizeDisplayText(d.emotional_pattern || '', { maxLen: 280 }),
    value_story: sanitizeDisplayText(d.value_story || '', { maxLen: 280 }),
  };
}

function looksTooTechnical(text) {
  const s = String(text || '');
  return SNAKE_CAMEL_RE.test(s)
    || /\b(seeker|candidate|rule_engine|ai_portrait|feedback_history)\b/i.test(s)
    || ENGLISH_DIMENSION_KEYS.some((k) => new RegExp(`\\b${k}\\b`).test(s));
}

function sanitizeReportTexts(report) {
  if (!report) return report;
  const out = { ...report };
  out.summary = sanitizeDisplayText(out.summary, { maxLen: 400 });
  out.core_match_points = (out.core_match_points || [])
    .map((p) => sanitizePointItem(p))
    .filter((p) => p.point.length >= 6);
  out.potential_risks = (out.potential_risks || [])
    .map((r) => sanitizeRiskItem(r))
    .filter((r) => r.risk.length >= 6);
  out.hongniang_focus = sanitizeStringArray(out.hongniang_focus, 6);
  out.first_date_suggestions = sanitizeStringArray(out.first_date_suggestions, 5);
  out.topics_to_avoid = sanitizeStringArray(out.topics_to_avoid, 5);
  out.red_flags = sanitizeStringArray(out.red_flags, 6);
  out.green_flags = sanitizeStringArray(out.green_flags, 6);
  out.communication_analysis = sanitizeCommunicationAnalysis(out.communication_analysis);
  out.depth_insights = sanitizeDepthInsights(out);
  if (out.final_recommendation) {
    out.final_recommendation = {
      ...out.final_recommendation,
      headline: sanitizeDisplayText(out.final_recommendation.headline, { maxLen: 100 }),
      primary_action: sanitizeDisplayText(out.final_recommendation.primary_action, { maxLen: 160 }),
      confidence_note: sanitizeDisplayText(out.final_recommendation.confidence_note, { maxLen: 160 }),
    };
  }
  if (out.relationship_prediction) {
    out.relationship_prediction = {
      ...out.relationship_prediction,
      long_term_risk: sanitizeDisplayText(out.relationship_prediction.long_term_risk, { maxLen: 200 }),
      who_invests_faster: humanizeRole(sanitizeDisplayText(out.relationship_prediction.who_invests_faster, { maxLen: 80 })),
      who_may_withdraw: humanizeRole(sanitizeDisplayText(out.relationship_prediction.who_may_withdraw, { maxLen: 80 })),
    };
  }
  return out;
}

function sanitizeConsultantReport(report) {
  const out = sanitizeReportTexts(report);
  if (!out.consultant_report) return out;
  const c = { ...out.consultant_report };
  c.recommend_reason = sanitizeDisplayText(c.recommend_reason, { maxLen: 1200 });
  c.admin_summary = sanitizeDisplayText(c.admin_summary, { maxLen: 280 });
  c.overall_match_verdict = sanitizeDisplayText(c.overall_match_verdict, { maxLen: 240 });
  c.ultimate_advice = sanitizeDisplayText(c.ultimate_advice, { maxLen: 800 });
  c.relation_qualitative = sanitizeDisplayText(c.relation_qualitative, { maxLen: 20 });
  c.core_attraction = {
    title: sanitizeDisplayText(c.core_attraction?.title, { maxLen: 40 }) || '核心生存逻辑匹配度',
    content: sanitizeDisplayText(c.core_attraction?.content, { maxLen: 1600 }),
    evidence_sources: sanitizeStringArray(c.core_attraction?.evidence_sources, 6),
  };
  const sanitizeBriefBlock = (block, fallbackTitle) => ({
    title: sanitizeDisplayText(block?.title, { maxLen: 40 }) || fallbackTitle,
    content: sanitizeDisplayText(block?.content, { maxLen: 1600 }),
    evidence_sources: sanitizeStringArray(block?.evidence_sources, 6),
    money_power_mode: sanitizeDisplayText(block?.money_power_mode, { maxLen: 1200 }),
    social_mobility_sync: sanitizeDisplayText(block?.social_mobility_sync, { maxLen: 1200 }),
    male_core_deficit: sanitizeDisplayText(block?.male_core_deficit, { maxLen: 1200 }),
    female_core_deficit: sanitizeDisplayText(block?.female_core_deficit, { maxLen: 1200 }),
    role_archetypes: sanitizeDisplayText(block?.role_archetypes, { maxLen: 1200 }),
    fatal_repulsion: sanitizeDisplayText(block?.fatal_repulsion, { maxLen: 1200 }),
    defense_collision: sanitizeDisplayText(block?.defense_collision, { maxLen: 1200 }),
    match_index: block?.match_index != null ? Math.max(1, Math.min(10, parseInt(block.match_index, 10) || 5)) : undefined,
    relation_qualitative: sanitizeDisplayText(block?.relation_qualitative, { maxLen: 20 }),
    intervention_focus: sanitizeDisplayText(block?.intervention_focus, { maxLen: 1200 }),
  });
  c.survival_consistency = sanitizeBriefBlock(c.survival_consistency, '核心生存逻辑匹配度');
  c.subconscious_contract = sanitizeBriefBlock(c.subconscious_contract, '隐性心理契约分析');
  c.negative_tension = sanitizeBriefBlock(c.negative_tension, '性格负面张力评估');
  c.consultant_strategy = sanitizeBriefBlock(c.consultant_strategy, '撮合实战决策建议');
  const dim = c.dimension_breakdown || {};
  const sanitizeDim = (d, fallbackTitle) => ({
    title: sanitizeDisplayText(d?.title, { maxLen: 40 }) || fallbackTitle,
    content: sanitizeDisplayText(d?.content, { maxLen: 1600 }),
  });
  c.dimension_breakdown = {
    title: sanitizeDisplayText(dim.title, { maxLen: 40 }) || '深度内参维度',
    survival_logic: sanitizeDim(dim.survival_logic, '核心生存逻辑匹配度'),
    value_alignment: sanitizeDim(dim.value_alignment, '隐性心理契约分析'),
    psychological_dynamics: sanitizeDim(dim.psychological_dynamics, '角色与防御动力学'),
    lifestyle_compatibility: sanitizeDim(dim.lifestyle_compatibility, '生活审美与细节张力'),
    risk_assessment: sanitizeDim(dim.risk_assessment, '性格负面张力评估'),
  };
  c.stage_evolution = {
    title: sanitizeDisplayText(c.stage_evolution?.title, { maxLen: 40 }) || '压力场景演变推演',
    honeymoon: sanitizeDisplayText(c.stage_evolution?.honeymoon, { maxLen: 800 }),
    adjustment: sanitizeDisplayText(c.stage_evolution?.adjustment, { maxLen: 800 }),
    stability: sanitizeDisplayText(c.stage_evolution?.stability, { maxLen: 800 }),
    content: sanitizeDisplayText(c.stage_evolution?.content, { maxLen: 800 }),
  };
  c.first_meet_forecast = {
    content: sanitizeDisplayText(c.first_meet_forecast?.content, { maxLen: 1600 }),
    scenarios: sanitizeStringArray(c.first_meet_forecast?.scenarios, 6),
    evidence_sources: sanitizeStringArray(c.first_meet_forecast?.evidence_sources, 6),
    title: sanitizeDisplayText(c.first_meet_forecast?.title, { maxLen: 40 }),
  };
  c.core_reason = (c.core_reason || []).map((r) => ({
    reason: sanitizeDisplayText(r.reason, { maxLen: 500 }),
    evidence: sanitizeDisplayText(r.evidence, { maxLen: 200 }),
  })).filter((r) => r.reason.length >= 4);
  c.mutual_attraction = (c.mutual_attraction || []).map((m) => ({
    point: sanitizeDisplayText(m.point, { maxLen: 300 }),
    target: humanizeRole(sanitizeDisplayText(m.target, { maxLen: 40 })),
    evidence: sanitizeDisplayText(m.evidence, { maxLen: 160 }),
  })).filter((m) => m.point.length >= 4);
  c.potential_risks = (c.potential_risks || []).map((r) => ({
    risk: sanitizeDisplayText(r.risk, { maxLen: 200 }),
    level: r.level || '中',
    why_detail: sanitizeDisplayText(r.why_detail, { maxLen: 600 }),
    manifestation: sanitizeDisplayText(r.manifestation, { maxLen: 600 }),
    evidence: sanitizeDisplayText(r.evidence, { maxLen: 600 }),
    confirm_before_meet: !!r.confirm_before_meet,
  })).filter((r) => r.risk.length >= 2 || r.why_detail.length >= 4);
  c.dating_strategy = {
    chat_tips: sanitizeStringArray(c.dating_strategy?.chat_tips, 6),
    avoid_topics: sanitizeStringArray(c.dating_strategy?.avoid_topics, 6),
    interaction_style: sanitizeStringArray(c.dating_strategy?.interaction_style, 6),
    pacing: sanitizeDisplayText(c.dating_strategy?.pacing, { maxLen: 400 }),
    both_should_note: sanitizeStringArray(c.dating_strategy?.both_should_note, 4),
  };
  c.match_highlights = sanitizeStringArray(c.match_highlights, 8);
  c.red_flags = sanitizeStringArray(c.red_flags, 6);
  c.coach_advice = {
    how_to_introduce: sanitizeDisplayText(c.coach_advice?.how_to_introduce, { maxLen: 800 }),
    opening_line: sanitizeDisplayText(c.coach_advice?.opening_line, { maxLen: 300 }),
    introduce_first: humanizeRole(sanitizeDisplayText(c.coach_advice?.introduce_first, { maxLen: 120 })),
    when_to_exchange_contact: sanitizeDisplayText(c.coach_advice?.when_to_exchange_contact, { maxLen: 300 }),
    emphasize: sanitizeStringArray(c.coach_advice?.emphasize, 6),
    do_not_say: sanitizeStringArray(c.coach_advice?.do_not_say, 6),
    cold_start_recovery: sanitizeDisplayText(c.coach_advice?.cold_start_recovery, { maxLen: 400 }),
    slow_burn_advance: sanitizeDisplayText(c.coach_advice?.slow_burn_advance, { maxLen: 400 }),
    ultimate_advice: sanitizeDisplayText(c.coach_advice?.ultimate_advice || c.ultimate_advice, { maxLen: 800 }),
    when_to_push: sanitizeDisplayText(c.coach_advice?.when_to_push, { maxLen: 200 }),
    when_not_to_push: sanitizeDisplayText(c.coach_advice?.when_not_to_push, { maxLen: 200 }),
    observe_after_first: sanitizeStringArray(c.coach_advice?.observe_after_first, 5),
    second_date_recommend: c.coach_advice?.second_date_recommend !== false,
    second_date_note: sanitizeDisplayText(c.coach_advice?.second_date_note || c.ultimate_advice, { maxLen: 800 }),
  };
  c.relationship_prediction = {
    ...c.relationship_prediction,
    growth_potential: sanitizeDisplayText(c.relationship_prediction?.growth_potential, { maxLen: 200 }),
  };
  out.consultant_report = c;
  out.summary = c.admin_summary || c.recommend_reason || out.summary;
  return out;
}

module.exports = {
  sanitizeDisplayText,
  sanitizeStringArray,
  sanitizeReportTexts,
  sanitizeConsultantReport,
  sanitizeCommunicationAnalysis,
  sanitizeDepthInsights,
  looksTooTechnical,
  translateToken,
  FIELD_LABELS,
};
