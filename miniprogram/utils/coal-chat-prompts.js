/**
 * 煤球聊天 — 可点选引导话术
 * 维度与后台会员「煤球」页签一致：性格·生活 / 择偶偏好 / 社交节奏 / 近期主题
 * 形式多样（陈述、近况素描、偏好、半截念头、场景、边界…），不固定句式
 */

const DIM_LABELS = {
  personality: "性格·生活",
  partner: "择偶偏好",
  social: "社交节奏",
  mood: "近期主题",
};

/** 各维多形式话术池（同一维内句式刻意错开） */
const PROMPT_POOL = [
  // —— 性格·生活 ——
  { dim: "personality", form: "scene", text: "工作日我基本是赶节奏，周末才像自己活着" },
  { dim: "personality", form: "habit", text: "我作息挺规律，早睡早起，周末也很少熬夜刷手机" },
  { dim: "personality", form: "half", text: "朋友说我靠谱但有点闷，其实我只是不太会主动表达…" },
  { dim: "personality", form: "pref", text: "我节奏偏慢，不喜欢被催着做决定" },
  { dim: "personality", form: "charge", text: "平时喜欢独处充电，但偶尔也需要有人一起出去走走" },
  { dim: "personality", form: "interest", text: "周末多半咖啡、散步、看电影，也想找同频的人一起探店" },
  { dim: "personality", form: "self", text: "我觉得自己算慢热型，熟了之后会比较黏、也比较真诚" },
  { dim: "personality", form: "open", text: "我想聊聊真实的我是什么样的人，不太会包装自己" },
  { dim: "personality", form: "travel", text: "旅行对我挺重要，想找能一起规划也能随机应变的人" },
  { dim: "personality", form: "home", text: "我喜欢在家做饭追剧，偶尔也想被拉出去见见世面" },
  { dim: "personality", form: "night", text: "我是夜猫子型，晚上反而更有精神，白天比较佛系" },
  { dim: "personality", form: "grow", text: "我知道自己不完美，但愿意为关系学习和调整" },

  // —— 择偶偏好 ——
  { dim: "partner", form: "pref", text: "理想型不是固定模板，更看相处舒不舒服、价值观合不合" },
  { dim: "partner", form: "boundary", text: "欺骗和冷暴力是我的底线，其他很多都可以沟通" },
  { dim: "partner", form: "value", text: "我比较看重情绪稳定和愿意沟通，颜值是加分不是全部" },
  { dim: "partner", form: "pace", text: "现阶段想先交朋友自然发展，不急着定关系" },
  { dim: "partner", form: "scene", text: "希望对方情绪成熟一点，能一起规划也能一起摆烂" },
  { dim: "partner", form: "half", text: "如果合适我愿意投入；不合适也不会硬耗着" },
  { dim: "partner", form: "must", text: "同城、生活节奏接近对我很重要" },
  { dim: "partner", form: "humor", text: "我喜欢有幽默感的人，生活已经够累了，想轻松一点" },
  { dim: "partner", form: "space", text: "希望对方有自己的热爱，也尊重彼此的个人空间" },
  { dim: "partner", form: "honest", text: "对我来说，诚实体贴比浪漫仪式感更重要" },
  { dim: "partner", form: "grow", text: "我想找一个能一起成长的人，而不是只负责被陪伴" },
  { dim: "partner", form: "reply", text: "我比较吃「被认真倾听」这一套，敷衍我会很快感觉到" },

  // —— 社交节奏 ——
  { dim: "social", form: "pace", text: "第一次见面我会偏慢热，熟悉之后话会多很多" },
  { dim: "social", form: "pref", text: "群聊里我话不多，一对一深聊会舒服很多" },
  { dim: "social", form: "online", text: "线上聊得舒服才会想见面，不太喜欢一上来就约" },
  { dim: "social", form: "half", text: "我不太擅长尬聊，更喜欢有具体话题再深聊" },
  { dim: "social", form: "direct", text: "我比较直接，不喜欢拐弯抹角，但也怕太直伤人" },
  { dim: "social", form: "boundary", text: "我不太能接受长期不回消息，哪怕忙也说一声就好" },
  { dim: "social", form: "conflict", text: "有分歧时我希望好好说，而不是冷暴力或翻旧账" },
  { dim: "social", form: "space", text: "我需要一点安全感，但也希望彼此都保留独立的生活" },
  { dim: "social", form: "invite", text: "运动、户外、桌游我都可以，更在意一起玩得开不开心" },
  { dim: "social", form: "repair", text: "吵架后我希望能复盘一下，而不是假装没发生过" },

  // —— 近期主题 ——
  { dim: "mood", form: "sketch", text: "今天整体心情还行，就是有点累，想聊聊最近在想什么" },
  { dim: "mood", form: "sketch", text: "这周过得挺平淡的，没什么大事，但心里有点空落落的" },
  { dim: "mood", form: "up", text: "最近状态不错，想认识几个聊得来、节奏合拍的人" },
  { dim: "mood", form: "share", text: "今天有点小开心，想跟懂我的人分享一下近况" },
  { dim: "mood", form: "pressure", text: "最近压力有点大，不太想硬撑，想找人轻轻松松聊聊天" },
  { dim: "mood", form: "half", text: "我想说说最近在感情或社交上最纠结的一件事" },
  { dim: "mood", form: "open", text: "你随便问我两三件近况吧，我想认真答，帮你更了解我" },
  { dim: "mood", form: "phase", text: "感觉自己正处在一个想变、又还没想清楚的阶段" },
  { dim: "mood", form: "calm", text: "最近其实挺平静的，反而想找个人认真聊聊「想遇见什么样的人」" },
  { dim: "mood", form: "sensitive", text: "我有时候想太多，希望对方能接住我的敏感，而不是嫌烦" },
];

const VISIBLE_COUNT = 4;

function shuffle(list) {
  const arr = list.slice();
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function normalizeGaps(tagGaps) {
  if (!tagGaps || typeof tagGaps !== "object") return null;
  const priority = Array.isArray(tagGaps.priority) ? tagGaps.priority.filter(Boolean) : [];
  const missing = Array.isArray(tagGaps.missing) ? tagGaps.missing : [];
  const thin = Array.isArray(tagGaps.thin) ? tagGaps.thin : [];
  if (!priority.length && !missing.length && !thin.length) return null;
  return {
    priority: priority.length ? priority : [...missing, ...thin],
    missing,
    thin,
  };
}

/**
 * 按标签缺口优先抽题；同一批尽量覆盖不同维度、不同形式
 */
function pickRandomPrompts(count, excludeTexts, tagGaps) {
  const n = Math.max(1, Math.min(count || VISIBLE_COUNT, PROMPT_POOL.length));
  const exclude = new Set((excludeTexts || []).map((t) => String(t || "").trim()).filter(Boolean));
  const gaps = normalizeGaps(tagGaps);

  let candidates = PROMPT_POOL.filter((p) => !exclude.has(p.text));
  if (candidates.length < n) candidates = PROMPT_POOL.slice();

  const byDim = {};
  candidates.forEach((p) => {
    if (!byDim[p.dim]) byDim[p.dim] = [];
    byDim[p.dim].push(p);
  });

  const dimOrder = gaps
    ? [
        ...gaps.priority,
        ...Object.keys(DIM_LABELS).filter((id) => !gaps.priority.includes(id)),
      ]
    : shuffle(Object.keys(DIM_LABELS));

  const picked = [];
  const usedForms = new Set();
  const usedDims = new Set();

  // 先尽量每维一条、形式不重复
  for (const dim of dimOrder) {
    if (picked.length >= n) break;
    const pool = shuffle(byDim[dim] || []);
    const hit = pool.find((p) => !usedForms.has(`${dim}:${p.form}`)) || pool[0];
    if (!hit) continue;
    picked.push(hit);
    usedDims.add(dim);
    usedForms.add(`${dim}:${hit.form}`);
  }

  // 不足则从剩余池补，仍尽量避开同维同形式
  if (picked.length < n) {
    const pickedTexts = new Set(picked.map((p) => p.text));
    const rest = shuffle(candidates.filter((p) => !pickedTexts.has(p.text)));
    for (const p of rest) {
      if (picked.length >= n) break;
      const formKey = `${p.dim}:${p.form}`;
      if (usedForms.has(formKey) && usedDims.has(p.dim)) continue;
      picked.push(p);
      usedForms.add(formKey);
      usedDims.add(p.dim);
    }
  }

  while (picked.length < n) {
    const rest = shuffle(candidates.filter((p) => !picked.some((x) => x.text === p.text)));
    if (!rest.length) break;
    picked.push(rest[0]);
  }

  return shuffle(picked)
    .slice(0, n)
    .map((p, i) => ({
      id: `${p.dim}-${p.form}-${i}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      dim: p.dim,
      tag: DIM_LABELS[p.dim] || p.dim,
      form: p.form,
      text: p.text,
    }));
}

module.exports = {
  PROMPT_POOL,
  VISIBLE_COUNT,
  DIM_LABELS,
  pickRandomPrompts,
};
