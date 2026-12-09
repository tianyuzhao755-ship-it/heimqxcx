/**
 * 周五专场 · 个人合拍理由（智谱）
 * 参考问卷契合点 / 同频亮点 / 个人标签，改写为各自一句短描述。
 */

const aiService = require('../ai-service');
const matchAiRuntime = require('../match-ai-runtime');

const SCENE = 'tuesday-fit-reason';

const SYSTEM_PROMPT = `你是「嘿！煤球」周五专场文案助手。根据「参考契合点」和 A/B 个人摘要，各写 1 句合拍理由。

输出严格 JSON：{"reasonsA":["..."],"reasonsB":["..."]}

硬性要求：
1. 每人仅 1 条，8～16 个汉字。
2. 优先把参考契合点改写成该人的个人侧短句（如冷静复盘、留白不粘、规划清晰）；标签只作补充。
3. A、B 必须不同；禁止复述分数/比例/门槛；禁止以「好相处」结尾。
4. 禁止：对方、TA、你们、二人、双方、彼此、两人、他、她、姓名、套话。`;

const FORBIDDEN_RE = /对方|TA\b|Ta\b|你们|二人|双方|彼此|两人|俩人|配对|牵手|适配度|值得认真了解|综合条件不错/;
const SCORE_NOISE_RE = /\d+\s*\/\s*\d+|小计|硬性|同频测评|偏好\s*\d|心情\s*\d|门槛|综合\s*\d|AI\s*契合|\d+\s*分|百分比|%/;
const STEM_NOISE_RE = /靠近方式|煤球底线|价值坐标|生活规划|关于|你更认同|社交结束之后|我经常会|我做事情|周末休息|和亲近的人/;

function isEnabled() {
  const raw = process.env.TUESDAY_FIT_REASON_LLM_ENABLED;
  if (raw === 'false' || raw === '0') return false;
  return matchAiRuntime.isMatchAiConfigured();
}

function boundedString(s, max) {
  return String(s || '').trim().slice(0, max);
}

function stripForbidden(text) {
  let s = String(text || '');
  s = s
    .replace(/双方都选择「([^」]+)」/g, '倾向$1')
    .replace(/双方均选择相同程度/g, '节奏相近取向')
    .replace(/选择相近（([^）]+)）/g, '倾向$1')
    .replace(/对方|TA|Ta|你们|二人|双方|彼此|两人|俩人|配对|牵手对象/g, '')
    .replace(/[他她]/g, '')
    .replace(SCORE_NOISE_RE, '')
    .replace(/\s{2,}/g, '')
    .replace(/[：:]{2,}/g, '：')
    .replace(/^[\s·、，,。；;：:]+|[\s·、，,。；;：:]+$/g, '');
  return s.trim();
}

function sanitizeLine(text, maxLen = 16) {
  let line = stripForbidden(text);
  // 丢掉题干残留
  if (STEM_NOISE_RE.test(line) || /·/.test(line)) return null;
  line = boundedString(line, maxLen);
  if (line.length < 6 || line.length > maxLen) return null;
  if (FORBIDDEN_RE.test(line)) return null;
  if (SCORE_NOISE_RE.test(line)) return null;
  if (/好相处$/.test(line)) return null;
  return line;
}

function sanitizeList(list, names, maxItems = 1) {
  const out = [];
  const seen = new Set();
  for (const raw of Array.isArray(list) ? list : []) {
    let line = sanitizeLine(raw, 16);
    if (!line) continue;
    for (const n of names) {
      if (n && line.includes(n)) {
        line = null;
        break;
      }
    }
    if (!line || seen.has(line)) continue;
    seen.add(line);
    out.push(line);
    if (out.length >= maxItems) break;
  }
  return out;
}

function memberSummary(member) {
  const p = member?.profile || {};
  const v = member?.values || {};
  const m = member?.match || {};
  const tags = Array.isArray(v.personalityTags) ? v.personalityTags.slice(0, 3) : [];
  const typeName = member?.assessment?.meiqiuType?.name || v.meiqiuType?.name || '';
  return {
    gender: p.gender || '',
    tags,
    type: typeName,
    hobbies: boundedString(v.hobbies, 20),
    sleep: boundedString(p.sleepSchedule, 10),
    seeking: boundedString(m.seekingType, 8),
    marriagePlan: boundedString(m.marriagePlan, 10),
    personality: boundedString(v.personalityDesc, 24),
    sincerity: boundedString(v.sincerityStyle, 16),
    pace: boundedString(v.communicationPace, 16),
    ideal: boundedString(v.idealRelationship, 24),
  };
}

function extractSoftHighlights(ruleReasons) {
  const soft = [];
  for (const raw of Array.isArray(ruleReasons) ? ruleReasons : []) {
    const t = String(raw || '').trim();
    if (!t || SCORE_NOISE_RE.test(t)) continue;
    if (/→|偏好：|小计|双向 TOP/.test(t)) continue;

    if (t.startsWith('同频亮点：')) {
      const body = t.slice('同频亮点：'.length);
      for (const part of body.split(/[；;]/)) {
        const p = part.trim();
        if (!p || SCORE_NOISE_RE.test(p) || /同频等级/.test(p)) continue;
        if (/生活规划|价值坐标|情绪共鸣|同魂|同型|靠近|相处/.test(p)) {
          soft.push(boundedString(p.replace(/^煤球速配：/, ''), 36));
        }
      }
      continue;
    }

    if (/煤球速配|生活规划|价值坐标|情绪|同魂|同型/.test(t) && !SCORE_NOISE_RE.test(t)) {
      soft.push(boundedString(t.replace(/^煤球速配：/, ''), 36));
    }
  }
  return soft.slice(0, 4);
}

function quizHints(memberA, memberB) {
  try {
    const dateDrop = require('../date-drop-match');
    if (typeof dateDrop.buildCompatibilityReasons !== 'function') return [];
    return (dateDrop.buildCompatibilityReasons(memberA, memberB, 3) || [])
      .map((r) => {
        const raw = String(r || '');
        const opt = raw.match(/「([^」]+)」/);
        if (opt) return boundedString(opt[1], 28);
        if (/相同程度/.test(raw)) {
          const mod = raw.split('·')[0]?.trim() || '节奏';
          return boundedString(`${mod}同向`, 16);
        }
        return '';
      })
      .filter(Boolean)
      .slice(0, 3);
  } catch {
    return [];
  }
}

function collectReferenceHints(memberA, memberB, pairMeta = {}) {
  const quiz = quizHints(memberA, memberB);
  const soft = extractSoftHighlights(pairMeta.reasons);
  const merged = [];
  for (const h of [...quiz, ...soft]) {
    if (h && !merged.includes(h) && !SCORE_NOISE_RE.test(h)) merged.push(h);
    if (merged.length >= 5) break;
  }
  return merged;
}

function fallbackLine(summary, hints, salt = 0) {
  for (let i = 0; i < hints.length; i += 1) {
    const idx = (i + salt) % hints.length;
    const h = String(hints[idx] || '');
    let candidate = h;
    if (/冷静|复盘|情绪过去/.test(h)) candidate = salt % 2 ? '冷静后再复盘' : '情绪过后再沟通';
    else if (/报备|空间|不必事事/.test(h)) candidate = salt % 2 ? '留白空间不粘人' : '边界清晰不粘人';
    else if (/承诺|守信|忘|提醒后/.test(h)) candidate = salt % 2 ? '承诺弹性可补位' : '守信但不较真';
    else if (/生活规划/.test(h)) candidate = '生活规划清晰';
    else if (/价值坐标/.test(h)) candidate = '价值坐标稳定';
    else if (/同向|相同/.test(h)) candidate = salt % 2 ? '节奏同向不拧巴' : '相处取向一致';
    else if (h.length >= 6 && h.length <= 16 && !STEM_NOISE_RE.test(h)) candidate = h;
    else continue;
    const cleaned = sanitizeLine(candidate, 16);
    if (cleaned) return cleaned;
  }
  if (summary.tags?.length) {
    const t0 = summary.tags[0];
    const t1 = summary.tags[1] || summary.tags[0];
    const variants = [`${t0}且${t1}`, `${t0}节奏鲜明`, `偏${t0}不拖沓`];
    const line = sanitizeLine(variants[salt % variants.length], 16);
    if (line) return line;
  }
  if (summary.seeking) {
    const line = sanitizeLine(`目标清晰偏${summary.seeking}`, 16);
    if (line) return line;
  }
  return salt % 2 === 0 ? '节奏稳健不慌' : '表达直接不绕弯';
}

function buildFallbackPair(memberA, memberB, pairMeta = {}) {
  const hints = collectReferenceHints(memberA, memberB, pairMeta);
  const a = memberSummary(memberA);
  const b = memberSummary(memberB);
  let reasonsA = [fallbackLine(a, hints, 0)];
  let reasonsB = [fallbackLine(b, hints, 1)];
  if (reasonsA[0] === reasonsB[0]) {
    reasonsB = [fallbackLine(b, hints, 2)];
    if (reasonsA[0] === reasonsB[0]) reasonsB = ['慢热细腻好沉淀'];
  }
  return {
    reasonsA,
    reasonsB,
    provider: 'fallback',
    model: 'local-rules',
  };
}

function extractReasonLists(json) {
  if (!json || typeof json !== 'object') return { a: [], b: [] };
  const a = json.reasonsA || json.reasons_a || json.A || json.a;
  const b = json.reasonsB || json.reasons_b || json.B || json.b;
  const asList = (v) => {
    if (Array.isArray(v)) return v;
    if (typeof v === 'string' && v.trim()) return [v.trim()];
    return [];
  };
  return { a: asList(a), b: asList(b) };
}

/**
 * @returns {Promise<{ reasonsA: string[], reasonsB: string[], provider: string, model: string }>}
 */
async function generatePairFitReasons(memberA, memberB, pairMeta = {}) {
  const fallback = buildFallbackPair(memberA, memberB, pairMeta);
  if (!memberA?.memberId || !memberB?.memberId) return fallback;
  if (!isEnabled()) return fallback;

  const hints = collectReferenceHints(memberA, memberB, pairMeta);
  const payload = {
    ref_hints: hints,
    A: memberSummary(memberA),
    B: memberSummary(memberB),
  };
  const nameA = String(memberA?.profile?.name || '').trim();
  const nameB = String(memberB?.profile?.name || '').trim();

  let result;
  try {
    result = await aiService.chatJson({
      scene: SCENE,
      system: SYSTEM_PROMPT,
      user: `请改写为个人特质短句：禁止分数，禁止抄题干/模块名，只写结论。\n${JSON.stringify(payload)}`,
      temperature: 0.35,
      maxTokens: 120,
      metadata: {
        memberAId: memberA.memberId,
        memberBId: memberB.memberId,
        weekKey: pairMeta.weekKey || '',
      },
    });
  } catch (err) {
    console.warn('[tuesday-fit-reason-llm] call failed:', err.message);
    return fallback;
  }

  if (!result?.ok) {
    console.warn('[tuesday-fit-reason-llm] not ok:', result?.error?.message || result?.code);
    return fallback;
  }

  const lists = extractReasonLists(result.data?.json);
  let reasonsA = sanitizeList(lists.a, [nameA, nameB], 1);
  let reasonsB = sanitizeList(lists.b, [nameA, nameB], 1);

  if (!reasonsA.length) reasonsA = fallback.reasonsA;
  if (!reasonsB.length) reasonsB = fallback.reasonsB;
  if (reasonsA[0] && reasonsB[0] && reasonsA[0] === reasonsB[0]) {
    reasonsB = fallback.reasonsB;
  }

  return {
    reasonsA,
    reasonsB,
    provider: result.meta?.provider || matchAiRuntime.getMatchAiProvider(),
    model: result.meta?.model || matchAiRuntime.buildZhipuMatchConfig().model,
  };
}

function normalizeStored(raw) {
  if (!raw) return { reasonsA: [], reasonsB: [], status: 'empty' };
  let obj = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch {
      return { reasonsA: [], reasonsB: [], status: 'empty' };
    }
  }
  const reasonsA = Array.isArray(obj.reasonsA)
    ? obj.reasonsA.map((s) => sanitizeLine(s, 16) || null).filter(Boolean)
    : [];
  const reasonsB = Array.isArray(obj.reasonsB)
    ? obj.reasonsB.map((s) => sanitizeLine(s, 16) || null).filter(Boolean)
    : [];
  return {
    reasonsA: reasonsA.slice(0, 1),
    reasonsB: reasonsB.slice(0, 1),
    status: obj.status || (reasonsA.length || reasonsB.length ? 'ready' : 'empty'),
    provider: obj.provider || '',
    model: obj.model || '',
    generatedAt: obj.generatedAt || null,
    error: obj.error || '',
  };
}

module.exports = {
  SCENE,
  isEnabled,
  generatePairFitReasons,
  buildFallbackPair,
  normalizeStored,
  sanitizeList,
  FORBIDDEN_RE,
};
