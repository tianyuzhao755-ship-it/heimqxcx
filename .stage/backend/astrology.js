/**
 * 星盘参考（西方回归黄道）
 *
 * 设计原则：
 * - 只用出生日期/时间计算行星黄经，不依赖外部服务；
 * - 没有出生时辰时按 12:00 估算，并明确标注精度；
 * - 没有出生地经纬度时不计算上升/宫位，避免给出伪精确结论；
 * - 星盘只作为红娘参考，不参与主匹配分的硬性排序。
 *
 * 行星位置采用 Schlyter 简化历表，太阳/月亮/内行星在星座层面足够；
 * 不做专业占星的宫位、相位容许度精细校准。
 */

const SIGNS = [
  { name: '白羊', glyph: '♈', element: '火', modality: '基本' },
  { name: '金牛', glyph: '♉', element: '土', modality: '固定' },
  { name: '双子', glyph: '♊', element: '风', modality: '变动' },
  { name: '巨蟹', glyph: '♋', element: '水', modality: '基本' },
  { name: '狮子', glyph: '♌', element: '火', modality: '固定' },
  { name: '处女', glyph: '♍', element: '土', modality: '变动' },
  { name: '天秤', glyph: '♎', element: '风', modality: '基本' },
  { name: '天蝎', glyph: '♏', element: '水', modality: '固定' },
  { name: '射手', glyph: '♐', element: '火', modality: '变动' },
  { name: '摩羯', glyph: '♑', element: '土', modality: '基本' },
  { name: '水瓶', glyph: '♒', element: '风', modality: '固定' },
  { name: '双鱼', glyph: '♓', element: '水', modality: '变动' },
];

const PLANETS = [
  { key: 'sun', label: '太阳', glyph: '☉' },
  { key: 'moon', label: '月亮', glyph: '☽' },
  { key: 'mercury', label: '水星', glyph: '☿' },
  { key: 'venus', label: '金星', glyph: '♀' },
  { key: 'mars', label: '火星', glyph: '♂' },
  { key: 'jupiter', label: '木星', glyph: '♃' },
  { key: 'saturn', label: '土星', glyph: '♄' },
];

const ASPECTS = [
  { type: 'conj', angle: 0, orb: 8, label: '合相', tone: 'intense', value: 0.8 },
  { type: 'sextile', angle: 60, orb: 5, label: '六分相', tone: 'positive', value: 1 },
  { type: 'square', angle: 90, orb: 6, label: '刑相', tone: 'challenge', value: -0.7 },
  { type: 'trine', angle: 120, orb: 7, label: '三分相', tone: 'positive', value: 1 },
  { type: 'opposition', angle: 180, orb: 8, label: '对分相', tone: 'challenge', value: -0.5 },
];

const SYNASTRY_PAIRS = [
  { a: 'sun', b: 'sun', weight: 10, label: '太阳—太阳' },
  { a: 'moon', b: 'moon', weight: 10, label: '月亮—月亮' },
  { a: 'sun', b: 'moon', weight: 8, label: '太阳—月亮' },
  { a: 'moon', b: 'sun', weight: 8, label: '月亮—太阳' },
  { a: 'venus', b: 'mars', weight: 12, label: '金星—火星' },
  { a: 'mars', b: 'venus', weight: 12, label: '火星—金星' },
  { a: 'venus', b: 'venus', weight: 8, label: '金星—金星' },
  { a: 'moon', b: 'venus', weight: 9, label: '月亮—金星' },
  { a: 'venus', b: 'moon', weight: 9, label: '金星—月亮' },
  { a: 'sun', b: 'venus', weight: 7, label: '太阳—金星' },
  { a: 'venus', b: 'sun', weight: 7, label: '金星—太阳' },
  { a: 'moon', b: 'mars', weight: 6, label: '月亮—火星' },
  { a: 'mars', b: 'moon', weight: 6, label: '火星—月亮' },
  { a: 'mercury', b: 'mercury', weight: 6, label: '水星—水星' },
];

const RAD = Math.PI / 180;

function rev(x) {
  const v = x % 360;
  return v < 0 ? v + 360 : v;
}

function sind(x) { return Math.sin(x * RAD); }
function cosd(x) { return Math.cos(x * RAD); }

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, Number.isFinite(n) ? n : min));
}

function round1(n) { return Math.round(n * 10) / 10; }

function dayNumber(year, month, day, utHours) {
  const d = 367 * year
    - Math.floor((7 * (year + Math.floor((month + 9) / 12))) / 4)
    + Math.floor((275 * month) / 9)
    + day
    - 730530;
  return d + (Number(utHours) || 0) / 24;
}

function parseBirthDate(raw) {
  const m = String(raw || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 1900 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return { y, m: mo, d };
}

function parseBirthTime(raw) {
  const m = String(raw || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return { h, min };
}

function elementsFor(key, d) {
  switch (key) {
    case 'sun':
      return { N: 0, i: 0, w: 282.9404 + 4.70935e-5 * d, a: 1, e: 0.016709 - 1.151e-9 * d, M: 356.047 + 0.9856002585 * d };
    case 'moon':
      return { N: 125.1228 - 0.0529538083 * d, i: 5.1454, w: 318.0634 + 0.1643573223 * d, a: 60.2666, e: 0.0549, M: 115.3654 + 13.0649929509 * d };
    case 'mercury':
      return { N: 48.3313 + 3.24587e-5 * d, i: 7.0047 + 5.0e-8 * d, w: 29.1241 + 1.01444e-5 * d, a: 0.387098, e: 0.205635 + 5.59e-10 * d, M: 168.6562 + 4.0923344368 * d };
    case 'venus':
      return { N: 76.6799 + 2.4659e-5 * d, i: 3.3946 + 2.75e-8 * d, w: 54.891 + 1.38374e-5 * d, a: 0.72333, e: 0.006773 - 1.302e-9 * d, M: 48.0052 + 1.6021302244 * d };
    case 'mars':
      return { N: 49.5574 + 2.11081e-5 * d, i: 1.8497 - 1.78e-8 * d, w: 286.5016 + 2.92961e-5 * d, a: 1.523688, e: 0.093405 + 2.516e-9 * d, M: 18.6021 + 0.5240207766 * d };
    case 'jupiter':
      return { N: 100.4542 + 2.76854e-5 * d, i: 1.303 - 1.557e-7 * d, w: 273.8777 + 1.64505e-5 * d, a: 5.20256, e: 0.048498 + 4.469e-9 * d, M: 19.895 + 0.0830853001 * d };
    case 'saturn':
      return { N: 113.6634 + 2.3898e-5 * d, i: 2.4886 - 1.081e-7 * d, w: 339.3939 + 2.97661e-5 * d, a: 9.55475, e: 0.055546 - 9.499e-9 * d, M: 316.967 + 0.0334442282 * d };
    default:
      return null;
  }
}

function solveEccentricAnomaly(M, e) {
  const Mr = rev(M);
  let E = Mr + (e * 180 / Math.PI) * sind(Mr) * (1 + e * cosd(Mr));
  for (let i = 0; i < 8; i += 1) {
    const dE = (E - (e * 180 / Math.PI) * sind(E) - Mr)
      / (1 - e * cosd(E));
    E -= dE;
    if (Math.abs(dE) < 1e-6) break;
  }
  return E;
}

/** 行星地心黄经（度，0=白羊 0°） */
function longitudeFor(key, d) {
  if (key === 'sun' || key === 'moon') {
    const el = elementsFor(key, d);
    const E = solveEccentricAnomaly(el.M, el.e);
    const xv = cosd(E) - el.e;
    const yv = Math.sqrt(1 - el.e * el.e) * sind(E);
    const v = Math.atan2(yv, xv) / RAD;
    const r = Math.sqrt(xv * xv + yv * yv);
    let lon = rev(v + el.w);
    if (key === 'sun') return lon;

    // 月亮主要摄动项（Schlyter）
    const Ls = rev(elementsFor('sun', d).M + elementsFor('sun', d).w);
    const Lm = rev(el.M + el.w + el.N);
    const D = rev(Lm - Ls);
    const F = rev(Lm - el.N);
    const Ms = elementsFor('sun', d).M;
    const Mm = el.M;
    lon += -1.274 * sind(Mm - 2 * D)
      + 0.658 * sind(2 * D)
      - 0.186 * sind(Ms)
      - 0.059 * sind(2 * Mm - 2 * D)
      - 0.057 * sind(Mm - 2 * D + Ms)
      + 0.053 * sind(Mm + 2 * D)
      + 0.046 * sind(2 * D - Ms)
      + 0.041 * sind(Mm - Ms)
      - 0.035 * sind(D)
      - 0.031 * sind(Mm + Ms)
      - 0.015 * sind(2 * F - 2 * D)
      + 0.011 * sind(Mm - 4 * D);
    void r;
    return rev(lon);
  }

  const el = elementsFor(key, d);
  if (!el) return null;
  const E = solveEccentricAnomaly(el.M, el.e);
  const xv = cosd(E) - el.e;
  const yv = Math.sqrt(1 - el.e * el.e) * sind(E);
  const v = Math.atan2(yv, xv) / RAD;
  const r = Math.sqrt(xv * xv + yv * yv);
  const vw = v + el.w;
  const xh = r * (cosd(el.N) * cosd(vw) - sind(el.N) * sind(vw) * cosd(el.i));
  const yh = r * (sind(el.N) * cosd(vw) + cosd(el.N) * sind(vw) * cosd(el.i));

  // 太阳地心坐标（地球日心坐标取反）
  const sunEl = elementsFor('sun', d);
  const sunE = solveEccentricAnomaly(sunEl.M, sunEl.e);
  const sunXv = cosd(sunE) - sunEl.e;
  const sunYv = Math.sqrt(1 - sunEl.e * sunEl.e) * sind(sunE);
  const sunV = Math.atan2(sunYv, sunXv) / RAD;
  const xs = Math.sqrt(sunXv * sunXv + sunYv * sunYv) * cosd(sunV + sunEl.w);
  const ys = Math.sqrt(sunXv * sunXv + sunYv * sunYv) * sind(sunV + sunEl.w);

  const xg = xh + xs;
  const yg = yh + ys;
  return rev(Math.atan2(yg, xg) / RAD);
}

function signOf(longitude) {
  const lon = rev(longitude);
  const idx = Math.min(11, Math.floor(lon / 30));
  let degree = lon - idx * 30;
  if (degree >= 29.95) degree = 29.9;
  return {
    ...SIGNS[idx],
    index: idx,
    degree: round1(degree),
    longitude: round1(lon),
    cusp: degree < 1 || degree > 29,
  };
}

function placementFor(key, lon, d) {
  const meta = PLANETS.find((p) => p.key === key);
  const sign = signOf(lon);
  let retrograde = false;
  if (!['sun', 'moon'].includes(key)) {
    const next = longitudeFor(key, d + 1);
    if (next != null) {
      const diff = ((next - lon + 540) % 360) - 180;
      retrograde = diff < 0;
    }
  }
  return {
    key,
    label: meta?.label || key,
    glyph: meta?.glyph || '',
    sign: sign.name,
    signGlyph: sign.glyph,
    element: sign.element,
    modality: sign.modality,
    degree: sign.degree,
    longitude: sign.longitude,
    cusp: sign.cusp,
    retrograde,
    text: `${sign.name} ${sign.degree.toFixed(1)}°`,
  };
}

function computeChart(profile, name) {
  const parsedDate = parseBirthDate(profile?.birthDate);
  if (!parsedDate) {
    return {
      available: false,
      name: name || '',
      reason: '缺少完整的出生日期（需要年-月-日）',
      birthDate: profile?.birthDate || '',
      birthTime: profile?.birthTime || '',
      birthPlace: profile?.birthPlace || '',
    };
  }
  const parsedTime = parseBirthTime(profile?.birthTime);
  const localHour = parsedTime ? parsedTime.h : 12;
  const localMinute = parsedTime ? parsedTime.min : 0;
  // 中国出生默认按东八区处理；仅影响月亮/行星的日内位置，不影响日期
  const utHours = localHour + localMinute / 60 - 8;
  const d = dayNumber(parsedDate.y, parsedDate.m, parsedDate.d, utHours);

  const placements = PLANETS
    .map((p) => {
      const lon = longitudeFor(p.key, d);
      return lon == null ? null : placementFor(p.key, lon, d);
    })
    .filter(Boolean);

  const elements = { 火: 0, 土: 0, 风: 0, 水: 0 };
  const modalities = { 基本: 0, 固定: 0, 变动: 0 };
  for (const p of placements) {
    elements[p.element] += 1;
    modalities[p.modality] += 1;
  }

  return {
    available: true,
    name: name || '',
    birthDate: profile.birthDate,
    birthTime: parsedTime ? `${String(localHour).padStart(2, '0')}:${String(localMinute).padStart(2, '0')}` : '',
    birthPlace: profile.birthPlace || '',
    timeKnown: !!parsedTime,
    precision: parsedTime ? 'datetime' : 'date-only',
    precisionNote: parsedTime
      ? '按出生时间与东八区计算；未提供出生地经纬度，不计算上升与宫位。'
      : '未填出生时辰，按当天 12:00 估算；月亮与行星可能前后移动，太阳星座通常稳定，不计算上升与宫位。',
    planets: Object.fromEntries(placements.map((p) => [p.key, p])),
    placements,
    elements,
    modalities,
    ascendant: null,
    housesAvailable: false,
  };
}

function angularDiff(a, b) {
  const diff = Math.abs(rev(a) - rev(b)) % 360;
  return diff > 180 ? 360 - diff : diff;
}

function bestAspect(lonA, lonB) {
  const diff = angularDiff(lonA, lonB);
  let best = null;
  for (const def of ASPECTS) {
    const orb = Math.abs(diff - def.angle);
    if (orb > def.orb) continue;
    if (!best || orb < best.orb) best = { ...def, orb: round1(orb), diff: round1(diff) };
  }
  return best;
}

function elementAffinity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 6;
  const compatible = (a === '火' && b === '风') || (a === '风' && b === '火')
    || (a === '土' && b === '水') || (a === '水' && b === '土');
  if (compatible) return 4;
  if ((a === '火' && b === '水') || (a === '水' && b === '火')
    || (a === '土' && b === '风') || (a === '风' && b === '土')) return -3;
  return 0;
}

function levelFor(score) {
  if (score >= 80) return { label: '高契合', tone: 'good' };
  if (score >= 68) return { label: '较契合', tone: 'good' };
  if (score >= 55) return { label: '中等', tone: 'mid' };
  if (score >= 42) return { label: '需磨合', tone: 'mid' };
  return { label: '差异较大', tone: 'warn' };
}

function buildAstrologyMatch(memberA, memberB, profiles = {}) {
  const nameA = memberA?.profile?.name || memberA?.memberId || '甲方';
  const nameB = memberB?.profile?.name || memberB?.memberId || '乙方';
  const chartA = computeChart(profiles.a || {}, nameA);
  const chartB = computeChart(profiles.b || {}, nameB);

  if (!chartA.available || !chartB.available) {
    const missing = [];
    if (!chartA.available) missing.push(nameA);
    if (!chartB.available) missing.push(nameB);
    return {
      available: false,
      reason: `缺少 ${missing.join('、')} 的完整出生日期（需年-月-日），暂不能排盘`,
      missingNames: missing,
      chartA,
      chartB,
      disclaimer: '星盘需要完整的出生年-月-日；时辰可留空，但月亮与行星位置会按中午估算。',
    };
  }

  const aspects = [];
  let total = 0;
  let maxTotal = 0;
  for (const pair of SYNASTRY_PAIRS) {
    const pa = chartA.planets[pair.a];
    const pb = chartB.planets[pair.b];
    if (!pa || !pb) continue;
    maxTotal += pair.weight;
    const aspect = bestAspect(pa.longitude, pb.longitude);
    if (!aspect) continue;
    const strength = 1 - aspect.orb / (aspect.orb + 3);
    let value = aspect.value;
    if (aspect.type === 'conj' && ['venus', 'mars', 'sun', 'moon'].includes(pair.a)) value = 0.9;
    total += pair.weight * value * strength;
    aspects.push({
      pair: pair.label,
      aKey: pair.a,
      bKey: pair.b,
      aLabel: pa.label,
      bLabel: pb.label,
      aSign: pa.sign,
      bSign: pb.sign,
      type: aspect.type,
      aspectLabel: aspect.label,
      orb: aspect.orb,
      tone: aspect.tone,
      value: round1(value * strength),
      text: `${nameA}${pa.label}（${pa.sign}）与 ${nameB}${pb.label}（${pb.sign}）${aspect.label}，容许度 ${aspect.orb}°`,
    });
  }

  const base = maxTotal ? 55 + (total / maxTotal) * 40 : 55;
  const sunAffinity = elementAffinity(chartA.planets.sun?.element, chartB.planets.sun?.element);
  const moonAffinity = elementAffinity(chartA.planets.moon?.element, chartB.planets.moon?.element);
  const score = clamp(Math.round(base + sunAffinity + moonAffinity * 0.6), 0, 100);
  const level = levelFor(score);

  const positives = aspects
    .filter((x) => x.tone === 'positive' || x.tone === 'intense')
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
    .slice(0, 3);
  const challenges = aspects
    .filter((x) => x.tone === 'challenge')
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
    .slice(0, 3);

  const elementLine = sunAffinity > 0
    ? `太阳元素${chartA.planets.sun.element}×${chartB.planets.sun.element}，属于相互支持/同元素`
    : sunAffinity < 0
      ? `太阳元素${chartA.planets.sun.element}×${chartB.planets.sun.element}，表达节奏差异较大`
      : `太阳元素${chartA.planets.sun.element}×${chartB.planets.sun.element}，中性组合`;
  const summary = `${chartA.planets.sun.sign} × ${chartB.planets.sun.sign}；${elementLine}。`
    + (positives[0] ? `主要助力：${positives[0].text}。` : '')
    + (challenges[0] ? `主要磨合：${challenges[0].text}。` : '');

  return {
    available: true,
    score,
    level: level.label,
    levelTone: level.tone,
    summary,
    chartA,
    chartB,
    aspects: aspects.sort((a, b) => Math.abs(b.value) - Math.abs(a.value)),
    strengths: positives.map((x) => x.text),
    challenges: challenges.map((x) => x.text),
    elementLine,
    disclaimer: '星盘仅作性格与相处方式的参考，不参与主匹配分的硬性排序，也不能替代线下相处。',
  };
}

module.exports = {
  SIGNS,
  PLANETS,
  ASPECTS,
  computeChart,
  buildAstrologyMatch,
  parseBirthDate,
  parseBirthTime,
};
