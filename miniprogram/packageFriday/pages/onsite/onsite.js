/**
 * 周五专场 · 线下现场页（独立页面）
 *
 * 由匹配页「进入现场」跳转而来：
 * - 顶部导航与其它页面（page-header + navStyle）对齐
 * - 座位号可点击「落座」，已落座时可「离座」
 * - 只有该座位男女双方都落座后，才收集两人的关键词随机展示 1 个
 * - 解读默认隐藏，点击弹框查看；可「揭晓这是谁的关键词」
 *
 * 数据加工复用 utils/tuesday-onsite.js，网络请求走 utils/api.js。
 */
const api = require("../../../utils/api");
const theme = require("../../../utils/theme");
const nav = require("../../../utils/nav");
const tuesdayOnsite = require("../../../utils/tuesday-onsite");
const scheduleUtil = require("../../../utils/tuesday-schedule");
const memberCache = require("../../../utils/member-cache");

/** 某一侧是否已有人（未指定侧别时看两侧是否都满了）。 */
function isSideTaken(seat, side) {
  const row = seat || {};
  if (side === "right") return tuesdayOnsite.isSeated(row.rightSeated);
  if (side === "left") return tuesdayOnsite.isSeated(row.leftSeated);
  return tuesdayOnsite.isSeated(row.leftSeated) && tuesdayOnsite.isSeated(row.rightSeated);
}

/** 从本地会员缓存读取我的性别（拿不到就返回空，交给后端判定）。 */
function readMyGender() {
  try {
    const member = memberCache.getMember();
    const profile = (member && member.profile) || {};
    return String(profile.gender || "").trim();
  } catch (e) {
    return "";
  }
}

/**
 * 每桌只能有一男一女：同桌已有同性别的人时返回提示文案，否则返回 ""。
 * - 只统计「我会坐进去」的那一侧（点的那侧 / 未指定侧别时两侧都算）；
 * - 排除我自己当前所在的一侧，避免换到对面时把自己当成冲突；
 * - 我的性别未知时不拦截，交给后端判定。
 */
function genderConflictTip(seat, side, myGender, mySide) {
  const gender = String(myGender || "").trim();
  if (!gender) return "";
  const row = seat || {};
  const mineSide = tuesdayOnsite.normalizeSide(mySide);
  const sides = [
    { key: "left", on: tuesdayOnsite.isSeated(row.leftSeated), gender: row.leftGender },
    { key: "right", on: tuesdayOnsite.isSeated(row.rightSeated), gender: row.rightGender }
  ];
  const conflict = sides.some(
    (s) =>
      s.on &&
      s.key !== side &&
      s.key !== mineSide &&
      String(s.gender || "").trim() === gender
  );
  return conflict ? "这一桌已有同性别的煤球，换一桌吧" : "";
}

Page({
  data: {
    pageStyle: theme.toPageStyle(theme.getThemeColor()),
    navStyle: "",
    uiTheme: theme.getUiTheme(),
    weekKey: "",
    loading: true,
    error: "",
    // 座位
    seatOptions: [],
    seatLabel: "未落座",
    mySeatLabel: "待定",
    currentSeat: 0,
    currentSeatLabel: "",
    activeSeat: 0,
    seated: false,
    // 双方落座状态
    maleSeated: false,
    femaleSeated: false,
    allSeated: false,
    waiting: true,
    waitingHint: "",
    noKeywords: false,
    // 关键词
    scene: {},
    meetingText: "",
    keyword: "",
    keywordOwnerLabel: "",
    keywordOwnerName: "",
    keywordReveal: false,
    revealed: false,
    // 聚焦某桌（整桌放大居中）
    focusedSeatNo: 0,
    focusSeat: {},
    focused: false,
    focusVisible: false,
    sheetReady: false,
    sheetVisible: false,
    zooming: false,
    zoomLanding: false,
    zoomStyle: "",
    // 飞行中要隐藏的全场座位（避免原桌与飞层同时可见产生重影）
    zoomSourceSeat: 0,
    // 我实际落座的一侧（left / right）：点哪一侧就坐哪一侧，不按性别固定左右
    mySide: "",
    // 我的性别（本地会员缓存）：用于落座前判断「每桌只能有一男一女」
    myGender: "",
    // 轻提示
    seatTip: "",
    seatTipType: "ok",
    // 桌面社交关键词
    focusKeywords: [],
    activeKeyword: "",
    activeTopic: "",
    // 骰子重摇中（防止连点）
    rolling: false,
    // 上方提示卡里内联展开的解读正文
    hintInterpretation: "",
    // 是否允许操作提示卡（只有这一桌的人可以揭晓 / 查看解读 / 摇骰子）
    canViewHint: false,
    // 解读弹窗
    showInterpretationModal: false,
    interpretationModal: {}
  },

  onLoad(options) {
    theme.syncPageTheme(this);
    nav.syncNavBar(this);
    const opts = options || {};
    const weekKey = opts.weekKey || "";
    // 恢复上次落座的一侧，避免重新进入页面后“我的座位”不显示颜色
    let savedSide = "";
    try {
      savedSide = wx.getStorageSync("onsite_my_seat_side") || "";
    } catch (e) {
      savedSide = "";
    }
    this.setData({ weekKey, mySide: savedSide, myGender: readMyGender() });
    this.loadMeetingTime(weekKey);
    this.loadSeats(weekKey);
  },

  onShow() {
    theme.syncPageTheme(this);
    nav.syncNavBar(this);
    // 从别的页面回来时可能已更换落座座位，静默同步一次并继续轮询
    if (this.data.weekKey && !this.data.loading) {
      this.refresh(this.data.activeSeat || 0);
      this.startSeatPolling();
    }
  },

  /** 见面时间：以后台自定义周期为准 */
  loadMeetingTime(weekKey) {
    scheduleUtil.loadSchedule(weekKey).then((data) => {
      if (!data) return;
      const text = scheduleUtil.getMeetingText(data);
      if (text) this.setData({ meetingText: text });
    });
  },

  /* ---------------- 数据加载 ---------------- */

  /** 把我的实际落座状态合并进座位列表（按我实际坐的一侧兜底）。 */
  withMyPresence(seats, picker) {
    const where = this.myPresenceWhere(picker);
    return (seats || []).map((seat) =>
      tuesdayOnsite.mergeMyPresence(seat, seat.seatNo, where)
    );
  },

  /** 我的落座位置信息（座位号 / 状态 / 侧别）。 */
  myPresenceWhere(source) {
    const info = source || {};
    return {
      mySide: info.mySide !== undefined ? info.mySide : this.data.mySide,
      myGender: info.myGender !== undefined ? info.myGender : this.data.myGender,
      myCurrentSeat: Number(info.currentSeat || info.myCurrentSeat || this.data.currentSeat) || 0,
      myStatus: info.myStatus !== undefined ? info.myStatus : this.data.seated ? "on" : "off"
    };
  },

  /** 拉取座位清单 + 当前座位状态 */
  loadSeats(weekKey) {
    this.setData({ loading: true, error: "" });
    return api
      .tuesdayMatchOnsiteSeats(weekKey)
      .then((data) => {
        if (!data || !data.ok) {
          throw new Error((data && data.error) || "现场信息加载失败");
        }
        const picker = tuesdayOnsite.buildSeatPicker(data);
        const activeSeat = picker.currentSeat || picker.mySeatNo || 0;
        const seats = this.withMyPresence(picker.seats, picker);
        this._seatSnapshot = this.getSeatSnapshot(seats, picker.currentSeat, picker.mySeatNo);
        const active = seats.find((item) => item.seatNo === activeSeat) || {};
        this.setData({
          seatOptions: seats,
          mySeatLabel: picker.mySeatLabel,
          currentSeat: picker.currentSeat,
          currentSeatLabel: picker.currentSeatLabel,
          seatLabel: picker.currentSeatLabel,
          activeSeat,
          seated: picker.currentSeat > 0,
          mySide: picker.mySide || this.data.mySide,
          myGender: picker.myGender || this.data.myGender,
          maleSeated: active.maleSeated,
          femaleSeated: active.femaleSeated,
          allSeated: active.allSeated,
          loading: false
        });
        if (!picker.mySeatNo) {
          this.setData({ error: "本期还没有给你安排座位" });
          return null;
        }
        return this.loadSeatContent(activeSeat, weekKey);
      })
      .then(() => this.startSeatPolling())
      .catch((err) => {
        this.setData({
          loading: false,
          error: err.message || "现场信息加载失败"
        });
        return null;
      });
  },

  /** 拉取某座位上的关键词（双方都落座后才有） */
  loadSeatContent(seatNo, weekKey, options = {}) {
    if (!seatNo) {
      this.setData({
        loading: false,
        keyword: "",
        waiting: true,
        focusKeywords: [],
        activeKeyword: "",
        activeTopic: ""
      });
      return Promise.resolve(null);
    }
    if (!options.silent) this.setData({ loading: true, error: "" });
    // 只接受最后一次请求的结果，避免慢的旧响应覆盖新关键词
    const seq = (this._contentSeq = (this._contentSeq || 0) + 1);
    return api
      .tuesdayMatchOnsiteSeatContent(seatNo, weekKey, options)
      .then((data) => {
        if (!data || !data.ok) {
          throw new Error((data && data.error) || "关键词加载失败");
        }
        if (seq !== this._contentSeq) return null;
        const brief = tuesdayOnsite.buildSceneBrief(data);
        const active = (this.data.seatOptions || []).find((seat) => seat.seatNo === Number(seatNo)) || {};
        // 以关键词接口自身返回的落座状态为准（比座位清单更新），并合并我本人所在座位的状态
        const presence = tuesdayOnsite.mergeMyPresence(
          {
            maleSeated: data.maleSeated !== undefined ? data.maleSeated : active.maleSeated,
            femaleSeated: data.femaleSeated !== undefined ? data.femaleSeated : active.femaleSeated,
            allSeated: data.allSeated
          },
          seatNo,
          this.myPresenceWhere({ currentSeat: this.data.currentSeat })
        );
        const maleSeated = presence.maleSeated;
        const femaleSeated = presence.femaleSeated;
        const allSeated = presence.allSeated;
        const waiting = !allSeated;
        // 关键词一定属于已落座的某一人；换座位 / 尚未展示时重新解析，否则保持当前关键词不变
        const sameSeat = Number(this.data.activeSeat) === Number(seatNo);
        // 后端按传入的关键词定位主人：查看解读 / 揭晓 / 轮询都不能换成另一个随机词；
        // 点骰子重摇时故意不传当前词，让后端重新随机。
        const preferred = !waiting
          ? String(
              options.keyword ||
                (!options.roll && sameSeat ? this.data.keyword : "") ||
                ""
            )
          : "";
        const resolved = waiting
          ? { word: "", ownerLabel: "", ownerName: "", seatedCount: 0 }
          : tuesdayOnsite.resolveKeyword(data, preferred);
        // 座位满员但没有关键词（成员资料里没有关键词，或后端没有返回）时给出提示
        const noKeywords = !waiting && !resolved.word;
        const waitingHint = waiting
          ? data.waitingHint || ""
          : noKeywords
            ? "这一桌暂时还没有关键词，换个座位或稍后再试"
            : "";
        // 归属只在「揭晓」后展示
        const reveal = !!options.withReveal;
        const chips = waiting ? [] : tuesdayOnsite.buildKeywordChips(data, resolved.word);
        const patch = {
          scene: brief,
          focusKeywords: chips,
          ...(this.data.activeKeyword && !chips.some((chip) => chip.word === this.data.activeKeyword)
            ? { activeKeyword: "", activeTopic: "" }
            : {}),
          maleSeated,
          femaleSeated,
          allSeated,
          waiting,
          waitingHint,
          noKeywords,
          keyword: resolved.word,
          keywordOwnerLabel: reveal ? resolved.ownerLabel : "",
          keywordOwnerName: reveal ? resolved.ownerName : "",
          keywordReveal: reveal && !!resolved.ownerLabel,
          revealed: reveal,
          // 只有这一桌的人（坐在这桌，或还没落座时看自己匹配的桌）才能揭晓 / 查看解读
          canViewHint:
            Number(this.data.currentSeat) === Number(seatNo) ||
            (!!data.isMySeat && !Number(this.data.currentSeat)),
          // 换关键词 / 重摇时清掉上一轮解读；同一个关键词（揭晓、轮询）保持已展开的解读
          // 特性与解读都由后台生成，直接展示后台返回的内容
          ...(options.withInterpretation
            ? { hintInterpretation: String(data.keywordInterpretation || "") }
            : resolved.word !== this.data.keyword || options.roll
              ? { hintInterpretation: "" }
              : {})
        };
        if (!options.silent) {
          patch.loading = false;
          patch.error = "";
        }
        this.setData(patch);
        this._content = data;
        return data;
      })
      .catch((err) => {
        if (!options.silent) {
          this.setData({
            loading: false,
            error: err.message || "关键词加载失败",
            keyword: ""
          });
        }
        return null;
      });
  },

  /* ---------------- 交互 ---------------- */

  /**
   * 点击座位号：
   * - 未落座 → 落座
   * - 已落座（就是这个座位）→ 离座
   * - 其它座位 → 切换落座座位
   */
  onSeatTap(e) {
    const seatNo = Number(e.currentTarget.dataset.seat);
    if (!seatNo) return;
    // 兼容旧入口：等价于点击座位（放大 + 空位自动落座）
    this.onSideSelect({ detail: { seatNo, kind: "" } });
  },

  /** 点击桌子：只放大查看，不触发落座。 */
  onTableSelect(e) {
    const seatNo = Number(e.detail && e.detail.seatNo);
    if (!seatNo) return;
    if (this.data.focusedSeatNo === seatNo) {
      this.closeFocus();
      return;
    }
    this.focusSeat(seatNo, "table");
  },

  /**
   * 点击某个座位（座位两边都可以坐：点哪边就坐哪边，先到先得）：
   * - 再次点击我已落座的那一侧 → 缩小离座
   * - 我已在这桌：点空着的对面只是查看；点有人那侧提示
   * - 该侧已被别人占用 → 只提示「已经有人」
   * - 空位 → 进入落座队列；落座成功后才放大进入该桌，失败/被抢先则不弹框
   */
  onSideSelect(e) {
    const seatNo = Number(e.detail && e.detail.seatNo);
    if (!seatNo) return;
    const side = tuesdayOnsite.normalizeSide(e.detail && e.detail.kind);
    const seat = (this.data.seatOptions || []).find((item) => item.seatNo === seatNo) || {};
    const mineHere = !!seat.occupiedByMe;
    // 再次点击我已落座的那一侧 → 缩小离座
    if (mineHere && side && side === (seat.mySide || this.data.mySide)) {
      this.onLeaveSeat();
      return;
    }
    if (isSideTaken(seat, side)) {
      this.showSeatTip("这个位置已经有人", "warn");
      return;
    }
    const conflictTip = genderConflictTip(seat, side, this.data.myGender, seat.mySide || this.data.mySide);
    if (conflictTip) {
      this.showSeatTip(conflictTip, "warn");
      return;
    }
    if (mineHere) {
      // 我已经坐在这桌：先拉最新状态
      // - 点对面且对面空着 → 换到对面（点哪个位置就坐哪个位置）
      // - 点对面但已经有人 → 提示
      return this.fetchSeats()
        .then((seats) => {
          const fresh = seats.find((item) => item.seatNo === seatNo) || {};
          if (isSideTaken(fresh, side)) {
            this.showSeatTip("这个位置已经有人", "warn");
            return null;
          }
          const freshConflict = genderConflictTip(
            fresh,
            side,
            this.data.myGender,
            fresh.mySide || this.data.mySide
          );
          if (freshConflict) {
            this.showSeatTip(freshConflict, "warn");
            return null;
          }
          this.enqueueSit(seatNo, side);
          return null;
        })
        .catch(() => null);
    }
    // 先排队，按顺序逐个处理；排队期间被别人落座的话不再弹框
    this.enqueueSit(seatNo, side);
  },

  /** 落座队列：同一时间只处理一个，后来的点击依次排队。 */
  enqueueSit(seatNo, kind) {
    this._sitQueue = this._sitQueue || [];
    this._sitQueue.push({ seatNo, kind });
    this.drainSitQueue();
  },

  drainSitQueue() {
    if (this._sitBusy) return;
    const task = (this._sitQueue || []).shift();
    if (!task) return;
    this._sitBusy = true;
    const done = task.type === "leave" ? this.doLeaveSeat() : this.processSitTask(task);
    done.then(() => {
      this._sitBusy = false;
      this.drainSitQueue();
    });
  },

  /**
   * 处理一次落座：
   * 1. 先用服务端最新座位状态复核，排队期间可能已有人落座；
   * 2. 该侧已有人 → 提示「已经有人」并取消，不进入放大弹框；
   * 3. 空位 → 落座，成功后放大进入该桌；失败同样取消并提示。
   *
   * 座位两边都可以坐：会员点哪一侧就坐哪一侧，不按性别固定左右。
   * 点桌子（未指定侧别）时不预先拦截，交给后端取空着的一侧。
   */
  processSitTask(task) {
    const seatNo = Number(task.seatNo);
    const side = tuesdayOnsite.normalizeSide(task.kind);
    return this.fetchSeats()
      .then((seats) => {
        const seat = seats.find((item) => item.seatNo === seatNo) || {};
        const mineHere = !!seat.occupiedByMe && !!seat.mySide && seat.mySide === side;
        if (isSideTaken(seat, side) && !mineHere) {
          this.showSeatTip("这个位置已经有人", "warn");
          if (this.data.focusedSeatNo === seatNo) this.closeFocus();
          return null;
        }
        const conflictTip = genderConflictTip(
          seat,
          side,
          this.data.myGender,
          seat.mySide || this.data.mySide
        );
        if (conflictTip && !mineHere) {
          this.showSeatTip(conflictTip, "warn");
          if (this.data.focusedSeatNo === seatNo) this.closeFocus();
          return null;
        }
        if (mineHere) {
          // 我已经坐在这桌：只放大查看
          this.focusSeat(seatNo, side || "table");
          return null;
        }
        return this.doSitSeat(seatNo, side).then((ok) => {
          if (ok) this.focusSeat(seatNo, side || "table");
        });
      })
      .catch(() => null);
  },

  /** 拉取最新座位清单并同步到页面（不加载关键词）。 */
  fetchSeats() {
    return api.tuesdayMatchOnsiteSeats(this.data.weekKey).then((data) => {
      if (!data || !data.ok) {
        throw new Error((data && data.error) || "现场信息加载失败");
      }
      const picker = tuesdayOnsite.buildSeatPicker(data);
      const seats = this.withMyPresence(picker.seats, picker);
      this._seatSnapshot = this.getSeatSnapshot(seats, picker.currentSeat, picker.mySeatNo);
      this.setData({
        seatOptions: seats,
        mySeatLabel: picker.mySeatLabel,
        currentSeat: picker.currentSeat,
        currentSeatLabel: picker.currentSeatLabel,
        seatLabel: picker.currentSeatLabel,
        seated: picker.currentSeat > 0,
        myGender: picker.myGender || this.data.myGender,
        activeSeat: picker.currentSeat || this.data.activeSeat
      });
      return seats;
    });
  },

  /** 轻提示（页内小字，非弹框）。 */
  showSeatTip(text, type) {
    if (this._tipTimer) clearTimeout(this._tipTimer);
    this.setData({ seatTip: text, seatTipType: type || "ok" });
    this._tipTimer = setTimeout(() => this.setData({ seatTip: "" }), 2200);
  },

  /**
   * 本地即时点亮 / 熄灭座位（乐观更新）。
   * 落座请求一发出就先点亮，不等服务端返回；随后由 refresh 校准真实状态。
   *
   * 座位两边都可以坐：点哪一侧就点亮哪一侧；同一桌换到对面时先清掉原来那侧，
   * 否则会出现左右两侧同时点亮。
   */
  patchSeatLocal(seatNo, kind, on) {
    const target = Number(seatNo) || 0;
    if (!target) return;
    const side = tuesdayOnsite.normalizeSide(kind);
    const prevSeat = Number(this.data.currentSeat) || 0;
    const prevSide = this.data.mySide || "";
    const switchingSide = on && prevSeat === target && !!prevSide && !!side && prevSide !== side;
    const seats = (this.data.seatOptions || []).map((seat) => {
      if (seat.seatNo === target) {
        if (!on) {
          return { ...seat, occupiedByMe: false, leftSeated: false, rightSeated: false, allSeated: false, mySide: "" };
        }
        let leftSeated = side === "left" ? true : tuesdayOnsite.isSeated(seat.leftSeated);
        let rightSeated = side === "right" ? true : tuesdayOnsite.isSeated(seat.rightSeated);
        // 换到对面：我原来那一侧不再是我，清掉（真实数据由 refresh 校准）
        if (switchingSide) {
          if (side === "right") leftSeated = false;
          else rightSeated = false;
        }
        return {
          ...seat,
          occupiedByMe: true,
          mySide: side || seat.mySide,
          leftSeated,
          rightSeated,
          allSeated: leftSeated && rightSeated
        };
      }
      // 同一时间只能坐一桌：其它座位上的“我”要熄灭
      if (on && seat.occupiedByMe) {
        return { ...seat, occupiedByMe: false, mySide: "" };
      }
      return seat;
    });
    const patch = {
      seatOptions: seats,
      currentSeat: on ? target : 0,
      seated: !!on,
      // 换座位时不沿用旧座位的一侧；未指定侧别时留空，等后端返回真实侧别
      mySide: on ? (prevSeat === target ? side || prevSide : side) : ""
    };
    const focused = this.data.focusedSeatNo
      ? seats.find((seat) => seat.seatNo === this.data.focusedSeatNo)
      : null;
    if (focused) patch.focusSeat = focused;
    this.setData(patch);
  },

  /**
   * 下钻放大：整桌图标从全场座位图里的位置“飞”到放大画面正中并放大，
   * 落定后交叉淡入放大画面的内容，形成一张图连续拉近的效果。
   *
   * 防重影的三条规则：
   * 1. 起飞时隐藏座位图里那张原桌（只隐藏不卸载，位置仍可测量）；
   * 2. 飞层与放大画面里的桌子使用同一套坐标基准（left/top + transform）；
   * 3. 落定时飞层与放大内容交叉淡入淡出，而不是瞬间切换。
   */
  focusSeat(seatNo, origin) {
    const seat =
      (this.data.seatOptions || []).find((item) => item.seatNo === seatNo) ||
      { seatNo, label: String(seatNo).padStart(2, "0") };
    this._focusOrigin = origin || "table";
    // 已在该桌放大画面里（例如切换对面座位）：只更新座位状态，不重播缩放
    if (this.data.focusVisible && this.data.focusedSeatNo === seatNo) {
      this.setData({ focusSeat: seat });
      this.loadSeatContent(seatNo, this.data.weekKey, { silent: true });
      return;
    }
    this.clearZoomTimers();
    this._closing = false;
    this.setData({
      focusedSeatNo: seatNo,
      focusSeat: seat,
      focused: false,
      focusVisible: true,
      sheetReady: false,
      sheetVisible: false,
      zooming: false,
      zoomLanding: false,
      zoomSourceSeat: 0,
      zoomStyle: "",
      activeKeyword: "",
      activeTopic: ""
    });
    // 先渲染放大画面的骨架，量出源/目标位置后再起飞
    wx.nextTick(() => this.playFocusZoom(seatNo));
    // 静默加载，避免 loading 守卫挡住随后的落座操作
    this.loadSeatContent(seatNo, this.data.weekKey, { silent: true });
  },

  /** 清理缩放动画的定时器，避免快速连点时旧回调把新状态覆盖。 */
  clearZoomTimers() {
    (this._zoomTimers || []).forEach((t) => clearTimeout(t));
    this._zoomTimers = [];
  },

  /** 量出座位图里的桌子与放大画面里桌位槽的位置。 */
  measureZoomPair(seatNo) {
    return new Promise((resolve) => {
      let done = false;
      const finish = (val) => {
        if (done) return;
        done = true;
        resolve(val);
      };
      // 兜底：查询异常时不让动画永远卡住
      this._zoomTimers.push(setTimeout(() => finish({ source: null, target: null }), 160));
      const query = wx.createSelectorQuery().in(this);
      query.select("#hall-table-" + seatNo).boundingClientRect();
      query.select("#focus-table").boundingClientRect();
      query.exec((res) => finish({ source: res && res[0], target: res && res[1] }));
    });
  },

  /** 飞层的几何：放大画面桌位槽是 1.9 倍缩放后的尺寸。 */
  computeZoomGeometry(source, target) {
    const scale = (target.width * 1.9) / Math.max(source.width, 1);
    const dx = target.left + target.width / 2 - (source.left + source.width / 2);
    const dy = target.top + target.height / 2 - (source.top + source.height / 2);
    return { scale, dx, dy };
  },

  /** 飞层样式：起点固定为原桌位置，位移与缩放都在 transform 上完成。 */
  zoomStyleOf(source, dx, dy, scale, transition) {
    return (
      `left: ${source.left}px; top: ${source.top}px; width: ${source.width}px; height: ${source.height}px;` +
      ` transform: translate(${dx}px, ${dy}px) scale(${scale});` +
      ` transition: ${transition};`
    );
  },

  playFocusZoom(seatNo) {
    this.measureZoomPair(seatNo).then(({ source, target }) => {
      if (!this.data.focusVisible) return;
      if (!source || !target) {
        this.settleZoom();
        return;
      }
      const { scale, dx, dy } = this.computeZoomGeometry(source, target);
      this._zoomGeo = { source, scale, dx, dy };
      // 起点 = 原桌位置：同时隐藏原桌，避免两层同时可见
      this.setData(
        {
          zooming: true,
          zoomLanding: false,
          zoomSourceSeat: seatNo,
          zoomStyle: this.zoomStyleOf(source, 0, 0, 1, "none")
        },
        () => {
          this._zoomTimers.push(
            setTimeout(() => {
              if (!this.data.focusVisible) return;
              this.setData({
                focused: true,
                zoomStyle: this.zoomStyleOf(
                  source,
                  dx,
                  dy,
                  scale,
                  "transform 460ms cubic-bezier(0.22, 0.9, 0.28, 1)"
                )
              });
              this._zoomTimers.push(setTimeout(() => this.settleZoom(), 460));
            }, 32)
          );
        }
      );
    });
  },

  /** 落定：放大画面内容淡入，飞层交叉淡出，最后撤掉飞层。 */
  settleZoom() {
    this.setData({ sheetReady: true, sheetVisible: true, zoomLanding: true });
    const geo = this._zoomGeo;
    if (geo) {
      this.setData({
        zoomStyle: this.zoomStyleOf(
          geo.source,
          geo.dx,
          geo.dy,
          geo.scale,
          "transform 460ms cubic-bezier(0.22, 0.9, 0.28, 1), opacity 200ms ease"
        )
      });
    }
    this._zoomTimers.push(
      setTimeout(() => {
        this.setData({ zooming: false, zoomLanding: false, zoomSourceSeat: 0, zoomStyle: "" });
      }, 210)
    );
  },

  /** 收起放大画面（上钻）：飞层从放大位置缩回座位图原位，落定后撤掉遮罩。 */
  closeFocus() {
    const seatNo = this.data.focusedSeatNo;
    if (!seatNo || !this.data.focusVisible || this._closing) return;
    this._closing = true;
    this.clearZoomTimers();
    this.measureZoomPair(seatNo).then(({ source, target }) => {
      const finish = () => {
        this._closing = false;
        this.setData({
          focusedSeatNo: 0,
          focusSeat: {},
          focusVisible: false,
          focused: false,
          sheetReady: false,
          sheetVisible: false,
          zooming: false,
          zoomLanding: false,
          zoomSourceSeat: 0,
          zoomStyle: "",
          activeKeyword: "",
          activeTopic: ""
        });
      };
      if (!source || !target) {
        this.setData({ focused: false, sheetReady: false, sheetVisible: false });
        setTimeout(finish, 160);
        return;
      }
      const { scale, dx, dy } = this.computeZoomGeometry(source, target);
      // 放大画面立即撤掉（不做淡出），飞层从同一位置接着缩回，两层不重叠
      this.setData(
        {
          focused: false,
          sheetReady: false,
          sheetVisible: false,
          zooming: true,
          zoomLanding: false,
          zoomSourceSeat: seatNo,
          zoomStyle: this.zoomStyleOf(source, dx, dy, scale, "none")
        },
        () => {
          this._zoomTimers.push(
            setTimeout(() => {
              this.setData({
                zoomStyle: this.zoomStyleOf(
                  source,
                  0,
                  0,
                  1,
                  "transform 420ms cubic-bezier(0.22, 0.9, 0.28, 1)"
                )
              });
              this._zoomTimers.push(setTimeout(finish, 420));
            }, 32)
          );
        }
      );
    });
  },

  /**
   * 骰子：从同桌男女双方的场次提示词里重新随机一个。
   * 传 exclude 排除当前这个词，尽量摇出不同的一个；
   * 新关键词出来后归属与解读都要重新基于它（揭晓状态会被重置）。
   */
  rollOnsiteKeyword() {
    if (this.data.rolling || this.data.waiting || !this.data.activeSeat) return;
    if (!this.data.canViewHint) {
      this.showSeatTip("这不是你的桌，不能操作", "warn");
      return;
    }
    this.setData({ rolling: true, activeKeyword: "", activeTopic: "", hintInterpretation: "" });
    return this.loadSeatContent(this.data.activeSeat, this.data.weekKey, {
      roll: true,
      exclude: this.data.keyword
    }).then((data) => {
      // 掷骰子的手感：动画播完再收起
      setTimeout(() => this.setData({ rolling: false }), 320);
      return data;
    });
  },

  /** 关键词点击：选中并展开话题，再次点击取消。 */
  onKeywordToggle(e) {
    const word = (e.detail && e.detail.word) || "";
    if (!word) return;
    if (this.data.activeKeyword === word) {
      this.setData({ activeKeyword: "", activeTopic: "" });
      return;
    }
    const item = (this.data.focusKeywords || []).find((kw) => kw.word === word) || {};
    this.setData({ activeKeyword: word, activeTopic: item.topic || "" });
  },

  /**
   * 执行落座。
   *
   * 并发保护（先到先得）：
   * - 前端由 enqueueSit / drainSitQueue 串行调用，不会两次落座交错；
   * - 后端 claim 用事务锁按「周 + 座位号」串行化，同一桌左右两侧各一个名额，
   *   后来者收到错误 → 自动取消并提示「已经有人」。
   * - 座位两边都可以坐：点哪一侧就坐哪一侧，不按性别固定左右。
   * - 不先离座：落座是覆盖我自己的那一行记录，失败也不会丢掉原座位。
   * @returns {Promise<boolean>} 是否落座成功
   */
  doSitSeat(seatNo, side) {
    this.stopSeatPolling();
    // 点哪一侧就坐哪一侧；没指定侧别（点桌子等旧入口）时交给后端取空着的一侧
    const nextSide = tuesdayOnsite.normalizeSide(side);
    this.setData({
      mySide: nextSide,
      loading: true,
      error: "",
      activeSeat: seatNo
    });
    try {
      wx.setStorageSync("onsite_my_seat_side", nextSide || "");
    } catch (e) {
      /* ignore */
    }
    // 即时点亮：先本地更新座位图，不等服务端返回
    this.patchSeatLocal(seatNo, nextSide, true);
    return api
      .tuesdayMatchOnsiteSeat(seatNo, this.data.weekKey, "sit", nextSide)
      .then((data) => {
        if (!data || !data.ok) {
          throw new Error((data && data.error) || "落座失败");
        }
        return this.refresh(seatNo).then(() => {
          const seat = (this.data.seatOptions || []).find((item) => item.seatNo === seatNo) || {};
          // 以后端确认的落座结果为准：位置被我占到才算成功，否则说明被人抢先
          if (this.data.currentSeat === seatNo && seat.occupiedByMe) {
            return true;
          }
          this.showSeatTip("这个位置已经有人", "warn");
          return false;
        });
      })
      .then((ok) => {
        this.setData({ loading: false });
        this.startSeatPolling();
        return ok;
      })
      .catch((err) => {
        // 失败：区分「位置被抢」与「同桌同性别」，其余原样提示后端文案
        const msg = err.message || "";
        const tip = /同性别|同性/.test(msg)
          ? "这一桌已有同性别的煤球，换一桌吧"
          : /有人|坐满/.test(msg)
            ? "这个位置已经有人"
            : msg || "落座失败";
        this.showSeatTip(tip, "warn");
        return this.refresh(0)
          .catch(() => null)
          .then(() => {
            this.setData({ loading: false });
            this.startSeatPolling();
            return false;
          });
      });
  },

  onLeaveSeat() {
    this._sitQueue = this._sitQueue || [];
    this._sitQueue.unshift({ type: "leave" });
    this.drainSitQueue();
  },

  /** 实际执行离座（由队列串行调用）。 */
  doLeaveSeat() {
    const seatNo = this.data.currentSeat;
    if (!seatNo) return Promise.resolve(false);
    this.stopSeatPolling();
    this.setData({ loading: true, error: "" });
    return api
      .tuesdayMatchOnsiteSeat(seatNo, this.data.weekKey, "leave")
      .then((data) => {
        if (!data || !data.ok) {
          throw new Error((data && data.error) || "离座失败");
        }
        this.setData({
          currentSeat: 0,
          currentSeatLabel: "",
          seatLabel: "未落座",
          seated: false,
          mySide: "",
          keyword: "",
          keywordOwnerLabel: "",
          keywordOwnerName: "",
          keywordReveal: false,
          revealed: false,
          waiting: true,
          waitingHint: "",
          showInterpretationModal: false
        });
        try {
          wx.removeStorageSync("onsite_my_seat_side");
        } catch (e) {
          /* ignore */
        }
        // 离座后缩小回全场座位图
        this.closeFocus();
        return this.refresh(0).then(() => true);
      })
      .then((ok) => {
        this.setData({ loading: false });
        this.startSeatPolling();
        return ok;
      })
      .catch((err) => {
        this.setData({ loading: false });
        this.showSeatTip(err.message || "离座失败", "warn");
        this.startSeatPolling();
        return false;
      });
  },

  /** 生成稳定快照：纳入座位占用、本人落座位置与侧别。 */
  getSeatSnapshot(seats, currentSeat, mySeatNo) {
    return JSON.stringify({
      currentSeat: Number(currentSeat) || 0,
      mySeatNo: Number(mySeatNo) || 0,
      mySide: this.data.mySide || "",
      seats: (seats || []).map((seat) => ({
        seatNo: Number(seat.seatNo) || 0,
        leftSeated: tuesdayOnsite.isSeated(seat.leftSeated),
        rightSeated: tuesdayOnsite.isSeated(seat.rightSeated),
        allSeated: tuesdayOnsite.isSeated(seat.allSeated),
        occupiedByMe: !!seat.occupiedByMe,
        mySide: seat.mySide || ""
      })).sort((a, b) => a.seatNo - b.seatNo)
    });
  },

  /** 静默轮询；快照未变化时不触发页面更新。 */
  refresh(seatNo) {
    if (this._refreshing) {
      // 有在途请求时排队等待，结束后再拉取一次，避免并发请求互相覆盖
      return (this._refreshPromise || Promise.resolve(null)).then(() =>
        this.refresh(seatNo)
      );
    }
    this._refreshing = true;
    const weekKey = this.data.weekKey;
    const previousSeat = Number(this.data.currentSeat) || 0;
    const wasRevealed = this.data.revealed;
    const run = api
      .tuesdayMatchOnsiteSeats(weekKey)
      .then((data) => {
        if (!data || !data.ok) return null;
        const picker = tuesdayOnsite.buildSeatPicker(data);
        // 合并我本人所在座位的落座状态（按我实际坐的一侧兜底）
        const seats = this.withMyPresence(picker.seats, picker);
        const active = Number(seatNo || picker.currentSeat || picker.mySeatNo || 0);
        const previousSeats = this.data.seatOptions || [];
        const oldActive = previousSeats.find((item) => item.seatNo === active) || {};
        const newActive = seats.find((item) => item.seatNo === active) || {};
        const snapshot = this.getSeatSnapshot(seats, picker.currentSeat, picker.mySeatNo);
        const changed = snapshot !== this._seatSnapshot;
        // 用本次返回的最新数据判断占用变化，不要比较尚未 setData 的旧 data
        const activeSeatPresenceChanged =
          tuesdayOnsite.isSeated(oldActive.leftSeated) !== tuesdayOnsite.isSeated(newActive.leftSeated) ||
          tuesdayOnsite.isSeated(oldActive.rightSeated) !== tuesdayOnsite.isSeated(newActive.rightSeated) ||
          !!oldActive.occupiedByMe !== !!newActive.occupiedByMe;
        const seatChanged = previousSeat !== picker.currentSeat;
        const focusSeat = this.data.focusedSeatNo
          ? seats.find((item) => item.seatNo === this.data.focusedSeatNo) || this.data.focusSeat
          : null;
        const focusChanged =
          !!focusSeat &&
          !!this.data.focusSeat &&
          (!!focusSeat.leftSeated !== !!this.data.focusSeat.leftSeated ||
            !!focusSeat.rightSeated !== !!this.data.focusSeat.rightSeated ||
            !!focusSeat.occupiedByMe !== !!this.data.focusSeat.occupiedByMe ||
            !!focusSeat.allSeated !== !!this.data.focusSeat.allSeated);
        if (changed) {
          this._seatSnapshot = snapshot;
          this.setData({
            seatOptions: seats,
            mySeatLabel: picker.mySeatLabel,
            currentSeat: picker.currentSeat,
            currentSeatLabel: picker.currentSeatLabel,
            seatLabel: picker.currentSeatLabel,
            activeSeat: active,
            seated: picker.currentSeat > 0,
            mySide: picker.mySide || this.data.mySide,
            myGender: picker.myGender || this.data.myGender,
            // 落座状态以随后加载的关键词接口为准，这里不覆盖，避免刚拿到的关键词被清空
            maleSeated: tuesdayOnsite.isSeated(newActive.maleSeated),
            femaleSeated: tuesdayOnsite.isSeated(newActive.femaleSeated),
            allSeated: tuesdayOnsite.isSeated(newActive.allSeated),
            ...(focusSeat ? { focusSeat } : {})
          });
        }
        if (active && (seatChanged || activeSeatPresenceChanged || changed || focusChanged)) {
          return this.loadSeatContent(active, weekKey, {
            withReveal: wasRevealed,
            silent: true,
            // 轮询也不能换掉屏幕上正在展示的关键词
            keyword: Number(active) === Number(this.data.activeSeat) ? this.data.keyword : ""
          });
        }
        return null;
      })
      .catch(() => null)
      .then((result) => {
        this._refreshing = false;
        this._refreshPromise = null;
        return result;
      });
    this._refreshPromise = run;
    return run;
  },

  /** 揭晓这是谁的关键词：重新拉取带归属的数据，并保留当前展示的关键词 */
  revealOnsiteOwners() {
    if (this.data.revealed || this.data.loading || !this.data.keyword) return;
    if (!this.data.canViewHint) {
      this.showSeatTip("这不是你的桌，不能揭晓", "warn");
      return;
    }
    return this.loadSeatContent(this.data.activeSeat, this.data.weekKey, {
      withReveal: true,
      keyword: this.data.keyword
    });
  },

  /** 查看解读：直接在上方提示卡里展开（不弹框），解读必须是屏幕上这个提示词的主人的 */
  openOnsiteInterpretation() {
    if (!this.data.keyword) {
      this.showSeatTip("解读加载中，请稍候", "warn");
      return;
    }
    if (!this.data.canViewHint) {
      this.showSeatTip("这不是你的桌，不能查看解读", "warn");
      return;
    }
    if (this.data.hintInterpretation) {
      this.setData({ hintInterpretation: "" });
      return;
    }
    api
      .tuesdayMatchOnsiteSeatContent(this.data.activeSeat, this.data.weekKey, {
        withInterpretation: true,
        keyword: this.data.keyword
      })
      .then((data) => {
        if (!data || !data.ok) {
          throw new Error((data && data.error) || "解读加载失败");
        }
        this._content = data;
        this.setData({
          hintInterpretation: String(data.keywordInterpretation || "这个特性的解读还在准备中。")
        });
      })
      .catch((err) => this.showSeatTip(err.message || "解读加载失败", "warn"));
  },

  closeOnsiteInterpretation() {
    this.setData({ showInterpretationModal: false });
  },

  /** 阻止弹框内部点击冒泡到遮罩 */
  noop() {},

  startSeatPolling() {
    this.stopSeatPolling();
    this._seatPollTimer = setInterval(() => {
      this.refresh(this.data.activeSeat || 0);
    }, 5000);
  },
  stopSeatPolling() {
    if (this._seatPollTimer) {
      clearInterval(this._seatPollTimer);
      this._seatPollTimer = null;
    }
  },
  onUnload() {
    this.stopSeatPolling();
    this.clearZoomTimers();
  },
  /** 返回上一页（匹配页） */
  goBack() {
    const pages = getCurrentPages();
    if (pages.length > 1) {
      wx.navigateBack();
      return;
    }
    wx.redirectTo({ url: "/packageFriday/pages/matching/matching" });
  }
});