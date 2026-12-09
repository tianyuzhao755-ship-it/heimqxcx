/**
 * 星盘参考回归：星座位置、缺失资料、双人合盘。
 * 运行：node scripts/test-astrology.js
 */
const assert = require('assert');
const astrology = require('../astrology');

const A = { memberId: 'A', profile: { name: '甲', gender: '男' } };
const B = { memberId: 'B', profile: { name: '乙', gender: '女' } };

const chart2000 = astrology.computeChart({ birthDate: '2000-01-01', birthTime: '12:00' }, '测试');
assert.strictEqual(chart2000.available, true);
assert.strictEqual(chart2000.planets.sun.sign, '摩羯');
assert.ok(Math.abs(chart2000.planets.sun.degree - 10) < 1.5, '2000-01-01 太阳应在摩羯约 10°');

const chart1995 = astrology.computeChart({ birthDate: '1995-06-15', birthTime: '12:00' }, '测试');
assert.strictEqual(chart1995.planets.sun.sign, '双子');

const chartNoTime = astrology.computeChart({ birthDate: '1995-06-15' }, '测试');
assert.strictEqual(chartNoTime.timeKnown, false);
assert.strictEqual(chartNoTime.precision, 'date-only');

const missing = astrology.computeChart({ birthDate: '1995-06' }, '测试');
assert.strictEqual(missing.available, false);

const pair = astrology.buildAstrologyMatch(A, B, {
  a: { birthDate: '1995-06-15', birthTime: '14:30', birthPlace: '太原' },
  b: { birthDate: '1996-09-20', birthTime: '08:00', birthPlace: '太原' },
});
assert.strictEqual(pair.available, true);
assert.ok(pair.score >= 0 && pair.score <= 100);
assert.ok(Array.isArray(pair.strengths));
assert.ok(Array.isArray(pair.challenges));
assert.ok(pair.chartA.planets.sun);
assert.ok(pair.chartB.planets.moon);

const pairMissing = astrology.buildAstrologyMatch(A, B, { a: { birthDate: '1995-06-15' }, b: {} });
assert.strictEqual(pairMissing.available, false);
assert.ok(pairMissing.reason.includes('乙'));

assert.strictEqual(astrology.parseBirthDate('1995-02-30'), null);
assert.strictEqual(astrology.parseBirthDate('1995-02-28') !== null, true);
assert.strictEqual(astrology.parseBirthTime('24:00'), null);
assert.strictEqual(astrology.parseBirthTime('23:59') !== null, true);

console.log('PASS: astrology chart & synastry');
