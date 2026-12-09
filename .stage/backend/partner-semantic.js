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
  ['温柔', '体贴', '暖心', '温油', '细心', '会照顾人', '照顾人', '善解人意'],
  ['幽默', '风趣', '搞笑', '有趣', '逗比', '会聊天', '健谈', '会开玩笑'],
  ['成熟', '稳重', '靠谱', '踏实', '有担当', '责任感'],
  ['阳光', '开朗', '积极', '乐观', '正能量', '外向', '开朗乐观', '乐观开朗'],
  ['慢热', '内敛', '熟了话多', '被动', '安静', '不太主动', '内向', '社恐'],
  ['独立', '自主', '有主见', '不粘人', '边界感'],
  ['顾家', '家庭', '恋家', '以家为重', '家庭观念', '以家庭为重'],
  ['上进', '事业心', '有目标', '奋斗', '拼搏', '努力', '有追求', '事业型', '很拼', '提升自己', '持续学习', '学习提升', '进取', '自我提升'],
  ['浪漫', '仪式感', '情调', '会制造惊喜', '纪念日', '制造惊喜', '惊喜'],
  ['理性', '务实', '现实', '接地气', '讲逻辑'],
  ['细腻', '敏感', '共情', '体察', '会照顾情绪'],
  ['直球', '坦诚', '直接', '不绕弯', '表达清楚'],
  ['会沟通', '沟通', '愿意沟通', '沟通表达', '好好说话', '复盘', '解决问题'],
  ['佛系', '随和', '不内耗', '松弛', '好相处'],
  ['行动派', '执行力', '说干就干', '主动推进'],
  ['爱折腾', '探索', '好奇', '尝鲜', '喜欢新鲜事'],
  ['宅系', '宅家', '居家', '安静生活', '喜欢在家'],
  ['社交达人', '社交', '朋友多', '外向', '会来事'],
  ['情绪稳定', '平和', '不作', '脾气好', '稳定', '冷静', '很少发脾气', '不情绪化'],
  ['同频三观', '三观一致', '价值观一致', '价值坚守', '底线清晰', '边界清晰', '认真长期'],
  ['生活方式合拍', '作息规律', '生活节奏', '日常同频', '健康生活', '自律', '周末安排'],
  ['爱运动', '健身', '锻炼', '户外', '跑步', '打球'],
  ['文艺', '艺术', '读书', '阅读', '看电影', '电影', '音乐', '摄影', '看展', '拍照', '相机'],
  ['旅行', '旅游', '徒步', '骑行', '滑雪', '户外'],
  ['美食', '探店', '烹饪', '做饭', '下厨', '厨艺'],
  ['游戏', '打游戏', '桌游', '剧本杀', '二次元', '动漫'],
  ['宠物', '撸猫', '养猫', '养狗', '小动物', '养了一只猫', '养了猫', '养了一只狗', '养了狗', '铲屎官', '猫奴', '狗奴', '养宠物', '养宠', '养宠经验', '有养宠经验'],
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
  { fields: ['age'], patterns: [/年龄/, /\d{2}\s*岁/, /\d{2}\s*后/, /9\d后|8\d后|00后/, /(?:19|20)\d{2}\s*年/] },
  { fields: ['housing'], patterns: [/房/, /住房/, /买房/] },
  { fields: ['car'], patterns: [/车/, /代步/] },
];

/**
 * 文本归一化。该函数在匹配打分中是最高频操作（每次一对候选人会调用数百次），
 * 因此结果做有界缓存：纯函数、输入以短文本为主，重复率极高。
 */
const NORMALIZE_CACHE_MAX = 4096;
let normalizeCache = new Map();

function normalizeText(raw) {
  if (!raw) return '';
  const key = typeof raw === 'string' ? raw : String(raw);
  const cached = normalizeCache.get(key);
  if (cached !== undefined) return cached;
  const out = key
    .toLowerCase()
    .replace(/[\s\u3000]+/g, '')
    .replace(/[～~—\-_/|，,、；;。.!！?？'"“”‘’（）()【】\[\]]/g, '')
    .trim();
  if (normalizeCache.size >= NORMALIZE_CACHE_MAX) normalizeCache = new Map();
  normalizeCache.set(key, out);
  return out;
}

/** 预归一化概念组，避免每次 findConceptGroup 都重复跑正则 */
const CONCEPT_GROUPS_NORM = CONCEPT_GROUPS.map((group) => group.map((alias) => normalizeText(alias)));

/**
 * 语义规则层：中文表述千变万化，单靠同义词表会漏掉“晨跑/下厨/讲段子/滴酒不沾”等说法。
 * 每条规则给出“需求词”和“文本模式”，命中模式才算证据；普通规则会跳过被否定的命中。
 */
const SEMANTIC_RULES = [
  { key: 'pet', terms: ['养宠', '宠物', '有养宠经验', '养猫', '养狗'], patterns: [/养(了|着|过)?.{0,6}(猫|狗|宠物)/, /铲屎官|猫奴|狗奴|宠物/] },
  { key: 'cook', terms: ['会做饭', '做饭', '下厨'], patterns: [/下厨|做饭|厨艺|烹饪|烘焙/] },
  { key: 'sport', terms: ['爱运动', '运动'], patterns: [/晨跑|夜跑|跑步|健身|爬山|徒步|游泳|瑜伽|打球|运动|户外/] },
  { key: 'read', terms: ['爱读书', '读书', '阅读'], patterns: [/看书|读书|阅读|书单|一年读|本书/] },
  { key: 'photo', terms: ['会摄影', '摄影'], patterns: [/摄影|拍照|相机/] },
  { key: 'ritual', terms: ['懂仪式感', '仪式感'], patterns: [/仪式感|纪念日|惊喜/] },
  { key: 'family', terms: ['顾家'], patterns: [/顾家|家庭观念|重视家庭|以家庭为重|恋家/] },
  { key: 'humor', terms: ['有幽默感', '幽默'], patterns: [/幽默|搞笑|段子|会开玩笑|风趣/] },
  { key: 'ambitious', terms: ['有上进心', '上进'], patterns: [/上进|拼搏|很拼|提升自己|持续学习|学习提升|进取|事业心/] },
  { key: 'stable', terms: ['情绪稳定'], patterns: [/情绪稳定|很少发脾气|脾气好|不情绪化/] },
  { key: 'gentle', terms: ['温柔体贴', '温柔'], patterns: [/温柔|体贴|会照顾人|照顾人|细心/] },
  { key: 'sunny', terms: ['阳光开朗', '开朗'], patterns: [/阳光|开朗|乐观|外向/] },
  { key: 'quit_smoke', terms: ['不抽烟'], patterns: [/戒烟|已戒|不(碰|沾|抽|吸).{0,4}烟|从不(抽|吸)烟|烟酒不沾/], allowNegated: true },
  { key: 'no_drink', terms: ['不喝酒'], patterns: [/戒酒|滴酒不沾|不(喝|饮)酒|从不(喝|饮)酒|不碰烟酒|烟酒不沾/], allowNegated: true },
  { key: 'want_child', terms: ['想要孩子'], patterns: [/(想要?|希望|计划|打算).{0,8}(孩子|宝宝|小孩)/] },
  { key: 'no_child', terms: ['不要孩子'], patterns: [/丁克|不要孩子|不想要.{0,4}(孩子|小孩)|不打算.{0,4}(孩子|小孩)|不喜欢小孩/], allowNegated: true },
  { key: 'accept_ld', terms: ['接受异地'], patterns: [/(接受|可以|能|不介意).{0,4}异地|异地.{0,6}(可以|能接受|接受|没关系|无所谓)/] },
];

function isOtherDirectedClaim(text, index) {
  const before = text.slice(Math.max(0, index - 14), index);
  if (/(希望|要求|想找|寻找).{0,8}(对方|他|她|另一半|男生|女生|对象)/.test(before)) return true;
  if (/(希望找一个|想找个|找一个|找个)/.test(before)) return true;
  return false;
}

function collectRuleKeys(text) {
  const keys = [];
  for (const rule of SEMANTIC_RULES) {
    for (const pattern of rule.patterns) {
      const m = pattern.exec(text);
      if (!m) continue;
      if (!rule.allowNegated && isNegatedAt(text, m.index, m[0].length)) continue;
      if (isOtherDirectedClaim(text, m.index)) continue;
      keys.push(rule.key);
      break;
    }
  }
  return keys;
}

const REQ_RULE_CACHE_MAX = 2048;
let reqRuleCache = new Map();

function requirementRuleKeys(normalizedRequirement) {
  const cached = reqRuleCache.get(normalizedRequirement);
  if (cached !== undefined) return cached;
  const keys = [];
  for (const rule of SEMANTIC_RULES) {
    if (rule.terms.some((term) => conceptsEquivalentNormalized(normalizedRequirement, normalizeText(term)))) {
      keys.push(rule.key);
    }
  }
  if (reqRuleCache.size >= REQ_RULE_CACHE_MAX) reqRuleCache = new Map();
  reqRuleCache.set(normalizedRequirement, keys);
  return keys;
}

/* ---------------------------------------------------------------------------
 * 语义极性：中文里“不/没/未/无/别/勿/拒绝/不接受/一窍不通”会把肯定词反转。
 * 旧实现只做 includes，导致“从来不做饭”命中“会做饭”、“不接受异地”命中“接受异地”。
 * ------------------------------------------------------------------------- */
const NEG_PREFIX_END = /(不|没|没有|未|无|非|别|勿|拒绝|不接受|不能|不会|不喜欢|不想要|讨厌|反感|排斥|不太|不太会|不太能|不太想|不太爱|不怎么|并不|从不|从未|从来没有|不再|很少|极少|不常|不是很|不擅长|不太擅长|不够)$/;
const DOUBLE_NEG_END = /(不介意|不排斥|不反对|不拒绝|不否认|无所谓|都可以)$/;
const NEG_SUFFIX_START = /^(不接受|不喜欢|不可以|不行|没必要|免谈|勿扰|一窍不通|零基础|不会|不懂|不太懂|不了解|不太了解|不感兴趣|没兴趣|不想要|不打算|不愿意|不适合|很差|不好|糟糕|一般般)/;

function isNegatedAt(text, index, length) {
  const before = text.slice(Math.max(0, index - 14), index);
  const after = text.slice(index + length, index + length + 14);
  if (DOUBLE_NEG_END.test(before)) return false;
  if (NEG_PREFIX_END.test(before)) return true;
  // 中文常见结构“不太会讲/没有养过/不是很会”：否定词在前 5 字内
  if (/(不|没|没有|不太|不怎么|不是很|不擅长|很少|极少|不常|从未|拒绝|讨厌|反感).{0,5}$/.test(before)) return true;
  if (NEG_SUFFIX_START.test(after)) return true;
  return false;
}

/** 在文本中找词：区分“明确肯定”“明确否定”“完全没提到” */
function scanTerm(text, term) {
  const t = normalizeText(term);
  if (!t) return { mentioned: false, positive: false, negative: false, otherDirected: false };
  let idx = text.indexOf(t);
  let mentioned = false;
  let positive = false;
  let negative = false;
  let otherDirected = false;
  while (idx >= 0) {
    mentioned = true;
    if (isOtherDirectedClaim(text, idx)) {
      // “我希望找一个顾家的男生”描述的是择偶要求，不是本人特质
      otherDirected = true;
    } else if (isNegatedAt(text, idx, t.length)) {
      negative = true;
    } else {
      positive = true;
      break;
    }
    idx = text.indexOf(t, idx + t.length);
  }
  return { mentioned, positive, negative, otherDirected };
}

/** 去掉需求开头的否定词，得到被否定的核心词：“不抽烟”→“抽烟” */
function stripLeadingNegation(normalized) {
  return normalized
    .replace(/^不(接受|喜欢|想要|要|能|会|太|怎么|再)?/, '')
    .replace(/^(没|没有|未|无|非|别|勿|拒绝|讨厌|反感|排斥)/, '')
    .trim();
}

function isNegativeRequirement(normalized) {
  if (!normalized || normalized.length < 3) return false;
  const core = stripLeadingNegation(normalized);
  return core.length >= 2 && core !== normalized;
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

const INCOME_BRACKET_MAX_WAN = {
  '10 万以下': 10,
  '10～20 万': 20,
  '20～30 万': 30,
  '30～50 万': 50,
  '50～80 万': 80,
  '80 万以上': 999,
};

const INCOME_BRACKET_MIN_WAN = {
  '10 万以下': 0,
  '10～20 万': 10,
  '20～30 万': 20,
  '30～50 万': 30,
  '50～80 万': 50,
  '80 万以上': 80,
};

/** 解析最低收入要求（万元），支持「25」「25万」「20～30 万」等 */
function parseIncomeMinWan(raw) {
  const s = String(raw || '').trim();
  if (!s || s === '不限') return null;
  const direct = s.match(/^(\d+(?:\.\d+)?)\s*(?:万|w)?(?:\/年|以上|及以上|起)?$/i);
  if (direct) return parseFloat(direct[1]);
  const bracket = normalizeIncome(s);
  if (INCOME_BRACKET_MIN_WAN[bracket] != null) return INCOME_BRACKET_MIN_WAN[bracket];
  const digits = normalizeText(s).match(/(\d+(?:\.\d+)?)/);
  if (digits) return parseFloat(digits[1]);
  return null;
}

function getIncomeBracketMaxWan(raw) {
  const bracket = normalizeIncome(raw);
  if (INCOME_BRACKET_MAX_WAN[bracket] != null) return INCOME_BRACKET_MAX_WAN[bracket];
  return null;
}

/** 对方 declared 收入是否满足最低要求（万元） */
function isOpenIncomePreference(raw) {
  const s = String(raw || '').trim();
  if (!s) return true;
  if (s === '不限') return true;
  return /不限|皆可|没要求|无要求/u.test(s);
}

function incomeMeetsMinimum(candidateIncome, requiredMin) {
  if (!requiredMin || isOpenIncomePreference(requiredMin)) return null;
  if (!String(candidateIncome || '').trim()) return null;
  const reqWan = parseIncomeMinWan(requiredMin);
  if (reqWan != null) {
    const candMax = getIncomeBracketMaxWan(candidateIncome);
    if (candMax != null) return candMax >= reqWan;
  }
  const cRank = getIncomeRank(candidateIncome);
  const rRank = getIncomeRank(requiredMin);
  if (!rRank) return conceptsEquivalent(candidateIncome, requiredMin);
  if (!cRank) return false;
  return cRank >= rRank;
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

/** 归一化词 → 概念组下标。匹配中同一批偏好词会被成百上千次查询，必须缓存。 */
const CONCEPT_INDEX_CACHE_MAX = 8192;
let conceptIndexCache = new Map();
const CONCEPT_ALIAS_EXACT = new Map();
for (let i = 0; i < CONCEPT_GROUPS_NORM.length; i++) {
  for (const alias of CONCEPT_GROUPS_NORM[i]) {
    if (alias && !CONCEPT_ALIAS_EXACT.has(alias)) CONCEPT_ALIAS_EXACT.set(alias, i);
  }
}

function findConceptGroupIndex(normalizedTerm) {
  const n = normalizedTerm;
  if (!n || n.length < 2) return -1;
  const cached = conceptIndexCache.get(n);
  if (cached !== undefined) return cached;

  let idx = CONCEPT_ALIAS_EXACT.has(n) ? CONCEPT_ALIAS_EXACT.get(n) : -1;
  if (idx < 0) {
    for (let i = 0; i < CONCEPT_GROUPS.length; i++) {
      const normalizedAliases = CONCEPT_GROUPS_NORM[i];
      for (let j = 0; j < normalizedAliases.length; j++) {
        const na = normalizedAliases[j];
        if (!na) continue;
        if (n.includes(na) || na.includes(n)) { idx = i; break; }
      }
      if (idx >= 0) break;
    }
  }
  if (conceptIndexCache.size >= CONCEPT_INDEX_CACHE_MAX) conceptIndexCache = new Map();
  conceptIndexCache.set(n, idx);
  return idx;
}

function findConceptGroup(term) {
  const idx = findConceptGroupIndex(normalizeText(term));
  return idx >= 0 ? CONCEPT_GROUPS[idx] : null;
}

function conceptsEquivalentNormalized(na, nb) {
  if (!na || !nb) return false;
  if (na === nb || na.includes(nb) || nb.includes(na)) return true;
  const ga = findConceptGroupIndex(na);
  if (ga < 0) return false;
  return ga === findConceptGroupIndex(nb);
}

function conceptsEquivalent(a, b) {
  return conceptsEquivalentNormalized(normalizeText(a), normalizeText(b));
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

/**
 * 候选人语义上下文缓存：一次匹配中同一候选人会被所有异性反复打分，
 * 上下文（分词 + 归一化 + 长文本拼接）只依赖会员资料，可按对象缓存。
 * 每次匹配任务开始调用 resetCandidateContextCache()，避免跨任务读到旧资料。
 */
let candidateContextCache = new WeakMap();

function resetCandidateContextCache() {
  candidateContextCache = new WeakMap();
}

function resolveAge(profile = {}) {
  const birthYear = parseInt(profile.birthYear, 10);
  if (Number.isFinite(birthYear) && birthYear > 1900) {
    return new Date().getFullYear() - birthYear;
  }
  const age = parseInt(profile.age, 10);
  return Number.isFinite(age) && age > 0 ? age : null;
}

function buildCandidateContext(member) {
  if (member && typeof member === 'object') {
    const cached = candidateContextCache.get(member);
    if (cached) return cached;
  }
  const p = member.profile || {};
  const v = member.values || {};
  const meta = member.meta || {};
  const tags = [
    ...(v.personalityTags || []),
    ...(Array.isArray(meta.coalChatTags) ? meta.coalChatTags : []),
    ...tokenizeFreeText(v.personalityDesc),
    ...tokenizeFreeText(v.hobbies),
    ...tokenizeFreeText(v.loveView),
    ...tokenizeFreeText(v.lifePhilosophy),
    ...tokenizeFreeText(v.worldView),
    ...tokenizeFreeText(v.loveLanguage),
    ...tokenizeFreeText(v.conflictStyle),
    ...tokenizeFreeText(v.familyBoundary),
    ...tokenizeFreeText(v.moneyStyle),
    ...tokenizeFreeText(v.loveExperience),
    ...tokenizeFreeText(v.sincerityStyle),
    ...tokenizeFreeText(v.relationshipInsight),
    ...tokenizeFreeText(v.idealRelationship),
    ...tokenizeFreeText(v.communicationPace),
    ...tokenizeFreeText(v.feelsLovedDesc),
    ...tokenizeFreeText(v.feelsInsecureDesc),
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
    age: resolveAge(p),
    birthYear: String(p.birthYear || '').trim(),
  };

  const fieldTexts = Object.entries(fields)
    .filter(([k]) => !k.endsWith('Rank') && !k.endsWith('Kind') && k !== 'age' && k !== 'birthYear')
    .map(([, val]) => val)
    .filter(Boolean);

  const text = normalizeText([...fieldTexts, ...tags].join(' '));

  const ctx = {
    fields,
    tags,
    text,
    rawTags: v.personalityTags || [],
    // 预归一化标签，matchInText 的标签遍历会反复用到
    normTags: tags.map((tag) => normalizeText(tag)).filter(Boolean),
    ruleTags: collectRuleKeys(text),
  };
  if (member && typeof member === 'object') candidateContextCache.set(member, ctx);
  return ctx;
}

function tagNegatedForRequirement(tagNorm, reqNorm, groupIdx) {
  const terms = [reqNorm];
  if (groupIdx >= 0) terms.push(...(CONCEPT_GROUPS_NORM[groupIdx] || []));
  let sawNegative = false;
  for (const term of terms) {
    if (!term) continue;
    const scan = scanTerm(tagNorm, term);
    if (scan.positive) return false;
    if (scan.negative || scan.otherDirected) sawNegative = true;
  }
  return sawNegative;
}

function matchInText(requirement, ctx) {
  const req = String(requirement || '').trim();
  if (!req) return { matched: false, confidence: 0, method: 'empty' };

  const nr = normalizeText(req);
  const tags = ctx.tags || [];
  const normTags = ctx.normTags || tags.map((t) => normalizeText(t));
  const negativeReq = isNegativeRequirement(nr);
  const core = negativeReq ? stripLeadingNegation(nr) : nr;
  const reqRuleKeys = requirementRuleKeys(nr);
  if (reqRuleKeys.length) {
    const hitRule = reqRuleKeys.find((key) => (ctx.ruleTags || []).includes(key));
    if (hitRule) {
      return { matched: true, confidence: 90, method: 'semantic-rule', rule: hitRule };
    }
  }

  // “不抽烟 / 不要孩子 / 不粘人”这类否定式需求：命中肯定表述=冲突，命中否定表述=满足
  if (negativeReq) {
    const scan = scanTerm(ctx.text, core);
    const tagHasCore = tags.some((tag, i) => conceptsEquivalentNormalized(core, normTags[i]));
    if (scan.positive || tagHasCore) {
      return { matched: false, confidence: 90, method: 'negated-conflict', conflict: true, term: core };
    }
    if (scan.negative) {
      return { matched: true, confidence: 90, method: 'negation', term: core };
    }
    if (/烟/.test(core) && /戒烟|已戒|戒了|戒掉|不再抽/.test(ctx.text)) {
      return { matched: true, confidence: 86, method: 'quit-smoking', term: core };
    }
    if (/酒/.test(core) && /戒酒|已戒|戒了|不再喝/.test(ctx.text)) {
      return { matched: true, confidence: 84, method: 'quit-drinking', term: core };
    }
    return { matched: false, confidence: 35, method: 'unknown-negative' };
  }

  if (nr.includes('异地')) {
    const rejectLd = /(不接受|不能接受|不太能接受|不太接受|无法接受|难以接受|拒绝|不喜欢).{0,4}异地|异地.{0,4}(不接受|不能接受|不太能接受|拒绝|不喜欢)/.test(ctx.text);
    const acceptLd = /(接受|可以|能|不介意).{0,4}异地|异地.{0,4}(可以|能接受|接受)/.test(ctx.text);
    if (rejectLd) {
      return { matched: false, confidence: 90, method: 'negated-long-distance', conflict: true };
    }
    if (acceptLd) return { matched: true, confidence: 88, method: 'long-distance' };
  }

  const groupIdx = findConceptGroupIndex(nr);
  let negatedTerm = '';
  if (groupIdx >= 0) {
    const normalizedAliases = CONCEPT_GROUPS_NORM[groupIdx] || [];
    for (const na of normalizedAliases) {
      if (!na) continue;
      const scan = scanTerm(ctx.text, na);
      if (scan.positive) {
        return { matched: true, confidence: 92, method: 'concept', term: na };
      }
      if (scan.negative) negatedTerm = na;
    }
    for (let i = 0; i < tags.length; i++) {
      if (conceptsEquivalentNormalized(nr, normTags[i]) && !tagNegatedForRequirement(normTags[i], nr, groupIdx)) {
        return { matched: true, confidence: 90, method: 'concept-tag', term: tags[i] };
      }
    }
  }

  const direct = nr ? scanTerm(ctx.text, nr) : { mentioned: false, positive: false, negative: false };
  if (direct.positive) {
    return { matched: true, confidence: 85, method: 'substring' };
  }
  if (direct.negative) {
    return { matched: false, confidence: 88, method: 'negated-substring', conflict: true, term: nr };
  }
  if (negatedTerm) {
    return { matched: false, confidence: 88, method: 'negated-concept', conflict: true, term: negatedTerm };
  }

  for (let i = 0; i < tags.length; i++) {
    if (conceptsEquivalentNormalized(nr, normTags[i]) && !tagNegatedForRequirement(normTags[i], nr, groupIdx)) {
      return { matched: true, confidence: 82, method: 'tag', term: tags[i] };
    }
  }

  let best = 0;
  let bestTerm = '';
  for (const part of tokenizeFreeText(req)) {
    for (const tag of [...tags, ...Object.values(ctx.fields)]) {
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
    // 模糊命中也要过极性检查：避免“不抽烟”被“抽烟”反向命中
    const scan = scanTerm(ctx.text, bestTerm);
    const reqScan = nr ? scanTerm(bestTerm, nr) : { mentioned: false, positive: false, negative: false, otherDirected: false };
    if (scan.negative || reqScan.negative) {
      return { matched: false, confidence: Math.max(best, 80), method: 'negated-fuzzy', conflict: true, term: bestTerm };
    }
    if (scan.otherDirected || reqScan.otherDirected) {
      return { matched: false, confidence: best, method: 'other-directed', term: bestTerm };
    }
    if (!scan.mentioned && !reqScan.positive && !tags.some((t) => conceptsEquivalent(normalizeText(t), normalizeText(bestTerm)))) {
      return { matched: false, confidence: best, method: 'none' };
    }
    return { matched: true, confidence: best, method: 'fuzzy', term: bestTerm };
  }
  return { matched: false, confidence: best, method: 'none' };
}

function parseHeightNumber(raw) {
  const n = parseInt(String(raw || '').replace(/[^\d]/g, ''), 10);
  return Number.isFinite(n) && n >= 120 && n <= 230 ? n : null;
}

/** “175以上 / 170-180 / 175左右 / 175cm” 等身高需求 */
function matchHeightRequirement(req, candidateHeight) {
  const nums = [...String(req).matchAll(/(\d{2,3})/g)]
    .map((m) => parseInt(m[1], 10))
    .filter((n) => n >= 140 && n <= 220);
  if (!nums.length) return null;
  const height = parseHeightNumber(candidateHeight);
  if (!height) return { matched: false, confidence: 40, field: 'height', evidence: '', unknown: true };
  if (nums.length >= 2) {
    const min = Math.min(...nums);
    const max = Math.max(...nums);
    return {
      matched: height >= min && height <= max,
      confidence: 94,
      field: 'height',
      evidence: `${height}cm`,
      conflict: !(height >= min && height <= max),
    };
  }
  const target = nums[0];
  if (/以下|以内|不超过/.test(req)) {
    return { matched: height <= target, confidence: 93, field: 'height', evidence: `${height}cm`, conflict: height > target };
  }
  if (/以上|及以上|起|不低于|至少/.test(req)) {
    return { matched: height >= target, confidence: 94, field: 'height', evidence: `${height}cm`, conflict: height < target };
  }
  const ok = Math.abs(height - target) <= 3;
  return { matched: ok, confidence: 86, field: 'height', evidence: `${height}cm`, conflict: !ok };
}

/** “90后 / 1992年 / 28-32岁 / 30岁左右 / 30以上” 等年龄需求 */
function matchAgeRequirement(req, fields) {
  const birthYear = parseInt(fields.birthYear, 10);
  const age = Number.isFinite(fields.age) ? fields.age : null;
  const explicitYear = String(req).match(/(19|20)\d{2}/);
  if (explicitYear && Number.isFinite(birthYear)) {
    const target = parseInt(explicitYear[0], 10);
    const ok = birthYear === target;
    return { matched: ok, confidence: 94, field: 'age', evidence: `${birthYear}年出生`, conflict: !ok };
  }
  const decade = String(req).match(/(\d{2})\s*后/);
  if (decade) {
    const n = parseInt(decade[1], 10);
    const start = 1900 + n;
    const end = start + 9;
    if (!Number.isFinite(birthYear)) {
      return { matched: false, confidence: 38, field: 'age', evidence: '', unknown: true };
    }
    const ok = birthYear >= start && birthYear <= end;
    return { matched: ok, confidence: 92, field: 'age', evidence: `${birthYear}年出生`, conflict: !ok };
  }

  const nums = [...String(req).matchAll(/(\d{2})(?=\s*岁|\s*[-~至到]\s*\d{2})/g)]
    .map((m) => parseInt(m[1], 10))
    .filter((n) => n >= 18 && n <= 70);
  if (!nums.length || age == null) return null;
  if (nums.length >= 2) {
    const min = Math.min(...nums);
    const max = Math.max(...nums);
    const ok = age >= min && age <= max;
    return { matched: ok, confidence: 93, field: 'age', evidence: `${age}岁`, conflict: !ok };
  }
  const target = nums[0];
  if (/以下|以内|不超过/.test(req)) {
    return { matched: age <= target, confidence: 92, field: 'age', evidence: `${age}岁`, conflict: age > target };
  }
  if (/以上|及以上|起|不低于|至少/.test(req)) {
    return { matched: age >= target, confidence: 93, field: 'age', evidence: `${age}岁`, conflict: age < target };
  }
  const ok = Math.abs(age - target) <= 3;
  return { matched: ok, confidence: 84, field: 'age', evidence: `${age}岁`, conflict: !ok };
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
      if (minMatch) {
        return { matched: false, confidence: 94, field: 'education', evidence: f.education, conflict: true };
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
      if (minMatch) {
        return { matched: false, confidence: 92, field: 'income', evidence: f.income, conflict: true };
      }
    }
  }

  if (targetFields.includes('height')) {
    const heightHit = matchHeightRequirement(req, f.height);
    if (heightHit) return heightHit;
  }

  if (targetFields.includes('age')) {
    const ageHit = matchAgeRequirement(req, f);
    if (ageHit) return ageHit;
  }

  if (targetFields.includes('smoking')) {
    const wantNone = isNegativeRequirement(normalizeText(req)) || /拒绝|戒|从不/.test(req);
    if (wantNone) {
      if (f.smokingKind === 'none') {
        return { matched: true, confidence: 96, field: 'smoking', evidence: f.smoking };
      }
      if (f.smokingKind) {
        return { matched: false, confidence: 94, field: 'smoking', evidence: f.smoking, conflict: true };
      }
    } else if (f.smokingKind && f.smokingKind !== 'none') {
      return { matched: true, confidence: 80, field: 'smoking', evidence: f.smoking };
    }
  }

  if (targetFields.includes('drinking')) {
    const wantNone = isNegativeRequirement(normalizeText(req)) || /拒绝|戒|从不/.test(req);
    if (wantNone) {
      if (f.drinkingKind === 'none') {
        return { matched: true, confidence: 96, field: 'drinking', evidence: f.drinking };
      }
      if (f.drinkingKind) {
        return { matched: false, confidence: 92, field: 'drinking', evidence: f.drinking, conflict: true };
      }
    } else if (f.drinkingKind && f.drinkingKind !== 'none') {
      return { matched: true, confidence: 80, field: 'drinking', evidence: f.drinking };
    }
  }

  if (targetFields.includes('marital')) {
    const wantSingle = /未婚|单身|未结/.test(req);
    const rejectDivorce = /不要离|不接受离|拒离/.test(req);
    if (wantSingle) {
      if (f.marital === '未婚') {
        return { matched: true, confidence: 95, field: 'marital', evidence: f.marital };
      }
      if (f.marital) {
        return { matched: false, confidence: 92, field: 'marital', evidence: f.marital, conflict: true };
      }
    }
    if (rejectDivorce) {
      if (f.marital === '离异') {
        return { matched: false, confidence: 94, field: 'marital', evidence: f.marital, conflict: true };
      }
      if (f.marital) {
        return { matched: true, confidence: 92, field: 'marital', evidence: f.marital };
      }
    }
    if (conceptsEquivalent(req, f.marital)) {
      return { matched: true, confidence: 90, field: 'marital', evidence: f.marital };
    }
  }

  if (targetFields.includes('children')) {
    const reqText = ctx.text || '';
    const childScan = scanTerm(reqText, '孩子');
    const otherDirectedChild = childScan.otherDirected;
    const noChild = /不要孩子|不想要孩子|不打算要孩子|不计划要孩子|丁克|不育|不接受.*孩/.test(req)
      || (isNegativeRequirement(normalizeText(req)) && /孩子/.test(req));
    const wantsChild = !noChild && /想要.*孩子|要孩子|希望.*孩子|计划.*孩子|想生育/.test(req);

    if (wantsChild) {
      if (otherDirectedChild) {
        return { matched: false, confidence: 40, field: 'children', evidence: '描述的是对方生育要求', otherDirected: true };
      }
      if (/丁克|不要孩子|不想要孩子|不打算要孩子|不计划要孩子/.test(reqText)) {
        return { matched: false, confidence: 92, field: 'children', evidence: '丁克/不想要孩子', conflict: true };
      }
      if (/想要.*孩子|要孩子|希望.*孩子|计划.*孩子|喜欢小孩/.test(reqText)) {
        return { matched: true, confidence: 88, field: 'children', evidence: '表达想要孩子' };
      }
    }
    if (noChild) {
      if (otherDirectedChild) {
        return { matched: false, confidence: 40, field: 'children', evidence: '描述的是对方生育要求', otherDirected: true };
      }
      if (/有.*孩子|带娃|已经有.*孩子|两个孩子|一个孩子/.test(reqText)) {
        return { matched: false, confidence: 90, field: 'children', evidence: '已有孩子', conflict: true };
      }
      if (/丁克|不要孩子|不想要孩子|不打算要|不计划要/.test(reqText) || f.childrenKind === 'none') {
        return { matched: true, confidence: 90, field: 'children', evidence: f.children || '明确不要孩子' };
      }
    }

    const wantNone = /无孩|没孩|未育|丁克|不要孩|不接受孩/.test(req);
    const wantHas = /有孩|带娃|接受孩/.test(req);
    if (wantNone && f.childrenKind === 'none') {
      return { matched: true, confidence: 94, field: 'children', evidence: f.children };
    }
    if (wantNone && f.childrenKind === 'has') {
      return { matched: false, confidence: 92, field: 'children', evidence: f.children, conflict: true };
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
  parseIncomeMinWan,
  getIncomeBracketMaxWan,
  incomeMeetsMinimum,
  normalizeMarital,
  classifySmoking,
  classifyDrinking,
  classifyChildren,
  findConceptGroup,
  conceptsEquivalent,
  inferRequirementFields,
  buildCandidateContext,
  resetCandidateContextCache,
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
