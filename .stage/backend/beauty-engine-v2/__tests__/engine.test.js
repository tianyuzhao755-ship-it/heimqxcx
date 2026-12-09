const assert = require('assert');
const { trimmedMean, spreadBeauty, weightedSum } = require('../lib/math');
const { aggregateMemberBeauty } = require('../layers/member-aggregate');
const { computeConfidence } = require('../layers/confidence');
const config = require('../config');

function test(name, fn) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
  } catch (e) {
    console.error(`  ✗ ${name}`);
    throw e;
  }
}

console.log('beauty-engine-v2 unit tests');

test('trimmedMean removes high and low', () => {
  const r = aggregateMemberBeauty([
    { beautyScore: 85 },
    { beautyScore: 88 },
    { beautyScore: 86 },
    { beautyScore: 91 },
    { beautyScore: 84 },
  ]);
  assert.strictEqual(r.finalBeautyScore, 86.3);
  assert.strictEqual(r.method, 'trimmed_mean');
});

test('trimmedMean with 2 photos uses mean', () => {
  const r = aggregateMemberBeauty([{ beautyScore: 80 }, { beautyScore: 90 }]);
  assert.strictEqual(r.finalBeautyScore, 85);
  assert.strictEqual(r.method, 'mean');
});

test('spreadBeauty differentiates scores', () => {
  const low = spreadBeauty(40);
  const mid = spreadBeauty(60);
  const high = spreadBeauty(80);
  assert.ok(high - mid > 8, 'high-mid gap');
  assert.ok(mid - low > 8, 'mid-low gap');
});

test('spreadBeauty is deterministic', () => {
  assert.strictEqual(spreadBeauty(65.2), spreadBeauty(65.2));
});

test('weightedSum normalizes', () => {
  const s = weightedSum({ a: 80, b: 60 }, { a: 0.5, b: 0.5 });
  assert.strictEqual(s, 70);
});

test('confidence low when photo quality poor', () => {
  const raw = { portraitOk: false, lowResolution: true, multipleFaces: false, occlusion: true, backlit: true, profileAngle: true };
  const pq = {
    score: 42,
    sub: {
      sharpness: 30, frontal: 40, faceSize: 35, lighting: 38, resolution: 25,
      multiFace: 100, occlusion: 30, sunglasses: 90, heavyFilter: 80, backlit: 30, profile: 40, blur: 35,
    },
  };
  const c = computeConfidence(raw, pq);
  assert.ok(c.score < 60);
  assert.ok(c.lowConfidence);
});

test('config loads version', () => {
  assert.ok(config.getVersion().includes('beauty-engine'));
});

console.log('all passed');
