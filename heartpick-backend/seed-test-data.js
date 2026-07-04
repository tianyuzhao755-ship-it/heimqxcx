#!/usr/bin/env node
/**
 * 生成 300 条测试会员数据（山西省地址，太原居多）
 *
 * 用法：
 *   node backend/seed-test-data.js              # 若已有 seed 数据则跳过
 *   node backend/seed-test-data.js --force      # 清除旧 seed 后重新生成
 *   node backend/seed-test-data.js --reset --force  # 清空全部会员/照片/约会后生成
 *   node backend/reset-and-seed.js              # --reset --force + 导出 SQL
 *
 * Docker 内执行：
 *   docker compose exec backend node seed-test-data.js --reset --force
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const db = require('./db');
const assessment = require('./assessment');
const { PERSONALITY_OPTIONS } = require('./partner-matching');

const SEED_MARKER = 'seed-test-v2-shanxi';
const COUNT = Math.max(1, parseInt(process.env.SEED_COUNT || '300', 10));
const ASSESSMENT_COUNT = Math.min(COUNT, parseInt(process.env.SEED_ASSESSMENT_COUNT || String(Math.round(COUNT * 2 / 3)), 10));
const DEFAULT_EVENT_ID = process.env.SEED_EVENT_ID || 'E20250602-01';
const EVENT_SUBMISSION_SLOTS = Math.min(24, parseInt(process.env.SEED_EVENT_SLOTS || '20', 10));

function hasFlag(name) {
  return process.argv.includes(name);
}

const SURNAMES = ['王', '李', '张', '刘', '陈', '杨', '赵', '黄', '周', '吴', '徐', '孙', '胡', '朱', '高', '林', '何', '郭', '马', '罗'];
const GIVEN_M = ['伟', '强', '磊', '洋', '勇', '军', '杰', '涛', '明', '超', '鹏', '辉', '浩', '宇', '博', '俊', '凯', '晨', '阳', '帆'];
const GIVEN_F = ['芳', '娜', '敏', '静', '丽', '艳', '娟', '霞', '萍', '玲', '婷', '雪', '琳', '慧', '颖', '悦', '瑶', '薇', '涵', '萱'];

/** 太原 ~70%，其余山西地市 */
const SHANXI_CITIES = [
  { city: '太原市', districts: ['小店区', '迎泽区', '万柏林区', '晋源区', '杏花岭区', '尖草坪区'], weight: 70 },
  { city: '大同市', districts: ['平城区', '云冈区', '新荣区'], weight: 8 },
  { city: '运城市', districts: ['盐湖区', '河津市'], weight: 6 },
  { city: '临汾市', districts: ['尧都区', '侯马市'], weight: 5 },
  { city: '晋中市', districts: ['榆次区', '介休市'], weight: 4 },
  { city: '长治市', districts: ['潞州区', '上党区'], weight: 3 },
  { city: '阳泉市', districts: ['城区', '矿区'], weight: 2 },
  { city: '朔州市', districts: ['朔城区'], weight: 2 },
];

const STREETS = ['学府街', '长风街', '迎泽大街', '解放路', '建设南路', '坞城路', '亲贤北街', '南中环', '千峰南路', '府东街'];
const EDUCATIONS = ['高中及以下', '大专', '本科', '硕士', '博士'];
const INCOMES = ['10 万以下', '10～20 万', '20～30 万', '30～50 万', '50～80 万', '80 万以上'];
const OCCUPATIONS = ['产品经理', '软件工程师', '设计师', '教师', '医生', '律师', '会计', '销售经理', '运营专员', '公务员', '创业者', '金融分析师', '建筑师', '护士', '编辑'];
const INDUSTRIES = ['互联网', '金融', '教育', '医疗', '制造业', '零售', '房地产', '传媒', '咨询', '政府'];
const SEEKING = ['认真恋爱', '以结婚为前提交往', '先交朋友，自然发展', '同频社交，不设限'];
const TAGS = ['慢热', '外向', '独立', '顾家', '事业心', '浪漫', '理性', '幽默', '细腻', '直球', '佛系', '行动派', '爱折腾', '宅系', '社交达人'];
const SMOKING = ['不吸烟', '偶尔', '经常吸烟'];
const DRINKING = ['不饮酒', '社交场合', '经常饮酒'];
const FOLLOW = ['新登记', '已联系', '匹配中', '约会中', '已成功', '暂停'];
const SHANXI_SCHOOLS = ['山西大学', '太原理工大学', '中北大学', '山西财经大学', '山西医科大学', '太原师范学院'];

function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function pickN(arr, n) {
  const copy = [...arr];
  const out = [];
  for (let i = 0; i < n && copy.length; i++) {
    const idx = Math.floor(Math.random() * copy.length);
    out.push(copy.splice(idx, 1)[0]);
  }
  return out;
}
function randInt(min, max) { return min + Math.floor(Math.random() * (max - min + 1)); }

function pickShanxiLocation() {
  const total = SHANXI_CITIES.reduce((s, c) => s + c.weight, 0);
  let r = Math.random() * total;
  let loc = SHANXI_CITIES[0];
  for (const c of SHANXI_CITIES) {
    r -= c.weight;
    if (r <= 0) {
      loc = c;
      break;
    }
  }
  const district = pick(loc.districts);
  const street = pick(STREETS);
  const no = randInt(1, 328);
  const address = `山西省${loc.city}${district}${street}${no}号`;
  return {
    city: loc.city,
    district,
    address,
    hometown: pick(['山西省太原市', '山西省运城市', '山西省临汾市', '山西省大同市', `山西省${loc.city}`]),
  };
}

function generatePhone(used) {
  for (let t = 0; t < 100; t++) {
    const phone = `1${randInt(3, 9)}${String(randInt(0, 999999999)).padStart(9, '0')}`;
    if (!used.has(phone)) { used.add(phone); return phone; }
  }
  throw new Error('无法生成唯一手机号');
}

function generateMemberId(date, idx) {
  const ymd = [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('');
  return `MQ${ymd}S${String(idx).padStart(3, '0')}${crypto.randomBytes(1).toString('hex').toUpperCase()}`;
}

function buildRandomAnswers() {
  const answers = {};
  for (const q of assessment.QUESTIONS) {
    if (q.type === 'likert') answers[q.id] = String(randInt(1, 5));
    else if (q.type === 'choice' && q.options?.length) answers[q.id] = String(randInt(0, q.options.length - 1));
  }
  return answers;
}

function buildPartnerPrefs(gender, age, loc) {
  const ageMin = Math.max(22, age - randInt(2, 6));
  const ageMax = Math.min(45, age + randInt(2, 8));
  const heightMin = gender === '男' ? randInt(155, 165) : randInt(170, 178);
  const heightMax = gender === '男' ? randInt(175, 190) : randInt(185, 200);
  return {
    ageMin,
    ageMax,
    heightMin,
    heightMax,
    educationMin: pick(['', '大专', '本科', '硕士']),
    incomeMin: pick(['', '10～20 万', '20～30 万', '30～50 万']),
    cityPreference: pick(['同城', '同省', '不限']),
    preferredCities: pick(['', '太原市', '山西省内', '太原、大同']),
    acceptMarital: pick(['不限', '仅未婚', '未婚或离异']),
    acceptPartnerChildren: pick(['看情况', '接受', '不接受']),
    smokingTolerance: pick(['不限', '不接受', '偶尔可']),
    drinkingTolerance: pick(['不限', '不接受', '社交可']),
    personalityPrefs: pickN(PERSONALITY_OPTIONS, randInt(2, 5)),
    locationNote: loc.city,
  };
}

function buildMember(idx, usedPhones, withAssessment) {
  const gender = idx % 2 === 0 ? '男' : '女';
  const age = randInt(22, 45);
  const birthYear = new Date().getFullYear() - age;
  const loc = pickShanxiLocation();
  const name = pick(SURNAMES) + pick(gender === '男' ? GIVEN_M : GIVEN_F) + (Math.random() > 0.6 ? pick(gender === '男' ? GIVEN_M : GIVEN_F) : '');
  const pp = buildPartnerPrefs(gender, age, loc);
  const now = new Date();
  now.setDate(now.getDate() - randInt(0, 180));
  const registeredAt = now.toISOString();
  const expires = new Date(now);
  expires.setDate(expires.getDate() + randInt(30, 365));

  const member = {
    memberId: generateMemberId(now, idx),
    token: crypto.randomBytes(16).toString('hex'),
    tier: pick(['体验会员', '正式会员', 'VIP会员']),
    status: 'active',
    registeredAt,
    expiresAt: expires.toISOString(),
    profile: {
      name,
      gender,
      birthYear: String(birthYear),
      age: String(age),
      phone: generatePhone(usedPhones),
      wechat: `wx_${name}_${randInt(100, 999)}`,
      city: loc.city,
      district: loc.district,
      address: loc.address,
      hometown: loc.hometown,
      height: String(gender === '男' ? randInt(168, 188) : randInt(158, 172)),
      weight: String(gender === '男' ? randInt(60, 85) : randInt(45, 65)),
      education: pick(EDUCATIONS),
      school: pick(SHANXI_SCHOOLS),
      occupation: pick(OCCUPATIONS),
      industry: pick(INDUSTRIES),
      income: pick(INCOMES),
      marital: pick(['未婚', '未婚', '未婚', '离异']),
      children: pick(['无', '无', '有']),
      housing: pick(['自有', '租房', '与父母同住', '计划购房']),
      car: pick(['无', '有', '计划购买']),
      smoking: pick(SMOKING),
      drinking: pick(DRINKING),
    },
    values: {
      personalityTags: pickN(TAGS, randInt(2, 5)),
      personalityDesc: pick(['慢热靠谱', '外向幽默', '独立理性', '温柔细腻', '直球行动派']),
      hobbies: pick(['健身、旅行', '摄影、探店', '阅读、电影', '徒步、咖啡', '游戏、音乐']),
    },
    match: {
      seekingType: pick(SEEKING),
      acceptLongDistance: pick(['可以', '短期可以', '不接受']),
      partnerPrefs: pp,
    },
    meta: {
      source: pick(['线上登记', '现场录入', '活动转化', 'seed-test']),
      followStatus: pick(FOLLOW),
      adminNotes: '',
      seedBatch: SEED_MARKER,
      updatedAt: registeredAt,
    },
  };

  if (withAssessment) {
    const { dimensions, reliability, itemCounts } = assessment.scoreFromAnswers(buildRandomAnswers());
    const completedAt = new Date(now.getTime() + randInt(1, 7) * 86400000).toISOString();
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
  }

  return member;
}

async function resetAllMemberData() {
  await db.query('TRUNCATE TABLE assessment_match_interests, date_interviews, member_photos, dates, event_submissions RESTART IDENTITY CASCADE');
  await db.query('TRUNCATE TABLE members RESTART IDENTITY CASCADE');
  console.log('[seed] 已清空 members / photos / dates / event_submissions / assessment_match_interests / date_interviews');
}

async function deleteSeedMembers() {
  const { rows } = await db.query(
    `DELETE FROM members WHERE meta->>'seedBatch' = $1 RETURNING member_id`,
    [SEED_MARKER]
  );
  return rows.length;
}

async function hasSeedData() {
  const { rows } = await db.query(
    `SELECT COUNT(*)::int AS n FROM members WHERE meta->>'seedBatch' = $1`,
    [SEED_MARKER]
  );
  return rows[0]?.n || 0;
}

async function exportSqlBackup() {
  const dbUrl = process.env.DATABASE_URL || 'postgresql://root:1q2w3e4r@localhost:5432/meiqiu';
  const projectRoot = path.join(__dirname, '..');
  const targets = [
    path.join(projectRoot, 'data', 'meiqiu_backup.sql'),
    path.join(projectRoot, 'docker-export', 'pack', 'data', 'meiqiu_backup.sql'),
    path.join(projectRoot, 'docker-export', 'windows-deploy', 'data', 'meiqiu_backup.sql'),
  ];
  for (const dir of targets.map((p) => path.dirname(p))) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const primary = targets[0];
  let url;
  try {
    url = new URL(dbUrl.replace(/^postgres:\/\//i, 'postgresql://'));
  } catch (e) {
    throw new Error(`无效的 DATABASE_URL: ${e.message}`);
  }
  const pgDump = process.env.PG_DUMP || 'pg_dump';
  const args = [
    '-h', url.hostname || 'localhost',
    '-p', url.port || '5432',
    '-U', decodeURIComponent(url.username || 'root'),
    '-d', decodeURIComponent((url.pathname || '/meiqiu').replace(/^\//, '')),
    '-f', primary,
    '--encoding=UTF8',
    '--clean',
    '--if-exists',
    '--no-owner',
    '--no-acl',
  ];
  const env = { ...process.env };
  if (url.password) env.PGPASSWORD = decodeURIComponent(url.password);
  const r = spawnSync(pgDump, args, { encoding: 'utf8', env });
  if (r.status !== 0 || !fs.existsSync(primary)) {
    const err = (r.stderr || r.stdout || '').trim() || 'pg_dump failed';
    throw new Error(`导出备份失败: ${err}`);
  }
  const sql = fs.readFileSync(primary);
  if (sql[0] === 0xef && sql[1] === 0xbb && sql[2] === 0xbf) {
    fs.writeFileSync(primary, sql.subarray(3));
  }
  for (let i = 1; i < targets.length; i++) {
    fs.copyFileSync(primary, targets[i]);
  }
  return primary;
}

async function main() {
  const force = hasFlag('--force');
  const resetAll = hasFlag('--reset');

  await db.waitForDb();
  await db.initSchema();

  if (resetAll) {
    await resetAllMemberData();
  }

  const existing = await hasSeedData();
  if (existing >= COUNT && !force && !resetAll) {
    console.log(`[seed] 已有 ${existing} 条 seed 数据（${SEED_MARKER}），跳过。使用 --force 或 --reset 重新生成。`);
    await db.pool.end();
    return;
  }

  if (force && existing > 0 && !resetAll) {
    const deleted = await deleteSeedMembers();
    console.log(`[seed] 已删除 ${deleted} 条旧 seed 数据`);
  } else if (existing > 0 && existing < COUNT && !resetAll) {
    console.log(`[seed] 已有 ${existing} 条，补全至 ${COUNT} 条…`);
  }

  const usedPhones = new Set();
  if (!resetAll) {
    const { rows: phoneRows } = await db.query(
      `SELECT profile->>'phone' AS phone FROM members WHERE profile->>'phone' IS NOT NULL`
    );
    phoneRows.forEach((r) => { if (r.phone) usedPhones.add(r.phone); });
  }

  const startIdx = (force || resetAll) ? 1 : existing + 1;
  const toCreate = (force || resetAll) ? COUNT : COUNT - existing;
  console.log(`[seed] 生成 ${toCreate} 条山西测试会员（测评约 ${ASSESSMENT_COUNT} 条）…`);

  const assessmentIndices = new Set();
  while (assessmentIndices.size < ASSESSMENT_COUNT) {
    assessmentIndices.add(randInt(1, COUNT));
  }

  const seededList = [];
  for (let i = 0; i < toCreate; i++) {
    const globalIdx = startIdx + i;
    const member = buildMember(globalIdx, usedPhones, assessmentIndices.has(globalIdx));
    await db.upsertMember(member);
    seededList.push(member);
    if ((i + 1) % 50 === 0) console.log(`[seed] 已写入 ${i + 1}/${toCreate}`);
  }

  let eventSubs = 0;
  if (resetAll || force) {
    eventSubs = await seedDefaultEventSubmissions(seededList);
    console.log(`[seed] 活动 ${DEFAULT_EVENT_ID} 示例提交 ${eventSubs} 条`);
  }

  const total = await hasSeedData();
  const { rows: stats } = await db.query(`
    SELECT
      COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE profile->>'gender' = '男')::int AS male,
      COUNT(*) FILTER (WHERE profile->>'gender' = '女')::int AS female,
      COUNT(*) FILTER (WHERE assessment IS NOT NULL)::int AS assessed,
      COUNT(*) FILTER (WHERE profile->>'city' = '太原市')::int AS taiyuan
    FROM members WHERE meta->>'seedBatch' = $1
  `, [SEED_MARKER]);

  const sample = await db.query(
    `SELECT profile->>'address' AS address, profile->>'city' AS city FROM members WHERE meta->>'seedBatch' = $1 LIMIT 3`,
    [SEED_MARKER]
  );

  console.log(`[seed] 完成！seed 会员 ${total} 条（男 ${stats[0].male} / 女 ${stats[0].female}，测评 ${stats[0].assessed}，太原 ${stats[0].taiyuan}）`);
  sample.rows.forEach((r, i) => console.log(`[seed] 样例地址 ${i + 1}: ${r.address}（${r.city}）`));

  await db.pool.end();
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}


async function seedDefaultEventSubmissions(seedMembers) {
  const eventId = DEFAULT_EVENT_ID;
  const has = await db.hasEventConfig(eventId);
  if (!has) {
    await db.upsertEventConfig({
      eventId,
      title: eventId,
      maxPeople: 24,
      maxPick: 3,
      maleCount: 12,
      status: 'open',
    });
  }
  await db.clearSubmissions(eventId);
  const males = seedMembers.filter((m) => m.profile?.gender === '男').slice(0, 12);
  const females = seedMembers.filter((m) => m.profile?.gender === '女').slice(0, 12);
  const slots = Math.min(EVENT_SUBMISSION_SLOTS, males.length + females.length);
  if (slots < 4) return 0;

  const maleNums = Array.from({ length: 12 }, (_, i) => i + 1);
  const femaleNums = Array.from({ length: 12 }, (_, i) => i + 13);
  let created = 0;
  const now = new Date().toISOString();

  for (let i = 0; i < Math.min(12, males.length) && created < slots; i++) {
    const picks = pickN(femaleNums, randInt(1, 3));
    await db.insertSubmission({
      eventId,
      from: maleNums[i],
      gender: '男',
      picks,
      vibeTags: pickN(TAGS, randInt(1, 3)),
      timestamp: now,
    });
    const m = males[i];
    if (m?.memberId) {
      await db.query(
        'UPDATE event_submissions SET member_id = $3, member_link = $4::jsonb WHERE event_id = $1 AND from_num = $2',
        [
          eventId,
          maleNums[i],
          m.memberId,
          JSON.stringify({
            name: m.profile.name || '',
            wechat: m.profile.wechat || '',
            phone: m.profile.phone || '',
            linkedAt: now,
          }),
        ]
      );
    }
    created++;
  }

  for (let i = 0; i < Math.min(12, females.length) && created < slots; i++) {
    const picks = pickN(maleNums, randInt(1, 3));
    await db.insertSubmission({
      eventId,
      from: femaleNums[i],
      gender: '女',
      picks,
      vibeTags: pickN(TAGS, randInt(1, 3)),
      timestamp: now,
    });
    const m = females[i];
    if (m?.memberId) {
      await db.query(
        'UPDATE event_submissions SET member_id = $3, member_link = $4::jsonb WHERE event_id = $1 AND from_num = $2',
        [
          eventId,
          femaleNums[i],
          m.memberId,
          JSON.stringify({
            name: m.profile.name || '',
            wechat: m.profile.wechat || '',
            phone: m.profile.phone || '',
            linkedAt: now,
          }),
        ]
      );
    }
    created++;
  }
  return created;
}

module.exports = { main, exportSqlBackup, SEED_MARKER, COUNT, resetAllMemberData, seedDefaultEventSubmissions };
