const heartpick = require("../../utils/heartpick");
const theme = require("../../utils/theme");
const session = require("../../utils/session");
const nav = require("../../utils/nav");
const authState = require("../../utils/auth-state");

const FORCE_AUTH_SHEET_KEY = "coal_force_auth_sheet";

const GATE_COPY = {
  loading: {
    kicker: "COAL PARTNER",
    title: "煤球伙伴",
    desc: "正在检查本场状态…",
    tips: []
  },
  no_event: {
    kicker: "COAL PARTNER",
    title: "暂无开放场次",
    desc: "请通过活动现场二维码进入，或等主理人开启本场选伙伴后再来。",
    tips: [
      "现场选伙伴需扫描本场二维码",
      "二维码会带上活动编号",
      "有疑问可联系活动主理人"
    ]
  },
  not_active: {
    kicker: "COAL PARTNER",
    title: "选伙伴尚未开始",
    desc: "本场煤球伙伴还没开放，请先听主理人安排，开放后再进入填写。",
    tips: [
      "等主理人宣布「开始选伙伴」",
      "准备好胸前编号（需已登录）",
      "开放后可从首页「煤球伙伴」进入"
    ]
  },
  closed: {
    kicker: "COAL PARTNER",
    title: "本场选伙伴已结束",
    desc: "填写通道已关闭。若你已提交过，可稍后由主理人同步匹配结果。",
    tips: [
      "未提交的编号无法再补填",
      "已提交的结果以主理人通知为准",
      "可先完善会员资料，方便接收通知"
    ]
  },
  error: {
    kicker: "COAL PARTNER",
    title: "暂时进不去",
    desc: "网络或服务异常，请稍后刷新再试。",
    tips: ["检查网络连接", "稍后再点「重新输入活动 ID」", "持续失败请联系主理人"]
  }
};

Page({
  data: {
    pageStyle: "",
    uiTheme: theme.getUiTheme(),
    navStyle: "",
    coalBallImage: theme.getCoalBallImage(theme.getThemeColor()),
    needEventEntry: true,
    draftEventId: "",
    eventIdError: "",
    entryBusy: false,
    phoneMasked: "",
    eventId: "",
    gateKind: "",
    gateKicker: GATE_COPY.loading.kicker,
    gateTitle: GATE_COPY.loading.title,
    gateDesc: GATE_COPY.loading.desc,
    gateTips: GATE_COPY.loading.tips,
    loading: false,
    locked: false,
    step: 1,
    eventTitle: "",
    maxPick: 3,
    maxPeople: 24,
    maleCount: 12,
    canSelect: true,
    windowBanner: "",
    windowClosed: false,
    myNumber: "",
    gender: "",
    phone: "",
    genderHint: "",
    genderHintWarn: false,
    error1: "",
    error2: "",
    error3: "",
    step1BtnText: "确认并下一步",
    step1Busy: false,
    picks: [],
    numberCells: [],
    pickHint: "请选择异性编号",
    pickCount: 0,
    vibeTags: [],
    selectedVibeIds: [],
    step2Ready: false,
    confirmSummary: {},
    submitBusy: false,
    doneIcon: "🎉",
    doneTitle: "提交成功",
    doneSubtitle: "你的选择已记录",
    doneFrom: "",
    doneGender: "",
    donePicksText: "",
    donePickList: [],
    doneLockHint: false
  },

  _config: null,
  _eventMeta: null,
  _countdownTimer: null,
  _configTimer: null,
  _presetTimer: null,
  _activePreset: null,
  _boundPhone: null,
  _pendingSubmission: null,
  _bindMemberAttempted: false,

  onLoad(options) {
    nav.syncNavBar(this);
    const color = theme.getThemeColor();
    const fromQuery = String((options && options.event) || "").trim();
    if (fromQuery) {
      heartpick.rememberEventId(fromQuery);
      try {
        wx.setStorageSync("heartpick_pending_event", fromQuery);
      } catch (e) {}
    }
    this.setData({
      pageStyle: theme.toPageStyle(color),
      uiTheme: theme.getUiTheme(),
      coalBallImage: theme.getCoalBallImage(color),
      needEventEntry: true,
      loading: false,
      gateKind: "",
      draftEventId: "",
      eventIdError: "",
      entryBusy: false,
      eventId: ""
    });
    this.syncLoginPhone();
  },

  onShow() {
    const color = theme.syncPageTheme(this);
    this.setData({
      pageStyle: theme.toPageStyle(color),
      uiTheme: theme.getUiTheme(),
      coalBallImage: theme.getCoalBallImage(color)
    });
    nav.syncNavBar(this);
    this.syncLoginPhone();
    if (!this.ensureLoggedInOrGoProfile()) {
      return;
    }
    this.tryOpenPendingOrRememberedEvent();
  },

  goBack() {
    const pages = getCurrentPages();
    if (pages.length > 1) {
      wx.navigateBack({ delta: 1 });
      return;
    }
    wx.switchTab({ url: "/pages/home/home" });
  },

  /** 未登录则跳转「我的」并弹出微信登录 */
  ensureLoggedInOrGoProfile() {
    const phone = session.normalizePhone(session.getPhone());
    if (authState.isLoggedIn() && /^1\d{10}$/.test(phone)) {
      return true;
    }
    try {
      wx.setStorageSync(FORCE_AUTH_SHEET_KEY, "1");
    } catch (e) {}
    wx.switchTab({ url: "/pages/profile/profile" });
    return false;
  },

  tryOpenPendingOrRememberedEvent() {
    if (this.data.locked || this.data.loading || this.data.entryBusy) {
      return;
    }
    const pending = heartpick.consumePendingEventId();
    if (pending) {
      this.enterWithEventId(pending);
    }
  },

  goProfileForLogin() {
    try {
      wx.setStorageSync(FORCE_AUTH_SHEET_KEY, "1");
    } catch (e) {}
    wx.switchTab({ url: "/pages/profile/profile" });
  },

  onUnload() {
    this.clearTimers();
  },

  syncLoginPhone() {
    const phone = session.getPhone() || "";
    this._boundPhone = phone || null;
    this.setData({
      phone,
      phoneMasked: heartpick.maskPhone(phone)
    });
  },

  showGate(kind, descOverride) {
    const copy = GATE_COPY[kind] || GATE_COPY.error;
    this.setData({
      loading: false,
      needEventEntry: false,
      gateKind: kind,
      gateKicker: copy.kicker,
      gateTitle: copy.title,
      gateDesc: descOverride || copy.desc,
      gateTips: copy.tips || []
    });
  },

  clearGate() {
    this.setData({
      loading: false,
      gateKind: "",
      gateTips: []
    });
  },

  onDraftEventIdInput(e) {
    this.setData({
      draftEventId: String((e.detail && e.detail.value) || ""),
      eventIdError: ""
    });
  },

  onConfirmEventId() {
    if (this.data.entryBusy) return;
    this.syncLoginPhone();
    if (!this.ensureLoggedInOrGoProfile()) {
      return;
    }
    const eventId = heartpick.normalizeEventIdInput(this.data.draftEventId);
    if (!eventId) {
      this.setData({ eventIdError: "请输入线下活动 ID" });
      return;
    }
    this.enterWithEventId(eventId);
  },

  /** 扫现场二维码：解析 URL 末尾参数为活动 ID 并自动进入 */
  onScanEventQr() {
    if (this.data.entryBusy) return;
    this.syncLoginPhone();
    if (!this.ensureLoggedInOrGoProfile()) {
      return;
    }
    wx.scanCode({
      onlyFromCamera: false,
      scanType: ["qrCode"],
      success: (res) => {
        // 普通链接码在 result；小程序码可能在 path
        const candidates = [res && res.result, res && res.path].filter(Boolean);
        let eventId = "";
        for (let i = 0; i < candidates.length; i += 1) {
          eventId = heartpick.parseEventIdFromScan(candidates[i]);
          if (eventId) break;
        }
        if (!eventId) {
          this.setData({
            eventIdError: "未识别到活动 ID，请扫描含 event= 的现场二维码"
          });
          return;
        }
        this.setData({ draftEventId: eventId, eventIdError: "" });
        this.enterWithEventId(eventId);
      },
      fail: (err) => {
        const msg = String((err && err.errMsg) || "");
        if (/cancel/i.test(msg)) return;
        this.setData({ eventIdError: "扫码失败，请重试或联系主理人" });
      }
    });
  },

  enterWithEventId(rawId) {
    if (this.data.entryBusy) return;
    const eventId = heartpick.normalizeEventIdInput(rawId);
    if (!eventId) {
      this.setData({ eventIdError: "请输入线下活动 ID" });
      return;
    }
    this.setData({ entryBusy: true, eventIdError: "", draftEventId: eventId });
    heartpick
      .verifyEventActive(eventId)
      .then((verified) => {
        const canonicalId = (verified && verified.eventId) || eventId;
        heartpick.rememberEventId(canonicalId);
        this.setData({ eventId: canonicalId, draftEventId: canonicalId, entryBusy: false });
        this.bootstrap(canonicalId);
      })
      .catch((err) => {
        let msg = (err && err.message) || "线下活动 ID 不正确或不存在";
        if (err && err.code === "INVALID_EVENT") {
          msg = "线下活动 ID 不正确或不存在";
        } else if (err && err.code === "CLOSED") {
          msg = "本场选伙伴尚未开放或已结束，无法进入";
        } else if (
          err &&
          (err.code === "SELECT_DEADLINE_PASSED" || err.code === "SELECT_WINDOW_CLOSED")
        ) {
          msg = err.message || "活动填写已截止，无法进入";
        }
        this.setData({ entryBusy: false, eventIdError: msg });
      });
  },

  backToEventEntry() {
    this.clearTimers();
    this._config = null;
    this._eventMeta = null;
    this._activePreset = null;
    this._bindMemberAttempted = false;
    this.setData({
      needEventEntry: true,
      loading: false,
      gateKind: "",
      entryBusy: false,
      eventIdError: "",
      locked: false,
      step: 1,
      draftEventId: "",
      eventId: "",
      error1: "",
      error2: "",
      error3: "",
      windowBanner: "",
      windowClosed: false,
      canSelect: true,
      doneLockHint: false
    });
    this.syncLoginPhone();
  },

  /** 填写截止后强制回到入口，不允许停留在结果页 */
  exitClosedSelectToEntry() {
    if (this.data.needEventEntry && !this.data.eventId && !this.data.locked) {
      return;
    }
    const byDeadline = this._eventMeta && this._eventMeta.closedReason === "deadline";
    const msg = byDeadline
      ? "活动填写已截止，无法进入"
      : "本场选伙伴已截止，无法进入";
    this.backToEventEntry();
    this.setData({
      eventIdError: msg
    });
  },

  isSelectWindowOpen() {
    return !!(this._eventMeta && this._eventMeta.canSelect);
  },

  onRetryGate() {
    this.backToEventEntry();
  },

  clearTimers() {
    if (this._countdownTimer) clearInterval(this._countdownTimer);
    if (this._configTimer) clearInterval(this._configTimer);
    if (this._presetTimer) clearTimeout(this._presetTimer);
    this._countdownTimer = null;
    this._configTimer = null;
    this._presetTimer = null;
  },

  bootstrap(eventId) {
    this.setData({
      loading: true,
      needEventEntry: false,
      gateKind: "",
      gateKicker: GATE_COPY.loading.kicker,
      gateTitle: GATE_COPY.loading.title,
      gateDesc: GATE_COPY.loading.desc,
      gateTips: []
    });
    heartpick
      .verifyEventActive(eventId)
      .then(() => heartpick.fetchConfig(eventId))
      .then((config) => {
        this._config = {
          maxPeople: config.maxPeople || 24,
          maxPick: config.maxPick || 3,
          maleCount: config.maleCount || 12,
          title: config.title || eventId,
          selectDurationHours: config.selectDurationHours || 4,
          canSelect: config.canSelect !== false
        };
        this._eventMeta = {
          canSelect: config.canSelect !== false,
          selectDurationHours: config.selectDurationHours || 4,
          selectMsLeft: config.selectMsLeft ?? 0,
          selectDeadline: config.selectDeadline || null,
          closedReason: config.closedReason || null
        };
        const saved = heartpick.getLocalBind(eventId);
        this.syncLoginPhone();
        const phone = this._boundPhone || session.getPhone() || "";
        const myNumber = saved && saved.from ? String(saved.from) : "";
        this._boundPhone = phone || null;
        this.clearGate();
        this.setData({
          needEventEntry: false,
          eventId,
          eventTitle: this._config.title,
          maxPick: this._config.maxPick,
          maxPeople: this._config.maxPeople,
          maleCount: this._config.maleCount,
          canSelect: this._eventMeta.canSelect,
          myNumber,
          phone,
          phoneMasked: heartpick.maskPhone(phone),
          step1BtnText: "确认并下一步"
        });
        if (!this.isSelectWindowOpen()) {
          this.exitClosedSelectToEntry();
          return;
        }
        this.updateWindowBanner();
        this.updateGenderHint();
        this.startCountdown();
        this.startConfigPoll();
        if (myNumber) this.schedulePresetLookup();
      })
      .catch((err) => {
        if (err && err.code === "INVALID_EVENT") {
          this.backToEventEntry();
          this.setData({
            draftEventId: eventId,
            eventIdError: (err && err.message) || "活动二维码无效或不存在"
          });
          return;
        }
        if (
          err &&
          (err.code === "SELECT_DEADLINE_PASSED" || err.code === "SELECT_WINDOW_CLOSED")
        ) {
          this.backToEventEntry();
          this.setData({
            draftEventId: eventId,
            eventIdError: err.message || "活动填写已截止，无法进入"
          });
          return;
        }
        if (err && err.code === "CLOSED") {
          this.showGate("closed");
          return;
        }
        if (err && err.code === "NOT_ACTIVE") {
          this.showGate("not_active");
          return;
        }
        this.showGate("error", (err && err.message) || GATE_COPY.error.desc);
      });
  },

  updateWindowBanner() {
    const banner = heartpick.buildWindowBanner(this._eventMeta, this._config);
    this.setData({
      windowBanner: banner.text,
      windowClosed: banner.closed,
      canSelect: !!(this._eventMeta && this._eventMeta.canSelect),
      step1BtnText:
        this.data.locked || this.data.step1Busy
          ? this.data.step1BtnText
          : "确认并下一步"
    });
  },

  startCountdown() {
    if (this._countdownTimer) clearInterval(this._countdownTimer);
    this.updateWindowBanner();
    this._countdownTimer = setInterval(() => {
      if (!this._eventMeta) return;
      this._eventMeta.selectMsLeft = Math.max(0, (this._eventMeta.selectMsLeft || 0) - 1000);
      if (this._eventMeta.selectMsLeft <= 0) {
        this._eventMeta.canSelect = false;
        if (this._config) this._config.canSelect = false;
        if (!this._eventMeta.closedReason) {
          const dl = this._eventMeta.selectDeadline
            ? new Date(this._eventMeta.selectDeadline).getTime()
            : null;
          this._eventMeta.closedReason = dl && Date.now() >= dl ? "deadline" : "window";
        }
        this.exitClosedSelectToEntry();
        return;
      }
      this.updateWindowBanner();
    }, 1000);
  },

  startConfigPoll() {
    if (this._configTimer) clearInterval(this._configTimer);
    this._configTimer = setInterval(() => {
      if (!this.data.eventId) return;
      heartpick
        .fetchConfig(this.data.eventId)
        .then((cfg) => {
          if (!this._eventMeta || !this._config) return;
          this._eventMeta.selectMsLeft = cfg.selectMsLeft ?? this._eventMeta.selectMsLeft;
          this._eventMeta.canSelect = cfg.canSelect !== false;
          this._eventMeta.selectDurationHours =
            cfg.selectDurationHours || this._eventMeta.selectDurationHours;
          this._eventMeta.selectDeadline = cfg.selectDeadline ?? this._eventMeta.selectDeadline;
          this._eventMeta.closedReason = cfg.closedReason ?? this._eventMeta.closedReason;
          this._config.canSelect = this._eventMeta.canSelect;
          if (!this._eventMeta.canSelect) {
            this.exitClosedSelectToEntry();
            return;
          }
          this.updateWindowBanner();
        })
        .catch(() => {});
    }, 60000);
  },

  onNumberInput(e) {
    if (this.data.locked) return;
    const myNumber = String(e.detail.value || "").replace(/\D/g, "").slice(0, 3);
    this.setData({ myNumber, error1: "" });
    this.updateGenderHint();
    this.schedulePresetLookup();
  },

  onGenderTap(e) {
    if (this.data.locked) return;
    const gender = e.currentTarget.dataset.gender;
    this.setData({ gender, error1: "" });
    this.updateGenderHint();
  },

  applyGenderSelection(g) {
    this.setData({ gender: g });
    this.updateGenderHint();
  },

  updateGenderHint() {
    const config = this._config || { maleCount: 12, maxPeople: 24 };
    const num = parseInt(this.data.myNumber, 10);
    if (isNaN(num) || num < 1 || num > config.maxPeople) {
      this.setData({
        genderHint: `男生编号 1～${config.maleCount}，女生 ${config.maleCount + 1}～${config.maxPeople}`,
        genderHintWarn: false
      });
      return;
    }
    const expected = heartpick.genderOfNumber(num, config);
    const gender = this.data.gender;
    if (this._activePreset && this._activePreset.from === num) {
      const presetG = this._activePreset.gender || expected;
      this.setData({
        genderHint: `编号 ${num} 已预设，将自动验证 · 性别【${presetG}】`,
        genderHintWarn: !!(gender && gender !== presetG)
      });
      return;
    }
    this.setData({
      genderHint: `编号 ${num} 应为【${expected}生】`,
      genderHintWarn: !!(gender && gender !== expected)
    });
  },

  schedulePresetLookup() {
    if (this._presetTimer) clearTimeout(this._presetTimer);
    const num = parseInt(this.data.myNumber, 10);
    if (isNaN(num) || num < 1) {
      this._activePreset = null;
      this.updateGenderHint();
      return;
    }
    this._presetTimer = setTimeout(() => this.applyNumberPreset(num), 250);
  },

  applyNumberPreset(num) {
    if (this.data.locked || isNaN(num) || num < 1) return;
    heartpick.lookupNumberPreset(this.data.eventId, num).then((preset) => {
      if (!preset || parseInt(this.data.myNumber, 10) !== num) return;
      this._activePreset = preset;
      if (preset.gender) this.applyGenderSelection(preset.gender);
      this.updateGenderHint();
    });
  },

  presetPhoneMismatchMessage(phone) {
    if (!this._activePreset || !this._activePreset.phone || !/^1\d{10}$/.test(phone || "")) {
      return null;
    }
    if (this._activePreset.phone !== phone) {
      return `该编号已预设其他账号，请核对当前登录账号`;
    }
    return null;
  },

  onStep1() {
    if (this.data.locked || this.data.step1Busy) return;
    this.syncLoginPhone();
    const config = this._config;
    const num = parseInt(this.data.myNumber, 10);
    const phone = String(this._boundPhone || session.getPhone() || "").replace(/\s/g, "");
    const gender = this.data.gender;

    if (isNaN(num) || num < 1 || num > config.maxPeople) {
      this.setData({ error1: `请输入 1～${config.maxPeople} 的编号` });
      return;
    }
    if (!gender) {
      this.setData({ error1: "请选择性别" });
      return;
    }
    if (gender !== heartpick.genderOfNumber(num, config)) {
      this.setData({ error1: `编号 ${num} 是${heartpick.genderOfNumber(num, config)}生，请核对` });
      return;
    }
    if (!/^1\d{10}$/.test(phone)) {
      this.setData({ error1: "请先在「我的」完成登录" });
      return;
    }
    const presetPhoneErr = this.presetPhoneMismatchMessage(phone);
    if (presetPhoneErr) {
      this.setData({ error1: presetPhoneErr });
      return;
    }

    this.setData({ error1: "", step1Busy: true, step1BtnText: "验证中…" });
    this._boundPhone = phone;

    heartpick
      .claimNumber(this.data.eventId, num, phone, gender)
      .then((claim) => {
        heartpick.saveLocalBind(this.data.eventId, num, phone);
        if (!config.canSelect || !(this._eventMeta && this._eventMeta.canSelect)) {
          this.exitClosedSelectToEntry();
          return;
        }
        if (claim.submitted && claim.submission) {
          heartpick.saveLocalDone(this.data.eventId, claim.submission);
          this.lockForm(claim.submission, true);
          return;
        }
        this.setData({
          step1Busy: false,
          step1BtnText: "确认并下一步",
          picks: [],
          pickCount: 0,
          step: 2,
          error2: ""
        });
        this.buildGrid(num, gender);
        this.updateStep2Ready();
      })
      .catch((e) => {
        this.setData({
          error1: e.message || "绑定失败",
          step1Busy: false,
          step1BtnText: "确认并下一步"
        });
      });
  },

  checkAlreadySubmitted(num, phone) {
    const usePhone = phone || this._boundPhone;
    if (!/^1\d{10}$/.test(String(usePhone || "").replace(/\s/g, ""))) {
      return Promise.resolve(false);
    }
    if (!this.isSelectWindowOpen()) {
      this.exitClosedSelectToEntry();
      return Promise.resolve(false);
    }
    return heartpick.checkStatus(this.data.eventId, num, usePhone).then((status) => {
      if (!this.isSelectWindowOpen()) {
        this.exitClosedSelectToEntry();
        return false;
      }
      if (status.submitted && status.submission) {
        heartpick.saveLocalDone(this.data.eventId, status.submission);
        this.lockForm(status.submission, true);
        return true;
      }
      const local = heartpick.getLocalDone(this.data.eventId);
      if (local && local.from === num) {
        heartpick.clearLocalDone(this.data.eventId);
      }
      return false;
    });
  },

  buildGrid(myNumber, gender) {
    const config = this._config;
    const myG = gender || heartpick.genderOfNumber(myNumber, config);
    const cells = [];
    for (let i = 1; i <= config.maxPeople; i++) {
      const g = heartpick.genderOfNumber(i, config);
      const isMale = g === "男";
      let state = "pickable";
      if (i === myNumber) state = "self";
      else if (g === myG) state = "blocked";
      cells.push({
        num: i,
        gender: g,
        isMale,
        state,
        selected: false,
        disabled: state !== "pickable"
      });
    }
    this.setData({
      numberCells: cells,
      pickHint: `请选择想结识的${myG === "男" ? "女生" : "男生"}编号`
    });
  },

  onTogglePick(e) {
    if (this.data.locked) return;
    const n = parseInt(e.currentTarget.dataset.num, 10);
    const cell = (this.data.numberCells || []).find((c) => c.num === n);
    if (cell && cell.disabled) return;
    const myNumber = parseInt(this.data.myNumber, 10);
    if (!heartpick.canPick(myNumber, n, this._config)) return;
    let picks = this.data.picks.slice();
    const idx = picks.indexOf(n);
    if (idx >= 0) {
      picks.splice(idx, 1);
    } else {
      if (picks.length >= this._config.maxPick) {
        this.setData({ error2: `最多选 ${this._config.maxPick} 个` });
        return;
      }
      picks.push(n);
    }
    const numberCells = this.data.numberCells.map((cell) => ({
      ...cell,
      selected: picks.includes(cell.num)
    }));
    this.setData({
      picks,
      pickCount: picks.length,
      numberCells,
      error2: "",
      step2Ready: picks.length > 0
    });
  },

  onRemovePick(e) {
    const n = parseInt(e.currentTarget.dataset.num, 10);
    this.onTogglePick({ currentTarget: { dataset: { num: n } } });
  },

  updateStep2Ready() {
    this.setData({
      step2Ready: this.data.picks.length > 0
    });
  },

  onBackTo1() {
    if (this.data.locked) return;
    this.setData({ step: 1, error1: "" });
  },

  onStep2Next() {
    if (!this.data.picks.length) {
      this.setData({ error2: "请至少选择 1 个" });
      return;
    }
    const sorted = this.data.picks.slice().sort((a, b) => a - b);
    this.setData({
      error2: "",
      step: 3,
      confirmSummary: {
        from: this.data.myNumber,
        gender: this.data.gender,
        picksText: sorted.join("、"),
        tagsText: ""
      }
    });
  },

  onBackTo2() {
    if (this.data.locked) return;
    this.setData({ step: 2 });
  },

  onSubmit() {
    if (this.data.locked || this.data.submitBusy) return;
    const sorted = this.data.picks.slice().sort((a, b) => a - b);
    this.setData({ submitBusy: true, error3: "" });
    heartpick
      .submit({
        eventId: this.data.eventId,
        from: parseInt(this.data.myNumber, 10),
        gender: this.data.gender,
        picks: sorted,
        vibeTags: [],
        phone: this._boundPhone
      })
      .then((result) => {
        const sub = result.submission || {
          from: parseInt(this.data.myNumber, 10),
          picks: sorted,
          gender: this.data.gender,
          memberLink: { phone: this._boundPhone }
        };
        heartpick.saveLocalDone(this.data.eventId, sub);
        this.setData({ submitBusy: false });
        this.lockForm(sub, false);
      })
      .catch((e) => {
        if (e.code === "ALREADY_SUBMITTED") {
          const sub =
            e.submission ||
            (e.response && e.response.submission) || {
              from: parseInt(this.data.myNumber, 10),
              picks: sorted,
              gender: this.data.gender
            };
          heartpick.saveLocalDone(this.data.eventId, sub);
          this.lockForm(sub, true);
          return;
        }
        if (
          e.code === "SELECT_DEADLINE_PASSED" ||
          e.code === "EVENT_CLOSED" ||
          e.code === "SELECT_WINDOW_CLOSED"
        ) {
          if (this._eventMeta) {
            this._eventMeta.canSelect = false;
            if (e.code === "SELECT_DEADLINE_PASSED") {
              this._eventMeta.closedReason = "deadline";
            } else if (!this._eventMeta.closedReason) {
              this._eventMeta.closedReason = "window";
            }
          }
          this.exitClosedSelectToEntry();
          return;
        }
        let msg = e.message || "提交失败";
        if (e.code === "GENDER_MISMATCH") {
          msg = e.message || "资料性别与所选不一致，请核对";
        }
        this.setData({
          error3: msg,
          submitBusy: false
        });
      });
  },

  lockForm(submission, alreadyDone) {
    if (!this.isSelectWindowOpen()) {
      this.exitClosedSelectToEntry();
      return;
    }
    this._pendingSubmission = submission;
    this._bindMemberAttempted = false;
    const picks = (submission.picks || []).slice().sort((a, b) => a - b);
    const picksText = picks.join("、");
    const phone =
      (submission.memberLink && submission.memberLink.phone) ||
      this._boundPhone ||
      session.getPhone() ||
      "";
    this._boundPhone = phone || this._boundPhone;
    this.setData({
      locked: true,
      step: 0,
      myNumber: String(submission.from),
      phone,
      phoneMasked: heartpick.maskPhone(phone),
      doneIcon: alreadyDone ? "✓" : "🎉",
      doneTitle: alreadyDone ? "已完成选择" : "提交成功",
      doneSubtitle: alreadyDone
        ? "该编号已提交，无法修改选择"
        : "感谢参与，祝遇见合拍的煤球伙伴",
      doneFrom: submission.from,
      doneGender: submission.gender || heartpick.genderOfNumber(submission.from, this._config),
      donePicksText: picksText || "—",
      donePickList: picks,
      doneLockHint: !!alreadyDone,
      step1Busy: false,
      submitBusy: false
    });
    this.trySilentBindMember(submission);
    if (!alreadyDone) {
      wx.vibrateShort({ type: "medium" });
    }
    // 结果页也继续监听截止，到期后退出回入口
    this.startCountdown();
    this.startConfigPoll();
  },

  /** 后台静默关联会员，页面不展示资料模块 */
  trySilentBindMember(submission) {
    const phone = String(this._boundPhone || session.getPhone() || "").replace(/\s/g, "");
    if (
      !phone ||
      !/^1\d{10}$/.test(phone) ||
      !submission ||
      !submission.from ||
      !this.data.eventId ||
      this._bindMemberAttempted
    ) {
      return;
    }
    this._bindMemberAttempted = true;
    heartpick
      .bindMemberByPhone(this.data.eventId, submission.from, phone)
      .then((json) => {
        const sub = json && json.submission;
        if (sub) {
          heartpick.saveLocalDone(this.data.eventId, sub);
          this._pendingSubmission = sub;
        }
      })
      .catch(() => {});
  },

  goProfile() {
    this.goProfileForLogin();
  }
});
