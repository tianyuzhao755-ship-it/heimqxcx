/**
 * 测评题 → 煤球姿态 / 道具 / 文案
 * 依据题干关键词 + dimension / module，用 CSS 动作模拟题意姿态。
 */

const MOODS = {
  listen: {
    id: "listen",
    anim: "pose-listen",
    prop: "ear",
    caption: "我在听…",
    aura: "aura-warm"
  },
  party: {
    id: "party",
    anim: "pose-party",
    prop: "confetti",
    caption: "热闹一点也好！",
    aura: "aura-spark"
  },
  plan: {
    id: "plan",
    anim: "pose-plan",
    prop: "list",
    caption: "先排个序～",
    aura: "aura-steady"
  },
  comfort: {
    id: "comfort",
    anim: "pose-comfort",
    prop: "heart",
    caption: "给你揉揉心",
    aura: "aura-warm"
  },
  talk: {
    id: "talk",
    anim: "pose-talk",
    prop: "bubble",
    caption: "把话说开吧",
    aura: "aura-warm"
  },
  calm: {
    id: "calm",
    anim: "pose-calm",
    prop: "wave",
    caption: "慢慢来就好",
    aura: "aura-cool"
  },
  worry: {
    id: "worry",
    anim: "pose-worry",
    prop: "dot",
    caption: "别太苛责自己",
    aura: "aura-soft"
  },
  alone: {
    id: "alone",
    anim: "pose-alone",
    prop: "moon",
    caption: "给我一点独处",
    aura: "aura-cool"
  },
  help: {
    id: "help",
    anim: "pose-help",
    prop: "hand",
    caption: "需要帮忙吗？",
    aura: "aura-warm"
  },
  curious: {
    id: "curious",
    anim: "pose-curious",
    prop: "spark",
    caption: "试试看？",
    aura: "aura-spark"
  },
  trust: {
    id: "trust",
    anim: "pose-trust",
    prop: "heart",
    caption: "相信一点点",
    aura: "aura-warm"
  },
  save: {
    id: "save",
    anim: "pose-save",
    prop: "coin",
    caption: "先稳稳存着",
    aura: "aura-steady"
  },
  spend: {
    id: "spend",
    anim: "pose-spend",
    prop: "spark",
    caption: "偶尔也要犒劳",
    aura: "aura-spark"
  },
  career: {
    id: "career",
    anim: "pose-rise",
    prop: "arrow",
    caption: "往上冲一冲",
    aura: "aura-steady"
  },
  family: {
    id: "family",
    anim: "pose-comfort",
    prop: "home",
    caption: "家的温度",
    aura: "aura-warm"
  },
  chill: {
    id: "chill",
    anim: "pose-chill",
    prop: "wave",
    caption: "开心最重要",
    aura: "aura-cool"
  },
  boundary: {
    id: "boundary",
    anim: "pose-firm",
    prop: "shield",
    caption: "底线要守住",
    aura: "aura-firm"
  },
  wait: {
    id: "wait",
    anim: "pose-wait",
    prop: "dot",
    caption: "我先等等看",
    aura: "aura-soft"
  },
  default: {
    id: "default",
    anim: "pose-idle",
    prop: "spark",
    caption: "跟着感觉走",
    aura: "aura-warm"
  }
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

function packMood(base, question) {
  return {
    id: base.id,
    anim: base.anim,
    prop: base.prop,
    caption: base.caption,
    aura: base.aura,
    flip: !!(question && String(question.id || "").charCodeAt(1) % 2 === 0)
  };
}

function moodForQuestion(question) {
  const id = resolveMoodId(question);
  return packMood(MOODS[id] || MOODS.default, question);
}

function idleMood() {
  return packMood(MOODS.default, null);
}

function loadingMood() {
  return packMood(MOODS.curious, null);
}

function submittingMood() {
  return {
    ...packMood(MOODS.plan, null),
    anim: "pose-spin",
    caption: "正在画你的煤球像…"
  };
}

module.exports = {
  MOODS,
  moodForQuestion,
  idleMood,
  loadingMood,
  submittingMood
};
