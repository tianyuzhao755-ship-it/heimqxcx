const api = require("../../utils/api");
const theme = require("../../utils/theme");
const nav = require("../../utils/nav");
const session = require("../../utils/session");
const memberForm = require("../../utils/member-form");
const memberSession = require("../../utils/member-session");
const wechatAuth = require("../../utils/wechat-auth");
const mediaUrl = require("../../utils/media-url");
const memberCache = require("../../utils/member-cache");
const photoVerify = require("../../utils/photo-verify");
const consentDocs = require("../../utils/consent-docs");

const MAX_PHOTOS = 6;

function createPageData() {
  const form = memberForm.emptyForm();
  const tags = memberForm.emptyTags();
  const seekingUi = memberForm.buildSeekingUi(form);
  return Object.assign({
    pageStyle: theme.toPageStyle(theme.DEFAULT_COLOR),
    navStyle: "",
    pageReady: true,
    pageLoading: false,
    currentStep: 0,
    saving: false,
    formError: "",
    highlightField: "",
    memberId: "",
    isEditMode: false,
    form,
    tags,
    serverPhotos: [],
    pendingPhotos: [],
    photoCount: 0,
    photoMsg: "",
    photoMsgError: false,
    photoVerifying: false,
    consentAgree: false,
    consentSensitive: false,
    consentDialogVisible: false,
    consentDialogTitle: "",
    consentDialogHtml: "",
    stepTitle: "基础联系",
    stepShort: "联系",
    stepHeadline: "嘿，新朋友 👋",
    stepCopy: "先从「你是谁」开始——选好煤球频率后，后面的问题会按你的目标展开",
    stepPriority: false,
    stepBadge: "STEP 01",
    stepFraction: "1/6",
    stepTotal: 6,
    stepDots: [],
    nextButtonText: "下一步",
    scrollTop: 0,
    optionLists: memberForm.SELECT
  }, seekingUi, memberForm.buildUiState(form, tags));
}

Page({
  data: createPageData(),

  onLoad() {
    nav.syncNavBar(this);
    this.refreshStepMeta(0);
    this.refreshUi();
    this.bootstrapMember();
  },

  bootstrapMember() {
    if (this._bootstrapPromise) return this._bootstrapPromise;

    this._bootstrapPromise = Promise.resolve()
      .then(() => {
        wechatAuth.ensureWechatLogin().catch(() => {});

        const cached = memberCache.getMember();
        const memberId = session.getMemberId() || (cached && cached.memberId);
        if (memberId) {
          if (cached && cached.memberId === memberId) {
            this.applyMemberData(cached, { skipPhotos: true });
          }
          return this.loadMember(memberId, { silent: !!cached });
        }

        const phone = session.getPhone();
        if (phone) {
          this.setData({ "form.phone": phone, pageReady: true, pageLoading: false });
        }

        return memberSession.resolveMember(api).then((resolved) => {
          if (resolved && resolved.memberId) {
            return this.loadMember(resolved.memberId, { silent: false });
          }
        });
      })
      .catch(() => {})
      .finally(() => {
        this._bootstrapPromise = null;
        if (!this.data.pageReady) {
          this.setData({ pageReady: true, pageLoading: false });
        }
      });

    return this._bootstrapPromise;
  },

  onShow() {
    theme.syncPageTheme(this);
    nav.syncNavBar(this);
  },

  applyMemberData(member, options) {
    options = options || {};
    const filled = memberForm.fillFromMember(member);
    session.persistMemberSession(member);
    memberCache.saveMember(member);
    this.setData({
      memberId: filled.memberId,
      isEditMode: true,
      pageReady: true,
      pageLoading: false,
      form: filled.form,
      tags: filled.tags
    });
    this.refreshUi();
    if (!options.skipPhotos && filled.memberId) {
      api
        .listMemberPhotos(filled.memberId)
        .then((photos) => this.applyServerPhotos(photos))
        .catch((err) => {
          console.warn("[profile-edit] list photos:", err);
          this.setData({
            photoMsg: "照片列表加载失败，可下拉重进或重新选择上传",
            photoMsgError: true
          });
        });
    }
  },

  refreshStepMeta(stepIndex) {
    const meta = memberForm.buildStepMeta(stepIndex);
    meta.nextButtonText = this.getNextButtonText(stepIndex, this.data.saving);
    this.setData(meta);
  },

  resetScroll() {
    const top = this.data.scrollTop === 0 ? 0.01 : 0;
    this.setData({ scrollTop: top });
  },

  clearFieldHighlight() {
    if (this._highlightTimer) {
      clearTimeout(this._highlightTimer);
      this._highlightTimer = null;
    }
    if (this.data.highlightField) {
      this.setData({ highlightField: "" });
    }
  },

  scheduleClearHighlight() {
    if (this._highlightTimer) clearTimeout(this._highlightTimer);
    this._highlightTimer = setTimeout(() => {
      this._highlightTimer = null;
      if (this.data.highlightField) this.setData({ highlightField: "" });
    }, 4500);
  },

  scrollToField(fieldKey) {
    if (!fieldKey) {
      this.resetScroll();
      return;
    }
    wx.nextTick(() => {
      setTimeout(() => {
        const query = wx.createSelectorQuery().in(this);
        query.select(".edit-scroll").boundingClientRect();
        query.select(".edit-scroll").scrollOffset();
        query.select(`#field-${fieldKey}`).boundingClientRect();
        query.exec((res) => {
          const scrollView = res && res[0];
          const scrollOffset = res && res[1];
          const field = res && res[2];
          if (!scrollView || !field) return;
          const currentTop = (scrollOffset && scrollOffset.scrollTop) || 0;
          const nextTop = Math.max(0, currentTop + field.top - scrollView.top - 56);
          const scrollTop = this.data.scrollTop === nextTop ? nextTop + 0.01 : nextTop;
          this.setData({ scrollTop });
        });
      }, 120);
    });
  },

  focusValidationError(err, options = {}) {
    const message = typeof err === "string" ? err : (err && err.message) || "请完善资料";
    const fieldKey = typeof err === "string" ? "" : (err && err.fieldKey) || "";
    const stepIndex =
      options.stepIndex != null ? options.stepIndex : this.data.currentStep;
    const patch = {
      formError: message,
      highlightField: fieldKey,
      nextButtonText: this.getNextButtonText(stepIndex, this.data.saving)
    };
    if (options.form) patch.form = options.form;
    if (stepIndex !== this.data.currentStep) {
      patch.currentStep = stepIndex;
      Object.assign(patch, memberForm.buildStepMeta(stepIndex));
    }
    const after = () => {
      this.scrollToField(fieldKey);
      this.scheduleClearHighlight();
      if (options.toast !== false) {
        wx.showToast({ title: message, icon: "none", duration: 2800 });
      }
    };
    this.setData(patch, after);
  },

  onStepDotTap(e) {
    const idx = Number(e.currentTarget.dataset.index);
    if (!Number.isFinite(idx) || idx < 0 || idx >= this.data.currentStep) return;
    this.setData({
      currentStep: idx,
      formError: "",
      highlightField: "",
      nextButtonText: this.getNextButtonText(idx, this.data.saving)
    });
    this.refreshStepMeta(idx);
    this.resetScroll();
    if (idx === 2 && this.data.memberId) {
      api
        .listMemberPhotos(this.data.memberId)
        .then((photos) => this.applyServerPhotos(photos))
        .catch((err) => console.warn("[profile-edit] refresh photos on dot:", err));
    }
  },

  getNextButtonText(stepIndex, saving) {
    if (stepIndex === memberForm.STEPS.length - 1) {
      return saving ? "提交中…" : "提交资料";
    }
    return "下一步";
  },

  refreshUi(extra) {
    const form = this.data.form;
    const tags = this.data.tags;
    const patch = Object.assign(
      {},
      memberForm.buildSeekingUi(form),
      memberForm.buildUiState(form, tags),
      extra || {}
    );
    this.setData(patch);
  },

  updatePhotoCount(extra) {
    extra = extra || {};
    const serverPhotos = extra.serverPhotos !== undefined ? extra.serverPhotos : (this.data.serverPhotos || []);
    const pendingPhotos = extra.pendingPhotos !== undefined ? extra.pendingPhotos : (this.data.pendingPhotos || []);
    const photoCount = serverPhotos.length + pendingPhotos.length;
    this.setData(Object.assign({ photoCount: photoCount }, extra));
  },

  applyServerPhotos(photos) {
    const list = (photos || []).map((photo) => {
      if (!photo) return photo;
      const url = mediaUrl.canonicalizeApiMediaUrl(photo.url || photo.src || "");
      return Object.assign({}, photo, { url });
    });
    // 先展示规范化后的 https 地址，再按需 download 到本地临时路径
    this.updatePhotoCount({ serverPhotos: list });
    return mediaUrl
      .resolvePhotoList(list, (updated, index) => {
        const serverPhotos = [...(this.data.serverPhotos || [])];
        if (serverPhotos[index]) {
          serverPhotos[index] = updated;
          this.updatePhotoCount({ serverPhotos });
        }
      })
      .then((resolved) => {
        this.updatePhotoCount({ serverPhotos: resolved });
        return resolved;
      })
      .catch((err) => {
        console.warn("[profile-edit] resolve photos:", err);
        return list;
      });
  },

  loadMember(memberId, options) {
    options = options || {};
    if (this._loadingMemberId === memberId && this._loadingMemberPromise) {
      return this._loadingMemberPromise;
    }

    this._loadingMemberId = memberId;
    if (!options.silent) {
      this.setData({ pageLoading: true, pageReady: true });
    }

    this._loadingMemberPromise = api
      .getMember(memberId)
      .then((member) => {
        if (this._loadingMemberId !== memberId) return member;
        this.applyMemberData(member, { skipPhotos: true });
        return api.listMemberPhotos(memberId).then((photos) => this.applyServerPhotos(photos));
      })
      .catch((err) => {
        if (this._loadingMemberId !== memberId) return;
        if (memberSession.isMemberNotFoundError(err)) {
          session.clearMemberSession();
          memberCache.clearMember();
        }
        wx.showToast({ title: "资料加载失败，请稍后重试", icon: "none" });
      })
      .finally(() => {
        if (this._loadingMemberId === memberId) {
          this._loadingMemberId = "";
          this._loadingMemberPromise = null;
          this.setData({ pageLoading: false, pageReady: true });
        }
      });

    return this._loadingMemberPromise;
  },

  goBack() {
    const confirm = this.selectComponent("#backConfirm");
    if (confirm) {
      confirm.askConfirm();
      return;
    }
    wx.navigateBack();
  },

  onFieldInput(e) {
    const field = e.currentTarget.dataset.field;
    if (!field) return;
    const value = e.detail.value;
    const patch = { [`form.${field}`]: value, formError: "", highlightField: "" };
    if (field === "phone") {
      session.savePhone(value);
    }
    if (field === "gender") {
      let appearanceType = this.data.form.appearanceType || "";
      const allowed = memberForm.getSelfAppearanceTags(value);
      if (appearanceType && !allowed.includes(appearanceType)) appearanceType = "";
      this.setData(Object.assign(patch, { "form.appearanceType": appearanceType }));
      this.refreshUi();
      return;
    }
    this.setData(patch);
  },

  onPickerChange(e) {
    const field = e.currentTarget.dataset.field;
    const options = memberForm.SELECT[field] || this.data[`${field}Options`] || [];
    const value = memberForm.normalizeOptionalSelect(options[e.detail.value] || "");
    const patch = { [`form.${field}`]: value, formError: "", highlightField: "" };
    patch[`picker_${field}`] = e.detail.value;
    if (field === "gender") {
      let appearanceType = this.data.form.appearanceType || "";
      const allowed = memberForm.getSelfAppearanceTags(value);
      if (appearanceType && !allowed.includes(appearanceType)) appearanceType = "";
      patch["form.appearanceType"] = appearanceType;
    }
    this.setData(patch);
    if (field === "gender" || field === "seekingType") this.refreshUi();
    else {
      const nextForm = Object.assign({}, this.data.form);
      nextForm[field] = value;
      this.setData(memberForm.buildPickerIndices(nextForm));
    }
  },

  onPartnerIncomeWanInput(e) {
    const value = memberForm.sanitizePartnerIncomeWanInput(e.detail.value);
    const form = Object.assign({}, this.data.form, { partnerIncomeMinWan: value });
    this.setData(
      Object.assign(
        { form, formError: "", highlightField: "" },
        memberForm.buildPartnerIncomeUi(form)
      )
    );
  },

  onPartnerIncomePresetChange(e) {
    const index = parseInt(e.detail.value, 10);
    const value = memberForm.partnerIncomePresetValueAtIndex(index);
    const form = Object.assign({}, this.data.form, { partnerIncomeMinWan: value });
    this.setData(
      Object.assign(
        { form, formError: "", highlightField: "" },
        memberForm.buildPartnerIncomeUi(form)
      )
    );
  },

  onIndustryPickerChange(e) {
    const options = memberForm.withEmptyLabel(memberForm.EMPLOYMENT_OPTIONS, "选填");
    const value = memberForm.normalizeOptionalSelect(options[e.detail.value] || "");
    this.setData({
      "form.industry": value,
      picker_industry: e.detail.value,
      formError: "",
      highlightField: ""
    });
  },

  onBirthYearChange(e) {
    const value = this.data.birthYearOptions[e.detail.value] || "";
    this.setData({
      "form.birthYear": value,
      picker_birthYear: e.detail.value,
      formError: "",
      highlightField: ""
    });
  },

  onBirthMonthChange(e) {
    const value = this.data.birthMonthOptions[e.detail.value] || "";
    this.setData({
      "form.birthMonth": value,
      picker_birthMonth: e.detail.value,
      formError: "",
      highlightField: ""
    });
  },

  onToggleTag(e) {
    const group = e.currentTarget.dataset.group;
    const tag = e.currentTarget.dataset.tag;
    const limit = memberForm.TAG_LIMITS[group];
    if (!group || !tag || !limit) return;
    const exclusive =
      group === "partnerOccupationPrefs" || group === "appearanceTypePrefs"
        ? memberForm.TAG_EXCLUSIVE_UNLIMITED
        : "";
    const next = memberForm.toggleTagList(this.data.tags[group], tag, limit, exclusive);
    this.setData({ [`tags.${group}`]: next, formError: "", highlightField: "" });
    this.refreshUi();
  },

  onSelfAppearanceTap(e) {
    const tag = e.currentTarget.dataset.tag;
    if (!tag) return;
    const next = memberForm.toggleSelfAppearanceType(this.data.form.appearanceType, tag);
    this.setData({ "form.appearanceType": next, formError: "", highlightField: "" });
    this.refreshUi();
  },

  pauseBackConfirm() {
    const confirm = this.selectComponent("#backConfirm");
    if (confirm && typeof confirm.pause === "function") confirm.pause();
  },

  resumeBackConfirm() {
    const confirm = this.selectComponent("#backConfirm");
    if (confirm && typeof confirm.resume === "function") confirm.resume();
  },

  choosePhotos() {
    if (this.data.photoVerifying || this.data.saving) return;
    const remain = MAX_PHOTOS - this.data.photoCount;
    if (remain <= 0) {
      wx.showToast({ title: "最多 6 张照片", icon: "none" });
      return;
    }
    // 选图会触发 page-container beforeleave，需先暂停返回拦截，否则会误弹「退出填写」
    this.pauseBackConfirm();
    wx.chooseMedia({
      count: remain,
      mediaType: ["image"],
      sourceType: ["album", "camera"],
      sizeType: ["compressed"],
      success: (res) => {
        this.processChosenPhotos(res.tempFiles || []);
      },
      complete: () => {
        this.resumeBackConfirm();
      }
    });
  },

  processChosenPhotos(tempFiles) {
    const incoming = (tempFiles || []).filter((file) => file && file.tempFilePath);
    if (!incoming.length) return;

    const room = MAX_PHOTOS - this.data.photoCount;
    if (room <= 0) {
      this.setData({ photoMsg: "最多 6 张照片", photoMsgError: true });
      return;
    }

    const picked = incoming.slice(0, room);
    this.setData({
      photoVerifying: true,
      photoMsg: "正在处理照片…",
      photoMsgError: false,
      formError: "",
      highlightField: ""
    });

    const pending = [...(this.data.pendingPhotos || [])];
    const accepted = [];
    let lastError = "";

    let chain = Promise.resolve();
    picked.forEach((file) => {
      chain = chain
        .then(() => {
          if (pending.length + (this.data.serverPhotos || []).length >= MAX_PHOTOS) {
            return null;
          }
          return photoVerify
            .preparePhotoForUpload(file.tempFilePath, file.size)
            .then((path) => ({ path: path || file.tempFilePath }))
            .catch((err) => {
              lastError = photoVerify.friendlyPhotoError((err && err.message) || "照片处理失败");
              return null;
            });
        })
        .then((item) => {
          if (item) accepted.push(item);
        });
    });

    chain
      .then(() => {
        if (accepted.length) {
          pending.push(...accepted);
          this.updatePhotoCount({ pendingPhotos: pending, formError: "" });
          if (picked.length < incoming.length) {
            this.setData({
              photoMsg: `最多 ${MAX_PHOTOS} 张，已添加 ${accepted.length} 张`,
              photoMsgError: accepted.length < picked.length
            });
          } else if (accepted.length < picked.length) {
            this.setData({
              photoMsg: `已添加 ${accepted.length} 张，部分照片未能处理`,
              photoMsgError: true
            });
          } else {
            this.setData({
              photoMsg:
                accepted.length > 1
                  ? `已添加 ${accepted.length} 张照片，提交后将上传 ✓`
                  : "照片已添加，提交后将上传 ✓",
              photoMsgError: false
            });
          }
        } else if (lastError) {
          this.setData({ photoMsg: lastError, photoMsgError: true });
        }
      })
      .catch((err) => {
        const msg = photoVerify.friendlyPhotoError((err && err.message) || "照片处理失败");
        this.setData({ photoMsg: msg, photoMsgError: true });
      })
      .finally(() => {
        this.setData({ photoVerifying: false });
      });
  },

  removePendingPhoto(e) {
    const index = e.currentTarget.dataset.index;
    const pending = [...this.data.pendingPhotos];
    pending.splice(index, 1);
    this.updatePhotoCount({ pendingPhotos: pending });
    if (!pending.length && !(this.data.serverPhotos || []).length) {
      this.setData({ photoMsg: "", photoMsgError: false });
    }
  },

  removeServerPhoto(e) {
    const photoId = e.currentTarget.dataset.photoid;
    const memberId = this.data.memberId;
    if (!photoId || !memberId || this.data.saving) return;
    wx.showModal({
      title: "删除照片",
      content: "确定删除这张已上传的照片吗？",
      confirmText: "删除",
      confirmColor: "#e53935",
      success: (res) => {
        if (!res.confirm) return;
        wx.showLoading({ title: "删除中…", mask: true });
        api
          .deleteMemberPhoto(memberId, photoId, this.data.form.phone)
          .then(() => {
            const next = (this.data.serverPhotos || []).filter((p) => p && p.photoId !== photoId);
            this.updatePhotoCount({ serverPhotos: next });
            this.setData({
              photoMsg: next.length ? "照片已删除" : "已删除，请至少保留 1 张本人生活照",
              photoMsgError: !next.length
            });
          })
          .catch((err) => {
            wx.showToast({
              title: (err && err.message) || "删除失败",
              icon: "none"
            });
          })
          .finally(() => wx.hideLoading());
      }
    });
  },

  toggleConsentAgree() {
    this.setData({
      consentAgree: !this.data.consentAgree,
      formError: "",
      highlightField: ""
    });
  },

  toggleConsentSensitive() {
    this.setData({
      consentSensitive: !this.data.consentSensitive,
      formError: "",
      highlightField: ""
    });
  },

  showConsentPrivacy() {
    this.openConsentDoc("privacy");
  },

  showConsentActivity() {
    this.openConsentDoc("activity");
  },

  showConsentSensitive() {
    this.openConsentDoc("sensitive");
  },

  openConsentDoc(key) {
    const doc = consentDocs[key];
    if (!doc) return;
    this.setData({
      consentDialogVisible: true,
      consentDialogTitle: doc.title,
      consentDialogHtml: doc.html
    });
  },

  closeConsentDialog() {
    this.setData({ consentDialogVisible: false });
  },

  noop() {},

  prevStep() {
    if (this.data.currentStep <= 0) return;
    const next = this.data.currentStep - 1;
    this.setData({
      currentStep: next,
      formError: "",
      highlightField: "",
      nextButtonText: this.getNextButtonText(next, this.data.saving)
    });
    this.refreshStepMeta(next);
    this.resetScroll();
  },

  nextStep() {
    if (this.data.saving) return;
    const err = memberForm.validateStep(
      this.data.currentStep,
      this.data.form,
      this.data.tags,
      this.data.photoCount
    );
    if (err) {
      this.focusValidationError(err);
      return;
    }
    const next = this.data.currentStep + 1;
    if (this.data.currentStep >= memberForm.STEPS.length - 1) {
      this.submitForm();
      return;
    }
    this.setData({
      currentStep: next,
      formError: "",
      highlightField: "",
      nextButtonText: this.getNextButtonText(next, this.data.saving)
    });
    this.refreshStepMeta(next);
    this.resetScroll();
    // 进入照片步时强制刷新，避免编辑资料时旧 URL 无法展示
    if (next === 2 && this.data.memberId) {
      api
        .listMemberPhotos(this.data.memberId)
        .then((photos) => this.applyServerPhotos(photos))
        .catch((err) => {
          console.warn("[profile-edit] refresh photos on step:", err);
        });
    }
  },

  uploadPendingPhotos(memberId, phone) {
    const files = this.data.pendingPhotos || [];
    if (!files.length) return Promise.resolve([]);
    let chain = Promise.resolve();
    files.forEach((item) => {
      chain = chain.then(() => api.uploadMemberPhoto(memberId, item.path, phone));
    });
    return chain;
  },

  leaveAfterSubmit() {
    this.pauseBackConfirm();
    const confirm = this.selectComponent("#backConfirm");
    if (confirm && typeof confirm.leaveNow === "function") {
      confirm.leaveNow();
      return;
    }
    wx.navigateBack({
      fail: () => {
        wx.switchTab({ url: "/pages/profile/profile" });
      }
    });
  },

  submitForm() {
    if (this.data.saving) return;

    const normalizedForm = memberForm.normalizeFormRegions(this.data.form);
    const allErr = memberForm.validateAllSteps(
      normalizedForm,
      this.data.tags,
      this.data.photoCount
    );
    if (allErr) {
      this.focusValidationError(allErr, { stepIndex: allErr.stepIndex, form: normalizedForm });
      return;
    }

    if (!this.data.consentAgree) {
      const msg = "请阅读并勾选《个人信息处理与隐私政策》及《线下婚恋服务知情同意》";
      this.focusValidationError({ message: msg, fieldKey: "consentAgree" }, { toast: true });
      return;
    }
    if (!this.data.consentSensitive) {
      const msg = "请勾选敏感个人信息单独同意（住址、证件照片等）";
      this.focusValidationError({ message: msg, fieldKey: "consentSensitive" }, { toast: true });
      return;
    }

    const phone = session.normalizePhone(normalizedForm.phone);
    if (!phone) {
      this.focusValidationError({ message: "请填写正确的手机号", fieldKey: "phone" }, { stepIndex: 0 });
      return;
    }

    const prepared = memberForm.prepareSubmitPayload(
      normalizedForm,
      this.data.tags,
      this.data.memberId || undefined
    );
    if (prepared.error) {
      const cityStepIndex = memberForm.STEPS.findIndex((step) => step.id === "step2");
      const stepIndex = cityStepIndex >= 0 ? cityStepIndex : 3;
      this.focusValidationError(
        { message: prepared.error, fieldKey: prepared.fieldKey || "hometown" },
        { stepIndex, form: prepared.form }
      );
      return;
    }

    session.savePhone(phone);
    this.setData({
      saving: true,
      formError: "",
      highlightField: "",
      form: prepared.form,
      nextButtonText: "提交中…"
    });
    const wasEdit = !!this.data.memberId;
    const payload = prepared.payload;

    api
      .memberRegister(payload)
      .then((res) => {
        const member = res && res.member ? res.member : res;
        if (!member || !member.memberId) {
          throw new Error("登记失败：未返回会员编号");
        }
        memberSession.persistMember(member);
        session.savePhone(phone);
        session.saveMemberId(member.memberId);
        const token = member.qrPayload && member.qrPayload.token;
        if (token) session.saveMemberToken(token);

        getApp().applyUser({
          phone,
          name:
            (member.profile && (member.profile.coalNickname || member.profile.name)) ||
            member.name ||
            "",
          city: (member.profile && member.profile.city) || "",
          mbti: (member.profile && member.profile.mbti) || "",
          bio: (member.values && member.values.personalityDesc) || "",
          customColor: theme.getThemeColor()
        });
        this.setData({
          memberId: member.memberId,
          isEditMode: true
        });
        return this.uploadPendingPhotos(member.memberId, phone)
          .then(() => ({ member, photoError: "" }))
          .catch((photoErr) => ({
            member,
            photoError: photoErr.message || "照片上传失败"
          }));
      })
      .then((result) => {
        if (!result || !result.member) return;
        const member = result.member;
        const photoError = result.photoError || "";
        this.applyMemberData(member, { skipPhotos: true });
        this.setData({
          pendingPhotos: [],
          formError: photoError,
          photoMsg: photoError ? photoVerify.friendlyPhotoError(photoError) : "照片已上传 ✓",
          photoMsgError: !!photoError,
          nextButtonText: this.getNextButtonText(this.data.currentStep, false)
        });
        return api
          .listMemberPhotos(member.memberId)
          .then((photos) => this.applyServerPhotos(photos))
          .catch(() => {})
          .finally(() => {
            getApp().refreshUser().catch(() => {});
            wx.showToast({
              title: photoError
                ? "资料已保存，照片未全部上传"
                : wasEdit
                  ? "资料已更新"
                  : "登记成功",
              icon: photoError ? "none" : "success"
            });
            // 提交成功后自动返回「我的」
            setTimeout(() => this.leaveAfterSubmit(), photoError ? 1200 : 600);
          });
      })
      .catch((err) => {
        console.error("资料提交失败:", err);
        const msg =
          (err && err.message) ||
          (err && err.errMsg) ||
          "提交失败，请检查网络后重试";
        this.setData({ formError: msg });
        wx.showToast({ title: msg, icon: "none", duration: 3500 });
      })
      .finally(() => {
        this.setData({
          saving: false,
          nextButtonText: this.getNextButtonText(this.data.currentStep, false)
        });
      });
  }
});
