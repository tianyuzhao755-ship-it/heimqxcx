const STEPS = [
  {
    id: "step1",
    title: "基础联系",
    short: "联系",
    headline: "嘿，新朋友 👋",
    copy: "先从「你是谁」开始——选好煤球频率后，后面的问题会按你的目标展开"
  },
  {
    id: "step4",
    title: "三观与人格",
    short: "三观",
    priority: true,
    headline: "煤球匹配核心",
    copy: "条件可以商量，三观得先对得上 —— 这是煤球判断是否「同频」的第一依据 🔥"
  },
  {
    id: "step5",
    title: "生活方式",
    short: "生活",
    priority: true,
    headline: "日常能不能同频",
    copy: "爱好与日常习惯 —— 几句话，比一百个硬性标签更有温度 💛"
  },
  {
    id: "step2",
    title: "身体与城市",
    short: "门槛",
    headline: "基础门槛",
    copy: "这些是匹配的基础参考项，填清楚即可 —— 煤球更在意你前面说的三观与生活方式 📍"
  },
  {
    id: "step3",
    title: "职业与生活",
    short: "职业",
    headline: "基础门槛",
    copy: "收入与资产是现实参考，但同频的节奏感比标签更重要 💼"
  },
  {
    id: "step6",
    title: "规划与同频期待",
    short: "规划",
    headline: "相处规划",
    copy: "先想清楚你要怎样的同频，再补充基础门槛 —— 不将就，也不等完美 💫"
  }
];

const seekingMode = require("./seeking-mode");

const TAG_LIMITS = {
  personalityTags: 5,
  hobbyTags: 6,
  partnerPersonalityTags: 5,
  niceToHaveTags: 4,
  appearanceTypePrefs: 3,
  loveLanguage: 3,
  conflictStyle: 2,
  socialPrefTags: 3,
  duoCommModeTags: 4,
  socialAvoidTags: 5,
  /** 对方单位性质：可选全部选项，不设数量上限（实际上限为选项个数） */
  partnerOccupationPrefs: 99
};

const PARTNER_PREFS_MIN_COUNT = 1;

const PERSONALITY_TAGS = [
  "慢热", "外向", "独立", "顾家", "事业心",
  "浪漫", "理性", "幽默", "细腻", "直球",
  "佛系", "行动派", "爱折腾", "宅系", "社交达人"
];

const PARTNER_PERSONALITY_TAGS = [
  "温柔体贴", "幽默风趣", "成熟稳重", "阳光开朗", "独立自主",
  "顾家型", "事业型", "浪漫型", "理性务实", "慢热内敛",
  "直球型", "情绪稳定", "有上进心", "爱运动", "文艺气质"
];

const NICE_TO_HAVE_TAGS = [
  "会做饭", "有幽默感", "顾家", "爱运动", "爱旅行", "会沟通",
  "同频三观", "生活方式合拍",
  "爱探店", "会摄影", "爱读书", "懂仪式感", "有养宠经验", "擅长期规划"
];

/** 旧版加分项文案 → 当前选项 */
const LEGACY_NICE_TO_HAVE_MAP = {
  会做菜: "会做饭",
  喜欢旅行: "爱旅行",
  喜欢运动: "爱运动",
  幽默: "有幽默感",
  幽默感: "有幽默感",
  沟通好: "会沟通",
  三观合拍: "同频三观",
  生活合拍: "生活方式合拍"
};

const HOBBY_OPTIONS = [
  "健身", "跑步", "瑜伽", "徒步", "骑行", "游泳", "羽毛球", "篮球",
  "摄影", "旅行", "探店", "美食", "烹饪", "阅读", "电影", "音乐", "看展",
  "画画", "手工", "打游戏", "剧本杀", "桌游", "撸猫", "养狗", "滑雪"
];

const SOCIAL_PREF_OPTIONS = [
  "安静走心",
  "深度沟通",
  "热闹玩乐",
  "新奇体验",
  "运动活力",
  "休闲放松"
];

const DUO_COMM_MODE_OPTIONS = [
  "直球表达，有话直说不内耗",
  "慢热型，需要长时间慢慢熟悉",
  "注重仪式感，过节喜欢小惊喜",
  "出现矛盾不冷战，当天解决问题",
  "喜欢互相调侃、搞笑互怼的相处氛围",
  "偏细腻敏感，需要多情绪安抚",
  "独立感强，保留各自私人空间"
];

const SOCIAL_AVOID_OPTIONS = [
  "长时间无效尬聊",
  "临时突然约见面",
  "多人大型局社恐不适",
  "喝酒应酬式饭局",
  "高强度熬夜局"
];

const LOVE_LANGUAGE_OPTIONS = [
  "肯定言词", "精心时刻", "接受礼物", "服务行动", "肢体接触"
];

const CONFLICT_STYLE_OPTIONS = [
  "当下沟通清楚", "先各自冷静", "优先安抚情绪", "优先解决问题", "不喜欢反复争论"
];

const FEMALE_APPEARANCE_PREFS = [
  "甜美可爱型", "知性干练型", "清纯气质型", "温婉淑女型", "时尚精致型", "运动活力型"
];

const MALE_APPEARANCE_PREFS = [
  "阳光清爽型", "成熟稳重型", "儒雅斯文型", "运动健硕型", "硬朗有型型", "文艺清新型"
];

/** 与登记表一致，并兼容后端 employment-type 规范化后的取值（如 编制） */
const EMPLOYMENT_OPTIONS = [
  "学生",
  "待业",
  "私企",
  "国企",
  "外企",
  "事业单位",
  "公务员",
  "编制",
  "体制内",
  "体制外",
  "自主创业",
  "其他"
];

/** 标签「不限」：与其它选项互斥（对方单位性质 / 期待颜值类型） */
const TAG_EXCLUSIVE_UNLIMITED = "不限";
/** 对方单位性质偏好：含「不限」（与 H5 PREF_OPTIONS 一致） */
const PARTNER_OCCUPATION_OPTIONS = [TAG_EXCLUSIVE_UNLIMITED, ...EMPLOYMENT_OPTIONS];
TAG_LIMITS.partnerOccupationPrefs = EMPLOYMENT_OPTIONS.length;
/** @deprecated 使用 TAG_EXCLUSIVE_UNLIMITED */
const PARTNER_OCCUPATION_EXCLUSIVE = TAG_EXCLUSIVE_UNLIMITED;

/** 后端 normalizeEmploymentType 后常见值 → 表单可选项 */
const INDUSTRY_FILL_ALIASES = {
  编制: "公务员",
  体制内: "体制内",
  体制外: "体制外",
  其他: "其他"
};

const BIRTH_MONTH_OPTIONS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"];

/** 煤球会员登记允许年龄：18～41 岁（按当前年份动态算出生年） */
const QUICK_REGISTER_MIN_AGE = 18;
const QUICK_REGISTER_MAX_AGE = 41;

function getBirthYearRange(options) {
  options = options || {};
  const minAge = options.minAge != null ? options.minAge : QUICK_REGISTER_MIN_AGE;
  const maxAge = options.maxAge != null ? options.maxAge : QUICK_REGISTER_MAX_AGE;
  const nowY = new Date().getFullYear();
  return {
    minYear: nowY - maxAge,
    maxYear: nowY - minAge,
    minAge,
    maxAge
  };
}

/**
 * 出生年份选项：默认对应 18～41 岁，随当前年自动变化
 * @param {{ minAge?: number, maxAge?: number }} [options]
 */
function buildBirthYearOptions(options) {
  const { minYear, maxYear } = getBirthYearRange(options);
  const years = [];
  for (let y = maxYear; y >= minYear; y -= 1) years.push(String(y));
  return years;
}

function isBirthYearInAllowedRange(birthYear, options) {
  const y = parseInt(birthYear, 10);
  if (!y) return false;
  const { minYear, maxYear } = getBirthYearRange(options);
  return y >= minYear && y <= maxYear;
}

const SELECT = {
  seekingType: seekingMode.seekingSelectList(),
  gender: ["", "男", "女"],
  education: ["", "博士", "硕士", "本科", "大专", "高中及以下"],
  income: ["", "10 万以下", "10～20 万", "20～30 万", "30～50 万", "50～80 万", "80 万以上"],
  workPace: [
    "",
    "规律稳定，较少加班",
    "偶有加班或出差",
    "经常加班或出差",
    "创业或高波动节奏"
  ],
  careerLovePriority: [
    "",
    "事业阶段优先",
    "感情与生活优先",
    "两者尽量平衡",
    "看阶段灵活调整"
  ],
  nearTermFocus: [
    "",
    "深耕本地，稳定发展",
    "可能工作调动或城市变化",
    "希望尽快稳定成家",
    "创业或事业冲刺期",
    "先提升自己，再谈长期"
  ],
  marital: ["", "未婚", "离异", "丧偶"],
  children: ["", "无", "有（不同住）", "有（同住）"],
  housing: ["", "自有", "与父母同住", "租房", "计划购房"],
  car: ["", "无", "有", "计划购买"],
  smoking: ["", "不吸烟", "偶尔", "经常"],
  drinking: ["", "不喝", "社交场合", "经常"],
  sleepSchedule: ["", "早睡早起", "正常作息", "夜猫子"],
  dietHabit: ["", "清淡饮食", "均衡饮食", "重口味", "偏素食"],
  fitnessHabit: ["", "经常运动", "偶尔运动", "很少运动"],
  petAttitude: ["", "喜欢宠物", "可以接受", "不喜欢"],
  socialHabit: ["", "爱宅家", "爱社交", "均衡型"],
  socialMeetupPref: [
    "",
    "优先两人单独派对",
    "优先 3-5 人小团体聚会",
    "优先 多人团体聚会",
    "均可，看情况安排"
  ],
  onlineSocialStyle: [
    "",
    "喜欢日常碎片化闲聊，随时分享琐事",
    "佛系极简，有事说事，不闲聊尬聊",
    "偏爱发语音条，不爱打长文字",
    "习惯简短文字 + 表情包回复",
    "喜欢偶尔视频通话、语音长聊",
    "白天各自忙碌，只睡前固定简单聊天",
    "不爱线上长时间聊天，更倾向线下见面沟通"
  ],
  datingSpendStyle: [
    "",
    "全程 AA 制",
    "轮流买单",
    "大额分摊，小额不计较",
    "男方主要承担"
  ],
  mbti: ["", "INTJ", "INTP", "ENTJ", "ENTP", "INFJ", "INFP", "ENFJ", "ENFP", "ISTJ", "ISFJ", "ESTJ", "ESFJ", "ISTP", "ISFP", "ESTP", "ESFP"],
  acceptLongDistance: ["", "可以", "短期可以", "不接受"],
  wantChildren: ["", "想要", "不想要", "看情况", "已有"],
  familyBoundary: ["", "小家庭自己做决定", "尊重父母但保持边界", "愿意多听父母意见", "边界越清晰越好", "看具体事情沟通"],
  moneyStyle: ["", "共同规划大账", "各自独立管理", "重大支出一起商量", "谁擅长谁多负责", "舒服开心更重要"],
  loveExperience: ["", "尚未认真恋爱过", "有过短暂恋爱", "有过稳定恋爱", "有过较长恋爱经历"],
  sincerityStyle: ["", "坦诚直接，说到做到", "慢慢了解，用行动证明", "重视承诺与边界", "先做朋友，再谈认真"],
  communicationPace: [
    "",
    "喜欢高频聊天，有事没事都想分享",
    "适度交流，看感觉与双方状态",
    "见面交流为主，文字不多也正常",
    "文字慢热但认真，不喜欢敷衍回复"
  ],
  partnerEducationMin: ["不限", "博士", "硕士", "本科", "大专", "高中及以下"],
  partnerCityPref: ["", "同城", "同省", "不限"],
  acceptMaritalHistory: ["", "不限", "仅未婚", "未婚或离异"],
  acceptPartnerChildren: ["", "看情况", "接受", "不接受"],
  smokingTolerance: ["", "不限", "不接受", "偶尔可"],
  drinkingTolerance: ["", "不限", "不接受", "社交可"],
  sleepSchedulePref: ["", "不限", "早睡早起", "正常作息", "夜猫子可接受"],
  dietHabitPref: ["", "不限", "清淡饮食", "均衡饮食", "重口味可接受"],
  fitnessHabitPref: ["", "不限", "经常运动", "偶尔运动", "很少运动也可"],
  petAttitudePref: ["", "不限", "喜欢宠物", "可以接受", "不喜欢宠物"],
  socialHabitPref: ["", "不限", "爱宅家", "爱社交", "均衡型"],
  partnerHousingPref: ["", "不限", "自有", "与父母同住亦可", "租房可接受", "计划购房可"],
  partnerCarPref: ["", "不限", "须有", "无也可", "计划购买可"]
};

const PARTNER_INCOME_PRESET_WAN = [10, 15, 20, 25, 30, 40, 50, 80];

const INCOME_BRACKET_LEGACY_WAN = {
  "10 万以下": 10,
  "10～20 万": 10,
  "20～30 万": 20,
  "30～50 万": 30,
  "50～80 万": 50,
  "80 万以上": 80
};

function sanitizePartnerIncomeWanInput(raw) {
  let s = String(raw || "").replace(/[^\d.]/g, "");
  const dot = s.indexOf(".");
  if (dot >= 0) {
    s = s.slice(0, dot + 1) + s.slice(dot + 1).replace(/\./g, "");
  }
  return s;
}

function getPartnerIncomeMinWanNumber(wanRaw) {
  const n = parseFloat(String(wanRaw || "").trim());
  return Number.isFinite(n) && n > 0 ? n : null;
}

function parseStoredPartnerIncomeMinWan(raw) {
  if (!raw || raw === "不限") return "";
  const s = String(raw).trim();
  const m = s.match(/^(\d+(?:\.\d+)?)/);
  if (m) return m[1];
  if (INCOME_BRACKET_LEGACY_WAN[s] != null) return String(INCOME_BRACKET_LEGACY_WAN[s]);
  return "";
}

function formatPartnerIncomeMinForSubmit(wanRaw) {
  const n = getPartnerIncomeMinWanNumber(wanRaw);
  if (n == null) return "";
  return `${n}万`;
}

function buildPartnerIncomePresetLabels() {
  return ["请选择", ...PARTNER_INCOME_PRESET_WAN.map((w) => `${w} 万`)];
}

function partnerIncomePresetIndexFromWan(wanRaw) {
  const n = getPartnerIncomeMinWanNumber(wanRaw);
  if (n == null) return 0;
  const idx = PARTNER_INCOME_PRESET_WAN.indexOf(n);
  return idx >= 0 ? idx + 1 : 0;
}

function partnerIncomePresetValueAtIndex(index) {
  const idx = parseInt(index, 10);
  if (!idx || idx < 1) return "";
  return String(PARTNER_INCOME_PRESET_WAN[idx - 1] || "");
}

function buildPartnerIncomeSummary(wanRaw) {
  const n = getPartnerIncomeMinWanNumber(wanRaw);
  if (n == null) return "";
  return `已设：对方年收入不低于 ${n} 万`;
}

function buildPartnerIncomeUi(form) {
  const labels = buildPartnerIncomePresetLabels();
  const presetIdx = partnerIncomePresetIndexFromWan(form.partnerIncomeMinWan);
  return {
    partnerIncomePresetLabels: labels,
    picker_partnerIncomePreset: presetIdx,
    partnerIncomePresetLabel: presetIdx > 0 ? labels[presetIdx] : "",
    partnerIncomeSummary: buildPartnerIncomeSummary(form.partnerIncomeMinWan)
  };
}

function withEmptyLabel(options, emptyLabel) {
  if (!options.length || options[0] !== "") {
    return [emptyLabel || "请选择", ...options.filter(Boolean)];
  }
  return options;
}

function pickerIndex(options, value) {
  const idx = options.indexOf(value || "");
  return idx >= 0 ? idx : 0;
}

function parseDelimited(str) {
  if (!str) return [];
  // 兼容「、」「，」「,」「；」及空白分隔；选项文字本身可能含逗号，所以不用逗号拆
  return String(str).split(/[、;；\s]+|\s*,\s*/).map((s) => s.trim()).filter(Boolean);
}

function joinDelimited(items) {
  return [...new Set(items.map((s) => String(s).trim()).filter(Boolean))].join("、");
}

function buildTagGrid(allTags, selected, limit, exclusiveTag) {
  const set = new Set(selected || []);
  const hasExclusive = !!(exclusiveTag && set.has(exclusiveTag));
  const count = hasExclusive ? 0 : set.size;
  return allTags.map((tag) => ({
    tag,
    selected: set.has(tag),
    disabled:
      !set.has(tag) &&
      !hasExclusive &&
      tag !== exclusiveTag &&
      count >= limit
  }));
}

function toggleTagList(list, tag, limit, exclusiveTag) {
  if (exclusiveTag && tag === exclusiveTag) {
    if ((list || []).includes(exclusiveTag)) return [];
    return [exclusiveTag];
  }
  const next = (list || []).filter((t) => t !== exclusiveTag);
  const idx = next.indexOf(tag);
  if (idx >= 0) next.splice(idx, 1);
  else if (next.length < limit) next.push(tag);
  return next;
}

function getAppearanceTags(gender) {
  if (gender === "男") return FEMALE_APPEARANCE_PREFS;
  if (gender === "女") return MALE_APPEARANCE_PREFS;
  return [];
}

function getAppearancePrefTags(gender) {
  const base = getAppearanceTags(gender);
  if (!base.length) return [TAG_EXCLUSIVE_UNLIMITED];
  return [...base, TAG_EXCLUSIVE_UNLIMITED];
}

function getSelfAppearanceTags(gender) {
  if (gender === "男") return MALE_APPEARANCE_PREFS;
  if (gender === "女") return FEMALE_APPEARANCE_PREFS;
  return [...FEMALE_APPEARANCE_PREFS, ...MALE_APPEARANCE_PREFS];
}

function toggleSelfAppearanceType(current, tag) {
  if (!tag) return current || "";
  return current === tag ? "" : tag;
}

function buildSelfAppearanceGrid(allTags, selected) {
  const value = String(selected || "").trim();
  return allTags.map((tag) => ({
    tag,
    selected: value === tag
  }));
}

function emptyForm() {
  return {
    name: "",
    coalNickname: "",
    seekingType: "",
    gender: "",
    birthYear: "",
    birthMonth: "",
    phone: "",
    wechat: "",
    city: "",
    address: "",
    hometown: "",
    height: "",
    weight: "",
    education: "",
    school: "",
    occupation: "",
    industry: "",
    income: "",
    workPace: "",
    careerLovePriority: "",
    nearTermFocus: "",
    marital: "",
    children: "",
    housing: "",
    car: "",
    smoking: "",
    drinking: "",
    sleepSchedule: "",
    dietHabit: "",
    fitnessHabit: "",
    petAttitude: "",
    socialHabit: "",
    mbti: "",
    appearanceType: "",
    personalityDesc: "",
    feelsLovedDesc: "",
    feelsInsecureDesc: "",
    loveExperience: "",
    sincerityStyle: "",
    relationshipInsight: "",
    idealRelationship: "",
    hobbiesCustom: "",
    socialMeetupPref: "",
    favoriteOfflineActivities: "",
    onlineSocialStyle: "",
    datingSpendStyle: "",
    acceptLongDistance: "",
    marriagePlan: "",
    wantChildren: "",
    communicationPace: "",
    familyBoundary: "",
    moneyStyle: "",
    partnerAgeMin: "",
    partnerAgeMax: "",
    partnerHeightMin: "",
    partnerHeightMax: "",
    partnerEducationMin: "",
    partnerIncomeMinWan: "",
    partnerCityPref: "",
    preferredCities: "",
    acceptMaritalHistory: "",
    acceptPartnerChildren: "",
    smokingTolerance: "",
    drinkingTolerance: "",
    sleepSchedulePref: "",
    dietHabitPref: "",
    fitnessHabitPref: "",
    petAttitudePref: "",
    socialHabitPref: "",
    partnerHousingPref: "",
    partnerCarPref: ""
  };
}

function emptyTags() {
  return {
    personalityTags: [],
    hobbyTags: [],
    socialPrefTags: [],
    duoCommModeTags: [],
    socialAvoidTags: [],
    partnerPersonalityTags: [],
    niceToHaveTags: [],
    appearanceTypePrefs: [],
    loveLanguage: [],
    conflictStyle: [],
    partnerOccupationPrefs: []
  };
}

function collectHobbies(hobbyTags, hobbiesCustom) {
  return joinDelimited([...(hobbyTags || []), ...parseDelimited(hobbiesCustom)]);
}

function buildAgeRangeText(min, max) {
  const aMin = parseInt(min, 10);
  const aMax = parseInt(max, 10);
  if (!isNaN(aMin) && !isNaN(aMax)) return `${aMin}～${aMax} 岁`;
  if (!isNaN(aMin)) return `${aMin} 岁以上`;
  if (!isNaN(aMax)) return `${aMax} 岁以下`;
  return "";
}

function countFilledPartnerPrefs(form, tags) {
  let n = 0;
  const ageMin = parseInt(form.partnerAgeMin, 10);
  const ageMax = parseInt(form.partnerAgeMax, 10);
  if (!isNaN(ageMin) || !isNaN(ageMax)) n += 1;
  const hMin = parseInt(form.partnerHeightMin, 10);
  const hMax = parseInt(form.partnerHeightMax, 10);
  if (!isNaN(hMin) || !isNaN(hMax)) n += 1;
  if (form.partnerEducationMin) n += 1;
  if (getPartnerIncomeMinWanNumber(form.partnerIncomeMinWan) != null) n += 1;
  if (form.partnerCityPref || form.preferredCities) n += 1;
  if (form.partnerHousingPref) n += 1;
  if (form.partnerCarPref) n += 1;
  if ((tags && tags.partnerOccupationPrefs || []).length) n += 1;
  return n;
}

function validateBirth(form) {
  const y = parseInt(form.birthYear, 10);
  const m = parseInt(form.birthMonth, 10);
  const range = getBirthYearRange();
  if (!y || y < range.minYear || y > range.maxYear) {
    return `请选择 ${range.minAge}～${range.maxAge} 岁对应的出生年份`;
  }
  if (!m || m < 1 || m > 12) return "请填写正确的出生月份（1～12）";
  return null;
}

/** 我的页快速登记：只校验弹窗内字段，不校验完整资料项 */
function validateQuickRegister(form) {
  const name = String((form && form.name) || "").trim();
  if (!name) return "请填写名称";
  if (!(form && form.gender)) return "请选择性别";
  const birthYear = parseInt(form.birthYear, 10);
  if (!isBirthYearInAllowedRange(birthYear)) {
    const range = getBirthYearRange();
    return `请选择 ${range.minAge}～${range.maxAge} 岁对应的出生年份`;
  }
  const phone = String((form && form.phone) || "").replace(/\D/g, "");
  if (!/^1\d{10}$/.test(phone)) return "请输入正确的 11 位手机号";
  return "";
}

const MUNICIPALITIES = ["北京", "上海", "天津", "重庆"];

const PROVINCE_ALIASES = {
  北京: "北京市",
  上海: "上海市",
  天津: "天津市",
  重庆: "重庆市",
  四川: "四川省",
  广东: "广东省",
  浙江: "浙江省",
  江苏: "江苏省",
  山东: "山东省",
  河南: "河南省",
  湖北: "湖北省",
  湖南: "湖南省",
  福建: "福建省",
  安徽: "安徽省",
  江西: "江西省",
  河北: "河北省",
  山西: "山西省",
  辽宁: "辽宁省",
  吉林: "吉林省",
  黑龙江: "黑龙江省",
  陕西: "陕西省",
  甘肃: "甘肃省",
  青海: "青海省",
  云南: "云南省",
  贵州: "贵州省",
  海南: "海南省",
  台湾: "台湾省",
  内蒙古: "内蒙古自治区",
  广西: "广西壮族自治区",
  西藏: "西藏自治区",
  宁夏: "宁夏回族自治区",
  新疆: "新疆维吾尔自治区",
  香港: "香港特别行政区",
  澳门: "澳门特别行政区"
};

const CITY_PROVINCE_HINTS = {
  成都: "四川省",
  深圳: "广东省",
  广州: "广东省",
  杭州: "浙江省",
  南京: "江苏省",
  武汉: "湖北省",
  西安: "陕西省",
  苏州: "江苏省",
  长沙: "湖南省",
  郑州: "河南省",
  青岛: "山东省",
  厦门: "福建省",
  昆明: "云南省",
  贵阳: "贵州省",
  南宁: "广西壮族自治区",
  呼和浩特: "内蒙古自治区",
  乌鲁木齐: "新疆维吾尔自治区",
  拉萨: "西藏自治区",
  银川: "宁夏回族自治区",
  海口: "海南省",
  沈阳: "辽宁省",
  大连: "辽宁省",
  哈尔滨: "黑龙江省",
  长春: "吉林省",
  石家庄: "河北省",
  太原: "山西省",
  合肥: "安徽省",
  南昌: "江西省",
  福州: "福建省",
  济南: "山东省",
  兰州: "甘肃省",
  西宁: "青海省"
};

function stripRegionSuffix(name) {
  return String(name || "")
    .trim()
    .replace(/(特别行政区|自治区|省|市|州|盟|县)$/g, "");
}

function resolveProvinceName(name) {
  const raw = String(name || "").trim();
  if (!raw) return "";
  if (/^(北京市|上海市|天津市|重庆市)$/.test(raw)) return raw;
  if (/(省|自治区|特别行政区)$/.test(raw)) return raw;
  return PROVINCE_ALIASES[raw] || PROVINCE_ALIASES[stripRegionSuffix(raw)] || "";
}

function inferProvinceFromCity(city) {
  const raw = String(city || "").trim();
  if (!raw) return "";
  if (MUNICIPALITIES.some((m) => raw === m || raw === `${m}市`)) {
    return raw.endsWith("市") ? raw : `${raw}市`;
  }
  const key = stripRegionSuffix(raw);
  return CITY_PROVINCE_HINTS[key] || "";
}

/** 省+市格式，如：四川省成都市 */
function validateRegionField(label, value) {
  const v = String(value || "").trim();
  if (!v) return `请填写${label}`;
  if (/^(北京市|上海市|天津市|重庆市)$/.test(v)) return null;
  if (!/(省|自治区|特别行政区).+(市|州|盟)/.test(v)) {
    return `${label}请填写「省+市」完整格式，如：四川省成都市`;
  }
  return null;
}

function normalizeCity(city) {
  const v = String(city || "").trim();
  if (!v) return v;
  if (/[省市州盟]$/.test(v)) return v;
  if (MUNICIPALITIES.includes(v)) return `${v}市`;
  return `${v}市`;
}

function combineProvinceCity(province, cityPart) {
  const provinceName = resolveProvinceName(province);
  if (!provinceName) return "";
  if (/^(北京市|上海市|天津市|重庆市)$/.test(provinceName)) {
    return provinceName;
  }
  const cityNorm = normalizeCity(cityPart || "");
  if (!cityNorm) return "";
  const provinceStem = stripRegionSuffix(provinceName);
  if (stripRegionSuffix(cityNorm) === provinceStem) return "";
  if (cityNorm.startsWith(provinceName)) return cityNorm;
  return `${provinceName}${cityNorm}`;
}

function normalizeHometown(hometown, city) {
  let v = String(hometown || "").trim();
  const cityNorm = normalizeCity(String(city || "").trim());
  if (!v) {
    if (/^(北京市|上海市|天津市|重庆市)$/.test(cityNorm)) return cityNorm;
    const inferred = inferProvinceFromCity(cityNorm);
    if (inferred && cityNorm) {
      return combineProvinceCity(inferred, cityNorm);
    }
    return v;
  }

  if (/^(北京市|上海市|天津市|重庆市)$/.test(v)) return v;
  if (/(省|自治区|特别行政区).+(市|州|盟)/.test(v)) return v;

  const provinceOnly = resolveProvinceName(v);
  if (provinceOnly) {
    if (/^(北京市|上海市|天津市|重庆市)$/.test(provinceOnly)) return provinceOnly;
    const cityPart = cityNorm || v;
    return combineProvinceCity(provinceOnly, cityPart);
  }

  const cityKey = stripRegionSuffix(v);
  const inferred = inferProvinceFromCity(v) || inferProvinceFromCity(cityNorm);
  if (inferred) {
    return combineProvinceCity(inferred, v);
  }

  if (cityNorm && !/省|自治区/.test(v)) {
    const fromCity = inferProvinceFromCity(cityNorm);
    if (fromCity) return combineProvinceCity(fromCity, v);
  }

  return v;
}

function normalizeFormRegions(form) {
  const next = Object.assign({}, form || {});
  next.city = normalizeCity(next.city);
  next.hometown = normalizeHometown(next.hometown, next.city);
  return next;
}

function prepareSubmitPayload(form, tags, memberId) {
  const normalizedForm = normalizeFormRegions(form);
  const payload = collectPayload(normalizedForm, tags, memberId);
  const hometownErr = validateRegionField("籍贯", payload.hometown);
  if (hometownErr) {
    return { error: hometownErr, fieldKey: "hometown", payload: null, form: normalizedForm };
  }
  return { error: null, payload, form: normalizedForm };
}

function fieldErr(message, fieldKey) {
  return { message, fieldKey: fieldKey || "" };
}

/** 仅「选项3 · 期待深度合拍的关系」展示/必填的内容 */
function isOption3Only(seekingType) {
  const vis = seekingMode.getVisibility(seekingType);
  return !!vis.duoCommMode;
}

function validateAllSteps(form, tags, photoCount) {
  for (let i = 0; i < STEPS.length; i++) {
    const err = validateStep(i, form, tags, photoCount);
    if (err) {
      return { stepIndex: i, message: err.message, fieldKey: err.fieldKey };
    }
  }
  return null;
}

function validateStep(stepIndex, form, tags, photoCount) {
  const stepId = STEPS[stepIndex] && STEPS[stepIndex].id;
  if (stepIndex === 0) {
    if (!form.name.trim()) return fieldErr("请填写姓名", "name");
    if (!String(form.coalNickname || "").trim()) return fieldErr("请填写煤球昵称", "coalNickname");
    if (!form.seekingType) return fieldErr("请选择煤球频率", "seekingType");
    if (!form.gender) return fieldErr("请选择性别", "gender");
    const birthErr = validateBirth(form);
    if (birthErr) {
      const fieldKey = "birth";
      return fieldErr(birthErr, fieldKey);
    }
    if (!/^1\d{10}$/.test(String(form.phone).replace(/\D/g, ""))) {
      return fieldErr("请填写正确的手机号", "phone");
    }
    if (!String(form.wechat || "").trim()) {
      return fieldErr("请填写微信号，便于主理人通知匹配结果", "wechat");
    }
  }
  if (stepId === "step2") {
    const regionForm = normalizeFormRegions(form);
    if (!regionForm.city.trim()) return fieldErr("请填写现居城市", "city");
    // 详细地址 / 籍贯属于「选项3」内容：仅深度合拍时必填
    if (isOption3Only(form.seekingType)) {
      if (!String(form.address || "").trim()) return fieldErr("请填写详细地址（到区即可）", "address");
      const hometownErr = validateRegionField("籍贯", regionForm.hometown);
      if (hometownErr) return fieldErr(hometownErr, "hometown");
    }
    if (!form.height) return fieldErr("请填写身高", "height");
    if (!form.education) return fieldErr("请选择学历", "education");
  }
  if (stepId === "step3") {
    if (!form.occupation.trim()) return fieldErr("请填写职业", "occupation");
    if (!form.income) return fieldErr("请选择年收入区间", "income");
    if (!form.workPace) return fieldErr("请选择工作节奏", "workPace");
    if (isOption3Only(form.seekingType) && !form.careerLovePriority) {
      return fieldErr("请选择事业与感情优先级", "careerLovePriority");
    }
    // 婚姻状况属于婚恋专项：仅在「期待深度合拍的关系」时必填
    if (
      seekingMode.isFieldVisible(form.seekingType, "marital") &&
      !form.marital
    ) {
      return fieldErr("请选择婚姻状况", "marital");
    }
  }
  if (stepId === "step4") {
    if (!form.mbti) return fieldErr("请选择 MBTI", "mbti");
    if (!String(form.personalityDesc || "").trim()) {
      return fieldErr("请填写自我描述", "personalityDesc");
    }
    if (seekingMode.isFieldRequired(form.seekingType, "loveExperience") && !form.loveExperience) {
      return fieldErr("请选择恋爱经历", "loveExperience");
    }
    if (seekingMode.isFieldRequired(form.seekingType, "sincerityStyle") && !form.sincerityStyle) {
      return fieldErr("请选择对真诚相处的期待", "sincerityStyle");
    }
  }
  if (stepId === "step5") {
    if (!form.smoking) return fieldErr("请选择吸烟习惯", "smoking");
    if (!form.drinking) return fieldErr("请选择饮酒习惯", "drinking");
    if (!form.sleepSchedule) return fieldErr("请选择作息习惯", "sleepSchedule");
    if (!form.dietHabit) return fieldErr("请选择饮食习惯", "dietHabit");
    if (!form.fitnessHabit) return fieldErr("请选择运动习惯", "fitnessHabit");
    if (!form.petAttitude) return fieldErr("请选择宠物态度", "petAttitude");
    if (!form.socialHabit) return fieldErr("请选择社交习惯", "socialHabit");
    if (!(tags.socialPrefTags || []).length) {
      return fieldErr("请至少选择 1 个社交偏好", "socialPrefTags");
    }
    if (!form.socialMeetupPref) return fieldErr("请选择见面形式偏好", "socialMeetupPref");
    if (!form.onlineSocialStyle) return fieldErr("请选择线上社交相处方式", "onlineSocialStyle");
    // 相处沟通模式 / 消费观念只在「选项3 · 期待深度合拍的关系」展示，切换频率后不再强制
    if (isOption3Only(form.seekingType)) {
      if (!(tags.duoCommModeTags || []).length) {
        return fieldErr("请至少选择 1 个相处沟通模式", "duoCommModeTags");
      }
      if (!form.datingSpendStyle) return fieldErr("请选择派对消费观念", "datingSpendStyle");
    }
    if ((photoCount || 0) < 1) return fieldErr("请上传至少 1 张本人生活照", "photos");
    if (!String(form.appearanceType || "").trim()) return fieldErr("请选择我的气质风格", "appearanceType");
  }
  if (stepId === "step6") {
    const seeking = form.seekingType;
    if (seekingMode.isFieldRequired(seeking, "acceptLongDistance") && !form.acceptLongDistance) {
      return fieldErr("请选择是否接受异地", "acceptLongDistance");
    }
    if (seekingMode.isFieldRequired(seeking, "marriagePlan") && !String(form.marriagePlan || "").trim()) {
      return fieldErr("请填写长期关系计划", "marriagePlan");
    }
    if (seekingMode.isFieldRequired(seeking, "wantChildren") && !form.wantChildren) {
      return fieldErr("请选择关于孩子的意愿", "wantChildren");
    }
    if (
      seekingMode.isFieldRequired(seeking, "loveLanguage") &&
      (tags.loveLanguage || []).length !== TAG_LIMITS.loveLanguage
    ) {
      return fieldErr(`请选择 ${TAG_LIMITS.loveLanguage} 种情感表达方式`, "loveLanguage");
    }
    if (
      seekingMode.isFieldRequired(seeking, "conflictStyle") &&
      (tags.conflictStyle || []).length !== TAG_LIMITS.conflictStyle
    ) {
      return fieldErr(`请选择 ${TAG_LIMITS.conflictStyle} 种冲突处理方式`, "conflictStyle");
    }
    if (seekingMode.isFieldRequired(seeking, "communicationPace") && !form.communicationPace) {
      return fieldErr("请选择沟通与相处节奏", "communicationPace");
    }
    if (seekingMode.isFieldRequired(seeking, "familyBoundary") && !form.familyBoundary) {
      return fieldErr("请选择家庭边界", "familyBoundary");
    }
    if (seekingMode.isFieldRequired(seeking, "moneyStyle") && !form.moneyStyle) {
      return fieldErr("请选择金钱安排", "moneyStyle");
    }
    const ageMin = parseInt(form.partnerAgeMin, 10);
    const ageMax = parseInt(form.partnerAgeMax, 10);
    if (!isNaN(ageMin) && (ageMin < 18 || ageMin > 70)) {
      return fieldErr("期望年龄最小值请填写 18～70 岁之间", "partnerAgeMin");
    }
    if (!isNaN(ageMax) && (ageMax < 18 || ageMax > 70)) {
      return fieldErr("期望年龄最大值请填写 18～70 岁之间", "partnerAgeMax");
    }
    if (!isNaN(ageMin) && !isNaN(ageMax) && ageMin > ageMax) {
      return fieldErr("期望年龄：最小值不能大于最大值", "partnerAgeMin");
    }
    const hMin = parseInt(form.partnerHeightMin, 10);
    const hMax = parseInt(form.partnerHeightMax, 10);
    if (!isNaN(hMin) && (hMin < 140 || hMin > 220)) {
      return fieldErr("期望身高最低值请填写 140～220 cm 之间", "partnerHeightMin");
    }
    if (!isNaN(hMax) && (hMax < 140 || hMax > 220)) {
      return fieldErr("期望身高最高值请填写 140～220 cm 之间", "partnerHeightMax");
    }
    if (!isNaN(hMin) && !isNaN(hMax) && hMin > hMax) {
      return fieldErr("期望身高：最低值不能大于最高值", "partnerHeightMin");
    }
    const incomeMinWan = getPartnerIncomeMinWanNumber(form.partnerIncomeMinWan);
    if (incomeMinWan != null && (incomeMinWan < 1 || incomeMinWan > 500)) {
      return fieldErr("期望最低收入请填写 1～500 万之间", "partnerIncomeMinWan");
    }
    if (seekingMode.isFieldVisible(seeking, "partnerOccupationPrefs")) {
      const occPrefs = tags.partnerOccupationPrefs || [];
      if (!occPrefs.length) {
        return fieldErr("请选择对方单位性质（至少 1 个，或选「不限」）", "partnerOccupationPrefs");
      }
    }
    if (seekingMode.resolveSeekingMode(seeking) === "deep" && countFilledPartnerPrefs(form, tags) < PARTNER_PREFS_MIN_COUNT) {
      return fieldErr("请至少填写 1～2 项条件偏好，煤球也会帮你把关基础门槛", "partnerAgeMin");
    }
  }
  return null;
}

function collectPayload(form, tags, memberId) {
  const phone = String(form.phone || "").replace(/\D/g, "");
  const normalizedForm = normalizeFormRegions(form);
  const city = normalizedForm.city;
  const hometown = normalizedForm.hometown;
  const ageMin = parseInt(form.partnerAgeMin, 10);
  const ageMax = parseInt(form.partnerAgeMax, 10);
  const heightMin = parseInt(form.partnerHeightMin, 10);
  const heightMax = parseInt(form.partnerHeightMax, 10);
  const partnerPrefs = {
    ageMin: !isNaN(ageMin) ? ageMin : null,
    ageMax: !isNaN(ageMax) ? ageMax : null,
    heightMin: !isNaN(heightMin) ? heightMin : null,
    heightMax: !isNaN(heightMax) ? heightMax : null,
    educationMin: form.partnerEducationMin || "",
    incomeMin: formatPartnerIncomeMinForSubmit(form.partnerIncomeMinWan),
    cityPreference: form.partnerCityPref,
    preferredCities: form.preferredCities,
    acceptMarital: form.acceptMaritalHistory,
    acceptPartnerChildren: form.acceptPartnerChildren,
    smokingTolerance: form.smokingTolerance,
    drinkingTolerance: form.drinkingTolerance,
    housingPref: form.partnerHousingPref,
    carPref: form.partnerCarPref,
    occupationPrefs: (tags.partnerOccupationPrefs || []).includes(TAG_EXCLUSIVE_UNLIMITED)
      ? [TAG_EXCLUSIVE_UNLIMITED]
      : [...(tags.partnerOccupationPrefs || [])],
    personalityPrefs: [...(tags.partnerPersonalityTags || [])],
    niceToHave: [...(tags.niceToHaveTags || [])],
    appearanceTypePrefs: (tags.appearanceTypePrefs || []).includes(TAG_EXCLUSIVE_UNLIMITED)
      ? [TAG_EXCLUSIVE_UNLIMITED]
      : [...(tags.appearanceTypePrefs || [])],
    sleepSchedulePref: form.sleepSchedulePref,
    dietHabitPref: form.dietHabitPref,
    fitnessHabitPref: form.fitnessHabitPref,
    petAttitudePref: form.petAttitudePref,
    socialHabitPref: form.socialHabitPref
  };

  const payload = {
    name: form.name.trim(),
    coalNickname: String(form.coalNickname || "").trim(),
    gender: form.gender,
    birthYear: parseInt(form.birthYear, 10) || undefined,
    birthMonth: parseInt(form.birthMonth, 10) || undefined,
    phone,
    wechat: form.wechat.trim(),
    city,
    address: String(form.address || "").trim(),
    hometown: hometown,
    height: form.height,
    weight: form.weight,
    education: form.education,
    school: form.school.trim(),
    occupation: form.occupation.trim(),
    industry: form.industry,
    income: form.income,
    workPace: form.workPace,
    careerLovePriority: form.careerLovePriority,
    nearTermFocus: form.nearTermFocus,
    marital: form.marital,
    children: form.children,
    housing: form.housing,
    car: form.car,
    smoking: form.smoking,
    drinking: form.drinking,
    sleepSchedule: form.sleepSchedule,
    dietHabit: form.dietHabit,
    fitnessHabit: form.fitnessHabit,
    petAttitude: form.petAttitude,
    socialHabit: form.socialHabit,
    mbti: form.mbti,
    appearanceType: String(form.appearanceType || "").trim(),
    personalityTags: [...(tags.personalityTags || [])],
    personalityDesc: form.personalityDesc.trim(),
    feelsLovedDesc: String(form.feelsLovedDesc || "").trim(),
    feelsInsecureDesc: String(form.feelsInsecureDesc || "").trim(),
    loveExperience: form.loveExperience,
    sincerityStyle: form.sincerityStyle,
    relationshipInsight: String(form.relationshipInsight || "").trim(),
    idealRelationship: String(form.idealRelationship || "").trim(),
    hobbies: collectHobbies(tags.hobbyTags, form.hobbiesCustom),
    socialPrefStyle: joinDelimited(tags.socialPrefTags || []),
    socialMeetupPref: form.socialMeetupPref,
    favoriteOfflineActivities: String(form.favoriteOfflineActivities || "").trim(),
    onlineSocialStyle: form.onlineSocialStyle,
    duoCommModes: joinDelimited(tags.duoCommModeTags || []),
    datingSpendStyle: form.datingSpendStyle,
    socialAvoidPrefs: joinDelimited(tags.socialAvoidTags || []),
    loveLanguage: joinDelimited(tags.loveLanguage || []),
    conflictStyle: joinDelimited(tags.conflictStyle || []),
    communicationPace: form.communicationPace,
    familyBoundary: form.familyBoundary,
    moneyStyle: form.moneyStyle,
    seekingType: seekingMode.canonicalizeSeekingType(form.seekingType),
    acceptLongDistance: form.acceptLongDistance,
    ageRange: buildAgeRangeText(form.partnerAgeMin, form.partnerAgeMax),
    marriagePlan: form.marriagePlan.trim(),
    wantChildren: form.wantChildren,
    partnerAgeMin: partnerPrefs.ageMin,
    partnerAgeMax: partnerPrefs.ageMax,
    partnerHeightMin: partnerPrefs.heightMin,
    partnerHeightMax: partnerPrefs.heightMax,
    partnerEducationMin: partnerPrefs.educationMin,
    partnerIncomeMin: partnerPrefs.incomeMin,
    partnerCityPref: partnerPrefs.cityPreference,
    preferredCities: partnerPrefs.preferredCities,
    acceptMaritalHistory: partnerPrefs.acceptMarital,
    acceptPartnerChildren: partnerPrefs.acceptPartnerChildren,
    smokingTolerance: partnerPrefs.smokingTolerance,
    drinkingTolerance: partnerPrefs.drinkingTolerance,
    partnerHousingPref: partnerPrefs.housingPref,
    partnerCarPref: partnerPrefs.carPref,
    partnerOccupationPrefs: partnerPrefs.occupationPrefs,
    partnerOccupationPref: joinDelimited(partnerPrefs.occupationPrefs || []),
    partnerPersonalityPrefs: partnerPrefs.personalityPrefs,
    niceToHaveTraits: partnerPrefs.niceToHave,
    appearanceTypePrefs: partnerPrefs.appearanceTypePrefs,
    sleepSchedulePref: partnerPrefs.sleepSchedulePref,
    dietHabitPref: partnerPrefs.dietHabitPref,
    fitnessHabitPref: partnerPrefs.fitnessHabitPref,
    petAttitudePref: partnerPrefs.petAttitudePref,
    socialHabitPref: partnerPrefs.socialHabitPref,
    partnerPrefs,
    source: "小程序登记",
    profileReviewStatus: "pending"
  };
  if (memberId) payload.memberId = memberId;
  return payload;
}

function splitHobbies(str, hobbyTags) {
  const parts = parseDelimited(str);
  const preset = [];
  const custom = [];
  parts.forEach((p) => {
    if (HOBBY_OPTIONS.includes(p) && preset.length < TAG_LIMITS.hobbyTags) preset.push(p);
    else custom.push(p);
  });
  return { hobbyTags: preset.length ? preset : hobbyTags, hobbiesCustom: joinDelimited(custom) };
}

function normalizeBirthMonthValue(raw) {
  const n = parseInt(String(raw || "").replace(/月$/, "").trim(), 10);
  return n >= 1 && n <= 12 ? String(n) : "";
}

function parseAgeRange(rangeStr) {
  const m = String(rangeStr || "").match(/(\d+)\s*[~～\-—]\s*(\d+)/);
  if (m) return { min: parseInt(m[1], 10), max: parseInt(m[2], 10) };
  const above = String(rangeStr || "").match(/(\d+)\s*岁?\s*以上/);
  if (above) return { min: parseInt(above[1], 10), max: null };
  const below = String(rangeStr || "").match(/(\d+)\s*岁?\s*以下/);
  if (below) return { min: null, max: parseInt(below[1], 10) };
  return null;
}

function mapCityPrefForSelect(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (SELECT.partnerCityPref.includes(s)) return s;
  if (s.includes("同城")) return "同城";
  if (s.includes("同省")) return "同省";
  if (s.includes("不限")) return "不限";
  return s;
}

function mapIndustryForSelect(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (EMPLOYMENT_OPTIONS.includes(s)) return s;
  if (INDUSTRY_FILL_ALIASES[s]) return INDUSTRY_FILL_ALIASES[s];
  return s;
}

function pickSelectOrRaw(options, raw, emptyFallback) {
  const s = String(raw || "").trim();
  if (!s) return emptyFallback != null ? emptyFallback : "";
  if (options && options.indexOf(s) >= 0) return s;
  return s;
}

function parseTagListLoose(val) {
  if (Array.isArray(val)) {
    return val.map((t) => String(t || "").trim()).filter(Boolean);
  }
  return parseDelimited(val);
}

function fillPartnerOccupationPrefs(pp) {
  const raw = Array.isArray(pp.occupationPrefs)
    ? pp.occupationPrefs
    : pp.occupationPrefs || pp.occupationPref || "";
  const list = parseTagListLoose(raw).map((t) => String(t || "").trim()).filter(Boolean);
  if (list.length === 1 && list[0] === TAG_EXCLUSIVE_UNLIMITED) {
    return [TAG_EXCLUSIVE_UNLIMITED];
  }
  if (String(pp.occupationPref || "").trim() === TAG_EXCLUSIVE_UNLIMITED && !list.length) {
    return [TAG_EXCLUSIVE_UNLIMITED];
  }
  // 已登记且未填单位性质偏好：反填为「不限」，避免编辑时被必填拦住
  if (!list.length) {
    return [TAG_EXCLUSIVE_UNLIMITED];
  }
  const seen = new Set();
  const out = [];
  list.forEach((t) => {
    if (t === TAG_EXCLUSIVE_UNLIMITED) return;
    const mapped = mapIndustryForSelect(t);
    if (!mapped || seen.has(mapped)) return;
    if (!EMPLOYMENT_OPTIONS.includes(mapped)) return;
    seen.add(mapped);
    out.push(mapped);
  });
  if (!out.length) return [TAG_EXCLUSIVE_UNLIMITED];
  return out.slice(0, TAG_LIMITS.partnerOccupationPrefs);
}

function fillAppearanceTypePrefs(pp, gender) {
  const list = parseTagListLoose(pp.appearanceTypePrefs)
    .map((t) => String(t || "").trim())
    .filter(Boolean);
  if (list.length === 1 && list[0] === TAG_EXCLUSIVE_UNLIMITED) {
    return [TAG_EXCLUSIVE_UNLIMITED];
  }
  const allowed = new Set(getAppearanceTags(gender));
  const seen = new Set();
  const out = [];
  list.forEach((t) => {
    if (t === TAG_EXCLUSIVE_UNLIMITED) return;
    if (!allowed.has(t) || seen.has(t)) return;
    seen.add(t);
    out.push(t);
  });
  return out.slice(0, TAG_LIMITS.appearanceTypePrefs);
}

function mapNiceToHaveTags(list) {
  const seen = new Set();
  const out = [];
  (list || []).forEach((raw) => {
    const mapped = LEGACY_NICE_TO_HAVE_MAP[raw] || raw;
    if (!NICE_TO_HAVE_TAGS.includes(mapped) || seen.has(mapped)) return;
    seen.add(mapped);
    out.push(mapped);
  });
  return out;
}

function fillFromMember(member) {
  const p = member.profile || {};
  const v = member.values || {};
  const m = member.match || {};
  const pp = m.partnerPrefs || {};
  const legacyAge = parseAgeRange(m.ageRange);
  const form = emptyForm();
  form.name = p.name || "";
  form.coalNickname = p.coalNickname || "";
  form.gender = p.gender || "";
  form.birthYear = p.birthYear ? String(p.birthYear).trim() : "";
  form.birthMonth = normalizeBirthMonthValue(p.birthMonth);
  form.phone = p.phone || "";
  form.wechat = p.wechat || "";
  form.city = p.city || "";
  form.address = p.address || "";
  form.hometown = p.hometown || "";
  form.height = p.height != null && p.height !== "" ? String(p.height) : "";
  form.weight = p.weight != null && p.weight !== "" ? String(p.weight) : "";
  form.education = pickSelectOrRaw(SELECT.education, p.education, "");
  form.school = p.school || "";
  form.occupation = p.occupation || "";
  form.industry = mapIndustryForSelect(p.industry);
  form.income = pickSelectOrRaw(SELECT.income, p.income, "");
  form.workPace = pickSelectOrRaw(SELECT.workPace, p.workPace, "");
  form.careerLovePriority = pickSelectOrRaw(SELECT.careerLovePriority, p.careerLovePriority, "");
  form.nearTermFocus = pickSelectOrRaw(SELECT.nearTermFocus, p.nearTermFocus, "");
  form.marital = pickSelectOrRaw(SELECT.marital, p.marital, "");
  form.children = pickSelectOrRaw(SELECT.children, p.children, "");
  form.housing = pickSelectOrRaw(SELECT.housing, p.housing, "");
  form.car = pickSelectOrRaw(SELECT.car, p.car, "");
  form.smoking = pickSelectOrRaw(SELECT.smoking, p.smoking, "");
  form.drinking = pickSelectOrRaw(SELECT.drinking, p.drinking, "");
  form.sleepSchedule = pickSelectOrRaw(SELECT.sleepSchedule, p.sleepSchedule, "");
  form.dietHabit = pickSelectOrRaw(SELECT.dietHabit, p.dietHabit, "");
  form.fitnessHabit = pickSelectOrRaw(SELECT.fitnessHabit, p.fitnessHabit, "");
  form.petAttitude = pickSelectOrRaw(SELECT.petAttitude, p.petAttitude, "");
  form.socialHabit = pickSelectOrRaw(SELECT.socialHabit, p.socialHabit, "");
  form.mbti = pickSelectOrRaw(SELECT.mbti, String(p.mbti || "").toUpperCase(), "");
  form.appearanceType = p.appearanceType || "";
  form.personalityDesc = v.personalityDesc || "";
  form.feelsLovedDesc = v.feelsLovedDesc || "";
  form.feelsInsecureDesc = v.feelsInsecureDesc || "";
  form.loveExperience = pickSelectOrRaw(SELECT.loveExperience, v.loveExperience, "");
  form.sincerityStyle = pickSelectOrRaw(SELECT.sincerityStyle, v.sincerityStyle, "");
  form.relationshipInsight = v.relationshipInsight || "";
  form.idealRelationship = v.idealRelationship || "";
  form.socialMeetupPref = pickSelectOrRaw(SELECT.socialMeetupPref, v.socialMeetupPref, "");
  form.favoriteOfflineActivities = v.favoriteOfflineActivities || "";
  form.onlineSocialStyle = pickSelectOrRaw(SELECT.onlineSocialStyle, v.onlineSocialStyle, "");
  form.datingSpendStyle = pickSelectOrRaw(SELECT.datingSpendStyle, v.datingSpendStyle, "");
  form.seekingType = seekingMode.canonicalizeSeekingType(
    pickSelectOrRaw(SELECT.seekingType, m.seekingType, "")
  );
  form.acceptLongDistance = pickSelectOrRaw(SELECT.acceptLongDistance, m.acceptLongDistance, "");
  form.marriagePlan = m.marriagePlan || "";
  form.wantChildren = pickSelectOrRaw(SELECT.wantChildren, m.wantChildren, "");
  form.communicationPace = pickSelectOrRaw(SELECT.communicationPace, v.communicationPace, "");
  form.familyBoundary = pickSelectOrRaw(SELECT.familyBoundary, v.familyBoundary, "");
  form.moneyStyle = pickSelectOrRaw(SELECT.moneyStyle, v.moneyStyle, "");

  const ageMin = pp.ageMin != null ? pp.ageMin : legacyAge && legacyAge.min;
  const ageMax = pp.ageMax != null ? pp.ageMax : legacyAge && legacyAge.max;
  form.partnerAgeMin = ageMin != null && ageMin !== "" ? String(ageMin) : "";
  form.partnerAgeMax = ageMax != null && ageMax !== "" ? String(ageMax) : "";
  form.partnerHeightMin = pp.heightMin != null && pp.heightMin !== "" ? String(pp.heightMin) : "";
  form.partnerHeightMax = pp.heightMax != null && pp.heightMax !== "" ? String(pp.heightMax) : "";
  form.partnerEducationMin = pp.educationMin ? pickSelectOrRaw(SELECT.partnerEducationMin, pp.educationMin, "不限") : "不限";
  form.partnerIncomeMinWan = parseStoredPartnerIncomeMinWan(pp.incomeMin);
  form.partnerCityPref = mapCityPrefForSelect(pp.cityPreference);
  form.preferredCities = pp.preferredCities || "";
  form.acceptMaritalHistory = pickSelectOrRaw(SELECT.acceptMaritalHistory, pp.acceptMarital, "");
  form.acceptPartnerChildren = pickSelectOrRaw(SELECT.acceptPartnerChildren, pp.acceptPartnerChildren, "");
  form.smokingTolerance = pickSelectOrRaw(SELECT.smokingTolerance, pp.smokingTolerance, "");
  form.drinkingTolerance = pickSelectOrRaw(SELECT.drinkingTolerance, pp.drinkingTolerance, "");
  form.sleepSchedulePref = pickSelectOrRaw(SELECT.sleepSchedulePref, pp.sleepSchedulePref, "");
  form.dietHabitPref = pickSelectOrRaw(SELECT.dietHabitPref, pp.dietHabitPref, "");
  form.fitnessHabitPref = pickSelectOrRaw(SELECT.fitnessHabitPref, pp.fitnessHabitPref, "");
  form.petAttitudePref = pickSelectOrRaw(SELECT.petAttitudePref, pp.petAttitudePref, "");
  form.socialHabitPref = pickSelectOrRaw(SELECT.socialHabitPref, pp.socialHabitPref, "");
  form.partnerHousingPref = pickSelectOrRaw(SELECT.partnerHousingPref, pp.housingPref, "");
  form.partnerCarPref = pickSelectOrRaw(SELECT.partnerCarPref, pp.carPref, "");

  const hobbySplit = splitHobbies(v.hobbies, []);
  form.hobbiesCustom = hobbySplit.hobbiesCustom;

  const tags = emptyTags();
  tags.personalityTags = parseTagListLoose(v.personalityTags).slice(0, TAG_LIMITS.personalityTags);
  tags.hobbyTags = hobbySplit.hobbyTags;
  tags.socialPrefTags = parseDelimited(v.socialPrefStyle)
    .filter((t) => SOCIAL_PREF_OPTIONS.includes(t))
    .slice(0, TAG_LIMITS.socialPrefTags);
  tags.duoCommModeTags = parseDelimited(v.duoCommModes)
    .filter((t) => DUO_COMM_MODE_OPTIONS.includes(t))
    .slice(0, TAG_LIMITS.duoCommModeTags);
  tags.socialAvoidTags = parseDelimited(v.socialAvoidPrefs)
    .filter((t) => SOCIAL_AVOID_OPTIONS.includes(t))
    .slice(0, TAG_LIMITS.socialAvoidTags);
  tags.partnerPersonalityTags = parseTagListLoose(pp.personalityPrefs).slice(0, TAG_LIMITS.partnerPersonalityTags);
  tags.niceToHaveTags = mapNiceToHaveTags(parseTagListLoose(pp.niceToHave)).slice(0, TAG_LIMITS.niceToHaveTags);
  tags.appearanceTypePrefs = fillAppearanceTypePrefs(pp, form.gender);
  tags.loveLanguage = parseDelimited(v.loveLanguage).filter((t) => LOVE_LANGUAGE_OPTIONS.includes(t)).slice(0, TAG_LIMITS.loveLanguage);
  tags.conflictStyle = parseDelimited(v.conflictStyle).filter((t) => CONFLICT_STYLE_OPTIONS.includes(t)).slice(0, TAG_LIMITS.conflictStyle);
  tags.partnerOccupationPrefs = fillPartnerOccupationPrefs(pp);

  return { form, tags, memberId: member.memberId };
}

function buildStepMeta(stepIndex) {
  const step = STEPS[stepIndex] || STEPS[0];
  const total = STEPS.length;
  const stepNo = stepIndex + 1;
  const headline = String(step.headline || "").trim();
  const stepCopy = String(step.copy || "").trim();
  return {
    stepTitle: step.title,
    stepShort: step.short,
    stepHeadline: headline,
    stepCopy,
    stepPriority: !!step.priority,
    stepBadge: `STEP ${String(stepNo).padStart(2, "0")}`,
    stepFraction: `${stepNo}/${total}`,
    stepTotal: total,
    stepDots: STEPS.map((item, idx) => ({
      short: item.short,
      active: idx === stepIndex,
      done: idx < stepIndex,
      priority: !!item.priority
    }))
  };
}

const PICKER_FIELDS = Object.keys(SELECT);

function buildPickerIndices(form) {
  const indices = {};
  PICKER_FIELDS.forEach((field) => {
    indices[`picker_${field}`] = pickerIndex(SELECT[field], form[field]);
  });
  const industryOptions = withEmptyLabel(EMPLOYMENT_OPTIONS, "选填");
  indices.picker_industry = pickerIndex(industryOptions, form.industry);
  const birthYearOptions = buildBirthYearOptions();
  indices.birthYearOptions = birthYearOptions;
  indices.birthMonthOptions = BIRTH_MONTH_OPTIONS;
  indices.picker_birthYear = pickerIndex(birthYearOptions, form.birthYear);
  indices.picker_birthMonth = pickerIndex(BIRTH_MONTH_OPTIONS, form.birthMonth);
  return indices;
}

function normalizeOptionalSelect(value) {
  const v = String(value || "").trim();
  return v === "选填" || v === "请选择" ? "" : v;
}

function buildUiState(form, tags) {
  const appearancePrefTags = getAppearancePrefTags(form.gender);
  const selfAppearanceTags = getSelfAppearanceTags(form.gender);
  const appearanceType = String(form.appearanceType || "").trim();
  const appearanceHasUnlimited = (tags.appearanceTypePrefs || []).includes(TAG_EXCLUSIVE_UNLIMITED);
  const occupationHasUnlimited = (tags.partnerOccupationPrefs || []).includes(TAG_EXCLUSIVE_UNLIMITED);
  return Object.assign({}, buildPickerIndices(form), buildPartnerIncomeUi(form), {
    selfAppearanceTagGrid: buildSelfAppearanceGrid(
      selfAppearanceTags,
      selfAppearanceTags.includes(appearanceType) ? appearanceType : ""
    ),
    personalityTagGrid: buildTagGrid(PERSONALITY_TAGS, tags.personalityTags, TAG_LIMITS.personalityTags),
    hobbyTagGrid: buildTagGrid(HOBBY_OPTIONS, tags.hobbyTags, TAG_LIMITS.hobbyTags),
    socialPrefTagGrid: buildTagGrid(SOCIAL_PREF_OPTIONS, tags.socialPrefTags, TAG_LIMITS.socialPrefTags),
    duoCommModeTagGrid: buildTagGrid(DUO_COMM_MODE_OPTIONS, tags.duoCommModeTags, TAG_LIMITS.duoCommModeTags),
    socialAvoidTagGrid: buildTagGrid(SOCIAL_AVOID_OPTIONS, tags.socialAvoidTags, TAG_LIMITS.socialAvoidTags),
    partnerTagGrid: buildTagGrid(PARTNER_PERSONALITY_TAGS, tags.partnerPersonalityTags, TAG_LIMITS.partnerPersonalityTags),
    niceToHaveGrid: buildTagGrid(NICE_TO_HAVE_TAGS, tags.niceToHaveTags, TAG_LIMITS.niceToHaveTags),
    appearanceTagGrid: buildTagGrid(
      appearancePrefTags,
      tags.appearanceTypePrefs,
      TAG_LIMITS.appearanceTypePrefs,
      TAG_EXCLUSIVE_UNLIMITED
    ),
    loveLanguageGrid: buildTagGrid(LOVE_LANGUAGE_OPTIONS, tags.loveLanguage, TAG_LIMITS.loveLanguage),
    conflictStyleGrid: buildTagGrid(CONFLICT_STYLE_OPTIONS, tags.conflictStyle, TAG_LIMITS.conflictStyle),
    partnerOccupationGrid: buildTagGrid(
      PARTNER_OCCUPATION_OPTIONS,
      tags.partnerOccupationPrefs,
      TAG_LIMITS.partnerOccupationPrefs,
      TAG_EXCLUSIVE_UNLIMITED
    ),
    personalityTagCount: `${(tags.personalityTags || []).length}/${TAG_LIMITS.personalityTags}`,
    hobbyTagCount: `${(tags.hobbyTags || []).length}/${TAG_LIMITS.hobbyTags}`,
    socialPrefTagCount: `${(tags.socialPrefTags || []).length}/${TAG_LIMITS.socialPrefTags}`,
    duoCommModeTagCount: `${(tags.duoCommModeTags || []).length}/${TAG_LIMITS.duoCommModeTags}`,
    socialAvoidTagCount: `${(tags.socialAvoidTags || []).length}/${TAG_LIMITS.socialAvoidTags}`,
    partnerTagCount: `${(tags.partnerPersonalityTags || []).length}/${TAG_LIMITS.partnerPersonalityTags}`,
    niceToHaveCount: `${(tags.niceToHaveTags || []).length}/${TAG_LIMITS.niceToHaveTags}`,
    appearanceTagCount: appearanceHasUnlimited
      ? "不限"
      : `${(tags.appearanceTypePrefs || []).length}/${TAG_LIMITS.appearanceTypePrefs}`,
    loveLanguageCount: `${(tags.loveLanguage || []).length}/${TAG_LIMITS.loveLanguage}`,
    conflictStyleCount: `${(tags.conflictStyle || []).length}/${TAG_LIMITS.conflictStyle}`,
    partnerOccupationCount: occupationHasUnlimited
      ? "不限"
      : `${(tags.partnerOccupationPrefs || []).length}`,
    appearancePrefLabel: form.gender === "男" ? "期待她的气质风格" : form.gender === "女" ? "期待他的气质风格" : "期待 TA 的气质风格",
    appearancePrefHint: form.gender === "男"
      ? "可选，最多 3 个 · 选「不限」表示无硬性要求"
      : form.gender === "女"
        ? "可选，最多 3 个 · 选「不限」表示无硬性要求"
        : "请先选择性别后填写",
    industryOptions: withEmptyLabel(EMPLOYMENT_OPTIONS, "选填")
  });
}

/**
 * 与后端 heartpick-backend/profile-completeness.js 保持同一算法。
 * 「不限」视为已填；优先使用接口返回的 member.completeness。
 */
function isUnlimitedPref(val) {
  if (val == null) return false;
  if (Array.isArray(val)) {
    const list = val.map((x) => String(x || "").trim()).filter(Boolean);
    return list.length > 0 && list.every((x) => x === "不限");
  }
  return String(val).trim() === "不限";
}

function isCheckFilled(val) {
  if (isUnlimitedPref(val)) return true;
  if (val == null || val === false) return false;
  if (Array.isArray(val)) return val.length > 0;
  return String(val).trim().length > 0;
}

function occupationPrefFilled(pp) {
  const prefs = pp && pp.occupationPrefs;
  const legacy = pp && pp.occupationPref;
  if (isUnlimitedPref(prefs) || isUnlimitedPref(legacy)) return true;
  if (Array.isArray(prefs) && prefs.length > 0) return true;
  if (legacy != null && String(legacy).trim()) return true;
  return false;
}

function appearancePrefFilled(pp) {
  const prefs = pp && pp.appearanceTypePrefs;
  if (isUnlimitedPref(prefs)) return true;
  return Array.isArray(prefs) && prefs.length > 0;
}

function computeProfileCompleteness(member) {
  if (!member) return 0;
  if (member.completeness != null && member.completeness !== "") {
    const n = Number(member.completeness);
    if (Number.isFinite(n)) return Math.max(0, Math.min(100, Math.round(n)));
  }
  const p = member.profile || {};
  const v = member.values || {};
  const match = member.match || {};
  const pp = match.partnerPrefs || {};
  const checks = [
    p.name, p.phone, p.gender, p.birthYear, p.city, p.wechat,
    p.height, p.education, p.occupation, p.income, p.workPace, p.careerLovePriority, p.nearTermFocus, p.marital,
    p.children, p.housing, p.car, p.smoking, p.drinking, p.mbti, p.appearanceType,
    (v.personalityTags || []).length, v.personalityDesc, v.hobbies,
    v.socialPrefStyle, v.socialMeetupPref, v.onlineSocialStyle, v.duoCommModes, v.datingSpendStyle,
    v.loveExperience, v.sincerityStyle, v.idealRelationship, v.communicationPace,
    v.loveLanguage, v.conflictStyle, v.familyBoundary, v.moneyStyle,
    match.seekingType, match.acceptLongDistance, match.marriagePlan, match.wantChildren,
    pp.ageMin, pp.ageMax,
    pp.heightMin, pp.heightMax,
    pp.educationMin, pp.incomeMin,
    pp.cityPreference, pp.preferredCities,
    pp.acceptMarital, pp.acceptPartnerChildren,
    pp.smokingTolerance, pp.drinkingTolerance,
    pp.housingPref, pp.carPref,
    occupationPrefFilled(pp),
    (pp.personalityPrefs || []).length,
    (pp.niceToHave || []).length,
    appearancePrefFilled(pp)
  ];
  const filled = checks.filter(isCheckFilled).length;
  return Math.round((filled / checks.length) * 100);
}

function buildSeekingUi(form) {
  const seeking = (form && form.seekingType) || "";
  const vis = seekingMode.getVisibility(seeking);
  const meta = seekingMode.getSeekingMeta(seeking);
  const labels = seekingMode.getPlanLabels(seeking);
  const mode = vis.mode || "";
  return {
    seekingMode: mode,
    seekingLabel: meta.short || "",
    seekingHint: seeking
      ? meta.hint
      : "选好频率后，后面的问题会按你的目标自动展开或收起。",
    seekingOptionCards: seekingMode.getSeekingOptionCards(seeking),
    seekingIsDeep: mode === "deep" || mode === "marriage" || mode === "dating",
    seekingIsLight: mode === "casual" || mode === "friend" || mode === "open",
    seekingVisible: {
      romanceEmotion: !!vis.romanceEmotion,
      relationshipPlan: !!vis.relationshipPlan,
      romanceTags: !!vis.romanceTags,
      communicationPace: !!vis.communicationPace,
      familyMoney: !!vis.familyMoney,
      maritalStatus: !!vis.maritalStatus,
      partnerMarital: !!vis.partnerMarital,
      partnerHardExtra: !!vis.partnerHardExtra,
      // 选项3（期待深度合拍的关系）专属内容
      duoCommMode: !!vis.duoCommMode,
      datingSpend: !!vis.datingSpend,
      address: !!vis.address,
      hometown: !!vis.hometown,
      careerPriority: !!vis.careerPriority,
      nearTermFocus: !!vis.nearTermFocus,
      familyAssets: !!vis.familyAssets,
      longTermPrefs: !!vis.longTermPrefs,
      consentActivity: !!vis.consentActivity,
      consentSensitive: !!vis.consentSensitive
    },
    planLabels: labels
  };
}

module.exports = {
  STEPS,
  TAG_LIMITS,
  SELECT,
  seekingMode,
  buildSeekingUi,
  EMPLOYMENT_OPTIONS,
  PARTNER_OCCUPATION_OPTIONS,
  TAG_EXCLUSIVE_UNLIMITED,
  PARTNER_OCCUPATION_EXCLUSIVE,
  BIRTH_MONTH_OPTIONS,
  buildBirthYearOptions,
  getBirthYearRange,
  isBirthYearInAllowedRange,
  PICKER_FIELDS,
  PARTNER_INCOME_PRESET_WAN,
  sanitizePartnerIncomeWanInput,
  getPartnerIncomeMinWanNumber,
  parseStoredPartnerIncomeMinWan,
  formatPartnerIncomeMinForSubmit,
  buildPartnerIncomePresetLabels,
  partnerIncomePresetValueAtIndex,
  buildPartnerIncomeUi,
  emptyForm,
  emptyTags,
  pickerIndex,
  withEmptyLabel,
  normalizeOptionalSelect,
  buildPickerIndices,
  toggleTagList,
  toggleSelfAppearanceType,
  getSelfAppearanceTags,
  getAppearancePrefTags,
  buildSelfAppearanceGrid,
  validateStep,
  validateAllSteps,
  validateQuickRegister,
  normalizeCity,
  normalizeHometown,
  normalizeFormRegions,
  prepareSubmitPayload,
  collectPayload,
  fillFromMember,
  buildStepMeta,
  buildUiState,
  collectHobbies,
  countFilledPartnerPrefs,
  computeProfileCompleteness
};
