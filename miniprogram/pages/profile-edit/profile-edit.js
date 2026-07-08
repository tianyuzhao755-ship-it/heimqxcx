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

const MAX_PHOTOS = 6;

function createPageData() {
  const form = memberForm.emptyForm();
  const tags = memberForm.emptyTags();
  return Object.assign({
    pageStyle: theme.toPageStyle(theme.DEFAULT_COLOR),
    navStyle: "",
    pageReady: true,
    pageLoading: false,
    currentStep: 0,
    saving: false,
    formError: "",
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
    showPrefsSection: false,
    stepTitle: "基础联系",
    stepShort: "联系",
    stepHeadline: "嘿，新朋友 👋",
    stepCopy: "先从「你是谁」开始——接下来咱们会聊三观与生活方式，那才是煤球最看重的部分",
    stepPriority: false,
    stepBadge: "STEP 01",
    stepFraction: "1/6",
    stepTotal: 6,
    stepDots: [],
    nextButtonText: "下一步",
    scrollTop: 0,
    optionLists: memberForm.SELECT
  }, memberForm.buildUiState(form, tags));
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
        .catch(() => {});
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

  onStepDotTap(e) {
    const idx = Number(e.currentTarget.dataset.index);
    if (!Number.isFinite(idx) || idx < 0 || idx >= this.data.currentStep) return;
    this.setData({
      currentStep: idx,
      formError: "",
      nextButtonText: this.getNextButtonText(idx, this.data.saving)
    });
    this.refreshStepMeta(idx);
    this.resetScroll();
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
    const patch = Object.assign({}, memberForm.buildUiState(form, tags), extra || {});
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
    const list = photos || [];
    this.updatePhotoCount({ serverPhotos: list });
    if (!list.some((photo) => photo && mediaUrl.needsDownload(photo.url))) {
      return Promise.resolve(list);
    }
    return mediaUrl.resolvePhotoList(list, (updated, index) => {
      const serverPhotos = [...(this.data.serverPhotos || [])];
      if (serverPhotos[index]) {
        serverPhotos[index] = updated;
        this.updatePhotoCount({ serverPhotos });
      }
    }).then((resolved) => {
      this.updatePhotoCount({ serverPhotos: resolved });
      return resolved;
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
    wx.navigateBack();
  },

  onFieldInput(e) {
    const field = e.currentTarget.dataset.field;
    if (!field) return;
    const value = e.detail.value;
    const patch = { [`form.${field}`]: value, formError: "" };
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
    const patch = { [`form.${field}`]: value, formError: "" };
    patch[`picker_${field}`] = e.detail.value;
    if (field === "gender") {
      let appearanceType = this.data.form.appearanceType || "";
      const allowed = memberForm.getSelfAppearanceTags(value);
      if (appearanceType && !allowed.includes(appearanceType)) appearanceType = "";
      patch["form.appearanceType"] = appearanceType;
    }
    this.setData(patch);
    if (field === "gender") this.refreshUi();
    else {
      const nextForm = Object.assign({}, this.data.form);
      nextForm[field] = value;
      this.setData(memberForm.buildPickerIndices(nextForm));
    }
  },

  onIndustryPickerChange(e) {
    const options = memberForm.withEmptyLabel(memberForm.EMPLOYMENT_OPTIONS, "选填");
    const value = memberForm.normalizeOptionalSelect(options[e.detail.value] || "");
    this.setData({
      "form.industry": value,
      picker_industry: e.detail.value,
      formError: ""
    });
  },

  onBirthYearChange(e) {
    const value = this.data.birthYearOptions[e.detail.value] || "";
    this.setData({
      "form.birthYear": value,
      picker_birthYear: e.detail.value,
      formError: ""
    });
  },

  onBirthMonthChange(e) {
    const value = this.data.birthMonthOptions[e.detail.value] || "";
    this.setData({
      "form.birthMonth": value,
      picker_birthMonth: e.detail.value,
      formError: ""
    });
  },

  onToggleTag(e) {
    const group = e.currentTarget.dataset.group;
    const tag = e.currentTarget.dataset.tag;
    const limit = memberForm.TAG_LIMITS[group];
    if (!group || !tag || !limit) return;
    const next = memberForm.toggleTagList(this.data.tags[group], tag, limit);
    this.setData({ [`tags.${group}`]: next, formError: "" });
    this.refreshUi();
  },

  onSelfAppearanceTap(e) {
    const tag = e.currentTarget.dataset.tag;
    if (!tag) return;
    const next = memberForm.toggleSelfAppearanceType(this.data.form.appearanceType, tag);
    this.setData({ "form.appearanceType": next, formError: "" });
    this.refreshUi();
  },

  togglePrefsSection() {
    this.setData({ showPrefsSection: !this.data.showPrefsSection });
  },

  choosePhotos() {
    if (this.data.photoVerifying || this.data.saving) return;
    const remain = MAX_PHOTOS - this.data.photoCount;
    if (remain <= 0) {
      wx.showToast({ title: "最多 6 张照片", icon: "none" });
      return;
    }
    wx.chooseMedia({
      count: remain,
      mediaType: ["image"],
      sourceType: ["album", "camera"],
      sizeType: ["compressed"],
      success: (res) => {
        this.processChosenPhotos(res.tempFiles || []);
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
      photoMsg: "正在检测真人生活照…",
      photoMsgError: false,
      formError: ""
    });

    const pending = [...(this.data.pendingPhotos || [])];
    const accepted = [];
    let lastError = "";

    let chain = Promise.resolve();
    picked.forEach((file) => {
      chain = chain.then(() => {
        if (pending.length + (this.data.serverPhotos || []).length >= MAX_PHOTOS) {
          return null;
        }
        return photoVerify
          .verifyPhoto(file.tempFilePath, file.size)
          .then((result) => {
            if (!result.ok) {
              lastError = photoVerify.friendlyPhotoError(result.reason || "真人生活照检测未通过");
              return null;
            }
            return {
              path: result.path || file.tempFilePath,
              verified: true,
              score: result.score || 0
            };
          });
      }).then((item) => {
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
              photoMsg: `已添加 ${accepted.length} 张通过检测的照片`,
              photoMsgError: true
            });
          } else {
            this.setData({
              photoMsg:
                accepted.length > 1
                  ? `已通过真人生活照检测，共 ${accepted.length} 张 ✓`
                  : "照片已通过真人生活照检测 ✓",
              photoMsgError: false
            });
          }
        } else if (lastError) {
          this.setData({ photoMsg: lastError, photoMsgError: true });
        }
      })
      .catch((err) => {
        const msg = photoVerify.friendlyPhotoError((err && err.message) || "照片检测失败");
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

  prevStep() {
    if (this.data.currentStep <= 0) return;
    const next = this.data.currentStep - 1;
    this.setData({
      currentStep: next,
      formError: "",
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
      this.setData({ formError: err });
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
      nextButtonText: this.getNextButtonText(next, this.data.saving)
    });
    this.refreshStepMeta(next);
    this.resetScroll();
    if (next === 2 && this.data.memberId && !(this.data.serverPhotos || []).length) {
      api
        .listMemberPhotos(this.data.memberId)
        .then((photos) => this.applyServerPhotos(photos))
        .catch(() => {});
    }
  },

  uploadPendingPhotos(memberId, phone) {
    const files = this.data.pendingPhotos || [];
    if (!files.length) return Promise.resolve([]);
    const unverified = files.filter((item) => !item.verified);
    if (unverified.length) {
      return Promise.reject(
        new Error("部分照片尚未通过真人生活照检测，请移除后重新选择本人照片")
      );
    }
    let chain = Promise.resolve();
    files.forEach((item) => {
      chain = chain.then(() => api.uploadMemberPhoto(memberId, item.path, phone));
    });
    return chain;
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
      this.setData({
        currentStep: allErr.stepIndex,
        formError: allErr.message,
        form: normalizedForm,
        nextButtonText: this.getNextButtonText(allErr.stepIndex, false)
      });
      this.refreshStepMeta(allErr.stepIndex);
      this.resetScroll();
      wx.showToast({ title: allErr.message, icon: "none", duration: 3000 });
      return;
    }

    const phone = session.normalizePhone(normalizedForm.phone);
    if (!phone) {
      this.setData({ formError: "请填写正确的手机号" });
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
      this.setData({
        currentStep: stepIndex,
        form: prepared.form,
        formError: prepared.error,
        nextButtonText: this.getNextButtonText(stepIndex, false)
      });
      this.refreshStepMeta(stepIndex);
      this.resetScroll();
      wx.showToast({ title: prepared.error, icon: "none", duration: 3000 });
      return;
    }

    session.savePhone(phone);
    this.setData({
      saving: true,
      formError: "",
      form: prepared.form,
      nextButtonText: "提交中…"
    });
    const wasEdit = !!this.data.memberId;
    const payload = prepared.payload;

    api
      .memberRegister(payload)
      .then((member) => {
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
          name: (member.profile && member.profile.name) || member.name || "",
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
        this.setData({
          pendingPhotos: [],
          formError: photoError,
          photoMsg: photoError ? photoVerify.friendlyPhotoError(photoError) : "照片已通过真人生活照检测并上传 ✓",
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
            if (!photoError) setTimeout(() => wx.navigateBack(), 800);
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
