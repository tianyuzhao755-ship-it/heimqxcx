/**
 * 煤球聊天 — 可点选的开场/引导话术（偏软性认知，便于 AI 了解用户、提升匹配）
 */
const PROMPT_POOL = [
  { tag: "今日状态", text: "今天整体心情还行，就是有点累，想聊聊最近在想什么" },
  { tag: "今日状态", text: "这周过得挺平淡的，没什么大事，但心里有点空落落的" },
  { tag: "今日状态", text: "最近状态不错，想认识几个聊得来、节奏合拍的人" },
  { tag: "生活节奏", text: "我工作日比较忙，周末更喜欢慢下来，不太爱赶场子" },
  { tag: "生活节奏", text: "我是夜猫子型，晚上反而更有精神，白天比较佛系" },
  { tag: "生活节奏", text: "平时喜欢独处充电，但偶尔也需要有人一起出去走走" },
  { tag: "社交风格", text: "第一次见面我会偏慢热，熟悉之后话会多很多" },
  { tag: "社交风格", text: "我不太擅长尬聊，更喜欢有具体话题再深聊" },
  { tag: "社交风格", text: "线上聊得舒服才会想见面，不太喜欢一上来就约" },
  { tag: "情感期待", text: "我更想要认真稳定的关系，不想玩暧昧或快餐式约会" },
  { tag: "情感期待", text: "现阶段想先交朋友自然发展，不急着定关系" },
  { tag: "情感期待", text: "希望对方也愿意慢慢了解，而不是急着给关系下定义" },
  { tag: "看重什么", text: "我比较看重情绪稳定和愿意沟通，颜值是加分不是全部" },
  { tag: "看重什么", text: "同城、生活节奏接近对我很重要，异地恋我可能接受不了" },
  { tag: "看重什么", text: "我希望对方有自己的热爱，也尊重彼此的个人空间" },
  { tag: "相处方式", text: "有分歧时我希望好好说，而不是冷暴力或翻旧账" },
  { tag: "相处方式", text: "我需要一点安全感，但也希望彼此都保留独立的生活" },
  { tag: "相处方式", text: "我比较吃「被认真倾听」这一套，敷衍我会很快感觉到" },
  { tag: "兴趣生活", text: "周末喜欢咖啡、散步、看电影，也想找同频的人一起探店" },
  { tag: "兴趣生活", text: "我爱好不算多，但愿意尝试对方喜欢的事，一起创造回忆" },
  { tag: "兴趣生活", text: "运动、户外、桌游我都可以，更在意一起玩得开不开心" },
  { tag: "自我认知", text: "朋友说我靠谱但有点闷，其实我只是不太会主动表达" },
  { tag: "自我认知", text: "我觉得自己算慢热型，熟了之后会比较黏、也比较真诚" },
  { tag: "自我认知", text: "我不太会包装自己，想聊聊真实的我是什么样的人" },
  { tag: "理想对象", text: "理想型不是固定模板，更看相处舒不舒服、价值观合不合" },
  { tag: "理想对象", text: "希望对方情绪成熟一点，能一起规划也能一起摆烂" },
  { tag: "理想对象", text: "我喜欢有幽默感的人，生活已经够累了，想轻松一点" },
  { tag: "底线边界", text: "欺骗和冷暴力是我的底线，其他很多都可以沟通" },
  { tag: "底线边界", text: "我不太能接受长期不回消息，哪怕忙也说一声就好" },
  { tag: "开放聊聊", text: "你问我三个问题吧，我想认真回答，帮你更了解我" },
  { tag: "开放聊聊", text: "我想说说最近在感情/社交上最纠结的一件事" },
  { tag: "开放聊聊", text: "如果只能推荐一种适合我的活动，你会建议哪种？为什么？" }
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

function pickRandomPrompts(count, excludeTexts) {
  const n = Math.max(1, Math.min(count || VISIBLE_COUNT, PROMPT_POOL.length));
  const exclude = new Set((excludeTexts || []).map((t) => String(t || "").trim()));
  const candidates = PROMPT_POOL.filter((p) => !exclude.has(p.text));
  const pool = candidates.length >= n ? candidates : PROMPT_POOL.slice();
  return shuffle(pool).slice(0, n).map((p, i) => ({
    id: `${p.tag}-${i}-${Date.now()}`,
    tag: p.tag,
    text: p.text
  }));
}

module.exports = {
  PROMPT_POOL,
  VISIBLE_COUNT,
  pickRandomPrompts
};
