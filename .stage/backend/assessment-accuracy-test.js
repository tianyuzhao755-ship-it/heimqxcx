/**
 * 测评结果准确性抽检
 * 运行: node backend/assessment-accuracy-test.js
 */
const assessment = require('./assessment');
const { QUESTIONS, scoreFromAnswers, buildEightModuleReport, mapToLegacyDimensions } = require('./assessment-modules');

function buildAnswers(mode) {
  const answers = {};
  for (const q of QUESTIONS) {
    if (q.type === 'likert') {
      if (mode === 'high') answers[q.id] = 5;
      else if (mode === 'low') answers[q.id] = 1;
      else if (mode === 'introvert') {
        if (q.weights?.extraversion) answers[q.id] = q.reversed ? 5 : 1;
        else if (q.weights?.activeCommunication) answers[q.id] = q.reversed ? 5 : 2;
        else answers[q.id] = 3;
      } else if (mode === 'extrovert') {
        if (q.weights?.extraversion) answers[q.id] = q.reversed ? 1 : 5;
        else answers[q.id] = 4;
      } else answers[q.id] = 3;
    } else if (q.type === 'choice') {
      answers[q.id] = 0;
    }
  }
  return answers;
}

function enrich(answers) {
  const scored = scoreFromAnswers(answers);
  return assessment.enrichAssessment({
    answers,
    rawDimensions: scored.dimensions,
    dimensions: mapToLegacyDimensions(scored.dimensions),
    contradictions: scored.contradictions,
    completedAt: new Date().toISOString(),
  });
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function mod(report, key) {
  return (report.eightModules || []).find((m) => m.key === key) || {};
}

let passed = 0;
let failed = 0;

function runCase(name, answers, checks) {
  try {
    const data = enrich(answers);
    const type = data.meiqiuType;
    console.log(`\n── ${name} ──`);
    console.log(`  煤球: ${type.code} ${type.englishName} · ${type.name}`);
    for (const [label, fn] of checks) {
      fn(data);
      console.log(`  ✓ ${label}`);
    }
    passed += 1;
  } catch (e) {
    failed += 1;
    console.error(`\n── ${name} ──\n  ✗ ${e.message}`);
  }
}

runCase('内向型作答', buildAnswers('introvert'), [
  ['社交能量偏低', (d) => {
    const s = mod(d.report, 'socialEnergy').summary || '';
    assert(/独处|恢复|深聊|回血|安静|充电|宅|慢|精|电量|一对一|早退|婉拒|观察/.test(s), `got: ${s}`);
  }],
  ['煤球编码偏 I', (d) => assert(d.meiqiuType.code.startsWith('I'), d.meiqiuType.code)],
]);

runCase('外向型作答', buildAnswers('extrovert'), [
  ['社交能量偏高', (d) => {
    const s = mod(d.report, 'socialEnergy').summary || '';
    assert(/聚会|充电|热闹|局|社交|朋友|带动|认识|组局|氛围/.test(s), `got: ${s}`);
  }],
  ['煤球编码偏 E', (d) => assert(d.meiqiuType.code.startsWith('E'), d.meiqiuType.code)],
]);

runCase('全高分作答', buildAnswers('high'), [
  ['靠近方式无矛盾描述', (d) => {
    const m = mod(d.report, 'loveStyle');
    const text = [m.summary, ...(m.items || [])].join('');
    assert(!(text.includes('很少冷战') && text.includes('冷静') && text.includes('再沟通')),
      '同时出现冷战与冷静再沟通');
  }],
  ['吸引力无冒号开头', (d) => {
    const m = mod(d.report, 'attraction');
    const body = m.summary || '';
    assert(!/^[：:]/.test(body), body);
    assert(!/^[^，。]{2,18}[：:]/.test(body) || (m.items || []).length > 0, body);
  }],
]);

runCase('16型编码长度为4', buildAnswers('mid'), [
  ['四轴编码', (d) => assert(/^E[NS][FT][JP]$|^I[NS][FT][JP]$/.test(d.meiqiuType.code), d.meiqiuType.code)],
  ['含英文代号', (d) => assert(!!d.meiqiuType.englishName, 'missing englishName')],
  ['含速配列表', (d) => assert((d.meiqiuType.quickMatches || []).length >= 3, 'quickMatches')],
  ['含配对表16行', (d) => assert((d.meiqiuType.pairTable || []).length === 16, `pairTable ${(d.meiqiuType.pairTable||[]).length}`)],
]);

runCase('生活读解个人向导语', buildAnswers('mid'), [
  ['生活读解 summary 有画面感正文', (d) => {
    const s = mod(d.report, 'mateValues').summary || '';
    assert(s.length >= 120, `summary too short: ${s.length}`);
    assert(!mod(d.report, 'mateValues').sections?.length, 'sections should be empty');
  }],
  ['希望你能模块', (d) => {
    const m = mod(d.report, 'emotionalBottomLine');
    assert(m.title === '希望你能', `title: ${m.title}`);
    assert((m.summary || '').length >= 20, 'hope summary missing');
    assert(!(m.items || []).length, 'items should be empty');
  }],
]);

(function testPairTableUnique() {
  const m = require('./meiqiu-types');
  const table = m.getFullPairNameTable();
  const keys = Object.keys(table);
  const names = Object.values(table);
  try {
    assert(keys.length === 136, `expected 136 pairs got ${keys.length}`);
    assert(new Set(names).size === names.length, 'pair names should be unique');
    assert(table['ENFP|ISTJ'] === '稳锚与星火', table['ENFP|ISTJ']);
    console.log('\n── 配对表完整性 ──');
    console.log('  ✓ 136 组配对名全部生成');
    passed += 1;
  } catch (e) {
    failed += 1;
    console.error('\n── 配对表完整性 ──\n  ✗', e.message);
  }
})();

(function testUniqueness() {
  const a = buildAnswers('mid');
  const b = { ...buildAnswers('mid'), q01: 1, q15: 5, q33: 2 };
  const da = enrich(a);
  const db = enrich(b);
  const sa = mod(da.report, 'mateValues').summary || '';
  const sb = mod(db.report, 'mateValues').summary || '';
  const ha = mod(da.report, 'emotionalBottomLine').summary || '';
  const hb = mod(db.report, 'emotionalBottomLine').summary || '';
  try {
    assert(sa !== sb || ha !== hb, 'different answers should yield different copy');
    console.log('\n── 文案独特性 ──');
    console.log('  ✓ 不同作答生成不同文案');
    passed += 1;
  } catch (e) {
    failed += 1;
    console.error('\n── 文案独特性 ──\n  ✗', e.message);
  }
})();
(function testPunctuation() {
  const { auditPunctuation } = require('./assessment-copy/pool-polish');
  const modes = ['mid', 'high', 'low', 'introvert', 'extrovert'];
  const moduleKeys = [
    'mateValues', 'emotionalBottomLine', 'loveStyle', 'socialEnergy',
    'socialState', 'attraction', 'interactionAdvice', 'growthAreas',
  ];
  const issues = [];
  for (const mode of modes) {
    const data = enrich(buildAnswers(mode));
    for (const key of moduleKeys) {
      const m = mod(data.report, key);
      const texts = [m.summary, m.narrative].filter(Boolean);
      for (const text of texts) {
        issues.push(...auditPunctuation(text, `${mode}/${key}`));
      }
    }
  }
  for (let seed = 0; seed < 30; seed += 1) {
    const answers = buildAnswers('mid');
    answers.q01 = (seed % 5) + 1;
    answers.q20 = ((seed * 3) % 5) + 1;
    answers.q40 = ((seed * 7) % 5) + 1;
    const data = enrich(answers);
    const growth = mod(data.report, 'growthAreas').summary || '';
    issues.push(...auditPunctuation(growth, `seed${seed}/growthAreas`));
  }
  try {
    assert(!issues.length, issues.join('\n'));
    console.log('\n── 文案标点排查 ──');
    console.log('  ✓ 八模块标点无开头/衔接异常');
    passed += 1;
  } catch (e) {
    failed += 1;
    console.error('\n── 文案标点排查 ──\n  ✗', e.message);
  }
})();

console.log(`\n结果: ${passed} 通过, ${failed} 失败`);
process.exit(failed ? 1 : 0);
