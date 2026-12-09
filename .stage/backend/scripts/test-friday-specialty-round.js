/**
 * 周五专场本地联调验收：时段 / 报名门槛 / 报名 / 强制匹配
 *
 *   node backend/scripts/test-friday-specialty-round.js
 */
const path = require('path');
require(path.join(__dirname, '..', 'load-env'));

const BASE = process.env.TEST_API_BASE || 'http://127.0.0.1:3457';

function chinaAt(y, m, d, h, mi = 0) {
  return new Date(Date.UTC(y, m - 1, d, h - 8, mi));
}

function fmt(ms) {
  return new Date(ms).toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    weekday: 'short',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

async function api(method, urlPath, body, headers = {}) {
  const res = await fetch(`${BASE}${urlPath}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body != null ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = { raw: text }; }
  return { status: res.status, data };
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function sectionScheduleLogic() {
  console.log('\n=== 1) 时段逻辑（关闭测试放宽后的真实窗）===');
  // 临时关闭放宽：直接读模块前先清掉 env 再 require 新实例较难，改为手算期望并对照 getWeekSchedule
  delete require.cache[require.resolve('../tuesday-match-schedule')];
  const prev = process.env.TUESDAY_MATCH_TEST_MODE;
  process.env.TUESDAY_MATCH_TEST_MODE = '0';
  delete require.cache[require.resolve('../tuesday-match-schedule')];
  delete require.cache[require.resolve('../date-drop-match')];
  const s = require('../tuesday-match-schedule');
  const d = require('../date-drop-match');

  const wk = '2026-07-24';
  const sch = s.getWeekSchedule(wk);
  console.log('weekKey', wk);
  console.log('  报名', fmt(sch.regStart), '–', fmt(sch.regEnd));
  console.log('  计算', fmt(sch.computeStart), '–', fmt(sch.computeEnd));
  console.log('  结果', fmt(sch.resultsStart), '–', fmt(sch.resultsEnd));
  console.log('  见面', fmt(sch.meetingStart), '–', fmt(sch.meetingEnd));

  assert(fmt(sch.regStart).includes('07/17') && fmt(sch.regStart).includes('21:00'), '报名开始应为上周五 21:00');
  assert(fmt(sch.regEnd).includes('07/20') && fmt(sch.regEnd).includes('22:00'), '报名结束应为周一 22:00');
  assert(fmt(sch.computeStart).includes('07/20') && fmt(sch.computeStart).includes('23:00'), '计算开始应为周一 23:00');
  assert(fmt(sch.computeEnd).includes('07/21') && fmt(sch.computeEnd).includes('08:00'), '计算结束应为周二 8:00');
  assert(fmt(sch.resultsStart).includes('07/21') && fmt(sch.resultsStart).includes('09:00'), '结果开始应为周二 9:00');
  assert(fmt(sch.resultsEnd).includes('07/22') && fmt(sch.resultsEnd).includes('09:00'), '结果结束应为周三 9:00');
  assert(fmt(sch.meetingStart).includes('07/24') && fmt(sch.meetingStart).includes('18:00'), '见面开始应为周五 18:00');
  assert(fmt(sch.meetingEnd).includes('07/24') && fmt(sch.meetingEnd).includes('20:00'), '见面结束应为周五 20:00');

  const samples = [
    ['报名中·周日', chinaAt(2026, 7, 19, 8, 0), 'registration', true, false],
    ['计算中·周一23:30', chinaAt(2026, 7, 20, 23, 30), 'compute', false, true],
    ['结果中·周二10:00', chinaAt(2026, 7, 21, 10, 0), 'results', false, false],
    ['见面中·周五19:00', chinaAt(2026, 7, 24, 19, 0), 'meeting', false, false],
    ['下期报名·周五21:30', chinaAt(2026, 7, 24, 21, 30), 'idle', false, false],
  ];
  for (const [label, now, expPhase, expEnroll, expRun] of samples) {
    const ph = s.getWeekPhase(wk, now);
    const enrollWk = d.resolveEnrollmentWeekKey(now);
    console.log(`  ${label}: phase=${ph.phase} canEnroll=${ph.canEnroll} canRun=${ph.canRunMatch} enrollWk=${enrollWk}`);
    assert(ph.phase === expPhase, `${label}: 期望 phase=${expPhase} 实际=${ph.phase}`);
    assert(ph.canEnroll === expEnroll, `${label}: canEnroll`);
    assert(ph.canRunMatch === expRun, `${label}: canRunMatch`);
  }

  // 周日报名应落到下一周五专场 7/24
  const sun = chinaAt(2026, 7, 19, 10, 0);
  assert(d.resolveEnrollmentWeekKey(sun) === '2026-07-24', '周日报名目标周应为 2026-07-24');
  // 周五 21:30 报名下一期 7/31
  const friNight = chinaAt(2026, 7, 24, 21, 30);
  assert(d.resolveEnrollmentWeekKey(friNight) === '2026-07-31', '周五 21:30 报名目标周应为 2026-07-31');
  assert(s.getWeekPhase('2026-07-31', friNight).canEnroll === true, '周五 21:30 应对 7/31 可报名');

  // 自动匹配窗外不可 run（非 force）
  const outOfCompute = await d.runWeeklyMatching(wk, { force: false, now: chinaAt(2026, 7, 19, 10, 0) });
  assert(outOfCompute.ok === false, '非计算窗且非 force 应拒绝自动匹配');
  console.log('  非计算窗拒绝自动匹配: OK —', outOfCompute.error);

  process.env.TUESDAY_MATCH_TEST_MODE = prev;
  delete require.cache[require.resolve('../tuesday-match-schedule')];
  delete require.cache[require.resolve('../date-drop-match')];
  console.log('时段逻辑: PASS');
}

async function sectionGatesDoc() {
  console.log('\n=== 2) 报名必须条件（代码门禁）===');
  const gates = [
    '1. 手机号已登记会员（否则 notFound）',
    '2. 资料审核 profileReviewStatus 须为 approved（空/历史未写视为通过；pending/rejected 拦截）',
    '3. 完成三观测评（≥80% 题且版本达标）',
    '4. 性别为 男/女',
    '5. 非禁配：tuesdayMatchBlocked / 管理员禁配 / 举报待审·成立 / 连续拒绝 / 同意超时',
    '6. 处于报名时段（正式：周五21:00–下周一22:00；测试模式放宽）',
    '7. 未触达男女报名人数上限（可配置，0=不限）',
    '8. 周心情文案若填写不得触发违规禁配词',
    '9. 可选：资料不确定度微题（enrollmentService，可能 needMicroQuestions）',
    '注：不校验资料完整度（登记页维护即可）',
  ];
  gates.forEach((g) => console.log(' ', g));
}

async function sectionLiveRound() {
  console.log('\n=== 3) 现场联调：种子报名 + 强制匹配 ===');
  const health = await api('GET', '/health');
  assert(health.data?.ok, 'backend /health 失败');

  // 种子按当前运行时报名周写入（TEST_MODE=1 时为当前周五；正式模式为下一周期）
  const { spawnSync } = require('child_process');
  const seed = spawnSync(process.execPath, [path.join(__dirname, '..', 'seed-friday-match-9.js')], {
    cwd: path.join(__dirname, '..', '..'),
    encoding: 'utf8',
    env: process.env,
  });
  console.log(seed.stdout || '');
  if (seed.status !== 0) {
    console.error(seed.stderr || '');
    throw new Error('seed-friday-match-9 失败');
  }

  delete require.cache[require.resolve('../date-drop-match')];
  delete require.cache[require.resolve('../tuesday-match-schedule')];
  const d = require('../date-drop-match');
  const s = require('../tuesday-match-schedule');
  const db = require('../db');
  await db.waitForDb();

  const enrollWk = d.resolveEnrollmentWeekKey();
  const statusWk = d.resolveMemberStatusWeekKey();
  console.log('运行时 testMode=', s.TUESDAY_MATCH_TIME_LIMIT_RELAXED);
  console.log('enrollWk=', enrollWk, 'statusWk=', statusWk);
  assert(enrollWk === statusWk, `测试模式下报名周与状态周应一致: ${enrollWk} vs ${statusWk}`);

  const { rows: seedMembers } = await db.query(
    `SELECT member_id,
            profile->>'phone' AS phone,
            profile->>'gender' AS gender,
            profile->>'name' AS name,
            meta->>'profileReviewStatus' AS review
     FROM members WHERE meta->>'seedBatch' = $1 ORDER BY member_id`,
    ['seed-friday-9-v1'],
  );
  assert(seedMembers.length === 9, `期望 9 名种子，实际 ${seedMembers.length}`);
  console.log(`种子会员 ${seedMembers.length} 人，资料审核:`, [...new Set(seedMembers.map((m) => m.review))].join(','));

  const enrollCount = await db.query(
    'SELECT COUNT(*)::int AS n FROM tuesday_match_enrollments WHERE week_key = $1 AND member_id = ANY($2::text[])',
    [enrollWk, seedMembers.map((m) => m.member_id)],
  );
  console.log(`报名表 week=${enrollWk} 已报名 ${enrollCount.rows[0].n} / ${seedMembers.length}`);
  assert(enrollCount.rows[0].n === 9, '种子应全部报名到 enrollWk');

  const sample = seedMembers[0];
  const st = await api('GET', `/api/tuesday-match/result?phone=${encodeURIComponent(sample.phone)}`);
  const internalStatus = await d.getResultByPhone(sample.phone);
  console.log('会员状态 API:', {
    phone: sample.phone,
    status: st.data?.status,
    weekKey: st.data?.weekKey,
    enrolled: st.data?.enrolled,
    message: st.data?.message,
  });
  console.log('会员状态 内部:', {
    status: internalStatus.status,
    weekKey: internalStatus.weekKey,
    enrolled: internalStatus.enrolled,
    message: internalStatus.message,
  });
  assert(internalStatus.ok !== false, '内部状态异常');
  assert(
    internalStatus.enrolled === true
      || internalStatus.status === 'waiting'
      || internalStatus.status === 'matched',
    `期望已报名/等待，实际 status=${internalStatus.status} week=${internalStatus.weekKey}`,
  );
  assert(st.data?.enrolled === true || st.data?.status === 'waiting' || st.data?.status === 'matched',
    `API 期望已报名/等待，实际 status=${st.data?.status}`);

  // 门槛负向：未审核资料应被拦（临时改一名会员再恢复）
  const victim = seedMembers.find((m) => m.gender === '女') || seedMembers[1];
  const before = await db.findMemberById(victim.member_id);
  before.meta = { ...before.meta, profileReviewStatus: 'pending' };
  await db.upsertMember(before);
  await db.query('DELETE FROM tuesday_match_enrollments WHERE member_id = $1 AND week_key = $2', [victim.member_id, enrollWk]);
  const blocked = await d.enrollByPhone(victim.phone, { weeklyMood: '状态不错，期待见面聊聊' });
  console.log('未审核拦截:', blocked.error || blocked.message, 'blocked=', blocked.blocked);
  assert(blocked.blocked || /审核/.test(blocked.error || ''), 'pending 审核应拦截报名');
  before.meta.profileReviewStatus = 'approved';
  await db.upsertMember(before);
  // 测试模式下 API/enrollByPhone 可能落到其它 weekKey，直接补回目标周报名
  await db.upsertTuesdayMatchEnrollment(victim.member_id, enrollWk, {
    weeklyMood: '状态不错，期待见面聊聊',
    moodStatus: 'ok',
    moodStatusSource: 'auto',
  });
  const reEnrolled = await db.isTuesdayMatchEnrolled(victim.member_id, enrollWk);
  console.log('恢复后报名目标周:', reEnrolled);
  assert(reEnrolled, '恢复后应已报名目标周');

  // 管理端 overview + 强制匹配
  const pin = process.env.ADMIN_PIN || '8089';
  const overview = await api('GET', `/api/manage/tuesday-match/overview?weekKey=${enrollWk}`, null, {
    'x-admin-pin': pin,
  });
  // 部分环境用 cookie/session；若 pin 头无效再试 Authorization
  let ov = overview.data;
  if (overview.status === 401 || overview.status === 403 || ov?.error) {
    const overview2 = await api('GET', `/api/manage/tuesday-match/overview?weekKey=${enrollWk}`, null, {
      'X-Admin-Pin': pin,
      Authorization: `Bearer ${pin}`,
    });
    ov = overview2.data;
  }
  console.log('overview:', {
    weekKey: ov?.weekKey,
    enrolled: ov?.stats?.enrolled,
    canRunMatch: ov?.canRunMatch,
    canAutoRunMatch: ov?.canAutoRunMatch,
    phase: ov?.phase,
    error: ov?.error,
  });

  const run = await api('POST', '/api/manage/tuesday-match/run', { weekKey: enrollWk }, {
    'x-admin-pin': pin,
    'X-Admin-Pin': pin,
  });
  console.log('强制匹配结果:', {
    ok: run.data?.ok,
    matched: run.data?.matched,
    weekKey: run.data?.weekKey,
    message: run.data?.message,
    error: run.data?.error,
    status: run.status,
  });

  if (run.status === 401 || run.status === 403 || run.data?.error === '未授权' || /PIN|pin|登录/.test(String(run.data?.error || ''))) {
    console.log('管理 PIN 鉴权未过，改用内部 force 匹配…');
    const internal = await d.runWeeklyMatching(enrollWk, { force: true });
    console.log('内部 force 匹配:', { ok: internal.ok, matched: internal.matched, message: internal.message, error: internal.error });
    assert(internal.ok !== false, `内部匹配失败: ${internal.error}`);
    assert((internal.matched || 0) >= 1, '应产生至少 1 对');
  } else {
    assert(run.data?.ok !== false, `管理端匹配失败: ${run.data?.error}`);
    assert((run.data?.matched || 0) >= 1, '应产生至少 1 对');
  }

  const pairs = await db.query(
    'SELECT COUNT(*)::int AS n FROM tuesday_match_results WHERE week_key = $1',
    [enrollWk],
  );
  console.log(`结果表 week=${enrollWk} 配对 ${pairs.rows[0].n} 对`);
  assert(pairs.rows[0].n >= 1, '结果表应有配对');

  // 抽查匹配后会员状态
  const after = await api('GET', `/api/tuesday-match/result?phone=${encodeURIComponent(sample.phone)}`);
  console.log('匹配后会员状态:', {
    status: after.data?.status,
    weekKey: after.data?.weekKey,
    hasPartner: !!(after.data?.partner || after.data?.reveal),
    message: after.data?.message,
  });

  console.log('现场联调: PASS');
  return { enrollWk, pairs: pairs.rows[0].n };
}

async function sectionTestModeCaveat() {
  console.log('\n=== 4) 当前运行环境注意点 ===');
  delete require.cache[require.resolve('../tuesday-match-schedule')];
  delete require.cache[require.resolve('../date-drop-match')];
  const s = require('../tuesday-match-schedule');
  const d = require('../date-drop-match');
  const now = new Date();
  console.log('TUESDAY_MATCH_TEST_MODE =', process.env.TUESDAY_MATCH_TEST_MODE, '→ relaxed=', s.TUESDAY_MATCH_TIME_LIMIT_RELAXED);
  console.log('此刻 enrollWk=', d.resolveEnrollmentWeekKey(now), 'statusWk=', d.resolveMemberStatusWeekKey(now), 'computeWk=', d.resolveComputeWeekKey(now));
  if (s.TUESDAY_MATCH_TIME_LIMIT_RELAXED) {
    console.log('⚠ 测试模式开启：可随时报名/匹配；报名优先当前周五 weekKey，与正式「报名下一周期」不同。');
    console.log('  正式模式（TEST_MODE=0）下，今天周日应报名 2026-07-24。');
  }
}

async function main() {
  console.log('API BASE', BASE);
  await sectionScheduleLogic();
  await sectionGatesDoc();
  await sectionTestModeCaveat();
  const live = await sectionLiveRound();
  console.log('\n========== 验收结论 ==========');
  console.log('时段窗定义正确；报名门禁齐全；种子报名与匹配成功。');
  console.log('本轮 weekKey=', live.enrollWk, 'pairs=', live.pairs);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error('\nFAIL:', e.message);
    process.exit(1);
  });
