#!/usr/bin/env node
/**
 * 生成 20 条「中等匹配」测试会员（全部含煤球测评，姓名互不重复）
 *
 * 用法：
 *   node backend/seed-medium-match.js
 *   node backend/seed-medium-match.js --force   # 删除同批次后重建
 *
 * Docker：
 *   docker compose exec backend node seed-medium-match.js --force
 */

const crypto = require('crypto');
const db = require('./db');
const assessment = require('./assessment');

const SEED_MARKER = 'seed-medium-match-v1';
const COUNT = 20;

const NICE_TO_HAVE = [
  '同频三观', '生活方式合拍', '会做饭', '爱运动', '有幽默感', '顾家', '会沟通', '爱旅行',
];

const PARTNER_PERSONALITY = [
  '温柔体贴', '幽默风趣', '成熟稳重', '阳光开朗', '独立自主',
  '顾家型', '理性务实', '慢热内敛', '情绪稳定', '有上进心',
];

const TAGS = ['慢热', '外向', '独立', '顾家', '事业心', '浪漫', '理性', '幽默', '细腻', '直球'];

/** 20 个不重名会员模板（10 男 10 女，中等匹配 cohort） */
const MEMBER_TEMPLATES = [
  {
    name: '王泽宁', gender: '男', age: 29, birthYear: '1997', height: '178', weight: '72',
    education: '本科', school: '太原理工大学', occupation: '产品经理', industry: '私企', income: '20～30 万',
    city: '太原市', district: '小店区', hometown: '山西省太原市', address: '山西省太原市小店区学府街88号',
    housing: '自有', car: '有', smoking: '不吸烟', drinking: '社交场合', marital: '未婚', children: '无',
    personalityTags: ['理性', '幽默', '事业心'], personalityDesc: '慢热但靠谱，工作稳定，周末喜欢探店和跑步。',
    hobbies: '跑步、探店、电影', seekingType: '以结婚为前提交往',
    partnerPersonality: ['温柔体贴', '情绪稳定', '理性务实'],
    niceToHave: ['会沟通', '爱旅行', '生活方式合拍'],
    housingPref: '自有', carPref: '无也可',
  },
  {
    name: '林语棠', gender: '女', age: 28, birthYear: '1998', height: '165', weight: '52',
    education: '本科', school: '山西大学', occupation: 'UI设计师', industry: '私企', income: '20～30 万',
    city: '太原市', district: '迎泽区', hometown: '山西省临汾市', address: '山西省太原市迎泽区解放路126号',
    housing: '租房', car: '无', smoking: '不吸烟', drinking: '不喝', marital: '未婚', children: '无',
    personalityTags: ['细腻', '独立', '慢热'], personalityDesc: '喜欢安静的生活节奏，重视沟通，期待同频的关系。',
    hobbies: '绘画、咖啡、阅读', seekingType: '认真恋爱',
    partnerPersonality: ['成熟稳重', '幽默风趣', '有上进心'],
    niceToHave: ['同频三观', '会做饭', '有幽默感'],
    housingPref: '租房可接受', carPref: '不限',
  },
  {
    name: '李浩然', gender: '男', age: 31, birthYear: '1995', height: '182', weight: '78',
    education: '硕士', school: '山西财经大学', occupation: '金融分析师', industry: '国企', income: '30～50 万',
    city: '太原市', district: '万柏林区', hometown: '山西省大同市', address: '山西省太原市万柏林区长风街56号',
    housing: '与父母同住', car: '有', smoking: '偶尔', drinking: '社交场合', marital: '未婚', children: '无',
    personalityTags: ['理性', '顾家', '直球'], personalityDesc: '务实型，重视长期规划，希望找能一起经营生活的人。',
    hobbies: '健身、徒步、音乐', seekingType: '以结婚为前提交往',
    partnerPersonality: ['顾家型', '情绪稳定', '温柔体贴'],
    niceToHave: ['顾家', '爱运动', '会沟通'],
    housingPref: '不限', carPref: '计划购买可',
  },
  {
    name: '何清妍', gender: '女', age: 30, birthYear: '1996', height: '163', weight: '50',
    education: '本科', school: '山西师范大学', occupation: '小学教师', industry: '编制', income: '10～20 万',
    city: '太原市', district: '杏花岭区', hometown: '山西省太原市', address: '山西省太原市杏花岭区府东街19号',
    housing: '自有', car: '计划购买', smoking: '不吸烟', drinking: '社交场合', marital: '未婚', children: '无',
    personalityTags: ['顾家', '细腻', '浪漫'], personalityDesc: '性格温和，喜欢有仪式感的日常，也接受平淡中的小确幸。',
    hobbies: '烹饪、瑜伽、旅行', seekingType: '以结婚为前提交往',
    partnerPersonality: ['成熟稳重', '顾家型', '阳光开朗'],
    niceToHave: ['生活方式合拍', '会沟通', '爱旅行'],
    housingPref: '与父母同住亦可', carPref: '无也可',
  },
  {
    name: '张慕晨', gender: '男', age: 27, birthYear: '1999', height: '176', weight: '70',
    education: '本科', school: '中北大学', occupation: '软件工程师', industry: '私企', income: '20～30 万',
    city: '太原市', district: '尖草坪区', hometown: '山西省运城市', address: '山西省太原市尖草坪区迎新街33号',
    housing: '租房', car: '无', smoking: '不吸烟', drinking: '不喝', marital: '未婚', children: '无',
    personalityTags: ['宅系', '理性', '慢热'], personalityDesc: '程序员日常，偏宅但愿意为爱出门，希望对方理解我的工作节奏。',
    hobbies: '游戏、电影、撸猫', seekingType: '先交朋友，自然发展',
    partnerPersonality: ['慢热内敛', '独立自主', '理性务实'],
    niceToHave: ['同频三观', '有幽默感', '会沟通'],
    housingPref: '租房可接受', carPref: '不限',
  },
  {
    name: '郭若溪', gender: '女', age: 27, birthYear: '1999', height: '168', weight: '54',
    education: '本科', school: '太原师范学院', occupation: '运营专员', industry: '私企', income: '10～20 万',
    city: '太原市', district: '晋源区', hometown: '山西省晋中市', address: '山西省太原市晋源区南中环77号',
    housing: '租房', car: '无', smoking: '不吸烟', drinking: '社交场合', marital: '未婚', children: '无',
    personalityTags: ['外向', '幽默', '爱折腾'], personalityDesc: '爱尝试新鲜事物，但也希望感情里能安定下来。',
    hobbies: '探店、剧本杀、摄影', seekingType: '认真恋爱',
    partnerPersonality: ['幽默风趣', '阳光开朗', '有上进心'],
    niceToHave: ['爱运动', '生活方式合拍', '会做饭'],
    housingPref: '不限', carPref: '无也可',
  },
  {
    name: '刘子谦', gender: '男', age: 33, birthYear: '1993', height: '180', weight: '75',
    education: '本科', school: '山西大学', occupation: '建筑师', industry: '外企', income: '30～50 万',
    city: '太原市', district: '小店区', hometown: '山西省太原市', address: '山西省太原市小店区亲贤北街12号',
    housing: '自有', car: '有', smoking: '不吸烟', drinking: '社交场合', marital: '未婚', children: '无',
    personalityTags: ['独立', '浪漫', '行动派'], personalityDesc: '喜欢设计和旅行，期待找一个能聊得来、也能一起规划未来的人。',
    hobbies: '旅行、摄影、看展', seekingType: '以结婚为前提交往',
    partnerPersonality: ['温柔体贴', '独立自主', '情绪稳定'],
    niceToHave: ['爱旅行', '同频三观', '会沟通'],
    housingPref: '自有', carPref: '须有',
  },
  {
    name: '马书瑶', gender: '女', age: 32, birthYear: '1994', height: '162', weight: '49',
    education: '硕士', school: '山西医科大学', occupation: '护士', industry: '编制', income: '20～30 万',
    city: '太原市', district: '迎泽区', hometown: '山西省长治市', address: '山西省太原市迎泽区建设南路205号',
    housing: '自有', car: '有', smoking: '不吸烟', drinking: '不喝', marital: '未婚', children: '无',
    personalityTags: ['顾家', '细腻', '佛系'], personalityDesc: '工作轮班较忙，希望对方体贴包容，一起把生活过得有温度。',
    hobbies: '烹饪、阅读、散步', seekingType: '以结婚为前提交往',
    partnerPersonality: ['成熟稳重', '顾家型', '温柔体贴'],
    niceToHave: ['顾家', '会做饭', '生活方式合拍'],
    housingPref: '不限', carPref: '不限',
  },
  {
    name: '陈逸轩', gender: '男', age: 28, birthYear: '1998', height: '177', weight: '68',
    education: '大专', school: '山西职业技术学院', occupation: '销售经理', industry: '私企', income: '20～30 万',
    city: '太原市', district: '万柏林区', hometown: '山西省吕梁市', address: '山西省太原市万柏林区千峰南路66号',
    housing: '与父母同住', car: '计划购买', smoking: '偶尔', drinking: '社交场合', marital: '未婚', children: '无',
    personalityTags: ['外向', '直球', '社交达人'], personalityDesc: '性格爽朗，喜欢交朋友，感情上希望直来直去、不猜谜。',
    hobbies: '篮球、美食、音乐', seekingType: '认真恋爱',
    partnerPersonality: ['阳光开朗', '幽默风趣', '直球型'],
    niceToHave: ['有幽默感', '爱运动', '会沟通'],
    housingPref: '与父母同住亦可', carPref: '计划购买可',
  },
  {
    name: '罗雅静', gender: '女', age: 29, birthYear: '1997', height: '166', weight: '53',
    education: '本科', school: '山西财经大学', occupation: '会计', industry: '国企', income: '20～30 万',
    city: '太原市', district: '小店区', hometown: '山西省太原市', address: '山西省太原市小店区坞城路158号',
    housing: '自有', car: '有', smoking: '不吸烟', drinking: '社交场合', marital: '未婚', children: '无',
    personalityTags: ['理性', '独立', '慢热'], personalityDesc: '做事有条理，感情里需要慢慢建立信任，重视三观合拍。',
    hobbies: '阅读、瑜伽、烘焙', seekingType: '以结婚为前提交往',
    partnerPersonality: ['理性务实', '情绪稳定', '成熟稳重'],
    niceToHave: ['同频三观', '会沟通', '顾家'],
    housingPref: '自有', carPref: '无也可',
  },
  {
    name: '杨景行', gender: '男', age: 30, birthYear: '1996', height: '181', weight: '76',
    education: '本科', school: '太原理工大学', occupation: '土木工程师', industry: '国企', income: '30～50 万',
    city: '太原市', district: '杏花岭区', hometown: '山西省忻州市', address: '山西省太原市杏花岭区北大街41号',
    housing: '计划购房', car: '有', smoking: '不吸烟', drinking: '不喝', marital: '未婚', children: '无',
    personalityTags: ['顾家', '理性', '事业心'], personalityDesc: '工作偏现场，但周末会留给家人和另一半，希望找踏实的人。',
    hobbies: '钓鱼、徒步、电影', seekingType: '以结婚为前提交往',
    partnerPersonality: ['顾家型', '温柔体贴', '成熟稳重'],
    niceToHave: ['生活方式合拍', '会做饭', '爱旅行'],
    housingPref: '计划购房可', carPref: '不限',
  },
  {
    name: '徐婉清', gender: '女', age: 26, birthYear: '2000', height: '164', weight: '48',
    education: '本科', school: '山西大学', occupation: '新媒体编辑', industry: '私企', income: '10～20 万',
    city: '太原市', district: '迎泽区', hometown: '山西省晋城市', address: '山西省太原市迎泽区柳巷89号',
    housing: '租房', car: '无', smoking: '不吸烟', drinking: '社交场合', marital: '未婚', children: '无',
    personalityTags: ['浪漫', '幽默', '爱折腾'], personalityDesc: '文字工作者，脑洞比较大，希望遇见能接住我梗的人。',
    hobbies: '写作、探店、看展', seekingType: '认真恋爱',
    partnerPersonality: ['幽默风趣', '阳光开朗', '有上进心'],
    niceToHave: ['有幽默感', '同频三观', '爱旅行'],
    housingPref: '租房可接受', carPref: '不限',
  },
  {
    name: '赵文博', gender: '男', age: 32, birthYear: '1994', height: '179', weight: '74',
    education: '硕士', school: '山西大学', occupation: '高校辅导员', industry: '编制', income: '20～30 万',
    city: '太原市', district: '尖草坪区', hometown: '山西省太原市', address: '山西省太原市尖草坪区新兰路28号',
    housing: '自有', car: '有', smoking: '不吸烟', drinking: '社交场合', marital: '未婚', children: '无',
    personalityTags: ['细腻', '顾家', '慢热'], personalityDesc: '日常和学生打交道，私下比较温和，期待稳定长久的感情。',
    hobbies: '阅读、羽毛球、烹饪', seekingType: '以结婚为前提交往',
    partnerPersonality: ['温柔体贴', '情绪稳定', '顾家型'],
    niceToHave: ['会沟通', '顾家', '生活方式合拍'],
    housingPref: '不限', carPref: '无也可',
  },
  {
    name: '孙知夏', gender: '女', age: 31, birthYear: '1995', height: '167', weight: '55',
    education: '本科', school: '中北大学', occupation: '人力资源', industry: '私企', income: '20～30 万',
    city: '太原市', district: '万柏林区', hometown: '山西省阳泉市', address: '山西省太原市万柏林区和平北路102号',
    housing: '与父母同住', car: '有', smoking: '不吸烟', drinking: '不喝', marital: '未婚', children: '无',
    personalityTags: ['外向', '独立', '理性'], personalityDesc: '善于倾听，也看重边界感，希望双方都能保持成长。',
    hobbies: '健身、旅行、咖啡', seekingType: '以结婚为前提交往',
    partnerPersonality: ['成熟稳重', '独立自主', '理性务实'],
    niceToHave: ['爱运动', '会沟通', '同频三观'],
    housingPref: '与父母同住亦可', carPref: '计划购买可',
  },
  {
    name: '黄思远', gender: '男', age: 26, birthYear: '2000', height: '175', weight: '66',
    education: '本科', school: '山西农业大学', occupation: '农业技术员', industry: '国企', income: '10～20 万',
    city: '太原市', district: '晋源区', hometown: '山西省临汾市', address: '山西省太原市晋源区义井街7号',
    housing: '租房', car: '无', smoking: '不吸烟', drinking: '不喝', marital: '未婚', children: '无',
    personalityTags: ['佛系', '慢热', '顾家'], personalityDesc: '工作稳定但不卷，喜欢简单生活，希望慢慢认识对的人。',
    hobbies: '徒步、摄影、养狗', seekingType: '先交朋友，自然发展',
    partnerPersonality: ['慢热内敛', '温柔体贴', '顾家型'],
    niceToHave: ['生活方式合拍', '爱旅行', '会做饭'],
    housingPref: '不限', carPref: '不限',
  },
  {
    name: '胡映雪', gender: '女', age: 33, birthYear: '1993', height: '160', weight: '51',
    education: '硕士', school: '太原理工大学', occupation: '数据分析师', industry: '私企', income: '30～50 万',
    city: '太原市', district: '小店区', hometown: '山西省大同市', address: '山西省太原市小店区长治路221号',
    housing: '自有', car: '有', smoking: '不吸烟', drinking: '社交场合', marital: '未婚', children: '无',
    personalityTags: ['理性', '独立', '事业心'], personalityDesc: '逻辑型选手，感情里也需要理性沟通，不接受冷暴力。',
    hobbies: '滑雪、阅读、电影', seekingType: '以结婚为前提交往',
    partnerPersonality: ['理性务实', '情绪稳定', '有上进心'],
    niceToHave: ['同频三观', '会沟通', '爱运动'],
    housingPref: '自有', carPref: '须有',
  },
  {
    name: '周嘉木', gender: '男', age: 29, birthYear: '1997', height: '183', weight: '80',
    education: '本科', school: '山西大学', occupation: '律师', industry: '自主创业', income: '30～50 万',
    city: '太原市', district: '迎泽区', hometown: '山西省太原市', address: '山西省太原市迎泽区桃园南路55号',
    housing: '自有', car: '有', smoking: '不吸烟', drinking: '社交场合', marital: '未婚', children: '无',
    personalityTags: ['直球', '理性', '事业心'], personalityDesc: '说话比较直接，重视承诺和边界，希望找能互相尊重的人。',
    hobbies: '跑步、辩论、旅行', seekingType: '认真恋爱',
    partnerPersonality: ['独立自主', '成熟稳重', '情绪稳定'],
    niceToHave: ['会沟通', '同频三观', '有幽默感'],
    housingPref: '不限', carPref: '不限',
  },
  {
    name: '朱乐怡', gender: '女', age: 28, birthYear: '1998', height: '165', weight: '50',
    education: '本科', school: '山西传媒学院', occupation: '视频剪辑', industry: '私企', income: '10～20 万',
    city: '太原市', district: '万柏林区', hometown: '山西省朔州市', address: '山西省太原市万柏林区西矿街18号',
    housing: '租房', car: '无', smoking: '不吸烟', drinking: '社交场合', marital: '未婚', children: '无',
    personalityTags: ['浪漫', '外向', '爱折腾'], personalityDesc: '创意工作者，作息不太规律但认真对感情，希望对方包容。',
    hobbies: '剪辑、音乐、探店', seekingType: '认真恋爱',
    partnerPersonality: ['幽默风趣', '阳光开朗', '温柔体贴'],
    niceToHave: ['有幽默感', '生活方式合拍', '爱旅行'],
    housingPref: '租房可接受', carPref: '无也可',
  },
  {
    name: '吴承言', gender: '男', age: 34, birthYear: '1992', height: '177', weight: '73',
    education: '本科', school: '山西财经大学', occupation: '银行客户经理', industry: '国企', income: '30～50 万',
    city: '太原市', district: '杏花岭区', hometown: '山西省太原市', address: '山西省太原市杏花岭区涧河路36号',
    housing: '自有', car: '有', smoking: '偶尔', drinking: '社交场合', marital: '离异', children: '无',
    personalityTags: ['成熟', '顾家', '理性'], personalityDesc: '经历过一段婚姻，更清楚自己要什么，希望找能踏实过日子的人。',
    hobbies: '高尔夫、阅读、烹饪', seekingType: '以结婚为前提交往',
    partnerPersonality: ['成熟稳重', '顾家型', '情绪稳定'],
    niceToHave: ['顾家', '会做饭', '会沟通'],
    housingPref: '不限', carPref: '不限',
    acceptMarital: '未婚或离异',
  },
  {
    name: '高舒涵', gender: '女', age: 30, birthYear: '1996', height: '169', weight: '56',
    education: '本科', school: '山西大学', occupation: '市场策划', industry: '私企', income: '20～30 万',
    city: '太原市', district: '小店区', hometown: '山西省运城市', address: '山西省太原市小店区体育路99号',
    housing: '计划购房', car: '计划购买', smoking: '不吸烟', drinking: '社交场合', marital: '未婚', children: '无',
    personalityTags: ['外向', '幽默', '事业心'], personalityDesc: '活动比较多，但认定了会很专一，期待同频的伴侣。',
    hobbies: '策划活动、旅行、健身', seekingType: '以结婚为前提交往',
    partnerPersonality: ['阳光开朗', '有上进心', '幽默风趣'],
    niceToHave: ['爱运动', '同频三观', '生活方式合拍'],
    housingPref: '计划购房可', carPref: '计划购买可',
  },
];

function hasFlag(name) {
  return process.argv.includes(name);
}

function generateMemberId(idx) {
  const now = new Date();
  const ymd = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('');
  return `MQ${ymd}M${String(idx).padStart(2, '0')}${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

function generatePhone(used, idx) {
  const base = 13800000000 + idx * 137;
  let phone = String(base);
  while (used.has(phone)) phone = String(parseInt(phone, 10) + 1);
  used.add(phone);
  return phone;
}

function buildMediumAnswers(seedIdx) {
  const answers = {};
  let qIdx = 0;
  for (const q of assessment.QUESTIONS) {
    if (q.type === 'likert') {
      const mod = (seedIdx + qIdx) % 5;
      const val = mod <= 2 ? 3 : (mod === 3 ? 2 : 4);
      answers[q.id] = String(val);
    } else if (q.type === 'choice' && q.options?.length) {
      answers[q.id] = String((seedIdx + qIdx) % q.options.length);
    }
    qIdx += 1;
  }
  return answers;
}

/** 将各维度调整到 42～58「中等」档，并重新生成分析与报告 */
function buildMediumAssessment(seedIdx, partnerPrefs) {
  const { reliability, itemCounts } = assessment.scoreFromAnswers(
    buildMediumAnswers(seedIdx)
  );
  const dimensions = {};
  assessment.DIMENSIONS.forEach((k, i) => {
    const jitter = ((seedIdx * 13 + i * 17) % 17) - 8;
    dimensions[k] = Math.max(42, Math.min(58, 50 + jitter));
  });
  const completedAt = new Date().toISOString();
  return {
    version: 2,
    dimensions,
    reliability,
    itemCounts,
    analysis: assessment.generateAnalysis(dimensions, reliability, itemCounts, null, partnerPrefs),
    report: assessment.buildAssessmentReport(dimensions, reliability, completedAt, partnerPrefs, itemCounts, null),
    completedAt,
    answeredAt: completedAt,
  };
}

function buildPartnerPrefs(t, gender) {
  const age = t.age;
  return {
    ageMin: Math.max(22, age - 4),
    ageMax: Math.min(40, age + 4),
    heightMin: gender === '男' ? 158 : 170,
    heightMax: gender === '男' ? 175 : 188,
    educationMin: '本科',
    incomeMin: '10～20 万',
    cityPreference: '同城',
    preferredCities: '太原市',
    acceptMarital: t.acceptMarital || '不限',
    acceptPartnerChildren: '看情况',
    smokingTolerance: '偶尔可',
    drinkingTolerance: '社交可',
    housingPref: t.housingPref || '不限',
    carPref: t.carPref || '不限',
    occupationPref: '不限',
    personalityPrefs: t.partnerPersonality,
    niceToHave: t.niceToHave,
  };
}

function buildMember(t, idx, usedPhones) {
  const now = new Date();
  now.setDate(now.getDate() - idx * 2);
  const registeredAt = now.toISOString();
  const expires = new Date(now);
  expires.setDate(expires.getDate() + 180);
  const pp = buildPartnerPrefs(t, t.gender);

  const member = {
    memberId: generateMemberId(idx),
    token: crypto.randomBytes(16).toString('hex'),
    tier: idx % 3 === 0 ? 'VIP会员' : '体验会员',
    status: 'active',
    registeredAt,
    expiresAt: expires.toISOString(),
    profile: {
      name: t.name,
      gender: t.gender,
      birthYear: t.birthYear,
      birthMonth: `${(idx % 12) + 1}月`,
      age: String(t.age),
      phone: generatePhone(usedPhones, idx),
      wechat: `wx_${t.name}_${100 + idx}`,
      city: t.city,
      district: t.district,
      address: t.address,
      hometown: t.hometown,
      height: t.height,
      weight: t.weight,
      education: t.education,
      school: t.school,
      occupation: t.occupation,
      industry: t.industry,
      income: t.income,
      marital: t.marital,
      children: t.children,
      housing: t.housing,
      car: t.car,
      smoking: t.smoking,
      drinking: t.drinking,
    },
    values: {
      personalityTags: t.personalityTags,
      personalityDesc: t.personalityDesc,
      hobbies: t.hobbies,
    },
    match: {
      seekingType: t.seekingType,
      acceptLongDistance: '短期可以',
      marriagePlan: '1～2 年内',
      wantChildren: '看情况',
      ageRange: `${pp.ageMin}～${pp.ageMax}岁`,
      partnerPrefs: pp,
    },
    meta: {
      source: 'seed-medium-match',
      followStatus: '匹配中',
      adminNotes: '中等匹配测试数据',
      seedBatch: SEED_MARKER,
      updatedAt: registeredAt,
    },
  };

  member.assessment = buildMediumAssessment(idx, pp);
  member.assessment.completedAt = new Date(now.getTime() + 86400000).toISOString();
  member.assessment.answeredAt = member.assessment.completedAt;

  return member;
}

async function deleteSeedMembers() {
  const { rows } = await db.query(
    `DELETE FROM members WHERE meta->>'seedBatch' = $1 RETURNING member_id`,
    [SEED_MARKER]
  );
  return rows.length;
}

async function countSeedMembers() {
  const { rows } = await db.query(
    `SELECT COUNT(*)::int AS n FROM members WHERE meta->>'seedBatch' = $1`,
    [SEED_MARKER]
  );
  return rows[0]?.n || 0;
}

async function main() {
  const force = hasFlag('--force');

  if (MEMBER_TEMPLATES.length !== COUNT) {
    throw new Error(`模板数量 ${MEMBER_TEMPLATES.length} 与 COUNT ${COUNT} 不一致`);
  }
  const names = MEMBER_TEMPLATES.map((t) => t.name);
  if (new Set(names).size !== names.length) {
    throw new Error('存在重复姓名');
  }

  await db.waitForDb();
  await db.initSchema();

  const existing = await countSeedMembers();
  if (existing >= COUNT && !force) {
    console.log(`[seed-medium] 已有 ${existing} 条（${SEED_MARKER}），跳过。使用 --force 重建。`);
    await db.pool.end();
    return;
  }

  if (force && existing > 0) {
    const deleted = await deleteSeedMembers();
    console.log(`[seed-medium] 已删除 ${deleted} 条旧数据`);
  } else if (existing > 0 && existing < COUNT) {
    console.log(`[seed-medium] 已有 ${existing} 条，将补全…`);
  }

  const usedPhones = new Set();
  const { rows: phoneRows } = await db.query(
    `SELECT profile->>'phone' AS phone FROM members WHERE profile->>'phone' IS NOT NULL`
  );
  phoneRows.forEach((r) => { if (r.phone) usedPhones.add(r.phone); });

  console.log(`[seed-medium] 写入 ${COUNT} 条中等匹配测试会员（全部含测评）…`);

  for (let i = 0; i < COUNT; i++) {
    const member = buildMember(MEMBER_TEMPLATES[i], i + 1, usedPhones);
    await db.upsertMember(member);
    const dims = member.assessment?.dimensions || {};
    const avg = Object.values(dims).reduce((s, v) => s + v, 0) / Math.max(1, Object.keys(dims).length);
    console.log(`  ${i + 1}/${COUNT} ${member.profile.name} (${member.profile.gender}) 测评均分 ${Math.round(avg)}`);
  }

  const { rows: stats } = await db.query(`
    SELECT
      COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE profile->>'gender' = '男')::int AS male,
      COUNT(*) FILTER (WHERE profile->>'gender' = '女')::int AS female,
      COUNT(*) FILTER (WHERE assessment IS NOT NULL)::int AS assessed
    FROM members WHERE meta->>'seedBatch' = $1
  `, [SEED_MARKER]);

  console.log(`[seed-medium] 完成！共 ${stats[0].total} 条（男 ${stats[0].male} / 女 ${stats[0].female}，测评 ${stats[0].assessed}）`);
  console.log(`[seed-medium] 管理平台 → 会员池 / 匹配推荐 可筛选 seedBatch=${SEED_MARKER}`);

  await db.pool.end();
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

module.exports = { main, SEED_MARKER, MEMBER_TEMPLATES };
