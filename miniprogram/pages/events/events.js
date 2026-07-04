const api = require("../../utils/api");
const theme = require("../../utils/theme");
const nav = require("../../utils/nav");
const session = require("../../utils/session");
const memberSession = require("../../utils/member-session");
const {
  DEFAULT_CATEGORIES,
  mapActivityForList
} = require("../../utils/social-activity");
const {
  requestUserLocation,
  getCachedUserLocation,
  attachDistanceFields,
  sortByDistance,
  formatLocationError,
  isMockLocationEnabled,
  getMockLocation
} = require("../../utils/location");
const mediaUrl = require("../../utils/media-url");

const TIME_FILTERS = [
  { id: "all", label: "全部" },
  { id: "weekend", label: "本周末" },
  { id: "week", label: "7天内" },
  { id: "today", label: "今天" }
];

const PAGE_SIZE = 12;

Page({
  data: {
    categories: ["全部", ...DEFAULT_CATEGORIES],
    timeFilters: TIME_FILTERS,
    selectedCategory: "全部",
    selectedWhen: "all",
    searchQuery: "",
    events: [],
    filteredEvents: [],
    loading: true,
    loadingMore: false,
    page: 1,
    totalPages: 1,
    hasMore: true,
    pageStyle: theme.toPageStyle(theme.DEFAULT_COLOR),
    customColor: theme.DEFAULT_COLOR,
    navStyle: "",
    needsMember: false,
    userLocationLabel: "点击获取定位，按距离发现活动",
    locationReady: false,
    userLatitude: null,
    userLongitude: null
  },

  _userLocation: null,

  onLoad() {
    nav.syncNavBar(this);
  },

  onShow() {
    theme.syncPageTheme(this);
    nav.syncNavBar(this);
    if (typeof this.getTabBar === "function" && this.getTabBar()) {
      this.getTabBar().setData({ selected: 0 });
    }
    this.loadBrowse();
    this.initLocation();
  },

  onHide() {
    if (typeof this.getTabBar === "function" && this.getTabBar()) {
      this.getTabBar().setData({ hidden: false });
    }
  },

  onPullDownRefresh() {
    this.loadBrowse(true).finally(() => wx.stopPullDownRefresh());
  },

  initLocation() {
    const mockLabel = isMockLocationEnabled() ? getMockLocation().label : "";
    const cached = getCachedUserLocation();
    if (cached) {
      this._userLocation = cached;
      this.setData({
        userLocationLabel: mockLabel || "已定位 · 优先显示附近活动",
        locationReady: true,
        userLatitude: cached.latitude,
        userLongitude: cached.longitude
      });
      this.applyDistanceToLists();
    }
    this.refreshLocation({ silent: true });
  },

  refreshLocation(options) {
    options = options || {};
    const mockLabel = isMockLocationEnabled() ? getMockLocation().label : "";
    if (!options.silent) {
      wx.showLoading({ title: mockLabel ? "使用假定位…" : "定位中…", mask: true });
    }
    return requestUserLocation()
      .then((loc) => {
        this._userLocation = loc;
        this.setData({
          userLocationLabel: mockLabel || "已定位 · 优先显示附近活动",
          locationReady: true,
          userLatitude: loc.latitude,
          userLongitude: loc.longitude
        });
        this.applyDistanceToLists();
      })
      .catch((err) => {
        if (!options.silent && !this._userLocation) {
          const title = formatLocationError(err) || "定位失败，请授权位置权限";
          wx.showToast({ title, icon: "none", duration: 2500 });
        }
      })
      .finally(() => {
        if (!options.silent) wx.hideLoading();
      });
  },

  applyDistanceToLists() {
    const loc = this._userLocation;
    if (!loc) return;
    const enrich = (list) =>
      sortByDistance((list || []).map((item) => attachDistanceFields(item, loc.latitude, loc.longitude)));
    this.setData({
      filteredEvents: enrich(this.data.filteredEvents),
      events: enrich(this.data.events)
    });
  },

  enrichEvents(events) {
    const loc = this._userLocation;
    const list = (events || []).map((item) => {
      const mapped = { ...item };
      if (loc) return attachDistanceFields(mapped, loc.latitude, loc.longitude);
      return mapped;
    });
    return loc ? sortByDistance(list) : list;
  },

  mapContext() {
    return {
      memberId: session.getMemberId(),
      phone: session.getPhone()
    };
  },

  browseParams(page) {
    const category =
      this.data.selectedCategory === "全部" ? undefined : this.data.selectedCategory;
    const q = (this.data.searchQuery || "").trim() || undefined;
    const when = this.data.selectedWhen === "all" ? undefined : this.data.selectedWhen;
    return { category, q, when, sort: "soon", page: page || 1, pageSize: PAGE_SIZE };
  },

  fetchPage(page, append) {
    return api.listSocialActivities(this.browseParams(page)).then((data) => {
      const categories = data.categories || DEFAULT_CATEGORIES;
      const ctx = this.mapContext();
      const mapped = (data.activities || []).map((item) => mapActivityForList(item, ctx));
      return mediaUrl.resolveActivitiesForDisplay(mapped).then((resolved) => ({
        events: this.enrichEvents(resolved),
        categories,
        page: data.page || page,
        totalPages: data.totalPages || 1,
        append
      }));
    });
  },

  loadBrowse(force) {
    const now = Date.now();
    if (!force && this._lastBrowseLoad && now - this._lastBrowseLoad < 45000 && this.data.events.length) {
      return Promise.resolve();
    }
    if (this._browseLoading && !force) return this._browseLoading;

    const requestId = (this._browseRequestId = (this._browseRequestId || 0) + 1);
    this.setData({ loading: true, page: 1, hasMore: true });

    const pending = this.fetchPage(1, false)
      .then((result) => {
        if (requestId !== this._browseRequestId) return;
        this._lastBrowseLoad = Date.now();
        const hasMore = result.page < result.totalPages;
        this.setData({
          events: result.events,
          filteredEvents: result.events,
          categories: ["全部", ...result.categories],
          page: result.page,
          totalPages: result.totalPages,
          hasMore,
          loading: false
        });
      })
      .catch((err) => {
        if (requestId !== this._browseRequestId) return;
        this.setData({ loading: false });
        if (!this.data.events.length) {
          wx.showToast({ title: err.message || "加载失败", icon: "none" });
        }
      })
      .finally(() => {
        if (requestId === this._browseRequestId) {
          this._browseLoading = null;
        }
      });

    this._browseLoading = pending;
    return pending;
  },

  loadMore() {
    if (this.data.loading || this.data.loadingMore || !this.data.hasMore) return;
    const nextPage = (this.data.page || 1) + 1;
    this.setData({ loadingMore: true });
    return this.fetchPage(nextPage, true)
      .then((result) => {
        const events = this.data.events.concat(result.events);
        const hasMore = result.page < result.totalPages;
        this.setData({
          events,
          filteredEvents: events,
          page: result.page,
          totalPages: result.totalPages,
          hasMore,
          loadingMore: false
        });
      })
      .catch(() => this.setData({ loadingMore: false }));
  },

  onSearchInput(e) {
    this.setData({ searchQuery: e.detail.value || "" });
    clearTimeout(this._searchTimer);
    this._searchTimer = setTimeout(() => {
      this.loadBrowse(true);
    }, 300);
  },

  selectCategory(e) {
    const cat = e.currentTarget.dataset.cat;
    this.setData({ selectedCategory: cat });
    this.loadBrowse(true);
  },

  selectWhen(e) {
    const when = e.currentTarget.dataset.when;
    if (!when) return;
    if (when === this.data.selectedWhen && !this.data.loading) return;
    this.setData({ selectedWhen: when });
    this.loadBrowse(true);
  },

  openMapNavigation(e) {
    if (e && typeof e.stopPropagation === "function") e.stopPropagation();
    const { lat, lng, name } = e.currentTarget.dataset;
    const latitude = parseFloat(lat);
    const longitude = parseFloat(lng);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
    wx.openLocation({
      latitude,
      longitude,
      name: name || "活动地点",
      scale: 16
    });
  },

  openHost(e) {
    if (e && typeof e.stopPropagation === "function") e.stopPropagation();
    const hostId = e.currentTarget.dataset.id;
    const hostPhone = e.currentTarget.dataset.phone;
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
    }
  },

  goProfileEdit() {
    wx.navigateTo({ url: "/pages/profile-edit/profile-edit" });
  },

  openDetail(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({
      url: `/pages/event-detail/event-detail?id=${encodeURIComponent(id)}&from=browse`
    });
  },

  goCreate() {
    if (!session.getMemberId()) {
      wx.showModal({
        title: "需要会员登记",
        content: "请先完成会员资料登记后再发布活动",
        confirmText: "去登记",
        success: (res) => {
          if (res.confirm) this.goProfileEdit();
        }
      });
      return;
    }
    wx.navigateTo({ url: "/pages/event-create/event-create" });
  }
});
