/** 心动互选 · 年轻人气质标签（快选 + 模糊推荐） */
const HEARTPICK_TAGS = [
  { id: 'slow', label: '慢热型', emoji: '🌙' },
  { id: 'outgoing', label: '社牛', emoji: '⚡' },
  { id: 'homebody', label: '宅系', emoji: '🏠' },
  { id: 'sporty', label: '运动派', emoji: '🏃' },
  { id: 'foodie', label: '吃货', emoji: '🍜' },
  { id: 'travel', label: '爱旅行', emoji: '✈️' },
  { id: 'pet', label: '猫狗党', emoji: '🐱' },
  { id: 'music', label: '音乐现场', emoji: '🎧' },
  { id: 'photo', label: '拍照好看', emoji: '📷' },
  { id: 'career', label: '搞事业', emoji: '💼' },
  { id: 'romantic', label: '浪漫脑', emoji: '💫' },
  { id: 'direct', label: '直球选手', emoji: '🎯' },
  { id: 'chill', label: '佛系', emoji: '🍃' },
  { id: 'funny', label: '搞笑担当', emoji: '😂' },
  { id: 'art', label: '文艺青年', emoji: '🎨' },
  { id: 'game', label: '游戏搭子', emoji: '🎮' },
];

const TAG_ID_SET = new Set(HEARTPICK_TAGS.map((t) => t.id));

function sanitizeVibeTags(tags) {
  if (!Array.isArray(tags)) return [];
  return [...new Set(
    tags.map((t) => String(t).trim()).filter((id) => TAG_ID_SET.has(id))
  )].slice(0, 6);
}

function scoreTagOverlap(a, b) {
  const sa = new Set(sanitizeVibeTags(a));
  const sb = new Set(sanitizeVibeTags(b));
  if (!sa.size || !sb.size) return 0;
  let hit = 0;
  sa.forEach((id) => { if (sb.has(id)) hit += 1; });
  const union = new Set([...sa, ...sb]).size;
  return Math.round((hit / union) * 100);
}

function labelsForTags(ids) {
  const map = Object.fromEntries(HEARTPICK_TAGS.map((t) => [t.id, t]));
  return sanitizeVibeTags(ids).map((id) => {
    const t = map[id];
    return t ? `${t.emoji} ${t.label}` : id;
  });
}

function pickRandomN(arr, n) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, Math.max(0, n));
}

function blurDisplayName(name, gender) {
  const raw = String(name || '').trim();
  if (!raw || raw.includes('现场') || raw.includes('会员') || raw.includes('#')) {
    return gender === '女' ? '神秘女生' : '神秘男生';
  }
  if (raw.length <= 1) return raw + '*';
  return raw.slice(0, 1) + '**';
}

function blurCity(city) {
  const c = String(city || '').trim();
  if (!c) return '';
  if (c.length <= 1) return '*';
  return c.slice(0, 1) + '*';
}

function toBlurredItem(item) {
  return {
    ...item,
    displayName: blurDisplayName(item.displayName, item.gender),
    city: blurCity(item.city),
    avatarEmoji: item.gender === '女' ? '👩' : '👨',
    blurred: true,
  };
}

function buildRecommendations({ mySub, eventSubs, members, config, limit = 8, randomPick = false, blurAll = false }) {
  const myTags = sanitizeVibeTags(mySub.vibeTags);
  const myGender = mySub.gender;
  const results = [];
  // 会员按 id 建索引，避免每条提交都对全量会员做一次 find（O(提交数×会员数)）
  const memberById = new Map((members || []).map((m) => [m.memberId, m]));
  const eventNumbers = new Set(eventSubs.map((s) => s.from));

  for (const s of eventSubs) {
    if (s.from === mySub.from) continue;
    if (s.gender === myGender) continue;
    const tags = sanitizeVibeTags(s.vibeTags);
    const memberTags = s.memberId
      ? sanitizeVibeTags(
          memberById.get(s.memberId)?.values?.personalityTags?.map((x) => {
            const hit = HEARTPICK_TAGS.find((t) => t.label === x || t.id === x);
            return hit?.id;
          }).filter(Boolean)
        )
      : [];
    const mergedTags = [...new Set([...tags, ...memberTags])];
    const score = scoreTagOverlap(myTags, mergedTags);
    if (score < 12 && myTags.length) continue;
    results.push({
      source: 'event',
      score: myTags.length ? score : 20,
      number: s.from,
      gender: s.gender,
      displayName: s.memberLink?.name || `现场 #${s.from}`,
      tags: mergedTags.length ? mergedTags : tags,
      tagLabels: labelsForTags(mergedTags.length ? mergedTags : tags),
      hasProfile: !!(s.memberLink?.wechat || s.memberLink?.name),
      blur: !s.memberLink?.name,
    });
  }

  for (const m of members) {
    const g = m.profile?.gender;
    if (!g || g === myGender) continue;
    const bound = m.meta?.eventBinding;
    if (bound?.eventId && eventNumbers.has(bound.number)) continue;
    const memberTagIds = sanitizeVibeTags(
      (m.values?.personalityTags || []).map((x) => {
        const hit = HEARTPICK_TAGS.find((t) => t.label === x || t.id === x);
        return hit?.id;
      }).filter(Boolean)
    );
    const score = scoreTagOverlap(myTags, memberTagIds);
    if (score < 15 && myTags.length) continue;
    results.push({
      source: 'member',
      score: myTags.length ? score : 15,
      memberId: m.memberId,
      gender: g,
      displayName: m.profile?.name || '煤球会员',
      tags: memberTagIds,
      tagLabels: labelsForTags(memberTagIds),
      hasProfile: true,
      blur: false,
      city: m.profile?.city || '',
    });
  }

  results.sort((a, b) => b.score - a.score);
  const seen = new Set();
  const pool = [];
  for (const r of results) {
    const key = r.source === 'event' ? `e-${r.number}` : `m-${r.memberId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    pool.push(r);
  }
  let items = randomPick ? pickRandomN(pool, limit) : pool.slice(0, limit);
  if (blurAll) items = items.map(toBlurredItem);
  return { myTags, items };
}

module.exports = {
  HEARTPICK_TAGS,
  sanitizeVibeTags,
  scoreTagOverlap,
  labelsForTags,
  buildRecommendations,
  pickRandomN,
  toBlurredItem,
  blurDisplayName,
  blurCity,
};
