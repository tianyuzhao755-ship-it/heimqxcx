/**
 * 煤球 16 型 · 四轴编码（E/I · S/N · T/F · J/P）+ 速配与配对名
 * 对标 MBTI 16 型结构，用于测评展示与同频匹配
 */

const FLIP = { E: 'I', I: 'E', S: 'N', N: 'S', T: 'F', F: 'T', J: 'P', P: 'J' };

const MEIQIU_TYPE_DEFS = {
  ISTJ: {
    id: 'bedrock',
    englishName: 'Bedrock',
    name: '压舱煤球',
    emoji: '⚓',
    tagline: '靠谱是出厂设置，关键时刻一定在',
    essence: '你像关系里的压舱石——不抢风头，但承诺会落地。你看问题偏理性，更喜欢把事说清楚、把安排做稳。',
    strengths: ['说到做到', '遇事能扛', '边界清楚'],
    blindSpot: '有时显得太冷静，对方可能误以为你不够在意。',
  },
  ISFJ: {
    id: 'cocoon',
    englishName: 'Cocoon',
    name: '绒窝煤球',
    emoji: '🫧',
    tagline: '把温暖收进小宇宙，日子过稳了才安心',
    essence: '你偏内收，但心里有团稳定的火。更擅长在小范围里经营质感，一顿好饭、一个可预见的周末，对你同样重要。',
    strengths: ['情绪照顾细腻', '生活节奏稳', '长期规划感强'],
    blindSpot: '太习惯自己消化，有时会让对方猜不到你需要什么。',
  },
  INFJ: {
    id: 'lumen',
    englishName: 'Lumen',
    name: '心灯煤球',
    emoji: '💡',
    tagline: '看得远，也照得暖，真心留给同路人',
    essence: '你内省却敏锐，能感知关系里那些没说出口的部分。你不爱表面热闹，但愿意为了认定的人长期投入。',
    strengths: ['洞察力强', '共情有深度', '关系有方向感'],
    blindSpot: '期待过高时，容易把沉默理解成不够在乎。',
  },
  INTJ: {
    id: 'compass',
    englishName: 'Compass',
    name: '罗盘煤球',
    emoji: '🧭',
    tagline: '理性是罗盘，真心留给值得的人',
    essence: '你需要空间，也需要被尊重。你不太吃情绪绑架，更欣赏坦诚、有边界、能自己负责的人。',
    strengths: ['独立思考', '原则感强', '不消耗型相处'],
    blindSpot: '边界拉太远时，对方可能觉得你难靠近。',
  },
  ISTP: {
    id: 'flint',
    englishName: 'Flint',
    name: '澄明煤球',
    emoji: '🌙',
    tagline: '少说多做，行动比承诺更有温度',
    essence: '你冷静务实，遇到问题先想怎么解决。你不需要太多仪式感，但会在关键时刻用具体行动证明你在乎。',
    strengths: ['冷静务实', '动手能力强', '不拖泥带水'],
    blindSpot: '表达偏少时，对方可能觉得缺少情绪回应。',
  },
  ISFP: {
    id: 'ember',
    englishName: 'Ember',
    name: '夜灯煤球',
    emoji: '🕯',
    tagline: '不张扬，但靠近你的人会感到被照亮',
    essence: '你安静却柔软，心动和归属在你这里并不矛盾。你不爱被推着走，但遇到真诚、节奏合适的人会慢慢交心。',
    strengths: ['共情力强', '相处有温度', '尊重彼此节奏'],
    blindSpot: '遇到忽冷忽热时容易反复确认，需要更多稳定回应。',
  },
  INFP: {
    id: 'dreamwalk',
    englishName: 'Dreamwalk',
    name: '梦行煤球',
    emoji: '🌸',
    tagline: '理想在心里走，脚步留给同频的人',
    essence: '你敏感也理想主义，看重精神同频和真实感。你可以很慢热，但一旦认定，会给出很纯粹的在意。',
    strengths: ['真诚细腻', '价值观清晰', '相处有灵魂感'],
    blindSpot: '现实节奏不一致时，容易感到落差或失望。',
  },
  INTP: {
    id: 'nebula',
    englishName: 'Nebula',
    name: '星云煤球',
    emoji: '🌌',
    tagline: '脑内宇宙很大，聊得来才愿分享地图',
    essence: '你喜欢琢磨、拆解、把逻辑理顺。你不需要时刻黏在一起，但欣赏能接住你奇思妙想、也不逼你表态的人。',
    strengths: ['思维开放', '讨论有深度', '尊重独立空间'],
    blindSpot: '太沉浸在思考里，对方可能觉得被晾在一边。',
  },
  ESTJ: {
    id: 'tide',
    englishName: 'Tide',
    name: '潮汐煤球',
    emoji: '🌊',
    tagline: '把日子推起来，也懂得为关系留位',
    essence: '你能量外放、做事有章法。你喜欢有安排、有推进感的生活，也愿意在关系里承担组织与兑现的角色。',
    strengths: ['推动力强', '目标感清晰', '愿意负责'],
    blindSpot: '节奏太快时，慢热型同频人可能跟不上。',
  },
  ESFJ: {
    id: 'nest',
    englishName: 'Nest',
    name: '营巢煤球',
    emoji: '🏠',
    tagline: '认真想走远的人，会把未来写进日常',
    essence: '你外向也顾家，愿意把关系放进生活规划里认真经营。你在意家庭、边界和未来感。',
    strengths: ['愿意投入关系', '家庭观念清晰', '社交里也有责任感'],
    blindSpot: '规划感强时，可能让对方感到被推着定节奏。',
  },
  ENFJ: {
    id: 'beacon',
    englishName: 'Beacon',
    name: '灯塔煤球',
    emoji: '🔦',
    tagline: '照亮别人，也盼有人懂你的方向',
    essence: '你善于连接、也愿意主动经营关系。你看得懂群体里的温度变化，也希望能被同样认真地回应。',
    strengths: ['共情表达强', '愿意主动破冰', '关系推动力足'],
    blindSpot: '付出过多时，可能忽略自己的边界和节奏。',
  },
  ENTJ: {
    id: 'forge',
    englishName: 'Forge',
    name: '锻心煤球',
    emoji: '🔥',
    tagline: '目标感拉满，也盼并肩同行的人',
    essence: '你直率、有主见，习惯把问题摊开讲、把路走出来。你欣赏同样能扛事、能沟通的同频伙伴。',
    strengths: ['决策果断', '沟通直接', '成长型思维'],
    blindSpot: '太强调效率时，对方可能觉得缺少柔软空间。',
  },
  ESTP: {
    id: 'spark',
    englishName: 'Spark',
    name: '闪燃煤球',
    emoji: '✨',
    tagline: '细节一点就亮，心动你会自己说',
    essence: '你对表达和感受都很敏感，聊得来、被回应、被惦记，会让你快速亮起来。你希望对方用具体的在意证明你在乎。',
    strengths: ['表达真诚', '共情回应快', '相处有火花'],
    blindSpot: '热情被冷落时，容易迅速下头或内耗。',
  },
  ESFP: {
    id: 'glow',
    englishName: 'Glow',
    name: '暖光煤球',
    emoji: '☀️',
    tagline: '把快乐分你一半，在场就是最好的礼物',
    essence: '你天生带热场能力，喜欢当下的互动和真实笑容。你不是要戏剧化浪漫，而是希望相处轻松、被看见。',
    strengths: ['氛围感强', '回应及时', '相处零压力'],
    blindSpot: '长期规划聊太少时，对方可能觉得缺少确定感。',
  },
  ENFP: {
    id: 'wander',
    englishName: 'Wander',
    name: '寻路煤球',
    emoji: '🎐',
    tagline: '自由要留着，但得有回头的方向',
    essence: '你需要探索半径，也讨厌被管太紧。你享受新鲜感和聊得来的伴，合适的人是同行，不是看守。',
    strengths: ['独立有主见', '适应变化', '相处不黏不冷'],
    blindSpot: '自由感优先时，对方可能觉得缺少确定感。',
  },
  ENTP: {
    id: 'blaze',
    englishName: 'Blaze',
    name: '焰游煤球',
    emoji: '💫',
    tagline: '点子像火花，聊透了才肯停',
    essence: '你思维跳脱、反应快，享受辩论、脑洞和新鲜体验。你需要智力上的同频，也需要关系里保留切换话题的自由。',
    strengths: ['话题多、反应快', '愿意主动破冰', '适应变化'],
    blindSpot: '争论上头时，对方可能误以为你在挑刺。',
  },
};

/** 灵魂互补（Dual）配对名 */
const DUAL_PAIR_NAMES = {
  'ENFP|ISTJ': '稳锚与星火',
  'ENTP|ISFJ': '绒窝与焰游',
  'ESTP|INFJ': '心灯与闪燃',
  'ESFP|INTJ': '罗盘与暖光',
  'ENFJ|ISTP': '澄明与灯塔',
  'ENTJ|ISFP': '夜灯与锻心',
  'ESFJ|INTP': '星云与营巢',
  'ESTJ|INFP': '梦行与潮汐',
};

/** 同魂 / 命定同频 补充 */
const SPECIAL_PAIR_NAMES = {
  'ENFP|INFP': '双梦同频',
  'ENTP|INTP': '双焰思辨',
  'ESFJ|ISFJ': '双巢守温',
  'ESTJ|ISTJ': '双锚并肩',
  'ENFJ|INFJ': '双灯远照',
  'ENTJ|INTJ': '双罗盘策',
  'ESFP|ESTP': '双光闪动',
  'ISFP|ISTP': '静夜双柔',
  'ENFJ|ESFJ': '双巢引路',
  'ENTJ|ESTJ': '双潮驱策',
};

/** 配对诗名用短称 */
const TYPE_NICK = {
  ISTJ: '稳锚', ISFJ: '绒窝', INFJ: '心灯', INTJ: '罗盘',
  ISTP: '澄刃', ISFP: '夜暖', INFP: '梦行', INTP: '星潮',
  ESTJ: '潮汐', ESFJ: '营巢', ENFJ: '灯塔', ENTJ: '锻火',
  ESTP: '闪燃', ESFP: '暖光', ENFP: '寻风', ENTP: '焰游',
};

const TEMPERAMENT = {
  ISTJ: 'SJ', ISFJ: 'SJ', ESTJ: 'SJ', ESFJ: 'SJ',
  ISTP: 'SP', ISFP: 'SP', ESTP: 'SP', ESFP: 'SP',
  INFJ: 'NF', INFP: 'NF', ENFJ: 'NF', ENFP: 'NF',
  INTJ: 'NT', INTP: 'NT', ENTJ: 'NT', ENTP: 'NT',
};

const CROSS_TEMPER_NAMES = null; // 使用唯一 nick 组合，避免跨气质重名

let FULL_PAIR_NAME_TABLE = null;

function resolvePairName(codeA, codeB) {
  const a = String(codeA || '').toUpperCase();
  const b = String(codeB || '').toUpperCase();
  if (!MEIQIU_TYPE_DEFS[a] || !MEIQIU_TYPE_DEFS[b]) return '—';
  if (a === b) return `同型·${MEIQIU_TYPE_DEFS[a].englishName}`;

  const key = pairKey(a, b);
  if (DUAL_PAIR_NAMES[key]) return DUAL_PAIR_NAMES[key];
  if (SPECIAL_PAIR_NAMES[key]) return SPECIAL_PAIR_NAMES[key];

  const [c1, c2] = key.split('|');
  const n1 = TYPE_NICK[c1];
  const n2 = TYPE_NICK[c2];

  if (flipCode(c1) === c2) return `${n1}与${n2}`;

  const same = sameLetterCount(c1, c2);
  if (same >= 3) return `${n1}${n2}邻频`;

  const t1 = TEMPERAMENT[c1];
  const t2 = TEMPERAMENT[c2];
  if (t1 === t2) {
    const groupLabel = { SJ: '稳阵', SP: '游侠', NF: '心光', NT: '星策' }[t1];
    return `${n1}${n2}${groupLabel}伴`;
  }

  const bonds = ['之约', '之盟', '相逢', '搭档', '同路', '并肩'];
  const bi = (c1.charCodeAt(0) + c1.charCodeAt(2) + c2.charCodeAt(1) + c2.charCodeAt(3)) % bonds.length;
  return `${n1}${bonds[bi]}${n2}`;
}

function getFullPairNameTable() {
  if (FULL_PAIR_NAME_TABLE) return FULL_PAIR_NAME_TABLE;
  FULL_PAIR_NAME_TABLE = {};
  const codes = Object.keys(MEIQIU_TYPE_DEFS);
  for (let i = 0; i < codes.length; i += 1) {
    for (let j = i; j < codes.length; j += 1) {
      const key = pairKey(codes[i], codes[j]);
      FULL_PAIR_NAME_TABLE[key] = resolvePairName(codes[i], codes[j]);
    }
  }
  return FULL_PAIR_NAME_TABLE;
}

function resolvePairTier(codeA, codeB) {
  const a = String(codeA || '').toUpperCase();
  const b = String(codeB || '').toUpperCase();
  if (a === b) {
    return {
      pairName: `同型·${MEIQIU_TYPE_DEFS[a].englishName}`,
      tier: 'mirror',
      tierLabel: '同魂共振',
      hint: '同一枚煤球的两种温度，灵魂频率天然对齐。',
      scoreBonus: 6,
    };
  }
  const key = pairKey(a, b);
  if (DUAL_PAIR_NAMES[key] || flipCode(a) === b) {
    return { tier: 'dual', tierLabel: '灵魂互补', hint: '像两颗互补的星，差异刚好补全彼此的空白。', scoreBonus: 8 };
  }
  if (SPECIAL_PAIR_NAMES[key]) {
    return { tier: 'golden', tierLabel: '命定同频', hint: '气质深度重叠，聊起心里话会格外顺滑。', scoreBonus: 5 };
  }
  const same = sameLetterCount(a, b);
  if (same >= 3) {
    return { tier: 'aligned', tierLabel: '能量同频', hint: '大部分频率一致，理解与靠近都不费力。', scoreBonus: 4 };
  }
  if (a[0] === b[0] && a[2] === b[2]) {
    return { tier: 'compatible', tierLabel: '情绪共鸣', hint: '能量与心绪同向，很容易感受到被懂。', scoreBonus: 3 };
  }
  if (TEMPERAMENT[a] === TEMPERAMENT[b]) {
    return { tier: 'kin', tierLabel: '气场相近', hint: '灵魂底色相仿，价值观的大方向心照不宣。', scoreBonus: 2 };
  }
  return { tier: 'explore', tierLabel: '慢热相遇', hint: '频率差异明显，把靠近方式和底线慢慢聊清楚。', scoreBonus: 0 };
}

function buildPairTableForType(code) {
  const c = String(code || '').toUpperCase();
  if (!MEIQIU_TYPE_DEFS[c]) return [];
  getFullPairNameTable();
  return Object.keys(MEIQIU_TYPE_DEFS).sort().map((other) => {
    const def = MEIQIU_TYPE_DEFS[other];
    const key = pairKey(c, other);
    const meta = resolvePairTier(c, other);
    return {
      code: other,
      id: def.id,
      name: def.name,
      englishName: def.englishName,
      emoji: def.emoji,
      isSelf: other === c,
      pairName: FULL_PAIR_NAME_TABLE[key] || resolvePairName(c, other),
      ...meta,
    };
  });
}

function buildFullPairMatrix() {
  getFullPairNameTable();
  const codes = Object.keys(MEIQIU_TYPE_DEFS).sort();
  return codes.map((rowCode) => ({
    code: rowCode,
    ...MEIQIU_TYPE_DEFS[rowCode],
    pairs: codes.map((colCode) => {
      const key = pairKey(rowCode, colCode);
      const meta = resolvePairTier(rowCode, colCode);
      return {
        code: colCode,
        pairName: FULL_PAIR_NAME_TABLE[key],
        ...meta,
      };
    }),
  }));
}

function avgDimScore(dimensions, keys) {
  const d = dimensions || {};
  const vals = keys.map((k) => d[k]).filter((v) => v != null && Number.isFinite(v));
  if (!vals.length) return 50;
  return vals.reduce((s, n) => s + n, 0) / vals.length;
}

function lean(diff) {
  return Math.max(6, Math.min(94, Math.round(50 + diff / 2.4)));
}

function computeMeiqiuAxes(dimensions) {
  const d = dimensions || {};
  const energyDiff = (d.socialEnergy ?? 50) * 0.55
    + (d.communicative ?? 50) * 0.25
    - (d.independent ?? 50) * 0.35;
  const worldDiff = avgDimScore(d, ['stable', 'pragmatic', 'traditional', 'conscientiousness'])
    - avgDimScore(d, ['adventurous', 'optimism', 'independent']);
  const heartDiff = avgDimScore(d, ['romantic', 'empathy', 'familyOriented'])
    - avgDimScore(d, ['pragmatic', 'valueIntegrity']);
  const paceDiff = avgDimScore(d, ['stable', 'conscientiousness', 'traditional'])
    - avgDimScore(d, ['adventurous', 'independent']);

  const energyPole = energyDiff >= 0 ? 'E' : 'I';
  const worldPole = worldDiff >= 0 ? 'S' : 'N';
  const heartPole = heartDiff >= 0 ? 'F' : 'T';
  const pacePole = paceDiff >= 0 ? 'J' : 'P';

  return {
    code: `${energyPole}${worldPole}${heartPole}${pacePole}`,
    energy: {
      pole: energyPole,
      lean: lean(energyDiff),
      left: { letter: 'I', label: '静', hint: '内收蓄力' },
      right: { letter: 'E', label: '燃', hint: '外向充电' },
    },
    world: {
      pole: worldPole,
      lean: lean(worldDiff),
      left: { letter: 'N', label: '探', hint: '新鲜可能' },
      right: { letter: 'S', label: '稳', hint: '当下踏实' },
    },
    heart: {
      pole: heartPole,
      lean: lean(heartDiff),
      left: { letter: 'T', label: '理', hint: '清醒边界' },
      right: { letter: 'F', label: '心', hint: '共情温感' },
    },
    pace: {
      pole: pacePole,
      lean: lean(paceDiff),
      left: { letter: 'P', label: '游', hint: '自由探索' },
      right: { letter: 'J', label: '定', hint: '稳态规划' },
    },
  };
}

function flipCode(code) {
  return String(code || '')
    .split('')
    .map((c) => FLIP[c] || c)
    .join('');
}

function sameLetterCount(a, b) {
  const ca = String(a || '');
  const cb = String(b || '');
  let n = 0;
  for (let i = 0; i < 4; i += 1) {
    if (ca[i] && ca[i] === cb[i]) n += 1;
  }
  return n;
}

function deriveMeiqiuType(dimensions) {
  const axes = computeMeiqiuAxes(dimensions);
  const lookupCode = axes.code;
  const def = MEIQIU_TYPE_DEFS[lookupCode] || MEIQIU_TYPE_DEFS.ISFJ;
  const axisLabels = [
    `${axes.energy.pole === 'E' ? '燃' : '静'}${axes.energy.pole}`,
    `${axes.world.pole === 'S' ? '稳' : '探'}${axes.world.pole}`,
    `${axes.heart.pole === 'F' ? '心' : '理'}${axes.heart.pole}`,
    `${axes.pace.pole === 'J' ? '定' : '游'}${axes.pace.pole}`,
  ].join(' · ');

  return {
    id: def.id,
    code: lookupCode,
    lookupCode,
    englishName: def.englishName,
    emoji: def.emoji,
    name: def.name,
    tagline: def.tagline,
    motto: def.tagline,
    essence: def.essence,
    strengths: def.strengths,
    blindSpot: def.blindSpot,
    axisLabels,
    axes,
    quickMatches: buildQuickMatches(lookupCode),
    pairTable: buildPairTableForType(lookupCode),
  };
}

function pairKey(codeA, codeB) {
  const a = String(codeA || '').toUpperCase();
  const b = String(codeB || '').toUpperCase();
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function buildQuickMatches(code) {
  const c = String(code || '').toUpperCase();
  if (!MEIQIU_TYPE_DEFS[c]) return [];

  const dual = flipCode(c);
  const mid = c.slice(1, 3);
  const candidates = new Map();

  const add = (targetCode, reason, weight) => {
    if (!MEIQIU_TYPE_DEFS[targetCode] || targetCode === c) return;
    const prev = candidates.get(targetCode);
    if (!prev || prev.weight < weight) {
      candidates.set(targetCode, { code: targetCode, reason, weight });
    }
  };

  add(dual, '灵魂互补 · 双生磁场', 100);
  for (const other of Object.keys(MEIQIU_TYPE_DEFS)) {
    if (other.slice(1, 3) === mid && other !== c) {
      add(other, '心绪同频 · 聊得来', 70);
    }
  }
  for (const other of Object.keys(MEIQIU_TYPE_DEFS)) {
    if (other[0] === c[0] && other[3] !== c[3] && other !== c) {
      add(other, '能量同向 · 节奏互补', 60);
    }
  }
  for (const other of Object.keys(MEIQIU_TYPE_DEFS)) {
    if (sameLetterCount(c, other) === 3 && other !== c) {
      add(other, '能量相近 · 靠近很顺', 55);
    }
  }

  return [...candidates.values()]
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 5)
    .map(({ code: targetCode, reason }) => {
      const def = MEIQIU_TYPE_DEFS[targetCode];
      return {
        code: targetCode,
        id: def.id,
        name: def.name,
        englishName: def.englishName,
        emoji: def.emoji,
        reason,
      };
    });
}

function getMeiqiuPairDynamic(typeA, typeB) {
  const codeA = String(typeA?.lookupCode || typeA?.code || '').toUpperCase();
  const codeB = String(typeB?.lookupCode || typeB?.code || '').toUpperCase();
  if (!codeA || !codeB) return null;

  getFullPairNameTable();
  const key = pairKey(codeA, codeB);
  const meta = resolvePairTier(codeA, codeB);
  return {
    pairName: FULL_PAIR_NAME_TABLE[key] || resolvePairName(codeA, codeB),
    ...meta,
  };
}

function getTypeByCode(code) {
  const c = String(code || '').toUpperCase();
  const def = MEIQIU_TYPE_DEFS[c];
  if (!def) return null;
  return { code: c, ...def };
}

function getAllTypeDefs() {
  return Object.entries(MEIQIU_TYPE_DEFS).map(([code, def]) => ({ code, ...def }));
}

/** 旧八型 id → 新 id（兼容历史数据 CSS / 存储） */
const LEGACY_ID_MAP = {
  anchor: 'bedrock',
  'warm-lamp': 'ember',
  clear: 'flint',
  wave: 'tide',
  roam: 'wander',
};

function resolveTypeId(id) {
  return LEGACY_ID_MAP[id] || id;
}

module.exports = {
  MEIQIU_TYPE_DEFS,
  computeMeiqiuAxes,
  deriveMeiqiuType,
  buildQuickMatches,
  buildPairTableForType,
  buildFullPairMatrix,
  getFullPairNameTable,
  getMeiqiuPairDynamic,
  resolvePairName,
  getTypeByCode,
  getAllTypeDefs,
  flipCode,
  pairKey,
  resolveTypeId,
  LEGACY_ID_MAP,
};
