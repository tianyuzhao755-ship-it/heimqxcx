/**
 * 开放择偶偏好：不限 / 看情况 / 无也可 — 展示不得为「未设置」，匹配有车无车均通过
 * node scripts/test-soft-need-open-prefs.js  (extends) + 本脚本
 */
'use strict';

const assert = require('assert');
const partnerMatching = require('../partner-matching');
const marriageMatchLogic = require('../marriage-match-logic');

function member(overrides = {}) {
  return {
    memberId: overrides.memberId || 'M1',
    profile: {
      name: overrides.name || '测试',
      gender: overrides.gender || '女',
      car: overrides.car || '无',
      housing: overrides.housing || '租房',
      education: overrides.education || '本科',
      income: overrides.income || '20～30 万',
      industry: overrides.industry || '国企',
      ...(overrides.profile || {}),
    },
    match: {
      partnerPrefs: overrides.partnerPrefs || {},
      ...(overrides.match || {}),
    },
    values: overrides.values || {},
  };
}

function houseRow(seeker, candidate) {
  const prefs = partnerMatching.scoreBidirectional(seeker, candidate);
  const analysis = marriageMatchLogic.buildMarriageMatchAnalysis(seeker, candidate, {
    prefsResult: prefs,
    criticalResult: partnerMatching.scoreCriticalValues(seeker, candidate),
  });
  return {
    row: (analysis.hardScreen.aToBRows || []).find((r) => r.item === '住房/车辆'),
    fieldScores: prefs.aToB?.fieldScores || {},
  };
}

let n = 0;
function ok(cond, msg) {
  assert.ok(cond, msg);
  n += 1;
  console.log(`  ✓ ${msg}`);
}

console.log('[open-pref] car/housing unlimited');

ok(partnerMatching.isOpenPreference('不限'), '不限 open');
ok(partnerMatching.isOpenPreference('看情况'), '看情况 open');
ok(partnerMatching.isOpenPreference('无也可'), '无也可 open');
ok(partnerMatching.isOpenPreference(''), 'empty open');

const seekerUnlimited = member({
  partnerPrefs: { carPref: '不限', housingPref: '不限' },
});
const noCar = member({ car: '无', housing: '租房', gender: '男' });
const hasCar = member({ car: '有', housing: '自有', gender: '男' });

const r1 = houseRow(seekerUnlimited, noCar);
ok(r1.row?.requirement.includes('车辆：不限'), `req has 车辆不限: ${r1.row?.requirement}`);
ok(!/未设置/.test(r1.row?.requirement || ''), 'requirement must not be 未设置');
ok(r1.row?.satisfied === '不限', `satisfied=${r1.row?.satisfied}`);
ok(r1.fieldScores.car?.status === 'open', 'fieldScores.car open');

const r2 = houseRow(seekerUnlimited, hasCar);
ok(r2.row?.satisfied === '不限', 'has-car also 不限 (pass)');
ok(!r2.fieldScores.car || r2.fieldScores.car.status === 'open', 'has-car no miss');

const seekerWuKe = member({ partnerPrefs: { carPref: '无也可' } });
const r3 = houseRow(seekerWuKe, noCar);
ok(r3.row?.requirement.includes('无也可') || r3.row?.satisfied === '不限' || r3.fieldScores.car?.status === 'open',
  `无也可 vs 无: req=${r3.row?.requirement} sat=${r3.row?.satisfied}`);
const r4 = houseRow(seekerWuKe, hasCar);
ok(r4.fieldScores.car?.status === 'open' || r4.row?.satisfied === '不限' || r4.row?.satisfied === '满足',
  `无也可 vs 有: sat=${r4.row?.satisfied}`);

const seekerMust = member({ partnerPrefs: { carPref: '须有' } });
const r5 = houseRow(seekerMust, noCar);
ok(r5.row?.satisfied === '部分冲突' || r5.fieldScores.car?.status === 'miss',
  `须有 vs 无 must conflict: ${r5.row?.satisfied}`);
const r6 = houseRow(seekerMust, hasCar);
ok(r6.row?.satisfied === '满足' || r6.fieldScores.car?.status === 'pass',
  `须有 vs 有 pass: ${r6.row?.satisfied}`);

const seekerEmpty = member({ partnerPrefs: { carPref: '', housingPref: '' } });
const r7 = houseRow(seekerEmpty, noCar);
ok(r7.row?.requirement.includes('不限'), `empty pref displays 不限 via default: ${r7.row?.requirement}`);
ok(r7.row?.satisfied === '不限', `empty pref satisfied 不限: ${r7.row?.satisfied}`);

const kidsSeeker = member({
  partnerPrefs: { acceptPartnerChildren: '看情况', acceptMarital: '不限', carPref: '不限' },
});
const prefs = partnerMatching.scoreBidirectional(kidsSeeker, hasCar);
const analysis = marriageMatchLogic.buildMarriageMatchAnalysis(kidsSeeker, hasCar, {
  prefsResult: prefs,
  criticalResult: partnerMatching.scoreCriticalValues(kidsSeeker, hasCar),
});
const marital = (analysis.hardScreen.aToBRows || []).find((r) => r.item === '婚育情况');
ok(marital?.requirement.includes('看情况'), `kids 看情况 in req: ${marital?.requirement}`);
ok(marital?.satisfied === '不限', `kids open satisfied: ${marital?.satisfied}`);
ok(!/未设置/.test(marital?.requirement || ''), 'marital req not 未设置');

console.log(`\n[open-pref] OK — ${n} assertions`);
