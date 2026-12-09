/**
 * Smoke test — Tuesday 颜值气质偏好（会员自填 + 不限）
 */
const tuesdayAppearance = require('../tuesday-appearance-match');
const appearanceTypes = require('../appearance-types');

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const viewer = {
  memberId: 'm1',
  profile: { gender: '男' },
  match: {
    partnerPrefs: {
      appearanceTypePrefs: ['甜美可爱型'],
    },
  },
};

const candidatePass = {
  memberId: 'f1',
  profile: { gender: '女', appearanceType: '甜美可爱型' },
};

const pass = tuesdayAppearance.scoreAppearancePreference(viewer, candidatePass);
assert(pass.status === 'pass', 'should pass');

const unlimitedViewer = {
  memberId: 'm2',
  profile: { gender: '男' },
  match: { partnerPrefs: { appearanceTypePrefs: [appearanceTypes.APPEARANCE_UNLIMITED] } },
};
const neutral = tuesdayAppearance.scoreAppearancePreference(unlimitedViewer, {
  profile: { appearanceType: '硬朗有型型' },
});
assert(neutral.status === 'neutral', '不限 should be neutral');

const normalized = appearanceTypes.normalizeAppearancePrefs(['不限', '甜美可爱型']);
assert(normalized.length === 0, '不限 clears effective prefs');

console.log('[smoke] Tuesday appearance self-tag + 不限 — passed');
