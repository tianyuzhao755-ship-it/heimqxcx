/**
 * 周五专场 · 线下现场玩法（小程序侧纯逻辑）
 *
 * 职责：
 * - 「进入现场」按钮的可见性判断（必须已确认留座）
 * - 座位号 / 座位标签的展示格式化
 * - 关键词卡片的展示模型（解读隐藏、点击展开）
 * - 「揭晓这是谁的关键词」的归属展示模型
 *
 * 网络请求统一走 utils/api.js，这里只做纯数据加工。
 */

/** 座位号 → 展示标签（#01） */
function formatSeatLabel(seatNo) {
  const n = Number(seatNo);
  if (!Number.isInteger(n) || n <= 0) return "待定";
  return String(n).padStart(2, "0");
}

/** 座位号 → 展示文案（#01） */
function formatSeatDisplay(seatNo) {
  const label = formatSeatLabel(seatNo);
  return label === "待定" ? label : `#${label}`;
}

/** 是否可进入现场：必须已确认留座 */
function canEnterOnsite(consentStatus) {
  return consentStatus === "accepted";
}

/** 现场开关状态文案 */
function resolveOnsiteStatusText(consentStatus) {
  if (consentStatus === "accepted") return "座位已锁定 · 可以进入现场";
  if (consentStatus === "pending") return "确认留座后即可进入现场";
  if (consentStatus === "rejected" || consentStatus === "partner_rejected") {
    return "本期留座已取消";
  }
  return "";
}

/**
 * 座位选择器数据（落座座位号）。
 * @param {object} seatsData 后端 /onsite/seats 返回体
 */
function buildSeatPicker(seatsData) {
  const seats = Array.isArray(seatsData && seatsData.seats)
    ? seatsData.seats
    : [];
  const mySeatNo = Number((seatsData && seatsData.mySeatNo) || 0);
  return {
    seats: seats.map((s) => ({
      seatNo: Number(s.seatNo) || 0,
      label: formatSeatDisplay(s.seatNo),
      isMine: !!s.isMine,
      hasKeywords: s.hasKeywords !== false,
      memberCount: Number(s.memberCount) || 2
    })),
    mySeatNo,
    mySeatLabel: mySeatNo ? formatSeatDisplay(mySeatNo) : "待定",
    totalSeats: seats.length
  };
}

/**
 * 关键词卡片模型。
 * 解读默认隐藏（interpretation 置空），点击时才用 withInterpretation 重新拉取。
 * @param {object} content 后端 /onsite/seat-content 返回体
 */
function buildKeywordCards(content) {
  if (!content) return [];
  const keywords = Array.isArray(content.keywords) ? content.keywords : [];
  const entries = Array.isArray(content.entries) ? content.entries : [];
  const ownerMap = new Map();
  for (const entry of entries) {
    const list = Array.isArray(entry.keywords) ? entry.keywords : [];
    for (const word of list) ownerMap.set(word, entry);
  }
  return keywords.map((word) => {
    const owner = ownerMap.get(word);
    return {
      word: String(word || ""),
      // 揭晓前不显示归属
      ownerLabel: "",
      ownerName: "",
      revealed: false,
      side: (owner && owner.side) || ""
    };
  });
}

/**
 * 揭晓归属后的关键词卡片模型。
 * @param {object} content 带 withReveal=1 的返回体
 */
function buildRevealedCards(content) {
  if (!content) return [];
  const owners = Array.isArray(content.owners) ? content.owners : [];
  const ownerByWord = new Map();
  for (const owner of owners) {
    const list = Array.isArray(owner.keywords) ? owner.keywords : [];
    for (const word of list) {
      ownerByWord.set(word, {
        side: owner.side || "",
        name: owner.name || "",
        gender: owner.gender || ""
      });
    }
  }
  const keywords = Array.isArray(content.keywords) ? content.keywords : [];
  return keywords.map((word) => {
    const info = ownerByWord.get(word) || {};
    const name = info.name || "这位煤球";
    return {
      word: String(word || ""),
      ownerLabel: info.side === "A" ? "他" : info.side === "B" ? "她" : "TA",
      ownerName: name,
      revealed: true,
      side: info.side || ""
    };
  });
}

/** 场景信息（场次名 / 破冰话题 / 谜面） */
function buildSceneBrief(content) {
  const scene = (content && content.scene) || {};
  return {
    sceneKey: scene.sceneKey || "",
    sceneName: scene.sceneName || "",
    sceneEmoji: scene.emoji || "✨",
    sceneTagline: scene.tagline || "",
    topic: (content && content.topic) || "",
    hintWords: Array.isArray(content && content.hintWords) ? content.hintWords : [],
    directions: Array.isArray(content && content.directions) ? content.directions : []
  };
}

/** 解读弹窗文案 */
function buildInterpretationModal(content, index) {
  const entries = Array.isArray(content && content.entries) ? content.entries : [];
  const list = entries.map((entry, i) => ({
    index: i,
    side: entry.side || "",
    sideLabel: entry.side === "A" ? "他" : entry.side === "B" ? "她" : "TA",
    name: entry.name || "",
    occupation: entry.occupation || "",
    keywords: Array.isArray(entry.keywords) ? entry.keywords : [],
    interpretation: entry.interpretation || ""
  }));
  const current = list[index] || list[0] || null;
  return {
    visible: !!current,
    title: current ? `${current.sideLabel}的关键词解读` : "关键词解读",
    name: current ? current.name : "",
    keywords: current ? current.keywords : [],
    interpretation: current ? current.interpretation : "",
    items: list
  };
}

module.exports = {
  formatSeatLabel,
  formatSeatDisplay,
  canEnterOnsite,
  resolveOnsiteStatusText,
  buildSeatPicker,
  buildKeywordCards,
  buildRevealedCards,
  buildSceneBrief,
  buildInterpretationModal
};
