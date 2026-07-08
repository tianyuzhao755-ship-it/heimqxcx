const STEPS = [
  {
    id: "step1",
    title: "基础联系",
    short: "联系",
    headline: "嘿，新朋友 👋",
    copy: "先从「你是谁」开始——接下来咱们会聊三观与生活方式，那才是煤球最看重的部分"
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

const TAG_LIMITS = {
  personalityTags: 5,
  hobbyTags: 6,
  partnerPersonalityTags: 5,
  niceToHaveTags: 4,
  appearanceTypePrefs: 3,
  loveLanguage: 3,
  conflictStyle: 2,
  partnerOccupationPrefs: 8
};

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
  "会做饭", "爱旅行", "爱探店", "会摄影", "爱读书", "懂仪式感", "有养宠经验", "擅长期规划"
];

const HOBBY_OPTIONS = [
  "健身", "跑步", "瑜伽", "徒步", "骑行", "游泳", "羽毛球", "篮球",
  "摄影", "旅行", "探店", "美食", "烹饪", "阅读", "电影", "音乐", "看展",
  "画画", "手工", "打游戏", "剧本杀", "桌游", "撸猫", "养狗", "滑雪"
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

const EMPLOYMENT_OPTIONS = ["学生", "待业", "私企", "国企", "外企", "事业单位", "公务员", "自主创业"];

const BIRTH_MONTH_OPTIONS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"];

function buildBirthYearOptions() {
  const end = new Date().getFullYear();
  const years = [];
  for (let y = end; y >= 1950; y -= 1) years.push(String(y));
  return years;
}

const SELECT = {
  seekingType: ["", "认真交往", "以结婚为前提", "先交朋友，自然发展", "煤球社交，不设限"],
  gender: ["", "男", "女"],
  education: ["", "博士", "硕士", "本科", "大专", "高中及以下"],
  income: ["", "10 万以下", "10～20 万", "20～30 万", "30～50 万", "50～80 万", "80 万以上"],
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
  mbti: ["", "INTJ", "INTP", "ENTJ", "ENTP", "INFJ", "INFP", "ENFJ", "ENFP", "ISTJ", "ISFJ", "ESTJ", "ESFJ", "ISTP", "ISFP", "ESTP", "ESFP"],
  acceptLongDistance: ["", "可以", "短期可以", "不接受"],
  wantChildren: ["", "想要", "不想要", "看情况", "已有"],
  familyBoundary: ["", "小家庭自己做决定", "尊重父母但保持边界", "愿意多听父母意见", "边界越清晰越好", "看具体事情沟通"],
  moneyStyle: ["", "共同规划大账", "各自独立管理", "重大支出一起商量", "谁擅长谁多负责", "舒服开心更重要"],
  partnerEducationMin: ["不限", "博士", "硕士", "本科", "大专", "高中及以下"],
  partnerIncomeMin: ["不限", "10 万以下", "10～20 万", "20～30 万", "30～50 万", "50～80 万", "80 万以上"],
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
  return String(str).split(/[,，、\s]+/).map((s) => s.trim()).filter(Boolean);
}

function joinDelimited(items) {
  return [...new Set(items.map((s) => String(s).trim()).filter(Boolean))].join("、");
}

function buildTagGrid(allTags, selected, limit) {
  const set = new Set(selected || []);
  return allTags.map((tag) => ({
    tag,
    selected: set.has(tag),
    disabled: !set.has(tag) && set.size >= limit
  }));
}

function toggleTagList(list, tag, limit) {
  const next = [...(list || [])];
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
    seekingType: "",
    gender: "",
    birthYear: "",
    birthMonth: "",
    phone: "",
    wechat: "",
    city: "",
    hometown: "",
    height: "",
    weight: "",
    education: "",
    school: "",
    occupation: "",
    industry: "",
    income: "",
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
    hobbiesCustom: "",
    acceptLongDistance: "",
    marriagePlan: "",
    wantChildren: "",
    familyBoundary: "",
    moneyStyle: "",
    partnerAgeMin: "",
    partnerAgeMax: "",
    partnerHeightMin: "",
    partnerHeightMax: "",
    partnerEducationMin: "",
    partnerIncomeMin: "",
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

function countFilledPartnerPrefs(form) {
  let n = 0;
  const ageMin = parseInt(form.partnerAgeMin, 10);
  const ageMax = parseInt(form.partnerAgeMax, 10);
  if (!isNaN(ageMin) || !isNaN(ageMax)) n += 1;
  const hMin = parseInt(form.partnerHeightMin, 10);
  const hMax = parseInt(form.partnerHeightMax, 10);
  if (!isNaN(hMin) || !isNaN(hMax)) n += 1;
  if (form.partnerEducationMin && form.partnerEducationMin !== "不限") n += 1;
  if (form.partnerIncomeMin && form.partnerIncomeMin !== "不限") n += 1;
  if (form.partnerCityPref || form.preferredCities) n += 1;
  if (form.partnerHousingPref) n += 1;
  if (form.partnerCarPref) n += 1;
  return n;
}

function validateBirth(form) {
  const y = parseInt(form.birthYear, 10);
  const m = parseInt(form.birthMonth, 10);
  if (!y || y < 1950 || y > new Date().getFullYear()) return "请填写正确的出生年份";
  if (!m || m < 1 || m > 12) return "请填写正确的出生月份（1～12）";
  return null;
}

/** 我的页快速登记：只校验弹窗内字段，不校验完整资料项 */
function validateQuickRegister(form) {
  const name = String((form && form.name) || "").trim();
  if (!name) return "请填写名称";
  if (!(form && form.gender)) return "请选择性别";
  const birthYear = parseInt(form.birthYear, 10);
  if (!birthYear || birthYear < 1950) return "请选择出生年份";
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
    return { error: hometownErr, payload: null, form: normalizedForm };
  }
  return { error: null, payload, form: normalizedForm };
}

function validateAllSteps(form, tags, photoCount) {
  for (let i = 0; i < STEPS.length; i++) {
    const message = validateStep(i, form, tags, photoCount);
    if (message) {
      return { stepIndex: i, message };
    }
  }
  return null;
}

function validateStep(stepIndex, form, tags, photoCount) {
  const stepId = STEPS[stepIndex] && STEPS[stepIndex].id;
  if (stepIndex === 0) {
    if (!form.name.trim()) return "请填写姓名";
    if (!form.seekingType) return "请选择煤球频率";
    if (!form.gender) return "请选择性别";
    const birthErr = validateBirth(form);
    if (birthErr) return birthErr;
    if (!/^1\d{10}$/.test(String(form.phone).replace(/\D/g, ""))) return "请填写正确的手机号";
    if (!form.wechat.trim()) return "请填写微信号，便于主理人通知匹配结果";
  }
  if (stepId === "step2") {
    const regionForm = normalizeFormRegions(form);
    if (!regionForm.city.trim()) return "请填写现居城市";
    const hometownErr = validateRegionField("籍贯", regionForm.hometown);
    if (hometownErr) return hometownErr;
    if (!form.height) return "请填写身高";
    if (!form.education) return "请选择学历";
  }
  if (stepId === "step3") {
    if (!form.occupation.trim()) return "请填写职业";
    if (!form.income) return "请选择年收入区间";
    if (!form.marital) return "请选择婚姻状况";
  }
  if (stepId === "step4") {
    if (!form.personalityDesc.trim()) return "请填写自我描述";
  }
  if (stepId === "step5") {
    if (!form.smoking) return "请选择吸烟习惯";
    if (!form.drinking) return "请选择饮酒习惯";
    if (!form.sleepSchedule) return "请选择作息习惯";
    if (!form.dietHabit) return "请选择饮食习惯";
    if (!form.fitnessHabit) return "请选择运动习惯";
    if (!form.petAttitude) return "请选择宠物态度";
    if (!form.socialHabit) return "请选择社交习惯";
    if ((photoCount || 0) < 1) return "请上传至少 1 张本人生活照";
  }
  if (stepId === "step6") {
    if (!form.acceptLongDistance) return "请选择是否接受异地";
    if (!form.marriagePlan.trim()) return "请填写长期关系计划";
    if (!form.wantChildren) return "请选择关于孩子的意愿";
    if (!form.familyBoundary) return "请选择家庭边界";
    if (!form.moneyStyle) return "请选择金钱安排";
    if ((tags.loveLanguage || []).length !== TAG_LIMITS.loveLanguage) {
      return `请选择 ${TAG_LIMITS.loveLanguage} 种情感表达方式`;
    }
    if ((tags.conflictStyle || []).length !== TAG_LIMITS.conflictStyle) {
      return `请选择 ${TAG_LIMITS.conflictStyle} 种冲突处理方式`;
    }
    const ageMin = parseInt(form.partnerAgeMin, 10);
    const ageMax = parseInt(form.partnerAgeMax, 10);
    if (!isNaN(ageMin) && (ageMin < 18 || ageMin > 70)) return "期望年龄最小值请填写 18～70 岁之间";
    if (!isNaN(ageMax) && (ageMax < 18 || ageMax > 70)) return "期望年龄最大值请填写 18～70 岁之间";
    if (!isNaN(ageMin) && !isNaN(ageMax) && ageMin > ageMax) return "期望年龄：最小值不能大于最大值";
    const hMin = parseInt(form.partnerHeightMin, 10);
    const hMax = parseInt(form.partnerHeightMax, 10);
    if (!isNaN(hMin) && (hMin < 140 || hMin > 220)) return "期望身高最低值请填写 140～220 cm 之间";
    if (!isNaN(hMax) && (hMax < 140 || hMax > 220)) return "期望身高最高值请填写 140～220 cm 之间";
    if (!isNaN(hMin) && !isNaN(hMax) && hMin > hMax) return "期望身高：最低值不能大于最高值";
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
    educationMin: form.partnerEducationMin === "不限" ? "" : form.partnerEducationMin,
    incomeMin: form.partnerIncomeMin === "不限" ? "" : form.partnerIncomeMin,
    cityPreference: form.partnerCityPref,
    preferredCities: form.preferredCities,
    acceptMarital: form.acceptMaritalHistory,
    acceptPartnerChildren: form.acceptPartnerChildren,
    smokingTolerance: form.smokingTolerance,
    drinkingTolerance: form.drinkingTolerance,
    housingPref: form.partnerHousingPref,
    carPref: form.partnerCarPref,
    occupationPref: joinDelimited(tags.partnerOccupationPrefs || []),
    personalityPrefs: [...(tags.partnerPersonalityTags || [])],
    niceToHave: [...(tags.niceToHaveTags || [])],
    appearanceTypePrefs: [...(tags.appearanceTypePrefs || [])],
    sleepSchedulePref: form.sleepSchedulePref,
    dietHabitPref: form.dietHabitPref,
    fitnessHabitPref: form.fitnessHabitPref,
    petAttitudePref: form.petAttitudePref,
    socialHabitPref: form.socialHabitPref
  };

  const payload = {
    name: form.name.trim(),
    gender: form.gender,
    birthYear: parseInt(form.birthYear, 10) || undefined,
    birthMonth: parseInt(form.birthMonth, 10) || undefined,
    phone,
    wechat: form.wechat.trim(),
    city,
    hometown: hometown,
    height: form.height,
    weight: form.weight,
    education: form.education,
    school: form.school.trim(),
    occupation: form.occupation.trim(),
    industry: form.industry,
    income: form.income,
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
    hobbies: collectHobbies(tags.hobbyTags, form.hobbiesCustom),
    loveLanguage: joinDelimited(tags.loveLanguage || []),
    conflictStyle: joinDelimited(tags.conflictStyle || []),
    familyBoundary: form.familyBoundary,
    moneyStyle: form.moneyStyle,
    seekingType: form.seekingType,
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
    partnerOccupationPref: partnerPrefs.occupationPref,
    partnerPersonalityPrefs: partnerPrefs.personalityPrefs,
    niceToHaveTraits: partnerPrefs.niceToHave,
    appearanceTypePrefs: partnerPrefs.appearanceTypePrefs,
    sleepSchedulePref: partnerPrefs.sleepSchedulePref,
    dietHabitPref: partnerPrefs.dietHabitPref,
    fitnessHabitPref: partnerPrefs.fitnessHabitPref,
    petAttitudePref: partnerPrefs.petAttitudePref,
    socialHabitPref: partnerPrefs.socialHabitPref,
    partnerPrefs,
    source: "小程序登记"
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

function fillFromMember(member) {
  const p = member.profile || {};
  const v = member.values || {};
  const m = member.match || {};
  const pp = m.partnerPrefs || {};
  const form = emptyForm();
  form.name = p.name || "";
  form.gender = p.gender || "";
  form.birthYear = p.birthYear ? String(p.birthYear) : "";
  form.birthMonth = p.birthMonth ? String(p.birthMonth) : "";
  form.phone = p.phone || "";
  form.wechat = p.wechat || "";
  form.city = p.city || "";
  form.hometown = p.hometown || "";
  form.height = p.height ? String(p.height) : "";
  form.weight = p.weight ? String(p.weight) : "";
  form.education = p.education || "";
  form.school = p.school || "";
  form.occupation = p.occupation || "";
  form.industry = p.industry || "";
  form.income = p.income || "";
  form.marital = p.marital || "";
  form.children = p.children || "";
  form.housing = p.housing || "";
  form.car = p.car || "";
  form.smoking = p.smoking || "";
  form.drinking = p.drinking || "";
  form.sleepSchedule = p.sleepSchedule || "";
  form.dietHabit = p.dietHabit || "";
  form.fitnessHabit = p.fitnessHabit || "";
  form.petAttitude = p.petAttitude || "";
  form.socialHabit = p.socialHabit || "";
  form.mbti = p.mbti || "";
  form.appearanceType = p.appearanceType || "";
  form.personalityDesc = v.personalityDesc || "";
  form.seekingType = m.seekingType || "";
  form.acceptLongDistance = m.acceptLongDistance || "";
  form.marriagePlan = m.marriagePlan || "";
  form.wantChildren = m.wantChildren || "";
  form.familyBoundary = v.familyBoundary || "";
  form.moneyStyle = v.moneyStyle || "";
  form.partnerAgeMin = pp.ageMin != null ? String(pp.ageMin) : "";
  form.partnerAgeMax = pp.ageMax != null ? String(pp.ageMax) : "";
  form.partnerHeightMin = pp.heightMin != null ? String(pp.heightMin) : "";
  form.partnerHeightMax = pp.heightMax != null ? String(pp.heightMax) : "";
  form.partnerEducationMin = pp.educationMin || "不限";
  form.partnerIncomeMin = pp.incomeMin || "不限";
  form.partnerCityPref = pp.cityPreference || "";
  form.preferredCities = pp.preferredCities || "";
  form.acceptMaritalHistory = pp.acceptMarital || "";
  form.acceptPartnerChildren = pp.acceptPartnerChildren || "";
  form.smokingTolerance = pp.smokingTolerance || "";
  form.drinkingTolerance = pp.drinkingTolerance || "";
  form.sleepSchedulePref = pp.sleepSchedulePref || "";
  form.dietHabitPref = pp.dietHabitPref || "";
  form.fitnessHabitPref = pp.fitnessHabitPref || "";
  form.petAttitudePref = pp.petAttitudePref || "";
  form.socialHabitPref = pp.socialHabitPref || "";
  form.partnerHousingPref = pp.housingPref || "";
  form.partnerCarPref = pp.carPref || "";

  const hobbySplit = splitHobbies(v.hobbies, []);
  form.hobbiesCustom = hobbySplit.hobbiesCustom;

  const tags = emptyTags();
  tags.personalityTags = Array.isArray(v.personalityTags) ? v.personalityTags.slice(0, TAG_LIMITS.personalityTags) : [];
  tags.hobbyTags = hobbySplit.hobbyTags;
  tags.partnerPersonalityTags = Array.isArray(pp.personalityPrefs) ? pp.personalityPrefs.slice(0, TAG_LIMITS.partnerPersonalityTags) : [];
  tags.niceToHaveTags = Array.isArray(pp.niceToHave) ? pp.niceToHave.slice(0, TAG_LIMITS.niceToHaveTags) : [];
  tags.appearanceTypePrefs = Array.isArray(pp.appearanceTypePrefs) ? pp.appearanceTypePrefs.slice(0, TAG_LIMITS.appearanceTypePrefs) : [];
  tags.loveLanguage = parseDelimited(v.loveLanguage).filter((t) => LOVE_LANGUAGE_OPTIONS.includes(t)).slice(0, TAG_LIMITS.loveLanguage);
  tags.conflictStyle = parseDelimited(v.conflictStyle).filter((t) => CONFLICT_STYLE_OPTIONS.includes(t)).slice(0, TAG_LIMITS.conflictStyle);
  tags.partnerOccupationPrefs = parseDelimited(pp.occupationPref).filter((t) => EMPLOYMENT_OPTIONS.includes(t)).slice(0, TAG_LIMITS.partnerOccupationPrefs);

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
  const appearanceTags = getAppearanceTags(form.gender);
  const selfAppearanceTags = getSelfAppearanceTags(form.gender);
  const appearanceType = String(form.appearanceType || "").trim();
  return Object.assign({}, buildPickerIndices(form), {
    selfAppearanceTagGrid: buildSelfAppearanceGrid(
      selfAppearanceTags,
      selfAppearanceTags.includes(appearanceType) ? appearanceType : ""
    ),
    personalityTagGrid: buildTagGrid(PERSONALITY_TAGS, tags.personalityTags, TAG_LIMITS.personalityTags),
    hobbyTagGrid: buildTagGrid(HOBBY_OPTIONS, tags.hobbyTags, TAG_LIMITS.hobbyTags),
    partnerTagGrid: buildTagGrid(PARTNER_PERSONALITY_TAGS, tags.partnerPersonalityTags, TAG_LIMITS.partnerPersonalityTags),
    niceToHaveGrid: buildTagGrid(NICE_TO_HAVE_TAGS, tags.niceToHaveTags, TAG_LIMITS.niceToHaveTags),
    appearanceTagGrid: buildTagGrid(appearanceTags, tags.appearanceTypePrefs, TAG_LIMITS.appearanceTypePrefs),
    loveLanguageGrid: buildTagGrid(LOVE_LANGUAGE_OPTIONS, tags.loveLanguage, TAG_LIMITS.loveLanguage),
    conflictStyleGrid: buildTagGrid(CONFLICT_STYLE_OPTIONS, tags.conflictStyle, TAG_LIMITS.conflictStyle),
    partnerOccupationGrid: buildTagGrid(EMPLOYMENT_OPTIONS, tags.partnerOccupationPrefs, TAG_LIMITS.partnerOccupationPrefs),
    personalityTagCount: `${(tags.personalityTags || []).length}/${TAG_LIMITS.personalityTags}`,
    hobbyTagCount: `${(tags.hobbyTags || []).length}/${TAG_LIMITS.hobbyTags}`,
    partnerTagCount: `${(tags.partnerPersonalityTags || []).length}/${TAG_LIMITS.partnerPersonalityTags}`,
    niceToHaveCount: `${(tags.niceToHaveTags || []).length}/${TAG_LIMITS.niceToHaveTags}`,
    appearanceTagCount: `${(tags.appearanceTypePrefs || []).length}/${TAG_LIMITS.appearanceTypePrefs}`,
    loveLanguageCount: `${(tags.loveLanguage || []).length}/${TAG_LIMITS.loveLanguage}`,
    conflictStyleCount: `${(tags.conflictStyle || []).length}/${TAG_LIMITS.conflictStyle}`,
    partnerOccupationCount: `${(tags.partnerOccupationPrefs || []).length}/${TAG_LIMITS.partnerOccupationPrefs}`,
    appearancePrefLabel: form.gender === "男" ? "期待她的颜值类型" : form.gender === "女" ? "期待他的颜值类型" : "期待 TA 的颜值类型",
    appearancePrefHint: form.gender === "男"
      ? "可选，最多 3 个 · 选择你偏好的女生颜值气质"
      : form.gender === "女"
      ? "可选，最多 3 个 · 选择你偏好的男生颜值气质"
      : "请先选择性别后填写",
    industryOptions: withEmptyLabel(EMPLOYMENT_OPTIONS, "选填")
  });
}

function isFilled(value) {
  if (value == null || value === false) return false;
  if (Array.isArray(value)) return value.length > 0;
  return String(value).trim().length > 0;
}

function computeProfileCompleteness(member) {
  if (!member) return 0;
  const p = member.profile || {};
  const v = member.values || {};
  const match = member.match || {};
  const pp = match.partnerPrefs || {};
  const checks = [
    p.name, p.phone, p.gender, p.birthYear, p.city, p.wechat,
    p.height, p.education, p.occupation, p.income, p.marital,
    p.children, p.housing, p.car, p.smoking, p.drinking, p.mbti, p.appearanceType,
    (v.personalityTags || []).length, v.personalityDesc, v.hobbies,
    v.loveLanguage, v.conflictStyle, v.familyBoundary, v.moneyStyle,
    match.seekingType, match.acceptLongDistance, match.marriagePlan, match.wantChildren,
    pp.ageMin, pp.ageMax,
    pp.heightMin, pp.heightMax,
    pp.educationMin, pp.incomeMin,
    pp.cityPreference, pp.preferredCities,
    pp.acceptMarital, pp.acceptPartnerChildren,
    pp.smokingTolerance, pp.drinkingTolerance,
    pp.housingPref, pp.carPref, pp.occupationPref,
    (pp.personalityPrefs || []).length,
    (pp.niceToHave || []).length,
    (pp.appearanceTypePrefs || []).length
  ];
  const filled = checks.filter(isFilled).length;
  return Math.round((filled / checks.length) * 100);
}

module.exports = {
  STEPS,
  TAG_LIMITS,
  SELECT,
  EMPLOYMENT_OPTIONS,
  BIRTH_MONTH_OPTIONS,
  buildBirthYearOptions,
  PICKER_FIELDS,
  emptyForm,
  emptyTags,
  pickerIndex,
  withEmptyLabel,
  normalizeOptionalSelect,
  buildPickerIndices,
  toggleTagList,
  toggleSelfAppearanceType,
  getSelfAppearanceTags,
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
