#!/usr/bin/env node
/**
 * 匹配建议演示数据 — 4 档匹配度 + 1 位主视角会员（共 5 人）
 *
 * 后台验证：会员管理 → 匹配 → 选择「沈佳音」→ 生成推荐
 * 应看到陆景川(高) / 程予安(中高) / 方子墨(谨慎) / 韩骁野(低) 四档差异明显的建议
 *
 * 用法：
 *   node backend/seed-match-demo-4groups.js
 *   node backend/seed-match-demo-4groups.js --force
 *
 * Docker：
 *   docker compose exec backend node seed-match-demo-4groups.js --force
 */

const db = require('./db');
const memberManage = require('./member-manage');
const {
  buildPerson,
  profileForPerson,
  scorePairFull,
} = require('./seed-match-calibration');

const SEED_MARKER = 'seed-match-demo-4g-v1';
const SEEKER_NAME = '沈佳音';

/** 四档男嘉宾：tier 控制资料与择偶设定，最终分以实测为准 */
const DEMO_GROUPS = [
  { id: 'G1', tier: 'high', label: '高合拍', male: '陆景川', hint: '综合 80+，建议推进' },
  { id: 'G2', tier: 'medium', label: '中高合拍', male: '程予安', hint: '综合 70–78，整体达线' },
  { id: 'G3', tier: 'medium', label: '谨慎推进', male: '方子墨', hint: '综合 62–68，有磨合点' },
  { id: 'G4', tier: 'low', label: '低合拍', male: '韩骁野', hint: '综合 <58，不建议强推' },
];

function hasFlag(name) {
  return process.argv.includes(name);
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

function enrichSeeker(seeker) {
  seeker.meta = {
    ...seeker.meta,
    source: 'seed-match-demo-4groups',
    followStatus: '匹配中',
    seedBatch: SEED_MARKER,
    demoRole: 'seeker',
    demoGroup: 'ANCHOR',
    adminNotes: '【演示】匹配主视角：选她生成推荐，可对比四档男嘉宾建议',
    updatedAt: new Date().toISOString(),
  };
  seeker.profile.wechat = 'wx_shenjiayin_demo';
  return seeker;
}

function enrichCandidate(male, group, slot) {
  male.meta = {
    ...male.meta,
    source: 'seed-match-demo-4groups',
    followStatus: '匹配中',
    seedBatch: SEED_MARKER,
    demoRole: 'candidate',
    demoGroup: group.id,
    demoTier: group.tier,
    demoTierLabel: group.label,
    adminNotes: `【演示·${group.label}】${group.hint}`,
    matchPairId: `DEMO-${group.id}`,
    updatedAt: new Date().toISOString(),
  };
  if (group.id === 'G2') {
    male.match.partnerPrefs = {
      ...male.match.partnerPrefs,
      incomeMin: '20～30 万',
      personalityPrefs: ['温柔体贴', '情绪稳定', '有上进心'],
    };
  }
  if (group.id === 'G3') {
    male.match.seekingType = '先交朋友，自然发展';
    male.match.wantChildren = '不想要';
    male.match.marriagePlan = '暂不考虑';
    male.values.wantChildren = '不想要';
    male.match.partnerPrefs = {
      ...male.match.partnerPrefs,
      ageMin: 24,
      ageMax: 27,
      educationMin: '本科',
      incomeMin: '30～50 万',
      smokingTolerance: '不接受',
      personalityPrefs: ['独立自主', '理性务实'],
    };
    male.profile.smoking = '偶尔';
    male.profile.income = '30～50 万';
    if (male.assessment?.dimensions) {
      Object.keys(male.assessment.dimensions).forEach((k) => {
        male.assessment.dimensions[k] = Math.max(28, male.assessment.dimensions[k] - 8);
      });
    }
  }
  if (group.id === 'G4') {
    male.profile.age = '36';
    male.profile.birthYear = String(new Date().getFullYear() - 36);
    male.profile.city = '运城市';
    male.profile.district = '盐湖区';
    male.profile.education = '高中及以下';
    male.profile.income = '10 万以下';
    male.profile.smoking = '经常吸烟';
    male.profile.height = '168';
    male.match.seekingType = '以结婚为前提交往';
    male.match.wantChildren = '不想要';
    male.match.marriagePlan = '1 年内';
    male.values.conflictStyle = '当面沟通说清楚';
    male.values.moneyStyle = '共同规划大账';
    male.values.wantChildren = '不想要';
    male.match.partnerPrefs = {
      ...male.match.partnerPrefs,
      ageMin: 22,
      ageMax: 25,
      heightMin: 175,
      heightMax: 185,
      educationMin: '硕士',
      incomeMin: '50～80 万',
      cityPreference: '同城',
      preferredCities: '太原市',
      smokingTolerance: '不接受',
      personalityPrefs: ['文艺气质', '爱运动'],
    };
    male.assessment = null;
  }
  male.profile.wechat = `wx_${group.male}_demo`;
  return male;
}

async function printMatchPreview(seeker, candidates) {
  console.log('\n[match-demo-4g] 沈佳音 ↔ 男嘉宾 规则评分预览：');
  const rows = candidates.map((c) => {
    const g = DEMO_GROUPS.find((x) => x.male === c.profile.name);
    const scored = memberManage.scorePairRuleOnly(seeker, c);
    return {
      group: g?.id || '?',
      label: g?.label || '',
      name: c.profile.name,
      score: scored.score,
      level: scored.breakdown?.recommendationLevel || scored.marriageAnalysis?.recommendationLevel,
      hardPass: scored.breakdown?.hardPass,
    };
  }).sort((a, b) => b.score - a.score);

  for (const r of rows) {
    console.log(
      `  ${r.group} [${r.label}] ${r.name}  综合 ${r.score}  ${r.level}  硬性${r.hardPass ? '达标' : '未达标'}`
    );
  }
  return rows;
}

async function main() {
  const force = hasFlag('--force');
  await db.waitForDb();
  await db.initSchema();

  const existing = await countSeedMembers();
  if (existing >= 5 && !force) {
    console.log(`[match-demo-4g] 已有 ${existing} 条（${SEED_MARKER}），跳过。使用 --force 重建。`);
    await db.pool.end();
    return;
  }

  if (force && existing > 0) {
    const deleted = await deleteSeedMembers();
    console.log(`[match-demo-4g] 已删除 ${deleted} 条旧演示数据`);
  }

  const usedPhones = new Set();
  const { rows: phoneRows } = await db.query(
    `SELECT profile->>'phone' AS phone FROM members WHERE profile->>'phone' IS NOT NULL`
  );
  phoneRows.forEach((r) => { if (r.phone) usedPhones.add(r.phone); });

  const anchorMaleProfile = profileForPerson('男', DEMO_GROUPS[0].male, 'G1', 'high', 0);
  const anchorMaleTags = ['理性', '幽默', '事业心'];

  let seeker = buildPerson(
    '女',
    SEEKER_NAME,
    'ANCHOR',
    'high',
    0,
    anchorMaleProfile,
    anchorMaleTags,
    usedPhones,
    8801
  );
  seeker = enrichSeeker(seeker);

  const candidates = [];
  for (let i = 0; i < DEMO_GROUPS.length; i++) {
    const g = DEMO_GROUPS[i];
    let male = buildPerson(
      '男',
      g.male,
      g.id,
      g.tier,
      i + 1,
      seeker.profile,
      seeker.values?.personalityTags || [],
      usedPhones,
      8802 + i
    );
    male = enrichCandidate(male, g, i);
    candidates.push(male);
  }

  const preview = await printMatchPreview(seeker, candidates);

  console.log(`\n[match-demo-4g] 写入 1 主视角 + ${candidates.length} 男嘉宾…`);
  await db.upsertMember(seeker);
  console.log(`  主视角 ${seeker.profile.name} (${seeker.memberId})`);

  for (const male of candidates) {
    await db.upsertMember(male);
    const g = DEMO_GROUPS.find((x) => x.male === male.profile.name);
    const s = preview.find((r) => r.name === male.profile.name);
    console.log(`  ${g?.id} ${male.profile.name}  预期${g?.label}  实测${s?.score}分`);
  }

  console.log('\n[match-demo-4g] 后台操作指引：');
  console.log('  1. 打开 admin-shell → 会员管理 → 匹配');
  console.log(`  2. 选择会员「${SEEKER_NAME}」`);
  console.log('  3. 生成匹配推荐 → 展开卡片查看红娘建议与匹配数据');
  console.log(`  4. 会员池可筛 seedBatch=${SEED_MARKER}`);
  console.log('  5. 男嘉宾备注含【演示·高合拍/中高/谨慎/低合拍】标签');

  await db.pool.end();
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

module.exports = { main, SEED_MARKER, DEMO_GROUPS, SEEKER_NAME };
