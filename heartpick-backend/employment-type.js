/**
 * 单位性质（profile.industry）与择偶 occupationPref 共用枚举与匹配规则
 */

const EMPLOYMENT_TYPE_OPTIONS = [
  '私企',
  '国企',
  '编制',
  '体制内',
  '体制外',
  '外企',
  '自主创业',
  '其他',
];

const EMPLOYMENT_TYPE_ALIASES = {
  私企: ['私企', '民营', '民营企业', '私营企业', '民企', '私人企业', '股份制'],
  国企: ['国企', '国有企业', '央企', '国营', '国有', '央企国企'],
  编制: ['编制', '公务员', '事业单位', '事业编', '在编', '铁饭碗', '公职'],
  体制内: ['体制内', '机关', '政府机关', '机关单位', '公职单位', '稳定工作'],
  体制外: ['体制外', '非体制内', '市场化', '民间'],
  外企: ['外企', '外资', '外商', '跨国公司', '合资'],
  自主创业: ['自主创业', '创业', '自由职业', '个体', '个体户', '自主经营', '经商'],
  其他: ['其他', '不便透露', '未知'],
};

/** 偏好为 umbrella 项时，可匹配的具体单位性质 */
const EMPLOYMENT_PREF_EXPAND = {
  体制内: ['体制内', '国企', '编制'],
  体制外: ['体制外', '私企', '外企', '自主创业'],
};

function normalizeText(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/[\s\u3000]+/g, '')
    .replace(/[～~—\-_/|，,、；;。.!！?？'"“”‘’（）()【】\[\]]/g, '')
    .trim();
}

function normalizeEmploymentType(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (EMPLOYMENT_TYPE_OPTIONS.includes(s)) return s;
  const n = normalizeText(s);
  if (!n) return '';
  for (const canon of EMPLOYMENT_TYPE_OPTIONS) {
    if (normalizeText(canon) === n) return canon;
  }
  for (const [canon, aliases] of Object.entries(EMPLOYMENT_TYPE_ALIASES)) {
    for (const alias of aliases) {
      const na = normalizeText(alias);
      if (n === na || n.includes(na) || na.includes(n)) return canon;
    }
  }
  return '';
}

function parseOccupationPrefList(val) {
  if (Array.isArray(val)) {
    const out = [];
    for (const item of val) {
      const canon = normalizeEmploymentType(item);
      if (canon && !out.includes(canon)) out.push(canon);
      if (out.length >= 32) break;
    }
    return out;
  }
  const raw = String(val || '').trim();
  if (!raw || raw === '不限') return [];
  const parts = raw.split(/[,，、\/\s]+/);
  const out = [];
  for (const part of parts) {
    const canon = normalizeEmploymentType(part);
    if (canon && !out.includes(canon)) out.push(canon);
    if (out.length >= 32) break;
  }
  return out;
}

function occupationPrefListMatch(prefList, candidateRaw) {
  const prefs = Array.isArray(prefList) ? prefList : parseOccupationPrefList(prefList);
  if (!prefs.length) return { matched: null, confidence: 0, method: 'empty-pref' };

  let bestMiss = null;
  for (const pref of prefs) {
    const hit = employmentTypesMatch(pref, candidateRaw);
    if (hit.matched === true) {
      return {
        matched: true,
        confidence: hit.confidence,
        method: hit.method,
        evidence: hit.evidence,
        matchedPref: pref,
      };
    }
    if (hit.matched === false && (!bestMiss || hit.confidence > bestMiss.confidence)) {
      bestMiss = {
        matched: false,
        confidence: hit.confidence,
        method: hit.method,
        evidence: hit.evidence,
      };
    }
  }
  return bestMiss || { matched: null, confidence: 0, method: 'no-match' };
}

function formatOccupationPrefList(val) {
  return parseOccupationPrefList(val).join('、');
}

function employmentTypesMatch(prefRaw, candidateRaw) {
  const prefRawStr = String(prefRaw || '').trim();
  if (prefRawStr === '不限') return { matched: null, confidence: 0, method: 'unlimited-pref' };
  const pref = normalizeEmploymentType(prefRaw);
  const candidate = normalizeEmploymentType(candidateRaw);
  if (!pref) return { matched: null, confidence: 0, method: 'empty-pref' };
  if (!candidate) return { matched: null, confidence: 0, method: 'unknown-candidate' };

  if (pref === candidate) {
    return { matched: true, confidence: 96, method: 'exact', evidence: candidate };
  }

  const expand = EMPLOYMENT_PREF_EXPAND[pref];
  if (expand?.includes(candidate)) {
    return { matched: true, confidence: 90, method: 'umbrella', evidence: candidate };
  }

  return { matched: false, confidence: 88, method: 'mismatch', evidence: candidate };
}

function buildSelectOptionsHtml(selected = '', emptyLabel = '请选择') {
  const opts = [`<option value="">${emptyLabel}</option>`];
  for (const item of EMPLOYMENT_TYPE_OPTIONS) {
    const sel = item === selected ? ' selected' : '';
    opts.push(`<option${sel}>${item}</option>`);
  }
  return opts.join('');
}

module.exports = {
  EMPLOYMENT_TYPE_OPTIONS,
  EMPLOYMENT_TYPE_ALIASES,
  EMPLOYMENT_PREF_EXPAND,
  normalizeEmploymentType,
  parseOccupationPrefList,
  occupationPrefListMatch,
  formatOccupationPrefList,
  employmentTypesMatch,
  buildSelectOptionsHtml,
};
