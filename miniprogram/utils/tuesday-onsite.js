/**
 * 周五专场 · 线下现场玩法（小程序侧纯逻辑）
 *
 * 职责：
 * - 「进入现场」按钮的可见性判断（必须已确认留座）
 * - 座位号 / 座位标签的展示格式化
 * - 座位选择器模型（落座 / 离座状态、男女是否都到齐）
 * - 关键词卡片的展示模型（解读隐藏、点击展开）
 * - 「揭晓这是谁的关键词」的归属展示模型
 *
 * 网络请求统一走 utils/api.js，这里只做纯数据加工。
 */

/** 仅识别接口定义的明确落座值，避免字符串 "false" 被当作 true。 */
function isSeated(value) {
  return value === true || value === 1 || value === "1" || value === "on";
}

/** 座位号 → 展示标签（01） */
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
 * 每个座位带上左右两侧的落座状态，用于渲染「等对面落座 / 都到齐了」。
 * 座位两边都可以坐：谁先坐哪边都行，不按性别固定左右。
 * @param {object} seatsData 后端 /onsite/seats 返回体
 */
function buildSeatPicker(seatsData) {
  const seats = Array.isArray(seatsData && seatsData.seats)
    ? seatsData.seats
    : [];
  const mySeatNo = Number((seatsData && seatsData.mySeatNo) || 0);
  const myStatus = (seatsData && seatsData.myStatus) === "on" ? "on" : "off";
  const myCurrentSeat = Number((seatsData && seatsData.myCurrentSeat) || 0);
  const mySide = normalizeSide(seatsData && seatsData.mySide);
  const myGender = String((seatsData && seatsData.myGender) || "").trim();
  return {
    seats: seats.map((s) => {
      const leftSeated = isSeated(s.leftSeated);
      const rightSeated = isSeated(s.rightSeated);
      // 兼容老后端：没有左右字段时按性别推断（仅用于展示）
      const maleSeated = isSeated(s.maleSeated);
      const femaleSeated = isSeated(s.femaleSeated);
      const seatNo = Number(s.seatNo) || 0;
      const mine = myStatus === "on" && seatNo === myCurrentSeat;
      const rowMySide = normalizeSide(s.mySide) || (mine ? mySide : "");
      const hasSideFields = s.leftSeated !== undefined || s.rightSeated !== undefined;
      let leftOn = leftSeated || (!hasSideFields && maleSeated);
      let rightOn = rightSeated || (!hasSideFields && femaleSeated);
      let leftGender = String(s.leftGender || (maleSeated ? "男" : ""));
      let rightGender = String(s.rightGender || (femaleSeated ? "女" : ""));
      // 老后端没有侧别字段时，我的座位以我实际坐的一侧为准，
      // 不能再按性别猜（否则男性点右侧会亮在左侧）。
      if (!hasSideFields && mine && rowMySide) {
        const seatedCount = (maleSeated ? 1 : 0) + (femaleSeated ? 1 : 0);
        if (seatedCount <= 1) {
          leftOn = rowMySide === "left";
          rightOn = rowMySide === "right";
          if (myGender) {
            if (rowMySide === "left") leftGender = myGender;
            else rightGender = myGender;
          }
        }
      }
      const allSeated = isSeated(s.allSeated) || (leftOn && rightOn);
      return {
        seatNo,
        label: formatSeatDisplay(s.seatNo),
        isMine: !!s.isMine,
        hasKeywords: s.hasKeywords !== false,
        memberCount: Number(s.memberCount) || 2,
        leftSeated: leftOn,
        rightSeated: rightOn,
        leftGender,
        rightGender,
        maleSeated,
        femaleSeated,
        allSeated,
        // 我是否正坐在这个座位上，以及坐在哪一侧
        occupiedByMe: mine,
        mySide: mine ? rowMySide : "",
        // 状态文案
        statusText: allSeated
          ? "都到齐了"
          : leftOn || rightOn
            ? "等对面落座"
            : "等双方落座"
      };
    }),
    mySeatNo,
    mySeatLabel: mySeatNo ? formatSeatDisplay(mySeatNo) : "待定",
    myStatus,
    myCurrentSeat,
    mySide,
    // 我的性别（后端返回；用于落座前的男女同桌判断）
    myGender,
    // 当前实际落座的座位（0 = 未落座）
    currentSeat: myStatus === "on" ? myCurrentSeat : 0,
    currentSeatLabel:
      myStatus === "on" && myCurrentSeat ? formatSeatDisplay(myCurrentSeat) : "未落座",
    totalSeats: seats.length
  };
}

/** 侧别归一化：只认 left / right。 */
function normalizeSide(side) {
  return side === "right" ? "right" : side === "left" ? "left" : "";
}

/**
 * 关键词展示模型。
 * 双方都落座后后端只返回 1 个随机关键词（keyword），
 * 解读默认隐藏（interpretation 置空），点击时才用 withInterpretation 重新拉取。
 * @param {object} content 后端 /onsite/seat-content 返回体
 */
function buildKeywordCards(content) {
  if (!content) return [];
  const word = content.keyword;
  if (!word) return [];
  return [
    {
      word: String(word),
      // 揭晓前不显示归属
      ownerLabel: "",
      ownerName: "",
      revealed: false,
      side: content.keywordSide || ""
    }
  ];
}

/**
 * 揭晓归属后的关键词卡片模型。
 * @param {object} content 带 withReveal=1 的返回体
 */
function buildRevealedCards(content) {
  if (!content) return [];
  const word = content.keyword;
  if (!word) return [];
  const owner = content.keywordOwner || {};
  const name = owner.name || "这位煤球";
  return [
    {
      word: String(word),
      ownerLabel: owner.side === "A" ? "他" : owner.side === "B" ? "她" : "TA",
      ownerName: name,
      revealed: true,
      side: owner.side || ""
    }
  ];
}

/** 场景信息（场次名 / 谜面） */
function buildSceneBrief(content) {
  const scene = (content && content.scene) || {};
  return {
    sceneKey: scene.sceneKey || "",
    sceneName: scene.sceneName || "",
    sceneEmoji: scene.emoji || "✨",
    sceneTagline: scene.tagline || "",
    hintWords: Array.isArray(content && content.hintWords) ? content.hintWords : [],
    directions: Array.isArray(content && content.directions) ? content.directions : []
  };
}

/**
 * 解读弹窗文案。
 * 只展示这个关键词所属那一个人的解读。
 */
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

/**
 * 桌面社交关键词胶囊。
 * 只展示「当前随机出来的这一个关键词」：
 * 随机池 = 同桌男生和女生各自的场次提示词（由后端给出），
 * 不再混入场景的固定话题池。
 * - directions：每个方向的说明文字，按顺序对应话题
 * - mainWord：当前随机出来的关键词
 * @param {object} content /onsite/seat-content 返回体
 * @returns {Array<{word: string, topic: string, main: boolean}>}
 */
function buildKeywordChips(content, mainWord) {
  if (!content) return [];
  const hints = Array.isArray(content.hintWords) ? content.hintWords : [];
  const directions = Array.isArray(content.directions) ? content.directions : [];
  const main = String(mainWord || content.keyword || "").trim();
  if (!main) return [];
  // 只有这个关键词正好是场景话题之一时，才附带对应的话题说明
  const idx = hints.findIndex((word) => String(word || "").trim() === main);
  const dir = idx >= 0 ? directions[idx] : "";
  const topic =
    typeof dir === "string" ? dir : (dir && (dir.text || dir.description || dir.topic)) || "";
  return [{ word: main, topic: String(topic || ""), main: true }];
}

/**
 * 解析「当前展示的关键词」以及它的归属。
 *
 * 规则：
 * - 关键词必须是某个已落座成员（entries / owners）的关键词之一；
 *   现在每位会员的关键词就是后台生成的场次特性词（每人 3 个）；
 * - 传入 preferred 时优先保持不变（后端每次请求会随机换一个关键词，
 *   揭晓 / 轮询时不能把用户正在看的关键词换掉）；
 * - 找不到归属时，从已落座成员里随机取一个关键词。
 */
function resolveKeyword(content, preferred) {
  const entries = Array.isArray(content && content.entries) ? content.entries : [];
  const owners = Array.isArray(content && content.owners) ? content.owners : [];
  const pool = (owners.length ? owners : entries).filter(
    (p) => Array.isArray(p.keywords) && p.keywords.length
  );
  const target = String(preferred || (content && content.keyword) || "").trim();
  let owner = target
    ? pool.find((p) => p.keywords.map(String).includes(target))
    : null;
  let word = target;
  if (!owner && pool.length) {
    const pick = pool[Math.floor(Math.random() * pool.length)];
    const kws = pick.keywords.map(String);
    owner = pick;
    word = kws[Math.floor(Math.random() * kws.length)];
  }
  const side = (owner && owner.side) || "";
  return {
    word,
    isPersonal: !!owner,
    side,
    ownerLabel: owner ? (side === "A" ? "他" : side === "B" ? "她" : "TA") : "",
    ownerName: (owner && owner.name) || "",
    // 已落座、但都没带关键词的成员（用于提示，而不是假装“还没有关键词”）
    seatedCount: Array.isArray(content && content.entries)
      ? content.entries.length
      : Array.isArray(content && content.owners)
        ? content.owners.length
        : 0
  };
}

/**
 * 在我的落座座位行上合并「我本人」的落座状态。
 *
 * 新后端已按实际落座的会员统计左右两侧（leftSeated / rightSeated），
 * 并返回我实际坐在哪一侧（mySide）。这里只做兜底：
 * - 后端没给左右字段时，按我点击的侧别补上；
 * - 座位只是两个位置，我坐哪边就是哪边，不按性别固定左右。
 *
 * @param {object} row  该座位的数据（picker 座位或 seat-content 返回体）
 * @param {number} seatNo 该座位号
 * @param {object} where { mySide, myCurrentSeat, myStatus }
 */
function mergeMyPresence(row, seatNo, where) {
  const base = row || {};
  const info = where || {};
  const onSeat =
    Number(info.myCurrentSeat) > 0 &&
    Number(info.myCurrentSeat) === Number(seatNo) &&
    (info.myStatus === undefined || info.myStatus === "on");
  if (!onSeat) {
    return { ...base, occupiedByMe: false, mySide: "" };
  }
  const mySide = normalizeSide(info.mySide) || normalizeSide(base.mySide);
  const hasSides = base.leftSeated !== undefined || base.rightSeated !== undefined;
  const left = isSeated(base.leftSeated) || (!hasSides && mySide === "left");
  const right = isSeated(base.rightSeated) || (!hasSides && mySide === "right");
  // 我这一侧的颜色由 seat-table「本人绿色」决定，这里补上性别兜底，避免其它侧缺性别时误判
  return {
    ...base,
    leftSeated: left,
    rightSeated: right,
    allSeated: isSeated(base.allSeated) || (left && right),
    occupiedByMe: true,
    mySide,
    ...(mySide === "left" && !base.leftGender && info.myGender ? { leftGender: info.myGender } : {}),
    ...(mySide === "right" && !base.rightGender && info.myGender ? { rightGender: info.myGender } : {})
  };
}

module.exports = {
  formatSeatLabel,
  formatSeatDisplay,
  isSeated,
  normalizeSide,
  mergeMyPresence,
  canEnterOnsite,
  resolveOnsiteStatusText,
  buildSeatPicker,
  buildKeywordCards,
  buildRevealedCards,
  buildSceneBrief,
  buildKeywordChips,
  resolveKeyword,
  buildInterpretationModal
};
