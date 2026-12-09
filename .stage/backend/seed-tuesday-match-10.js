#!/usr/bin/env node
/**
 * 周二匹配测试：10 人（5 男 5 女）种子数据 + 报名 + 跑一轮匹配
 *
 * 用法：
 *   node backend/seed-tuesday-match-10.js
 *   node backend/seed-tuesday-match-10.js --no-match   # 仅建用户，不跑匹配
 *   node backend/seed-tuesday-match-10.js --week 2099-01-07
 *
 * 清理：
 *   DELETE FROM members WHERE meta->>'seedBatch' = 'seed-tuesday-10-v1';
 */

const db = require('./db');
const dateDropMatch = require('./date-drop-match');
const tuesdayMatchEngine = require('./tuesday-match-engine');
const partnerMatching = require('./partner-matching');
const { buildPair, scorePairFull } = require('./seed-match-calibration');

const SEED_MARKER = 'seed-tuesday-10-v1';

/** 5 对：含高匹配 / 冲突 / 低匹配+择偶硬拒 */
const TEST_PAIRS = [
  {
    id: 'T01',
    tier: 'high',
    intent: 'high_match',
    male: '王泽宁',
    female: '林语棠',
    note: '同城、三观相近、择偶偏好互容，预期高分',
  },
  {
    id: 'T02',
    tier: 'low',
    intent: 'conflict_match',
    male: '何远航',
    female: '陈婉宁',
    note: '测评维度与价值观差异大，预期冲突型低分',
  },
  {
    id: 'T03',
    tier: 'low',
    intent: 'pref_reject',
    male: '林墨阳',
    female: '杨思玥',
    note: '择偶硬条件互斥（年龄/城市/婚育），可能被规则拒绝',
  },
  {
    id: 'T04',
    tier: 'medium',
    intent: 'filler',
    male: '黄思远',
    female: '胡映雪',
    note: '中等匹配填充池',
  },
  {
    id: 'T05',
    tier: 'medium',
    intent: 'filler',
    male: '周嘉木',
    female: '朱乐怡',
    note: '中等匹配填充池',
  },
];

/** 本周心情：积极 / 中性 / 消极 三类 */
const WEEKLY_MOODS = [
  { type: '积极', text: '这周心情不错，期待认识同频的人' },
  { type: '积极', text: '状态积极，愿意认真了解对方' },
  { type: '积极', text: '这周很开心，希望遇见聊得来的人' },
  { type: '积极', text: '放松且认真，期待周二配对' },
  { type: '中性', text: '这周比较平淡，顺其自然聊聊' },
  { type: '中性', text: '心态平稳，见面聊聊看感觉' },
  { type: '中性', text: '普通一周，愿意了解一下' },
  { type: '消极', text: '最近有点孤单，但愿意见面聊聊' },
  { type: '消极', text: '这周比较忙碌，随缘见面' },
  { type: '消极', text: '有点累，不过还是可以聊聊' },
];

const MEIQIU_TYPE_HINTS = [
  '压舱煤球 ISTJ', '绒窝煤球 ISFJ', '心灯煤球 INFJ', '罗盘煤球 INTJ', '澄明煤球 ISTP',
  '夜灯煤球 ISFP', '梦行煤球 INFP', '星云煤球 INTP', '潮汐煤球 ESTJ', '营巢煤球 ESFJ',
];

function parseArgs() {
  const args = process.argv.slice(2);
  const out = { runMatch: true, weekKey: null, useFullPipeline: false };
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--no-match') out.runMatch = false;
    if (args[i] === '--full-pipeline') out.useFullPipeline = true;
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
    [marker]
  );
  const ids = rows.map((r) => r.member_id);
  if (!ids.length) return 0;

  await db.query(
    `DELETE FROM tuesday_match_feedback
     WHERE member_id = ANY($1::text[]) OR partner_id = ANY($1::text[])`,
    [ids]
  );
  await db.query(
    'DELETE FROM tuesday_match_enrollments WHERE member_id = ANY($1::text[])',
    [ids]
  );
  await db.query(
    `DELETE FROM tuesday_match_results
     WHERE member_a_id = ANY($1::text[]) OR member_b_id = ANY($1::text[])`,
    [ids]
  );
  const del = await db.query(
    "DELETE FROM members WHERE meta->>'seedBatch' = $1 RETURNING member_id",
    [marker]
  );
  return del.rowCount || 0;
}

function buildUserManifest(members) {
  return members.map((m, idx) => {
    const mood = WEEKLY_MOODS[idx % WEEKLY_MOODS.length];
    const mt = m.assessment?.meiqiuType;
    const meiqiu = mt
      ? `${mt.name || ''} ${mt.code || ''}`.trim()
      : MEIQIU_TYPE_HINTS[idx];
    return {
      memberId: m.memberId,
      name: m.profile?.name,
      gender: m.profile?.gender,
      age: m.profile?.age,
      city: m.profile?.city,
      occupation: m.profile?.occupation,
      meiqiuType: meiqiu,
      personalityTags: m.values?.personalityTags || [],
      seekingType: m.match?.seekingType,
      partnerPrefs: {
        ageMin: m.match?.partnerPrefs?.ageMin,
        ageMax: m.match?.partnerPrefs?.ageMax,
        heightMin: m.match?.partnerPrefs?.heightMin,
        heightMax: m.match?.partnerPrefs?.heightMax,
        cityPreference: m.match?.partnerPrefs?.cityPreference,
        educationMin: m.match?.partnerPrefs?.educationMin,
        wantChildren: m.match?.wantChildren,
        personalityPrefs: m.match?.partnerPrefs?.personalityPrefs,
      },
      weeklyMood: mood,
      testPairId: m.meta?.matchPairId,
      testIntent: m.meta?.testIntent,
      assessmentAnswers: Object.keys(m.assessment?.answers || {}).length,
    };
  });
}

function printManifest(manifest) {
  console.log('\n========== 测试用户结构说明 ==========');
  for (const u of manifest) {
    console.log(`\n[${u.testPairId}] ${u.name} (${u.gender}) ${u.memberId}`);
    console.log(`  资料: ${u.age}岁 · ${u.city} · ${u.occupation}`);
    console.log(`  煤球类型: ${u.meiqiuType}`);
    console.log(`  性格标签: ${(u.personalityTags || []).join('、')}`);
    console.log(`  择偶: ${u.seekingType} | 年龄 ${u.partnerPrefs.ageMin}-${u.partnerPrefs.ageMax} | 身高 ${u.partnerPrefs.heightMin}-${u.partnerPrefs.heightMax}`);
    console.log(`  偏好城市: ${u.partnerPrefs.cityPreference} | 学历≥${u.partnerPrefs.educationMin}`);
    console.log(`  性格偏好: ${(u.partnerPrefs.personalityPrefs || []).join('、')}`);
    console.log(`  本周心情[${u.weeklyMood.type}]: ${u.weeklyMood.text}`);
    console.log(`  测评题数: ${u.assessmentAnswers} | 测试意图: ${u.testIntent}`);
  }
}

async function enrollAll(members, weekKey) {
  for (let i = 0; i < members.length; i += 1) {
    const m = members[i];
    const mood = WEEKLY_MOODS[i % WEEKLY_MOODS.length];
    const analysis = tuesdayMatchEngine.analyzeWeeklyMood(mood.text);
    await db.upsertTuesdayMatchEnrollment(m.memberId, weekKey, {
      weeklyMood: mood.text,
      moodStatus: analysis.blocked ? 'blocked' : analysis.warned ? 'warn' : 'ok',
      moodStatusSource: 'auto',
    });
  }
}

async function printDesignedPairScores(byPair) {
  console.log('\n========== 设计配对预评分（引擎输入前）==========');
  for (const p of TEST_PAIRS) {
    const male = byPair[p.id]?.男;
    const female = byPair[p.id]?.女;
    if (!male || !female) continue;
    const s = scorePairFull(male, female);
    const hard = partnerMatching.scoreBidirectional(male, female);
    console.log(
      `  ${p.id} [${p.intent}] ${s.nameA} ↔ ${s.nameB}`
      + `  综合=${s.finalScore} 择偶=${s.prefScore} 测评=${s.assessmentScore}`
      + `  hardPass=${hard.hardPass}  ${s.level}`
    );
    console.log(`       ${p.note}`);
  }
}

async function runIsolatedEngineMatch(members, weekKey) {
  await db.clearTuesdayMatchResults(weekKey);

  const moodMap = new Map();
  const moodAnalysisMap = new Map();
  members.forEach((m, i) => {
    const mood = WEEKLY_MOODS[i % WEEKLY_MOODS.length].text;
    moodMap.set(m.memberId, mood);
    moodAnalysisMap.set(m.memberId, tuesdayMatchEngine.analyzeWeeklyMood(mood));
  });

  const blockedKeys = await db.listTuesdayMatchBlockedPairKeys(weekKey);
  const engineResult = tuesdayMatchEngine.runTuesdayMatching(
    members,
    moodMap,
    moodAnalysisMap,
    new Set(blockedKeys)
  );

  const insertedResults = [];
  for (const pair of engineResult.pairs) {
    const row = await db.insertTuesdayMatchResult({
      weekKey,
      memberAId: pair.memberAId,
      memberBId: pair.memberBId,
      score: pair.score,
      reasons: pair.reasons,
    });
    if (row) insertedResults.push(row);
  }

  const membersById = Object.fromEntries(members.map((m) => [m.memberId, m]));
  setImmediate(() => {
    const intelligenceOrchestrator = require('./services/tuesday-ai-intelligence-orchestrator');
    intelligenceOrchestrator.generateBatch({
      weekKey,
      results: insertedResults,
      membersById,
      moodMap,
      moodAnalysisMap,
      pool: members,
      preferAi: false,
    }).catch((err) => {
      console.warn('[tuesday-10] intelligence batch failed:', err.message);
    });
  });
  setImmediate(() => {
    const tuesdayAiOrchestrator = require('./services/tuesday-ai-orchestrator');
    tuesdayAiOrchestrator.onMatchFinishedV2_2(weekKey, {
      results: insertedResults,
      membersById,
      moodMap,
    }).catch((err) => {
      console.warn('[tuesday-10] learning batch failed:', err.message);
    });
  });

  return {
    ok: true,
    weekKey,
    matched: engineResult.pairs.length,
    message: engineResult.message,
    stats: engineResult.stats,
    pairs: engineResult.pairs,
    insertedResults,
  };
}

async function printMatchResults(weekKey, members) {
  const rows = await db.listTuesdayMatchResults(weekKey);
  const byId = new Map(members.map((m) => [m.memberId, m]));

  console.log('\n========== 周二匹配跑批结果 ==========');
  console.log(`weekKey=${weekKey}  配对数=${rows.length}`);

  if (!rows.length) {
    console.log('未产生配对，请检查报名池或心情违规。');
    return;
  }

  for (const row of rows) {
    const a = byId.get(row.member_a_id);
    const b = byId.get(row.member_b_id);
    const nameA = a?.profile?.name || row.member_a_id;
    const nameB = b?.profile?.name || row.member_b_id;
    let reasons = row.reasons;
    try {
      reasons = typeof reasons === 'string' ? JSON.parse(reasons) : reasons;
    } catch {
      reasons = [];
    }
    console.log(`\n  ${nameA} ↔ ${nameB}  score=${row.score}`);
    console.log(`    设计组: ${a?.meta?.matchPairId || '?'} + ${b?.meta?.matchPairId || '?'}`);
    console.log(`    意图: ${a?.meta?.testIntent || '—'} / ${b?.meta?.testIntent || '—'}`);
    if (Array.isArray(reasons) && reasons.length) {
      console.log(`    理由: ${reasons.slice(0, 3).join('；')}`);
    }
  }

  const intents = {
    high_match: [],
    conflict_match: [],
    pref_reject: [],
  };
  for (const row of rows) {
    const a = byId.get(row.member_a_id);
    const b = byId.get(row.member_b_id);
    const samePair = a?.meta?.matchPairId === b?.meta?.matchPairId;
    const intent = a?.meta?.testIntent;
    if (samePair && intent && intents[intent]) {
      intents[intent].push({
        pair: a.meta.matchPairId,
        score: row.score,
        names: `${a.profile?.name}↔${b.profile?.name}`,
      });
    }
  }

  console.log('\n========== 关键场景命中 ==========');
  console.log(`  高匹配同组配对: ${intents.high_match.length ? intents.high_match.map((x) => `${x.names}(${x.score})`).join(', ') : '未同桌（可能被贪心算法拆散）'}`);
  console.log(`  冲突组同组配对: ${intents.conflict_match.length ? intents.conflict_match.map((x) => `${x.names}(${x.score})`).join(', ') : '未同桌'}`);
  console.log(`  低匹配/硬拒组: ${intents.pref_reject.length ? intents.pref_reject.map((x) => `${x.names}(${x.score})`).join(', ') : '未同桌或已被硬条件过滤'}`);
}

async function main() {
  const opts = parseArgs();
  await db.waitForDb();
  await db.initSchema();

  const weekKey = opts.weekKey
    || '2099-01-07'
    || dateDropMatch.resolveDefaultWeekKey()
    || dateDropMatch.resolveComputeWeekKey();

  console.log(`[tuesday-10] 清理旧批次 ${SEED_MARKER}…`);
  const removed = await cleanupSeedBatch(SEED_MARKER);
  if (removed) console.log(`[tuesday-10] 已删除 ${removed} 名旧测试用户`);

  await db.clearTuesdayMatchResults(weekKey);
  await db.query('DELETE FROM tuesday_match_enrollments WHERE week_key = $1', [weekKey]);

  const usedPhones = new Set();
  const members = [];

  for (let i = 0; i < TEST_PAIRS.length; i += 1) {
    const pairDef = TEST_PAIRS[i];
    const [male, female] = buildPair(pairDef, i + 1, usedPhones);
    for (const m of [male, female]) {
      m.meta = {
        ...m.meta,
        seedBatch: SEED_MARKER,
        profileReviewStatus: 'approved',
        testIntent: pairDef.intent,
        source: 'seed-tuesday-match-10',
      };
      if (m.assessment?.answers) {
        const scored = require('./assessment').scoreFromAnswers(m.assessment.answers);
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
      members.push(m);
      await db.upsertMember(m);
    }
  }

  const manifest = buildUserManifest(members);
  printManifest(manifest);

  const byPair = {};
  for (const m of members) {
    const pid = m.meta.matchPairId;
    if (!byPair[pid]) byPair[pid] = {};
    byPair[pid][m.profile.gender] = m;
  }
  await printDesignedPairScores(byPair);

  console.log(`\n[tuesday-10] 报名 weekKey=${weekKey}…`);
  await enrollAll(members, weekKey);

  const { rows: enrollStats } = await db.query(
    `SELECT COUNT(*)::int AS n FROM tuesday_match_enrollments
     WHERE week_key = $1 AND member_id = ANY($2::text[])`,
    [weekKey, members.map((m) => m.memberId)]
  );
  console.log(`[tuesday-10] 已报名 ${enrollStats[0].n} 人`);

  if (!opts.runMatch) {
    console.log('\n[tuesday-10] 跳过跑批（--no-match）');
    await db.pool.end();
    return { members, manifest, weekKey };
  }

  console.log(`\n[tuesday-10] 执行匹配测试 weekKey=${weekKey}…`);
  const result = opts.useFullPipeline
    ? await dateDropMatch.runWeeklyMatching(weekKey, { force: true })
    : await runIsolatedEngineMatch(members, weekKey);
  console.log(`[tuesday-10] 跑批: matched=${result.matched} message=${result.message || ''}`);
  if (result.stats) {
    console.log(`  stats: ${JSON.stringify(result.stats)}`);
  }

  await printMatchResults(weekKey, members);

  if (opts.runMatch) {
    console.log('\n[tuesday-10] 等待异步 AI/学习层写库 (8s)…');
    await new Promise((r) => setTimeout(r, 8000));
  }

  console.log('\n[tuesday-10] 完成。清理: DELETE FROM members WHERE meta->>\'seedBatch\' = \'' + SEED_MARKER + '\';');
  await db.pool.end();
  return { members, manifest, weekKey, result };
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = {
  main,
  SEED_MARKER,
  TEST_PAIRS,
  WEEKLY_MOODS,
  cleanupSeedBatch,
  buildUserManifest,
};
