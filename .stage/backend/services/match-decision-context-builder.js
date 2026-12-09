/**
 * Match Decision AI — 统一上下文构建
 * 聚合资料 / 测评 / 画像 / Memory / 反馈 / 规则引擎，供 DeepSeek 决策分析
 */

const crypto = require('crypto');
const db = require('../db');
const assessment = require('../assessment');
const evidenceBuilder = require('./match-evidence-bundle');
const { buildMemberContext } = require('../member-ai-profile');

const { DIMENSION_LABELS } = assessment;

const MAX_FOLLOW_LOGS = 40;
const MAX_CHAT_MESSAGES = 120;
const MAX_ASSESSMENT_ANSWERS = 66;

function boundedString(value, max = 500) {
  const s = String(value || '').trim();
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

const LEARNING_LABELS = {
  communication: '沟通偏好',
  emotional_sync: '情绪同频',
  initiative: '主动性',
  stability: '情绪稳定偏好',
  attraction_pattern: '吸引模式',
  confidence: '偏好置信度',
  volatility: '近期情绪波动',
};

function labelAssessmentDim(key, score) {
  const label = DIMENSION_LABELS[key] || key;
  const level = score >= 75 ? '偏高' : score >= 55 ? '中等' : '偏低';
  return `${label}${level}(${Math.round(score)}分)`;
}

function buildAssessment66Pack(member) {
  const a = member?.assessment || {};
  const answers = a.answers || {};
  const answerEntries = Object.entries(answers).map(([key, val]) => ({
    questionId: key,
    answer: boundedString(typeof val === 'object' ? JSON.stringify(val) : val, 150),
  }));
  return {
    completed: !!(a.dimensions || a.report || answerEntries.length),
    answeredCount: answerEntries.length,
    meiqiuType: a.meiqiuType || member?.values?.meiqiuType || null,
    mbti: member?.profile?.mbti || '',
    dimensions: a.dimensions || a.rawDimensions || null,
    reliability: a.reliability || a.report?.reliability || null,
    eightModules: a.report?.eightModules || a.analysis?.eightModules || null,
    fullSummary: boundedString(a.report?.fullSummary || a.analysis?.summary || '', 1000),
    contradictions: (a.contradictions || []).slice(0, 8),
    answers: answerEntries.slice(0, MAX_ASSESSMENT_ANSWERS),
  };
}

function pickFollowLogs(member) {
  return (member?.meta?.followLogs || []).slice(0, MAX_FOLLOW_LOGS).map((log) => ({
    id: log.id,
    time: log.time,
    type: log.type,
    content: boundedString(log.content, 500),
    followStatus: log.followStatus || member?.meta?.followStatus || '',
  }));
}

function pickChatRecords(member, coalMessages) {
  const rows = coalMessages || [];
  const userMessages = rows.filter((r) => r.role === 'user');
  return {
    coalChatTags: member?.meta?.coalChatTags || [],
    coalChatSummary: boundedString(member?.meta?.coalChatSummary, 800),
    stats: {
      totalTurns: rows.length,
      userTurns: userMessages.length,
      assistantTurns: rows.filter((r) => r.role === 'assistant').length,
      lastChatAt: rows[rows.length - 1]?.created_at || null,
    },
    messages: rows.slice(-MAX_CHAT_MESSAGES).map((row) => ({
      role: row.role,
      content: boundedString(row.content, 400),
      time: row.created_at,
    })),
  };
}

async function listMemberEventHistory(memberId) {
  try {
    const { rows } = await db.query(
      `SELECT es.event_id, es.from_num, es.gender, es.vibe_tags, es.personality_tags,
              es.picks, es.submitted_at, e.title AS event_title
       FROM event_submissions es
       LEFT JOIN events e ON e.event_id = es.event_id
       WHERE es.member_id = $1
       ORDER BY es.submitted_at DESC
       LIMIT 15`,
      [String(memberId || '').trim()]
    );
    return rows.map((row) => ({
      eventId: row.event_id,
      eventTitle: boundedString(row.event_title, 80),
      fromNum: row.from_num,
      gender: row.gender,
      vibeTags: row.vibe_tags || [],
      personalityTags: row.personality_tags || [],
      picksCount: Array.isArray(row.picks) ? row.picks.length : 0,
      submittedAt: row.submitted_at,
    }));
  } catch (_) {
    return [];
  }
}

function pickProfileBasics(member) {
  const p = member?.profile || {};
  const m = member?.match || {};
  const v = member?.values || {};
  return {
    age: p.age || null,
    height: p.height || null,
    education: p.education || '',
    school: p.school || '',
    city: p.city || '',
    hometown: p.hometown || '',
    occupation: p.occupation || '',
    industry: p.industry || '',
    income: p.income || '',
    marital: p.marital || '',
    children: p.children || '',
    housing: p.housing || '',
    car: p.car || '',
    smoking: p.smoking || '',
    drinking: p.drinking || '',
    mbti: p.mbti || '',
    appearanceType: p.appearanceType || '',
    sleepSchedule: p.sleepSchedule || '',
    dietHabit: p.dietHabit || '',
    fitnessHabit: p.fitnessHabit || '',
    petAttitude: p.petAttitude || '',
    socialHabit: p.socialHabit || '',
    seeking_type: m.seekingType || '',
    marriage_plan: m.marriagePlan || '',
    want_children: m.wantChildren || '',
    accept_long_distance: m.acceptLongDistance || '',
    work_pace: p.workPace || '',
    career_love_priority: p.careerLovePriority || '',
    near_term_focus: p.nearTermFocus || '',
    personality_tags: v.personalityTags || [],
    hobbies: v.hobbies || '',
    conflict_style: v.conflictStyle || '',
    money_style: v.moneyStyle || '',
    love_language: v.loveLanguage || '',
    family_boundary: v.familyBoundary || '',
    love_experience: v.loveExperience || '',
    sincerity_style: v.sincerityStyle || '',
    relationship_insight: v.relationshipInsight || '',
    ideal_relationship: v.idealRelationship || '',
    communication_pace: v.communicationPace || '',
    feels_loved: v.feelsLovedDesc || '',
    feels_insecure: v.feelsInsecureDesc || '',
  };
}

function pickAssessmentSummary(member) {
  const a = member?.assessment;
  if (!a?.dimensions) return { completed: false, dimensions: {}, modules: [] };
  const dims = a.dimensions || {};
  const raw = a.rawDimensions || {};
  const topLegacy = Object.entries(dims)
    .sort((x, y) => y[1] - x[1])
    .slice(0, 6)
    .map(([k, v]) => ({ 维度: DIMENSION_LABELS[k] || k, 分数: v, 解读: labelAssessmentDim(k, v) }));
  const attachmentHints = [];
  if (raw.anxiousAttachment != null) attachmentHints.push({ type: '焦虑依恋', score: raw.anxiousAttachment });
  if (raw.secureAttachment != null) attachmentHints.push({ type: '安全依恋', score: raw.secureAttachment });
  if (raw.activeCommunication != null) attachmentHints.push({ type: '主动沟通', score: raw.activeCommunication });
  return {
    completed: true,
    version: a.version || '',
    煤球类型: a.meiqiuType || '',
    突出维度: topLegacy,
    依恋沟通: attachmentHints,
    信度: a.reliability || {},
  };
}

function pickAiPortrait(aiProfile) {
  if (!aiProfile || aiProfile.status !== 'success') return null;
  const raw = aiProfile.rawJson && typeof aiProfile.rawJson === 'object' ? aiProfile.rawJson : {};
  return {
    画像摘要: aiProfile.summary || raw.summary || '',
    人格特征: aiProfile.personalityTags || raw.personality_tags || [],
    依恋类型: aiProfile.attachmentType || raw.attachment_type || '',
    沟通风格: aiProfile.communicationStyle || raw.communication_style || '',
    价值观: raw.values || raw.value_tags || aiProfile.familyTags || [],
    表达方式: raw.expression_style || raw.communication_style || aiProfile.communicationStyle || '',
    冲突处理: raw.conflict_style || '',
    情绪稳定: raw.emotional_stability || aiProfile.emotionTags || [],
    恋爱节奏: raw.relationship_pace || raw.love_pace || '',
    家庭观: aiProfile.familyTags || raw.family_view || [],
    婚姻观: raw.marriage_view || raw.marriage_goal || [],
    未来规划: raw.future_plan || aiProfile.growthTags || [],
    风险标签: raw.risk_tags || raw.risk_flags || [],
    成长标签: aiProfile.growthTags || [],
    真实偏好: aiProfile.realPreferences || raw.real_preferences || [],
    理想与现实: aiProfile.idealVsReal || raw.ideal_vs_real || [],
    学习备注: aiProfile.learningNotes || '',
  };
}

function pickRecentState(member, enrollment) {
  const meta = member?.meta || {};
  const moodDraft = meta.tuesdayMatchDraftWeeklyMood || '';
  return {
    本周心情: enrollment?.weekly_mood || moodDraft || '',
    心情状态: enrollment?.mood_status || '',
    状态备注: enrollment?.mood_status_note || '',
    近期活跃: meta.lastActiveAt || meta.updatedAt || member?.registeredAt || '',
    报名来源: meta.applySource || meta.registrationSource || '',
    生活备注: (member?.values?.idealRelationship || member?.values?.personalityDesc || '').slice(0, 120),
    工作压力线索: meta.recentStress || meta.workStatus || '',
  };
}

function pickDateHistory(rows) {
  return (rows || []).slice(0, 8).map((d) => ({
    时间: d.scheduledAt,
    状态: d.status,
    满意度: d.satisfaction,
    回访: d.followUp || '',
    访谈备注: (d.interviewNotes || '').slice(0, 100),
  }));
}

function categorizeMemory(memories) {
  const liked = [];
  const rejected = [];
  const patterns = [];
  const other = [];
  for (const r of memories || []) {
    const type = String(r.memoryType || r.memory_type || '').toLowerCase();
    const content = String(r.content || '').slice(0, 140);
    if (!content) continue;
    if (/reject|拒绝|不喜欢|avoid/.test(type) || /拒绝|不喜欢/.test(content)) rejected.push(content);
    else if (/like|prefer|success|喜欢|偏好|成功/.test(type) || /喜欢|偏好/.test(content)) liked.push(content);
    else if (/pattern|模式|trend|变化/.test(type)) patterns.push(content);
    else other.push({ 类型: type, 内容: content });
  }
  return {
    喜欢的人: liked.slice(0, 6),
    拒绝的人: rejected.slice(0, 6),
    偏好变化: patterns.slice(0, 4),
    其他记忆: other.slice(0, 4),
  };
}

function pickLearningSignals(learningProfile) {
  const pj = learningProfile?.profileJson || {};
  const pv = pj.user_preference_vector || {};
  const labeledVector = {};
  for (const [k, v] of Object.entries(pv)) {
    if (v == null) continue;
    labeledVector[LEARNING_LABELS[k] || k] = v;
  }
  return {
    偏好向量: labeledVector,
    拒绝倾向: (pj.reject_signals || pj.rejectSignals || []).slice?.(0, 8) || [],
    成功偏好: (pj.success_signals || pj.successSignals || []).slice?.(0, 8) || [],
    微问答次数: learningProfile?.microAnswerCount || 0,
    完整度: learningProfile?.completenessScore,
    置信等级: learningProfile?.confidenceLevel,
  };
}

function pickMemoryRows(rows) {
  return (rows || []).slice(0, 12).map((r) => ({
    类型: r.memoryType || r.memory_type || '',
    内容: String(r.content || '').slice(0, 160),
    置信: r.confidence,
  }));
}

function pickFeedbackHistory(rows) {
  const success = [];
  const rejects = [];
  const keywords = [];
  for (const r of rows || []) {
    if (r.continueInterest === true || (r.overallScore != null && r.overallScore >= 4)) {
      success.push({ score: r.overallScore, points: r.interestedPoints || '' });
    }
    if (r.decision === 'reject' || r.continueInterest === false) {
      rejects.push({
        reasons: r.rejectReasons || [],
        concern: r.concernPoints || '',
        report: r.reportReason || '',
      });
    }
    if (r.interestedPoints) keywords.push(...String(r.interestedPoints).split(/[，,、；;]/).slice(0, 3));
    if (r.concernPoints) keywords.push(...String(r.concernPoints).split(/[，,、；;]/).slice(0, 3));
  }
  return {
    反馈总数: (rows || []).length,
    成功次数: success.length,
    拒绝次数: rejects.length,
    喜欢特质关键词: [...new Set(keywords.filter(Boolean))].slice(0, 10),
    近期拒绝: rejects.slice(0, 5).map((r) => ({
      原因: r.reasons,
      顾虑: r.concern,
      说明: r.report,
    })),
    近期满意: success.slice(0, 5).map((s) => ({
      评分: s.score,
      亮点: s.points,
    })),
  };
}

function pickRuleEngine(scored, evidenceBundle) {
  const bd = scored?.breakdown || {};
  const analysis = scored?.marriageAnalysis || {};
  const dimLabels = {
    prefsScore: '择偶契合', assessmentScore: '测评契合', valuesScore: '价值观',
    personalityScore: '性格契合', lifestyleScore: '生活方式', relationshipGoalScore: '婚恋目标', hardScore: '硬性条件',
  };
  const breakdown = {};
  for (const [k, label] of Object.entries(dimLabels)) {
    if (bd[k] != null) breakdown[label] = bd[k];
  }
  return {
    总分: scored?.score,
    硬性达标: bd.hardPass ?? scored?.hardPass,
    推荐等级: bd.recommendationLevel || analysis.recommendationLevel,
    维度得分: breakdown,
    兼容维度: evidenceBuilder.buildReasonBreakdown(
      null, null, scored, evidenceBundle || []
    ).slice(0, 8).map((d) => ({
      维度: d.label,
      分数: d.score,
      等级: d.level,
      说明: d.reason,
    })),
    规则风险: (analysis.risks || []).slice(0, 4).map((r) => ({
      等级: r.level,
      维度: r.dimension,
      表现: r.manifestation,
    })),
    规则红旗: (scored?.matchSuggestion?.redFlags || []).slice(0, 5),
    规则推荐理由: (scored?.matchSuggestion?.whyRecommended || []).slice(0, 5),
    婚姻分析: analysis.summary || '',
  };
}

function buildMemberBlock(member, ctx) {
  const memberCtx = buildMemberContext(member);
  const portrait = pickAiPortrait(ctx.aiProfile);
  return {
    会员标识: member.memberId,
    姓名: member.profile?.name || '',
    性别: member.profile?.gender || '',
    完整资料: {
      ...memberCtx.profile,
      三观与生活: memberCtx.values,
    },
    择偶要求: memberCtx.partnerRequirements,
    MBTI: member.profile?.mbti || '',
    测评66题: buildAssessment66Pack(member),
    测评摘要: pickAssessmentSummary(member),
    AI画像: portrait,
    偏好画像: pickLearningSignals(ctx.learning),
    记忆分类: categorizeMemory(ctx.memories),
    长期记忆: pickMemoryRows(ctx.memories),
    历史反馈: pickFeedbackHistory(ctx.feedbacks),
    派对记录: pickDateHistory(ctx.dates),
    历史访谈: pickFollowLogs(member),
    历史聊天: pickChatRecords(member, ctx.coalMessages),
    活动记录: ctx.eventHistory || [],
    红娘备注: boundedString(member.meta?.adminNotes, 1000),
    近期状态: pickRecentState(member, ctx.enrollment),
  };
}

function buildDepthMaterials(seeker, candidate, scored, seekerCtx, candidateCtx, evidenceBundle) {
  const ms = scored?.matchSuggestion || {};
  const analysis = scored?.marriageAnalysis || {};
  const sPortrait = pickAiPortrait(seekerCtx.aiProfile);
  const cPortrait = pickAiPortrait(candidateCtx.aiProfile);
  const sAssess = pickAssessmentSummary(seeker);
  const cAssess = pickAssessmentSummary(candidate);

  let 煤球互动 = '';
  try {
    const typeA = seeker?.assessment?.meiqiuType;
    const typeB = candidate?.assessment?.meiqiuType;
    if (typeA && typeB && assessment.getMeiqiuPairDynamic) {
      const pair = assessment.getMeiqiuPairDynamic({ code: typeA }, { code: typeB });
      if (pair?.summary) 煤球互动 = pair.summary;
      else if (pair?.title) 煤球互动 = pair.title;
    }
  } catch {
    煤球互动 = '';
  }

  const evidenceLines = (evidenceBundle || [])
    .filter((e) => e.source && !String(e.source).includes('rule.score'))
    .sort((a, b) => (b.weight || 0) - (a.weight || 0))
    .slice(0, 8)
    .map((e) => e.text);

  const sMem = pickMemoryRows(seekerCtx.memories).map((m) => m.内容).filter(Boolean);
  const cMem = pickMemoryRows(candidateCtx.memories).map((m) => m.内容).filter(Boolean);
  const sFb = pickFeedbackHistory(seekerCtx.feedbacks);
  const cFb = pickFeedbackHistory(candidateCtx.feedbacks);

  return {
    会员A画像: sPortrait?.画像摘要 || '',
    会员B画像: cPortrait?.画像摘要 || '',
    会员A性格标签: sPortrait?.人格特征 || seeker?.values?.personalityTags || [],
    会员B性格标签: cPortrait?.人格特征 || candidate?.values?.personalityTags || [],
    会员A测评亮点: (sAssess.突出维度 || []).map((d) => d.解读).slice(0, 4),
    会员B测评亮点: (cAssess.突出维度 || []).map((d) => d.解读).slice(0, 4),
    会员A依恋沟通: sAssess.依恋沟通 || [],
    会员B依恋沟通: cAssess.依恋沟通 || [],
    煤球类型互动: 煤球互动,
    规则推荐理由: (ms.whyRecommended || []).slice(0, 4),
    规则风险提醒: (ms.redFlags || analysis.risks?.map((r) => r.manifestation) || []).slice(0, 4),
    婚姻分析摘要: analysis.summary || '',
    证据要点: evidenceLines,
    会员A记忆片段: sMem.slice(0, 4),
    会员B记忆片段: cMem.slice(0, 4),
    会员A派对反馈: {
      拒绝倾向: pickLearningSignals(seekerCtx.learning).拒绝倾向,
      成功偏好: pickLearningSignals(seekerCtx.learning).成功偏好,
      近期拒绝: sFb.近期拒绝,
      喜欢特质: sFb.喜欢特质关键词,
    },
    会员B派对反馈: {
      近期拒绝: cFb.近期拒绝,
      喜欢特质: cFb.喜欢特质关键词,
    },
  };
}

async function loadMemberContext(memberId) {
  const [aiProfile, learning, memories, feedbacks, dates, coalMessages, eventHistory] = await Promise.all([
    db.getUserAiProfile(memberId).catch(() => null),
    db.getUserLearningProfile(memberId).catch(() => null),
    db.listUserMemory(memberId, 20).catch(() => []),
    db.listTuesdayMatchFeedbacksForMember(memberId, 15).catch(() => []),
    db.listMemberDateFeedbackBundle(memberId, 10).catch(() => []),
    db.listCoalChatMessages({ memberId, limit: MAX_CHAT_MESSAGES }).catch(() => []),
    listMemberEventHistory(memberId),
  ]);
  let enrollment = null;
  try {
    const { rows } = await db.query(
      `SELECT weekly_mood, mood_status, mood_status_note, enrolled_at, week_key
       FROM tuesday_match_enrollments WHERE member_id = $1
       ORDER BY enrolled_at DESC LIMIT 1`,
      [memberId]
    );
    enrollment = rows[0] || null;
  } catch {
    enrollment = null;
  }
  return { aiProfile, learning, memories, feedbacks, dates, enrollment, coalMessages, eventHistory };
}

function buildVersionsFromCtx(seeker, candidate, scored, seekerCtx, candidateCtx) {
  return {
    seeker_profile: seeker.meta?.updatedAt || seeker.registeredAt || '',
    candidate_profile: candidate.meta?.updatedAt || candidate.registeredAt || '',
    seeker_learning: seekerCtx.learning?.updatedAt || '',
    candidate_learning: candidateCtx.learning?.updatedAt || '',
    seeker_memory_count: (seekerCtx.memories || []).length,
    candidate_memory_count: (candidateCtx.memories || []).length,
    seeker_feedback_count: (seekerCtx.feedbacks || []).length,
    candidate_feedback_count: (candidateCtx.feedbacks || []).length,
    seeker_chat_count: (seekerCtx.coalMessages || []).length,
    candidate_chat_count: (candidateCtx.coalMessages || []).length,
    seeker_follow_count: (seeker.meta?.followLogs || []).length,
    candidate_follow_count: (candidate.meta?.followLogs || []).length,
    rule_score: scored?.score,
  };
}

/**
 * 仅拉取版本指纹所需数据，用于缓存 hash（可复用已加载的 seekerCtx / candidateCtx）
 * @returns {Promise<{ versions, seekerCtx, candidateCtx }>}
 */
async function buildVersionFingerprint(seeker, candidate, scored, opts = {}) {
  const [seekerCtx, candidateCtx] = await Promise.all([
    opts.seekerCtx ? Promise.resolve(opts.seekerCtx) : loadMemberContext(seeker.memberId),
    opts.candidateCtx ? Promise.resolve(opts.candidateCtx) : loadMemberContext(candidate.memberId),
  ]);
  return {
    versions: buildVersionsFromCtx(seeker, candidate, scored, seekerCtx, candidateCtx),
    seekerCtx,
    candidateCtx,
  };
}

/**
 * @returns {Promise<{ context, versions, pairKey, evidenceBundle, seekerCtx, candidateCtx }>}
 */
async function buildPairContext(seeker, candidate, scored, opts = {}) {
  const evidenceBundle = opts.evidenceBundle || evidenceBuilder.buildEvidenceBundle(seeker, candidate, scored);
  const { versions, seekerCtx, candidateCtx } = await buildVersionFingerprint(seeker, candidate, scored, opts);

  const context = {
    配对标识: `${seeker.memberId}::${candidate.memberId}`,
    生成时间: new Date().toISOString(),
    会员A: buildMemberBlock(seeker, seekerCtx),
    会员B: buildMemberBlock(candidate, candidateCtx),
    规则引擎: pickRuleEngine(scored, evidenceBundle),
    顾问素材: buildDepthMaterials(seeker, candidate, scored, seekerCtx, candidateCtx, evidenceBundle),
    学习提示: buildLearningHints(seekerCtx, candidateCtx),
  };

  return {
    context,
    versions,
    pairKey: context.配对标识,
    evidenceBundle,
    seekerCtx,
    candidateCtx,
  };
}

function buildLearningHints(seekerCtx, candidateCtx) {
  const hints = [];
  const sRejects = seekerCtx.learning?.profileJson?.reject_signals || [];
  const sSuccess = seekerCtx.learning?.profileJson?.success_signals || [];
  if (sRejects.length) {
    hints.push(`会员A历史拒绝倾向：${sRejects.slice(0, 3).join('、')}`);
  }
  if (sSuccess.length) {
    hints.push(`会员A历史偏好倾向：${sSuccess.slice(0, 3).join('、')}`);
  }
  const fb = seekerCtx.feedbacks || [];
  const rejectKw = fb.flatMap((f) => f.rejectReasons || []).slice(0, 5);
  if (rejectKw.length) hints.push(`会员A派对反馈拒绝码：${rejectKw.join('、')}`);
  return hints;
}

function buildContextCacheHash(seeker, candidate, scored, versions) {
  const payload = {
    pair: `${seeker.memberId}::${candidate.memberId}`,
    score: scored?.score,
    hardPass: scored?.breakdown?.hardPass,
    ...versions,
    engine: require('../ai-prompt/match-decision-recommend-reason').PROMPT_VERSION,
    promptVersion: require('../ai-prompt/match-decision-recommend-reason').PROMPT_VERSION,
  };
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 24);
}

module.exports = {
  buildPairContext,
  buildVersionFingerprint,
  buildContextCacheHash,
  buildDepthMaterials,
  pickProfileBasics,
  pickAssessmentSummary,
  pickRuleEngine,
  loadMemberContext,
};
