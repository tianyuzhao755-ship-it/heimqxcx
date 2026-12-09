require('../load-env');
const db = require('../db');
const d = require('../date-drop-match');
const engine = require('../tuesday-match-engine');

(async () => {
  await db.waitForDb();
  const cfg = await d.getTuesdayMatchScoreConfig();
  console.log('scoreConfig', cfg);

  const wk = '2026-07-17';
  const results = await db.listTuesdayMatchResults(wk);
  console.log('pairs', results.length);
  for (const r of results) {
    const a = await db.findMemberById(r.member_a_id);
    const b = await db.findMemberById(r.member_b_id);
    console.log({
      score: r.score,
      a: a?.profile?.name,
      b: b?.profile?.name,
    });
  }

  const gid = 'MQ20260526S012EB';
  console.log('guojie enrolled', await db.isTuesdayMatchEnrolled(gid, wk));
  const pair = await db.findTuesdayMatchResultForMember(gid, wk);
  if (pair) {
    const pid = pair.member_a_id === gid ? pair.member_b_id : pair.member_a_id;
    const p = await db.findMemberById(pid);
    console.log('guojie pair', { score: pair.score, partner: p?.profile?.name, partnerId: pid });
  } else {
    console.log('guojie pair: none');
  }

  const blocked = await db.listTuesdayMatchBlockedPairKeys(wk);
  console.log(
    'blocked with guojie',
    [...blocked].filter((k) => k.includes(gid)),
  );
  const pe = await db.query(
    'SELECT * FROM tuesday_match_pair_exclusions WHERE member_a_id=$1 OR member_b_id=$1',
    [gid],
  );
  console.log('pair excl', pe.rows);

  // simulate scores under current config
  const ens = await db.listTuesdayMatchEnrollments(wk);
  const pool = [];
  const moodMap = new Map();
  const moodAnalysisMap = new Map();
  for (const e of ens) {
    const m = await db.findMemberById(e.member_id);
    if (!m) continue;
    pool.push(m);
    const mood = String(e.weekly_mood || '').trim() || '期待认识同频的人';
    moodMap.set(m.memberId, mood);
    moodAnalysisMap.set(m.memberId, engine.analyzeWeeklyMood(mood));
  }
  const resolved = engine.resolveScoreConfig(cfg);
  // use run to get pairs under threshold
  const sim = engine.runTuesdayMatching(pool, moodMap, moodAnalysisMap, new Set(blocked), cfg);
  console.log('simulate rematch', {
    matched: sim.pairs?.length,
    message: sim.message,
    scoreConfig: sim.scoreConfig,
    guojieIn: sim.pairs?.some(
      (p) => p.memberAId === gid || p.memberBId === gid,
    ),
  });
  for (const p of sim.pairs || []) {
    const a = pool.find((m) => m.memberId === p.memberAId);
    const b = pool.find((m) => m.memberId === p.memberBId);
    console.log(' sim pair', a?.profile?.name, b?.profile?.name, p.score, p.matchKind);
  }

  // how combined is computed
  const guojie = pool.find((m) => m.memberId === gid);
  const women = pool.filter((m) => m.profile?.gender === '女');
  console.log('resolved weights', resolved);
  // temporarily score with config via run path only - scoreDirection uses active weights only inside withScoreConfig
  // call runTuesdayMatching already used config. For direction scores, use engine with config by wrapping via run internal...
  // Direct: resolve and manually scale not needed - check pairCombinedScore formula via reading source

  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
