#!/usr/bin/env node
'use strict';

const assert = require('assert');
const partnerMatching = require('../partner-matching');
const marriageMatchLogic = require('../marriage-match-logic');
const semantic = require('../partner-semantic');
const employmentType = require('../employment-type');

function member(overrides = {}) {
  return {
    memberId: overrides.memberId || 'M1',
    profile: {
      name: overrides.name || '测试',
      income: overrides.income || '',
      industry: overrides.industry || '',
      housing: overrides.housing || '',
      car: overrides.car || '',
      ...(overrides.profile || {}),
    },
    match: {
      partnerPrefs: overrides.partnerPrefs || {},
      ...(overrides.match || {}),
    },
    values: overrides.values || {},
    assessment: overrides.assessment || null,
  };
}

function hardRowSatisfied(seeker, candidate) {
  const prefs = partnerMatching.scoreBidirectional(seeker, candidate);
  const analysis = marriageMatchLogic.buildMarriageMatchAnalysis(seeker, candidate, {
    prefsResult: prefs,
    criticalResult: partnerMatching.scoreCriticalValues(seeker, candidate),
  });
  const row = (analysis.hardScreen.aToBRows || []).find((r) => r.item === '收入/单位');
  return row?.satisfied || null;
}

let passed = 0;
function ok(cond, msg) {
  assert.ok(cond, msg);
  passed += 1;
  console.log(`  ✓ ${msg}`);
}

console.log('[test] open preference matching');

ok(partnerMatching.isOpenPreference('不限'), '不限 is open');
ok(partnerMatching.isOpenPreference('皆可'), '皆可 is open');
ok(semantic.incomeMeetsMinimum('20～30 万', '不限') === null, 'income unlimited skips compare');
ok(employmentType.parseOccupationPrefList(['不限']).length === 0, 'occupation pref 不限 filtered');

const seekerA = member({
  name: '甲',
  income: '10～20 万',
  industry: '私企',
  partnerPrefs: { incomeMin: '不限', occupationPrefs: ['不限'] },
});
const candidateB = member({
  name: '乙',
  income: '20～30 万',
  industry: '国企',
  partnerPrefs: { incomeMin: '10～20 万', occupationPrefs: ['私企'] },
});

const aToB = partnerMatching.scorePartnerFit(seekerA, candidateB);
ok(!aToB.fieldScores.income, 'A unlimited income: no income field score');
ok(!aToB.fieldScores.occupation, 'A unlimited occupation: no occupation field score');
ok(aToB.warnings.filter((w) => /收入|单位/.test(w)).length === 0, 'A→B no income/occupation warnings');

const bToA = partnerMatching.scorePartnerFit(candidateB, seekerA);
ok(bToA.fieldScores.income?.status === 'pass', 'B income req: A income passes');
ok(bToA.fieldScores.occupation?.status === 'pass', 'B occupation req: A 私企 passes');

const satAtoB = hardRowSatisfied(seekerA, candidateB);
ok(satAtoB === '不限' || satAtoB === '满足', `A→B hard row satisfied is ${satAtoB}, open/pass`);

const satBtoA = hardRowSatisfied(candidateB, seekerA);
ok(satBtoA === '满足', `B→A hard row satisfied is ${satBtoA}`);

const seekerHousing = member({
  partnerPrefs: { housingPref: '皆可', carPref: '皆可' },
  profile: { housing: '租房', car: '有' },
});
const candidateHousing = member({
  profile: { housing: '自有', car: '有' },
});
const hFit = partnerMatching.scorePartnerFit(seekerHousing, candidateHousing);
ok(hFit.fieldScores.housing?.status === 'open', 'housing 皆可: open status');
ok(hFit.fieldScores.car?.status === 'open', 'car 皆可: open status');

console.log(`\n[test] OK — ${passed} assertions passed`);
