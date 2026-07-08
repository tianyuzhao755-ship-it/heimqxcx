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
  buildLocationDisplay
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

const MAX_IMAGES = 9;
const MIN_IMAGES = 1;
const DEFAULT_END_GAP_MS = 2 * 3600 * 1000;
const MAP_MARKER_OPTS = { defaultIcon: true };

function todayPickerDate() {
  return toPickerDate(new Date().toISOString());
}

function pickerFromMs(ms) {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return null;
  return {
    date: toPickerDate(d.toISOString()),
    time: toPickerTime(d.toISOString())
  };
}

function clampStartToNow(startDate, startTime) {
  const startAt = fromPickerValues(startDate, startTime);
  if (!startAt || new Date(startAt).getTime() >= Date.now()) {
    return { startDate, startTime, changed: false };
  }
  const next = new Date(Date.now() + 60000);
  next.setSeconds(0, 0);
  const patch = pickerFromMs(next.getTime());
  return {
    startDate: patch.date,
    startTime: patch.time,
    changed: true
  };
}

function ensureEndAfterStart(startDate, startTime, endDate, endTime, gapMs) {
  const startAt = fromPickerValues(startDate, startTime);
  if (!startAt) {
    return { endDate, endTime, changed: false };
  }
  const endAt = endDate ? fromPickerValues(endDate, endTime) : null;
  const minEndMs = new Date(startAt).getTime() + (gapMs || DEFAULT_END_GAP_MS);
  if (!endAt || new Date(endAt).getTime() <= new Date(startAt).getTime()) {
    const patch = pickerFromMs(minEndMs);
    return { endDate: patch.date, endTime: patch.time, changed: true };
  }
  return { endDate, endTime, changed: false };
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
    locationDisplay: "",
    latitude: null,
    longitude: null,
    hasLocation: false,
    locationMarkers: [],
    description: "",
    maxCount: 0,
    registrationGroups: DEFAULT_REGISTRATION_GROUPS.slice(),
    images: [],
    MIN_IMAGES,
    imageDragging: false,
    dragFromIndex: -1,
    dragOverIndex: -1,
    imagesOrderDirty: false,
    albumPhotos: [],
    albumLoading: false,
    loading: false,
    submitting: false,
    navStyle: "",
    pageStyle: "",
    startDateMin: todayPickerDate(),
    endDateMin: todayPickerDate(),
    scheduleHint: "",
    ...defaultSchedule()
  },

  onLoad(options) {
    nav.syncNavBar(this);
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
        this.setData(buildLocationPagePatch(draft, MAP_MARKER_OPTS));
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
  },

  onShow() {
    nav.syncNavBar(this);
    this.syncScheduleConstraints();
    const activityId = this.data.activityId;
    if (!this.data.editMode || !activityId) return;
    try {
      if (wx.getStorageSync("activity_images_stale") === activityId) {
        wx.removeStorageSync("activity_images_stale");
        this.loadActivityForEdit(activityId);
      }
    } catch (e) {}
  },

  syncScheduleConstraints() {
    this.setData({
      pageStyle: theme.toPageStyle(theme.getThemeColor()),
      startDateMin: this.getStartDateMin(),
      endDateMin: this.getEndDateMin(),
      scheduleHint: this.buildScheduleHint()
    });
  },

  getEndDateMin() {
    return this.data.startDate || todayPickerDate();
  },

  buildScheduleHint() {
    const startAt = fromPickerValues(this.data.startDate, this.data.startTime);
    const endAt = fromPickerValues(this.data.endDate, this.data.endTime);
    if (!startAt) return "";
    if (this.shouldEnforceFutureStart() && new Date(startAt).getTime() < Date.now()) {
      return "开始时间不能早于当前时间";
    }
    if (this.data.endDate && endAt && new Date(endAt) <= new Date(startAt)) {
      return "结束时间须晚于开始时间";
    }
    return "";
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
    let nextStartDate = startDate;
    let nextStartTime = startTime;
    if (this.shouldEnforceFutureStart()) {
      const clamped = clampStartToNow(startDate, startTime);
      nextStartDate = clamped.startDate;
      nextStartTime = clamped.startTime;
      if (toastOnClamp && clamped.changed) {
        wx.showToast({ title: "开始时间不能早于当前时间", icon: "none" });
      }
    }
    const endAdjusted = ensureEndAfterStart(
      nextStartDate,
      nextStartTime,
      this.data.endDate,
      this.data.endTime,
      DEFAULT_END_GAP_MS
    );
    this.setData({
      startDate: nextStartDate,
      startTime: nextStartTime,
      endDate: endAdjusted.endDate,
      endTime: endAdjusted.endTime,
      endDateMin: nextStartDate,
      scheduleHint: ""
    });
    this.setData({ scheduleHint: this.buildScheduleHint() });
    if (toastOnClamp && endAdjusted.changed) {
      wx.showToast({ title: "已自动调整结束时间", icon: "none", duration: 1200 });
    }
  },

  applyEndSchedule(endDate, endTime, toastOnAdjust) {
    const startAt = fromPickerValues(this.data.startDate, this.data.startTime);
    const endAt = fromPickerValues(endDate, endTime);
    if (!startAt) {
      this.setData({ endDate, endTime });
      this.syncScheduleConstraints();
      return;
    }
    if (!endDate || !endAt || new Date(endAt) <= new Date(startAt)) {
      const adjusted = ensureEndAfterStart(
        this.data.startDate,
        this.data.startTime,
        endDate,
        endTime,
        DEFAULT_END_GAP_MS
      );
      this.setData({
        endDate: adjusted.endDate,
        endTime: adjusted.endTime,
        scheduleHint: this.buildScheduleHint()
      });
      if (toastOnAdjust) {
        wx.showToast({ title: "结束时间须晚于开始时间", icon: "none" });
      }
      return;
    }
    this.setData({ endDate, endTime, scheduleHint: "" });
    this.syncScheduleConstraints();
  },

  goBack() {
    wx.navigateBack();
  },

  loadActivityForEdit(activityId) {
    this.setData({ loading: true });
    return api
      .getSocialActivity(activityId)
      .then((res) => {
        const activity = (res && res.activity) || res;
        if (!activity || !activity.activityId) {
          throw new Error("活动不存在");
        }
        return this.applyActivityFormFromServer(activity);
      })
      .catch((err) => {
        this.setData({ loading: false });
        wx.showToast({ title: err.message || "加载活动失败", icon: "none" });
        setTimeout(() => wx.navigateBack(), 1200);
      });
  },

  applyActivityFormFromServer(activity) {
    const form = mapActivityToForm(activity);
    const registrationGroups = parseRegistrationGroupsFromActivity(activity);
    this._originalStartAt = activity.startAt || form.startAt || "";
    return mediaUrl.resolveActivityImagesForEdit(form.images).then((images) => {
      const patch = {
        ...form,
        description: stripRegistrationGroupsMarker(form.description || activity.description || ""),
        registrationGroups,
        images,
        category: form.category || this.data.category,
        startDateMin: this.getStartDateMin(),
        endDateMin: form.startDate || todayPickerDate(),
        scheduleHint: "",
        loading: false,
        imagesOrderDirty: false
      };
      if (patch.hasLocation) {
        patch.locationMarkers = buildMapMarkers(
          patch.latitude,
          patch.longitude,
          activity.activityId || 1,
          MAP_MARKER_OPTS
        );
        patch.locationDisplay = buildLocationDisplay(patch.locationName, patch.locationAddress);
      }
      this.setData(patch);
      this.loadAlbumForEdit(activity.activityId);
      return patch;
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
    if (this.data.imageDragging) return;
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
      locationDisplay: buildLocationDisplay(parsed.locationName, parsed.locationAddress),
      latitude: parsed.latitude,
      longitude: parsed.longitude,
      hasLocation: true,
      locationMarkers: buildMapMarkers(
        parsed.latitude,
        parsed.longitude,
        this.data.activityId || 1,
        MAP_MARKER_OPTS
      )
    };
    this.setData(patch);
    if (!this.data.editMode) {
      saveActivityLocationDraft(patch);
    }
    wx.showToast({ title: "地点已保存", icon: "success", duration: 1200 });
  },

  openLocationPicker() {
    this.chooseLocation();
  },

  chooseLocation() {
    if (this._choosingLocation) return;
    this._choosingLocation = true;
    const preferred =
      this.data.hasLocation && this.data.latitude != null && this.data.longitude != null
        ? { latitude: this.data.latitude, longitude: this.data.longitude }
        : null;
    chooseMapLocation(preferred)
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
  onEndDate(e) {
    this.applyEndSchedule(e.detail.value, this.data.endTime, true);
  },
  onEndTime(e) {
    this.applyEndSchedule(this.data.endDate, e.detail.value, true);
  },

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
    const images = (this.data.images || []).slice();
    if (images.length <= MIN_IMAGES) {
      wx.showToast({ title: `至少保留 ${MIN_IMAGES} 张活动图片`, icon: "none" });
      return;
    }

    const { key, index } = e.currentTarget.dataset;
    const idx = Number(index);
    const target = Number.isFinite(idx) ? images[idx] : images.find((item) => item.key === key);
    if (!target) return;

    const doRemove = () => {
      const next = images.filter((item) => item.key !== target.key);
      this.setData({ images: next, imagesOrderDirty: true });
    };

    if (target.local) {
      doRemove();
      return;
    }

    const remoteIndex = Number(target.imageIndex);
    const hasRemoteIndex =
      this.data.activityId && Number.isFinite(remoteIndex) && remoteIndex >= 1;

    if (!hasRemoteIndex) {
      doRemove();
      return;
    }

    wx.showModal({
      title: "删除图片",
      content: "确定删除这张活动图片吗？",
      success: (res) => {
        if (!res.confirm) return;
        api
          .deleteSocialActivityImage(this.data.activityId, remoteIndex)
          .then(() => {
            wx.showToast({ title: "已删除", icon: "success" });
            this.loadActivityForEdit(this.data.activityId);
          })
          .catch((err) => wx.showToast({ title: err.message || "删除失败", icon: "none" }));
      }
    });
  },

  onStripTouchMove(e) {
    if (this.data.imageDragging) {
      this.onImageTouchMove(e);
    }
  },

  onImageLongPress(e) {
    if (this._choosingImages || this.data.submitting) return;
    const index = Number(e.currentTarget.dataset.index);
    if (!Number.isFinite(index)) return;
    this._dragFromIndex = index;
    this.setData({
      imageDragging: true,
      dragFromIndex: index,
      dragOverIndex: index
    });
    wx.vibrateShort({ type: "light" });
  },

  onImageTouchMove(e) {
    if (!this.data.imageDragging) return;
    const touch = e.touches && e.touches[0];
    if (!touch) return;
    const query = wx.createSelectorQuery().in(this);
    query.selectAll(".image-tile--sortable").boundingClientRect();
    query.exec((res) => {
      const rects = (res && res[0]) || [];
      let over = this.data.dragFromIndex;
      rects.forEach((rect, idx) => {
        if (
          touch.clientX >= rect.left &&
          touch.clientX <= rect.right &&
          touch.clientY >= rect.top &&
          touch.clientY <= rect.bottom
        ) {
          over = idx;
        }
      });
      if (over === this.data.dragOverIndex) return;
      const from = this.data.dragFromIndex;
      if (Number.isFinite(from) && Number.isFinite(over) && from !== over) {
        this.moveImageItem(from, over, over === 0);
        this._dragFromIndex = over;
        this.setData({ dragFromIndex: over, dragOverIndex: over });
      } else {
        this.setData({ dragOverIndex: over });
      }
    });
  },

  onImageTouchEnd() {
    if (!this.data.imageDragging) return;
    const orderDirty = this.data.imagesOrderDirty;
    const editMode = this.data.editMode;
    const activityId = this.data.activityId;
    this._dragFromIndex = -1;
    this.setData({
      imageDragging: false,
      dragFromIndex: -1,
      dragOverIndex: -1
    });
    if (editMode && activityId && orderDirty) {
      this.persistImageOrder();
    }
  },

  markActivityListsStale() {
    try {
      const ts = Date.now();
      wx.setStorageSync("events_list_stale", ts);
      wx.setStorageSync("my_activities_list_stale", ts);
      const activityId = this.data.activityId;
      if (activityId) {
        wx.setStorageSync("activity_images_stale", activityId);
      }
    } catch (e) {}
  },

  persistImageOrder(options) {
    const silent = !!(options && options.silent);
    const force = !!(options && options.force);
    const activityId = this.data.activityId;
    const images = ((options && options.images) || this.data.images || []).slice();
    if (!activityId || images.length <= 1) return Promise.resolve(false);
    if (!this.data.imagesOrderDirty && !force) {
      return Promise.resolve(false);
    }
    const indices = this.buildImageOrderIndices(images);
    if (indices.length !== images.length) {
      if (silent) return Promise.resolve(false);
      return Promise.reject(new Error("请等待图片上传完成后再调整顺序"));
    }
    if (this._persistingImageOrder) return this._persistingImageOrder;
    if (!silent) {
      wx.showLoading({ title: "保存封面顺序…", mask: true });
    }
    this._persistingImageOrder = api
      .reorderSocialActivityImages(activityId, indices)
      .then((res) => {
        const activity = res && res.activity;
        if (activity && activity.activityId) {
          this.markActivityListsStale();
          return this.applyActivityFormFromServer(activity).then(() => true);
        }
        const next = images.map((item, idx) => ({
          ...item,
          imageIndex: idx + 1,
          key: `${item.key || "img"}-v${Date.now()}-${idx}`
        }));
        this.markActivityListsStale();
        this.setData({ images: next, imagesOrderDirty: false });
        return true;
      })
      .finally(() => {
        this._persistingImageOrder = null;
        if (!silent) wx.hideLoading();
      });
    return this._persistingImageOrder;
  },

  moveImageItem(from, to, showToast = true) {
    const images = (this.data.images || []).slice();
    if (from < 0 || to < 0 || from >= images.length || to >= images.length || from === to) return;
    const [item] = images.splice(from, 1);
    images.splice(to, 0, item);
    this.setData({ images, imagesOrderDirty: true });
    if (showToast && to === 0) {
      wx.showToast({ title: "已设为封面", icon: "none", duration: 900 });
    }
  },

  buildImageOrderIndices(images) {
    return (images || [])
      .map((item) => Number(item.imageIndex))
      .filter((n) => Number.isFinite(n) && n >= 1);
  },

  shouldPersistImageOrder(images, orderDirty) {
    const list = images || [];
    const dirty = orderDirty !== undefined ? orderDirty : this.data.imagesOrderDirty;
    if (list.length <= 1 || !dirty) return false;
    return this.buildImageOrderIndices(list).length === list.length;
  },

  syncActivityImages(activityId) {
    const orderDirty = this.data.imagesOrderDirty;
    const images = (this.data.images || []).slice();
    if (!images.length) return Promise.resolve(false);

    let working = images.slice();
    let uploadedAny = false;
    let loadingVisible = false;

    const showUploadLoading = () => {
      if (loadingVisible) return;
      loadingVisible = true;
      wx.showLoading({ title: "上传图片中…", mask: true });
    };
    const hideUploadLoading = () => {
      if (!loadingVisible) return;
      loadingVisible = false;
      wx.hideLoading();
    };

    let chain = Promise.resolve();
    working.forEach((item, idx) => {
      if (!item.local) return;
      chain = chain.then(() => {
        showUploadLoading();
        return api.uploadSocialActivityImage(activityId, item.src).then((res) => {
          uploadedAny = true;
          const newIndex = Number(res && res.index);
          working[idx] = {
            ...working[idx],
            local: false,
            imageIndex:
              Number.isFinite(newIndex) && newIndex >= 1 ? newIndex : working[idx].imageIndex
          };
        });
      });
    });

    return chain
      .then(() => {
        hideUploadLoading();
        const indices = this.buildImageOrderIndices(working);
        if (indices.length !== working.length) {
          this.setData({ images: working });
          if (orderDirty) {
            return Promise.reject(new Error("请等待图片上传完成后再保存顺序"));
          }
          return uploadedAny;
        }
        if (!this.shouldPersistImageOrder(working, orderDirty)) {
          if (orderDirty) {
            return Promise.reject(new Error("图片顺序保存失败，请重试"));
          }
          this.setData({ images: working, imagesOrderDirty: false });
          return uploadedAny;
        }
        this.setData({ images: working });
        return this.persistImageOrder({ silent: true, images: working, force: true }).then(
          (reordered) => reordered || uploadedAny
        );
      })
      .catch((err) => {
        hideUploadLoading();
        throw err;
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
        status: "published"
      }
    };
  },

  submit() {
    if (this._submitting || this.data.submitting || this.data.loading) return;
    if (!session.getMemberId()) {
      wx.showToast({ title: "请先完成会员登记", icon: "none" });
      return;
    }
    if (!this.data.title.trim()) {
      wx.showToast({ title: "请填写活动标题", icon: "none" });
      return;
    }
    if (!this.data.hasLocation) {
      wx.showToast({ title: "请先选择活动地点", icon: "none" });
      return;
    }

    if (!(this.data.images || []).length) {
      wx.showToast({ title: `请至少上传 ${MIN_IMAGES} 张活动图片`, icon: "none" });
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

    this._submitting = true;
    this.setData({ submitting: true });

    memberSession
      .resolveMember(api)
      .then((resolved) => {
        if (!resolved || !resolved.memberId) {
          return Promise.reject(new Error("请先完成会员登记"));
        }
        if (this.data.editMode && this.data.activityId) {
          return api.updateSocialActivity(this.data.activityId, built.payload).then((res) => ({
            activityId: this.data.activityId,
            res
          }));
        }
        return api.createSocialActivity(built.payload).then((res) => ({
          activityId:
            (res && res.activity && res.activity.activityId) ||
            (res && res.activityId) ||
            "",
          res
        }));
      })
      .then(({ activityId }) => {
        if (!activityId) {
          return Promise.reject(new Error("活动保存失败"));
        }
        return this.syncActivityImages(activityId).then((synced) => ({ activityId, synced }));
      })
      .then(({ activityId }) => activityId)
      .then(() => {
        this.markActivityListsStale();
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
      .finally(() => {
        this._submitting = false;
        this.setData({ submitting: false });
      });
  }
});
