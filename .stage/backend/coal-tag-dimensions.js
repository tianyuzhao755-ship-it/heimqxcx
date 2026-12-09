/**
 * 煤球匹配标签维度 — 与后台会员管理「煤球」页签一致
 * 性格·生活 / 择偶偏好 / 社交节奏 / 近期主题
 */

const TAG_DIMENSIONS = [
  {
    id: "personality",
    label: "性格·生活",
    metaKey: "coalChatTags",
    extractKey: "tags",
    filledMin: 2,
    guideAngles: ["性格气质", "生活节奏", "兴趣与充电方式", "日常习惯"],
    emptyHint: "需与煤球深入聊天后自动提取",
    pattern:
      /性格|气质|生活|日常|工作|节奏|爱好|兴趣|周末|旅行|运动|吃|睡|充电|习惯|安排|忙|闲|作息|独处|自我|闷|慢热|外向|内向/,
  },
  {
    id: "partner",
    label: "择偶偏好",
    metaKey: "coalPartnerHints",
    extractKey: "partnerHints",
    filledMin: 2,
    guideAngles: ["理想型", "在意特质", "相处期待", "底线与边界"],
    emptyHint: "聊理想型、底线、在意特质",
    pattern:
      /理想型|对方|伴侣|对象|在意|接受|不能|偏好|希望.*人|看重|底线|恋爱|结婚|感情|单身|交友|相处|在一起|认识什么样|暧昧|认真/,
  },
  {
    id: "social",
    label: "社交节奏",
    metaKey: "coalSocialPrefs",
    extractKey: "socialPrefs",
    filledMin: 1,
    guideAngles: ["慢热/快热", "独处与聚会", "线上线下节奏", "一对一/小局"],
    emptyHint: "聊独处/聚会、慢热/快热",
    pattern:
      /朋友|社交|独处|外向|内向|聚会|社恐|慢热|快热|圈子|见面|聊天|约|人多|小范围|群聊|一对一|尬聊|主动/,
  },
  {
    id: "mood",
    label: "近期主题",
    metaKey: "coalMoodThemes",
    extractKey: "moodThemes",
    filledMin: 1,
    guideAngles: ["近况心情", "最近在琢磨的事", "压力与放松", "生活阶段感"],
    emptyHint: "聊近期生活状态",
    pattern:
      /最近|这周|今天|心情|状态|累|空|压力|开心|纠结|焦虑|平静|想不通|近况|阶段|变化|迷茫|轻松/,
  },
];

const DIM_BY_ID = Object.fromEntries(TAG_DIMENSIONS.map((d) => [d.id, d]));

function listMetaTags(meta, dim) {
  const raw = (meta && meta[dim.metaKey]) || [];
  return Array.isArray(raw)
    ? raw.map((x) => String(x || "").trim()).filter(Boolean)
    : [];
}

/**
 * 根据已有标签库评估各维度缺口（供人设引导 / 话题卡优先）
 */
function assessTagDimensionGaps(meta) {
  const m = meta || {};
  const filled = [];
  const thin = [];
  const missing = [];
  const snapshot = {};

  TAG_DIMENSIONS.forEach((dim) => {
    const tags = listMetaTags(m, dim);
    snapshot[dim.id] = tags.slice(0, 12);
    if (tags.length >= dim.filledMin) filled.push(dim.id);
    else if (tags.length > 0) thin.push(dim.id);
    else missing.push(dim.id);
  });

  // 优先补空维，再补薄弱维；已满则随机轮换轻触
  const priority = [...missing, ...thin];
  if (!priority.length) {
    priority.push(...TAG_DIMENSIONS.map((d) => d.id));
  }

  return {
    filled,
    thin,
    missing,
    priority,
    snapshot,
    labels: Object.fromEntries(TAG_DIMENSIONS.map((d) => [d.id, d.label])),
  };
}

function pickGuideFocus(gaps, salt) {
  const list = (gaps && gaps.priority) || TAG_DIMENSIONS.map((d) => d.id);
  if (!list.length) return TAG_DIMENSIONS[0];
  const n = Math.abs(Number(salt) || Date.now());
  const id = list[n % list.length];
  return DIM_BY_ID[id] || TAG_DIMENSIONS[0];
}

/** 话题覆盖检测（聊后提取准入） */
function analyzeTopicCoverage(userBlob) {
  const blob = String(userBlob || "");
  const covered = [];
  const missing = [];
  TAG_DIMENSIONS.forEach((d) => {
    if (d.pattern.test(blob)) covered.push(d.id);
    else missing.push(d.id);
  });
  return {
    topicsCovered: covered,
    topicsMissing: missing,
    topicLabels: Object.fromEntries(TAG_DIMENSIONS.map((d) => [d.id, d.label])),
  };
}

function formatGuideAngles(dim) {
  return (dim.guideAngles || []).join("、");
}

module.exports = {
  TAG_DIMENSIONS,
  DIM_BY_ID,
  listMetaTags,
  assessTagDimensionGaps,
  pickGuideFocus,
  analyzeTopicCoverage,
  formatGuideAngles,
};
