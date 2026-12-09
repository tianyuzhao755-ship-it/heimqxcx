/**
 * 写入 10 条山西场景、字段完整的真实会员资料
 * 用法: node scripts/seed-real-shanxi-members.mjs [--force]
 */
import crypto from "crypto";
import path from "path";
import { fileURLToPath } from "url";
import { createRequire } from "module";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
dotenv.config({ path: path.join(root, ".env") });

const require = createRequire(import.meta.url);
const db = require(path.join(root, "heartpick-backend", "db.js"));
const assessment = require(path.join(root, "heartpick-backend", "assessment.js"));
const manage = require(path.join(root, "heartpick-backend", "member-manage.js"));
const {
  generateAnswers,
  lifestyleFromAnswers,
  relationFromAnswers,
} = require(path.join(root, "heartpick-backend", "assessment-answer-generator.js"));

const SEED_BATCH = "real-shanxi-v1";
const OLD_BATCH = "complete-test-v1";

/** 10 条手工策划的真实会员（5 男 5 女，太原居多） */
const MEMBERS = [
  {
    name: "王建民", gender: "男", birthYear: 1997, birthMonth: "3", age: 29,
    phone: "13903511201", wechat: "wjm_taiyuan97",
    city: "太原市", district: "小店区", address: "山西省太原市小店区学府街128号", hometown: "山西省临汾市",
    height: "178", weight: "72", education: "本科", school: "太原理工大学",
    occupation: "软件工程师", industry: "私企", income: "20～30 万",
    marital: "未婚", children: "无", housing: "自有", car: "有",
    smoking: "不吸烟", drinking: "社交场合",
    mbti: "ISTJ", appearanceType: "阳光清爽型",
    personalityTags: ["理性", "事业心", "慢热"], personalityDesc: "理工男出身，做事靠谱，熟悉后话不少，周末喜欢骑行和探店。",
    hobbies: "健身、骑行、探店", loveLanguage: "服务行动、精心时刻", conflictStyle: "当下沟通清楚",
    familyBoundary: "小家庭自己做决定", moneyStyle: "共同规划大账",
    seekingType: "以结婚为前提", acceptLongDistance: "短期可以", marriagePlan: "1～2 年内", wantChildren: "想要",
    partner: { ageMin: 25, ageMax: 32, heightMin: 160, heightMax: 170, educationMin: "本科", incomeMin: "10～20 万",
      cityPreference: "同城", preferredCities: "太原市", acceptMarital: "仅未婚", acceptPartnerChildren: "不接受",
      smokingTolerance: "不接受", drinkingTolerance: "社交可", housingPref: "不限", carPref: "无也可",
      occupationPrefs: ["私企", "事业单位"], personalityPrefs: ["温柔体贴", "情绪稳定", "顾家型"],
      niceToHave: ["会做饭", "爱旅行"], appearanceTypePrefs: ["知性干练型", "温婉淑女型"],
      sleepSchedulePref: "正常作息", dietHabitPref: "均衡饮食", fitnessHabitPref: "偶尔运动",
      petAttitudePref: "可以接受", socialHabitPref: "均衡型" },
  },
  {
    name: "李雨桐", gender: "女", birthYear: 1999, birthMonth: "7", age: 27,
    phone: "13903511202", wechat: "lyt_design99",
    city: "太原市", district: "迎泽区", address: "山西省太原市迎泽区解放路56号", hometown: "山西省太原市",
    height: "165", weight: "52", education: "本科", school: "山西大学",
    occupation: "UI设计师", industry: "私企", income: "10～20 万",
    marital: "未婚", children: "无", housing: "租房", car: "无",
    smoking: "不吸烟", drinking: "不喝",
    mbti: "INFP", appearanceType: "知性干练型",
    personalityTags: ["细腻", "浪漫", "独立"], personalityDesc: "设计行业，审美在线，慢热但真诚，喜欢咖啡、看展和手工。",
    hobbies: "摄影、看展、咖啡", loveLanguage: "精心时刻、肯定言词", conflictStyle: "先各自冷静",
    familyBoundary: "尊重父母但保持边界", moneyStyle: "重大支出一起商量",
    seekingType: "认真交往", acceptLongDistance: "不接受", marriagePlan: "2～3 年内", wantChildren: "看情况",
    partner: { ageMin: 28, ageMax: 35, heightMin: 172, heightMax: 185, educationMin: "本科", incomeMin: "20～30 万",
      cityPreference: "同城", preferredCities: "太原市", acceptMarital: "仅未婚", acceptPartnerChildren: "不接受",
      smokingTolerance: "不接受", drinkingTolerance: "社交可", housingPref: "自有", carPref: "无也可",
      occupationPrefs: ["私企", "事业单位"], personalityPrefs: ["成熟稳重", "理性务实", "有上进心"],
      niceToHave: ["懂仪式感", "爱读书"], appearanceTypePrefs: ["阳光清爽型", "儒雅斯文型"],
      sleepSchedulePref: "正常作息", dietHabitPref: "清淡饮食", fitnessHabitPref: "偶尔运动",
      petAttitudePref: "喜欢宠物", socialHabitPref: "均衡型" },
  },
  {
    name: "张浩然", gender: "男", birthYear: 1995, birthMonth: "11", age: 31,
    phone: "13903511203", wechat: "zhr_bank95",
    city: "太原市", district: "万柏林区", address: "山西省太原市万柏林区千峰南路88号", hometown: "山西省大同市",
    height: "182", weight: "78", education: "硕士", school: "山西财经大学",
    occupation: "银行客户经理", industry: "国企", income: "30～50 万",
    marital: "未婚", children: "无", housing: "自有", car: "有",
    smoking: "不吸烟", drinking: "社交场合",
    mbti: "ESTJ", appearanceType: "成熟稳重型",
    personalityTags: ["理性", "顾家", "事业心"], personalityDesc: "金融圈工作，生活规律，重视家庭规划，周末常陪父母吃饭。",
    hobbies: "跑步、阅读、羽毛球", loveLanguage: "服务行动、接受礼物", conflictStyle: "优先解决问题",
    familyBoundary: "愿意多听父母意见", moneyStyle: "共同规划大账",
    seekingType: "以结婚为前提", acceptLongDistance: "不接受", marriagePlan: "1 年内", wantChildren: "想要",
    partner: { ageMin: 26, ageMax: 32, heightMin: 158, heightMax: 168, educationMin: "本科", incomeMin: "10～20 万",
      cityPreference: "同城", preferredCities: "太原市、大同市", acceptMarital: "仅未婚", acceptPartnerChildren: "不接受",
      smokingTolerance: "不接受", drinkingTolerance: "社交可", housingPref: "不限", carPref: "无也可",
      occupationPrefs: ["事业单位", "国企"], personalityPrefs: ["温柔体贴", "顾家型", "情绪稳定"],
      niceToHave: ["会做饭", "擅长期规划"], appearanceTypePrefs: ["温婉淑女型", "清纯气质型"],
      sleepSchedulePref: "早睡早起", dietHabitPref: "均衡饮食", fitnessHabitPref: "经常运动",
      petAttitudePref: "可以接受", socialHabitPref: "爱宅家" },
  },
  {
    name: "刘思琪", gender: "女", birthYear: 2000, birthMonth: "5", age: 26,
    phone: "13903511204", wechat: "lsq_teacher00",
    city: "太原市", district: "杏花岭区", address: "山西省太原市杏花岭区府东街36号", hometown: "山西省晋中市",
    height: "162", weight: "49", education: "本科", school: "太原师范学院",
    occupation: "小学教师", industry: "事业单位", income: "10～20 万",
    marital: "未婚", children: "无", housing: "与父母同住", car: "无",
    smoking: "不吸烟", drinking: "不喝",
    mbti: "ESFJ", appearanceType: "温婉淑女型",
    personalityTags: ["顾家", "细腻", "慢热"], personalityDesc: "有编制，性格温和，喜欢孩子，日常做饭、养花，期待稳定感情。",
    hobbies: "烹饪、阅读、瑜伽", loveLanguage: "精心时刻、服务行动", conflictStyle: "优先安抚情绪",
    familyBoundary: "尊重父母但保持边界", moneyStyle: "谁擅长谁多负责",
    seekingType: "以结婚为前提", acceptLongDistance: "短期可以", marriagePlan: "1～2 年内", wantChildren: "想要",
    partner: { ageMin: 27, ageMax: 34, heightMin: 170, heightMax: 183, educationMin: "本科", incomeMin: "20～30 万",
      cityPreference: "同省", preferredCities: "山西省内", acceptMarital: "仅未婚", acceptPartnerChildren: "不接受",
      smokingTolerance: "不接受", drinkingTolerance: "偶尔可", housingPref: "自有", carPref: "计划购买可",
      occupationPrefs: ["国企", "事业单位", "公务员"], personalityPrefs: ["成熟稳重", "顾家型", "阳光开朗"],
      niceToHave: ["会做饭", "爱读书"], appearanceTypePrefs: ["成熟稳重型", "阳光清爽型"],
      sleepSchedulePref: "早睡早起", dietHabitPref: "清淡饮食", fitnessHabitPref: "偶尔运动",
      petAttitudePref: "可以接受", socialHabitPref: "均衡型" },
  },
  {
    name: "陈俊杰", gender: "男", birthYear: 1998, birthMonth: "9", age: 28,
    phone: "13903511205", wechat: "cjj_arch98",
    city: "大同市", district: "平城区", address: "山西省大同市平城区迎宾街66号", hometown: "山西省大同市",
    height: "175", weight: "70", education: "本科", school: "太原理工大学",
    occupation: "建筑师", industry: "私企", income: "20～30 万",
    marital: "未婚", children: "无", housing: "计划购房", car: "有",
    smoking: "偶尔", drinking: "社交场合",
    mbti: "INTJ", appearanceType: "儒雅斯文型",
    personalityTags: ["独立", "理性", "行动派"], personalityDesc: "在大同做建筑设计，常出差太原，喜欢摄影和徒步，期待同频伴侣。",
    hobbies: "摄影、徒步、建筑展览", loveLanguage: "精心时刻、尊重空间", conflictStyle: "当下沟通清楚",
    familyBoundary: "小家庭自己做决定", moneyStyle: "各自独立管理",
    seekingType: "认真交往", acceptLongDistance: "可以", marriagePlan: "2～3 年内", wantChildren: "看情况",
    partner: { ageMin: 24, ageMax: 30, heightMin: 158, heightMax: 168, educationMin: "大专", incomeMin: "不限",
      cityPreference: "同省", preferredCities: "山西省内", acceptMarital: "未婚或离异", acceptPartnerChildren: "看情况",
      smokingTolerance: "偶尔可", drinkingTolerance: "社交可", housingPref: "不限", carPref: "无也可",
      occupationPrefs: ["私企", "事业单位"], personalityPrefs: ["独立自主", "文艺气质", "幽默风趣"],
      niceToHave: ["爱摄影", "爱旅行"], appearanceTypePrefs: ["知性干练型", "时尚精致型"],
      sleepSchedulePref: "夜猫子可接受", dietHabitPref: "不限", fitnessHabitPref: "经常运动",
      petAttitudePref: "不限", socialHabitPref: "均衡型" },
  },
  {
    name: "赵婉清", gender: "女", birthYear: 1996, birthMonth: "2", age: 30,
    phone: "13903511206", wechat: "zwq_nurse96",
    city: "太原市", district: "晋源区", address: "山西省太原市晋源区新晋祠路19号", hometown: "山西省运城市",
    height: "168", weight: "55", education: "本科", school: "山西医科大学",
    occupation: "护士", industry: "事业单位", income: "10～20 万",
    marital: "未婚", children: "无", housing: "自有", car: "有",
    smoking: "不吸烟", drinking: "不喝",
    mbti: "ISFJ", appearanceType: "清纯气质型",
    personalityTags: ["细腻", "顾家", "直球"], personalityDesc: "三甲医院护士，三班倒但生活自律，希望找情绪稳定、能互相体谅的人。",
    hobbies: "瑜伽、烘焙、追剧", loveLanguage: "服务行动、肢体接触", conflictStyle: "不喜欢反复争论",
    familyBoundary: "看具体事情沟通", moneyStyle: "舒服开心更重要",
    seekingType: "以结婚为前提", acceptLongDistance: "不接受", marriagePlan: "1 年内", wantChildren: "想要",
    partner: { ageMin: 28, ageMax: 36, heightMin: 172, heightMax: 186, educationMin: "大专", incomeMin: "20～30 万",
      cityPreference: "同城", preferredCities: "太原市", acceptMarital: "仅未婚", acceptPartnerChildren: "不接受",
      smokingTolerance: "不接受", drinkingTolerance: "社交可", housingPref: "自有", carPref: "无也可",
      occupationPrefs: ["国企", "事业单位", "私企"], personalityPrefs: ["成熟稳重", "情绪稳定", "理性务实"],
      niceToHave: ["会做饭", "有养宠经验"], appearanceTypePrefs: ["成熟稳重型", "阳光清爽型"],
      sleepSchedulePref: "正常作息", dietHabitPref: "均衡饮食", fitnessHabitPref: "偶尔运动",
      petAttitudePref: "喜欢宠物", socialHabitPref: "爱宅家" },
  },
  {
    name: "孙博文", gender: "男", birthYear: 1993, birthMonth: "6", age: 33,
    phone: "13903511207", wechat: "sbw_sales93",
    city: "临汾市", district: "尧都区", address: "山西省临汾市尧都区解放东路102号", hometown: "山西省临汾市",
    height: "180", weight: "82", education: "本科", school: "中北大学",
    occupation: "销售经理", industry: "私企", income: "30～50 万",
    marital: "离异", children: "有（不同住）", housing: "自有", car: "有",
    smoking: "不吸烟", drinking: "社交场合",
    mbti: "ENTP", appearanceType: "硬朗有型型",
    personalityTags: ["外向", "幽默", "行动派"], personalityDesc: "做过多年销售管理，离异无带娃压力，性格爽朗，重视沟通效率。",
    hobbies: "篮球、旅行、美食", loveLanguage: "肯定言词、精心时刻", conflictStyle: "当下沟通清楚",
    familyBoundary: "边界越清晰越好", moneyStyle: "重大支出一起商量",
    seekingType: "先交朋友，自然发展", acceptLongDistance: "短期可以", marriagePlan: "看缘分", wantChildren: "看情况",
    partner: { ageMin: 27, ageMax: 35, heightMin: 160, heightMax: 172, educationMin: "大专", incomeMin: "不限",
      cityPreference: "同省", preferredCities: "临汾市、太原市", acceptMarital: "未婚或离异", acceptPartnerChildren: "看情况",
      smokingTolerance: "不接受", drinkingTolerance: "社交可", housingPref: "不限", carPref: "无也可",
      occupationPrefs: ["私企", "事业单位"], personalityPrefs: ["阳光开朗", "独立自主", "幽默风趣"],
      niceToHave: ["爱探店", "爱旅行"], appearanceTypePrefs: ["时尚精致型", "运动活力型"],
      sleepSchedulePref: "正常作息", dietHabitPref: "重口味可接受", fitnessHabitPref: "经常运动",
      petAttitudePref: "不限", socialHabitPref: "爱社交" },
  },
  {
    name: "周晓雯", gender: "女", birthYear: 2001, birthMonth: "10", age: 25,
    phone: "13903511208", wechat: "zxw_account01",
    city: "太原市", district: "尖草坪区", address: "山西省太原市尖草坪区迎新街45号", hometown: "山西省忻州市",
    height: "160", weight: "48", education: "本科", school: "山西财经大学",
    occupation: "会计", industry: "私企", income: "10～20 万",
    marital: "未婚", children: "无", housing: "租房", car: "计划购买",
    smoking: "不吸烟", drinking: "社交场合",
    mbti: "ISTP", appearanceType: "甜美可爱型",
    personalityTags: ["理性", "独立", "慢热"], personalityDesc: "四大审计出身，做事细致，周末喜欢桌游和看电影，期待真诚关系。",
    hobbies: "桌游、电影、烘焙", loveLanguage: "精心时刻、肯定言词", conflictStyle: "先各自冷静",
    familyBoundary: "小家庭自己做决定", moneyStyle: "各自独立管理",
    seekingType: "认真交往", acceptLongDistance: "不接受", marriagePlan: "2～3 年内", wantChildren: "想要",
    partner: { ageMin: 26, ageMax: 32, heightMin: 172, heightMax: 184, educationMin: "本科", incomeMin: "20～30 万",
      cityPreference: "同城", preferredCities: "太原市", acceptMarital: "仅未婚", acceptPartnerChildren: "不接受",
      smokingTolerance: "不接受", drinkingTolerance: "社交可", housingPref: "自有", carPref: "无也可",
      occupationPrefs: ["私企", "国企"], personalityPrefs: ["成熟稳重", "理性务实", "情绪稳定"],
      niceToHave: ["懂仪式感", "会做饭"], appearanceTypePrefs: ["阳光清爽型", "儒雅斯文型"],
      sleepSchedulePref: "正常作息", dietHabitPref: "均衡饮食", fitnessHabitPref: "很少运动也可",
      petAttitudePref: "可以接受", socialHabitPref: "均衡型" },
  },
  {
    name: "高宇轩", gender: "男", birthYear: 1999, birthMonth: "4", age: 27,
    phone: "13903511209", wechat: "gyx_pm99",
    city: "运城市", district: "盐湖区", address: "山西省运城市盐湖区河东东街58号", hometown: "山西省运城市",
    height: "176", weight: "68", education: "本科", school: "太原理工大学",
    occupation: "产品经理", industry: "私企", income: "20～30 万",
    marital: "未婚", children: "无", housing: "与父母同住", car: "有",
    smoking: "不吸烟", drinking: "偶尔",
    mbti: "ENFP", appearanceType: "文艺清新型",
    personalityTags: ["幽默", "爱折腾", "外向"], personalityDesc: "互联网产品经理，常往返太原出差，爱露营和咖啡，寻找能一起探索生活的人。",
    hobbies: "露营、咖啡、骑行", loveLanguage: "精心时刻、服务行动", conflictStyle: "优先安抚情绪",
    familyBoundary: "尊重父母但保持边界", moneyStyle: "舒服开心更重要",
    seekingType: "认真交往", acceptLongDistance: "可以", marriagePlan: "3～5 年内", wantChildren: "看情况",
    partner: { ageMin: 23, ageMax: 29, heightMin: 158, heightMax: 168, educationMin: "本科", incomeMin: "不限",
      cityPreference: "同省", preferredCities: "山西省内", acceptMarital: "仅未婚", acceptPartnerChildren: "不接受",
      smokingTolerance: "不接受", drinkingTolerance: "社交可", housingPref: "不限", carPref: "无也可",
      occupationPrefs: ["私企", "事业单位"], personalityPrefs: ["阳光开朗", "文艺气质", "独立自主"],
      niceToHave: ["爱旅行", "爱探店"], appearanceTypePrefs: ["甜美可爱型", "运动活力型"],
      sleepSchedulePref: "夜猫子可接受", dietHabitPref: "不限", fitnessHabitPref: "偶尔运动",
      petAttitudePref: "喜欢宠物", socialHabitPref: "爱社交" },
  },
  {
    name: "马欣怡", gender: "女", birthYear: 1998, birthMonth: "12", age: 28,
    phone: "13903511210", wechat: "mxy_ops98",
    city: "晋中市", district: "榆次区", address: "山西省晋中市榆次区安宁街77号", hometown: "山西省晋中市",
    height: "166", weight: "53", education: "硕士", school: "山西大学",
    occupation: "运营专员", industry: "私企", income: "20～30 万",
    marital: "未婚", children: "无", housing: "自有", car: "有",
    smoking: "不吸烟", drinking: "社交场合",
    mbti: "INFJ", appearanceType: "时尚精致型",
    personalityTags: ["细腻", "浪漫", "社交达人"], personalityDesc: "新媒体运营，审美和表达都在线，喜欢探店、看展，希望遇见有上进心的伴侣。",
    hobbies: "探店、看展、爵士乐", loveLanguage: "肯定言词、精心时刻", conflictStyle: "当下沟通清楚",
    familyBoundary: "小家庭自己做决定", moneyStyle: "共同规划大账",
    seekingType: "以结婚为前提", acceptLongDistance: "短期可以", marriagePlan: "1～2 年内", wantChildren: "想要",
    partner: { ageMin: 28, ageMax: 35, heightMin: 172, heightMax: 186, educationMin: "本科", incomeMin: "20～30 万",
      cityPreference: "同省", preferredCities: "晋中市、太原市", acceptMarital: "仅未婚", acceptPartnerChildren: "不接受",
      smokingTolerance: "不接受", drinkingTolerance: "社交可", housingPref: "自有", carPref: "无也可",
      occupationPrefs: ["私企", "国企", "自主创业"], personalityPrefs: ["有上进心", "成熟稳重", "幽默风趣"],
      niceToHave: ["会摄影", "懂仪式感"], appearanceTypePrefs: ["成熟稳重型", "阳光清爽型"],
      sleepSchedulePref: "正常作息", dietHabitPref: "均衡饮食", fitnessHabitPref: "偶尔运动",
      petAttitudePref: "可以接受", socialHabitPref: "均衡型" },
  },
];

function memberIdFor(idx) {
  const now = new Date();
  const ymd = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("");
  return `MQ${ymd}R${String(idx).padStart(2, "0")}${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
}

function buildAssessmentRecord(member, answers, completedAt) {
  const { dimensions, reliability, itemCounts } = assessment.scoreFromAnswers(answers);
  const partnerPrefs = member.match?.partnerPrefs || null;
  const profileCtx = assessment.extractProfileContext(member);
  return {
    version: assessment.ASSESSMENT_VERSION,
    dimensions,
    reliability,
    itemCounts,
    answers,
    analysis: assessment.generateAnalysis(dimensions, reliability, itemCounts, profileCtx, partnerPrefs),
    report: assessment.buildAssessmentReport(dimensions, reliability, completedAt, partnerPrefs, itemCounts, profileCtx),
    completedAt,
    answeredAt: completedAt,
  };
}

function buildMember(raw, idx) {
  const now = new Date();
  now.setHours(10 + idx, 0, 0, 0);
  const registeredAt = now.toISOString();
  const expires = new Date(now);
  expires.setDate(expires.getDate() + 365);

  const answers = generateAnswers(idx, raw.gender, raw.phone);
  const life = lifestyleFromAnswers(answers);

  const member = {
    memberId: memberIdFor(idx),
    token: crypto.randomBytes(16).toString("hex"),
    tier: idx % 3 === 0 ? "VIP会员" : "正式会员",
    status: "active",
    registeredAt,
    expiresAt: expires.toISOString(),
    profile: {
      name: raw.name,
      gender: raw.gender,
      birthYear: String(raw.birthYear),
      birthMonth: raw.birthMonth,
      age: String(raw.age),
      phone: raw.phone,
      wechat: raw.wechat,
      city: raw.city,
      district: raw.district,
      address: raw.address,
      hometown: raw.hometown,
      height: raw.height,
      weight: raw.weight,
      education: raw.education,
      school: raw.school,
      occupation: raw.occupation,
      industry: raw.industry,
      income: raw.income,
      marital: raw.marital,
      children: raw.children,
      housing: raw.housing,
      car: raw.car,
      smoking: raw.smoking,
      drinking: raw.drinking,
      mbti: raw.mbti,
      appearanceType: raw.appearanceType,
      ...life,
    },
    values: {
      personalityTags: raw.personalityTags,
      personalityDesc: raw.personalityDesc,
      hobbies: raw.hobbies,
      loveLanguage: raw.loveLanguage,
      conflictStyle: raw.conflictStyle,
      familyBoundary: raw.familyBoundary,
      moneyStyle: raw.moneyStyle,
    },
    match: {
      seekingType: raw.seekingType,
      acceptLongDistance: raw.acceptLongDistance,
      marriagePlan: raw.marriagePlan,
      wantChildren: raw.wantChildren,
      partnerPrefs: raw.partner,
    },
    meta: {
      source: "后台录入",
      followStatus: "新登记",
      adminNotes: `山西真实资料种子 #${idx}`,
      seedBatch: SEED_BATCH,
      profileReviewStatus: "approved",
      profileReviewedAt: registeredAt,
      profileReviewedBy: "seed-script",
      tuesdayMatchMood: "认真找对象，期待遇见同频的人",
      updatedAt: registeredAt,
    },
  };

  const completedAt = new Date(now.getTime() + 3600000).toISOString();
  member.assessment = buildAssessmentRecord(member, answers, completedAt);
  return member;
}

async function deleteBatch(batch) {
  const { rows } = await db.query(
    `DELETE FROM members WHERE meta->>'seedBatch' = $1 RETURNING member_id`,
    [batch]
  );
  return rows.length;
}

async function main() {
  const force = process.argv.includes("--force");
  await db.waitForDb();
  await db.initSchema();

  const existing = await db.query(
    `SELECT COUNT(*)::int AS n FROM members WHERE meta->>'seedBatch' = $1`,
    [SEED_BATCH]
  );
  if (existing.rows[0].n >= MEMBERS.length && !force) {
    console.log(`[seed] 已有 ${existing.rows[0].n} 条 ${SEED_BATCH} 数据，跳过。使用 --force 重新写入。`);
    process.exit(0);
  }

  if (force || existing.rows[0].n > 0) {
    const n = await deleteBatch(SEED_BATCH);
    if (n) console.log(`[seed] 已删除旧批次 ${SEED_BATCH}：${n} 条`);
  }

  const removedOld = await deleteBatch(OLD_BATCH);
  if (removedOld) console.log(`[seed] 已清理旧测试批次 ${OLD_BATCH}：${removedOld} 条`);

  const usedPhones = new Set();
  const { rows: phoneRows } = await db.query(
    `SELECT profile->>'phone' AS phone FROM members WHERE profile->>'phone' IS NOT NULL`
  );
  phoneRows.forEach((r) => { if (r.phone) usedPhones.add(r.phone); });

  const created = [];
  for (let i = 0; i < MEMBERS.length; i++) {
    const raw = MEMBERS[i];
    if (usedPhones.has(raw.phone)) {
      console.warn(`[seed] 手机号 ${raw.phone} 已存在，跳过 ${raw.name}`);
      continue;
    }
    const member = buildMember(raw, i + 1);
    const score = manage.profileCompleteness(member);
    if (score < 100) {
      console.warn(`[seed] 警告 ${member.profile.name} 完整度 ${score}%`);
    }
    await db.upsertMember(member);
    usedPhones.add(raw.phone);
    created.push({
      memberId: member.memberId,
      name: member.profile.name,
      gender: member.profile.gender,
      phone: member.profile.phone,
      city: member.profile.city,
      completeness: score,
    });
  }

  console.log(`\n[seed] 已写入 ${created.length} 条山西真实会员（批次 ${SEED_BATCH}）`);
  for (const row of created) {
    console.log(`  · ${row.name}（${row.gender}）${row.phone} ${row.city} ${row.memberId} 完整度${row.completeness}%`);
  }
  await db.pool.end();
}

main().catch((e) => {
  console.error("[seed] 失败:", e);
  process.exit(1);
});
