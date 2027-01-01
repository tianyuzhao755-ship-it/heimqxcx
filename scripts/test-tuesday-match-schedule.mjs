/** 煤球派对现行周期与北京时间边界测试。 */
import { createRequire } from 'module';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const schedule = require('../heartpick-backend/tuesday-match-schedule.js');
const dd = require('../heartpick-backend/date-drop-match.js');
const at = (s) => new Date(`2026-07-${s}:00+08:00`);
const key = '2026-07-07';
let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(`✓ ${name}`); }
  catch (err) { console.error(`✗ ${name}: ${err.message}`); process.exitCode = 1; }
}
if (schedule.TUESDAY_MATCH_TIME_LIMIT_RELAXED) throw new Error('请关闭时间限制放宽开关后运行');
await test('报名开始前及开始边界', () => {
  assert.equal(schedule.getWeekPhase(key, at('03T20:59')).phase, 'idle');
  assert.equal(schedule.getWeekPhase(key, at('03T21:00')).phase, 'registration');
  assert.equal(dd.resolveEnrollmentWeekKey(at('03T21:00')), key);
  assert.equal(dd.resolveMemberStatusWeekKey(at('03T21:00')), key);
});
await test('报名结束边界与计算前空档', () => {
  assert.equal(schedule.getWeekPhase(key, at('06T21:59')).canEnroll, true);
  assert.equal(schedule.getWeekPhase(key, at('06T22:00')).phase, 'idle');
  assert.equal(dd.resolveComputeWeekKey(at('06T22:59')), null);
});
await test('计算开始和结束边界', () => {
  assert.equal(dd.resolveComputeWeekKey(at('06T23:00')), key);
  assert.equal(schedule.getWeekPhase(key, at('07T07:59')).phase, 'compute');
  assert.equal(schedule.getWeekPhase(key, at('07T08:00')).phase, 'idle');
  assert.equal(dd.resolveMemberStatusWeekKey(at('07T08:00')), key);
});
await test('结果与确认窗口边界', () => {
  assert.equal(schedule.getWeekPhase(key, at('07T08:59')).canViewResults, false);
  assert.equal(schedule.getWeekPhase(key, at('07T09:00')).phase, 'results');
  assert.equal(schedule.getWeekPhase(key, at('08T08:59')).canViewResults, true);
  assert.equal(schedule.getWeekPhase(key, at('08T09:00')).canViewResults, false);
  assert.equal(dd.resolveMemberStatusWeekKey(at('07T10:00')), key);
});
await test('确认期限限制在周三 9:00', () => {
  const created = at('07T09:05').toISOString();
  assert.equal(schedule.getConsentDeadlineMs(created, key), at('08T09:00').getTime());
  assert.equal(schedule.isConsentPastDeadline(created, key, at('08T09:00')), true);
});
await test('见面与反馈开放边界', () => {
  assert.equal(schedule.getWeekPhase(key, at('10T17:59')).phase, 'idle');
  assert.equal(schedule.getWeekPhase(key, at('10T18:00')).phase, 'meeting');
  assert.equal(schedule.canSubmitDateFeedback(key, at('10T19:59')).allowed, false);
  assert.equal(schedule.getWeekPhase(key, at('10T20:00')).phase, 'idle');
  assert.equal(schedule.canSubmitDateFeedback(key, at('10T20:00')).allowed, true);
});
await test('下期报名开始时切换状态周', () => {
  assert.equal(dd.resolveMemberStatusWeekKey(at('10T20:59')), key);
  assert.equal(dd.resolveEnrollmentWeekKey(at('10T21:00')), '2026-07-14');
  assert.equal(dd.resolveMemberStatusWeekKey(at('10T21:00')), '2026-07-14');
  assert.equal(dd.resolveDefaultWeekKey(at('10T21:00')), '2026-07-14');
});
await test('非本期报名时段跳过自动报名', async () => {
  const out = await dd.ensureAutoEnrollments('2026-06-30', at('03T21:00'));
  assert.equal(out.skipped, true);
});
await test('自动报名生效周及手动取消', () => {
  assert.equal(dd.resolveAutoEnrollEffectiveWeekKey(at('03T21:00')), '2026-07-14');
  assert.equal(dd.resolveAutoEnrollEffectiveWeekKey(at('07T10:00')), '2026-07-14');
  const member = { meta: { tuesdayMatchAutoEnroll: true, tuesdayMatchAutoEnrollFromWeekKey: '2026-07-14' } };
  assert.equal(dd.canAutoEnrollMemberForWeek(member, key), false);
  assert.equal(dd.canAutoEnrollMemberForWeek(member, '2026-07-14'), true);
  member.meta.tuesdayMatchManualCancelWeekKey = '2026-07-14';
  assert.equal(dd.canAutoEnrollMemberForWeek(member, '2026-07-14'), false);
});
await test('周五兼容日期归一化与小程序时间快照', () => {
  assert.equal(schedule.normalizeWeekKeyToTuesday('2026-07-10'), key);
  const payload = schedule.buildSchedulePayload(key);
  assert.deepEqual(payload.registration, { start: '2026-07-03 21:00', end: '2026-07-06 22:00' });
  assert.deepEqual(payload.meeting, { start: '2026-07-10 18:00', end: '2026-07-10 20:00' });
  assert.deepEqual(payload.confirm, payload.results);
});
console.log(`通过 ${passed} / 10`);
