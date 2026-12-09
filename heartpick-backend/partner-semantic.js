/**
 * 择偶语义匹配：字段归一化 + 同义概念组 + 自定义条件意图识别
 * 供 partner-matching 核对 profile 与 partnerPrefs
 */

const EDUCATION_CANON = {
  '高中及以下': ['高中', '中专', '职高', '技校', '高中及以下', '中职'],
  '大专': ['大专', '专科', '高职', '大专及以上'],
  '本科': ['本科', '大学', '学士', '一本', '二本', '统招本', '全日制本科'],
  '硕士': ['硕士', '研究生', '研', '硕士研究生', 'master'],
  '博士': ['博士', 'phd', '博士研究生'],
};

const EDUCATION_RANK = {
  '高中及以下': 1,
  '大专': 2,
  '本科': 3,
  '硕士': 4,
  '博士': 5,
};

const INCOME_CANON = {
  '10 万以下': ['10万以下', '10 万以下', '十万以下', '10w以下', '10以下'],
  '10～20 万': ['10-20', '10~20', '10～20', '10到20', '10至20', '10-20万', '10~20万'],
  '20～30 万': ['20-30', '20~30', '20～30', '20到30', '20至30'],
  '30～50 万': ['30-50', '30~50', '30～50', '30到50', '30至50'],
  '50～80 万': ['50-80', '50~80', '50～80', '50到80'],
  '80 万以上': ['80以上', '80+', '80万+', '80 万以上', '百万', '100万'],
};

const INCOME_RANK = {
  '10 万以下': 1,
  '10～20 万': 2,
  '20～30 万': 3,
  '30～50 万': 4,
  '50～80 万': 5,
  '80 万以上': 6,
};

const MARITAL_CANON = {
  '未婚': ['未婚', '单身', '未结', '没结过婚', '从未结婚'],
  '离异': ['离异', '离婚', '离过婚', '离异无孩', '离异有孩'],
  '丧偶': ['丧偶', '配偶去世'],
};

const SMOKING_CANON = {
  none: ['不吸烟', '不抽烟', '无', '从不', '否', '不吸', '没有'],
  occasional: ['偶尔', '社交', '少吸', '很少'],
  regular: ['经常', '每天', '吸烟', '抽烟'],
};

const DRINKING_CANON = {
  none: ['不饮酒', '不喝酒', '无', '从不', '否', '不喝', '没有'],
  social: ['社交', '偶尔', '聚会', '少喝'],
  regular: ['经常', '每天', '爱喝', '饮酒'],
};

const CHILDREN_CANON = {
  none: ['无', '没有', '无孩', '未育', '没孩子', '暂无'],
  has: ['有', '已育', '有孩', '有孩子', '带娃', '一个孩', '两个孩'],
};

const employmentType = require('./employment-type');

/** 同义概念组：组内任意词匹配即视为同一意思 */
const CONCEPT_GROUPS = [
  ['温柔', '体贴', '暖心', '温油', '细心', '会照顾人', '善解人意'],
  ['幽默', '风趣', '搞笑', '有趣', '逗比', '会聊天', '健谈'],
  ['成熟', '稳重', '靠谱', '踏实', '有担当', '责任感'],
  ['阳光', '开朗', '积极', '乐观', '正能量', '外向'],
  ['慢热', '内敛', '熟了话多', '被动', '安静', '不太主动'],
  ['独立', '自主', '有主见', '不粘人', '边界感'],
  ['顾家', '家庭', '恋家', '以家为重', '家庭观念'],
  ['上进', '事业心', '有目标', '奋斗', '拼搏', '努力', '有追求', '事业型'],
  ['浪漫', '仪式感', '情调', '会制造惊喜'],
  ['理性', '务实', '现实', '接地气', '讲逻辑'],
  ['细腻', '敏感', '共情', '体察', '会照顾情绪'],
  ['直球', '坦诚', '直接', '不绕弯', '表达清楚'],
  ['会沟通', '沟通', '愿意沟通', '沟通表达', '好好说话', '复盘', '解决问题'],
  ['佛系', '随和', '不内耗', '松弛', '好相处'],
  ['行动派', '执行力', '说干就干', '主动推进'],
  ['爱折腾', '探索', '好奇', '尝鲜', '喜欢新鲜事'],
  ['宅系', '宅家', '居家', '安静生活', '喜欢在家'],
  ['社交达人', '社交', '朋友多', '外向', '会来事'],
  ['情绪稳定', '平和', '不作', '脾气好', '稳定', '冷静'],
  ['同频三观', '三观一致', '价值观一致', '价值坚守', '底线清晰', '边界清晰', '认真长期'],
  ['生活方式合拍', '作息规律', '生活节奏', '日常同频', '健康生活', '自律', '周末安排'],
  ['爱运动', '健身', '锻炼', '户外', '跑步', '打球'],
  ['文艺', '艺术', '读书', '阅读', '看电影', '电影', '音乐', '摄影', '看展'],
  ['旅行', '旅游', '徒步', '骑行', '滑雪', '户外'],
  ['美食', '探店', '烹饪', '做饭', '下厨'],
  ['游戏', '打游戏', '桌游', '剧本杀', '二次元', '动漫'],
  ['宠物', '撸猫', '养猫', '养狗', '小动物'],
  ['善良', '真诚', '诚实', '靠谱', '人品好'],
  ['孝顺', '父母', '家人', '尊老爱幼'],
  ['程序员', '开发', '工程师', '码农', 'it', '互联网', '软件', '前后端', '研发'],
  ['教师', '老师', '教育', '幼师', '教授'],
  ['医生', '医护', '护士', '医疗', '临床'],
  ['公务员', '体制内', '事业单位', '编制', '国企', '稳定工作', '铁饭碗'],
  ['金融', '银行', '证券', '投行', '理财', '保险'],
  ['销售', '市场', '商务', '业务'],
  ['设计', '美术', '平面', 'ui', 'ux'],
  ['创业', '老板', '自主经营', '经商'],
  ['同城', '本地', '定居', '在本地', '同城优先'],
  ['不吸烟', '不抽烟', '无烟', '拒绝烟'],
  ['不饮酒', '不喝酒', '戒酒', '拒绝酒'],
  ['未婚', '单身', '没结过婚'],
  ['无孩', '没孩子', '未育', '丁克'],
  ['有房', '有住房', '自有住房', '已购房'],
  ['有车', '有汽车', '代步车'],
];

const FIELD_HINTS = [
  { fields: ['education'], patterns: [/学历/, /本科/, /硕士/, /博士/, /大专/, /研究生/, /以上/, /及以上/] },
  { fields: ['income'], patterns: [/收入/, /年薪/, /\d+\s*万/, /经济/, /薪资/, /工资/] },
  { fields: ['occupation'], patterns: [/职业/, /岗位/, /工作类型/] },
  { fields: ['industry', 'employmentType'], patterns: [/单位性质/, /行业/, /私企/, /国企/, /编制/, /体制内/, /体制外/, /外企/, /稳定/, /公务员/] },
  { fields: ['smoking'], patterns: [/烟/, /吸烟/, /抽烟/] },
  { fields: ['drinking'], patterns: [/酒/, /饮酒/, /喝酒/] },
  { fields: ['marital'], patterns: [/未婚/, /离异/, /婚史/, /单身/, /离婚/] },
  { fields: ['children'], patterns: [/孩/, /带娃/, /子女/, /小孩/, /丁克/] },
  { fields: ['city'], patterns: [/同城/, /同省/, /本地/, /定居/, /城市/] },
  { fields: ['height'], patterns: [/身高/, /cm/, /厘米/, /\d{3}\s*(左右|以上|以下)/] },
  { fields: ['housing'], patterns: [/房/, /住房/, /买房/] },
  { fields: ['car'], patterns: [/车/, /代步/] },
];

function normalizeText(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/[\s\u3000]+/g, '')
    .replace(/[～~—\-_/|，,、；;。.!！?？'"“”‘’（）()【】\[\]]/g, '')
    .trim();
}

function canonize(raw, map) {
  const n = normalizeText(raw);
  if (!n) return '';
  for (const [canonical, aliases] of Object.entries(map)) {
    if (normalizeText(canonical) === n) return canonical;
    for (const alias of aliases) {
      const na = normalizeText(alias);
      if (!na) continue;
      if (n === na || n.includes(na) || na.includes(n)) return canonical;
    }
  }
  return String(raw || '').trim();
}

function normalizeEducation(raw) {
  return canonize(raw, EDUCATION_CANON) || String(raw || '').trim();
}

function getEducationRank(raw) {
  const c = normalizeEducation(raw);
  return EDUCATION_RANK[c] || 0;
}

function normalizeIncome(raw) {
  const c = canonize(raw, INCOME_CANON);
  if (c && INCOME_RANK[c]) return c;
  const n = normalizeText(raw);
  if (/80|百万|100/.test(n)) return '80 万以上';
  if (/50/.test(n)) return '50～80 万';
  if (/30/.test(n)) return '30～50 万';
  if (/20/.test(n)) return '20～30 万';
  if (/10/.test(n)) return n.includes('下') ? '10 万以下' : '10～20 万';
  return String(raw || '').trim();
}

function getIncomeRank(raw) {
  const c = normalizeIncome(raw);
  return INCOME_RANK[c] || 0;
}

function normalizeMarital(raw) {
  const c = canonize(raw, MARITAL_CANON);
  if (c) return c;
  const n = normalizeText(raw);
  if (/离/.test(n)) return '离异';
  if (/丧/.test(n)) return '丧偶';
  if (/未|单/.test(n)) return '未婚';
  return String(raw || '未婚').trim();
}

function classifySmoking(raw) {
  const n = normalizeText(raw);
  if (!n) return null;
  if (/^不(吸|抽|碰)/.test(n) || /从不(吸|抽|碰)/.test(n) || /无烟|无吸烟/.test(n) || n === '否' || n === '没有') return 'none';
  for (const [kind, aliases] of Object.entries(SMOKING_CANON)) {
    for (const alias of aliases) {
      const na = normalizeText(alias);
      if (na && n.includes(na)) return kind;
    }
  }
  if (/偶尔|很少|社交/.test(n)) return 'occasional';
  if (/吸|抽|烟/.test(n)) return 'regular';
  return null;
}

function classifyDrinking(raw) {
  const n = normalizeText(raw);
  if (!n) return null;
  if (/^不(饮|喝)/.test(n) || n === '否' || n === '没有') return 'none';
  for (const [kind, aliases] of Object.entries(DRINKING_CANON)) {
    for (const alias of aliases) {
      const na = normalizeText(alias);
      if (na && n.includes(na)) return kind;
    }
  }
  if (/偶尔|很少|社交/.test(n)) return 'social';
  if (/饮|喝|酒/.test(n)) return 'regular';
  return null;
}

function classifyChildren(raw) {
  const n = normalizeText(raw);
  if (!n) return null;
  for (const [kind, aliases] of Object.entries(CHILDREN_CANON)) {
    for (const alias of aliases) {
      if (n.includes(normalizeText(alias))) return kind;
    }
  }
  return null;
}

function findConceptGroup(term) {
  const n = normalizeText(term);
  if (n.length < 2) return null;
  for (const group of CONCEPT_GROUPS) {
    for (const alias of group) {
      const na = normalizeText(alias);
      if (!na) continue;
      if (n === na || n.includes(na) || na.includes(n)) return group;
    }
  }
  return null;
}

function conceptsEquivalent(a, b) {
  const na = normalizeText(a);
  const nb = normalizeText(b);
  if (!na || !nb) return false;
  if (na === nb || na.includes(nb) || nb.includes(na)) return true;
  const ga = findConceptGroup(a);
  const gb = findConceptGroup(b);
  if (ga && gb && ga === gb) return true;
  return false;
}

function charOverlapScore(a, b) {
  const na = normalizeText(a);
  const nb = normalizeText(b);
  if (na.length < 2 || nb.length < 2) return 0;
  if (na === nb) return 100;
  if (na.includes(nb) || nb.includes(na)) return 88;
  const shorter = na.length <= nb.length ? na : nb;
  const longer = na.length > nb.length ? na : nb;
  let hit = 0;
  for (const ch of shorter) {
    if (longer.includes(ch)) hit += 1;
  }
  return Math.round((hit / shorter.length) * 72);
}

function inferRequirementFields(text) {
  const s = String(text || '');
  const fields = new Set();
  for (const hint of FIELD_HINTS) {
    if (hint.patterns.some((p) => p.test(s))) {
      hint.fields.forEach((f) => fields.add(f));
    }
  }
  if (!fields.size) fields.add('text');
  return [...fields];
}

function tokenizeFreeText(text) {
  return String(text || '')
    .split(/[,，、；;\n/|或\s]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

function buildCandidateContext(member) {
  const p = member.profile || {};
  const v = member.values || {};
  const meta = member.meta || {};
  const tags = [
    ...(v.personalityTags || []),
    ...(Array.isArray(meta.coalChatTags) ? meta.coalChatTags : []),
    ...(Array.isArray(meta.coalPartnerHints) ? meta.coalPartnerHints : []),
    ...(Array.isArray(meta.coalSocialPrefs) ? meta.coalSocialPrefs : []),
    ...(Array.isArray(meta.coalMoodThemes) ? meta.coalMoodThemes : []),
    ...tokenizeFreeText(v.personalityDesc),
    ...tokenizeFreeText(v.hobbies),
    ...tokenizeFreeText(v.loveView),
    ...tokenizeFreeText(v.lifePhilosophy),
    ...tokenizeFreeText(v.worldView),
    ...tokenizeFreeText(v.loveLanguage),
    ...tokenizeFreeText(v.conflictStyle),
    ...tokenizeFreeText(v.familyBoundary),
    ...tokenizeFreeText(v.moneyStyle),
    ...tokenizeFreeText(p.workPace),
    ...tokenizeFreeText(p.careerLovePriority),
    ...tokenizeFreeText(p.nearTermFocus),
    ...tokenizeFreeText(meta.coalChatSummary),
  ];

  const fields = {
    education: normalizeEducation(p.education),
    educationRank: getEducationRank(p.education),
    income: normalizeIncome(p.income),
    incomeRank: getIncomeRank(p.income),
    occupation: String(p.occupation || '').trim(),
    industry: String(p.industry || '').trim(),
    employmentType: employmentType.normalizeEmploymentType(p.industry) || String(p.industry || '').trim(),
    workPace: String(p.workPace || '').trim(),
    careerLovePriority: String(p.careerLovePriority || '').trim(),
    nearTermFocus: String(p.nearTermFocus || '').trim(),
    city: String(p.city || '').trim(),
    hometown: String(p.hometown || '').trim(),
    marital: normalizeMarital(p.marital),
    children: String(p.children || '').trim(),
    childrenKind: classifyChildren(p.children),
    smoking: String(p.smoking || '').trim(),
    smokingKind: classifySmoking(p.smoking),
    drinking: String(p.drinking || '').trim(),
    drinkingKind: classifyDrinking(p.drinking),
    housing: String(p.housing || '').trim(),
    car: String(p.car || '').trim(),
    height: String(p.height || '').trim(),
  };

  const fieldTexts = Object.entries(fields)
    .filter(([k]) => !k.endsWith('Rank') && !k.endsWith('Kind'))
    .map(([, val]) => val)
    .filter(Boolean);

  const text = normalizeText([...fieldTexts, ...tags].join(' '));

  return { fields, tags, text, rawTags: v.personalityTags || [] };
}

function matchInText(requirement, ctx) {
  const req = String(requirement || '').trim();
  if (!req) return { matched: false, confidence: 0, method: 'empty' };

  const group = findConceptGroup(req);
  if (group) {
    for (const alias of group) {
      const na = normalizeText(alias);
      if (na && ctx.text.includes(na)) {
        return { matched: true, confidence: 92, method: 'concept', term: alias };
      }
      for (const tag of ctx.tags) {
        if (conceptsEquivalent(req, tag)) {
          return { matched: true, confidence: 90, method: 'concept-tag', term: tag };
        }
      }
    }
  }

  const nr = normalizeText(req);
  if (nr && ctx.text.includes(nr)) {
    return { matched: true, confidence: 85, method: 'substring' };
  }

  for (const tag of ctx.tags) {
    if (conceptsEquivalent(req, tag)) {
      return { matched: true, confidence: 82, method: 'tag', term: tag };
    }
  }

  let best = 0;
  let bestTerm = '';
  for (const part of tokenizeFreeText(req)) {
    for (const tag of [...ctx.tags, ...Object.values(ctx.fields)]) {
      const score = charOverlapScore(part, tag);
      if (score > best) {
        best = score;
        bestTerm = tag;
      }
    }
    const score = charOverlapScore(part, ctx.text);
    if (score > best) {
      best = score;
      bestTerm = part;
    }
  }
  if (best >= 68) {
    return { matched: true, confidence: best, method: 'fuzzy', term: bestTerm };
  }
  return { matched: false, confidence: best, method: 'none' };
}

function matchRequirement(requirement, ctx) {
  const req = String(requirement || '').trim();
  if (!req) return { matched: false, confidence: 0, field: null, evidence: '' };

  const targetFields = inferRequirementFields(req);
  const f = ctx.fields;

  if (targetFields.includes('education')) {
    const reqRank = getEducationRank(req.replace(/以上|及以上|起/, ''));
    const minMatch = /以上|及以上|起|不低于|至少/.test(req);
    if (reqRank && f.educationRank) {
      const ok = minMatch ? f.educationRank >= reqRank : conceptsEquivalent(req, f.education);
      if (ok) {
        return { matched: true, confidence: 95, field: 'education', evidence: f.education };
      }
    }
    const eduHit = matchInText(req, ctx);
    if (eduHit.matched) return { ...eduHit, field: 'education' };
  }

  if (targetFields.includes('income')) {
    const reqRank = getIncomeRank(req.replace(/以上|及以上|起/, ''));
    const minMatch = /以上|及以上|起|不低于|至少/.test(req);
    if (reqRank && f.incomeRank) {
      const ok = minMatch ? f.incomeRank >= reqRank : conceptsEquivalent(req, f.income);
      if (ok) {
        return { matched: true, confidence: 93, field: 'income', evidence: f.income };
      }
    }
  }

  if (targetFields.includes('smoking')) {
    const wantNone = /不|无|拒绝|戒/.test(req);
    if (wantNone && f.smokingKind === 'none') {
      return { matched: true, confidence: 96, field: 'smoking', evidence: f.smoking };
    }
    if (!wantNone && f.smokingKind && f.smokingKind !== 'none') {
      return { matched: true, confidence: 80, field: 'smoking', evidence: f.smoking };
    }
  }

  if (targetFields.includes('drinking')) {
    const wantNone = /不|无|拒绝|戒/.test(req);
    if (wantNone && f.drinkingKind === 'none') {
      return { matched: true, confidence: 96, field: 'drinking', evidence: f.drinking };
    }
    if (!wantNone && f.drinkingKind && f.drinkingKind !== 'none') {
      return { matched: true, confidence: 80, field: 'drinking', evidence: f.drinking };
    }
  }

  if (targetFields.includes('marital')) {
    const wantSingle = /未婚|单身|未结/.test(req);
    const rejectDivorce = /不要离|不接受离|拒离/.test(req);
    if (wantSingle && f.marital === '未婚') {
      return { matched: true, confidence: 95, field: 'marital', evidence: f.marital };
    }
    if (rejectDivorce && f.marital !== '离异') {
      return { matched: true, confidence: 92, field: 'marital', evidence: f.marital };
    }
    if (conceptsEquivalent(req, f.marital)) {
      return { matched: true, confidence: 90, field: 'marital', evidence: f.marital };
    }
  }

  if (targetFields.includes('children')) {
    const wantNone = /无孩|没孩|未育|丁克|不要孩|不接受孩/.test(req);
    const wantHas = /有孩|带娃|接受孩/.test(req);
    if (wantNone && f.childrenKind === 'none') {
      return { matched: true, confidence: 94, field: 'children', evidence: f.children };
    }
    if (wantHas && f.childrenKind === 'has') {
      return { matched: true, confidence: 90, field: 'children', evidence: f.children };
    }
  }

  if (targetFields.includes('industry') || targetFields.includes('employmentType')) {
    const empHit = employmentType.employmentTypesMatch(req, f.industry || f.employmentType);
    if (empHit.matched === true) {
      return {
        matched: true,
        confidence: empHit.confidence,
        field: 'industry',
        evidence: empHit.evidence || f.industry,
      };
    }
    if (empHit.matched === false) {
      return { matched: false, confidence: empHit.confidence, field: 'industry' };
    }
  }

  if (targetFields.includes('occupation') || targetFields.includes('industry')) {
    const parts = tokenizeFreeText(req);
    const occText = normalizeText([f.occupation, f.industry].filter(Boolean).join(' '));
    for (const part of parts.length ? parts : [req]) {
      const group = findConceptGroup(part);
      if (group) {
        for (const alias of group) {
          if (occText.includes(normalizeText(alias))) {
            return { matched: true, confidence: 91, field: 'occupation', evidence: f.occupation || f.industry };
          }
        }
      }
      const np = normalizeText(part);
      if (np && occText.includes(np)) {
        return { matched: true, confidence: 86, field: 'occupation', evidence: f.occupation };
      }
    }
  }

  if (targetFields.includes('city')) {
    const cityText = normalizeText([f.city, f.hometown].filter(Boolean).join(' '));
    const reqCity = normalizeText(req.replace(/同城|本地|定居/, ''));
    if (reqCity && cityText.includes(reqCity)) {
      return { matched: true, confidence: 88, field: 'city', evidence: f.city };
    }
  }

  if (targetFields.includes('housing') && /有房|购房|自有/.test(req)) {
    if (/有|已|购/.test(f.housing)) {
      return { matched: true, confidence: 88, field: 'housing', evidence: f.housing };
    }
  }

  if (targetFields.includes('car') && /有车/.test(req)) {
    if (/有|已/.test(f.car)) {
      return { matched: true, confidence: 86, field: 'car', evidence: f.car };
    }
  }

  const textHit = matchInText(req, ctx);
  return { ...textHit, field: textHit.matched ? 'text' : null };
}

function matchOccupationPref(pref, ctx) {
  const prefList = employmentType.parseOccupationPrefList(pref);
  if (!prefList.length) return { matched: null, confidence: 0 };

  const empHit = employmentType.occupationPrefListMatch(
    prefList,
    ctx.fields.industry || ctx.fields.employmentType
  );
  if (empHit.matched === true) {
    return {
      matched: true,
      confidence: empHit.confidence,
      evidence: empHit.evidence || ctx.fields.industry,
      method: empHit.method,
      matchedPref: empHit.matchedPref,
    };
  }
  if (empHit.matched === false) {
    return {
      matched: false,
      confidence: empHit.confidence,
      evidence: empHit.evidence || ctx.fields.industry,
      method: empHit.method,
    };
  }

  for (const req of prefList) {
    const hit = matchRequirement(req, ctx);
    if (hit.matched && ['occupation', 'industry', 'employmentType', 'text'].includes(hit.field)) {
      return { matched: true, confidence: hit.confidence, evidence: hit.evidence || hit.term, matchedPref: req };
    }
    if (hit.matched) {
      return { matched: true, confidence: Math.max(70, hit.confidence - 8), evidence: hit.evidence, matchedPref: req };
    }
  }
  return { matched: false, confidence: 0 };
}

function matchPersonalityPref(pref, ctx) {
  const req = String(pref || '').trim();
  if (!req) return { matched: false, confidence: 0 };
  for (const tag of ctx.rawTags) {
    if (conceptsEquivalent(req, tag)) {
      return { matched: true, confidence: 95, term: tag };
    }
  }
  const hit = matchInText(req, ctx);
  return { matched: hit.matched, confidence: hit.confidence, term: hit.term };
}

function scoreMustHaveList(requirements, ctx, opts = {}) {
  const minConfidence = opts.minConfidence ?? 68;
  const hits = [];
  const misses = [];
  for (const req of requirements || []) {
    const r = matchRequirement(req, ctx);
    if (r.matched && r.confidence >= minConfidence) {
      hits.push({ req, ...r });
    } else {
      misses.push({ req, ...r });
    }
  }
  return {
    allPass: misses.length === 0,
    hits,
    misses,
    passRatio: requirements?.length
      ? Math.round((hits.length / requirements.length) * 100)
      : 100,
  };
}

function scoreNiceToHaveList(requirements, ctx) {
  const hits = [];
  for (const req of requirements || []) {
    const r = matchRequirement(req, ctx);
    if (r.matched && r.confidence >= 55) hits.push({ req, ...r });
  }
  const ratio = requirements?.length
    ? Math.min(100, Math.round((hits.length / requirements.length) * 100))
    : 0;
  return { hits, ratio, count: hits.length };
}

function parseRedLineIntent(line) {
  const s = String(line || '').trim();
  const compact = s.replace(/\s/g, '');

  if (/烟|吸烟|抽烟/.test(s)) {
    const tolerateOccasional = /偶尔|社交/.test(s);
    const partnerMustNotSmoke = /不接受|不要|拒绝|勿|忌|不能有|请勿/.test(s)
      || /^不(吸|抽)烟/.test(compact)
      || (/不|无|戒/.test(s) && /烟/.test(s));
    if (partnerMustNotSmoke) {
      return { category: 'habit_absence', habit: 'smoking', tolerateOccasional };
    }
    if (/吸|抽烟/.test(s)) {
      return { category: 'habit_forbidden', habit: 'smoking', tolerateOccasional: false };
    }
  }

  if (/酒|饮酒|喝酒/.test(s)) {
    const tolerateSocial = /社交|偶尔/.test(s);
    const partnerMustNotDrink = /不接受|不要|拒绝|勿|忌|不能有|请勿/.test(s)
      || /^不(饮|喝)酒/.test(compact)
      || (/不|无|戒/.test(s) && /酒/.test(s));
    if (partnerMustNotDrink) {
      return { category: 'habit_absence', habit: 'drinking', tolerateOccasional: tolerateSocial };
    }
    if (/饮|喝酒/.test(s)) {
      return { category: 'habit_forbidden', habit: 'drinking', tolerateOccasional: false };
    }
  }

  if (/离异|离婚/.test(s) && /不|拒|勿|不接受|不要/.test(s)) {
    return { category: 'marital_reject', target: '离异' };
  }
  if (/有孩|有孩子|带娃|子女/.test(s) && /不|拒|勿|不接受|不要/.test(s)) {
    return { category: 'children_reject' };
  }
  if (/冷暴力/.test(s)) return { category: 'behavior', keyword: '冷暴力' };
  if (/不诚实|撒谎|欺骗/.test(s)) return { category: 'behavior', keyword: '不诚实' };

  if (/对方需满足|必须|务必|一定要/.test(s)) {
    return { category: 'requirement', text: s };
  }

  return { category: 'generic', text: s };
}

function evaluateHabitAbsenceViolation(habit, ctx, opts = {}) {
  const kind = habit === 'smoking' ? ctx.fields.smokingKind : ctx.fields.drinkingKind;
  const fieldVal = ctx.fields[habit] || '';

  if (kind === 'none' || kind === null) {
    return {
      violated: false,
      confidence: kind === 'none' ? 96 : 72,
      method: 'habit-field',
      evidence: fieldVal || '未填写/无吸烟饮酒习惯',
    };
  }
  if (kind === 'occasional' || kind === 'social') {
    if (opts.tolerateOccasional) {
      return { violated: false, confidence: 74, method: 'habit-field', evidence: fieldVal };
    }
    return { violated: true, confidence: 82, method: 'habit-field', evidence: fieldVal };
  }
  return { violated: true, confidence: 96, method: 'habit-field', evidence: fieldVal };
}

function localContextHasNegation(text, keyword) {
  const n = normalizeText(text);
  const nk = normalizeText(keyword);
  const idx = n.indexOf(nk);
  if (idx < 0) return false;
  const before = n.slice(Math.max(0, idx - 8), idx);
  return /不|无|没|未|拒|勿|讨厌|忌/.test(before);
}

function evaluateBehaviorRedLine(keyword, ctx) {
  const n = ctx.text;
  const nk = normalizeText(keyword);
  if (!n.includes(nk) && !/冷暴力/.test(n) && keyword === '冷暴力') {
    return { violated: false, confidence: 78, method: 'behavior-absent' };
  }
  if (/冷暴力/.test(n) && keyword === '冷暴力') {
    if (localContextHasNegation(n, '冷暴力')) {
      return { violated: false, confidence: 90, method: 'behavior-self-reject' };
    }
    return { violated: true, confidence: 76, method: 'behavior-text', ambiguous: true };
  }
  if (/撒谎|欺骗|不诚实/.test(n)) {
    if (localContextHasNegation(n, '撒谎') || localContextHasNegation(n, '欺骗')) {
      return { violated: false, confidence: 88, method: 'behavior-self-reject' };
    }
    return { violated: true, confidence: 72, method: 'behavior-text', ambiguous: true };
  }
  return { violated: false, confidence: 65, method: 'behavior-unknown', ambiguous: true };
}

function evaluateRequirementRedLine(line, ctx) {
  const reqText = line.replace(/^对方需满足：?/, '').trim();
  const hit = matchRequirement(reqText, ctx);
  if (hit.matched && hit.confidence >= 65) {
    return { violated: false, confidence: hit.confidence, method: 'requirement-met', evidence: hit.evidence };
  }
  if (hit.matched === false || hit.confidence < 45) {
    return { violated: true, confidence: Math.max(70, 100 - (hit.confidence || 0)), method: 'requirement-miss' };
  }
  return { violated: false, confidence: 55, method: 'requirement-unknown', ambiguous: true };
}

function evaluateRedLineViolation(line, ctx) {
  const intent = parseRedLineIntent(line);

  switch (intent.category) {
    case 'habit_absence':
    case 'habit_forbidden':
      return evaluateHabitAbsenceViolation(intent.habit, ctx, {
        tolerateOccasional: intent.tolerateOccasional,
      });
    case 'marital_reject':
      return {
        violated: ctx.fields.marital === '离异',
        confidence: ctx.fields.marital === '离异' ? 94 : 92,
        method: 'marital-field',
        evidence: ctx.fields.marital,
      };
    case 'children_reject':
      return {
        violated: ctx.fields.childrenKind === 'has',
        confidence: ctx.fields.childrenKind === 'has' ? 92 : 90,
        method: 'children-field',
        evidence: ctx.fields.children,
      };
    case 'behavior':
      return evaluateBehaviorRedLine(intent.keyword, ctx);
    case 'requirement':
      return evaluateRequirementRedLine(intent.text || line, ctx);
    default:
      return { violated: false, confidence: 45, method: 'generic-defer', ambiguous: true };
  }
}

function matchRedLineLine(line, ctx) {
  const result = evaluateRedLineViolation(line, ctx);
  return {
    matched: result.violated,
    confidence: result.confidence,
    method: result.method,
    ambiguous: result.ambiguous,
    evidence: result.evidence,
  };
}

module.exports = {
  normalizeText,
  normalizeEducation,
  getEducationRank,
  normalizeIncome,
  getIncomeRank,
  normalizeMarital,
  classifySmoking,
  classifyDrinking,
  classifyChildren,
  findConceptGroup,
  conceptsEquivalent,
  inferRequirementFields,
  buildCandidateContext,
  matchRequirement,
  matchInText,
  matchOccupationPref,
  matchPersonalityPref,
  scoreMustHaveList,
  scoreNiceToHaveList,
  matchRedLineLine,
  parseRedLineIntent,
  evaluateRedLineViolation,
  evaluateHabitAbsenceViolation,
  EDUCATION_RANK,
  INCOME_RANK,
};
