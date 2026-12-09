/**
 * 会员煤球互动时间轴 — 聊天 / 运势 / 反馈 / 标签提取，按日期分组
 */
const db = require('./db');
const coalChatInsights = require('./coal-chat-insights');

function dateKey(iso) {
  if (!iso) return '未知日期';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '未知日期';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
}

function suggestionItems(result) {
  if (Array.isArray(result)) return result;
  return (result && result.items) || [];
}

async function getMemberTimeline(memberId) {
  const member = await db.findMemberById(memberId);
  if (!member) return { error: '会员不存在' };

  const meta = member.meta || {};
  const [messages, fortunes, suggestionsResult, insights] = await Promise.all([
    db.listCoalChatMessages({ memberId, limit: 200 }),
    db.listMemberFortuneLogs({ memberId, limit: 50 }),
    db.listAppSuggestions({ memberId, limit: 50 }),
    db.listMemberChatInsights(memberId, 30),
  ]);
  const suggestions = suggestionItems(suggestionsResult);

  const items = [];

  (messages || []).forEach((m) => {
    items.push({
      type: 'chat',
      id: `chat-${m.id}`,
      role: m.role,
      content: m.content,
      createdAt: m.createdAt,
      timeLabel: formatTime(m.createdAt),
      dateKey: dateKey(m.createdAt),
    });
  });

  (fortunes || []).forEach((f) => {
    items.push({
      type: 'fortune',
      id: `fortune-${f.id}`,
      mood: f.mood,
      title: f.title,
      luckRate: f.luckRate,
      description: f.description,
      suggestion: f.suggestion,
      createdAt: f.createdAt,
      timeLabel: formatTime(f.createdAt),
      dateKey: dateKey(f.createdAt),
    });
  });

  (suggestions || []).forEach((s) => {
    items.push({
      type: 'feedback',
      id: `feedback-${s.id}`,
      content: s.content,
      status: s.status,
      createdAt: s.createdAt,
      timeLabel: formatTime(s.createdAt),
      dateKey: dateKey(s.createdAt),
    });
  });

  (insights || []).forEach((row) => {
    items.push({
      type: 'insight',
      id: `insight-${row.id}`,
      summary: row.summary,
      tags: row.tags || [],
      moodThemes: row.moodThemes || [],
      partnerHints: row.partnerHints || [],
      socialPrefs: row.socialPrefs || [],
      rawExcerpt: row.rawExcerpt || '',
      createdAt: row.createdAt,
      timeLabel: formatTime(row.createdAt),
      dateKey: dateKey(row.createdAt),
    });
  });

  items.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  const groupsMap = new Map();
  items.forEach((item) => {
    const key = item.dateKey;
    if (!groupsMap.has(key)) {
      groupsMap.set(key, { date: key, items: [] });
    }
    groupsMap.get(key).items.push(item);
  });

  const groups = Array.from(groupsMap.values());
  groups.forEach((g) => {
    g.items.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  });

  const eligibility = await coalChatInsights.assessMemberEligibility(memberId);

  return {
    ok: true,
    memberId,
    coalChatTags: meta.coalChatTags || [],
    coalPartnerHints: meta.coalPartnerHints || [],
    coalSocialPrefs: meta.coalSocialPrefs || [],
    coalMoodThemes: meta.coalMoodThemes || [],
    coalChatInsightsAt: meta.coalChatInsightsAt || null,
    coalChatMoodSentiment: meta.coalChatMoodSentiment,
    coalChatExtractDepthScore: meta.coalChatExtractDepthScore,
    extractProgress: eligibility.progress || null,
    extractEligible: !!eligibility.eligible,
    groups,
    stats: {
      chatMessages: messages.length,
      fortunes: fortunes.length,
      feedback: suggestions.length,
      insights: insights.length,
    },
  };
}

module.exports = {
  getMemberTimeline,
};
