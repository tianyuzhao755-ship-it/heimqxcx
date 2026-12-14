/**
 * 测评题 → 煤球表情 / 姿态 / 道具 / 文案
 * 表情全部取自《嘿！煤球动效表情图鉴》：
 * 探头 / 打招呼 / 心动 / 匹配成功 / 偷偷看 / 思考中 / 加载中 / 害羞 / 庆祝 /
 * 难过 / 打盹 / 送礼物 / 消息提醒 / 完成 / 空状态 / 页面切换 / 跳跃 / 探出 / 无奈 / 再见
 *
 * 图鉴已按 4 行 × 5 列拼成雪碧图 assets/coal-expressions.png，
 * 通过 spriteStyle() 将图片定位到裁切窗口内。
 */

const COLS = 5;
const ROWS = 4;

/** 图鉴顺序（行优先） */
const SPRITE_INDEX = {
  peek: 0,
  hello: 1,
  heart: 2,
  matched: 3,
  peeking: 4,
  thinking: 5,
  loading: 6,
  shy: 7,
  celebrate: 8,
  sad: 9,
  doze: 10,
  gift: 11,
  notice: 12,
  done: 13,
  empty: 14,
  switch: 15,
  jump: 16,
  popout: 17,
  helpless: 18,
  bye: 19
};

/** 表情名 → 图鉴中文名，方便对照素材 */
const SPRITE_LABEL = {
  peek: "探头",
  hello: "打招呼",
  heart: "心动",
  matched: "匹配成功",
  peeking: "偷偷看",
  thinking: "思考中",
  loading: "加载中",
  shy: "害羞",
  celebrate: "庆祝",
  sad: "难过",
  doze: "打盹",
  gift: "送礼物",
  notice: "消息提醒",
  done: "完成",
  empty: "空状态",
  switch: "页面切换",
  jump: "跳跃",
  popout: "探出",
  helpless: "无奈",
  bye: "再见"
};

const MOODS = {
  listen: {
    id: "listen",
    expr: "peek",
    anim: "pose-listen",
    prop: "ear",
    caption: "我在听…",
    aura: "aura-warm"
  },
  party: {
    id: "party",
    expr: "celebrate",
    anim: "pose-party",
    prop: "confetti",
    caption: "热闹一点也好！",
    aura: "aura-spark"
  },
  plan: {
    id: "plan",
    expr: "thinking",
    anim: "pose-plan",
    prop: "list",
    caption: "先排个序～",
    aura: "aura-steady"
  },
  comfort: {
    id: "comfort",
    expr: "heart",
    anim: "pose-comfort",
    prop: "heart",
    caption: "给你揉揉心",
    aura: "aura-warm"
  },
  talk: {
    id: "talk",
    expr: "hello",
    anim: "pose-talk",
    prop: "bubble",
    caption: "把话说开吧",
    aura: "aura-warm"
  },
  calm: {
    id: "calm",
    expr: "doze",
    anim: "pose-calm",
    prop: "wave",
    caption: "慢慢来就好",
    aura: "aura-cool"
  },
  worry: {
    id: "worry",
    expr: "sad",
    anim: "pose-worry",
    prop: "dot",
    caption: "别太苛责自己",
    aura: "aura-soft"
  },
  alone: {
    id: "alone",
    expr: "peeking",
    anim: "pose-alone",
    prop: "moon",
    caption: "给我一点独处",
    aura: "aura-cool"
  },
  help: {
    id: "help",
    expr: "notice",
    anim: "pose-help",
    prop: "hand",
    caption: "需要帮忙吗？",
    aura: "aura-warm"
  },
  curious: {
    id: "curious",
    expr: "thinking",
    anim: "pose-curious",
    prop: "spark",
    caption: "试试看？",
    aura: "aura-spark"
  },
  trust: {
    id: "trust",
    expr: "heart",
    anim: "pose-trust",
    prop: "heart",
    caption: "相信一点点",
    aura: "aura-warm"
  },
  save: {
    id: "save",
    expr: "gift",
    anim: "pose-save",
    prop: "coin",
    caption: "先稳稳存着",
    aura: "aura-steady"
  },
  spend: {
    id: "spend",
    expr: "celebrate",
    anim: "pose-spend",
    prop: "spark",
    caption: "偶尔也要犒劳",
    aura: "aura-spark"
  },
  career: {
    id: "career",
    expr: "jump",
    anim: "pose-rise",
    prop: "arrow",
    caption: "往上冲一冲",
    aura: "aura-steady"
  },
  family: {
    id: "family",
    expr: "heart",
    anim: "pose-comfort",
    prop: "home",
    caption: "家的温度",
    aura: "aura-warm"
  },
  chill: {
    id: "chill",
    expr: "doze",
    anim: "pose-chill",
    prop: "zzz",
    caption: "开心最重要",
    aura: "aura-cool"
  },
  boundary: {
    id: "boundary",
    expr: "helpless",
    anim: "pose-firm",
    prop: "shield",
    caption: "底线要守住",
    aura: "aura-firm"
  },
  wait: {
    id: "wait",
    expr: "peeking",
    anim: "pose-wait",
    prop: "dot",
    caption: "我先等等看",
    aura: "aura-soft"
  },
  shy: {
    id: "shy",
    expr: "shy",
    anim: "pose-calm",
    prop: "heart",
    caption: "有点不好意思",
    aura: "aura-soft"
  },
  default: {
    id: "default",
    expr: "popout",
    anim: "pose-idle",
    prop: "spark",
    caption: "跟着感觉走",
    aura: "aura-warm"
  }
};

// 按题号映射，展示顺序调整也不会改变题目的表情。
const QUESTION_MOOD = {
  q01: "listen", q02: "party", q03: "plan", q04: "comfort",
  q05: "talk", q06: "calm", q07: "plan", q08: "alone",
  q09: "worry", q10: "help", q11: "plan", q12: "curious",
  q13: "wait", q14: "calm", q15: "talk", q16: "trust",
  q17: "boundary", q18: "career", q19: "save", q20: "career",
  q21: "plan", q22: "spend", q23: "curious", q24: "career",
  q25: "career", q26: "plan", q27: "calm", q28: "chill",
  q29: "save", q30: "help", q31: "plan", q32: "spend",
  q33: "family", q34: "calm", q35: "help", q36: "career",
  q37: "spend", q38: "plan", q39: "talk", q40: "family",
  q41: "plan", q42: "family", q43: "party", q44: "help",
  q45: "save", q46: "save", q47: "plan", q48: "boundary",
  q49: "family", q50: "help", q51: "talk", q52: "curious",
  q53: "worry", q54: "plan", q55: "worry", q56: "boundary",
  q57: "alone", q58: "boundary", q59: "worry", q60: "plan",
  q61: "talk", q62: "boundary", q63: "chill", q64: "plan",
  q65: "career", q66: "save"
};

const DIMENSION_MOOD = {
  anxiousAttachment: "listen",
  extraversion: "party",
  conscientiousness: "plan",
  agreeableness: "comfort",
  activeCommunication: "talk",
  emotionalStability: "calm",
  openness: "curious",
  secureAttachment: "trust",
  savings: "save",
  spending: "spend",
  careerPriority: "career",
  wealthAchievement: "career",
  selfImprovement: "curious",
  riskLow: "save",
  remoteAcceptance: "curious",
  lifePriority: "chill",
  familyHelp: "family",
  familyPriority: "family",
  stabilityAchievement: "calm",
  interpersonalGiving: "help"
};

const TEXT_RULES = [
  [/压力|倾诉|胡思乱想|自责/, "listen"],
  [/难过|安抚|情绪|心疼/, "comfort"],
  [/聚会|热闹|朋友一起/, "party"],
  [/独处|恢复精力/, "alone"],
  [/规划|条理|答应|食言/, "plan"],
  [/分歧|说开|闹别扭/, "talk"],
  [/等对方|先等/, "wait"],
  [/新鲜|尝试|适应新|舒适区/, "curious"],
  [/信任|值得信任/, "trust"],
  [/存起来|存款|存银行|固定存/, "save"],
  [/超前消费|及时行乐|花在自己|享受/, "spend"],
  [/事业|自我价值|赚更多|创业/, "career"],
  [/家人|亲戚|家庭/, "family"],
  [/安稳|稳定|不用那么拼/, "chill"],
  [/底线|不能接受|绝不|边界/, "boundary"],
  [/帮朋友|帮忙|困难/, "help"]
];

const MODULE_FALLBACK = {
  personality: "default",
  values: "plan",
  family: "family",
  habit: "chill",
  habits: "chill",
  boundary: "boundary",
  bottomline: "boundary"
};

function resolveMoodId(question) {
  const q = question || {};
  if (Object.prototype.hasOwnProperty.call(QUESTION_MOOD, q.id)) return QUESTION_MOOD[q.id];
  const text = String(q.text || "");
  for (let i = 0; i < TEXT_RULES.length; i += 1) {
    if (TEXT_RULES[i][0].test(text)) return TEXT_RULES[i][1];
  }

  const dim = String(q.dimension || "");
  if (dim && DIMENSION_MOOD[dim]) {
    if (q.reversed) {
      if (dim === "extraversion") return "alone";
      if (dim === "emotionalStability") return "worry";
      if (dim === "activeCommunication") return "wait";
      if (dim === "savings") return "spend";
      if (dim === "riskLow") return "curious";
    }
    return DIMENSION_MOOD[dim];
  }

  const mod = String(q.module || "").toLowerCase();
  if (MODULE_FALLBACK[mod]) return MODULE_FALLBACK[mod];
  if (/家庭|代际/.test(text)) return "family";
  if (/钱|存|花|工资/.test(text)) return "save";
  return "default";
}

function packMood(base) {
  const b = base || MOODS.default;
  return {
    id: b.id,
    expr: b.expr,
    exprLabel: SPRITE_LABEL[b.expr] || "",
    anim: b.anim,
    prop: b.prop,
    caption: b.caption,
    aura: b.aura
  };
}

/**
 * 雪碧图定位：单格占整张图的 1/5 宽、1/4 高。
 * 返回可直接绑到 style 的字符串。
 */
function spriteStyle(mood) {
  const expr = (mood && mood.expr) || "popout";
  const idx = SPRITE_INDEX[expr] != null ? SPRITE_INDEX[expr] : SPRITE_INDEX.popout;
  const col = idx % COLS;
  const row = Math.floor(idx / COLS);
  return "width:" + COLS * 100 + "%;height:" + ROWS * 100 +
    "%;left:" + -col * 100 + "%;top:" + -row * 100 + "%;";
}

function moodForQuestion(question) {
  const id = resolveMoodId(question);
  const mood = packMood(MOODS[id] || MOODS.default);
  if (question && question.module === "bottomline") mood.caption = "想想你在意的是什么";
  return mood;
}

function idleMood() {
  return { ...packMood(MOODS.talk), caption: "准备好认识自己了吗？" };
}

function loadingMood() {
  return submittingMood("正在准备题目…");
}

function submittingMood(caption) {
  return {
    ...packMood(MOODS.plan, null),
    expr: "loading",
    exprLabel: SPRITE_LABEL.loading,
    anim: "pose-spin",
    caption: caption || "正在画你的煤球像…"
  };
}

/** 结果页：按结果标题挑一个庆祝表情 */
function resultMood(assessment) {
  const text = String(
    (assessment && assessment.meiqiuType && assessment.meiqiuType.name) || ""
  );
  if (/稳|守|慢|安/.test(text)) return packMood(MOODS.calm, null);
  if (/独|静|思/.test(text)) return packMood(MOODS.alone, null);
  if (/暖|伴|家|照/.test(text)) return packMood(MOODS.family, null);
  if (/闯|冲|燃|勇/.test(text)) return packMood(MOODS.party, null);
  if (/害羞|腼腆|内敛/.test(text)) return packMood(MOODS.shy, null);
  return {
    ...packMood(MOODS.trust, null),
    expr: "matched",
    exprLabel: SPRITE_LABEL.matched,
    anim: "pose-party",
    prop: "confetti",
    caption: "这就是你的煤球像"
  };
}

module.exports = {
  MOODS,
  SPRITE_INDEX,
  SPRITE_LABEL,
  spriteStyle,
  moodForQuestion,
  idleMood,
  loadingMood,
  submittingMood,
  resultMood
};
