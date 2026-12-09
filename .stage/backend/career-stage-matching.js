/**
 * 职业/人生阶段匹配：工作节奏、事业感情优先级、近几年轻重心
 * 用于 valuesFit、婚恋分析维度、AI brief，强调阶段同频与陪伴预期冲突。
 */

function cleanText(value) {
  if (value == null) return '';
  return String(value).trim();
}

const WORK_PACE = {
  stable: { label: '规律稳定', match: (s) => s.includes('规律') || s.includes('较少加班') },
  moderate: { label: '偶有加班', match: (s) => s.includes('偶有') },
  busy: { label: '经常加班', match: (s) => s.includes('经常加班') || s.includes('经常出差') },
  startup: { label: '创业波动', match: (s) => s.includes('创业') || s.includes('高波动') },
};

const PRIORITY = {
  career: { label: '事业优先', match: (s) => s.includes('事业') && !s.includes('平衡') && !s.includes('灵活') },
  love: { label: '感情生活优先', match: (s) => s.includes('感情') || s.includes('生活优先') },
  balance: { label: '两者平衡', match: (s) => s.includes('平衡') },
  flex: { label: '灵活调整', match: (s) => s.includes('灵活') || s.includes('看阶段') },
};

const FOCUS = {
  local: { label: '深耕本地', match: (s) => s.includes('深耕') || s.includes('本地') },
  move: { label: '可能调动', match: (s) => s.includes('调动') || s.includes('城市变化') },
  settle: { label: '稳定成家', match: (s) => s.includes('成家') || s.includes('稳定成家') },
  sprint: { label: '事业冲刺', match: (s) => s.includes('冲刺') || (s.includes('创业') && s.includes('事业')) },
  self: { label: '先提升自己', match: (s) => s.includes('提升自己') || s.includes('再谈长期') },
};

const PACE_ORDER = ['stable', 'moderate', 'busy', 'startup'];

function classify(map, raw) {
  const s = cleanText(raw);
  if (!s) return null;
  for (const [key, def] of Object.entries(map)) {
    if (def.match(s)) return key;
  }
  return null;
}

function extractCareerStage(member) {
  const p = member?.profile || {};
  const workPace = cleanText(p.workPace);
  const careerLovePriority = cleanText(p.careerLovePriority);
  const nearTermFocus = cleanText(p.nearTermFocus);
  return {
    workPace,
    careerLovePriority,
    nearTermFocus,
    paceKey: classify(WORK_PACE, workPace),
    priorityKey: classify(PRIORITY, careerLovePriority),
    focusKey: classify(FOCUS, nearTermFocus),
    hasAny: !!(workPace || careerLovePriority || nearTermFocus),
    hasCore: !!(workPace && careerLovePriority),
  };
}

function scorePacePair(a, b, reasons, warnings) {
  if (!a.paceKey || !b.paceKey) return { scored: false, pts: 0, max: 0 };
  const max = 30;
  let pts = 18;
  if (a.paceKey === b.paceKey) {
    pts = 30;
    reasons.push(`工作节奏同频：${a.workPace}`);
  } else {
    const dist = Math.abs(PACE_ORDER.indexOf(a.paceKey) - PACE_ORDER.indexOf(b.paceKey));
    if (dist === 1) {
      pts = 24;
      reasons.push(`工作节奏接近：${a.workPace} / ${b.workPace}`);
    } else if (dist === 2) {
      pts = 14;
      warnings.push(`⚠ 工作忙碌度差异明显：${a.workPace} vs ${b.workPace}`);
    } else {
      pts = 8;
      warnings.push(`⚠ 工作节奏反差大：${a.workPace} vs ${b.workPace}，陪伴时间预期需对齐`);
    }
  }
  return { scored: true, pts, max };
}

function scorePriorityPair(a, b, reasons, warnings) {
  if (!a.priorityKey || !b.priorityKey) return { scored: false, pts: 0, max: 0 };
  const max = 35;
  let pts = 22;
  const softA = a.priorityKey === 'balance' || a.priorityKey === 'flex';
  const softB = b.priorityKey === 'balance' || b.priorityKey === 'flex';
  if (a.priorityKey === b.priorityKey) {
    pts = 35;
    reasons.push(`事业感情优先级一致：${a.careerLovePriority}`);
  } else if (softA || softB) {
    pts = 30;
    reasons.push(`事业感情优先级可协调：${a.careerLovePriority} / ${b.careerLovePriority}`);
  } else if (
    (a.priorityKey === 'career' && b.priorityKey === 'love')
    || (a.priorityKey === 'love' && b.priorityKey === 'career')
  ) {
    pts = 10;
    warnings.push('⚠ 事业阶段优先 vs 感情生活优先，当前人生阶段目标需对齐');
  } else {
    pts = 20;
    reasons.push(`事业感情优先级需确认：${a.careerLovePriority} / ${b.careerLovePriority}`);
  }
  return { scored: true, pts, max };
}

function scoreFocusPair(a, b, reasons, warnings) {
  if (!a.focusKey || !b.focusKey) return { scored: false, pts: 0, max: 0 };
  const max = 35;
  let pts = 22;
  if (a.focusKey === b.focusKey) {
    pts = 35;
    reasons.push(`近几年轻重心同频：${a.nearTermFocus}`);
  } else if (
    (a.focusKey === 'settle' && (b.focusKey === 'sprint' || b.focusKey === 'self'))
    || (b.focusKey === 'settle' && (a.focusKey === 'sprint' || a.focusKey === 'self'))
  ) {
    pts = 8;
    warnings.push(`⚠ 成家节奏 vs 冲刺/自我提升：${a.nearTermFocus} / ${b.nearTermFocus}`);
  } else if (
    (a.focusKey === 'local' && b.focusKey === 'move')
    || (b.focusKey === 'local' && a.focusKey === 'move')
  ) {
    pts = 14;
    warnings.push('⚠ 一方深耕本地、一方可能调动/换城，地域稳定性需确认');
  } else if (
    (a.focusKey === 'settle' && b.focusKey === 'local')
    || (b.focusKey === 'settle' && a.focusKey === 'local')
  ) {
    pts = 30;
    reasons.push('近几年轻重心都偏稳定发展/成家，阶段较合拍');
  } else if (
    (a.focusKey === 'sprint' && b.focusKey === 'self')
    || (b.focusKey === 'sprint' && a.focusKey === 'self')
  ) {
    pts = 26;
    reasons.push('双方近期都偏自我/事业冲刺，节奏接近，需确认陪伴预期');
  } else {
    pts = 18;
    reasons.push(`近几年轻重心可沟通：${a.nearTermFocus} / ${b.nearTermFocus}`);
  }
  return { scored: true, pts, max };
}

function scoreCrossField(a, b, reasons, warnings) {
  let penalty = 0;
  const busyA = a.paceKey === 'busy' || a.paceKey === 'startup';
  const busyB = b.paceKey === 'busy' || b.paceKey === 'startup';
  const loveA = a.priorityKey === 'love' || a.focusKey === 'settle';
  const loveB = b.priorityKey === 'love' || b.focusKey === 'settle';

  if ((busyA && loveB) || (busyB && loveA)) {
    penalty += 12;
    warnings.push('⚠ 一方偏忙碌/创业冲刺，另一方偏感情或成家，陪伴预期冲突风险高');
  }
  if (
    (a.focusKey === 'sprint' && b.priorityKey === 'love')
    || (b.focusKey === 'sprint' && a.priorityKey === 'love')
  ) {
    penalty += 6;
    warnings.push('⚠ 事业冲刺期与感情生活优先叠加，建议红娘当面确认时间投入');
  }
  if (
    (a.paceKey === 'stable' && a.focusKey === 'settle' && b.focusKey === 'settle')
    || (b.paceKey === 'stable' && a.focusKey === 'settle' && b.focusKey === 'settle')
  ) {
    reasons.push('双方节奏稳定且都希望推进成家，阶段窗口较契合');
  }
  return penalty;
}

/**
 * @returns {{
 *   score: number,
 *   reasons: string[],
 *   warnings: string[],
 *   profiles: object,
 *   optional: boolean,
 * } | null}
 */
function scoreCareerStageFit(seeker, candidate) {
  const a = extractCareerStage(seeker);
  const b = extractCareerStage(candidate);
  if (!a.hasAny && !b.hasAny) return null;

  const reasons = [];
  const warnings = [];
  let score = 0;
  let maxScore = 0;

  const pace = scorePacePair(a, b, reasons, warnings);
  if (pace.scored) {
    score += pace.pts;
    maxScore += pace.max;
  }
  const priority = scorePriorityPair(a, b, reasons, warnings);
  if (priority.scored) {
    score += priority.pts;
    maxScore += priority.max;
  }
  const focus = scoreFocusPair(a, b, reasons, warnings);
  if (focus.scored) {
    score += focus.pts;
    maxScore += focus.max;
  }

  // 单方有字段时给中性分，避免把缺失当冲突
  if (!pace.scored && !priority.scored && !focus.scored) {
    return {
      score: 58,
      reasons: ['一方尚未填写职业阶段字段，暂按中性评估'],
      warnings: [],
      profiles: { seeker: a, candidate: b },
      optional: true,
    };
  }

  const penalty = scoreCrossField(a, b, reasons, warnings);
  if (penalty > 0 && maxScore > 0) {
    score = Math.max(0, score - penalty);
  }

  const normalized = maxScore > 0 ? Math.round((score / maxScore) * 100) : 58;
  return {
    score: Math.max(0, Math.min(100, normalized)),
    reasons: reasons.slice(0, 6),
    warnings: [...new Set(warnings)].slice(0, 4),
    profiles: { seeker: a, candidate: b },
    optional: !(a.hasCore && b.hasCore),
  };
}

function careerStageHintsForAi(member) {
  const p = extractCareerStage(member);
  return {
    workPace: p.workPace,
    careerLovePriority: p.careerLovePriority,
    nearTermFocus: p.nearTermFocus,
    paceLabel: p.paceKey ? WORK_PACE[p.paceKey].label : '',
    priorityLabel: p.priorityKey ? PRIORITY[p.priorityKey].label : '',
    focusLabel: p.focusKey ? FOCUS[p.focusKey].label : '',
    hasCareerStage: p.hasAny,
  };
}

module.exports = {
  extractCareerStage,
  scoreCareerStageFit,
  careerStageHintsForAi,
  WORK_PACE,
  PRIORITY,
  FOCUS,
};
