#!/usr/bin/env node
/**
 * 诊断周二匹配为何 0 对成功
 * docker compose exec backend node debug-tuesday-match.js
 */
const db = require('./db');
const dateDropMatch = require('./date-drop-match');
const engine = require('./tuesday-match-engine');
const hardScoring = require('./tuesday-hard-scoring');
const { QUESTIONS } = require('./assessment');

function isEligibleForMatching(member) {
  if (!member?.assessment?.answers) return false;
  const answered = Object.keys(member.assessment.answers).length;
  if (answered < Math.ceil(QUESTIONS.length * 0.8)) return false;
  const gender = member.profile?.gender;
  return gender === '男' || gender === '女';
}

async function main() {
  const argWeek = process.argv[2];
  let weekKey = argWeek || dateDropMatch.getWeekKey();
  let enrollments = await db.listTuesdayMatchEnrollments(weekKey);
  if (!enrollments.length && !argWeek) {
    const all = await db.pool.query(
      'SELECT week_key, COUNT(*)::int AS n FROM tuesday_match_enrollments GROUP BY week_key ORDER BY n DESC LIMIT 5',
    );
    console.log('当前 weekKey 无报名，库内周次:', all.rows.map((r) => `${r.week_key}(${r.n})`).join(', '));
    if (all.rows[0]) {
      weekKey = all.rows[0].week_key;
      enrollments = await db.listTuesdayMatchEnrollments(weekKey);
    }
  }
  console.log('weekKey:', weekKey);
  console.log('enrollments:', enrollments.length);

  const pool = [];
  const moodMap = new Map();
  const moodAnalysisMap = new Map();
  for (const e of enrollments) {
    const m = await db.findMemberById(e.member_id);
    if (!m || !isEligibleForMatching(m)) continue;
    const mood = String(e.weekly_mood || '').trim() || dateDropMatch.fallbackMoodForMember?.(m) || '期待认识同频的人';
    const analysis = engine.analyzeWeeklyMood(mood);
    moodMap.set(e.member_id, mood);
    moodAnalysisMap.set(e.member_id, analysis);
    if (!analysis.blocked) pool.push(m);
  }

  const men = pool.filter((m) => m.profile?.gender === '男');
  const women = pool.filter((m) => m.profile?.gender === '女');
  console.log('eligible pool:', pool.length, `男${men.length} 女${women.length}`);

  const rankings = new Map();
  const zeroCandidates = [];
  const top1List = [];

  for (const viewer of pool) {
    const rows = [];
    for (const other of pool) {
      if (viewer.memberId === other.memberId) continue;
      const scored = engine.scoreDirection(viewer, other, moodMap, moodAnalysisMap);
      if (!scored) continue;
      rows.push({ id: other.memberId, name: other.profile?.name, ...scored });
    }
    rows.sort((a, b) => b.total - a.total || b.hard - a.hard || b.assessment - a.assessment || b.preference - a.preference || b.mood - a.mood);
    rankings.set(viewer.memberId, rows);
    if (!rows.length) zeroCandidates.push(viewer);
    else {
      top1List.push({
        viewer: `${viewer.profile?.name}(${viewer.profile?.gender})`,
        top1: `${rows[0].name} ${rows[0].total}分 hard=${rows[0].hard} assess=${rows[0].assessment} pref=${rows[0].preference} mood=${rows[0].mood}`,
        top3: rows.slice(0, 3).map((r) => `${r.name}:${r.total}`).join(', '),
      });
    }
  }

  console.log('\n--- 无候选（通常是无异性候选或心情禁配）:', zeroCandidates.length);
  for (const v of zeroCandidates.slice(0, 8)) {
    const pp = v.match?.partnerPrefs || {};
    console.log(`  ${v.profile?.name} ${v.profile?.gender} age=${v.profile?.age} city=${v.profile?.city}`);
    console.log(`    prefs: age ${pp.ageMin}-${pp.ageMax}, h ${pp.heightMin}-${pp.heightMax}, edu≥${pp.educationMin}, income≥${pp.incomeMin}, city=${pp.cityPreference}`);
  }

  console.log('\n--- 各人 TOP1（前20）');
  top1List.slice(0, 20).forEach((t) => console.log(`  ${t.viewer} → ${t.top1}`));

  const mutualRaw = [];
  const mutualBelow60 = [];
  for (const a of pool) {
    const rankA = rankings.get(a.memberId) || [];
    if (!rankA.length) continue;
    const topB = rankA[0];
    const rankB = rankings.get(topB.id) || [];
    if (!rankB.length) continue;
    const aLikesB = true;
    const bLikesA = rankB[0].id === a.memberId;
    if (!bLikesA) continue;
    const scoreAB = rankA[0];
    const scoreBA = rankB[0];
    const combined = Math.round((scoreAB.total + scoreBA.total) / 2);
    const entry = {
      pair: `${a.profile?.name} ↔ ${topB.name}`,
      combined,
      ab: scoreAB.total,
      ba: scoreBA.total,
    };
    if (combined >= engine.MIN_PAIR_SCORE) mutualRaw.push(entry);
    else mutualBelow60.push(entry);
  }

  console.log(`\n--- 双向 TOP1 且≥${engine.MIN_PAIR_SCORE}:`, mutualRaw.length);
  mutualRaw.forEach((m) => console.log(`  ${m.pair} 综合${m.combined} (${m.ab}+${m.ba})/2`));

  console.log(`\n--- 双向 TOP1 但<${engine.MIN_PAIR_SCORE}:`, mutualBelow60.length);
  mutualBelow60.slice(0, 10).forEach((m) => console.log(`  ${m.pair} 综合${m.combined} (${m.ab}+${m.ba})/2`));

  const oneWayTop1 = [];
  for (const a of pool) {
    const rankA = rankings.get(a.memberId) || [];
    if (!rankA.length) continue;
    const topB = rankA[0];
    const rankB = rankings.get(topB.id) || [];
    if (!rankB.length) continue;
    if (rankB[0].id !== a.memberId) {
      oneWayTop1.push({
        from: a.profile?.name,
        wants: topB.name,
        wantedBy: rankB[0].name,
        score: rankA[0].total,
      });
    }
  }
  console.log('\n--- 单向 TOP1（A选B为TOP1，但B的TOP1是别人）样本:', oneWayTop1.length);
  oneWayTop1.slice(0, 12).forEach((o) => {
    console.log(`  ${o.from}→${o.wants}(${o.score}分) 但 ${o.wants}的TOP1是 ${o.wantedBy}`);
  });

  let conflictPairs = 0;
  let validPairs = 0;
  const scoreSamples = [];
  for (const a of men) {
    for (const b of women) {
      if (hardScoring.hasHardBottomConflict(a, b) || hardScoring.hasHardBottomConflict(b, a)) conflictPairs++;
      validPairs++;
      const sAB = engine.scoreDirection(a, b, moodMap, moodAnalysisMap);
      const sBA = engine.scoreDirection(b, a, moodMap, moodAnalysisMap);
      if (sAB && sBA) {
        const comb = Math.round((sAB.total + sBA.total) / 2);
        if (scoreSamples.length < 15) {
          scoreSamples.push({
            pair: `${a.profile?.name}↔${b.profile?.name}`,
            comb,
            ab: sAB.total,
            ba: sBA.total,
          });
        }
      }
    }
  }
  console.log('\n--- 男女组合统计');
  console.log(`  理论组合 ${men.length * women.length}, 柔性可评分 ${validPairs}, 旧严格规则会挡 ${conflictPairs}`);
  scoreSamples.sort((x, y) => y.comb - x.comb);
  console.log('  样本最高分组合:');
  scoreSamples.slice(0, 8).forEach((s) => console.log(`    ${s.pair} 综合${s.comb} (${s.ab}+${s.ba})`));

  const result = engine.runTuesdayMatching(pool, moodMap, moodAnalysisMap);
  console.log('\n--- 引擎结果:', result.message);
  console.log('stats:', JSON.stringify(result.stats));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
