const api = require("../../utils/api");
const theme = require("../../utils/theme");
const nav = require("../../utils/nav");
const session = require("../../utils/session");
const {
  DEFAULT_CATEGORIES,
  mapActivityForList,
  getFallbackCover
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

const PHASE_TABS = [
  { id: "upcoming", label: "报名中" },
  { id: "ongoing", label: "进行中" }
];

const TIME_FILTERS = [
  { id: "all", label: "全部时间" },
  { id: "today", label: "今天" },
  { id: "weekend", label: "本周末" },
  { id: "week", label: "7天内" }
];

const PAGE_SIZE = 12;

Page({
  data: {
    phaseTabs: PHASE_TABS,
    selectedPhase: "upcoming",
    categories: ["全部", ...DEFAULT_CATEGORIES],
    timeFilters: TIME_FILTERS,
    selectedCategory: "全部",
    selectedWhen: "all",
    searchQuery: "",
    events: [],
    displayEvents: [],
    loading: true,
    loadingMore: false,
    page: 1,
    totalPages: 1,
    hasMore: true,
    resultCount: -1,
    resultHintText: "",
    pageStyle: theme.toPageStyle(theme.DEFAULT_COLOR),
    customColor: theme.DEFAULT_COLOR,
    navStyle: "",
    heroPadStyle: "",
    needsMember: false,
    userLocationLabel: "点击定位",
    locationReady: false,
    userLatitude: null,
    userLongitude: null
  },

  _userLocation: null,
  _coverVersion: 0,
  _coverErrors: null,

  onLoad() {
    nav.syncNavBar(this);
  },

  onShow() {
    theme.syncPageTheme(this);
    nav.syncNavBar(this);
    if (typeof this.getTabBar === "function" && this.getTabBar()) {
      this.getTabBar().setData({ selected: 0 });
    }
    this.syncMemberState();
    let forceRefresh = false;
    try {
      if (wx.getStorageSync("events_list_stale")) {
        wx.removeStorageSync("events_list_stale");
        forceRefresh = true;
        this._coverVersion = Date.now();
      }
    } catch (e) {}
    this.loadBrowse(forceRefresh);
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

  syncMemberState() {
    const memberId = session.getMemberId();
    const phone = session.getPhone();
    this.setData({ needsMember: !memberId && !phone });
  },

  buildResultHint(count) {
    const parts = [];
    const phase = this.data.selectedPhase === "ongoing" ? "进行中" : "报名中";
    parts.push(phase);
    if (this.data.selectedWhen !== "all") {
      const row = TIME_FILTERS.find((f) => f.id === this.data.selectedWhen);
      if (row) parts.push(row.label);
    }
    if (this.data.selectedCategory !== "全部") {
      parts.push(this.data.selectedCategory);
    }
    const q = (this.data.searchQuery || "").trim();
    if (q) parts.push(`「${q}」`);
    const filterText = parts.join(" · ");
    if (count <= 0) return filterText ? `${filterText} · 暂无结果` : "暂无活动";
    return `${filterText} · 共 ${count} 场`;
  },

  initLocation() {
    const mockLabel = isMockLocationEnabled() ? getMockLocation().label : "";
    const cached = getCachedUserLocation();
    if (cached) {
      this._userLocation = cached;
      this.setData({
        userLocationLabel: mockLabel || "附近优先",
        locationReady: true,
        userLatitude: cached.latitude,
        userLongitude: cached.longitude
      });
      this.applyBrowseView(this.data.events);
    }
    this.refreshLocation({ silent: true });
  },

  refreshLocation(options) {
    options = options || {};
    const mockLabel = isMockLocationEnabled() ? getMockLocation().label : "";
    if (!options.silent) {
      wx.showLoading({ title: mockLabel ? "使用假定位…" : "定位中…", mask: true });
    }
    return requestUserLocation({ nativeAuth: true })
      .then((loc) => {
        this._userLocation = loc;
        this.setData({
          userLocationLabel: mockLabel || "附近优先",
          locationReady: true,
          userLatitude: loc.latitude,
          userLongitude: loc.longitude
        });
        this.applyBrowseView(this.data.events);
      })
      .catch((err) => {
        if (!options.silent && !this._userLocation) {
          const title = formatLocationError(err) || "定位失败，请授权位置权限";
          wx.showToast({ title, icon: "none", duration: 2500 });
          this.setData({ userLocationLabel: "点击定位", locationReady: false });
        }
      })
      .finally(() => {
        if (!options.silent) wx.hideLoading();
      });
  },

  enrichEvents(events) {
    const loc = this._userLocation;
    const errors = this._coverErrors || {};
    const list = (events || []).map((item) => {
      let mapped = { ...item };
      if (errors[mapped.activityId]) {
        mapped = { ...mapped, image: errors[mapped.activityId] };
      }
      if (loc) return attachDistanceFields(mapped, loc.latitude, loc.longitude);
      mapped.locationPlaceName =
        String(mapped.locationDisplay || "").split(" · ")[0] || "待定";
      mapped.locationLine = mapped.locationPlaceName;
      return mapped;
    });
    return loc ? sortByDistance(list) : list;
  },

  applyBrowseView(events) {
    const list = this.enrichEvents(events);
    const count = list.length;
    this.setData({
      events: list,
      displayEvents: list,
      resultCount: count,
      resultHintText: this.buildResultHint(count)
    });
  },

  mapContext() {
    return {
      memberId: session.getMemberId(),
      phone: session.getPhone(),
      coverVersion: this._coverVersion || 0
    };
  },

  browseParams(page) {
    const category =
      this.data.selectedCategory === "全部" ? undefined : this.data.selectedCategory;
    const q = (this.data.searchQuery || "").trim() || undefined;
    const when = this.data.selectedWhen === "all" ? undefined : this.data.selectedWhen;
    return {
      category,
      q,
      when,
      phase: this.data.selectedPhase,
      sort: "soon",
      page: page || 1,
      pageSize: PAGE_SIZE
    };
  },

  fetchPage(page) {
    return api.listSocialActivities(this.browseParams(page)).then((data) => {
      const categories = data.categories || DEFAULT_CATEGORIES;
      const ctx = this.mapContext();
      const mapped = (data.activities || []).map((item) => mapActivityForList(item, ctx));
      return mediaUrl.resolveActivitiesForDisplay(mapped).then((resolved) => ({
        events: resolved,
        categories,
        page: data.page || page,
        totalPages: data.totalPages || 1
      }));
    });
  },

  loadBrowse(force) {
    const now = Date.now();
    if (
      !force &&
      this._lastBrowseLoad &&
      now - this._lastBrowseLoad < 45000 &&
      this.data.events.length
    ) {
      return Promise.resolve();
    }
    if (this._browseLoading && !force) return this._browseLoading;

    const requestId = (this._browseRequestId = (this._browseRequestId || 0) + 1);
    this.setData({ loading: true, page: 1, hasMore: true, resultCount: -1 });

    const pending = this.fetchPage(1)
      .then((result) => {
        if (requestId !== this._browseRequestId) return;
        this._lastBrowseLoad = Date.now();
        const hasMore = result.page < result.totalPages;
        this.setData(
          {
            categories: ["全部", ...result.categories],
            page: result.page,
            totalPages: result.totalPages,
            hasMore,
            loading: false
          },
          () => this.applyBrowseView(result.events)
        );
      })
      .catch((err) => {
        if (requestId !== this._browseRequestId) return;
        this.setData({
          loading: false,
          resultCount: 0,
          resultHintText: "加载失败，请下拉刷新"
        });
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
    return this.fetchPage(nextPage)
      .then((result) => {
        const seen = {};
        (this.data.events || []).forEach((item) => {
          if (item && item.activityId) seen[item.activityId] = true;
        });
        const fresh = (result.events || []).filter((item) => item && item.activityId && !seen[item.activityId]);
        const merged = this.data.events.concat(fresh);
        const hasMore = result.page < result.totalPages;
        this.setData(
          {
            page: result.page,
            totalPages: result.totalPages,
            hasMore,
            loadingMore: false
          },
          () => this.applyBrowseView(merged)
        );
      })
      .catch(() => this.setData({ loadingMore: false }));
  },

  onSearchInput(e) {
    this.setData({ searchQuery: e.detail.value || "" });
    clearTimeout(this._searchTimer);
    this._searchTimer = setTimeout(() => {
      this.loadBrowse(true);
    }, 320);
  },

  onSearchConfirm() {
    clearTimeout(this._searchTimer);
    this.loadBrowse(true);
  },

  clearSearch() {
    clearTimeout(this._searchTimer);
    this.setData({ searchQuery: "" });
    this.loadBrowse(true);
  },

  selectPhase(e) {
    const phase = e.currentTarget.dataset.phase;
    if (!phase || phase === this.data.selectedPhase) return;
    this.setData({ selectedPhase: phase });
    this.loadBrowse(true);
  },

  selectCategory(e) {
    const cat = e.currentTarget.dataset.cat;
    if (!cat || (cat === this.data.selectedCategory && !this.data.loading)) return;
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

  onCoverError(e) {
    const id = e.currentTarget.dataset.id;
    const cat = e.currentTarget.dataset.cat;
    if (!id) return;
    if (!this._coverErrors) this._coverErrors = {};
    if (this._coverErrors[id]) return;
    this._coverErrors[id] = getFallbackCover(cat);
    this.applyBrowseView(this.data.events);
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
