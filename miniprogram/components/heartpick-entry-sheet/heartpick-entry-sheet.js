const heartpick = require("../../utils/heartpick");
const theme = require("../../utils/theme");
const session = require("../../utils/session");
const authState = require("../../utils/auth-state");

const FORCE_AUTH_SHEET_KEY = "coal_force_auth_sheet";
const LEAVE_MS = 320;
/** 键盘顶起后额外留白，保证「进入选伙伴」按钮露在键盘上方 */
const KEYBOARD_EXTRA_LIFT_PX = 12;

Component({
  properties: {
    show: {
      type: Boolean,
      value: false
    }
  },

  data: {
    visible: false,
    anim: "",
    sheetStyle: "",
    maskPadStyle: "",
    draftEventId: "",
    eventIdError: "",
    entryBusy: false,
    keyboardHeight: 0,
    keyboardOpen: false
  },

  observers: {
    show(val) {
      if (val) {
        this.openSheet();
      } else if (this.data.visible) {
        this.hideSheet(false);
      }
    }
  },

  lifetimes: {
    attached() {
      this.setData({ sheetStyle: theme.toPageStyle(theme.getThemeColor()) });
      // 主题切换时弹层立即换肤
      this._unsubscribeTheme = theme.subscribe((snap) => {
        this.setData({ sheetStyle: snap.paletteStyle });
      });
      this._onKeyboardHeight = (res) => {
        const h = Math.max(0, Number(res && res.height) || 0);
        const lift = h > 0 ? h + KEYBOARD_EXTRA_LIFT_PX : 0;
        this.setData({
          keyboardHeight: lift,
          keyboardOpen: h > 0,
          maskPadStyle: lift > 0 ? `padding-bottom:${lift}px;` : ""
        });
      };
      if (typeof wx.onKeyboardHeightChange === "function") {
        wx.onKeyboardHeightChange(this._onKeyboardHeight);
      }
    },
    detached() {
      if (this._leaveTimer) {
        clearTimeout(this._leaveTimer);
        this._leaveTimer = null;
      }
      if (this._onKeyboardHeight && typeof wx.offKeyboardHeightChange === "function") {
        wx.offKeyboardHeightChange(this._onKeyboardHeight);
      }
      this._onKeyboardHeight = null;
      if (this._unsubscribeTheme) {
        this._unsubscribeTheme();
        this._unsubscribeTheme = null;
      }
    }
  },

  methods: {
    noop() {},

    openSheet() {
      if (this._leaveTimer) {
        clearTimeout(this._leaveTimer);
        this._leaveTimer = null;
      }
      this.setData({
        visible: true,
        anim: "enter",
        sheetStyle: theme.toPageStyle(theme.getThemeColor()),
        maskPadStyle: "",
        draftEventId: "",
        eventIdError: "",
        entryBusy: false,
        keyboardHeight: 0,
        keyboardOpen: false
      });
    },

    hideSheet(emitClose) {
      if (!this.data.visible) {
        if (emitClose) this.triggerEvent("close");
        return;
      }
      try {
        wx.hideKeyboard({ fail() {} });
      } catch (e) {}
      this.setData({
        anim: "leave",
        keyboardHeight: 0,
        keyboardOpen: false,
        maskPadStyle: ""
      });
      if (this._leaveTimer) clearTimeout(this._leaveTimer);
      this._leaveTimer = setTimeout(() => {
        this.setData({ visible: false, anim: "", entryBusy: false });
        this._leaveTimer = null;
        if (emitClose) this.triggerEvent("close");
      }, LEAVE_MS);
    },

    onMaskTap() {
      if (this.data.entryBusy) return;
      this.hideSheet(true);
    },

    onCloseTap() {
      if (this.data.entryBusy) return;
      this.hideSheet(true);
    },

    onInputFocus() {
      // 部分机型 focus 早于 keyboardHeight 回调，先给一个保守抬升
      if (!this.data.keyboardOpen) {
        const lift = 280;
        this.setData({
          keyboardOpen: true,
          keyboardHeight: lift,
          maskPadStyle: `padding-bottom:${lift}px;`
        });
      }
    },

    onInputBlur() {},

    ensureLoggedInOrGoProfile() {
      const phone = session.normalizePhone(session.getPhone());
      if (authState.isLoggedIn() && /^1\d{10}$/.test(phone)) {
        return true;
      }
      try {
        wx.setStorageSync(FORCE_AUTH_SHEET_KEY, "1");
      } catch (e) {}
      this.hideSheet(true);
      wx.switchTab({ url: "/pages/profile/profile" });
      return false;
    },

    onDraftEventIdInput(e) {
      this.setData({
        draftEventId: (e.detail && e.detail.value) || "",
        eventIdError: ""
      });
    },

    onConfirmEventId() {
      if (this.data.entryBusy) return;
      if (!this.ensureLoggedInOrGoProfile()) return;
      const eventId = heartpick.normalizeEventIdInput(this.data.draftEventId);
      if (!eventId) {
        this.setData({ eventIdError: "请输入线下活动 ID" });
        return;
      }
      this.enterWithEventId(eventId);
    },

    onScanEventQr() {
      if (this.data.entryBusy) return;
      if (!this.ensureLoggedInOrGoProfile()) return;
      wx.scanCode({
        onlyFromCamera: false,
        scanType: ["qrCode"],
        success: (res) => {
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
      try {
        wx.hideKeyboard({ fail() {} });
      } catch (e) {}
      this.setData({ entryBusy: true, eventIdError: "", draftEventId: eventId });
      heartpick
        .verifyEventActive(eventId)
        .then((verified) => {
          const canonicalId = (verified && verified.eventId) || eventId;
          heartpick.rememberEventId(canonicalId);
          this.setData({ entryBusy: false });
          this.hideSheet(true);
          setTimeout(() => {
            heartpick.navigateToSelect(canonicalId);
          }, 40);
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
    }
  }
});
