/**
 * 小程序「提个建议」— 仅入库供后台查看
 */
const db = require('./db');

async function submit(opts) {
  const suggestion = String(opts?.suggestion || '').trim();
  if (!suggestion) return { error: 'Suggestion is required' };

  let memberId = opts?.memberId ? String(opts.memberId).trim() : null;
  const phone = opts?.phone ? String(opts.phone).trim() : '';

  if (!memberId && phone) {
    const member = await db.findMemberByPhone(phone);
    if (member) memberId = member.memberId;
  }

  const row = await db.insertAppSuggestion({
    memberId,
    phone,
    content: suggestion,
    aiResponse: '',
    status: 'new',
  });

  return { ok: true, id: row?.id };
}

async function listForAdmin(opts = {}) {
  return db.listAppSuggestions(opts);
}

async function getMemberCoalProfile(memberId) {
  const member = await db.findMemberById(memberId);
  if (!member) return { error: '会员不存在' };

  const meta = member.meta || {};
  const [insights, suggestionsResult] = await Promise.all([
    db.listMemberChatInsights(memberId, 20),
    db.listAppSuggestions({ memberId, limit: 20 }),
  ]);

  return {
    ok: true,
    memberId,
    coalChatTags: meta.coalChatTags || [],
    coalChatSummary: meta.coalChatSummary || '',
    coalChatInsightsAt: meta.coalChatInsightsAt || null,
    coalChatMoodSentiment: meta.coalChatMoodSentiment,
    insights,
    suggestions: suggestionsResult.items || [],
  };
}

module.exports = {
  submit,
  listForAdmin,
  getMemberCoalProfile,
};
