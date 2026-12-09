/**
 * 煤球聊后标签提取 — 准入规则（须长对话 + 主题覆盖 + 冷却）
 *
 * 设计原则：
 * - 短聊、寒暄、单字回复不产生匹配标签，避免噪声污染周五专场
 * - 须有足够轮次、足够字数、多主题覆盖，才进入 LLM 提取
 * - 两次提取间隔 ≥24h，且距上次提取后须新增足够对话
 */
const db = require('./db');

/** 用户发言轮次下限（不含煤球） */
const MIN_USER_TURNS = 8;

/** 用户总字数下限（仅 user 消息） */
const MIN_USER_CHARS = 520;

/** 煤球回复轮次下限（确保有来回引导，非单方面倾诉） */
const MIN_ASSISTANT_TURNS = 6;

/** 有效用户轮次：单条 ≥20 字，至少 5 轮 */
const MIN_SUBSTANTIVE_USER_TURNS = 5;
const SUBSTANTIVE_USER_MSG_LEN = 20;

/** 至少覆盖的主题维度数（共 5 维） */
const MIN_TOPIC_COVERAGE = 4;

/** 两次提取最小间隔 */
const EXTRACT_COOLDOWN_MS = 24 * 60 * 60 * 1000;

/** 距上次提取后，至少新增的用户轮次 */
const MIN_NEW_USER_TURNS_SINCE_EXTRACT = 6;

/** LLM 预检 depthScore 下限（0–100） */
const MIN_LLM_DEPTH_SCORE = 72;

/** 提取结果最少标签总数（tags + partnerHints + socialPrefs） */
const MIN_TOTAL_TAGS = 4;

const TOPIC_DEFS = [
  {
    id: 'lifestyle',
    label: '生活节奏与兴趣',
    pattern: /生活|日常|工作|节奏|爱好|兴趣|周末|旅行|运动|吃|睡|充电|习惯|安排|忙|闲/,
  },
  {
    id: 'social',
    label: '社交方式',
    pattern: /朋友|社交|独处|外向|内向|聚会|社恐|慢热|圈子|见面|聊天|约|人多的|小范围/,
  },
  {
    id: 'relationship',
    label: '情感期待',
    pattern: /恋爱|结婚|相亲|感情|单身|期待|认识|交友|对象|关系|脱单|相处|在一起/,
  },
  {
    id: 'partner',
    label: '伴侣偏好',
    pattern: /理想型|对方|伴侣|在意|接受|不能|偏好|身高|年龄|城市|特质|类型|希望.*人|看重|底线/,
  },
  {
    id: 'values',
    label: '相处价值观',
    pattern: /沟通|价值观|家庭|情绪|冲突|信任|边界|金钱|承诺|尊重|理解|磨合|表达/,
  },
];

function normalizeRole(role) {
  const r = String(role || '').toLowerCase();
  if (r === 'user') return 'user';
  return 'assistant';
}

function messagesToHistory(rows) {
  return (rows || [])
    .map((m) => ({
      role: m.role === 'user' ? 'user' : 'assistant',
      content: String(m.content || '').trim(),
    }))
    .filter((m) => m.content);
}

function analyzeConversation(history) {
  const userMsgs = history.filter((m) => m.role === 'user');
  const assistantMsgs = history.filter((m) => m.role === 'assistant');
  const userChars = userMsgs.reduce((n, m) => n + m.content.length, 0);
  const substantiveUserTurns = userMsgs.filter((m) => m.content.length >= SUBSTANTIVE_USER_MSG_LEN).length;
  const userBlob = userMsgs.map((m) => m.content).join('\n');

  const topicsCovered = [];
  const topicsMissing = [];
  TOPIC_DEFS.forEach((t) => {
    if (t.pattern.test(userBlob)) topicsCovered.push(t.id);
    else topicsMissing.push(t.id);
  });

  const topicLabels = Object.fromEntries(TOPIC_DEFS.map((t) => [t.id, t.label]));

  return {
    userTurns: userMsgs.length,
    assistantTurns: assistantMsgs.length,
    userChars,
    substantiveUserTurns,
    totalTurns: history.length,
    topicsCovered,
    topicsMissing,
    topicLabels,
  };
}

function buildProgress(stats, extra = {}) {
  const pct = (val, req) => Math.min(100, Math.round((val / req) * 100));
  const scores = [
    pct(stats.userTurns, MIN_USER_TURNS),
    pct(stats.userChars, MIN_USER_CHARS),
    pct(stats.substantiveUserTurns, MIN_SUBSTANTIVE_USER_TURNS),
    pct(stats.topicsCovered.length, MIN_TOPIC_COVERAGE),
    pct(stats.assistantTurns, MIN_ASSISTANT_TURNS),
  ];
  const percent = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);

  const gaps = [];
  if (stats.userTurns < MIN_USER_TURNS) {
    gaps.push(`还需约 ${MIN_USER_TURNS - stats.userTurns} 轮用户发言`);
  }
  if (stats.userChars < MIN_USER_CHARS) {
    gaps.push(`用户总字数 ${stats.userChars}/${MIN_USER_CHARS}`);
  }
  if (stats.substantiveUserTurns < MIN_SUBSTANTIVE_USER_TURNS) {
    gaps.push('需要更多有内容的回复（单条≥20字）');
  }
  if (stats.topicsCovered.length < MIN_TOPIC_COVERAGE) {
    const missingLabels = stats.topicsMissing.map((id) => stats.topicLabels[id]).filter(Boolean);
    gaps.push(`主题覆盖 ${stats.topicsCovered.length}/${MIN_TOPIC_COVERAGE}：建议聊「${missingLabels.slice(0, 2).join('」「')}」`);
  }
  if (stats.assistantTurns < MIN_ASSISTANT_TURNS) {
    gaps.push('对话来回不足，煤球需继续引导');
  }

  return {
    percent,
    eligible: false,
    requirements: {
      minUserTurns: MIN_USER_TURNS,
      minUserChars: MIN_USER_CHARS,
      minSubstantiveUserTurns: MIN_SUBSTANTIVE_USER_TURNS,
      minTopicCoverage: MIN_TOPIC_COVERAGE,
      minAssistantTurns: MIN_ASSISTANT_TURNS,
    },
    current: {
      userTurns: stats.userTurns,
      userChars: stats.userChars,
      substantiveUserTurns: stats.substantiveUserTurns,
      topicsCovered: stats.topicsCovered.length,
      assistantTurns: stats.assistantTurns,
      topicsCoveredIds: stats.topicsCovered,
      topicsMissingIds: stats.topicsMissing,
    },
    gaps,
    hint: gaps[0] || extra.hint || '',
    ...extra,
  };
}

function checkHeuristicEligibility(stats, meta = {}) {
  if (stats.userTurns < MIN_USER_TURNS) {
    return { eligible: false, reason: 'too_few_user_turns', progress: buildProgress(stats) };
  }
  if (stats.userChars < MIN_USER_CHARS) {
    return { eligible: false, reason: 'insufficient_user_chars', progress: buildProgress(stats) };
  }
  if (stats.assistantTurns < MIN_ASSISTANT_TURNS) {
    return { eligible: false, reason: 'insufficient_dialogue', progress: buildProgress(stats) };
  }
  if (stats.substantiveUserTurns < MIN_SUBSTANTIVE_USER_TURNS) {
    return { eligible: false, reason: 'too_shallow_replies', progress: buildProgress(stats) };
  }
  if (stats.topicsCovered.length < MIN_TOPIC_COVERAGE) {
    return { eligible: false, reason: 'insufficient_topic_coverage', progress: buildProgress(stats) };
  }

  const lastAt = meta.coalChatInsightsAt ? new Date(meta.coalChatInsightsAt).getTime() : 0;
  const lastUserTurns = Number(meta.coalChatExtractUserTurns) || 0;
  const now = Date.now();

  if (lastAt && now - lastAt < EXTRACT_COOLDOWN_MS) {
    const newTurns = stats.userTurns - lastUserTurns;
    if (newTurns < MIN_NEW_USER_TURNS_SINCE_EXTRACT) {
      return {
        eligible: false,
        reason: 'cooldown',
        progress: buildProgress(stats, {
          hint: `距上次提取未满 24 小时，且新增对话 ${newTurns}/${MIN_NEW_USER_TURNS_SINCE_EXTRACT} 轮`,
          cooldownHoursLeft: Math.ceil((EXTRACT_COOLDOWN_MS - (now - lastAt)) / 3600000),
        }),
      };
    }
  }

  return {
    eligible: true,
    reason: 'heuristic_pass',
    progress: buildProgress(stats, { percent: 100, hint: '对话深度已达标，可进行标签提取' }),
  };
}

function buildPreflightPrompt(history, stats) {
  const transcript = history
    .slice(-40)
    .map((m) => `${m.role === 'user' ? '用户' : '煤球'}：${m.content}`)
    .join('\n');

  return (
    '你是嘿煤球产品的对话质量评估员。判断以下用户与「小煤球」的聊天，是否已足够深入、可用于「周五专场」的性格与择偶标签提取。\n' +
    '只输出 JSON，不要 markdown。\n\n' +
    '字段：\n' +
    '- eligible: boolean 是否达到提取标准\n' +
    '- depthScore: number 0-100 对话深度（须真实信息，非寒暄）\n' +
    '- topicsCovered: string[] 已覆盖主题，从 lifestyle/social/relationship/partner/values 中选\n' +
    '- gaps: string[] 仍缺失的信息（1-3 条）\n' +
    '- reason: string 一句话说明\n\n' +
    `启发式统计：用户 ${stats.userTurns} 轮 / ${stats.userChars} 字，主题 ${stats.topicsCovered.length}/5\n\n` +
    '聊天记录：\n' +
    transcript
  );
}

function parsePreflightJson(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch (e) {
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) return null;
    try {
      return JSON.parse(m[0]);
    } catch (e2) {
      return null;
    }
  }
}

function evaluatePreflight(data, stats) {
  if (!data || typeof data !== 'object') {
    return { pass: false, reason: 'preflight_parse_failed' };
  }
  const depthScore = Number(data.depthScore);
  const topics = Array.isArray(data.topicsCovered) ? data.topicsCovered : [];
  if (data.eligible !== true) {
    return {
      pass: false,
      reason: 'preflight_not_eligible',
      depthScore: Number.isNaN(depthScore) ? 0 : depthScore,
      gaps: data.gaps || [],
      llmReason: data.reason || '',
    };
  }
  if (Number.isNaN(depthScore) || depthScore < MIN_LLM_DEPTH_SCORE) {
    return {
      pass: false,
      reason: 'preflight_low_depth',
      depthScore: Number.isNaN(depthScore) ? 0 : depthScore,
      gaps: data.gaps || [],
    };
  }
  if (topics.length < MIN_TOPIC_COVERAGE) {
    return {
      pass: false,
      reason: 'preflight_insufficient_topics',
      depthScore,
      gaps: data.gaps || stats.topicsMissing.map((id) => stats.topicLabels[id]),
    };
  }
  return { pass: true, depthScore, topics, gaps: data.gaps || [] };
}

async function loadMemberChatHistory(memberId, limit = 300) {
  const rows = await db.listCoalChatMessages({ memberId, limit });
  return messagesToHistory(rows);
}

async function assessMemberEligibility(memberId) {
  const member = await db.findMemberById(memberId);
  if (!member) return { error: '会员不存在' };

  const history = await loadMemberChatHistory(memberId);
  const stats = analyzeConversation(history);
  stats.topicLabels = Object.fromEntries(TOPIC_DEFS.map((t) => [t.id, t.label]));
  const check = checkHeuristicEligibility(stats, member.meta || {});

  return {
    ok: true,
    memberId,
    eligible: check.eligible,
    reason: check.reason,
    progress: check.progress,
    stats,
    messageCount: history.length,
  };
}

module.exports = {
  MIN_USER_TURNS,
  MIN_USER_CHARS,
  MIN_TOPIC_COVERAGE,
  MIN_LLM_DEPTH_SCORE,
  MIN_TOTAL_TAGS,
  TOPIC_DEFS,
  normalizeRole,
  messagesToHistory,
  analyzeConversation,
  buildProgress,
  checkHeuristicEligibility,
  buildPreflightPrompt,
  parsePreflightJson,
  evaluatePreflight,
  loadMemberChatHistory,
  assessMemberEligibility,
};
