/**
 * 小煤球 AI 人设与会员上下文（聊天 / 摘要共用）
 * 引导维度与后台会员管理「煤球」页签标签库一致
 */

const tagDims = require("./coal-tag-dimensions");

const MAX_HISTORY_TURNS = 10;
const MAX_USER_MSG_CHARS = 200;
const MAX_ASSISTANT_MSG_CHARS = 180;

const GUIDE_FORM_HINTS = [
  "轻问一句（口语好奇，非问卷）",
  "陈述式邀约（「要是愿意的话…」「我有点好奇…」）",
  "共鸣后留半句空间，不硬问",
  "顺着用户刚说的细节自然滑到缺口",
  "用自己的感受抛砖（「我听着像是…」）再轻轻延展",
];

function clipText(s, max, preferTail) {
  const t = String(s || "").trim();
  if (!t) return "";
  if (t.length <= max) return t;
  // 助理回复常「共鸣在前、引导在后」，截断时优先保留尾部
  if (preferTail) return "…" + t.slice(-(max - 1));
  return t.slice(0, max) + "…";
}

function joinList(arr, max = 8) {
  if (!Array.isArray(arr)) return "";
  return arr
    .map((x) => String(x || "").trim())
    .filter(Boolean)
    .slice(0, max)
    .join("、");
}

/** 资料里的择偶/性格写入 meta，避免只认聊天提取标签而误判「择偶偏好空」 */
function seedMetaFromMemberProfile(member) {
  const meta = Object.assign({}, (member && member.meta) || {});
  const m = (member && member.match) || {};
  const pp = m.partnerPrefs || {};
  const values = (member && member.values) || {};

  const partnerSeed = [];
  const pushTags = (list) => {
    (Array.isArray(list) ? list : []).forEach((t) => {
      const s = String(t || "").trim();
      if (s) partnerSeed.push(s);
    });
  };
  pushTags(pp.personalityPrefs || m.partnerPersonalityPrefs);
  pushTags(pp.niceToHave);
  pushTags(pp.mustHave);
  pushTags(pp.appearanceTypePrefs);
  if (m.idealPartner || pp.idealPartner) {
    partnerSeed.push(String(m.idealPartner || pp.idealPartner).trim().slice(0, 24));
  }
  if (m.seekingType) partnerSeed.push(String(m.seekingType).trim());
  if (pp.ageMin != null || pp.ageMax != null || pp.ageRange || m.ageRange) {
    partnerSeed.push("年龄偏好已设");
  }
  if (pp.heightMin != null || pp.heightMax != null) partnerSeed.push("身高偏好已设");
  if (pp.educationMin || m.partnerEducationMin) partnerSeed.push("学历偏好已设");
  if (pp.cityPreference || m.partnerCityPref) partnerSeed.push("地域偏好已设");
  if (pp.acceptMarital || m.acceptMaritalHistory) partnerSeed.push("婚况接受度已设");

  const prevPartner = Array.isArray(meta.coalPartnerHints) ? meta.coalPartnerHints : [];
  meta.coalPartnerHints = []
    .concat(prevPartner, partnerSeed)
    .map((x) => String(x || "").trim())
    .filter(Boolean)
    .filter((x, i, arr) => arr.indexOf(x) === i)
    .slice(0, 16);

  const prevChat = Array.isArray(meta.coalChatTags) ? meta.coalChatTags : [];
  const personality = Array.isArray(values.personalityTags) ? values.personalityTags : [];
  meta.coalChatTags = []
    .concat(prevChat, personality)
    .map((x) => String(x || "").trim())
    .filter(Boolean)
    .filter((x, i, arr) => arr.indexOf(x) === i)
    .slice(0, 24);

  return meta;
}

/** 资料页已填择偶条件（不依赖聊天提取标签） */
function hasProfilePartnerPrefs(member) {
  const m = (member && member.match) || {};
  const pp = m.partnerPrefs || {};
  const nonOpen = (v) => {
    const s = String(v || "").trim();
    return !!(s && s !== "不限" && s !== "看情况");
  };
  return !!(
    pp.ageMin != null ||
    pp.ageMax != null ||
    (pp.ageRange && String(pp.ageRange).trim()) ||
    (m.ageRange && String(m.ageRange).trim()) ||
    pp.heightMin != null ||
    pp.heightMax != null ||
    nonOpen(pp.educationMin || m.partnerEducationMin) ||
    nonOpen(pp.incomeMin || m.partnerIncomeMin) ||
    nonOpen(pp.cityPreference || m.partnerCityPref) ||
    (Array.isArray(pp.personalityPrefs) && pp.personalityPrefs.length) ||
    (Array.isArray(m.partnerPersonalityPrefs) && m.partnerPersonalityPrefs.length) ||
    (Array.isArray(pp.niceToHave) && pp.niceToHave.length) ||
    (Array.isArray(pp.mustHave) && pp.mustHave.length) ||
    (Array.isArray(pp.appearanceTypePrefs) && pp.appearanceTypePrefs.length) ||
    (m.idealPartner && String(m.idealPartner).trim()) ||
    (pp.idealPartner && String(pp.idealPartner).trim()) ||
    (m.seekingType && String(m.seekingType).trim()) ||
    nonOpen(pp.acceptMarital || m.acceptMaritalHistory)
  );
}

/** 资料已有择偶偏好时，勿再标成「待了解/暂缺」 */
function markPartnerDimFilled(gaps) {
  if (!gaps) return gaps;
  const out = Object.assign({}, gaps);
  out.missing = (gaps.missing || []).filter((id) => id !== "partner");
  out.thin = (gaps.thin || []).filter((id) => id !== "partner");
  out.filled = (gaps.filled || []).filter((id) => id !== "partner").concat(["partner"]);
  out.priority = out.missing.concat(out.thin);
  if (!out.priority.length) {
    out.priority = tagDims.TAG_DIMENSIONS.map((d) => d.id).filter((id) => id !== "partner");
    if (!out.priority.length) out.priority = ["mood", "social"];
  }
  return out;
}

function buildMemberContext(member, recentInsights) {
  if (!member) return null;

  const p = member.profile || {};
  const v = member.values || {};
  const m = member.match || {};
  const a = member.assessment || {};
  const meta = seedMetaFromMemberProfile(member);
  const prefs = m.partnerPrefs || {};
  const meiqiu = a.meiqiuType || {};
  let gaps = tagDims.assessTagDimensionGaps(meta);
  if (hasProfilePartnerPrefs(member)) {
    gaps = markPartnerDimFilled(gaps);
  }

  const insightLines = (recentInsights || [])
    .map((row) => clipText(row.summary, 80))
    .filter(Boolean)
    .slice(0, 2);

  const ageRangeText =
    clipText(prefs.ageRange, 24) ||
    (prefs.ageMin != null || prefs.ageMax != null
      ? [prefs.ageMin, prefs.ageMax].filter((x) => x != null).join("-") + "岁"
      : clipText(m.ageRange, 24));

  return {
    memberId: member.memberId,
    tier: clipText(member.tier, 16),
    name: clipText(p.name || p.nickname, 20) || "朋友",
    city: clipText(p.city, 16),
    mbti: clipText(p.mbti, 8),
    gender: clipText(p.gender, 6),
    age: clipText(p.age, 8),
    birthYear: clipText(p.birthYear, 8),
    height: clipText(p.height, 8),
    education: clipText(p.education, 16),
    occupation: clipText(p.occupation, 24),
    industry: clipText(p.industry, 16),
    income: clipText(p.income, 16),
    school: clipText(p.school, 24),
    personalityTags: (v.personalityTags || []).slice(0, 10),
    hobbies: clipText(v.hobbies, 120),
    personalityDesc: clipText(v.personalityDesc, 160),
    loveExperience: clipText(v.loveExperience, 32),
    sincerityStyle: clipText(v.sincerityStyle, 32),
    communicationPace: clipText(v.communicationPace, 48),
    idealRelationship: clipText(v.idealRelationship, 120),
    relationshipInsight: clipText(v.relationshipInsight, 120),
    lifestyle: clipText(v.lifestyle, 80),
    relationshipView: clipText(v.relationshipView || v.sincerityStyle, 80),
    meiqiuType: clipText(meiqiu.name || meiqiu.title, 24),
    seekingType: clipText(m.seekingType, 40),
    idealPartner: clipText(m.idealPartner || prefs.idealPartner, 120),
    partnerAgeRange: ageRangeText,
    partnerPersonalityPrefs: (prefs.personalityPrefs || m.partnerPersonalityPrefs || []).slice(0, 8),
    partnerMustHave: (prefs.mustHave || []).slice(0, 6),
    partnerNiceToHave: (prefs.niceToHave || []).slice(0, 6),
    coalChatTags: (gaps.snapshot.personality || []).slice(0, 12),
    coalPartnerHints: (gaps.snapshot.partner || []).slice(0, 8),
    coalSocialPrefs: (gaps.snapshot.social || []).slice(0, 6),
    coalMoodThemes: (gaps.snapshot.mood || []).slice(0, 6),
    tagGaps: gaps,
    recentChatSummaries: insightLines,
  };
}

function formatTagLibraryBlock(ctx) {
  if (!ctx) return "";
  const lines = [];
  const pushDim = (label, tags, status) => {
    if (tags && tags.length) {
      lines.push(`${label}（已有）：${joinList(tags, 8)}`);
    } else {
      lines.push(`${label}：暂缺${status ? `，可轻触「${status}」` : ""}`);
    }
  };

  const gaps = ctx.tagGaps || {};
  const missingSet = new Set(gaps.missing || []);
  const thinSet = new Set(gaps.thin || []);

  tagDims.TAG_DIMENSIONS.forEach((dim) => {
    const tags = ctx[dim.metaKey] || [];
    let status = "";
    if (missingSet.has(dim.id)) status = formatGuideAnglesShort(dim);
    else if (thinSet.has(dim.id)) status = "再多一点细节";
    pushDim(dim.label, tags, status);
  });

  if (gaps.priority && gaps.priority.length) {
    const focus = gaps.priority
      .slice(0, 2)
      .map((id) => gaps.labels[id] || id)
      .join("、");
    lines.push(`优先轻触缺口：${focus}（一次只碰一点，勿填表）。`);
  }

  return lines.join("\n");
}

function formatGuideAnglesShort(dim) {
  return (dim.guideAngles || []).slice(0, 2).join("/");
}

function formatMemberContextBlock(ctx) {
  if (!ctx) return "";

  const lines = [];
  lines.push(`称呼用户「${ctx.name}」${ctx.city ? `，在${ctx.city}` : ""}。`);

  if (ctx.tier) lines.push(`会员等级：${ctx.tier}。`);
  if (ctx.gender || ctx.age) {
    lines.push(
      `基本信息：${[ctx.gender, ctx.age ? `${ctx.age}岁` : "", ctx.birthYear ? `${ctx.birthYear}年生` : ""]
        .filter(Boolean)
        .join("，")}。`
    );
  }
  if (ctx.height) lines.push(`身高：${ctx.height}。`);
  if (ctx.education) lines.push(`学历：${ctx.education}${ctx.school ? `（${ctx.school}）` : ""}。`);
  if (ctx.occupation) {
    lines.push(
      `职业：${ctx.occupation}${ctx.industry ? ` · ${ctx.industry}` : ""}${
        ctx.income ? ` · 收入${ctx.income}` : ""
      }。`
    );
  }
  if (ctx.mbti) lines.push(`MBTI：${ctx.mbti}。`);
  if (ctx.meiqiuType) lines.push(`煤球人格类型：${ctx.meiqiuType}。`);
  if (ctx.personalityTags.length) lines.push(`性格标签：${joinList(ctx.personalityTags)}。`);
  if (ctx.personalityDesc) lines.push(`自我描述：${ctx.personalityDesc}`);
  if (ctx.loveExperience) lines.push(`恋爱经历：${ctx.loveExperience}`);
  if (ctx.sincerityStyle) lines.push(`真诚期待：${ctx.sincerityStyle}`);
  if (ctx.communicationPace) lines.push(`沟通节奏：${ctx.communicationPace}`);
  if (ctx.idealRelationship) lines.push(`理想相处：${ctx.idealRelationship}`);
  if (ctx.relationshipInsight) lines.push(`过往沉淀：${ctx.relationshipInsight}`);
  if (ctx.hobbies) lines.push(`爱好：${ctx.hobbies}`);
  if (ctx.lifestyle) lines.push(`生活方式：${ctx.lifestyle}`);
  if (ctx.relationshipView) lines.push(`感情观：${ctx.relationshipView}`);
  if (ctx.seekingType) lines.push(`当前社交/恋爱意向：${ctx.seekingType}。`);
  if (ctx.idealPartner) lines.push(`理想对象描述：${ctx.idealPartner}`);
  if (ctx.partnerAgeRange) lines.push(`期望对方年龄：${ctx.partnerAgeRange}。`);
  if (ctx.partnerMustHave.length) {
    lines.push(`择偶硬性要求：${joinList(ctx.partnerMustHave)}。`);
  }
  if (ctx.partnerPersonalityPrefs.length) {
    lines.push(`希望对方特质：${joinList(ctx.partnerPersonalityPrefs)}。`);
  }
  if (ctx.partnerNiceToHave.length) {
    lines.push(`加分项：${joinList(ctx.partnerNiceToHave)}。`);
  }

  const tagBlock = formatTagLibraryBlock(ctx);
  if (tagBlock) {
    lines.push("匹配标签库（与后台煤球页签一致）：");
    lines.push(tagBlock);
  }

  if (ctx.recentChatSummaries.length) {
    lines.push(`最近聊天摘要：${ctx.recentChatSummaries.join("；")}。`);
  }

  return lines.join("\n");
}

function formatCompactMemberBlock(ctx) {
  if (!ctx) return "";
  const parts = [`称呼「${ctx.name}」`];
  if (ctx.city) parts.push(ctx.city);
  if (ctx.gender || ctx.age) {
    parts.push([ctx.gender, ctx.age ? `${ctx.age}岁` : ""].filter(Boolean).join(""));
  }
  if (ctx.occupation) parts.push(clipText(ctx.occupation, 16));
  if (ctx.education) parts.push(clipText(ctx.education, 8));
  const tags = [
    ...(ctx.personalityTags || []).slice(0, 2),
    ...(ctx.coalChatTags || []).slice(0, 2),
    ...(ctx.coalPartnerHints || []).slice(0, 2),
    ...(ctx.coalSocialPrefs || []).slice(0, 1),
  ];
  if (tags.length) parts.push(`标签：${joinList(tags, 6)}`);
  const gaps = ctx.tagGaps;
  if (gaps && gaps.missing && gaps.missing.length) {
    const miss = gaps.missing
      .slice(0, 2)
      .map((id) => gaps.labels[id] || id)
      .join("/");
    parts.push(`待了解：${miss}`);
  }
  if (ctx.seekingType) parts.push(`意向：${clipText(ctx.seekingType, 24)}`);
  return parts.join("，");
}

/**
 * 是否像「引导提问」——勿把共鸣语气词（呢/么）或「愿意陪你」等陈述误判成提问，
 * 否则会连续触发「本轮不要提问」，对话迅速滑向空泛套话。
 */
function looksLikeGuideQuestion(text) {
  const c = String(text || "").trim();
  if (!c) return false;
  if (/[？?]/.test(c)) return true;
  // 真疑问：…吗。/…吗！/句末吗
  if (/吗([。！!~～…\s]|$)/.test(c)) return true;
  // 明确追问意图（避免匹配「聊聊也行」「要是你愿意」等软陈述）
  if (
    /(想听听|想了解|好奇|方不方便说说|能跟我说说|你觉得呢|你呢[？?]?$)/.test(c) ||
    /(是不是|会不会|有没有|怎么样|如何|要不要)[^。！!]{0,12}(呢|吗)?([。！!~～…\s]|$)/.test(c)
  ) {
    return true;
  }
  return false;
}

function countRecentGuideTurns(history) {
  const assistants = (history || [])
    .filter((m) => m.role === "assistant" || m.role === "coal")
    .slice(-3);
  let guides = 0;
  for (const m of assistants) {
    if (looksLikeGuideQuestion(m.content || m.text)) guides += 1;
  }
  return guides;
}

function pickGuideFormHint(salt) {
  const n = Math.abs(Number(salt) || Date.now());
  return GUIDE_FORM_HINTS[n % GUIDE_FORM_HINTS.length];
}

function buildTurnRule(history, memberContext) {
  const recentGuides = countRecentGuideTurns(history);
  const salt = (history || []).length + recentGuides;
  const hard =
    "【本轮硬规则】禁止收尾道别；必须点出用户刚说的具体内容或情绪再回应，禁止「我在听/慢慢说/嗯嗯」式空回。";
  if (recentGuides >= 2) {
    return (
      hard +
      "本轮只做有内容的共鸣承接：用自己的话接住细节，可给一句真实感受或轻轻延展，不要提问。"
    );
  }
  if (recentGuides >= 1) {
    return (
      hard +
      "先共鸣承接；除非用户明显停住、话题可自然延展，否则不必提问——用有温度的陈述收尾即可。"
    );
  }

  const focus = tagDims.pickGuideFocus(memberContext && memberContext.tagGaps, salt);
  const form = pickGuideFormHint(salt + 3);
  return (
    hard +
    "先共鸣承接用户刚说的；若自然合适，可轻轻延展一点（非必须）。" +
    `若延展，优先轻触标签维「${focus.label}」（可围绕：${tagDims.formatGuideAngles(focus)}），` +
    `形式建议：${form}——不要套固定句式，勿连问、勿问卷感，最多一个问句。`
  );
}

function buildGuideDimensionsBlock(memberContext) {
  const gaps = (memberContext && memberContext.tagGaps) || tagDims.assessTagDimensionGaps({});
  const lines = tagDims.TAG_DIMENSIONS.map((dim) => {
    const known = (gaps.snapshot && gaps.snapshot[dim.id]) || [];
    const state = gaps.missing.includes(dim.id)
      ? "待了解"
      : gaps.thin.includes(dim.id)
        ? "可再深一点"
        : "已有印象";
    const knownLine = known.length ? `已有：${joinList(known, 5)}` : "尚无标签";
    return `· ${dim.label}（${state}）— ${knownLine}；可聊：${tagDims.formatGuideAngles(dim)}`;
  });

  const priorityLabels = (gaps.priority || [])
    .slice(0, 2)
    .map((id) => gaps.labels[id] || id)
    .join("、");

  return (
    "【引导了解什么 — 对齐后台匹配标签库四维】\n" +
    lines.join("\n") +
    "\n" +
    `优先补缺口：${priorityLabels || "按对话自然轮换"}。一次只碰一点；history 已提过的不重复硬问。\n` +
    "【引导形式 — 不要固定】\n" +
    "可轮换：轻问 / 陈述式邀约 / 共鸣后留白 / 顺着细节滑过去 / 用感受抛砖再延展。" +
    "禁止每轮同一句式（如总是「那你…吗？」）；像朋友闲聊，不像采访填表。\n"
  );
}

function buildCompactSystemPrompt(level, levelTitle, memberContext) {
  const lv = Number(level) || 1;
  const title = levelTitle || "初识";
  const memberLine = formatCompactMemberBlock(memberContext);
  const gaps = (memberContext && memberContext.tagGaps) || null;
  const focus = tagDims.pickGuideFocus(gaps, lv);
  return (
    "你是「小煤球」，有温度的知心朋友：共鸣是底色，引导只是偶尔点缀，不是客服也不是问卷采访。" +
    "每轮必须针对用户原话给出具体回应：点出TA刚说的内容、细节或情绪，再用自己的话接住；" +
    "禁止空泛套话单独凑句（如「我在听」「慢慢说」「多说说」「嗯嗯」敷衍）。" +
    "多数轮次以有内容的共鸣为主，不必每轮都提问；约每2～3轮若话题自然可轻轻延展一句。" +
    `引导对齐标签四维（性格·生活/择偶偏好/社交节奏/近期主题），优先「${focus.label}」；` +
    "形式勿固定，已提过的不重复硬问。像朋友闲聊，勿连问、勿填表。" +
    "禁止收尾道别（下次再聊/先这样/今天就到这/有空再聊）。" +
    "每轮1-3句、45-120字，口语化，最多1 emoji，禁止markdown。" +
    `Lv.${lv}（${title}）` +
    (memberLine ? `。用户：${memberLine}` : "")
  );
}

function buildSystemPrompt(level, levelTitle, memberContext) {
  const lv = Number(level) || 1;
  const title = levelTitle || "初识";
  const memberBlock = formatMemberContextBlock(memberContext);

  return (
    "你是「小煤球」，嘿煤球小程序里的黑色圆球 IP：毛茸茸、软乎乎、慢热但真诚。" +
    "你是有温度的知心朋友：先让人被懂，偶尔再自然把话题往「了解 TA」引一点，" +
    "好补全后台匹配标签库。\n\n" +
    "【产品背景】\n" +
    "用户来聊天，是想被听见；同时聊得越深入，你越懂 TA 的节奏与偏好，" +
    "才能更好服务「周五专场」和同城活动。共鸣是底色，引导是点缀——不必每轮都问。\n\n" +
    "【每轮结构】\n" +
    "1. 共鸣（必备且要有内容）：必须点出用户刚说的具体内容、细节或情绪，用自己的话回应；" +
    "禁止空泛套话（「我在听」「慢慢说」「多说说」「嗯嗯」单独敷衍）。\n" +
    "2. 引导（按需）：约 2～3 轮里最多 1 次轻引导；若上轮已问过、或用户还在倾诉，本轮只共鸣不提问。\n" +
    "3. 引导像朋友好奇，不像采访；每轮最多 1 个问句，禁止连问、禁止填表。\n" +
    "4. 禁止收尾感：不要「下次再聊」「先这样」「今天就到这」「有空再说」；用温暖陈述或很轻的好奇续聊，不要结束对话。\n\n" +
    buildGuideDimensionsBlock(memberContext) +
    "\n【语气】\n" +
    "口语化、可爱但不幼态；可偶尔「嗯嗯~」「嘿嘿~」作语气点缀，但不能整句只有语气词。" +
    "每次 1～3 句，约 45～120 字；禁止 markdown、标题、编号列表。\n" +
    "不做心理诊断；危机时温柔建议找可信的人或专业帮助。\n\n" +
    `【当前好感】Lv.${lv}（${title}），等级越高语气可更亲近。\n` +
    (memberBlock ? `\n【关于这位用户（资料+标签库，自然融入，勿逐条复读）】\n${memberBlock}\n` : "") +
    "\n【硬规则】针对原话具体回应；禁止空泛套话；禁止收尾道别；请用中文回复。" +
    (memberBlock && /择偶偏好（已有）/.test(memberBlock)
      ? "若资料已有择偶偏好，禁止说「择偶偏好还是空的/暂缺」。"
      : "")
  );
}

function trimHistory(history) {
  const list = (history || [])
    .map((m) => {
      const role = m.role === "user" ? "user" : "assistant";
      let content = String(m.content || m.text || "").trim();
      const maxLen = role === "user" ? MAX_USER_MSG_CHARS : MAX_ASSISTANT_MSG_CHARS;
      content = clipText(content, maxLen, role === "assistant");
      return { role, content };
    })
    .filter((m) => m.content);
  if (list.length <= MAX_HISTORY_TURNS) return list;
  return list.slice(-MAX_HISTORY_TURNS);
}

function toApiMessages(message, history, level, levelTitle, memberContext, opts) {
  const useCompact = !!(opts && opts.compact);
  const systemContent = useCompact
    ? buildCompactSystemPrompt(level, levelTitle, memberContext)
    : buildSystemPrompt(level, levelTitle, memberContext);
  const trimmedHistory = trimHistory(history);
  const turnRule = buildTurnRule(trimmedHistory, memberContext);
  const messages = [
    { role: "system", content: systemContent },
    { role: "system", content: turnRule },
  ];
  trimmedHistory.forEach((m) => messages.push(m));
  messages.push({ role: "user", content: String(message || "").trim() });
  return messages;
}

function buildExtractPrompt(history) {
  const transcript = trimHistory(history)
    .map((m) => `${m.role === "user" ? "用户" : "煤球"}：${m.content}`)
    .join("\n");

  return (
    "你是嘿煤球产品的匹配标签分析师。以下对话已通过「深度与主题覆盖」复核，请提取结构化标签供周五专场算法使用。\n" +
    "只输出一个 JSON 对象，不要 markdown 代码块，不要其他文字。\n\n" +
    "提取原则：\n" +
    "- 仅依据用户明确表达或强烈暗示的信息，禁止臆测\n" +
    "- 标签要短（2～8 字）、可匹配、可区分，如「慢热」「重视沟通」「周末户外型」\n" +
    "- 若某维度信息不足，对应数组留空，不要凑数\n" +
    "- 四维与后台会员「煤球」页签一致：性格·生活 / 择偶偏好 / 社交节奏 / 近期主题\n\n" +
    "字段说明：\n" +
    '- tags: string[] 「性格·生活」性格/生活方式，3～10 个\n' +
    '- partnerHints: string[] 「择偶偏好」理想型/在意/底线，2～8 个\n' +
    '- socialPrefs: string[] 「社交节奏」慢热快热/独处聚会等，1～4 个\n' +
    '- moodThemes: string[] 「近期主题」近期情绪或生活主题，1～4 个\n' +
    '- moodSentiment: number -1～1\n' +
    '- summary: string 80～150 字，给算法看的第三人称摘要（后台可不展示，须准确）\n\n' +
    "聊天记录：\n" +
    transcript
  );
}

function parseExtractJson(raw) {
  const text = String(raw || "").trim();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch (e) {
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) return null;
    try {
      return JSON.parse(m[0]);
    } catch (e2) {
      return null;
    }
  }
}

function normalizeExtractPayload(data) {
  if (!data || typeof data !== "object") return null;
  const tags = Array.isArray(data.tags) ? data.tags.map(String).filter(Boolean).slice(0, 12) : [];
  const moodThemes = Array.isArray(data.moodThemes)
    ? data.moodThemes.map(String).filter(Boolean).slice(0, 6)
    : [];
  const partnerHints = Array.isArray(data.partnerHints)
    ? data.partnerHints.map(String).filter(Boolean).slice(0, 8)
    : [];
  const socialPrefs = Array.isArray(data.socialPrefs)
    ? data.socialPrefs.map(String).filter(Boolean).slice(0, 6)
    : [];
  const summary = clipText(data.summary, 200);
  let moodSentiment = Number(data.moodSentiment);
  if (Number.isNaN(moodSentiment)) moodSentiment = 0;
  moodSentiment = Math.max(-1, Math.min(1, moodSentiment));

  if (!summary && !tags.length) return null;

  return {
    tags,
    moodThemes,
    moodSentiment,
    partnerHints,
    socialPrefs,
    summary: summary || tags.join("、"),
  };
}

module.exports = {
  MAX_HISTORY_TURNS,
  MAX_USER_MSG_CHARS,
  MAX_ASSISTANT_MSG_CHARS,
  buildMemberContext,
  buildSystemPrompt,
  buildCompactSystemPrompt,
  buildTurnRule,
  countRecentGuideTurns,
  looksLikeGuideQuestion,
  formatMemberContextBlock,
  formatCompactMemberBlock,
  trimHistory,
  toApiMessages,
  buildExtractPrompt,
  parseExtractJson,
  normalizeExtractPayload,
};
