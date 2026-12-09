#!/usr/bin/env node
/**
 * 周五专场本地联调：4 男 5 女（资料审核通过 + 完整测评 + 本周报名）
 *
 * 用法：
 *   node backend/seed-friday-match-9.js
 *   node backend/seed-friday-match-9.js --week 2026-07-17
 *   node backend/seed-friday-match-9.js --no-enroll
 *
 * 清理：
 *   DELETE FROM members WHERE meta->>'seedBatch' = 'seed-friday-9-v1';
 */
const db = require('./db');
const dateDropMatch = require('./date-drop-match');
const tuesdayMatchEngine = require('./tuesday-match-engine');
const assessment = require('./assessment');
const { buildPair, buildPerson, profileForPerson } = require('./seed-match-calibration');

const SEED_MARKER = 'seed-friday-9-v1';

const PAIRS = [
  { id: 'F01', tier: 'high', male: '周五男甲', female: '周五女甲' },
  { id: 'F02', tier: 'medium', male: '周五男乙', female: '周五女乙' },
  { id: 'F03', tier: 'medium', male: '周五男丙', female: '周五女丙' },
  { id: 'F04', tier: 'low', male: '周五男丁', female: '周五女丁' },
];

const EXTRA_FEMALE = { id: 'F05', tier: 'medium', name: '周五女戊' };

const WEEKLY_MOODS = [
  '这周状态不错，期待周五见面聊聊',
  '心情平稳，愿意认真了解对方',
  '最近很开心，希望遇见聊得来的人',
  '放松且认真，期待同频匹配',
  '这周比较平淡，顺其自然',
  '心态平稳，见面看看感觉',
  '愿意了解一下，不着急',
  '有点忙碌，但还是可以聊聊',
  '期待认识新朋友',
];

function parseArgs() {
  const args = process.argv.slice(2);
  const out = { enroll: true, weekKey: null };
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--no-enroll') out.enroll = false;
    if (args[i] === '--week' && args[i + 1]) {
      out.weekKey = String(args[i + 1]).slice(0, 10);
      i += 1;
    }
  }
  return out;
}

async function cleanupSeedBatch(marker) {
  const { rows } = await db.query(
    `SELECT member_id FROM members WHERE meta->>'seedBatch' = $1`,
    [marker],
  );
  const ids = rows.map((r) => r.member_id);
  if (!ids.length) return 0;

  await db.query(
    `DELETE FROM tuesday_match_feedback
     WHERE member_id = ANY($1::text[]) OR partner_id = ANY($1::text[])`,
    [ids],
  );
  await db.query(
    'DELETE FROM tuesday_match_enrollments WHERE member_id = ANY($1::text[])',
    [ids],
  );
  await db.query(
    `DELETE FROM tuesday_match_results
     WHERE member_a_id = ANY($1::text[]) OR member_b_id = ANY($1::text[])`,
    [ids],
  );
  await db.query(
    'DELETE FROM tuesday_match_week_exclusions WHERE member_id = ANY($1::text[])',
    [ids],
  );
  const del = await db.query(
    "DELETE FROM members WHERE meta->>'seedBatch' = $1 RETURNING member_id",
    [marker],
  );
  return del.rowCount || 0;
}

function finalizeMember(m) {
  m.meta = {
    ...m.meta,
    seedBatch: SEED_MARKER,
    profileReviewStatus: 'approved',
    profileReviewReason: '周五专场联调种子，已通过',
    source: 'seed-friday-match-9',
  };
  if (m.assessment?.answers) {
    const scored = assessment.scoreFromAnswers(m.assessment.answers);
    m.assessment = {
      ...m.assessment,
      ...scored,
      meiqiuType: scored.meiqiuType || m.assessment.meiqiuType,
    };
    if (scored.meiqiuType) {
      m.values = {
        ...m.values,
        meiqiuType: {
          id: scored.meiqiuType.id,
          code: scored.meiqiuType.code,
          name: scored.meiqiuType.name,
          emoji: scored.meiqiuType.emoji,
          syncedAt: new Date().toISOString(),
        },
      };
    }
  }
  return m;
}

async function main() {
  const opts = parseArgs();
  await db.waitForDb();
  await db.initSchema();

  const weekKey = opts.weekKey || dateDropMatch.resolveEnrollmentWeekKey();
  console.log(`[friday-9] weekKey=${weekKey}`);

  const removed = await cleanupSeedBatch(SEED_MARKER);
  if (removed) console.log(`[friday-9] 已清理旧种子 ${removed} 人`);

  const usedPhones = new Set();
  const members = [];

  for (let i = 0; i < PAIRS.length; i += 1) {
    const [male, female] = buildPair(PAIRS[i], i + 1, usedPhones);
    members.push(finalizeMember(male), finalizeMember(female));
  }

  // 额外 1 名女性 → 合计 4 男 5 女
  const partnerProfile = profileForPerson('男', '周五男甲', EXTRA_FEMALE.id, EXTRA_FEMALE.tier, 5);
  const extra = buildPerson(
    '女',
    EXTRA_FEMALE.name,
    EXTRA_FEMALE.id,
    EXTRA_FEMALE.tier,
    5,
    partnerProfile,
    ['温柔', '有趣'],
    usedPhones,
    99,
  );
  members.push(finalizeMember(extra));

  for (const m of members) {
    await db.upsertMember(m);
  }

  const men = members.filter((m) => m.profile?.gender === '男').length;
  const women = members.filter((m) => m.profile?.gender === '女').length;
  console.log(`[friday-9] 已写入 ${members.length} 人（男 ${men} / 女 ${women}）`);

  if (opts.enroll) {
    for (let i = 0; i < members.length; i += 1) {
      const m = members[i];
      const mood = WEEKLY_MOODS[i % WEEKLY_MOODS.length];
      const analysis = tuesdayMatchEngine.analyzeWeeklyMood(mood);
      await db.upsertTuesdayMatchEnrollment(m.memberId, weekKey, {
        weeklyMood: mood,
        moodStatus: analysis.blocked ? 'blocked' : analysis.warned ? 'warn' : 'ok',
        moodStatusSource: 'auto',
      });
    }
    console.log(`[friday-9] 已报名本周 ${weekKey}：${members.length} 人`);
  } else {
    console.log('[friday-9] 跳过报名（--no-enroll），可在后台「添加报名」勾选');
  }

  console.log('\n成员清单：');
  for (const m of members) {
    console.log(
      `  ${m.profile.gender} ${m.profile.name}  ${m.memberId}  ${m.profile.phone}`,
    );
  }
  console.log(`\n清理: DELETE FROM members WHERE meta->>'seedBatch' = '${SEED_MARKER}';`);
  await db.pool.end();
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { main, SEED_MARKER };
