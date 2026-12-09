/**
 * 周五专场 · 双向同意 / 派对反馈 / 举报投诉 / 24h 超时
 */
const db = require('./db');
const members = require('./members');
const assessmentModel = require('./assessment');
const ASSESSMENT_QUESTIONS = require('./assessment-questions');

const CONSENT_TIMEOUT_MS = 24 * 60 * 60 * 1000;

const REJECT_REASONS = [
  { id: 'appearance_mismatch', label: '外貌条件不符合预期' },
  { id: 'reality_gap', label: '现实条件有差距' },
  { id: 'personality', label: '性格不合' },
  { id: 'not_interested', label: '感觉对方不感兴趣' },
  { id: 'values_gap', label: '价值观差异较大' },
  { id: 'other', label: '其他原因' },
  { id: 'communication', label: '沟通不顺畅' },
  { id: 'not_attracted', label: '对方不吸引我' },
];

const EMOJI_LABELS = ['😞', '😕', '😐', '🙂', '😊'];

const COMPLAINT_STATUS_LABELS = {
  pending_review: '被举报审核中',
  reviewed: '审核成立',
  dismissed: '举报不成立',
  cleared: '正常',
};

const COMPLAINT_MATCH_BLOCK_STATUSES = ['pending_review', 'reviewed'];

const COMPLAINT_BLOCK_MESSAGES = {
  pending_review: '您已被举报，正在审核中，审核完成前无法参与匹配',
  reviewed: '举报审核已成立，您的匹配资格已暂停，请联系煤球管理员',
};

function trackTuesdayFeedbackBehavior(entry) {
  const memberId = entry?.memberId;
  if (!memberId) return;
  const behaviorLoop = require('./member-ai-behavior-loop');
  const payload = {
    weekKey: entry.weekKey,
    partnerId: entry.partnerId,
    decision: entry.decision,
    continueInterest: !!entry.continueInterest,
    overallScore: entry.overallScore ?? null,
    interestedPoints: entry.interestedPoints || '',
    concernPoints: entry.concernPoints || '',
    rejectReasons: entry.rejectReasons || [],
    arrival: entry.arrivalStatus || entry.arrival_status || null,
    summary: entry.overallScore != null
      ? `周五见面反馈：评分 ${entry.overallScore}`
      : entry.decision === 'reject'
        ? `周五意向拒绝：${(entry.rejectReasons || []).join('、') || '—'}`
        : '周五专场意向已提交',
  };
  behaviorLoop.trackBehaviorAsync(memberId, 'tuesday_feedback', payload);

  try {
    const preferenceVector = require('./tuesday-ai/preference-vector-service');
    if (entry.overallScore != null || entry.continueInterest != null) {
      preferenceVector.ingestAndConvergeAsync(memberId, {
        kind: 'feedback',
        entry,
      });
    } else {
      preferenceVector.ingestAndConvergeAsync(memberId, {
        kind: 'behavior',
        eventType: 'tuesday_consent',
        payload,
      });
    }
  } catch (_) {}
}

const CONSENT_REJECT_TYPES = {
  no_rematch: { id: 'consent_no_rematch', label: '不再匹配对方' },
  busy: { id: 'consent_busy', label: '有事无法赴约' },
};

const BLOCK_MESSAGES = {
  consent_timeout: '您的匹配资格已暂停（24 小时未处理），请联系煤球管理员',
  consecutive_reject: '您已被禁止匹配（连续拒绝两次），请联系煤球管理员',
  complaint_reviewed: COMPLAINT_BLOCK_MESSAGES.reviewed,
  default: '您已被禁止匹配，请联系煤球管理员',
};

function formatComplaintStatusLabel(status) {
  if (!status) return null;
  return COMPLAINT_STATUS_LABELS[status] || status;
}

async function getComplaintMatchBlock(memberId) {
  const row = await db.findComplaintMatchBlockForMember(memberId);
  if (!row || !COMPLAINT_MATCH_BLOCK_STATUSES.includes(row.complaint_status)) {
    return { blocked: false };
  }
  return {
    blocked: true,
    complaintStatus: row.complaint_status,
    statusLabel: formatComplaintStatusLabel(row.complaint_status),
    message: COMPLAINT_BLOCK_MESSAGES[row.complaint_status] || '匹配资格已暂停',
    weekKey: row.week_key,
    reporterId: row.member_id,
    reportReason: row.report_reason || '',
  };
}

function clampScore(n) {
  const v = parseInt(n, 10);
  return Number.isFinite(v) && v >= 1 && v <= 5 ? v : null;
}

function normText(s, max = 500) {
  return String(s || '').trim().slice(0, max);
}

function parseReasons(raw) {
  if (Array.isArray(raw)) return raw;
  try {
    return JSON.parse(raw || '[]');
  } catch {
    return [];
  }
}

function parseRejectReasons(row) {
  if (!row) return [];
  if (Array.isArray(row.reject_reasons)) return row.reject_reasons;
  return parseReasons(row.reject_reasons);
}

function isConsentTimeoutRow(row) {
  return parseRejectReasons(row).includes('consent_timeout');
}

function detectPartnerRejectKind(partnerFeedback) {
  const reasons = partnerFeedback?.rejectReasons || parseRejectReasons(partnerFeedback);
  if (reasons.includes('consent_no_rematch') || reasons.includes('consent_declined')) {
    return 'no_rematch';
  }
  if (reasons.includes('consent_busy')) return 'busy';
  if (reasons.includes('consent_timeout')) return 'timeout';
  return partnerFeedback?.decision === 'reject' ? 'generic' : null;
}

function detectSelfRejectKind(selfFeedback) {
  const reasons = selfFeedback?.rejectReasons || [];
  if (reasons.includes('consent_no_rematch') || reasons.includes('consent_declined')) {
    return 'no_rematch';
  }
  if (reasons.includes('consent_busy')) return 'busy';
  if (reasons.includes('consent_timeout')) return 'timeout';
  return selfFeedback?.decision === 'reject' ? 'generic' : null;
}

function isDateFeedbackComplete(row) {
  if (!row) return false;
  if (row.decision === 'reject') return true;
  return row.overall_score != null;
}

function detectMatchKindLabel(reasons) {
  const text = (reasons || []).join(' ');
  if (text.includes('双向 TOP1')) return '双向 TOP1';
  return '本周匹配';
}

const DEFAULT_HIGHLIGHTS = '你们的关系节奏比较接近，先聊起来不会太费力。';
const QUESTION_BY_ID = new Map(ASSESSMENT_QUESTIONS.map((q) => [q.id, q]));
const MODULE_LABELS = {
  personality: '靠近方式',
  values: '价值坐标',
  family: '生活规划',
  bottomline: '煤球底线',
  habits: '同频习惯',
};
const ANSWER_EVIDENCE_PRIORITY = [
  'q05', 'q02', 'q04', 'q06', 'q16',
  'q19', 'q21', 'q28',
  'q41', 'q42', 'q47', 'q48',
  'q53', 'q55', 'q57', 'q58', 'q60',
];

const TRAIT_RULES = [
  ['pragmatic', 62, '务实存钱'],
  ['independent', 62, '边界清晰'],
  ['valueIntegrity', 62, '底线明确'],
  ['stable', 62, '偏爱安稳'],
  ['familyOriented', 62, '重视生活规划'],
  ['communicative', 62, '愿主动沟通'],
  ['romantic', 62, '细节敏感'],
  ['empathy', 62, '会共情'],
  ['conscientiousness', 62, '说到做到'],
  ['adventurous', 62, '爱尝新'],
];

function traitTagsFromMember(member) {
  const d = member?.assessment?.dimensions || {};
  const tags = [];
  TRAIT_RULES.forEach(([key, min, tag]) => {
    if ((d[key] ?? 0) >= min && !tags.includes(tag)) tags.push(tag);
  });
  if (!tags.length) tags.push('同频看重合拍', '相处要舒服');
  return tags.slice(0, 4);
}

function getMeiqiuType(member) {
  return member?.assessment?.meiqiuType
    || member?.values?.meiqiuType
    || null;
}

function meiqiuTypeHighlight(self, partner) {
  const typeA = getMeiqiuType(self);
  const typeB = getMeiqiuType(partner);
  if (!typeA?.name || !typeB?.name) return '';
  const pair = assessmentModel.getMeiqiuPairDynamic(typeA, typeB);
  if (pair?.pairName) {
    return `你们是「${pair.pairName}」组合（${pair.tierLabel}），${pair.hint || ''}`;
  }
  if (typeA.id && typeA.id === typeB.id) {
    return `你们都是${typeA.name}煤球，靠近方式和节奏天然接近。`;
  }
  return `${typeA.name}和${typeB.name}类型不同，先把期待说清楚，互补感会更明显。`;
}

function sharedTraitText(self, partner) {
  const a = traitTagsFromMember(self);
  const b = traitTagsFromMember(partner);
  const shared = a.filter((t) => b.includes(t));
  const tags = shared.length ? shared : [...new Set([...a.slice(0, 2), ...b.slice(0, 2)])];
  return tags.slice(0, 3);
}

function dim(member, key) {
  const v = Number(member?.assessment?.dimensions?.[key]);
  return Number.isFinite(v) ? v : 50;
}

function closeEnough(a, b, tolerance = 16) {
  return Math.abs(a - b) <= tolerance;
}

function answerValue(member, qid) {
  return member?.assessment?.answers?.[qid];
}

function choiceLabel(q, val) {
  const idx = parseInt(val, 10);
  return q?.options?.[idx]?.label || '';
}

function cleanOptionLabel(label) {
  return String(label || '').replace(/[（）()]/g, '').replace(/\s+/g, ' ').trim();
}

function likertLevel(val) {
  const n = parseInt(val, 10);
  if (!Number.isFinite(n)) return null;
  if (n >= 4) return 'high';
  if (n <= 2) return 'low';
  return 'mid';
}

function sameChoiceEvidence(q, label) {
  const v = cleanOptionLabel(label);
  const map = {
    q52: `对孩子期待都认同「${v}」，家庭规划预期比较接近。`,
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
  const modLabel = MODULE_LABELS[q.module] || '测评';
  return map[q.id] || `你们在「${modLabel}」里都选了「${v}」。`;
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

function buildAnswerEvidence(self, partner) {
  const rows = [];
  ANSWER_EVIDENCE_PRIORITY.forEach((qid, idx) => {
    const q = QUESTION_BY_ID.get(qid);
    if (!q) return;
    const av = answerValue(self, qid);
    const bv = answerValue(partner, qid);
    if (av == null || bv == null || av === '' || bv === '') return;
    if (q.type === 'choice' && String(av) === String(bv)) {
      const label = choiceLabel(q, av);
      if (label) rows.push({ text: sameChoiceEvidence(q, label), weight: 20 - idx });
      return;
    }
    if (q.type === 'likert') {
      const al = likertLevel(av);
      const bl = likertLevel(bv);
      if (al && al === bl && al !== 'mid') {
        const text = sameLikertEvidence(q, al);
        if (text) rows.push({ text, weight: 16 - idx });
      }
    }
  });
  return rows.sort((a, b) => b.weight - a.weight).map((r) => r.text);
}

function buildMatchHighlights(reasons, self, partner) {
  const tags = sharedTraitText(self, partner);
  const answerEvidence = buildAnswerEvidence(self, partner);
  const typeLine = meiqiuTypeHighlight(self, partner);
  const lines = [];

  if (typeLine) lines.push(typeLine);

  if (closeEnough(dim(self, 'valueIntegrity'), dim(partner, 'valueIntegrity'), 14)) {
    lines.push('你们对真诚和底线的要求接近，相处里不太需要反复解释原则。');
  }
  if (closeEnough(dim(self, 'independent'), dim(partner, 'independent'), 16)) {
    lines.push('边界感比较合拍，靠近的时候也能给彼此留一点呼吸感。');
  }
  if (closeEnough(dim(self, 'stable'), dim(partner, 'stable'), 16)) {
    lines.push('你们都更吃稳定的陪伴，不太适合忽冷忽热的拉扯。');
  }
  if (closeEnough(dim(self, 'communicative'), dim(partner, 'communicative'), 18)) {
    lines.push('沟通节奏接近，有误会时更容易坐下来好好说。');
  }
  if (closeEnough(dim(self, 'romantic'), dim(partner, 'romantic'), 18)) {
    lines.push('对小细节和心动感的期待接近，彼此的在意更容易被接住。');
  }

  if (answerEvidence.length) {
    const parts = [];
    if (typeLine) parts.push(typeLine);
    if (tags.length) parts.push(`你们都有「${tags.join('、')}」的气质。`);
    parts.push(...answerEvidence.slice(0, 2));
    return `${parts.join('')}慢慢聊，会比硬猜更准。`;
  }

  if (lines.length) {
    const prefix = tags.length ? `你们都有「${tags.join('、')}」的气质。` : '';
    return `${prefix}${lines.slice(0, 3).join('')}慢慢聊，会比硬猜更准。`;
  }

  const fallbackLines = (reasons || []).filter((r) => (
    r && !r.includes('→') && !r.includes('TOP1') && !r.includes('综合') && !r.includes('门槛')
  ));
  const mood = fallbackLines.find((r) => /心情|同频|契合|状态/.test(r));
  if (mood) {
    const detail = mood.replace(/^[^：]*：?/, '').trim();
    if (detail.length >= 12) {
      return `${DEFAULT_HIGHLIGHTS.replace(/。$/, '')}，${detail}。不急着定义，先真实聊聊。`;
    }
  }
  return `${tags.length ? `你们都有「${tags.join('、')}」的气质。` : ''}${DEFAULT_HIGHLIGHTS}温柔一点开始就好。`;
}

function buildMatchReveal({
  match,
  self,
  partner,
  selfFeedback,
  partnerFeedback,
  partnerWeeklyMood,
  meetingStartedAt,
}) {
  const selfAccepted = !!(selfFeedback?.consentSubmitted && selfFeedback.decision === 'accept');
  const selfRejected = !!(selfFeedback?.consentSubmitted && selfFeedback.decision === 'reject');
  const partnerAccepted = !!(partnerFeedback?.consentSubmitted && partnerFeedback.decision === 'accept');
  const partnerRejected = !!(partnerFeedback?.consentSubmitted && partnerFeedback.decision === 'reject');
  const mutualAccept = selfAccepted && partnerAccepted;
  const selfArrival = selfFeedback?.arrivalStatus || null;
  const partnerArrival = partnerFeedback?.arrivalStatus || null;
  const mutualArrival = selfArrival === 'confirmed' && partnerArrival === 'confirmed';
  const waitingPartnerArrival = selfArrival === 'confirmed'
    && partnerArrival !== 'confirmed'
    && partnerArrival !== 'no_show';
  const partnerNoShow = partnerArrival === 'no_show';

  const matchKindLabel = detectMatchKindLabel(match.reasons);
  const highlights = buildMatchHighlights(match.reasons, self, partner);
  const partnerName = match.name || '匹配对象';
  const score = match.score ?? '—';
  const moodText = String(partnerWeeklyMood || '').trim();

  const objectLabel = matchKindLabel === '双向 TOP1'
    ? '你的双向 TOP1 匹配对象'
    : '你的本周匹配对象';

  const partnerRejectKind = partnerRejected ? detectPartnerRejectKind(partnerFeedback) : null;
  const selfRejectKind = selfRejected ? detectSelfRejectKind(selfFeedback) : null;

  const template = {
    greeting: '本周五，煤球帮你留意到 TA：',
    objectLine: `✅ ${objectLabel}：【${partnerName}】`,
    scoreLine: `匹配参考：${score} 分。分数只是参考，更重要的是你们的相处底色接近。`,
    moodLine: moodText ? `💬 对方本周心情：「${moodText}」` : null,
    highlightsLine: `合拍点：${highlights}`,
    adminLine: null,
    footerLine: null,
  };

  if (mutualAccept && !selfFeedback?.dateFeedbackSubmitted) {
    if (mutualArrival && meetingStartedAt) {
      template.footerLine = '双方已确认到场，见面计时进行中。';
    } else if (waitingPartnerArrival) {
      template.footerLine = '你已确认到场，等对方也确认后，将同时开始见面计时。';
    } else if (selfArrival === 'confirmed' && partnerNoShow) {
      template.footerLine = '对方已确认未到场，本期见面结束。';
    } else if (!selfArrival) {
      template.footerLine = '双方都愿意往前一步，请确认是否已到场见面。';
    } else {
      template.footerLine = '双方都愿意往前一步，这件事本身就很可爱。';
    }
    template.adminLine = null;
  } else if (mutualAccept) {
    template.footerLine = '双方都愿意往前一步，这件事本身就很可爱。';
    template.adminLine = null;
  } else if (selfAccepted && !partnerAccepted && !partnerRejected) {
    template.footerLine = '你已经点头啦，接下来等 TA 回应。合适的人不用催，给一点时间。';
  } else if (!selfFeedback?.consentSubmitted) {
    template.footerLine = '如果有一点想认识，就点同意；不确定也没关系，听听自己的感觉。';
  } else if (selfRejected) {
    if (selfFeedback.consentTimeout) {
      template.footerLine = '超时未处理，系统已自动拒绝并暂停您的匹配资格。';
    } else if (selfRejectKind === 'no_rematch') {
      template.footerLine = '您已选择「不再匹配对方」，本期配对结束。';
    } else if (selfRejectKind === 'busy') {
      template.footerLine = '您已选择「有事无法赴约」，本期配对结束。';
    } else {
      template.footerLine = '您已选择拒绝继续了解。';
    }
  } else if (partnerRejected) {
    template.footerLine = '没关系，本期缘分先到这里。煤球会继续帮你找更舒服的人。';
  }

  const templateText = [
    template.greeting,
    template.objectLine,
    template.scoreLine,
    template.moodLine,
    template.highlightsLine,
    template.footerLine,
    template.adminLine,
  ].filter(Boolean).join('\n');

  return {
    mutualAccept,
    selfAccepted,
    selfRejected,
    partnerAccepted,
    partnerRejected,
    partnerRejectKind,
    selfRejectKind,
    waitingPartner: selfAccepted && !partnerAccepted && !partnerRejected,
    waitingPartnerArrival,
    mutualArrival,
    meetingStartedAt: meetingStartedAt || null,
    partnerArrivalStatus: partnerArrival,
    needsDateFeedback: mutualAccept && !selfFeedback?.dateFeedbackSubmitted,
    matchKindLabel,
    highlights,
    partnerWeeklyMood: moodText,
    template,
    templateText,
  };
}

function ensureAssessmentEnriched(member) {
  if (!member?.assessment?.answers) return member;
  if (member.assessment.meiqiuType || member.values?.meiqiuType?.name) return member;
  const enriched = assessmentModel.enrichAssessment(member.assessment);
  if (enriched) member.assessment = { ...member.assessment, ...enriched };
  return member;
}

async function buildMatchRevealContext(memberId, weekKey, resultRow, selfFeedbackRow) {
  const partnerId = resultRow.member_a_id === memberId
    ? resultRow.member_b_id
    : resultRow.member_a_id;
  const partner = ensureAssessmentEnriched(await db.findMemberById(partnerId));
  const self = ensureAssessmentEnriched(await db.findMemberById(memberId));
  const partnerEnrollment = await db.getTuesdayMatchEnrollment(partnerId, weekKey);
  const partnerWeeklyMood = String(partnerEnrollment?.weekly_mood || '').trim()
    || String(partner?.meta?.tuesdayMatchMood || '').trim();
  const partnerFeedbackRow = await db.getTuesdayMatchFeedback(partnerId, weekKey);
  const reasons = parseReasons(resultRow.reasons);
  const miniprogramCompat = require('./services/tuesday-miniprogram-compat');
  const partnerCustomColor = miniprogramCompat.resolveMemberCustomColor(partner);
  const fitReasonLlm = require('./tuesday-ai/tuesday-fit-reason-llm');
  const aiFit = fitReasonLlm.normalizeStored(resultRow.ai_fit_reasons);
  const isA = resultRow.member_a_id === memberId;
  const personalReasons = isA ? aiFit.reasonsA : aiFit.reasonsB;
  let seqNo = Number(resultRow.seq_no) || 0;
  if (!seqNo) {
    try {
      await db.assignTuesdayMatchSeqNos(weekKey);
      const refreshed = await db.findTuesdayMatchResultForMember(memberId, weekKey);
      if (refreshed?.seq_no) {
        seqNo = Number(refreshed.seq_no) || 0;
        resultRow.seq_no = seqNo;
      }
    } catch (err) {
      console.warn('[tuesday-match] assign seq_no failed:', err.message);
    }
  }
  const seqLabel = seqNo ? String(seqNo).padStart(2, '0') : '';
  const meetNo = seqLabel ? `#${seqLabel}` : '';
  const displayReasons = personalReasons.length ? personalReasons : reasons;
  const recommendReason = personalReasons.length
    ? personalReasons.join('\n')
    : '';
  const match = {
    name: partner?.profile?.name || '匹配对象',
    partnerId,
    score: resultRow.score,
    reasons: displayReasons,
    ruleReasons: reasons,
    aiFitReasons: personalReasons,
    aiFitStatus: aiFit.status,
    recommendReason,
    seqNo: seqNo || null,
    seqLabel,
    pairRank: seqNo || null,
    meetNo,
    partnerWeeklyMood,
    customColor: partnerCustomColor || undefined,
  };
  const selfFeedback = selfFeedbackRow
    ? formatFeedbackRow(selfFeedbackRow)
    : { submitted: false, consentSubmitted: false, dateFeedbackSubmitted: false };
  const partnerFeedback = partnerFeedbackRow
    ? formatFeedbackRow(partnerFeedbackRow)
    : { submitted: false, consentSubmitted: false, dateFeedbackSubmitted: false };
  const reveal = buildMatchReveal({
    match,
    self,
    partner,
    selfFeedback,
    partnerFeedback,
    partnerWeeklyMood,
    meetingStartedAt: resultRow.meeting_started_at || null,
  });
  return {
    match: { ...match },
    reveal: {
      ...reveal,
      partnerCustomColor: partnerCustomColor || undefined,
      meetNo,
      seqNo: seqNo || null,
      seqLabel,
      pairRank: seqNo || null,
      reasons: displayReasons,
      recommendReason: recommendReason || reveal.recommendReason || '',
    },
    partnerFeedback,
  };
}

function formatFeedbackRow(row) {
  if (!row) return null;
  const rejectReasons = parseRejectReasons(row);
  const consentSubmitted = row.decision === 'accept' || row.decision === 'reject';
  const dateFeedbackSubmitted = isDateFeedbackComplete(row);
  return {
    submitted: consentSubmitted,
    consentSubmitted,
    dateFeedbackSubmitted,
    decision: row.decision,
    consentTimeout: isConsentTimeoutRow(row),
    overallScore: row.overall_score,
    emoji: EMOJI_LABELS[(row.overall_score || 3) - 1] || '😐',
    continueInterest: row.continue_interest,
    scoreAppearance: row.score_appearance,
    scoreCommunication: row.score_communication,
    scoreValues: row.score_values,
    interestedPoints: row.interested_points || '',
    concernPoints: row.concern_points || '',
    rejectReasons,
    reportReason: row.report_reason || '',
    complaintStatus: row.complaint_status || null,
    complaintStatusLabel: formatComplaintStatusLabel(row.complaint_status),
    arrivalStatus: row.arrival_status || null,
    arrivalConfirmedAt: row.arrival_confirmed_at || null,
    submittedAt: row.updated_at || row.created_at,
  };
}

async function applyConsentTimeoutPenalty(member) {
  if (!member) return;
  member.meta = member.meta || {};
  member.meta.tuesdayMatchBlocked = true;
  member.meta.tuesdayMatchBlockedReason = 'consent_timeout';
  member.meta.tuesdayMatchBlockedAt = new Date().toISOString();
  member.meta.tuesdayMatchAutoEnroll = false;
  member.meta.updatedAt = new Date().toISOString();
  await members.saveMemberRow(member);
}

async function applyConsecutiveRejectPenalty(member) {
  if (!member) return;
  member.meta = member.meta || {};
  member.meta.tuesdayMatchBlocked = true;
  member.meta.tuesdayMatchBlockedReason = 'consecutive_reject';
  member.meta.tuesdayMatchBlockedAt = new Date().toISOString();
  member.meta.tuesdayMatchAutoEnroll = false;
  member.meta.updatedAt = new Date().toISOString();
  await members.saveMemberRow(member);
}

async function trackConsentReject(member) {
  if (!member) return null;
  member.meta = member.meta || {};
  const count = (parseInt(member.meta.tuesdayMatchConsecutiveRejects, 10) || 0) + 1;
  member.meta.tuesdayMatchConsecutiveRejects = count;
  member.meta.updatedAt = new Date().toISOString();
  if (count >= 2) {
    await applyConsecutiveRejectPenalty(member);
    return count;
  }
  await members.saveMemberRow(member);
  return count;
}

async function resetConsecutiveRejects(member) {
  if (!member?.meta?.tuesdayMatchConsecutiveRejects) return;
  member.meta.tuesdayMatchConsecutiveRejects = 0;
  member.meta.updatedAt = new Date().toISOString();
  await members.saveMemberRow(member);
}

async function applyComplaintReviewPenalty(member) {
  if (!member) return;
  member.meta = member.meta || {};
  member.meta.tuesdayMatchBlocked = true;
  member.meta.tuesdayMatchBlockedReason = 'complaint_reviewed';
  member.meta.tuesdayMatchBlockedAt = new Date().toISOString();
  member.meta.tuesdayMatchAutoEnroll = false;
  member.meta.updatedAt = new Date().toISOString();
  await members.saveMemberRow(member);
}

async function clearComplaintReviewPenalty(memberId) {
  const member = await db.findMemberById(memberId);
  if (!member?.meta?.tuesdayMatchBlocked) return;
  if (member.meta.tuesdayMatchBlockedReason !== 'complaint_reviewed') return;
  member.meta.tuesdayMatchBlocked = false;
  member.meta.tuesdayMatchBlockedReason = '';
  member.meta.updatedAt = new Date().toISOString();
  await members.saveMemberRow(member);
}

async function clearComplaintReviewPenaltyIfNeeded(memberId) {
  const row = await db.findComplaintMatchBlockForMember(memberId);
  if (row) return;
  await clearComplaintReviewPenalty(memberId);
}

function isMemberMatchBlocked(member) {
  return !!member?.meta?.tuesdayMatchBlocked;
}

async function assertMemberCanMatch(member) {
  if (!member) return { error: '未找到会员' };
  if (isMemberMatchBlocked(member)) {
    const reason = member.meta?.tuesdayMatchBlockedReason;
    const message = BLOCK_MESSAGES[reason] || BLOCK_MESSAGES.default;
    return { error: message, blocked: true, blockedReason: reason || 'blocked' };
  }
  const complaint = await getComplaintMatchBlock(member.memberId);
  if (complaint.blocked) {
    return {
      error: complaint.message,
      blocked: true,
      blockedReason: `complaint_${complaint.complaintStatus}`,
      complaintStatus: complaint.complaintStatus,
    };
  }
  return { ok: true };
}

async function autoRejectConsentTimeout(memberId, partnerId, weekKey) {
  const existing = await db.getTuesdayMatchFeedback(memberId, weekKey);
  if (existing) return existing;

  const saved = await db.upsertTuesdayMatchFeedback({
    memberId,
    partnerId,
    weekKey,
    decision: 'reject',
    rejectReasons: ['consent_timeout'],
    reportReason: '',
    complaintStatus: null,
  });
  const member = await db.findMemberById(memberId);
  await applyConsentTimeoutPenalty(member);
  return saved;
}

/** 匹配结果创建后超过处理截止（24h 且不超过周三 9:00 结果窗结束）→ 自动拒绝并降权禁配 */
async function processResultConsentTimeouts(resultRow, weekKey) {
  if (!resultRow?.created_at) return;
  const tuesdaySchedule = require('./tuesday-match-schedule');
  if (tuesdaySchedule.TUESDAY_MATCH_TIME_LIMIT_RELAXED) return;
  if (!tuesdaySchedule.isConsentPastDeadline(resultRow.created_at, weekKey)) return;

  for (const memberId of [resultRow.member_a_id, resultRow.member_b_id]) {
    const fb = await db.getTuesdayMatchFeedback(memberId, weekKey);
    if (fb) continue;
    const partnerId = resultRow.member_a_id === memberId
      ? resultRow.member_b_id
      : resultRow.member_a_id;
    await autoRejectConsentTimeout(memberId, partnerId, weekKey);
  }
}

/** 未完成派对反馈门禁已取消：不再拦截报名 / 查看新结果 */
async function checkPendingDateFeedbackGate(_memberId, _currentWeekKey) {
  return { blocked: false };
}

async function findPendingDateFeedback(memberId) {
  return checkPendingDateFeedbackGate(memberId, '9999-12-31');
}

async function stopAutoMatchForMember(member) {
  member.meta = member.meta || {};
  member.meta.tuesdayMatchAutoEnroll = false;
  member.meta.tuesdayMatchPausedReason = 'continue_interest';
  member.meta.tuesdayMatchPausedAt = new Date().toISOString();
  member.meta.updatedAt = new Date().toISOString();
  await members.saveMemberRow(member);
}

async function ensurePairMeetingStarted(result, weekKey) {
  if (!result || result.meeting_started_at) return result;
  const fbA = await db.getTuesdayMatchFeedback(result.member_a_id, weekKey);
  const fbB = await db.getTuesdayMatchFeedback(result.member_b_id, weekKey);
  if (fbA?.arrival_status !== 'confirmed' || fbB?.arrival_status !== 'confirmed') {
    return result;
  }
  const t1 = fbA.arrival_confirmed_at ? new Date(fbA.arrival_confirmed_at).getTime() : 0;
  const t2 = fbB.arrival_confirmed_at ? new Date(fbB.arrival_confirmed_at).getTime() : 0;
  if (!t1 && !t2) return result;
  const startIso = new Date(Math.max(t1, t2)).toISOString();
  const updated = await db.setTuesdayMatchMeetingStarted(result.id, startIso);
  return updated || { ...result, meeting_started_at: startIso };
}

function computeConsentRemainingMs(resultRow, weekKey, feedbackRow) {
  const tuesdaySchedule = require('./tuesday-match-schedule');
  if (feedbackRow?.decision === 'accept' || feedbackRow?.decision === 'reject') return 0;
  if (!resultRow?.created_at) return 0;
  const deadline = tuesdaySchedule.getConsentDeadlineMs(resultRow.created_at, weekKey);
  if (!Number.isFinite(deadline)) return 0;
  return Math.max(0, deadline - Date.now());
}

async function buildMatchedStatusResponse(member, weekKey, result, extra = {}) {
  await processResultConsentTimeouts(result, weekKey);
  result = await ensurePairMeetingStarted(result, weekKey);
  const feedbackRow = await db.getTuesdayMatchFeedback(member.memberId, weekKey);
  const ctx = await buildMatchRevealContext(
    member.memberId,
    weekKey,
    result,
    feedbackRow,
  );
  const refreshed = await db.findMemberById(member.memberId) || member;
  const tuesdaySchedule = require('./tuesday-match-schedule');
  const dateFeedbackGate = tuesdaySchedule.canSubmitDateFeedback(weekKey);
  const enrollment = await db.getTuesdayMatchEnrollment(member.memberId, weekKey);
  const savedWeeklyMood = String(enrollment?.weekly_mood || '').trim();
  const miniprogramCompat = require('./services/tuesday-miniprogram-compat');
  const reveal = {
    ...ctx.reveal,
    fitPoints: miniprogramCompat.splitHighlightsToFitPoints(ctx.reveal?.highlights),
  };
  return {
    ok: true,
    status: 'matched',
    weekKey,
    memberId: member.memberId,
    enrolled: true,
    autoEnroll: !!refreshed?.meta?.tuesdayMatchAutoEnroll,
    savedWeeklyMood,
    consentRemainingMs: computeConsentRemainingMs(result, weekKey, feedbackRow),
    match: ctx.match,
    reveal,
    canSubmitDateFeedback: dateFeedbackGate.allowed,
    dateFeedbackOpensAt: dateFeedbackGate.opensAt || null,
    feedback: feedbackRow
      ? formatFeedbackRow(feedbackRow)
      : { submitted: false, consentSubmitted: false, dateFeedbackSubmitted: false },
    feedbackOptions: {
      rejectReasons: REJECT_REASONS,
      consentRejectTypes: Object.entries(CONSENT_REJECT_TYPES).map(([id, v]) => ({
        id,
        label: v.label,
      })),
      emojis: EMOJI_LABELS,
    },
    ...extra,
  };
}

async function submitConsentByPhone(phone, body, getWeekKey) {
  const digits = String(phone || '').replace(/\s/g, '').replace(/\D/g, '');
  if (!/^1\d{10}$/.test(digits)) {
    return { error: '请输入正确的 11 位手机号' };
  }

  const member = await db.findMemberByPhone(digits);
  if (!member) return { error: '未找到该手机号' };
  const canMatch = await assertMemberCanMatch(member);
  if (canMatch.error) return canMatch;

  const weekKey = body?.weekKey || getWeekKey();
  const result = await db.findTuesdayMatchResultForMember(member.memberId, weekKey);
  if (!result) return { error: '本周尚无匹配结果' };

  const tuesdaySchedule = require('./tuesday-match-schedule');
  const consentGate = tuesdaySchedule.canMemberSubmitConsent(weekKey, result.created_at);
  if (!consentGate.allowed) return { error: consentGate.error };

  await processResultConsentTimeouts(result, weekKey);

  const existing = await db.getTuesdayMatchFeedback(member.memberId, weekKey);
  if (existing) {
    return { error: '您已提交意向，不可重复操作' };
  }

  const decision = body?.decision === 'accept' ? 'accept' : body?.decision === 'reject' ? 'reject' : null;
  if (!decision) return { error: '请选择同意或拒绝' };

  let rejectReasons = [];
  let rejectType = null;
  if (decision === 'reject') {
    rejectType = body?.rejectType === 'busy' ? 'busy' : body?.rejectType === 'no_rematch' ? 'no_rematch' : null;
    if (!rejectType) return { error: '请选择拒绝原因' };
    rejectReasons = [CONSENT_REJECT_TYPES[rejectType].id];
  }

  const partnerId = result.member_a_id === member.memberId
    ? result.member_b_id
    : result.member_a_id;

  const reportReason = normText(body?.reportReason, 800);
  if (reportReason) {
    return { error: '请先双方同意后再提交举报' };
  }

  const saved = await db.upsertTuesdayMatchFeedback({
    memberId: member.memberId,
    partnerId,
    weekKey,
    decision,
    complaintStatus: null,
    reportReason: '',
    rejectReasons,
  });

  trackTuesdayFeedbackBehavior({
    memberId: member.memberId,
    partnerId,
    weekKey,
    decision,
    rejectReasons,
  });

  const intelligenceOrchestrator = require('./services/tuesday-ai-intelligence-orchestrator');
  intelligenceOrchestrator.recalculatePairOnFeedbackAsync({
    weekKey,
    resultRow: result,
  });

  const tuesdayAiOrchestrator = require('./services/tuesday-ai-orchestrator');
  tuesdayAiOrchestrator.recalculatePairLearningOnFeedbackAsync({
    weekKey,
    resultRow: result,
    recalcTrigger: 'consent',
  });

  if (decision === 'accept') {
    await resetConsecutiveRejects(member);
  } else {
    if (rejectType === 'no_rematch') {
      await db.upsertTuesdayMatchPairExclusion(member.memberId, partnerId, weekKey, 'no_rematch');
    }
    await trackConsentReject(member);
    const blockedMember = await db.findMemberById(member.memberId);
    if (isMemberMatchBlocked(blockedMember)) {
      const reason = blockedMember.meta?.tuesdayMatchBlockedReason || 'blocked';
      return {
        ok: true,
        status: 'blocked',
        weekKey,
        memberId: member.memberId,
        blocked: true,
        blockedReason: reason,
        message: BLOCK_MESSAGES[reason] || BLOCK_MESSAGES.default,
      };
    }
  }

  const ctx = await buildMatchRevealContext(member.memberId, weekKey, result, saved);
  let message = decision === 'accept'
    ? (ctx.reveal.waitingPartner
      ? '您已同意，等待对方确认'
      : ctx.reveal.mutualAccept
        ? '双方已同意，请确认是否到场赴约'
        : '您已同意继续了解')
    : rejectType === 'no_rematch'
      ? '已记录：不再匹配对方'
      : '已记录：有事无法赴约';

  if (ctx.reveal.mutualAccept) {
    message = '双方已同意，请确认是否到场赴约';
  }

  const payload = await buildMatchedStatusResponse(member, weekKey, result, { message });
  return payload;
}

async function submitArrivalByPhone(phone, body, getWeekKey) {
  const digits = String(phone || '').replace(/\s/g, '').replace(/\D/g, '');
  if (!/^1\d{10}$/.test(digits)) {
    return { error: '请输入正确的 11 位手机号' };
  }

  const member = await db.findMemberByPhone(digits);
  if (!member) return { error: '未找到该手机号' };
  const canMatch = await assertMemberCanMatch(member);
  if (canMatch.error) return canMatch;

  const weekKey = body?.weekKey || getWeekKey();
  const result = await db.findTuesdayMatchResultForMember(member.memberId, weekKey);
  if (!result) return { error: '本周尚无匹配结果' };

  const existing = await db.getTuesdayMatchFeedback(member.memberId, weekKey);
  if (!existing || existing.decision !== 'accept') {
    return { error: '请先双方同意继续了解' };
  }
  if (existing.arrival_status) {
    return { error: '已确认到场状态，不可重复操作' };
  }

  const ctx = await buildMatchRevealContext(member.memberId, weekKey, result, existing);
  if (!ctx.reveal.mutualAccept) {
    return { error: '需双方均同意继续了解后才能确认到场' };
  }

  const arrival = body?.arrival === 'no_show'
    ? 'no_show'
    : body?.arrival === 'confirmed'
      ? 'confirmed'
      : null;
  if (!arrival) return { error: '无效到场状态' };

  const nowIso = new Date().toISOString();
  const saved = await db.upsertTuesdayMatchFeedback({
    memberId: member.memberId,
    partnerId: existing.partner_id,
    weekKey,
    decision: 'accept',
    arrivalStatus: arrival,
    arrivalConfirmedAt: arrival === 'confirmed' ? nowIso : null,
  });

  trackTuesdayFeedbackBehavior({
    memberId: member.memberId,
    partnerId: existing.partner_id,
    weekKey,
    decision: 'accept',
    arrivalStatus: arrival,
  });

  let refreshedResult = result;
  let message = '已记录未到场';
  const bothConfirmed = arrival === 'confirmed';
  if (arrival === 'confirmed') {
    const partnerFb = await db.getTuesdayMatchFeedback(existing.partner_id, weekKey);
    if (partnerFb?.arrival_status === 'confirmed') {
      const updated = await db.setTuesdayMatchMeetingStarted(result.id, nowIso);
      if (updated) refreshedResult = updated;
      else refreshedResult = { ...result, meeting_started_at: result.meeting_started_at || nowIso };
      message = '双方已确认到场，见面计时开始';
    } else {
      message = '已确认到场，等待对方确认到场';
    }
  }

  const feedbackLoop = require('./tuesday-ai/tuesday-ai-feedback-loop');
  feedbackLoop.triggerFeedbackLoopAsync({
    memberId: member.memberId,
    partnerId: existing.partner_id,
    weekKey,
    feedback: saved,
    resultRow: refreshedResult,
    recalcTrigger: arrival === 'no_show'
      ? 'arrival_no_show'
      : (bothConfirmed ? 'arrival' : 'arrival_partial'),
    recalcIntelligence: arrival === 'confirmed',
    recalcLearning: true,
  });

  const payload = await buildMatchedStatusResponse(member, weekKey, refreshedResult, {
    message,
    feedback: formatFeedbackRow(saved),
  });
  return payload;
}

async function submitDateFeedbackByPhone(phone, body, getWeekKey) {
  const digits = String(phone || '').replace(/\s/g, '').replace(/\D/g, '');
  if (!/^1\d{10}$/.test(digits)) {
    return { error: '请输入正确的 11 位手机号' };
  }

  const member = await db.findMemberByPhone(digits);
  if (!member) return { error: '未找到该手机号' };
  const canMatch = await assertMemberCanMatch(member);
  if (canMatch.error) return canMatch;

  const weekKey = body?.weekKey || getWeekKey();
  const result = await db.findTuesdayMatchResultForMember(member.memberId, weekKey);
  if (!result) return { error: '本周尚无匹配结果' };

  const existing = await db.getTuesdayMatchFeedback(member.memberId, weekKey);
  const tuesdaySchedule = require('./tuesday-match-schedule');
  const isUpdate = isDateFeedbackComplete(existing);
  const dateFeedbackGate = tuesdaySchedule.canSubmitDateFeedback(weekKey);
  const meetingStartedAt = result.meeting_started_at || null;
  const meetingReady = existing?.arrival_status === 'confirmed'
    && meetingStartedAt
    && tuesdaySchedule.isMeetingPeriodElapsed(meetingStartedAt, weekKey);

  if (!isUpdate) {
    if (!dateFeedbackGate.allowed && !meetingReady) {
      return { error: dateFeedbackGate.error || '派对反馈将在周五 20:00 后开放' };
    }

    if (!existing || existing.decision !== 'accept') {
      return { error: '请先与对方双方同意继续了解' };
    }
    if (existing.arrival_status !== 'confirmed') {
      return { error: '请先确认到场' };
    }
    const partnerFb = await db.getTuesdayMatchFeedback(existing.partner_id, weekKey);
    if (partnerFb?.arrival_status !== 'confirmed') {
      return { error: '需双方均确认到场后才能提交反馈' };
    }
    if (!meetingStartedAt) {
      return { error: '需双方均确认到场后才开始见面计时' };
    }
    if (!tuesdaySchedule.isMeetingPeriodElapsed(meetingStartedAt, weekKey)) {
      return { error: '请完成派对见面时长后再提交反馈（见面时段：周五 18:00 – 20:00）' };
    }
  }

  if (!existing || existing.decision !== 'accept') {
    return { error: '请先与对方双方同意继续了解' };
  }

  const ctx = await buildMatchRevealContext(member.memberId, weekKey, result, existing);
  if (!ctx.reveal.mutualAccept) {
    return { error: '需双方均同意继续了解后才能提交派对反馈' };
  }

  const overallScore = clampScore(body?.overallScore);
  if (!overallScore) return { error: '请选择整体感受评分（1-5 分）' };

  const reportReason = normText(body?.reportReason, 800);
  const complaintStatus = reportReason || existing.complaint_status
    ? (reportReason ? 'pending_review' : existing.complaint_status)
    : null;

  const payload = {
    memberId: member.memberId,
    partnerId: existing.partner_id,
    weekKey,
    decision: 'accept',
    overallScore,
    continueInterest: !!body?.continueInterest,
    scoreAppearance: clampScore(body?.scoreAppearance),
    scoreCommunication: clampScore(body?.scoreCommunication),
    scoreValues: clampScore(body?.scoreValues),
    interestedPoints: normText(body?.interestedPoints, 300),
    concernPoints: normText(body?.concernPoints, 300),
    rejectReasons: [],
    reportReason: reportReason || existing.report_reason || '',
    complaintStatus,
    arrivalStatus: existing.arrival_status || null,
    arrivalConfirmedAt: existing.arrival_confirmed_at || null,
  };

  const saved = await db.upsertTuesdayMatchFeedback(payload);
  trackTuesdayFeedbackBehavior(payload);

  const feedbackLoop = require('./tuesday-ai/tuesday-ai-feedback-loop');
  feedbackLoop.triggerFeedbackLoopAsync({
    memberId: member.memberId,
    partnerId: existing.partner_id,
    weekKey,
    feedback: saved,
    resultRow: result,
    recalcTrigger: 'feedback',
  });

  if (payload.continueInterest && !isUpdate) {
    await stopAutoMatchForMember(member);
  }

  let message = isUpdate
    ? '反馈已更新'
    : reportReason
      ? '反馈已提交，举报已进入被举报审核中'
      : payload.continueInterest
        ? '感谢反馈，已为您停止后续自动匹配'
        : '派对反馈已提交，下次匹配前无需重复填写';

  const response = await buildMatchedStatusResponse(member, weekKey, result, {
    message,
    pendingDateFeedback: false,
  });
  return response;
}

module.exports = {
  CONSENT_TIMEOUT_MS,
  REJECT_REASONS,
  CONSENT_REJECT_TYPES,
  BLOCK_MESSAGES,
  EMOJI_LABELS,
  COMPLAINT_STATUS_LABELS,
  COMPLAINT_MATCH_BLOCK_STATUSES,
  COMPLAINT_BLOCK_MESSAGES,
  formatComplaintStatusLabel,
  getComplaintMatchBlock,
  assertMemberCanMatch,
  applyComplaintReviewPenalty,
  clearComplaintReviewPenalty,
  clearComplaintReviewPenaltyIfNeeded,
  formatFeedbackRow,
  buildMatchRevealContext,
  buildMatchedStatusResponse,
  processResultConsentTimeouts,
  checkPendingDateFeedbackGate,
  findPendingDateFeedback,
  isMemberMatchBlocked,
  submitConsentByPhone,
  submitArrivalByPhone,
  submitDateFeedbackByPhone,
};
