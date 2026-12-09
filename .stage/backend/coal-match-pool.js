/**
 * 煤球小屋 — 库内择偶匹配池脱敏统计（仅本省）
 * 供对话注入真实数量与侧面描述，禁止返回任何可识别个人的字段
 */
const members = require('./members');
const db = require('./db');
const partnerMatching = require('./partner-matching');
const chinaCities = require('./china-cities');

const SOFT_SCORE_MIN = 55;
const STRONG_SCORE_MIN = 70;
const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_SCORE_CANDIDATES = 1200;
const CACHE_VER = 'fantasy_safe_v4';

const cache = new Map();

const MATCH_POOL_INTENT_RE =
  /(有多少|多少个|几个|数量|合适|适合我|匹配|合拍|符合我|按我的|择偶|条件).{0,24}(女|男|人|对象|会员|候选)|库里|库内|会员里|有没有合适|能匹配到|适合我的/;

function looksLikeMatchPoolQuestion(text) {
  const t = String(text || '').trim();
  if (!t || t.length < 4) return false;
  return MATCH_POOL_INTENT_RE.test(t);
}

function normalizeGender(g) {
  const s = String(g || '').trim();
  if (s === '男' || /^男|male$/i.test(s)) return '男';
  if (s === '女' || /^女|female$/i.test(s)) return '女';
  return '';
}

function oppositeGender(g) {
  const n = normalizeGender(g);
  if (n === '男') return '女';
  if (n === '女') return '男';
  return '';
}

function isArchived(member) {
  return !!(member && member.meta && (member.meta.archived === true || member.meta.archived === 'true'));
}

/** 归一化城市名：太原 / 太原市 / 山西省太原市 → 太原市 */
function canonicalCity(raw) {
  const input = String(raw || '').trim();
  if (!input) return '';
  const norm = chinaCities.normalizeChinaCity(input);
  if (norm && norm.ok) return norm.value;
  // 兜底：去省前缀后再试
  const stripped = String(input)
    .replace(/^[\u4e00-\u9fff]{2,12}?(省|自治区|特别行政区)/, '')
    .trim();
  if (stripped && stripped !== input) {
    const again = chinaCities.normalizeChinaCity(stripped);
    if (again && again.ok) return again.value;
  }
  return input;
}

function resolveProvince(cityRaw) {
  const city = canonicalCity(cityRaw);
  if (!city) return { city: '', province: '' };
  if (chinaCities.CITY_TO_PROVINCE && chinaCities.CITY_TO_PROVINCE.get) {
    const p = chinaCities.CITY_TO_PROVINCE.get(city);
    if (p) return { city, province: p };
  }
  // Map 未导出时从 normalize + 内置推断
  if (/太原|大同|阳泉|长治|晋城|朔州|晋中|运城|忻州|临汾|吕梁/.test(city)) {
    return { city, province: '山西省' };
  }
  return { city, province: '' };
}

function sameCity(a, b) {
  const ca = canonicalCity(a);
  const cb = canonicalCity(b);
  if (!ca || !cb) return false;
  if (ca === cb) return true;
  const coreA = chinaCities.cityCoreName ? chinaCities.cityCoreName(ca) : ca.replace(/市$/, '');
  const coreB = chinaCities.cityCoreName ? chinaCities.cityCoreName(cb) : cb.replace(/市$/, '');
  return !!(coreA && coreB && (coreA === coreB || coreA.includes(coreB) || coreB.includes(coreA)));
}

function sameProvince(cityRaw, province) {
  if (!province) return false;
  const resolved = resolveProvince(cityRaw);
  return !!(resolved.province && resolved.province === province);
}

function ageBand(age) {
  if (age == null || !Number.isFinite(age)) return '未填';
  if (age < 25) return '25以下';
  if (age <= 28) return '25-28';
  if (age <= 32) return '29-32';
  if (age <= 36) return '33-36';
  return '37及以上';
}

function collectTraitTags(member) {
  const tags = [];
  const v = (member && member.values) || {};
  const meta = (member && member.meta) || {};
  (v.personalityTags || []).forEach((t) => tags.push(String(t || '').trim()));
  (meta.coalChatTags || []).forEach((t) => tags.push(String(t || '').trim()));
  (meta.coalPartnerHints || []).slice(0, 2).forEach((t) => tags.push(String(t || '').trim()));
  return tags.filter((t) => t && t.length >= 2 && t.length <= 12);
}

function bump(map, key, n) {
  if (!key) return;
  map[key] = (map[key] || 0) + (n || 1);
}

function topEntries(map, limit) {
  return Object.keys(map)
    .map((name) => ({ name, count: map[name] }))
    .filter((x) => x.name !== '未填' && x.count > 0)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh'))
    .slice(0, limit);
}

function scoreSeekerToCandidate(seeker, candidate) {
  try {
    if (!partnerMatching.passesQuickPrefFilter(seeker, candidate)) {
      return { ok: false, score: 0, hardPass: false };
    }
    const fit = partnerMatching.scorePartnerFit(seeker, candidate);
    return {
      ok: true,
      score: Number(fit.score) || 0,
      hardPass: !!fit.hardPass,
    };
  } catch (err) {
    return { ok: false, score: 0, hardPass: false };
  }
}

function emptyFacets() {
  return { cities: [], ageBands: [], topTraits: [] };
}

function buildFacets(scoredRows) {
  const ageMap = {};
  const traitMap = {};
  scoredRows.forEach((row) => {
    const m = row.member;
    bump(ageMap, ageBand(partnerMatching.getAge(m)));
    collectTraitTags(m).forEach((t) => bump(traitMap, t));
  });
  return {
    // 不向模型暴露城市分布，避免地域与平台结构泄露
    cities: [],
    ageBands: topEntries(ageMap, 4),
    topTraits: topEntries(traitMap, 5).map((x) => x.name),
  };
}

function targetLabel(oppGender) {
  if (oppGender === '女') return '女生';
  if (oppGender === '男') return '男生';
  return '异性朋友';
}

/** 对外话术用「最少约」：取软匹配人数；为 0 时不强行编造 */
function suitableFloor(summary) {
  const soft = Number(
    (summary.province && summary.province.softMatchCount) ||
      (summary.nationwide && summary.nationwide.softMatchCount) ||
      0
  );
  const strong = Number(
    (summary.province && summary.province.strongMatchCount) ||
      (summary.nationwide && summary.nationwide.strongMatchCount) ||
      0
  );
  return {
    atLeast: Math.max(0, soft),
    closer: Math.max(0, strong),
  };
}

function buildPromptBlock(summary) {
  if (!summary || summary.error) return '';
  const label = summary.targetLabel || '异性朋友';
  const floor = suitableFloor(summary);
  const lines = [
    '【遇见体感参考·仅供本轮·信息安全优先】',
    '用户在问：按择偶条件，大概有没有适合自己的人。你是小煤球，用温暖、笃定、略带期待的口吻回答，让对方感到「这里值得继续、有可能遇见对的人」。',
    '对外只能用模糊说法：如「按你现在的条件，类似这样的平台里最少大约有…位更对得上你的' +
      label +
      '」。禁止报表腔、禁止官方统计口吻。',
  ];

  if (floor.atLeast > 0) {
    lines.push(
      '【必须使用的数字】最少约 ' +
        floor.atLeast +
        ' 位适合你的' +
        label +
        (floor.closer > 0 ? '；其中更对得上你的大约 ' + floor.closer + ' 位。' : '。') +
        '可把数字说成「最少大概有这么多位在等被认真遇见」，增强期待感，但数字本身不得改。'
    );
  } else if (summary.prefsFilled) {
    lines.push(
      '【数字】当前不好报靠谱人数（0）。不要编造。禁止说「择偶偏好还是空的/暂缺」——用户资料里已有条件。温柔说：眼下更合拍的人还不多，多聊近况或微调期待，煤球会更敢给体感数字；同时肯定「适合你的人并不是没有」。'
    );
  } else {
    lines.push(
      '【数字】当前不好报靠谱人数（0）。不要编造。温柔说：条件再清晰一点、再多聊几句，煤球会更敢给你一个靠谱的体感数字；同时肯定「适合你的人并不是没有，只是还需要一点线索」。'
    );
  }

  const facets = summary.facets || emptyFacets();
  if (floor.atLeast > 0 && facets.ageBands && facets.ageBands.length) {
    const ageSide = facets.ageBands
      .slice(0, 3)
      .map((c) => c.name)
      .join('、');
    if (ageSide) {
      lines.push('侧面氛围（勿报占比）：印象里年龄段偏「' + ageSide + '」一带，像刚好合上你节奏的人。');
    }
  }
  if (floor.atLeast > 0 && facets.topTraits && facets.topTraits.length) {
    lines.push(
      '侧面氛围（聚合气质，禁止说成某个真人）：常见感觉像「' +
        facets.topTraits.slice(0, 4).join('、') +
        '」——让用户感到「有自己渴望遇见的那种人」。'
    );
  }

  lines.push(
    '【回答结构建议 2～4 句】\n' +
      '1）先共鸣：懂你在找「合拍」而不只是凑数；\n' +
      '2）给最少约数 + 一句期待（这里有人在等被认真遇见）；\n' +
      '3）可选侧面气质/年龄印象；\n' +
      (summary.prefsFilled
        ? '4）轻轻收束：可以继续聊近况，煤球会更懂你；不要说择偶偏好空或缺。不要硬推销。'
        : '4）轻轻收束：继续聊/完善择偶偏好，煤球会更懂你，遇见会更准。不要硬推销。')
  );

  lines.push(
    '【硬性禁止·信息安全】\n' +
      '1）禁止任何地域词（省市区、同城、本地、山西、太原等）；\n' +
      '2）禁止泄露平台真实规模、总会员、库内池、筛选规则、接口、表字段、后台口径；\n' +
      '3）禁止点名、头像、微信号、手机号、公司学校全称、可定位个人的组合信息；\n' +
      '4）禁止承诺「一定匹配成功/已经约好/我帮你锁定了谁」；\n' +
      '5）禁止说「我查了数据库/我调了接口/系统返回」；\n' +
      '6）数字只能用上方「最少约/更对得上大约」，不得夸大或缩小；\n' +
      (summary.prefsFilled
        ? '7）用户资料已有择偶条件时，禁止说「择偶偏好还是空的/暂缺」。'
        : '7）若择偶条件偏少，可轻提补全，但勿指责。')
  );
  return lines.join('\n');
}

function buildSpeechHints(summary) {
  if (!summary || summary.error) return [];
  const floor = suitableFloor(summary);
  const label = (summary && summary.targetLabel) || '人';
  if (floor.atLeast <= 0) {
    return ['暂不好报最少约人数，肯定仍有合拍的可能，引导多聊/补偏好，禁止编造'];
  }
  return [
    '按你现在的条件，类似平台里最少大约有 ' + floor.atLeast + ' 位更适合你的' + label,
    floor.closer > 0 ? '更对得上你的大约 ' + floor.closer + ' 位，值得认真遇见' : '他们里或许就有你渴望遇见的那种人',
  ].filter(Boolean);
}

/** 小程序可见的脱敏载荷（不含地域与内部池规模） */
function toClientPayload(result) {
  if (!result) return { ok: false, error: 'EMPTY' };
  if (!result.ok) {
    return {
      ok: false,
      error: result.error || 'ERROR',
      message: result.message || '',
    };
  }
  const floor = suitableFloor(result);
  return {
    ok: true,
    targetLabel: result.targetLabel || '异性朋友',
    publicSpeak: {
      atLeast: floor.atLeast,
      closer: floor.closer,
    },
    speechHints: Array.isArray(result.speechHints) ? result.speechHints.slice(0, 4) : [],
    promptBlock: String(result.promptBlock || ''),
    facets: {
      ageBands: ((result.facets && result.facets.ageBands) || []).slice(0, 4),
      topTraits: ((result.facets && result.facets.topTraits) || []).slice(0, 5),
    },
    prefsFilled: !!result.prefsFilled,
    generatedAt: result.generatedAt || new Date().toISOString(),
    dataComplete: !!(result.promptBlock && floor),
  };
}

async function resolveSeeker(memberId, phone) {
  let member = null;
  if (memberId) member = await members.findMember(String(memberId).trim());
  if (!member && phone) {
    const digits = String(phone).replace(/\D/g, '');
    if (digits) member = await db.findMemberByPhone(digits);
  }
  return member;
}

async function computeMatchPoolSummary(opts = {}) {
  const seeker = await resolveSeeker(opts.memberId, opts.phone);
  if (!seeker) {
    return {
      ok: false,
      error: 'IDENTITY_REQUIRED',
      message: '请先授权登录后再查询匹配概况',
    };
  }

  const gender = normalizeGender(seeker.profile && seeker.profile.gender);
  const opp = oppositeGender(gender);
  if (!opp) {
    return {
      ok: false,
      error: 'GENDER_REQUIRED',
      message: '请先完善性别资料，煤球才能按择偶条件估算匹配池',
    };
  }

  const seekerCityRaw = String((seeker.profile && seeker.profile.city) || '').trim();
  const { city: seekerCity, province: seekerProvince } = resolveProvince(seekerCityRaw);
  if (!seekerProvince) {
    return {
      ok: false,
      error: 'CITY_REQUIRED',
      message: '请先完善现居城市（如太原市），煤球才能按本省估算匹配池',
    };
  }

  const cacheKey = CACHE_VER + ':' + String(seeker.memberId || '');
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    return hit.payload;
  }

  const all = await members.readMembers();
  const provincePool = [];
  let sameCityEligible = 0;

  for (let i = 0; i < all.length; i += 1) {
    const m = all[i];
    if (!m || m.memberId === seeker.memberId) continue;
    if (isArchived(m)) continue;
    const pub = members.publicMember(m);
    if (pub && pub.expired) continue;
    if (normalizeGender(m.profile && m.profile.gender) !== opp) continue;
    const candCity = (m.profile && m.profile.city) || '';
    if (!sameProvince(candCity, seekerProvince)) continue;
    provincePool.push(m);
    if (sameCity(seekerCity || seekerCityRaw, candCity)) sameCityEligible += 1;
  }

  const toScore =
    provincePool.length > MAX_SCORE_CANDIDATES
      ? provincePool.slice(0, MAX_SCORE_CANDIDATES)
      : provincePool;

  let softProvince = 0;
  let strongProvince = 0;
  let softCity = 0;
  let strongCity = 0;
  const softRows = [];

  for (let i = 0; i < toScore.length; i += 1) {
    const cand = toScore[i];
    const scored = scoreSeekerToCandidate(seeker, cand);
    if (!scored.ok || !scored.hardPass) continue;
    const soft = scored.score >= SOFT_SCORE_MIN;
    const strong = scored.score >= STRONG_SCORE_MIN;
    if (!soft) continue;
    softProvince += 1;
    if (strong) strongProvince += 1;
    softRows.push({ member: cand, score: scored.score, strong });
    const candCity = (cand.profile && cand.profile.city) || '';
    if (sameCity(seekerCity || seekerCityRaw, candCity)) {
      softCity += 1;
      if (strong) strongCity += 1;
    }
  }

  const prefs = partnerMatching.getPartnerPrefs(seeker) || {};
  const m = seeker.match || {};
  const nonOpen = (v) => {
    const s = String(v || '').trim();
    return !!(s && s !== '不限' && s !== '看情况' && !partnerMatching.isOpenPreference(s));
  };
  const hasPrefs = !!(
    prefs.ageMin != null ||
    prefs.ageMax != null ||
    prefs.heightMin != null ||
    prefs.heightMax != null ||
    nonOpen(prefs.educationMin) ||
    nonOpen(prefs.incomeMin) ||
    nonOpen(prefs.cityPreference) ||
    (prefs.personalityPrefs && prefs.personalityPrefs.length) ||
    (prefs.niceToHave && prefs.niceToHave.length) ||
    (prefs.appearanceTypePrefs && prefs.appearanceTypePrefs.length) ||
    (m.idealPartner && String(m.idealPartner).trim()) ||
    (m.seekingType && String(m.seekingType).trim()) ||
    (m.ageRange && String(m.ageRange).trim()) ||
    nonOpen(prefs.acceptMarital)
  );

  const payload = {
    ok: true,
    scope: 'province',
    memberId: seeker.memberId,
    targetGender: opp,
    targetLabel: targetLabel(opp),
    seekerCity: seekerCity || seekerCityRaw || null,
    seekerProvince,
    eligibleTotal: provincePool.length,
    scoredSampleSize: toScore.length,
    truncated: provincePool.length > toScore.length,
    // 兼容旧字段名：province 替代 nationwide
    province: {
      softMatchCount: softProvince,
      strongMatchCount: strongProvince,
    },
    nationwide: {
      softMatchCount: softProvince,
      strongMatchCount: strongProvince,
    },
    sameCity: {
      eligibleCount: sameCityEligible,
      softMatchCount: softCity,
      strongMatchCount: strongCity,
      available: !!(seekerCity || seekerCityRaw),
    },
    thresholds: {
      softScoreMin: SOFT_SCORE_MIN,
      strongScoreMin: STRONG_SCORE_MIN,
    },
    facets: buildFacets(softRows),
    prefsFilled: hasPrefs,
    // 对外体感数字（注入 AI 用）；内部仍按本省计算，但不在话术中提地域
    publicSpeak: (() => {
      const floor = {
        atLeast: Math.max(0, softProvince),
        closer: Math.max(0, strongProvince),
      };
      return floor;
    })(),
    caveat: hasPrefs
      ? '内部按择偶条件估算；对外只说「类似平台最少约有」。'
      : '择偶条件偏少时对外少报或不报人数，引导补全。',
    generatedAt: new Date().toISOString(),
  };
  payload.promptBlock = buildPromptBlock(payload);
  payload.speechHints = buildSpeechHints(payload);

  cache.set(cacheKey, { at: Date.now(), payload });
  return payload;
}

function clearCache(memberId) {
  if (memberId) {
    cache.delete(CACHE_VER + ':' + String(memberId));
    cache.delete(String(memberId));
  } else cache.clear();
}

module.exports = {
  SOFT_SCORE_MIN,
  STRONG_SCORE_MIN,
  looksLikeMatchPoolQuestion,
  computeMatchPoolSummary,
  buildPromptBlock,
  toClientPayload,
  clearCache,
  canonicalCity,
  resolveProvince,
};
