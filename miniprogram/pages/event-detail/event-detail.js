const api = require("../../utils/api");
const theme = require("../../utils/theme");
const nav = require("../../utils/nav");
const session = require("../../utils/session");
const memberSession = require("../../utils/member-session");
const mediaUrl = require("../../utils/media-url");
const mediaPicker = require("../../utils/media-picker");
const privacyAuth = require("../../utils/privacy-auth");
const {
  mapActivityForList,
  mapActivityParticipants,
  mapPreviewParticipantsForDisplay,
  mapRegistrationGroupsForDetail,
  navigateToMemberProfile,
  isActivityOwner,
  copyPhoneToClipboard,
  copyTextToClipboard,
  resolveRegistrationState
} = require("../../utils/social-activity");
const {
  getCachedUserLocation,
  attachDistanceFields,
  requestUserLocation
} = require("../../utils/location");

Page({
  data: {
    activityId: "",
    listType: "",
    activity: null,
    participants: [],
    participantsLoading: false,
    participantsError: "",
    activeTab: "info",
    feedList: [],
    feedCount: 0,
    feedDraft: "",
    feedLoading: false,
    canPostFeed: false,
    albumList: [],
    albumCount: 0,
    albumLoading: false,
    canUploadAlbum: false,
    albumPhase: "",
    loading: true,
    loadError: "",
    checkInSubmitting: false,
    sessionReady: false,
    locationReady: false,
    communityReady: true,
    communitySupported: true,
    communityError: "",
    showRegisterSheet: false,
    registerNote: "",
    registerGroupId: "",
    registrationGroups: [],
    joinSubmitting: false,
    participantPreviewOnly: false,
    showAlbumCaption: false,
    albumCaptionDraft: "",
    pendingAlbumPath: "",
    showPrivacyPopup: false,
    navStyle: "",
    pageStyle: ""
  },

  onLoad(options) {
    nav.syncNavBar(this);
    privacyAuth.attachPage(this);
    const activityId = (options && options.id) || "";
    const listType = (options && options.from) || "";
    this.setData({
      activityId,
      listType,
      pageStyle: theme.toPageStyle(theme.getThemeColor()),
      sessionReady: !!session.getMemberId()
    });
    if (!activityId) {
      this.setData({ loading: false, loadError: "无效活动" });
      return;
    }
    this.initLocation();
    this.ensureSession()
      .then(() => this.loadActivity())
      .catch(() => this.loadActivity());
  },

  onShow() {
    nav.syncNavBar(this);
    this.setData({ pageStyle: theme.toPageStyle(theme.getThemeColor()) });
    this.ensureSession().then(() => {
      this.setData({ sessionReady: !!session.getMemberId() });
    });
    if (this._needsReload && this.data.activityId) {
      this._needsReload = false;
      this.loadActivity();
    }
  },

  ensureSession() {
    if (!session.getMemberId()) {
      return Promise.resolve(null);
    }
    return memberSession.resolveMember(api).then((resolved) => {
      const phone =
        (resolved && resolved.member && resolved.member.profile && resolved.member.profile.phone) ||
        session.getPhone();
      if (phone) session.savePhone(phone);
      this.setData({ sessionReady: true });
      return resolved;
    });
  },

  isCommunityRouteMissing(err) {
    if (!err) return false;
    if (err.statusCode === 404) return true;
    const msg = String(err.message || "");
    return /404|Cannot GET/i.test(msg);
  },

  mapFeedItems(list) {
    return (list || []).map((item) => ({
      ...item,
      avatarLetter: (item.memberName && String(item.memberName).trim()[0]) || "煤"
    }));
  },

  normalizeActivity(activity) {
    if (!activity) return activity;
    return {
      ...activity,
      imageUrls: Array.isArray(activity.imageUrls) ? activity.imageUrls : [],
      creatorPhone: activity.creatorPhone || "",
      creatorMemberId: activity.creatorMemberId || ""
    };
  },

  buildRegistrationGroups(activity, participants, options) {
    const act = activity || {};
    const ctx = {
      ...this.mapContext(),
      isOwner: isActivityOwner(act, this.mapContext().memberId, this.mapContext().phone)
    };
    return mapRegistrationGroupsForDetail(act, participants || [], ctx, options || {});
  },

  noop() {},

  onShareAppMessage() {
    const act = this.data.activity;
    return {
      title: (act && act.title) || "嘿煤球活动",
      path: `/pages/event-detail/event-detail?id=${encodeURIComponent(this.data.activityId)}`
    };
  },

  mapContext() {
    return {
      memberId: session.getMemberId(),
      phone: session.getPhone()
    };
  },

  initLocation() {
    const cached = getCachedUserLocation();
    if (cached) {
      this._userLocation = cached;
      this.setData({ locationReady: true });
    } else {
      requestUserLocation()
        .then((loc) => {
          this._userLocation = loc;
          this.setData({ locationReady: true });
          this.applyDistance();
        })
        .catch(() => {});
    }
  },

  applyDistance() {
    const loc = this._userLocation;
    const act = this.data.activity;
    if (!loc || !act || !act.hasMap) return;
    const enriched = attachDistanceFields({ ...act }, loc.latitude, loc.longitude);
    this.setData({ activity: { ...act, ...enriched } });
  },

  goBack() {
    wx.navigateBack({
      fail: () => wx.switchTab({ url: "/pages/events/events" })
    });
  },

  onShare() {
    wx.showShareMenu({ withShareTicket: true, menus: ["shareAppMessage"] });
    wx.showToast({ title: "点右上角分享给好友", icon: "none" });
  },

  switchTab(e) {
    const tab = e.currentTarget.dataset.tab;
    if (!tab || tab === this.data.activeTab) return;
    this.setData({ activeTab: tab });
    if (tab === "feed") {
      if (!this._feedLoaded || this.data.communityError) this.loadFeed(false, !!this.data.communityError);
    }
    if (tab === "album") {
      if (!this._albumLoaded || this.data.communityError) this.loadAlbum(false, !!this.data.communityError);
    }
  },

  retryCommunity(e) {
    const tab = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.tab) || this.data.activeTab;
    this.setData({ communityError: "", communitySupported: true, communityReady: true });
    if (tab === "album") {
      this.loadAlbum(false, true);
      return;
    }
    this.loadFeed(false, true);
  },

  buildActivity(raw, participants) {
    const ctx = this.mapContext();
    const joined = !!(raw.myRegistration && raw.myRegistration.status === "registered");
    const checkedIn = !!(
      raw.checkedIn ||
      raw.checkedInAt ||
      (raw.myRegistration && raw.myRegistration.checkedInAt)
    );
    const mapped = mapActivityForList(
      { ...raw, myRegistration: raw.myRegistration, checkedIn },
      { ...ctx, joined }
    );
    const reg = resolveRegistrationState(mapped, {
      joined: mapped.joined,
      memberId: ctx.memberId,
      phone: ctx.phone
    });
    return {
      ...mapped,
      creatorMemberId: raw.creatorMemberId || "",
      phase: reg.phase,
      statusLabel: reg.statusLabel,
      beforeStart: reg.beforeStart,
      isOwner: reg.isOwner,
      canEdit: reg.canEdit,
      canCancel: reg.canCancel,
      canCancelActivity: reg.canCancelActivity,
      canCheckIn: reg.canCheckIn,
      checkedIn: reg.checkedIn,
      registrationClosedReason: reg.registrationClosedReason
    };
  },

  loadActivity() {
    const { activityId } = this.data;
    if (!activityId) return;
    this.setData({ loading: true, loadError: "" });

    return api
      .getSocialActivity(activityId)
      .then((data) => {
        const raw = data.activity || data;
        const ctx = this.mapContext();
        const isOwner = isActivityOwner(raw, ctx.memberId, ctx.phone);
        const hasFullList = !!(
          raw.canViewFullParticipants ||
          Array.isArray(data.participants)
        );
        const participants = hasFullList
          ? mapActivityParticipants(data.participants || [], { ...ctx, isOwner })
          : mapPreviewParticipantsForDisplay(
              data.participantPreview || raw.participantPreview,
              null
            );
        const activity = this.buildActivity(raw, participants);
        const ownerFlags = {
          canViewParticipantPhones:
            raw.canViewParticipantPhones !== undefined
              ? !!raw.canViewParticipantPhones
              : isOwner,
          canViewCheckInStatus:
            raw.canViewCheckInStatus !== undefined
              ? !!raw.canViewCheckInStatus
              : isOwner
        };
        return mediaUrl.resolveActivityForDisplay(activity).then((resolved) => {
          const normalized = this.normalizeActivity({
            ...resolved,
            ...ownerFlags
          });
          const displayParticipants = hasFullList
            ? participants
            : mapPreviewParticipantsForDisplay(
                data.participantPreview || raw.participantPreview,
                normalized
              );
          const canViewAll = !!(
            hasFullList ||
            raw.canViewFullParticipants ||
            normalized.joined ||
            normalized.isOwner
          );
          const registrationGroups = this.buildRegistrationGroups(
            normalized,
            canViewAll && hasFullList ? displayParticipants : [],
            {
              canViewAll: canViewAll && hasFullList,
              canViewCheckIn: ownerFlags.canViewCheckInStatus
            }
          );
          this.setData({
            activity: normalized,
            participants: displayParticipants,
            registrationGroups,
            participantPreviewOnly: !hasFullList && displayParticipants.length > 0,
            participantsLoading: false,
            participantsError: "",
            loading: false,
            sessionReady: !!session.getMemberId()
          });
          this.applyDistance();
          if (normalized.isOwner) {
            this.loadAlbum(true);
          }
          if (
            session.getMemberId() &&
            (normalized.joined || normalized.isOwner) &&
            !hasFullList
          ) {
            this.loadParticipants();
          } else if (hasFullList && !displayParticipants.length && session.getMemberId()) {
            this.loadParticipants();
          } else if (
            hasFullList &&
            displayParticipants.length &&
            !raw.canViewFullParticipants
          ) {
            this.setData({ participantPreviewOnly: false });
          }
          this.loadFeed(true);
        });
      })
      .catch((err) => {
        this.setData({
          loading: false,
          loadError: err.message || "加载失败"
        });
      });
  },

  loadParticipants() {
    const { activityId, activity } = this.data;
    if (!activityId || !activity) return;
    this.setData({ participantsLoading: true, participantsError: "" });
    return api
      .getSocialActivityParticipants(activityId)
      .then((data) => {
        const activity = this.data.activity || {};
        const ctx = this.mapContext();
        const isOwner = isActivityOwner(activity, ctx.memberId, ctx.phone);
        const participants = mapActivityParticipants(data.participants || data || [], {
          ...ctx,
          isOwner
        });
        const reg = resolveRegistrationState(activity, {
          joined: activity.joined,
          memberId: this.mapContext().memberId,
          phone: this.mapContext().phone
        });
        const nextActivity = {
          ...activity,
          canCheckIn: reg.canCheckIn,
          checkedIn: reg.checkedIn
        };
        this.setData({
          participants,
          participantsLoading: false,
          participantPreviewOnly: false,
          registrationGroups: this.buildRegistrationGroups(nextActivity, participants, {
            canViewAll: true,
            canViewCheckIn: !!(
              nextActivity.canViewCheckInStatus || nextActivity.canViewParticipantPhones
            )
          }),
          activity: nextActivity
        });
      })
      .catch((err) => {
        this.setData({
          participantsLoading: false,
          participantsError: err.message || "加载报名人员失败"
        });
      });
  },

  loadFeed(silent, force) {
    const { activityId, communitySupported } = this.data;
    if (!activityId || communitySupported === false) return Promise.resolve();
    if (force) this._feedLoaded = false;
    if (!silent) this.setData({ feedLoading: true, communityError: "" });
    return this.ensureSession()
      .catch(() => null)
      .then(() => api.getSocialActivityFeed(activityId))
      .then((data) => {
        this._feedLoaded = true;
        const feed = this.mapFeedItems(data.feed || []);
        this.setData({
          feedList: feed,
          feedCount: feed.length,
          canPostFeed: !!data.canPost,
          feedLoading: false,
          communityReady: true,
          communitySupported: true,
          communityError: ""
        });
      })
      .catch((err) => {
        const routeMissing = this.isCommunityRouteMissing(err);
        this.setData({
          feedLoading: false,
          communitySupported: routeMissing ? false : this.data.communitySupported,
          communityReady: !routeMissing,
          communityError: routeMissing ? "" : (err.message || "加载动态失败"),
          feedList: routeMissing ? [] : this.data.feedList,
          canPostFeed: false
        });
        if (!silent && !routeMissing) {
          wx.showToast({ title: err.message || "加载动态失败", icon: "none" });
        }
      });
  },

  loadAlbum(silent, force) {
    const { activityId, communitySupported } = this.data;
    if (!activityId || communitySupported === false) return Promise.resolve();
    if (force) this._albumLoaded = false;
    if (!silent) this.setData({ albumLoading: true, communityError: "" });
    return this.ensureSession()
      .catch(() => null)
      .then(() => api.getSocialActivityAlbum(activityId))
      .then((data) => {
        this._albumLoaded = true;
        const photos = (data.photos || []).map((item) => ({
          ...item,
          url: mediaUrl.toAbsoluteUrl(item.url)
        }));
        return mediaUrl.resolveAlbumPhotos(photos).then((resolved) => {
          this.setData({
            albumList: resolved,
            albumCount: resolved.length,
            canUploadAlbum: !!data.canUpload,
            albumPhase: data.phase || "",
            albumLoading: false,
            communityReady: true,
            communitySupported: true,
            communityError: ""
          });
        });
      })
      .catch((err) => {
        const routeMissing = this.isCommunityRouteMissing(err);
        this.setData({
          albumLoading: false,
          communitySupported: routeMissing ? false : this.data.communitySupported,
          communityReady: !routeMissing,
          communityError: routeMissing ? "" : (err.message || "加载影集失败"),
          albumList: routeMissing ? [] : this.data.albumList,
          canUploadAlbum: false
        });
        if (!silent && !routeMissing) {
          wx.showToast({ title: err.message || "加载影集失败", icon: "none" });
        }
      });
  },

  onFeedInput(e) {
    this.setData({ feedDraft: e.detail.value || "" });
  },

  submitFeed() {
    const content = (this.data.feedDraft || "").trim();
    if (!content) return;
    if (this._feedPosting) return;
    this._feedPosting = true;
    this.ensureSession()
      .catch(() => null)
      .then(() => api.postSocialActivityFeed(this.data.activityId, content))
      .then((data) => {
        const item = data.item || data;
        const feedList = this.mapFeedItems([item]).concat(this.data.feedList);
        this.setData({ feedList, feedCount: feedList.length, feedDraft: "" });
        wx.showToast({ title: "已发布", icon: "success" });
      })
      .catch((err) => wx.showToast({ title: err.message || "发布失败", icon: "none" }))
      .finally(() => {
        this._feedPosting = false;
      });
  },

  deleteFeed(e) {
    const id = e.currentTarget.dataset.id;
    wx.showModal({
      title: "删除动态",
      content: "确定删除这条动态吗？",
      success: (res) => {
        if (!res.confirm) return;
        api
          .deleteSocialActivityFeed(this.data.activityId, id)
          .then(() => {
            const feedList = this.data.feedList.filter((item) => String(item.id) !== String(id));
            this.setData({ feedList, feedCount: feedList.length });
          })
          .catch((err) => wx.showToast({ title: err.message || "删除失败", icon: "none" }));
      }
    });
  },

  chooseAlbumPhoto() {
    if (this._albumUploading) return;
    mediaPicker
      .pickImages(1)
      .then((tempFiles) => {
        const file = tempFiles && tempFiles[0];
        const tempFilePath = file && (file.tempFilePath || file.path);
        if (!tempFilePath) return;
        this.setData({
          showAlbumCaption: true,
          pendingAlbumPath: tempFilePath,
          albumCaptionDraft: ""
        });
      })
      .catch((err) => {
        const title = mediaPicker.formatMediaPickerError(err);
        if (title) wx.showToast({ title, icon: "none", duration: 2500 });
      });
  },

  onAlbumCaptionInput(e) {
    this.setData({ albumCaptionDraft: e.detail.value || "" });
  },

  closeAlbumCaption() {
    this.setData({ showAlbumCaption: false, pendingAlbumPath: "", albumCaptionDraft: "" });
  },

  confirmAlbumUpload() {
    const path = this.data.pendingAlbumPath;
    if (!path) return;
    const caption = (this.data.albumCaptionDraft || "").trim();
    wx.showLoading({ title: "上传中…", mask: true });
    this.ensureSession()
      .catch(() => null)
      .then(() => api.uploadSocialActivityAlbum(this.data.activityId, path, caption))
      .then((data) => {
        const photo = data.photo || data;
        const absolute = mediaUrl.toAbsoluteUrl(photo.url);
        return mediaUrl.resolveRemoteImageSrc(absolute).then((url) => {
          const albumList = [{ ...photo, url: url || absolute }, ...this.data.albumList];
          this.setData({
            albumList,
            albumCount: albumList.length,
            showAlbumCaption: false,
            pendingAlbumPath: "",
            albumCaptionDraft: ""
          });
          wx.showToast({ title: "上传成功", icon: "success" });
        });
      })
      .catch((err) => wx.showToast({ title: err.message || "上传失败", icon: "none" }))
      .finally(() => wx.hideLoading());
  },

  deleteAlbumPhoto(e) {
    const id = e.currentTarget.dataset.id;
    wx.showModal({
      title: "删除照片",
      content: "确定从影集中移除这张照片吗？",
      success: (res) => {
        if (!res.confirm) return;
        api
          .deleteSocialActivityAlbum(this.data.activityId, id)
          .then(() => {
            const albumList = this.data.albumList.filter((item) => String(item.id) !== String(id));
            this.setData({ albumList, albumCount: albumList.length });
          })
          .catch((err) => wx.showToast({ title: err.message || "删除失败", icon: "none" }));
      }
    });
  },

  previewImages(e) {
    const urls = (this.data.activity && this.data.activity.imageUrls) || [];
    if (!urls.length) return;
    const index = parseInt(e.currentTarget.dataset.index, 10) || 0;
    wx.previewImage({ current: urls[index] || urls[0], urls });
  },

  previewAlbum(e) {
    const urls = this.data.albumList.map((item) => item.url);
    const index = parseInt(e.currentTarget.dataset.index, 10) || 0;
    wx.previewImage({ current: urls[index] || urls[0], urls });
  },

  openMapNavigation() {
    const act = this.data.activity;
    if (!act || !act.hasMap) return;
    wx.openLocation({
      latitude: act.latitude,
      longitude: act.longitude,
      name: act.locationDisplay || "活动地点",
      scale: 16
    });
  },

  goHost() {
    const act = this.data.activity;
    if (!act) return;
    const hostId = act.creatorMemberId;
    const hostPhone = act.creatorPhone;
    if (hostId) {
      wx.navigateTo({
        url: `/pages/host-profile/host-profile?id=${encodeURIComponent(hostId)}${hostPhone ? `&phone=${encodeURIComponent(hostPhone)}` : ""}`
      });
      return;
    }
    if (hostPhone) {
      wx.navigateTo({
        url: `/pages/host-profile/host-profile?phone=${encodeURIComponent(hostPhone)}`
      });
      return;
    }
    wx.showToast({ title: "暂无主理人主页", icon: "none" });
  },

  goEdit() {
    this._needsReload = true;
    wx.navigateTo({
      url: `/pages/event-create/event-create?activityId=${encodeURIComponent(this.data.activityId)}`
    });
  },

  goProfileEdit() {
    wx.navigateTo({ url: "/pages/profile-edit/profile-edit" });
  },

  ensureMember() {
    if (session.getMemberId()) return Promise.resolve(true);
    return memberSession.resolveMember(api).then((resolved) => {
      if (resolved && resolved.memberId) {
        this.setData({ sessionReady: true });
        return true;
      }
      return false;
    });
  },

  toggleJoin() {
    const act = this.data.activity;
    if (!act) return;
    const joined = act.joined;

    if (joined && !act.canCancel) {
      wx.showToast({ title: act.registrationClosedReason || "无法取消", icon: "none" });
      return;
    }
    if (!joined && !act.canRegister) {
      wx.showToast({
        title: act.isFull ? "名额已满" : act.registrationClosedReason || "当前不可报名",
        icon: "none"
      });
      return;
    }

    this.ensureMember().then((ok) => {
      if (!ok) {
        wx.showModal({
          title: "需要会员登记",
          content: "请先完成会员资料登记后再报名活动",
          confirmText: "去登记",
          success: (res) => {
            if (res.confirm) this.goProfileEdit();
          }
        });
        return;
      }
      if (joined) {
        this.submitJoin(true);
        return;
      }
      const groups = this.data.registrationGroups || [];
      const firstSelectable =
        groups.find((g) => g.canSelect !== false && !g.isFull) || groups[0] || null;
      this.setData({
        showRegisterSheet: true,
        registerNote: "",
        registerGroupId: firstSelectable ? firstSelectable.id : ""
      });
    });
  },

  closeRegisterSheet() {
    if (this.data.joinSubmitting) return;
    this.setData({ showRegisterSheet: false, registerNote: "", registerGroupId: "" });
  },

  onRegisterNoteInput(e) {
    this.setData({ registerNote: e.detail.value || "" });
  },

  selectRegisterGroup(e) {
    const groupId = e.currentTarget.dataset.id;
    const disabled = e.currentTarget.dataset.disabled === "1";
    if (!groupId || disabled) return;
    this.setData({ registerGroupId: groupId });
  },

  confirmRegister() {
    const groups = this.data.registrationGroups || [];
    if (groups.length > 1 && !this.data.registerGroupId) {
      wx.showToast({ title: "请选择报名分组", icon: "none" });
      return;
    }
    const selected = groups.find((g) => g.id === this.data.registerGroupId);
    if (selected && (selected.isFull || selected.canSelect === false)) {
      wx.showToast({ title: "该分组已满", icon: "none" });
      return;
    }
    this.submitJoin(false);
  },

  submitJoin(cancel) {
    if (this._joinLoading) return;
    this._joinLoading = true;
    this.setData({ joinSubmitting: true });
    const note = cancel ? "" : String(this.data.registerNote || "").trim();
    const groupId = cancel ? "" : this.data.registerGroupId || "";
    const action = cancel
      ? api.cancelSocialActivity(this.data.activityId)
      : api.registerSocialActivity(this.data.activityId, { note, groupId });
    action
      .then(() => {
        this.setData({ showRegisterSheet: false, registerNote: "", registerGroupId: "" });
        this._feedLoaded = false;
        this._albumLoaded = false;
        this._needsReload = true;
        return this.loadActivity().then(() => {
          if (cancel) {
            wx.showToast({ title: "已取消报名", icon: "success" });
            return;
          }
          if (this.data.activeTab === "album") this.loadAlbum(true);
          const act = this.data.activity;
          wx.showModal({
            title: "报名成功 🎉",
            content: act && act.contactInfo
              ? `主理人联系方式：${act.contactInfo}\n\n去动态区打个招呼吧～`
              : "已加入活动，去动态区打个招呼吧～",
            confirmText: "看动态",
            cancelText: "好的",
            success: (res) => {
              if (res.confirm) {
                this.setData({ activeTab: "feed" });
                this.loadFeed();
              }
            }
          });
          if (this.data.activeTab === "feed") this.loadFeed();
        });
      })
      .catch((err) => wx.showToast({ title: err.message || "操作失败", icon: "none" }))
      .finally(() => {
        this._joinLoading = false;
        this.setData({ joinSubmitting: false });
      });
  },

  copyContact() {
    const info = String((this.data.activity && this.data.activity.contactInfo) || "").trim();
    if (!info) return;
    const digits = info.replace(/\D/g, "");
    if (/^1\d{10}$/.test(digits)) {
      copyPhoneToClipboard(digits);
      return;
    }
    copyTextToClipboard(info);
  },

  confirmCheckIn() {
    if (this.data.checkInSubmitting) return;
    this.setData({ checkInSubmitting: true });
    api
      .confirmSocialActivityCheckIn(this.data.activityId)
      .then(() => {
        wx.showToast({ title: "已确认到场", icon: "success" });
        this.loadActivity();
        this.loadParticipants();
      })
      .catch((err) => wx.showToast({ title: err.message || "签到失败", icon: "none" }))
      .finally(() => this.setData({ checkInSubmitting: false }));
  },

  openParticipantProfile(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    if (!ds.memberId && (ds.preview === true || ds.preview === "true")) {
      wx.showToast({ title: "报名后可查看搭子", icon: "none" });
      return;
    }
    navigateToMemberProfile({
      memberId: ds.memberId,
      phone: ds.phone,
      activityId: this.data.activityId
    });
  }
});
