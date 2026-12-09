/**
 * 煤球派对「合拍理由」结构化读写
 * - all: 后台「查看 N 条」完整列表
 * - forA / forB: 按 member_a_id / member_b_id 各自的合拍理由（小程序只展示自己的）
 */

function asStringList(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.map((r) => String(r || '').trim()).filter(Boolean);
}

function parseReasonsPayload(raw) {
  let value = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value || '[]');
    } catch {
      return { all: [], forA: [], forB: [] };
    }
  }
  if (Array.isArray(value)) {
    return { all: asStringList(value), forA: [], forB: [] };
  }
  if (value && typeof value === 'object') {
    return {
      all: asStringList(value.all || value.lines || value.shared),
      forA: asStringList(value.forA || value.reasonsForA),
      forB: asStringList(value.forB || value.reasonsForB),
      forMember: value.forMember && typeof value.forMember === 'object' ? value.forMember : null,
    };
  }
  return { all: [], forA: [], forB: [] };
}

function packReasonsForStorage(pair) {
  const all = asStringList(pair?.reasons);
  const forA = asStringList(pair?.reasonsForA);
  const forB = asStringList(pair?.reasonsForB);
  return {
    all,
    forA: forA.length ? forA : all.slice(0, 3),
    forB: forB.length ? forB : all.slice(0, 3),
  };
}

function deriveSideReasonsFromAll(all, memberName) {
  const name = String(memberName || '').trim();
  const lines = asStringList(all);
  if (!lines.length) return [];
  const out = [];
  if (name) {
    const pref = lines
      .filter((r) => r.startsWith(`${name}偏好：`) || r.startsWith(`${name}偏好:`))
      .map((r) => r.replace(/^[^：:]*[：:]/, '').trim())
      .filter(Boolean);
    out.push(...pref.slice(0, 2));

    // 旧格式：「郭杰→周五女丁：硬性 29/35 · 同频测评 35/35 · …」
    const arrow = lines.find((r) => r.startsWith(`${name}→`) || r.startsWith(`${name}->`));
    if (arrow) {
      const body = arrow.replace(/^[^：:]*[：:]/, '').trim();
      const assess = body.match(/同频测评\s*(\d+)\s*\/\s*\d+/);
      const hard = body.match(/硬性\s*(\d+)\s*\/\s*\d+/);
      if (assess) out.push(`同频测评契合 ${assess[1]} 分`);
      if (hard) out.push(`硬性条件匹配 ${hard[1]} 分`);
      if (!assess && !hard && body) out.push(body.slice(0, 36));
    }
  }
  const highlight = lines.find((r) => r.startsWith('同频亮点：') || r.startsWith('同频亮点:'));
  if (highlight) {
    const parts = highlight.replace(/^同频亮点[：:]/, '').split(/[；;]/).map((s) => s.trim()).filter(Boolean);
    out.push(...parts.slice(0, 2));
  }
  const meiqiu = lines.find((r) => r.includes('煤球速配') || r.includes('煤球类型'));
  if (meiqiu) {
    const short = meiqiu.replace(/^[^：:]*[：:]/, '').trim() || meiqiu;
    out.push(short.slice(0, 40));
  }
  const uniq = [...new Set(out.map((s) => String(s || '').trim()).filter(Boolean))];
  if (uniq.length) return uniq.slice(0, 3);
  return lines
    .filter((r) => !r.includes('→') && !/综合|门槛|TOP1|补缺/.test(r))
    .slice(0, 2);
}

/** 取会员自己在该配对中的合拍理由 */
function reasonsForMember(raw, memberId, memberAId, memberBId, memberName) {
  const pack = parseReasonsPayload(raw);
  const id = String(memberId || '');
  if (pack.forMember && Array.isArray(pack.forMember[id])) {
    const list = asStringList(pack.forMember[id]);
    if (list.length) return list;
  }
  if (id && id === String(memberAId || '') && pack.forA.length) return pack.forA;
  if (id && id === String(memberBId || '') && pack.forB.length) return pack.forB;

  // 旧数据（仅 all 数组）：尽量按姓名偏好行拆出「自己的」短理由
  const derived = deriveSideReasonsFromAll(pack.all, memberName);
  return derived.length ? derived : pack.all.slice(0, 3);
}

function formatMeetNoLabel(rank) {
  const n = Number(rank);
  if (!Number.isFinite(n) || n < 1) return '';
  return `#${String(Math.floor(n)).padStart(2, '0')}`;
}

module.exports = {
  parseReasonsPayload,
  packReasonsForStorage,
  reasonsForMember,
  formatMeetNoLabel,
  asStringList,
};
