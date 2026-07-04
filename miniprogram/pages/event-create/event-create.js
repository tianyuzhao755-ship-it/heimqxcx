const api = require("../../utils/api");
const theme = require("../../utils/theme");
const nav = require("../../utils/nav");
const session = require("../../utils/session");
const memberSession = require("../../utils/member-session");
const {
  formatLocationWithGeo,
  buildMapMarkers,
  normalizeCoord,
  saveActivityLocationDraft,
  loadActivityLocationDraft,
  clearActivityLocationDraft,
  buildLocationPagePatch,
  chooseMapLocation,
  parseChooseLocationResult,
  formatLocationError,
  getCachedUserLocation
} = require("../../utils/location");
const {
  DEFAULT_CATEGORIES,
  DEFAULT_CATEGORY,
  toPickerDate,
  toPickerTime,
  fromPickerValues,
  mapActivityToForm,
  DEFAULT_REGISTRATION_GROUPS,
  parseRegistrationGroupsFromActivity,
  normalizeRegistrationGroupsInput,
  createEmptyRegistrationGroup,
  stripRegistrationGroupsMarker
} = require("../../utils/social-activity");
const mediaUrl = require("../../utils/media-url");
const mediaPicker = require("../../utils/media-picker");
const privacyAuth = require("../../utils/privacy-auth");

const MAX_IMAGES = 9;

function todayPickerDate() {
  return toPickerDate(new Date().toISOString());
}

function clampStartToNow(startDate, startTime) {
  const startAt = fromPickerValues(startDate, startTime);
  if (!startAt || new Date(startAt).getTime() >= Date.now()) {
    return { startDate, startTime, changed: false };
  }
  const next = new Date(Date.now() + 60000);
  next.setSeconds(0, 0);
  return {
    startDate: toPickerDate(next.toISOString()),
    startTime: toPickerTime(next.toISOString()),
    changed: true
  };
}

function defaultSchedule() {
  const start = new Date(Date.now() + 3 * 24 * 3600 * 1000);
  start.setMinutes(0, 0, 0);
  const end = new Date(start.getTime() + 2 * 3600 * 1000);
  return {
    startDate: toPickerDate(start.toISOString()),
    startTime: toPickerTime(start.toISOString()),
    endDate: toPickerDate(end.toISOString()),
    endTime: toPickerTime(end.toISOString())
  };
}

Page({
  data: {
    editMode: false,
    activityId: "",
    pageTitle: "发布活动",
    submitLabel: "发布活动",
    title: "",
    category: DEFAULT_CATEGORY,
    categories: DEFAULT_CATEGORIES,
    locationName: "",
    locationAddress: "",
    latitude: null,
    longitude: null,
    hasLocation: false,
    locationMarkers: [],
    locationKeyword: "",
    locationResults: [],
    locationSearching: false,
    locationSearchAttempted: false,
    description: "",
    contactInfo: "",
    maxCount: 0,
    registrationGroups: DEFAULT_REGISTRATION_GROUPS.slice(),
    images: [],
    albumPhotos: [],
    albumLoading: false,
    loading: false,
    submitting: false,
    navStyle: "",
    pageStyle: "",
    showPrivacyPopup: false,
    startDateMin: todayPickerDate(),
    ...defaultSchedule()
  },

  onLoad(options) {
    nav.syncNavBar(this);
    privacyAuth.attachPage(this);
    this.setData({ pageStyle: theme.toPageStyle(theme.getThemeColor()) });

    const activityId = options && options.activityId ? String(options.activityId).trim() : "";
    if (activityId) {
      this._editActivityId = activityId;
      this.setData({
        editMode: true,
        activityId,
        pageTitle: "编辑活动",
        submitLabel: "保存修改"
      });
      this.loadActivityForEdit(activityId);
    } else {
      const draft = loadActivityLocationDraft();
      if (draft) {
        this.setData(buildLocationPagePatch(draft));
      }
    }

    api.listSocialActivityCategories().then((res) => {
      const list = (res && res.categories) || DEFAULT_CATEGORIES;
      const defaultCat = (res && res.defaultCategory) || DEFAULT_CATEGORY;
      if (list.length) {
        this.setData({
          categories: list,
          category: list.includes(this.data.category) ? this.data.category : defaultCat
        });
      }
    }).catch(() => {});

    memberSession.resolveMember(api).then((resolved) => {
      const phone =
        (resolved && resolved.member && resolved.member.profile && resolved.member.profile.phone) ||
        session.getPhone();
      if (phone) {
        session.savePhone(phone);
        if (!this.data.contactInfo) {
          this.setData({ contactInfo: phone });
        }
      }
    }).catch(() => {
      const phone = session.getPhone();
      if (phone && !this.data.contactInfo) {
        this.setData({ contactInfo: phone });
      }
    });
  },

  onShow() {
    nav.syncNavBar(this);
    this.setData({
      pageStyle: theme.toPageStyle(theme.getThemeColor()),
      startDateMin: this.getStartDateMin()
    });
  },

  getStartDateMin() {
    if (this.data.editMode && this._originalStartAt) {
      const orig = new Date(this._originalStartAt);
      if (!Number.isNaN(orig.getTime()) && orig.getTime() < Date.now()) {
        return toPickerDate(this._originalStartAt);
      }
    }
    return todayPickerDate();
  },

  shouldEnforceFutureStart() {
    if (!this.data.editMode) return true;
    if (!this._originalStartAt) return true;
    const orig = new Date(this._originalStartAt);
    return Number.isNaN(orig.getTime()) || orig.getTime() > Date.now();
  },

  applyStartSchedule(startDate, startTime, toastOnClamp) {
    if (!this.shouldEnforceFutureStart()) {
      this.setData({ startDate, startTime });
      return;
    }
    const clamped = clampStartToNow(startDate, startTime);
    this.setData({ startDate: clamped.startDate, startTime: clamped.startTime });
    if (toastOnClamp && clamped.changed) {
      wx.showToast({ title: "开始时间不能早于当前时间", icon: "none" });
    }
  },

  goBack() {
    wx.navigateBack();
  },

  loadActivityForEdit(activityId) {
    this.setData({ loading: true });
    api
      .getSocialActivity(activityId)
      .then((res) => {
        const activity = (res && res.activity) || res;
        if (!activity || !activity.activityId) {
          throw new Error("活动不存在");
        }
        const form = mapActivityToForm(activity);
        const registrationGroups = parseRegistrationGroupsFromActivity(activity);
        this._originalStartAt = activity.startAt || form.startAt || "";
        return mediaUrl.resolveActivityImagesForEdit(form.images).then((images) => {
          this.setData({
            ...form,
            description: stripRegistrationGroupsMarker(form.description || activity.description || ""),
            registrationGroups,
            images,
            category: form.category || this.data.category,
            startDateMin: this.getStartDateMin(),
            loading: false
          });
          this.loadAlbumForEdit(activityId);
        });
      })
      .catch((err) => {
        this.setData({ loading: false });
        wx.showToast({ title: err.message || "加载活动失败", icon: "none" });
        setTimeout(() => wx.navigateBack(), 1200);
      });
  },

  loadAlbumForEdit(activityId) {
    if (!activityId) return;
    this.setData({ albumLoading: true });
    api
      .getSocialActivityAlbum(activityId)
      .then((data) => {
        const photos = (data.photos || []).map((item) => ({
          ...item,
          url: mediaUrl.toAbsoluteUrl(item.url)
        }));
        return mediaUrl.resolveAlbumPhotos(photos).then((resolved) => {
          this.setData({ albumPhotos: resolved, albumLoading: false });
        });
      })
      .catch(() => {
        this.setData({ albumPhotos: [], albumLoading: false });
      });
  },

  previewImages(e) {
    const index = Number(e.currentTarget.dataset.index);
    const urls = (this.data.images || []).map((item) => item.displaySrc || item.src).filter(Boolean);
    if (!urls.length) return;
    wx.previewImage({
      current: urls[Number.isFinite(index) ? index : 0] || urls[0],
      urls
    });
  },

  previewAlbumPhoto(e) {
    const index = Number(e.currentTarget.dataset.index);
    const urls = (this.data.albumPhotos || []).map((item) => item.url).filter(Boolean);
    if (!urls.length) return;
    wx.previewImage({
      current: urls[Number.isFinite(index) ? index : 0] || urls[0],
      urls
    });
  },

  goActivityDetail() {
    const activityId = this.data.activityId;
    if (!activityId) return;
    wx.navigateTo({ url: `/pages/event-detail/event-detail?id=${encodeURIComponent(activityId)}` });
  },

  applyLocation(res) {
    const parsed = parseChooseLocationResult(res);
    if (!parsed) {
      wx.showToast({ title: "地点坐标无效，请重选", icon: "none" });
      return;
    }
    const patch = {
      locationName: parsed.locationName,
      locationAddress: parsed.locationAddress,
      latitude: parsed.latitude,
      longitude: parsed.longitude,
      hasLocation: true,
      locationMarkers: buildMapMarkers(parsed.latitude, parsed.longitude, this.data.activityId || 1)
    };
    this.setData(patch);
    if (!this.data.editMode) {
      saveActivityLocationDraft(patch);
    }
    wx.showToast({ title: "地点已保存", icon: "success", duration: 1200 });
  },

  onLocationKeywordInput(e) {
    this.setData({ locationKeyword: e.detail.value || "" });
  },

  searchLocation() {
    const keyword = (this.data.locationKeyword || "").trim();
    if (!keyword) {
      wx.showToast({ title: "请输入地点关键词", icon: "none" });
      return;
    }
    if (this._searchingLocation) return;

    this._searchingLocation = true;
    this.setData({ locationSearching: true, locationSearchAttempted: true, locationResults: [] });

    const cached = getCachedUserLocation();
    const extra = {};
    if (cached && Number.isFinite(cached.latitude) && Number.isFinite(cached.longitude)) {
      extra.lat = cached.latitude;
      extra.lng = cached.longitude;
    }

    api
      .searchPlaces(keyword, extra)
      .then((res) => {
        const places = (res && res.places) || [];
        this.setData({ locationResults: places });
        if (!places.length) {
          const hint = (res && res.hint) || "未找到相关地点";
          wx.showToast({ title: hint, icon: "none", duration: hint.length > 10 ? 2500 : 1500 });
        }
      })
      .catch((err) => {
        this.setData({ locationResults: [] });
        const msg = err.message || "搜索失败";
        if (/未配置|TENCENT_MAP_KEY/i.test(msg)) {
          wx.showToast({ title: "请配置地图 Key 或使用地图选点", icon: "none", duration: 2500 });
          return;
        }
        wx.showToast({ title: msg, icon: "none" });
      })
      .finally(() => {
        this._searchingLocation = false;
        this.setData({ locationSearching: false });
      });
  },

  pickLocationResult(e) {
    const index = Number(e.currentTarget.dataset.index);
    const place = (this.data.locationResults || [])[index];
    if (!place) return;
    const latitude = normalizeCoord(place.latitude);
    const longitude = normalizeCoord(place.longitude);
    if (latitude == null || longitude == null) {
      wx.showToast({ title: "地点坐标无效", icon: "none" });
      return;
    }
    this.applyLocation({
      name: place.name || place.address || "已选位置",
      address: place.address || "",
      latitude,
      longitude
    });
    this.setData({
      locationKeyword: place.name || this.data.locationKeyword,
      locationResults: [],
      locationSearchAttempted: false
    });
  },

  chooseLocation() {
    if (this._choosingLocation) return;
    this._choosingLocation = true;
    chooseMapLocation()
      .then((res) => this.applyLocation(res))
      .catch((err) => {
        const title = formatLocationError(err);
        if (title) wx.showToast({ title, icon: "none", duration: 2500 });
      })
      .finally(() => {
        this._choosingLocation = false;
      });
  },

  previewChosenLocation() {
    if (!this.data.hasLocation) return;
    const latitude = normalizeCoord(this.data.latitude);
    const longitude = normalizeCoord(this.data.longitude);
    if (latitude == null || longitude == null) return;
    wx.openLocation({
      latitude,
      longitude,
      name: this.data.locationName || "活动地点",
      address: this.data.locationAddress || "",
      scale: 16
    });
  },

  onTitle(e) { this.setData({ title: e.detail.value }); },
  pickCategory(e) { this.setData({ category: e.currentTarget.dataset.cat }); },
  onDescription(e) { this.setData({ description: e.detail.value }); },
  onContact(e) { this.setData({ contactInfo: e.detail.value }); },
  onMaxCount(e) {
    const val = Number(e.detail.value);
    const capped = Number.isFinite(val) ? Math.min(88, Math.max(0, val)) : 0;
    this.setData({ maxCount: capped });
  },

  addRegistrationGroup() {
    const groups = (this.data.registrationGroups || []).slice();
    if (groups.length >= 8) {
      wx.showToast({ title: "最多 8 个分组", icon: "none" });
      return;
    }
    groups.push(createEmptyRegistrationGroup(`分组${groups.length + 1}`));
    this.setData({ registrationGroups: groups });
  },

  removeRegistrationGroup(e) {
    const index = Number(e.currentTarget.dataset.index);
    const groups = (this.data.registrationGroups || []).slice();
    if (groups.length <= 1) {
      wx.showToast({ title: "至少保留一个分组", icon: "none" });
      return;
    }
    if (!Number.isFinite(index) || index < 0 || index >= groups.length) return;
    groups.splice(index, 1);
    this.setData({ registrationGroups: groups });
  },

  onGroupNameInput(e) {
    const index = Number(e.currentTarget.dataset.index);
    const value = (e.detail.value || "").trim();
    const groups = (this.data.registrationGroups || []).slice();
    if (!groups[index]) return;
    groups[index] = { ...groups[index], name: value };
    this.setData({ registrationGroups: groups });
  },

  onGroupQuotaInput(e) {
    const index = Number(e.currentTarget.dataset.index);
    const raw = parseInt(e.detail.value, 10);
    const maxParticipants = Number.isFinite(raw) && raw >= 0 ? Math.min(88, raw) : 0;
    const groups = (this.data.registrationGroups || []).slice();
    if (!groups[index]) return;
    groups[index] = { ...groups[index], maxParticipants };
    this.setData({ registrationGroups: groups });
  },

  onGroupDescInput(e) {
    const index = Number(e.currentTarget.dataset.index);
    const value = (e.detail.value || "").trim();
    const groups = (this.data.registrationGroups || []).slice();
    if (!groups[index]) return;
    groups[index] = { ...groups[index], description: value };
    this.setData({ registrationGroups: groups });
  },

  onStartDate(e) {
    this.applyStartSchedule(e.detail.value, this.data.startTime, true);
  },
  onStartTime(e) {
    this.applyStartSchedule(this.data.startDate, e.detail.value, true);
  },
  onEndDate(e) { this.setData({ endDate: e.detail.value }); },
  onEndTime(e) { this.setData({ endTime: e.detail.value }); },

  chooseImages() {
    if (this._choosingImages) return;
    const images = this.data.images || [];
    const remain = MAX_IMAGES - images.length;
    if (remain <= 0) {
      wx.showToast({ title: `最多上传 ${MAX_IMAGES} 张`, icon: "none" });
      return;
    }

    this._choosingImages = true;
    mediaPicker
      .pickImages(remain)
      .then((tempFiles) => {
        this._choosingImages = false;
        const files = (tempFiles || []).filter((file) => file.tempFilePath || file.path || file);
        if (!files.length) return;
        const next = images.slice();
        files.forEach((file, idx) => {
          const src = file.tempFilePath || file.path || file;
          next.push({
            key: `local-${Date.now()}-${idx}`,
            src,
            displaySrc: src,
            local: true
          });
        });
        this.setData({ images: next.slice(0, MAX_IMAGES) });
      })
      .catch((err) => {
        this._choosingImages = false;
        const title = mediaPicker.formatMediaPickerError(err);
        if (title) wx.showToast({ title, icon: "none", duration: 2500 });
      });
  },

  removeImage(e) {
    const { key, index } = e.currentTarget.dataset;
    const idx = Number(index);
    const images = (this.data.images || []).slice();
    const target = Number.isFinite(idx) ? images[idx] : images.find((item) => item.key === key);
    if (!target) return;

    const doRemove = () => {
      const next = images.filter((item) => item.key !== target.key);
      this.setData({ images: next });
    };

    if (target.local) {
      doRemove();
      return;
    }

    if (!this.data.activityId || !target.imageIndex) {
      doRemove();
      return;
    }

    wx.showModal({
      title: "删除图片",
      content: "确定删除这张活动图片吗？",
      success: (res) => {
        if (!res.confirm) return;
        api
          .deleteSocialActivityImage(this.data.activityId, target.imageIndex)
          .then(() => {
            wx.showToast({ title: "已删除", icon: "success" });
            this.loadActivityForEdit(this.data.activityId);
          })
          .catch((err) => wx.showToast({ title: err.message || "删除失败", icon: "none" }));
      }
    });
  },

  buildPayload() {
    const latitude = normalizeCoord(this.data.latitude);
    const longitude = normalizeCoord(this.data.longitude);
    const startAt = fromPickerValues(this.data.startDate, this.data.startTime);
    if (!startAt) {
      return { error: "请填写开始时间" };
    }
    if (this.shouldEnforceFutureStart() && new Date(startAt).getTime() < Date.now()) {
      return { error: "开始时间不能早于当前时间" };
    }

    let endAt = null;
    if (this.data.endDate) {
      endAt = fromPickerValues(this.data.endDate, this.data.endTime);
      if (endAt && new Date(endAt) <= new Date(startAt)) {
        return { error: "结束时间须晚于开始时间" };
      }
    }

    const locationLabel = this.data.locationAddress
      ? `${this.data.locationName} · ${this.data.locationAddress}`
      : this.data.locationName;
    const location = formatLocationWithGeo(locationLabel, latitude, longitude);
    const phone = session.getPhone();
    const contactInfo = (this.data.contactInfo || "").trim() || phone || "";

    const registrationGroups = normalizeRegistrationGroupsInput(this.data.registrationGroups);
    if (!registrationGroups.length || !registrationGroups[0].name) {
      return { error: "请填写报名分组名称" };
    }

    return {
      payload: {
        title: this.data.title.trim(),
        category: this.data.category,
        location,
        startAt,
        endAt,
        maxParticipants: this.data.maxCount || 0,
        description: this.data.description.trim(),
        registrationGroups,
        contactInfo,
        status: "published"
      }
    };
  },

  uploadPendingImages(activityId) {
    const pending = (this.data.images || []).filter((item) => item.local).map((item) => item.src);
    if (!pending.length) return Promise.resolve(false);
    wx.showLoading({ title: "上传图片中…", mask: true });
    return api
      .uploadSocialActivityImages(activityId, pending)
      .then(() => true)
      .finally(() => wx.hideLoading());
  },

  submit() {
    if (!session.getMemberId()) {
      wx.showToast({ title: "请先完成会员登记", icon: "none" });
      return;
    }
    if (!this.data.title.trim()) {
      wx.showToast({ title: "请填写活动标题", icon: "none" });
      return;
    }
    if (!this.data.hasLocation) {
      wx.showToast({ title: "请先选择并保存活动地点", icon: "none" });
      return;
    }

    const latitude = normalizeCoord(this.data.latitude);
    const longitude = normalizeCoord(this.data.longitude);
    if (latitude == null || longitude == null || !this.data.locationName) {
      wx.showToast({ title: "地点坐标无效，请重新选择", icon: "none" });
      return;
    }

    const built = this.buildPayload();
    if (built.error) {
      wx.showToast({ title: built.error, icon: "none" });
      return;
    }

    this.setData({ submitting: true });

    memberSession
      .resolveMember(api)
      .then(() => {
        if (this.data.editMode && this.data.activityId) {
          return api.updateSocialActivity(this.data.activityId, built.payload).then((res) => ({
            activityId: this.data.activityId,
            res
          }));
        }
        return api.createSocialActivity(built.payload).then((res) => ({
          activityId: res && res.activity && res.activity.activityId,
          res
        }));
      })
      .then(({ activityId }) => {
        if (!activityId) {
          return Promise.reject(new Error("活动保存失败"));
        }
        return this.uploadPendingImages(activityId).then((uploaded) => ({ activityId, uploaded }));
      })
      .then(({ activityId, uploaded }) => {
        if (this.data.editMode && uploaded) {
          return this.loadActivityForEdit(activityId).then(() => activityId);
        }
        return activityId;
      })
      .then(() => {
        if (!this.data.editMode) {
          clearActivityLocationDraft();
        }
        wx.showToast({
          title: this.data.editMode ? "保存成功" : "已提交审核",
          icon: "success"
        });
        if (!this.data.editMode) {
          setTimeout(() => {
            wx.showModal({
              title: "等待审核",
              content: "活动已提交后台审核，通过后将展示在活动列表中。可在「我的活动」查看进度。",
              showCancel: false,
              confirmText: "知道了",
              success: () => wx.navigateBack()
            });
          }, 400);
          return;
        }
        setTimeout(() => wx.navigateBack(), 1000);
      })
      .catch((err) => wx.showToast({ title: err.message || "保存失败", icon: "none" }))
      .finally(() => this.setData({ submitting: false }));
  }
});
