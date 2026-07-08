const api = require("../../utils/api");
const theme = require("../../utils/theme");
const nav = require("../../utils/nav");
const session = require("../../utils/session");
const memberSession = require("../../utils/member-session");
const {
  mapJoinedRegistration,
  mapPublishedActivity,
  mapActivityParticipants,
  sortMyActivities,
  resolveRegistrationState
} = require("../../utils/social-activity");
const mediaUrl = require("../../utils/media-url");

Page({
  data: {
    activeTab: "published",
    published: [],
    joined: [],
    detailEvent: null,
    participantsLoading: false,
    participantsLoadError: "",
    checkInSubmitting: false,
    loading: true,
    refreshing: false,
    navStyle: "",
    pageStyle: ""
  },

  _coverVersion: 0,

  onLoad() {
    nav.syncNavBar(this);
    this.setData({
      pageStyle: theme.toPageStyle(theme.getThemeColor())
    });
  },

  onShow() {
    const color = theme.getThemeColor();
    nav.syncNavBar(this);
    this.setData({ pageStyle: theme.toPageStyle(color) });
    let force = true;
    try {
      if (wx.getStorageSync("my_activities_list_stale")) {
        wx.removeStorageSync("my_activities_list_stale");
        force = true;
        this._coverVersion = Date.now();
      }
    } catch (e) {}
    this.loadActivities(force);
  },

  mapContext() {
    return {
      memberId: session.getMemberId(),
      phone: session.getPhone(),
      coverVersion: this._coverVersion || 0
    };
  },

  goBack() {
    wx.navigateBack({
      fail: () => wx.switchTab({ url: "/pages/profile/profile" })
    });
  },

  goBrowse() {
    wx.switchTab({ url: "/pages/events/events" });
  },

  switchTab(e) {
    const tab = e.currentTarget.dataset.tab;
    if (!tab || tab === this.data.activeTab) return;
    this.setData({ activeTab: tab });
  },

  onRefresh() {
    this.setData({ refreshing: true });
    this.loadActivities(true).finally(() => {
      this.setData({ refreshing: false });
    });
  },

  loadActivities(force) {
    if (!session.getMemberId()) {
      this.setData({ loading: false, published: [], joined: [] });
      wx.showModal({
        title: "需要会员登记",
        content: "请先完成会员资料登记后再查看我的活动",
        confirmText: "去登记",
        success: (res) => {
          if (res.confirm) {
            wx.navigateTo({ url: "/pages/profile-edit/profile-edit" });
          } else {
            this.goBack();
          }
        }
      });
      return Promise.resolve();
    }

    if (!force && this._loaded) {
      this.setData({ loading: false });
      return Promise.resolve();
    }

    this.setData({ loading: true });

    const ctx = this.mapContext();

    return memberSession
      .resolveMember(api)
      .then(() => api.getMySocialActivities())
      .then((data) => {
        const published = (data.published || [])
          .map((item) => mapPublishedActivity(item, ctx))
          .filter((item) => item.isOwner);
        const publishedIds = new Set(published.map((item) => item.activityId));
        const joined = (data.joined || [])
          .map((item) => mapJoinedRegistration(item, ctx))
          .filter((item) => !publishedIds.has(item.activityId));
        return Promise.all([
          mediaUrl.resolveActivitiesForDisplay(published),
          mediaUrl.resolveActivitiesForDisplay(joined)
        ]).then(([resolvedPublished, resolvedJoined]) => {
          this._loaded = true;
          this.setData({
            published: sortMyActivities(resolvedPublished),
            joined: sortMyActivities(resolvedJoined),
            loading: false
          });
        });
      })
      .catch((err) => {
        this.setData({ loading: false, published: [], joined: [] });
        wx.showToast({ title: err.message || "加载失败", icon: "none" });
      });
  },

  buildDetailEvent(item, reg, participants) {
    return {
      ...item,
      phase: reg.phase,
      statusLabel: reg.statusLabel,
      beforeStart: reg.beforeStart,
      isOwner: reg.isOwner,
      canEdit: reg.canEdit,
      canCancel: reg.canCancel,
      canCancelActivity: reg.canCancelActivity,
      canCheckIn: reg.canCheckIn,
      checkedIn: reg.checkedIn,
      registrationClosedReason: reg.registrationClosedReason,
      participants: participants || [],
      participantsEmpty: !(participants && participants.length),
      participantsLoadError: ""
    };
  },

  loadParticipants(activityId, baseDetail) {
    const ctx = this.mapContext();
    this.setData({ participantsLoading: true, participantsLoadError: "" });

    const applyParticipants = (rawList) => {
      const participants = mapActivityParticipants(rawList || [], {
        ...ctx,
        isOwner: !!baseDetail.isOwner
      });
      const reg = resolveRegistrationState(baseDetail, {
        joined: baseDetail.listType === "joined",
        memberId: ctx.memberId,
        phone: ctx.phone
      });
      this.setData({
        detailEvent: this.buildDetailEvent(baseDetail, reg, participants),
        participantsLoading: false,
        participantsLoadError: ""
      });
    };

    const showParticipantsError = (err) => {
      let message = (err && err.message) || "加载报名人员失败";
      if (err && err.statusCode === 404) {
        message = "后台暂不支持查看报名人员，请重启后台服务后重试";
      }
      this.setData({
        participantsLoading: false,
        participantsLoadError: message,
        detailEvent: {
          ...this.data.detailEvent,
          participants: [],
          participantsEmpty: true,
          participantsLoadError: message
        }
      });
      wx.showToast({ title: message, icon: "none" });
    };

    const fetchFromActivityDetail = () =>
      api.getSocialActivity(activityId).then((data) => {
        if (Array.isArray(data.participants)) {
          applyParticipants(data.participants);
          return;
        }
        throw new Error("后台暂不支持查看报名人员，请重启后台服务后重试");
      });

    return api
      .getSocialActivityParticipants(activityId)
      .then((data) => applyParticipants(data.participants))
      .catch((err) => {
        if (err && err.statusCode === 404) {
          return fetchFromActivityDetail().catch(showParticipantsError);
        }
        showParticipantsError(err);
      });
  },

  openDetail(e) {
    const id = e.currentTarget.dataset.id;
    const listType = e.currentTarget.dataset.type || "joined";
    if (!id) return;
    wx.navigateTo({
      url: `/pages/event-detail/event-detail?id=${encodeURIComponent(id)}&from=${encodeURIComponent(listType)}`
    });
  },

  previewActivityImages(e) {
    const urls = (this.data.detailEvent && this.data.detailEvent.imageUrls) || [];
    if (!urls.length) return;
    const index = parseInt(e.currentTarget.dataset.index, 10) || 0;
    wx.previewImage({
      current: urls[index] || urls[0],
      urls
    });
  },

  closeDetail() {
    this.setData({ detailEvent: null, participantsLoading: false, participantsLoadError: "" });
  },

  noop() {},

  onCoverError(e) {
    const { id, type } = e.currentTarget.dataset;
    const fallback = "/assets/coal-main.jpg";
    mediaUrl.resolveImageUrl(fallback).then((resolvedFallback) => {
      const fb = resolvedFallback || fallback;
      if (this.data.detailEvent && this.data.detailEvent.activityId === id) {
        this.setData({ "detailEvent.image": fb });
        return;
      }
      const listKey = type === "published" ? "published" : "joined";
      const list = this.data[listKey] || [];
      const idx = list.findIndex((row) => row.activityId === id);
      if (idx < 0) return;
      this.setData({ [`${listKey}[${idx}].image`]: fb });
    });
  },

  confirmCheckIn(e) {
    const id =
      (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) ||
      (this.data.detailEvent && this.data.detailEvent.activityId);
    if (!id || this.data.checkInSubmitting) return;

    const item =
      this.data.detailEvent ||
      this.data.joined.find((row) => row.activityId === id);
    if (!item || !item.canCheckIn) {
      wx.showToast({ title: "当前不可确认到场", icon: "none" });
      return;
    }

    this.setData({ checkInSubmitting: true });
    api
      .confirmSocialActivityCheckIn(id)
      .then(() => {
        wx.showToast({ title: "已确认到场", icon: "success" });
        this._loaded = false;
        return this.loadActivities(true).then(() => {
          const ctx = this.mapContext();
          const fresh =
            this.data.joined.find((row) => row.activityId === id) ||
            this.data.detailEvent;
          if (!fresh) return;
          const reg = resolveRegistrationState(fresh, {
            joined: true,
            memberId: ctx.memberId,
            phone: ctx.phone
          });
          const baseDetail = { ...fresh, ...reg, canCheckIn: false, checkedIn: true };
          return this.loadParticipants(id, baseDetail);
        });
      })
      .catch((err) => wx.showToast({ title: err.message || "确认失败", icon: "none" }))
      .finally(() => this.setData({ checkInSubmitting: false }));
  },

  goEdit(e) {
    const id =
      (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) ||
      (this.data.detailEvent && this.data.detailEvent.activityId);
    if (!id) return;
    this.closeDetail();
    wx.navigateTo({
      url: `/pages/event-create/event-create?activityId=${encodeURIComponent(id)}`
    });
  },

  cancelJoin(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;

    const item =
      this.data.detailEvent ||
      this.data.joined.find((row) => row.activityId === id);
    const reg = resolveRegistrationState(item || {}, { joined: true, ...this.mapContext() });
    if (!reg.canCancel) {
      wx.showToast({
        title: reg.registrationClosedReason || "活动已开始，无法取消报名",
        icon: "none"
      });
      return;
    }

    wx.showModal({
      title: "取消报名",
      content: "确定要取消该活动的报名吗？",
      confirmColor: "#ff6b6b",
      success: (res) => {
        if (!res.confirm) return;
        api
          .cancelSocialActivity(id)
          .then(() => {
            wx.showToast({ title: "已取消报名", icon: "success" });
            this.closeDetail();
            this._loaded = false;
            this.loadActivities(true);
            this.refreshProfileStats();
          })
          .catch((err) => wx.showToast({ title: err.message || "取消失败", icon: "none" }));
      }
    });
  },

  cancelPublished(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;

    const item =
      this.data.detailEvent ||
      this.data.published.find((row) => row.activityId === id);
    const reg = resolveRegistrationState(item || {}, { ...this.mapContext() });
    if (!reg.canCancelActivity) {
      wx.showToast({
        title: reg.registrationClosedReason || "活动已开始，无法取消",
        icon: "none"
      });
      return;
    }

    wx.showModal({
      title: "取消活动",
      content: "确定要取消该活动吗？取消后其他人将无法继续报名。",
      confirmColor: "#ff6b6b",
      success: (res) => {
        if (!res.confirm) return;
        api
          .revokeSocialActivity(id)
          .then(() => {
            wx.showToast({ title: "活动已取消", icon: "success" });
            this.closeDetail();
            this._loaded = false;
            this.loadActivities(true);
            this.refreshProfileStats();
          })
          .catch((err) => wx.showToast({ title: err.message || "取消失败", icon: "none" }));
      }
    });
  },

  refreshProfileStats() {
    const pages = getCurrentPages();
    const profilePage = pages.find((p) => p.route === "pages/profile/profile");
    if (profilePage && typeof profilePage.loadActivityStats === "function") {
      profilePage.loadActivityStats(true);
    }
  }
});
