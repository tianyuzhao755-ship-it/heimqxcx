/**
 * 生成 10 条资料完整度 100% 的随机测试会员
 * 用法: node scripts/seed-complete-test-members.mjs [--count=10]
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
const appearanceTypes = require(path.join(root, "heartpick-backend", "appearance-types.js"));
const { PERSONALITY_OPTIONS } = require(path.join(root, "heartpick-backend", "partner-matching.js"));

const SEED_BATCH = "complete-test-v1";
const COUNT = Math.max(1, parseInt(process.argv.find((a) => a.startsWith("--count="))?.slice(8) || "10", 10));

const SURNAMES = ["王", "李", "张", "刘", "陈", "杨", "赵", "黄", "周", "吴"];
const GIVEN_M = ["伟", "强", "磊", "洋", "杰", "涛", "明", "浩", "宇", "博"];
const GIVEN_F = ["芳", "娜", "敏", "静", "丽", "娟", "婷", "雪", "琳", "慧"];
const CITIES = ["成都市", "重庆市", "西安市", "昆明市", "贵阳市", "长沙市", "武汉市", "杭州市"];
const MBTI = ["INFJ", "ENFP", "ISTJ", "ENTP", "ISFP", "ESTJ", "INFP", "ESFJ"];
const LOVE_LANG = ["行动陪伴", "言语肯定", "贴心礼物", "肢体接触", "高质量相处"];
const CONFLICT = ["冷静沟通", "先缓一缓再聊", "直接说开", "写下来再谈"];
const FAMILY_BOUND = ["适度独立", "亲近但有边界", "周末常聚", "节假日一起"];
const MONEY_STYLE = ["理性规划", "该花就花", "偏节俭", "共同账户"];
const NICE_TO_HAVE = ["爱旅行", "会做饭", "爱运动", "喜欢猫", "爱摄影", "会乐器", "爱阅读", "慢热真诚"];
const OCC_PREFS = ["互联网", "教育", "医疗", "金融", "设计", "创业", "公务员"];

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}
function pickN(arr, n) {
  const copy = [...arr];
  const out = [];
  for (let i = 0; i < n && copy.length; i++) {
    const idx = Math.floor(Math.random() * copy.length);
    out.push(copy.splice(idx, 1)[0]);
  }
  return out;
}
function randInt(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

function buildRandomAnswers() {
  const answers = {};
  for (const q of assessment.QUESTIONS) {
    if (q.type === "likert") answers[q.id] = String(randInt(1, 5));
    else if (q.type === "choice" && q.options?.length) {
      answers[q.id] = String(randInt(0, q.options.length - 1));
    }
  }
  return answers;
}

function buildPartnerPrefs(gender, age, city) {
  const ageMin = Math.max(22, age - randInt(2, 5));
  const ageMax = Math.min(45, age + randInt(2, 6));
  const heightMin = gender === "男" ? randInt(158, 165) : randInt(172, 178);
  const heightMax = gender === "男" ? randInt(172, 182) : randInt(185, 195);
  const prefAppearance = appearanceTypes.appearancePrefOptionsForGender(gender);
  return {
    ageMin,
    ageMax,
    heightMin,
    heightMax,
    educationMin: pick(["大专", "本科", "硕士"]),
    incomeMin: pick(["10～20 万", "20～30 万", "30～50 万"]),
    cityPreference: pick(["同城", "同省", "不限"]),
    preferredCities: pick([city, `${city}及周边`, "不限"]),
    acceptMarital: pick(["仅未婚", "未婚或离异", "不限"]),
    acceptPartnerChildren: pick(["不接受", "看情况", "接受"]),
    smokingTolerance: pick(["不接受", "偶尔可", "不限"]),
    drinkingTolerance: pick(["社交可", "偶尔可", "不限"]),
    housingPref: pick(["自有", "租房可", "不限"]),
    carPref: pick(["有更好", "无也可", "不限"]),
    occupationPrefs: pickN(OCC_PREFS, randInt(2, 4)),
    personalityPrefs: pickN(PERSONALITY_OPTIONS, randInt(3, 6)),
    niceToHave: pickN(NICE_TO_HAVE, randInt(2, 4)),
    appearanceTypePrefs: pickN(prefAppearance, randInt(2, 4)),
    locationNote: city,
  };
}

async function generateUniquePhone(used) {
  for (let t = 0; t < 200; t++) {
    const phone = `139${String(randInt(10000000, 99999999))}`;
    if (used.has(phone)) continue;
    const existing = await db.findMemberByPhone(phone);
    if (!existing) {
      used.add(phone);
      return phone;
    }
  }
  throw new Error("无法生成唯一手机号");
}

function memberIdFor(idx) {
  const now = new Date();
  const ymd = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("");
  return `MQ${ymd}T${String(idx).padStart(2, "0")}${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
}

async function buildCompleteMember(idx, usedPhones) {
  const gender = idx % 2 === 0 ? "男" : "女";
  const age = randInt(24, 38);
  const birthYear = new Date().getFullYear() - age;
  const city = pick(CITIES);
  const name =
    pick(SURNAMES) +
    pick(gender === "男" ? GIVEN_M : GIVEN_F) +
    (Math.random() > 0.5 ? pick(gender === "男" ? GIVEN_M : GIVEN_F) : "");
  const pp = buildPartnerPrefs(gender, age, city);
  const now = new Date();
  const registeredAt = now.toISOString();
  const expires = new Date(now);
  expires.setDate(expires.getDate() + randInt(90, 365));
  const appearanceOpts = appearanceTypes.appearanceTypeOptionsForMember(gender);

  const member = {
    memberId: memberIdFor(idx),
    token: crypto.randomBytes(16).toString("hex"),
    tier: pick(["体验会员", "正式会员", "季度会员"]),
    status: "active",
    registeredAt,
    expiresAt: expires.toISOString(),
    profile: {
      name,
      gender,
      birthYear: String(birthYear),
      birthMonth: String(randInt(1, 12)).padStart(2, "0"),
      age: String(age),
      phone: await generateUniquePhone(usedPhones),
      wechat: `wx_${name}_${randInt(1000, 9999)}`,
      city,
      address: `${city}${pick(["锦江区", "武侯区", "高新区", "青羊区"])}${pick(["天府大道", "春熙路", "建设路", "桐梓林"])}${randInt(1, 200)}号`,
      hometown: pick(["四川省成都市", "四川省绵阳市", "重庆市", "陕西省西安市", "湖北省武汉市"]),
      height: String(gender === "男" ? randInt(170, 188) : randInt(158, 172)),
      weight: String(gender === "男" ? randInt(62, 85) : randInt(46, 62)),
      education: pick(["本科", "硕士", "大专"]),
      school: pick(["四川大学", "电子科技大学", "西南交通大学", "重庆大学", "西安交通大学"]),
      occupation: pick(["产品经理", "软件工程师", "设计师", "教师", "医生", "运营经理", "数据分析师"]),
      industry: pick(["互联网", "教育", "医疗", "金融", "传媒"]),
      income: pick(["10～20 万", "20～30 万", "30～50 万", "50～80 万"]),
      marital: pick(["未婚", "离异"]),
      children: pick(["无", "无", "有，不同住"]),
      housing: pick(["自有", "租房", "与父母同住"]),
      car: pick(["有", "无", "计划购买"]),
      smoking: pick(["不吸烟", "偶尔"]),
      drinking: pick(["不饮酒", "社交场合", "偶尔"]),
      mbti: pick(MBTI),
      appearanceType: pick(appearanceOpts),
      photoNote: "测试数据：生活照已上传",
    },
    values: {
      personalityTags: pickN(["慢热", "外向", "独立", "幽默", "细腻", "理性", "浪漫", "行动派"], randInt(3, 5)),
      personalityDesc: pick([
        "慢热但真诚，熟悉后很健谈",
        "外向开朗，喜欢组局认识新朋友",
        "独立有主见，也懂得倾听",
        "细腻温柔，重视情绪价值",
        "理性务实，但愿意为喜欢的人浪漫",
      ]),
      hobbies: pick(["健身、徒步、咖啡", "摄影、旅行、探店", "阅读、电影、爵士乐", "露营、桌游、烹饪", "跑步、骑行、展览"]),
      loveLanguage: pick(LOVE_LANG),
      conflictStyle: pick(CONFLICT),
      familyBoundary: pick(FAMILY_BOUND),
      moneyStyle: pick(MONEY_STYLE),
    },
    match: {
      seekingType: pick(["认真恋爱", "以结婚为前提交往", "先交朋友，自然发展"]),
      acceptLongDistance: pick(["不接受", "短期可以", "可以"]),
      marriagePlan: pick(["1-2年内", "2-3年内", "顺其自然"]),
      wantChildren: pick(["想要", "看情况", "暂不确定"]),
      partnerPrefs: pp,
    },
    meta: {
      source: "测试数据",
      followStatus: pick(["新登记", "已联系", "匹配中", "体验会员"]),
      adminNotes: `完整度测试种子 #${idx}`,
      seedBatch: SEED_BATCH,
      profileReviewStatus: "approved",
      profileReviewedAt: registeredAt,
      profileReviewedBy: "seed-script",
      updatedAt: registeredAt,
    },
  };

  const { dimensions, reliability, itemCounts } = assessment.scoreFromAnswers(buildRandomAnswers());
  const completedAt = new Date(now.getTime() + 3600000).toISOString();
  const report = assessment.buildAssessmentReport(dimensions, reliability, completedAt, pp);
  const analysis = assessment.generateAnalysis(dimensions, reliability);
  member.assessment = {
    version: 2,
    dimensions,
    reliability,
    itemCounts,
    analysis,
    report,
    completedAt,
    answeredAt: completedAt,
  };

  return member;
}

async function main() {
  await db.waitForDb();
  await db.initSchema();

  const usedPhones = new Set();
  const created = [];

  for (let i = 1; i <= COUNT; i++) {
    const member = await buildCompleteMember(i, usedPhones);
    const score = manage.profileCompleteness(member);
    if (score < 100) {
      console.warn(`[seed] 警告 ${member.memberId} 完整度仅 ${score}%`);
    }
    await db.upsertMember(member);
    created.push({
      memberId: member.memberId,
      name: member.profile.name,
      phone: member.profile.phone,
      city: member.profile.city,
      completeness: score,
    });
  }

  console.log(`[seed] 已写入 ${created.length} 条完整测试会员（批次 ${SEED_BATCH}）`);
  for (const row of created) {
    console.log(
      `  · ${row.name} ${row.phone} ${row.city} ${row.memberId} 完整度${row.completeness}%`
    );
  }
  process.exit(0);
}

main().catch((e) => {
  console.error("[seed] 失败:", e);
  process.exit(1);
});
