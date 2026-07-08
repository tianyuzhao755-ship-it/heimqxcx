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
    stepSub: "",
    phone: "",
    phoneMask: "",
    name: "",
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

  methods: {
    noop() {},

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
        stepSub: "请填写资料完成登记",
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
        birthYearOptions: birthYears
      });
    },

    showAlreadyRegisteredAuth(phone, birthYears) {
      authPending.clear();
      this.setData({
        step: "auth",
        stepSub: "该手机号已登记，请授权微信登录",
        phone: phone || "",
        phoneMask: maskPhone(phone),
        name: "",
        seekingType: "",
        gender: "",
        birthYear: "",
        birthMonth: "",
        ageLabel: "",
        error: "该手机号已登记，请使用微信一键登录",
        loading: false,
        submitting: false,
        phoneBinding: false,
        wechatPreparing: true,
        wechatReady: false,
        agreed: false,
        canAuthorize: false,
        birthYearOptions: birthYears,
        birthMonthOptions: BIRTH_MONTH_OPTIONS,
        pickerGender: 0,
        pickerSeekingType: 0,
        pickerBirthYear: 0,
        pickerBirthMonth: 0
      });
      this.prepareWechatAuth();
    },

    onOpen() {
      const birthYears = memberForm.buildBirthYearOptions();
      const targetStep = this.resolveOpenStep();
      const pending = authPending.load();

      if (targetStep === "register" && pending) {
        this.setData({ loading: true, error: "" });
        api
          .memberLookupByPhone(pending.phone)
          .then((res) => {
            if (!this.data.visible) return;
            if (res && res.memberId) {
              this.showAlreadyRegisteredAuth(pending.phone, birthYears);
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

      this.setData({
        step: "auth",
        stepSub: "",
        phone: session.getPhone() || "",
        phoneMask: maskPhone(session.getPhone()),
        name: "",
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
            stepSub: wechatReady
              ? ""
              : "微信登录未就绪，请稍后重试"
          });
          if (!wechatReady && config.wechat && !config.wechat.miniprogram) {
            this.setData({ error: "后台未配置小程序 AppSecret" });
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

    onToggleAgreement() {
      this.setData({ agreed: !this.data.agreed, error: "" });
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

    onAgreePrivacyAuthorization() {
      // 合并 open-type 时，用户同意隐私协议后微信会继续触发 getPhoneNumber
    },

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

          if (res.registered) {
            const member =
              (res.result && res.result.member) ||
              memberCache.getMember() ||
              null;
            this.finishSuccess(member);
            accountSync.syncUserProfileAfterBind().catch(() => null);
            return;
          }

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
        stepSub: "请填写资料完成登记",
        phone: normalized,
        phoneMask: maskPhone(normalized),
        loading: false,
        phoneBinding: false,
        submitting: false,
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
          this.data.name ||
          this.data.seekingType ||
          this.data.gender ||
          this.data.birthYear ||
          this.data.birthMonth
        );
        if (hasDraft) {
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

    onNameInput(e) {
      this.setData({ name: e.detail.value, error: "" });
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

    onRegisterSubmit() {
      if (this.data.submitting) return;
      const phone = session.normalizePhone(this.data.phone);
      const form = {
        name: this.data.name,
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

      this.setData({ submitting: true, loading: true, error: "" });
      const payload = quickRegister.buildRegisterPayload(form);
      let registeredMember = null;

      api
        .memberRegister(payload)
        .then((member) => {
          if (!member || !member.memberId) {
            throw new Error("登记失败，请重试");
          }
          registeredMember = member;
          memberSession.persistMember(member);
          authPending.clear();
          return wechatAuth.bindAfterRegister(phone);
        })
        .then((result) => {
          const member =
            (result && result.member) || registeredMember || memberCache.getMember();
          this.finishSuccess(member);
          return accountSync.syncUserProfileAfterBind().catch(() => null);
        })
        .catch((err) => {
          if (registeredMember && registeredMember.memberId) {
            memberSession.persistMember(registeredMember);
            authPending.clear();
            if (err && err.code === "WECHAT_CONFLICT") {
              this.showAlreadyRegisteredAuth(
                phone,
                this.data.birthYearOptions || memberForm.buildBirthYearOptions()
              );
              this.setData({ submitting: false, loading: false });
              return;
            }
            this.showAlreadyRegisteredAuth(
              phone,
              this.data.birthYearOptions || memberForm.buildBirthYearOptions()
            );
            this.setData({
              submitting: false,
              loading: false,
              error: "资料已保存，请使用下方微信一键登录完成绑定"
            });
            return;
          }
          if (err && err.code === "WECHAT_CONFLICT") {
            authPending.clear();
            this.showAlreadyRegisteredAuth(
              phone,
              this.data.birthYearOptions || memberForm.buildBirthYearOptions()
            );
            this.setData({ submitting: false, loading: false });
            return;
          }
          this.showInlineOrModalError(err, { title: "注册失败" });
        });
    },

    finishSuccess(member) {
      const cached = member && member.memberId ? member : memberCache.getMember();
      if (cached && cached.memberId) {
        this._completeLoginSuccess(cached);
        return;
      }
      const memberId = session.getMemberId();
      if (!memberId) {
        this.setData({ loading: false, submitting: false, phoneBinding: false, error: "资料同步失败" });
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
          this.setData({ loading: false, submitting: false, phoneBinding: false, error: "资料同步失败" });
          authError.showAuthError(err, { title: "登录失败" });
        });
    },

    _completeLoginSuccess(member) {
      if (!member || !member.memberId) {
        this.setData({ loading: false, submitting: false, phoneBinding: false, error: "资料同步失败" });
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
          name: p.name || "",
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
      this.setData({ loading: false, submitting: false, phoneBinding: false, error: "" });
      wx.showToast({ title: "登录成功", icon: "success" });
      this.triggerEvent("success", { member });
    }
  }
});
