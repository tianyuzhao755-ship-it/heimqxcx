const api = require("../../utils/api");
const session = require("../../utils/session");
const memberSession = require("../../utils/member-session");
const memberCache = require("../../utils/member-cache");
const memberForm = require("../../utils/member-form");
const wechatAuth = require("../../utils/wechat-auth");
const authState = require("../../utils/auth-state");
const authError = require("../../utils/auth-error");
const authPending = require("../../utils/auth-pending");
const accountSync = require("../../utils/account-sync");
const quickRegister = require("../../utils/member-quick-register");
const consentDocs = require("../../utils/consent-docs");
const { isWechatAuthEnabled } = require("../../utils/config");

const GENDER_OPTIONS = ["男", "女"];
const { SEEKING_TYPE_OPTIONS, BIRTH_MONTH_OPTIONS } = quickRegister;

function maskPhone(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.length === 11) {
    return digits.slice(0, 3) + "****" + digits.slice(7);
  }
  return digits || "";
}

Component({
  properties: {
    visible: {
      type: Boolean,
      value: false
    },
    anim: {
      type: String,
      value: ""
    },
    openStep: {
      type: String,
      value: "auto"
    }
  },

  data: {
    step: "auth",
    sheetTitle: "手机号快捷登录",
    stepSub: "",
    sheetStyle: "",
    accentColor: "#8B5E3C",
    docVisible: false,
    docTitle: "",
    docHtml: "",
    phone: "",
    phoneMask: "",
    coalNickname: "",
    seekingType: "",
    gender: "",
    birthYear: "",
    birthMonth: "",
    ageLabel: "",
    error: "",
    loading: false,
    phoneBinding: false,
    submitting: false,
    wechatPreparing: false,
    wechatReady: false,
    agreed: false,
    canAuthorize: false,
    /** 资料已写入，仅差静默绑定登录（绝不回到 getPhoneNumber） */
    registerDonePendingLogin: false,
    celebrateMemberNo: "",
    celebrateMember: null,
    genderOptions: GENDER_OPTIONS,
    seekingTypeOptions: SEEKING_TYPE_OPTIONS,
    birthYearOptions: memberForm.buildBirthYearOptions(),
    birthMonthOptions: BIRTH_MONTH_OPTIONS,
    pickerGender: 0,
    pickerSeekingType: 0,
    pickerBirthYear: 0,
    pickerBirthMonth: 0
  },

  observers: {
    visible(visible) {
      if (visible) this.onOpen();
    },
    "agreed, wechatPreparing, phoneBinding, submitting"(agreed, wechatPreparing, phoneBinding, submitting) {
      const canAuthorize = !!agreed && !wechatPreparing && !phoneBinding && !submitting;
      if (canAuthorize !== this.data.canAuthorize) {
        this.setData({ canAuthorize });
      }
    }
  },

  lifetimes: {
    attached() {
      this.syncSheetTheme();
    }
  },

  pageLifetimes: {
    show() {
      this.syncSheetTheme();
    }
  },

  methods: {
    noop() {},

    syncSheetTheme() {
      try {
        const themeUtil = require("../../utils/theme");
        this.setData({
          sheetStyle: themeUtil.toPageStyle(themeUtil.getThemeColor()),
          accentColor: themeUtil.getThemeColor()
        });
      } catch (e) {}
    },

    titleForStep(step) {
      if (step === "register") return "快速登记";
      if (step === "celebrate") return "欢迎加入";
      return "手机号快捷登录";
    },

    resolveOpenStep() {
      const pending = authPending.load();
      if (pending && !authState.isLoggedIn()) {
        return "register";
      }
      const step = String(this.properties.openStep || "auto");
      if (step === "register" || step === "auth") {
        return step;
      }
      return "auth";
    },

    showRegisterPending(pending, birthYears) {
      this.setData({
        step: "register",
        sheetTitle: this.titleForStep("register"),
        stepSub: "手机号已绑定，填写资料后即可登录",
        phone: pending.phone,
        phoneMask: maskPhone(pending.phone),
        error: "",
        loading: false,
        submitting: false,
        phoneBinding: false,
        wechatPreparing: false,
        wechatReady: true,
        agreed: true,
        canAuthorize: false,
        registerDonePendingLogin: false,
        birthYearOptions: birthYears
      });
    },

    /**
     * 已有会员资料：仅 wx.login + bind-after-register，不再 getPhoneNumber
     */
    loginExistingMember(phone) {
      const normalized = session.normalizePhone(phone);
      if (!/^1\d{10}$/.test(normalized)) {
        this.setData({
          step: "auth",
          sheetTitle: this.titleForStep("auth"),
          error: "手机号无效，请重新授权手机号快捷登录",
          loading: false,
          submitting: false,
          phoneBinding: false,
          registerDonePendingLogin: false
        });
        return Promise.resolve();
      }
      this.setData({
        step: "auth",
        sheetTitle: this.titleForStep("auth"),
        stepSub: "正在登录…",
        phone: normalized,
        phoneMask: maskPhone(normalized),
        loading: true,
        submitting: true,
        phoneBinding: false,
        error: "",
        wechatPreparing: false,
        wechatReady: true,
        agreed: true,
        registerDonePendingLogin: false
      });
      return wechatAuth
        .bindAfterRegister(normalized)
        .then((result) => {
          if (!this.data.visible) return null;
          const member =
            (result && result.member) || memberCache.getMember() || null;
          this.finishSuccess(member);
          return accountSync.syncUserProfileAfterBind().catch(() => null);
        })
        .catch((err) => {
          if (!this.data.visible) return;
          const conflict =
            err && (err.code === "WECHAT_CONFLICT" || err.code === "OPENID_CONFLICT");
          // 若本地已有会员资料，直接进入登录成功（手机号此前已绑定）
          const cached = memberCache.getMember();
          if (!conflict && cached && cached.memberId) {
            this.finishSuccess(cached);
            this.silentBindAfterRegister(normalized);
            return;
          }
          this.setData({
            step: "register",
            sheetTitle: this.titleForStep("register"),
            stepSub: conflict ? "无法自动登录" : "资料已就绪，可直接登录",
            phone: normalized,
            phoneMask: maskPhone(normalized),
            loading: false,
            submitting: false,
            phoneBinding: false,
            registerDonePendingLogin: true,
            wechatPreparing: false,
            wechatReady: true,
            agreed: true,
            error: conflict
              ? "该手机号或微信已绑定其他账号，请联系主理人"
              : "登录未完成，点「完成登录」即可（无需再次微信授权）"
          });
        });
    },

    onFinishLoginAfterRegister() {
      if (this.data.submitting || this.data.phoneBinding) return;
      const phone = session.normalizePhone(this.data.phone || session.getPhone());
      if (!/^1\d{10}$/.test(phone)) {
        this.setData({ error: "手机号无效，请关闭后重新手机号快捷登录" });
        return;
      }
      this.setData({ submitting: true, loading: true, error: "", stepSub: "正在登录…" });
      wechatAuth
        .bindAfterRegister(phone)
        .then((result) => {
          if (!this.data.visible) return null;
          const member =
            (result && result.member) || memberCache.getMember() || null;
          this.finishSuccess(member);
          return accountSync.syncUserProfileAfterBind().catch(() => null);
        })
        .catch((err) => {
          if (!this.data.visible) return;
          const parsed = authError.formatAuthError(err);
          this.setData({
            submitting: false,
            loading: false,
            registerDonePendingLogin: true,
            error: parsed.message || "登录失败，请再试一次（无需微信授权）"
          });
        });
    },

    onOpen() {
      this.syncSheetTheme();
      this.setData({ docVisible: false, docTitle: "", docHtml: "" });
      const birthYears = memberForm.buildBirthYearOptions();
      const targetStep = this.resolveOpenStep();
      const pending = authPending.load();

      // 中断在快速登记：继续填资料，不要求再走微信
      if (targetStep === "register" && pending) {
        this.setData({ loading: true, error: "", stepSub: "正在检查登记状态…" });
        api
          .memberLookupByPhone(pending.phone)
          .then((res) => {
            if (!this.data.visible) return;
            if (res && res.memberId) {
              this.loginExistingMember(pending.phone);
              return;
            }
            this.showRegisterPending(pending, birthYears);
          })
          .catch(() => {
            if (!this.data.visible) return;
            this.showRegisterPending(pending, birthYears);
          });
        return;
      }

      // 本地已有手机号但未登录：查会员后静默登录 / 进快速登记
      const cachedPhone = session.normalizePhone(session.getPhone());
      if (!authState.isLoggedIn() && /^1\d{10}$/.test(cachedPhone)) {
        this.setData({
          step: "auth",
          sheetTitle: this.titleForStep("auth"),
          stepSub: "检测到已绑定手机号，正在登录…",
          phone: cachedPhone,
          phoneMask: maskPhone(cachedPhone),
          coalNickname: "",
          seekingType: "",
          gender: "",
          birthYear: "",
          birthMonth: "",
          ageLabel: "",
          error: "",
          loading: true,
          phoneBinding: false,
          submitting: false,
          wechatPreparing: false,
          wechatReady: true,
          agreed: true,
          registerDonePendingLogin: false,
          birthYearOptions: birthYears,
          birthMonthOptions: BIRTH_MONTH_OPTIONS,
          pickerGender: 0,
          pickerSeekingType: 0,
          pickerBirthYear: 0,
          pickerBirthMonth: 0
        });
        api
          .memberLookupByPhone(cachedPhone)
          .then((res) => {
            if (!this.data.visible) return;
            if (res && res.memberId) {
              this.loginExistingMember(cachedPhone);
              return;
            }
            authPending.save({ phone: cachedPhone });
            this.showRegisterPending({ phone: cachedPhone }, birthYears);
          })
          .catch(() => {
            if (!this.data.visible) return;
            this.setData({
              loading: false,
              submitting: false,
              stepSub: "",
              agreed: false,
              phone: "",
              phoneMask: "",
              registerDonePendingLogin: false,
              wechatPreparing: true,
              wechatReady: false,
              error: ""
            });
            this.prepareWechatAuth();
          });
        return;
      }

      // 默认：手机号快捷登录
      this.setData({
        step: "auth",
        sheetTitle: this.titleForStep("auth"),
        stepSub: "",
        phone: "",
        phoneMask: "",
        coalNickname: "",
        seekingType: "",
        gender: "",
        birthYear: "",
        birthMonth: "",
        ageLabel: "",
        error: "",
        loading: false,
        phoneBinding: false,
        submitting: false,
        wechatPreparing: true,
        wechatReady: false,
        agreed: false,
        canAuthorize: false,
        registerDonePendingLogin: false,
        birthYearOptions: birthYears,
        birthMonthOptions: BIRTH_MONTH_OPTIONS,
        pickerGender: 0,
        pickerSeekingType: 0,
        pickerBirthYear: 0,
        pickerBirthMonth: 0
      });
      this.prepareWechatAuth();
    },

    prepareWechatAuth(options) {
      options = options || {};
      wechatAuth
        .ensureWechatLogin({ force: !!options.force })
        .then((res) => {
          if (!this.data.visible) return;
          const config = (res && res.config) || {};
          const wechatReady = !!(res && res.ready);
          this.setData({
            wechatPreparing: false,
            wechatReady,
            stepSub: wechatReady ? "" : "微信登录未就绪，请稍后重试"
          });
          if (!wechatReady) {
            const wechat = config.wechat || {};
            let tip = "微信登录未就绪，请稍后重试";
            if (wechat.hasAppId === false) tip = "后台未配置小程序 AppID";
            else if (wechat.hasSecret === false) tip = "后台未配置小程序 AppSecret";
            else if (wechat.miniprogram === false) tip = "后台未配置小程序 AppID/AppSecret";
            this.setData({ error: tip, stepSub: tip });
          }
        })
        .catch((err) => {
          if (!this.data.visible) return;
          const parsed = authError.formatAuthError(err);
          this.setData({
            wechatPreparing: false,
            wechatReady: false,
            stepSub: "微信连接失败，请勾选协议后重试",
            error: parsed.message
          });
        });
    },

    /** 官方 checkbox-group 勾选回调 */
    onAgreementChange(e) {
      const values = (e && e.detail && e.detail.value) || [];
      const agreed = values.indexOf("agreed") >= 0;
      if (agreed === this.data.agreed) return;
      this.setData({ agreed, error: "" });
    },

    onOpenTerms() {
      this.openDoc("terms");
    },

    onOpenPrivacy() {
      this.openDoc("privacy");
    },

    openDoc(key) {
      const doc = consentDocs[key];
      if (!doc) return;
      this.setData({
        docVisible: true,
        docTitle: doc.title,
        docHtml: doc.html
      });
    },

    onCloseDoc() {
      this.setData({ docVisible: false, docTitle: "", docHtml: "" });
    },

    onAgreementHint() {
      wx.showToast({ title: "请先勾选用户协议", icon: "none" });
    },

    onDisabledAuthTap() {
      if (!this.data.agreed) {
        this.onAgreementHint();
        return;
      }
      if (this.data.wechatPreparing) {
        wx.showToast({ title: "正在连接后台…", icon: "none" });
        return;
      }
      if (!this.data.wechatReady) {
        this.setData({ wechatPreparing: true, error: "" });
        this.prepareWechatAuth({ force: true });
      }
    },

    onAgreePrivacyAuthorization() {},

    onWechatGetPhone(e) {
      if (this.data.phoneBinding || this.data.submitting) return;
      if (!this.data.agreed) {
        this.onAgreementHint();
        return;
      }
      if (!isWechatAuthEnabled()) {
        wx.showToast({ title: "微信登录未启用", icon: "none" });
        return;
      }

      this.setData({ phoneBinding: true, loading: true, error: "" });
      wechatAuth
        .loginFromGetPhoneEvent(e)
        .then((res) => {
          const phone = session.normalizePhone(res.phone || session.getPhone());
          if (!/^1\d{10}$/.test(phone)) {
            throw new Error("未能获取微信手机号");
          }
          this.setData({
            phone,
            phoneMask: maskPhone(phone),
            wechatReady: true
          });

          // 已有资料：直接登录成功
          if (res.registered) {
            const member =
              (res.result && res.result.member) ||
              memberCache.getMember() ||
              null;
            this.finishSuccess(member);
            accountSync.syncUserProfileAfterBind().catch(() => null);
            return;
          }

          // 未登记：弹出快速登记（之后不再走微信绑定）
          authPending.save({ phone });
          this.showRegisterStep(phone);
        })
        .catch((err) => {
          if (err && err.cancelled) {
            this.setData({ phoneBinding: false, loading: false, error: "" });
            return;
          }
          this.showInlineOrModalError(err, {
            title: "登录失败",
            showRetry: true,
            onRetry: () => this.prepareWechatAuth({ force: true })
          });
        })
        .finally(() => {
          if (this.data.step === "auth") {
            this.setData({ phoneBinding: false, loading: false });
          }
        });
    },

    showRegisterStep(phone) {
      const normalized = session.normalizePhone(phone);
      this.setData({
        step: "register",
        sheetTitle: this.titleForStep("register"),
        stepSub: "手机号已绑定，填写资料后即可登录",
        phone: normalized,
        phoneMask: maskPhone(normalized),
        loading: false,
        phoneBinding: false,
        submitting: false,
        registerDonePendingLogin: false,
        error: ""
      });
    },

    onMaskTap() {
      this.onClose();
    },

    onClose() {
      if (this.data.submitting) return;
      if (this.data.phoneBinding) return;
      if (this.data.step === "register") {
        const hasDraft = !!(
          this.data.coalNickname ||
          this.data.seekingType ||
          this.data.gender ||
          this.data.birthYear ||
          this.data.birthMonth
        );
        if (hasDraft && !this.data.registerDonePendingLogin) {
          wx.showModal({
            title: "退出登记",
            content: "已填写的内容不会保存，确定退出吗？",
            cancelText: "继续填写",
            confirmText: "退出",
            success: (res) => {
              if (res.confirm) this.triggerEvent("close");
            }
          });
          return;
        }
      }
      if (this.data.step === "celebrate" && this.data.celebrateMember) {
        this.onCelebrateDone();
        return;
      }
      this.triggerEvent("close");
    },

    showInlineOrModalError(err, options) {
      options = options || {};
      const parsed = authError.formatAuthError(err);
      this.setData({
        error: parsed.message,
        loading: false,
        phoneBinding: false,
        submitting: false
      });
      if (parsed.code === authError.AUTH_ERROR_CODES.CANCELLED) {
        return parsed;
      }
      if (authError.shouldUseModal(parsed, options)) {
        authError.showAuthError(err, options);
      }
      return parsed;
    },

    onCoalNicknameInput(e) {
      this.setData({ coalNickname: e.detail.value, error: "" });
    },

    onGenderChange(e) {
      const idx = parseInt(e.detail.value, 10) || 0;
      this.setData({ pickerGender: idx, gender: GENDER_OPTIONS[idx] || "", error: "" });
    },

    onSeekingTypeChange(e) {
      const idx = parseInt(e.detail.value, 10) || 0;
      this.setData({
        pickerSeekingType: idx,
        seekingType: SEEKING_TYPE_OPTIONS[idx] || "",
        error: ""
      });
    },

    onBirthYearChange(e) {
      const idx = parseInt(e.detail.value, 10) || 0;
      const years = this.data.birthYearOptions || [];
      const birthYear = years[idx] || "";
      this.setData({
        pickerBirthYear: idx,
        birthYear,
        ageLabel: quickRegister.computeAgeFromBirthYear(birthYear, this.data.birthMonth),
        error: ""
      });
    },

    onBirthMonthChange(e) {
      const idx = parseInt(e.detail.value, 10) || 0;
      const months = this.data.birthMonthOptions || [];
      const birthMonth = months[idx] || "";
      this.setData({
        pickerBirthMonth: idx,
        birthMonth,
        ageLabel: quickRegister.computeAgeFromBirthYear(this.data.birthYear, birthMonth),
        error: ""
      });
    },

    /** 登记成功后静默补绑微信会话；失败不打断已登录态、不提示再走一键登录 */
    silentBindAfterRegister(phone) {
      return wechatAuth
        .bindAfterRegister(phone)
        .then(() => accountSync.syncUserProfileAfterBind().catch(() => null))
        .catch(() => null);
    },

    onRegisterSubmit() {
      if (this.data.submitting) return;
      const phone = session.normalizePhone(this.data.phone);
      const form = {
        coalNickname: this.data.coalNickname,
        seekingType: this.data.seekingType,
        gender: this.data.gender,
        birthYear: this.data.birthYear,
        birthMonth: this.data.birthMonth,
        phone,
        wechat: ""
      };
      const errMsg = quickRegister.validateQuickRegister(form);
      if (errMsg) {
        this.setData({ error: errMsg });
        return;
      }

      this.setData({
        submitting: true,
        loading: true,
        error: "",
        stepSub: "正在登记并登录…",
        registerDonePendingLogin: false
      });
      const payload = quickRegister.buildRegisterPayload(form);

      api
        .memberRegister(payload)
        .then((res) => {
          const member = res && res.member ? res.member : res;
          const isNew = !!(res && res.isNew);
          if (!member || !member.memberId) {
            throw new Error("登记失败，请重试");
          }
          // 手机号此前已微信绑定；登记成功即可登录，不再要求一键登录
          memberSession.persistMember(member);
          authPending.clear();
          this.silentBindAfterRegister(phone);
          if (isNew) {
            this.showCelebrate(member);
            return;
          }
          this.finishSuccess(member);
        })
        .catch((err) => {
          // 手机号其实已登记：静默登录，绝不再弹微信手机号授权
          if (err.code === "ALREADY_REGISTERED" || /已注册|已登记/.test(err.message || "")) {
            authPending.save({ phone });
            return this.loginExistingMember(phone);
          }

          if (err && (err.code === "WECHAT_CONFLICT" || err.code === "OPENID_CONFLICT")) {
            this.setData({
              submitting: false,
              loading: false,
              error: err.message || "微信绑定冲突，请联系主理人"
            });
            return;
          }
          this.showInlineOrModalError(err, { title: "注册失败" });
        });
    },

    showCelebrate(member) {
      const no =
        member && member.memberNo != null && Number(member.memberNo) > 0
          ? String(member.memberNo)
          : "";
      this.setData({
        step: "celebrate",
        sheetTitle: this.titleForStep("celebrate"),
        stepSub: "",
        loading: false,
        submitting: false,
        phoneBinding: false,
        registerDonePendingLogin: false,
        error: "",
        celebrateMemberNo: no || "?",
        celebrateMember: member || null
      });
    },

    onCelebrateDone() {
      const member = this.data.celebrateMember;
      this.setData({ celebrateMember: null });
      if (member && member.memberId) {
        this._completeLoginSuccess(member, { skipToast: true });
        return;
      }
      this.triggerEvent("close");
    },

    finishSuccess(member) {
      const cached = member && member.memberId ? member : memberCache.getMember();
      if (cached && cached.memberId) {
        this._completeLoginSuccess(cached);
        return;
      }
      const memberId = session.getMemberId();
      if (!memberId) {
        this.setData({
          loading: false,
          submitting: false,
          phoneBinding: false,
          registerDonePendingLogin: true,
          error: "资料同步失败"
        });
        authError.showAuthError(new Error("资料同步失败"), { title: "登录失败" });
        return;
      }
      this.setData({ loading: true, error: "" });
      api
        .getMember(memberId)
        .then((loaded) => {
          if (loaded && loaded.memberId) {
            this._completeLoginSuccess(loaded);
            return;
          }
          throw new Error("资料同步失败");
        })
        .catch((err) => {
          this.setData({
            loading: false,
            submitting: false,
            phoneBinding: false,
            registerDonePendingLogin: true,
            error: "资料同步失败"
          });
          authError.showAuthError(err, { title: "登录失败" });
        });
    },

    _completeLoginSuccess(member, options) {
      options = options || {};
      if (!member || !member.memberId) {
        this.setData({
          loading: false,
          submitting: false,
          phoneBinding: false,
          registerDonePendingLogin: true,
          error: "资料同步失败"
        });
        authError.showAuthError(new Error("资料同步失败"), { title: "登录失败" });
        return;
      }
      authPending.clear();
      const p = member.profile || {};
      const phone = p.phone || this.data.phone;
      session.savePhone(phone);
      memberSession.persistMember(member);
      const app = getApp();
      if (app && typeof app.applyUser === "function") {
        app.applyUser({
          phone,
          name: p.coalNickname || p.name || "",
          city: p.city || "",
          mbti: p.mbti || "",
          bio: (member.values && member.values.personalityDesc) || "",
          customColor: app.globalData.customColor
        });
      }
      authState.syncGlobalAuth(app);
      if (app && typeof app.refreshUser === "function") {
        app.refreshUser().catch(() => null);
      }
      this.setData({
        loading: false,
        submitting: false,
        phoneBinding: false,
        registerDonePendingLogin: false,
        celebrateMember: null,
        error: ""
      });
      if (!options.skipToast) {
        wx.showToast({ title: "登录成功", icon: "success" });
      }
      this.triggerEvent("success", { member });
    }
  }
});
