/**
 * 软性需求语义匹配：从情感叙事字段提取关键词与相处角色，
 * 评估同频 / 互补（如引导型 ↔ 配合型），而非仅看字面相似。
 *
 * 输入字段：personalityDesc / feelsLovedDesc / feelsInsecureDesc /
 * relationshipInsight / idealRelationship / sincerityStyle / communicationPace / loveLanguage / conflictStyle
 */

function cleanText(value) {
  if (value == null) return '';
  if (Array.isArray(value)) return value.map(cleanText).filter(Boolean).join('；');
  return String(value).trim();
}

function joinNarrative(member) {
  const v = member?.values || {};
  return [
    v.personalityDesc,
    v.feelsLovedDesc,
    v.feelsInsecureDesc,
    v.relationshipInsight,
    v.idealRelationship,
    v.sincerityStyle,
    v.communicationPace,
    v.loveLanguage,
    v.conflictStyle,
    Array.isArray(v.personalityTags) ? v.personalityTags.join('、') : v.personalityTags,
  ].map(cleanText).filter(Boolean).join('；');
}

/** 角色轴：高分 = 更偏该极；用于互补判断 */
const ROLE_AXES = {
  guide: {
    label: '引导型',
    keywords: ['引导', '带领', '主动推进', '带节奏', '规划', '决策', '拿主意', '主导', '有主见', '我来安排', '愿意带头', '行动派', '直球'],
  },
  receptive: {
    label: '配合型',
    keywords: ['配合', '跟随', '听你的', '愿意配合', '被动', '慢热', '被照顾', '被安排', '依赖', '温柔顺从', '不争', '你说了算', '安心跟随'],
  },
  expresser: {
    label: '表达型',
    keywords: ['表达', '倾诉', '分享', '说出来', '被倾听', '被听见', '聊天', '沟通', '文字', '高频', '有事没事', '说说心里话'],
  },
  holder: {
    label: '承接型',
    keywords: ['倾听', '接住', '安抚', '陪伴', '稳住', '情绪价值', '理解我', '懂我', '耐心听', '给安全感', '靠谱', '稳住情绪'],
  },
  independence: {
    label: '独立空间',
    keywords: ['空间', '独立', '各自', '不黏', '独处', '见面为主', '文字不多', '边界', '自由'],
  },
  closeness: {
    label: '亲密陪伴',
    keywords: ['陪伴', '黏', '高频', '仪式感', '一起', '分享日常', '被记得', '小细节', '在一起'],
  },
};

const NEED_KEYWORDS = {
  listened: ['倾听', '听我说', '被理解', '懂我', '认真听', '回应'],
  remembered: ['记得', '细节', '在意', '放在心上', '记得小'],
  reliable: ['靠谱', '说到做到', '承诺', '守信', '不放鸽子', '稳定', '并肩'],
  warm: ['温暖', '拥抱', '肢体', '亲密', '陪伴', '关心'],
  space: ['空间', '自由', '不控制', '边界', '独立'],
  repair: ['复盘', '道歉', '冷战', '沟通', '说清楚', '不翻旧账'],
};

const INSECURE_KEYWORDS = {
  coldWar: ['冷战', '冷处理', '消失', '已读不回', '不回消息'],
  brokenPromise: ['变卦', '承诺', '说话不算', '放鸽子', '反复'],
  control: ['控制', '查岗', '强迫', '束缚'],
  absent: ['缺席', '不在', '重要时刻', '忙到没时间'],
};

function hitCount(text, keywords) {
  const t = String(text || '');
  if (!t) return 0;
  let n = 0;
  for (const kw of keywords) {
    if (t.includes(kw)) n += 1;
  }
  return n;
}

function axisScore(text, axis) {
  const hits = hitCount(text, axis.keywords);
  if (!hits) return 0;
  return Math.min(100, hits * 28);
}

/**
 * @returns {{
 *   roles: Record<string, number>,
 *   needs: string[],
 *   insecure: string[],
 *   keywords: string[],
 *   hasNarrative: boolean,
 * }}
 */
function extractSoftProfile(member) {
  const text = joinNarrative(member);
  const roles = {};
  for (const [key, axis] of Object.entries(ROLE_AXES)) {
    roles[key] = axisScore(text, axis);
  }
  const needs = [];
  for (const [key, kws] of Object.entries(NEED_KEYWORDS)) {
    if (hitCount(text, kws) > 0) needs.push(key);
  }
  const insecure = [];
  for (const [key, kws] of Object.entries(INSECURE_KEYWORDS)) {
    if (hitCount(text, kws) > 0) insecure.push(key);
  }
  const keywords = [];
  const v = member?.values || {};
  for (const field of [
    v.feelsLovedDesc, v.feelsInsecureDesc, v.personalityDesc,
    v.relationshipInsight, v.idealRelationship,
  ]) {
    const s = cleanText(field);
    if (s) keywords.push(s.slice(0, 40));
  }
  return {
    roles,
    needs,
    insecure,
    keywords,
    hasNarrative: text.length >= 8,
    textPreview: text.slice(0, 120),
  };
}

function dominantPole(roles, aKey, bKey, min = 28) {
  const a = roles[aKey] || 0;
  const b = roles[bKey] || 0;
  if (a < min && b < min) return null;
  if (a >= b + 12 && a >= min) return aKey;
  if (b >= a + 12 && b >= min) return bKey;
  if (a >= min && b >= min && Math.abs(a - b) < 12) return 'both';
  return a >= min ? aKey : (b >= min ? bKey : null);
}

/**
 * 互补对：引导↔配合、表达↔承接；同极过强则扣分；需求被对方角色承接则加分。
 */
function scoreSoftNeedFit(seeker, candidate) {
  const a = extractSoftProfile(seeker);
  const b = extractSoftProfile(candidate);
  const reasons = [];
  const warnings = [];
  let score = 0;
  let maxScore = 0;

  if (!a.hasNarrative && !b.hasNarrative) {
    return {
      score: 55,
      reasons: ['双方情感叙事较少，软性需求暂按中性'],
      warnings: [],
      profiles: { seeker: a, candidate: b },
      optional: true,
    };
  }

  // 1) 引导 ↔ 配合
  maxScore += 30;
  const poleGuideA = dominantPole(a.roles, 'guide', 'receptive');
  const poleGuideB = dominantPole(b.roles, 'guide', 'receptive');
  if (poleGuideA && poleGuideB) {
    if (
      (poleGuideA === 'guide' && poleGuideB === 'receptive')
      || (poleGuideA === 'receptive' && poleGuideB === 'guide')
    ) {
      score += 30;
      reasons.push('情感角色互补：引导型与配合型更易形成稳定相处节奏');
    } else if (poleGuideA === 'both' || poleGuideB === 'both') {
      score += 18;
      reasons.push('双方都有引导/配合弹性，可磨合');
    } else if (poleGuideA === poleGuideB && poleGuideA !== 'both') {
      score += 8;
      warnings.push(`⚠ 双方都偏${ROLE_AXES[poleGuideA].label}，决策与节奏需提前对齐`);
    } else {
      score += 14;
    }
  } else if (poleGuideA || poleGuideB) {
    score += 16;
    reasons.push('单方情感角色线索明确，另一方叙事不足，面谈可确认');
  } else {
    score += 15;
  }

  // 2) 表达 ↔ 承接
  maxScore += 25;
  const poleExprA = dominantPole(a.roles, 'expresser', 'holder');
  const poleExprB = dominantPole(b.roles, 'expresser', 'holder');
  if (poleExprA && poleExprB) {
    if (
      (poleExprA === 'expresser' && poleExprB === 'holder')
      || (poleExprA === 'holder' && poleExprB === 'expresser')
    ) {
      score += 25;
      reasons.push('表达与承接互补：一方倾诉时另一方更能接住情绪');
    } else if (poleExprA === 'holder' && poleExprB === 'holder') {
      score += 16;
      reasons.push('双方都偏承接安抚，关系稳定但需避免闷着不说');
    } else if (poleExprA === 'expresser' && poleExprB === 'expresser') {
      score += 10;
      warnings.push('⚠ 双方都偏表达倾诉，冲突时可能抢话，需约定倾听规则');
    } else {
      score += 14;
    }
  } else {
    score += 13;
  }

  // 3) 亲密 vs 空间
  maxScore += 15;
  const poleCloseA = dominantPole(a.roles, 'closeness', 'independence');
  const poleCloseB = dominantPole(b.roles, 'closeness', 'independence');
  if (poleCloseA && poleCloseB) {
    if (poleCloseA === poleCloseB && poleCloseA !== 'both') {
      score += 15;
      reasons.push(`亲密/空间节奏同频（偏${ROLE_AXES[poleCloseA].label}）`);
    } else if (
      (poleCloseA === 'closeness' && poleCloseB === 'independence')
      || (poleCloseA === 'independence' && poleCloseB === 'closeness')
    ) {
      score += 6;
      warnings.push('⚠ 一方偏黏/高频，一方偏独立空间，需谈清楚沟通与见面节奏');
    } else {
      score += 11;
    }
  } else {
    score += 9;
  }

  // 4) 被爱需求 ↔ 对方角色承接
  maxScore += 20;
  let needHits = 0;
  let needTotal = 0;
  const fulfill = (needs, otherRoles, otherText) => {
    for (const n of needs) {
      needTotal += 1;
      if (n === 'listened' && (otherRoles.holder >= 28 || /倾听|理解|懂/.test(otherText))) needHits += 1;
      else if (n === 'remembered' && /细节|记得|在意|仪式感/.test(otherText)) needHits += 1;
      else if (n === 'reliable' && (otherRoles.guide >= 28 || /靠谱|承诺|说到做到|稳定/.test(otherText))) needHits += 1;
      else if (n === 'warm' && (otherRoles.closeness >= 28 || /陪伴|温暖|关心/.test(otherText))) needHits += 1;
      else if (n === 'space' && (otherRoles.independence >= 28 || /空间|边界|独立/.test(otherText))) needHits += 1;
      else if (n === 'repair' && /复盘|沟通|道歉|说清楚/.test(otherText)) needHits += 1;
    }
  };
  fulfill(a.needs, b.roles, b.textPreview || '');
  fulfill(b.needs, a.roles, a.textPreview || '');
  if (needTotal > 0) {
    const ratio = needHits / needTotal;
    score += Math.round(20 * ratio);
    if (needHits > 0) {
      reasons.push(`软性需求有回应：${needHits}/${needTotal} 项被对方叙事角色承接`);
    } else {
      warnings.push('⚠ 被爱/相处期待在对方叙事中暂未看到明确回应');
    }
  } else {
    score += 10;
  }

  // 5) 不安触发器冲突（双方都怕冷战却都回避沟通等，轻提示）
  maxScore += 10;
  const insecureOverlap = a.insecure.filter((x) => b.insecure.includes(x));
  if (insecureOverlap.includes('coldWar') && poleExprA === 'expresser' && poleExprB === 'expresser') {
    score += 3;
    warnings.push('⚠ 双方都怕冷处理，但都偏表达，争执时更要约定「先停火再沟通」');
  } else if (insecureOverlap.length) {
    score += 6;
    reasons.push(`安全感议题相近（${insecureOverlap.slice(0, 2).join('、')}），可一起立相处规则`);
  } else {
    score += 8;
  }

  const normalized = maxScore > 0 ? Math.round((score / maxScore) * 100) : 55;
  return {
    score: Math.max(0, Math.min(100, normalized)),
    reasons: reasons.slice(0, 6),
    warnings: warnings.slice(0, 4),
    profiles: { seeker: a, candidate: b },
    optional: !(a.hasNarrative && b.hasNarrative),
  };
}

function softNeedKeywordsForAi(member) {
  const p = extractSoftProfile(member);
  const roleLabels = Object.entries(p.roles)
    .filter(([, s]) => s >= 28)
    .sort((x, y) => y[1] - x[1])
    .slice(0, 3)
    .map(([k]) => ROLE_AXES[k].label);
  return {
    roleHints: roleLabels,
    needKeys: p.needs,
    insecureKeys: p.insecure,
    narrativeSnippets: p.keywords.slice(0, 5),
    hasNarrative: p.hasNarrative,
  };
}

module.exports = {
  extractSoftProfile,
  scoreSoftNeedFit,
  softNeedKeywordsForAi,
  ROLE_AXES,
  joinNarrative,
};
