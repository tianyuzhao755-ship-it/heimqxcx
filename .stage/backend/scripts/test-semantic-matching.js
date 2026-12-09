/**
 * 语义匹配回归测试：覆盖否定、反向、他人导向、数字约束与常见同义表述。
 * 运行：node scripts/test-semantic-matching.js
 */
const assert = require('assert');
const semantic = require('../partner-semantic');

function member(profile = {}, values = {}) {
  return { memberId: 'T', profile: { gender: '女', ...profile }, values, match: {}, meta: {} };
}

const CASES = [
  // 否定与反向
  ['爱运动', member({}, { hobbies: '我不喜欢运动，比较宅' }), false],
  ['爱运动', member({}, { hobbies: '平时喜欢健身和跑步' }), true],
  ['会做饭', member({}, { personalityDesc: '我从来不做饭，都是点外卖' }), false],
  ['会做饭', member({}, { personalityDesc: '周末常给家人做饭' }), true],
  ['有幽默感', member({}, { personalityDesc: '我比较严肃，不太会开玩笑' }), false],
  ['有幽默感', member({}, { personalityDesc: '我挺会讲段子的' }), true],
  ['顾家', member({}, { personalityDesc: '我更看重个人空间，不太顾家' }), false],
  ['顾家', member({}, { personalityDesc: '我很重视家庭' }), true],
  ['会摄影', member({}, { hobbies: '对摄影一窍不通' }), false],
  ['会摄影', member({}, { hobbies: '平时喜欢用相机记录生活' }), true],
  ['懂仪式感', member({}, { loveLanguage: '我觉得仪式感没必要' }), false],
  ['懂仪式感', member({}, { loveLanguage: '纪念日都会准备惊喜' }), true],
  ['温柔体贴', member({}, { personalityDesc: '我脾气比较急，不太会照顾人' }), false],
  ['温柔体贴', member({}, { personalityDesc: '我性格温柔，很会照顾人' }), true],
  ['阳光开朗', member({}, { personalityDesc: '我比较内向，不爱说话' }), false],
  ['阳光开朗', member({}, { personalityDesc: '我性格开朗乐观' }), true],
  ['有上进心', member({}, { personalityDesc: '我比较佛系，没什么追求' }), false],
  ['有上进心', member({}, { personalityDesc: '工作很拼，一直在学习提升' }), true],
  ['情绪稳定', member({}, { conflictStyle: '我脾气急，容易情绪化' }), false],
  ['情绪稳定', member({}, { conflictStyle: '我情绪比较稳定，很少发脾气' }), true],
  ['爱读书', member({}, { hobbies: '我不怎么看书' }), false],
  ['爱读书', member({}, { hobbies: '一年读几十本书' }), true],
  ['有养宠经验', member({}, { hobbies: '我不喜欢宠物' }), false],
  ['有养宠经验', member({}, { hobbies: '我养了两只狗' }), true],

  // 他人导向：描述择偶要求不等于本人特质
  ['顾家', member({}, { personalityDesc: '我希望找一个顾家的男生' }), false],
  ['顾家', member({}, { personalityDesc: '我很顾家，也希望对方顾家' }), true],

  // 抽烟/喝酒/孩子/异地
  ['不抽烟', member({}, { personalityDesc: '我从来不碰烟' }), true],
  ['不抽烟', member({}, { personalityDesc: '我偶尔抽一根' }), false],
  ['不喝酒', member({}, { personalityDesc: '我滴酒不沾' }), true],
  ['不喝酒', member({}, { personalityDesc: '我应酬时会喝一点' }), false],
  ['想要孩子', member({}, { personalityDesc: '我希望以后要孩子' }), true],
  ['想要孩子', member({}, { personalityDesc: '我是丁克，不想要孩子' }), false],
  ['不要孩子', member({}, { personalityDesc: '我是丁克' }), true],
  ['不要孩子', member({}, { personalityDesc: '我有两个孩子' }), false],
  ['不要孩子', member({}, { personalityDesc: '我希望对方不要孩子' }), false],
  ['想要孩子', member({}, { personalityDesc: '我希望对方不要孩子' }), false],
  ['接受异地', member({}, { personalityDesc: '异地恋可以接受' }), true],
  ['接受异地', member({}, { personalityDesc: '我不太能接受异地' }), false],

  // 结构化字段与数字约束
  ['未婚', member({ marital: '未婚' }, {}), true],
  ['未婚', member({ marital: '离异' }, {}), false],
  ['不接受离异', member({ marital: '离异' }, {}), false],
  ['不接受离异', member({ marital: '未婚' }, {}), true],
  ['本科及以上', member({ education: '硕士' }, {}), true],
  ['本科及以上', member({ education: '大专' }, {}), false],
  ['175以上', member({ height: '180' }, {}), true],
  ['175以上', member({ height: '172' }, {}), false],
  ['175以上', member({ height: '175' }, {}), true],
  ['90后', member({ birthYear: '1990' }, {}), true],
  ['90后', member({ birthYear: '1989' }, {}), false],
  ['1992年', member({ birthYear: '1992' }, {}), true],
  ['不接受抽烟', member({ smoking: '经常吸烟' }, {}), false],
  ['不接受抽烟', member({ smoking: '不吸烟' }, {}), true],
];

let pass = 0;
const failures = [];
for (const [req, m, expected] of CASES) {
  const ctx = semantic.buildCandidateContext(m);
  const hit = semantic.matchRequirement(req, ctx);
  const actual = !!(hit.matched && (hit.confidence || 0) >= 60);
  if (actual === expected) pass += 1;
  else failures.push({ req, expected, actual, confidence: hit.confidence, method: hit.method });
}
assert.strictEqual(failures.length, 0, `语义匹配失败：${JSON.stringify(failures, null, 2)}`);
assert.strictEqual(pass, CASES.length);
console.log(`PASS: semantic matching ${pass}/${CASES.length}`);
