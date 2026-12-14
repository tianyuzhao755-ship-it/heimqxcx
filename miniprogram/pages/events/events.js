const api = require("../../utils/api");
const theme = require("../../utils/theme");
const nav = require("../../utils/nav");
const session = require("../../utils/session");
const authState = require("../../utils/auth-state");
const {
  DEFAULT_CATEGORIES,
  mapActivityForList,
  getFallbackCover
} = require("../../utils/social-activity");
const {
  ensureUserLocation,
  getCachedUserLocation,
  attachDistanceFields,
  sortByDistance,
  formatLocationError,
  isMockLocationEnabled,
  getMockLocation
} = require("../../utils/location");
const mediaUrl = require("../../utils/media-url");

const FORCE_AUTH_SHEET_KEY = "coal_force_auth_sheet";

const PHASE_TABS = [
  { id: "ongoing", label: "进行中", hint: "现场互动" },
  { id: "history", label: "精彩回顾", hint: "往期活动" }
];

const TIME_FILTERS = [];

const PAGE_SIZE = 12;

Page({
  data: {
    phaseTabs: PHASE_TABS,
    selectedPhase: "ongoing",
    categories: ["全部", ...DEFAULT_CATEGORIES],
    timeFilters: TIME_FILTERS,
    selectedCategory: "全部",
    selectedWhen: "all",
    searchQuery: "",
    events: [],
    displayEvents: [],
    showEntrySheet: false,
    entryActivityId: "",
    entryActivityTitle: "",
    loading: true,
    loadingMore: false,
    browseError: false,
    page: 1,
    totalPages: 1,
    hasMore: true,
    resultCount: -1,
    resultHintText: "",
    ...theme.getPageThemeData({ route: "pages/events/events" }),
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
    theme.syncPageTheme(this);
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

  retryBrowse() {
    return this.loadBrowse(true);
  },

  syncMemberState() {
    const memberId = session.getMemberId();
    const phone = session.getPhone();
    this.setData({ needsMember: !memberId && !phone });
  },

  buildResultHint(count) {
    const parts = [];
    const phase = this.data.selectedPhase === "ongoing" ? "进行中" : "精彩回顾";
    parts.push(phase);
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
    // 全局共享定位：授权与坐标只取一次，重复进入本页不再重复申请
    this.refreshLocation({ silent: true });
  },

  refreshLocation(options) {
    options = options || {};
    const mockLabel = isMockLocationEnabled() ? getMockLocation().label : "";
    if (!options.silent) {
      wx.showLoading({ title: mockLabel ? "使用假定位…" : "定位中…", mask: true });
    }
    return ensureUserLocation({ nativeAuth: true })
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

  applyBrowseView(events, paging) {
    const list = this.enrichEvents(events);
    const count = list.length;
    this.setData({
      ...paging,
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
    return {
      category,
      q,
      phase: this.data.selectedPhase,
      sort: this.data.selectedPhase === "history" ? "ended" : "soon",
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
    const queryKey = JSON.stringify(this.browseParams(1));
    if (
      !force &&
      this._loadedBrowseQuery === queryKey &&
      this._lastBrowseLoad &&
      now - this._lastBrowseLoad < 45000 &&
      this.data.events.length
    ) {
      return Promise.resolve();
    }
    if (this._browseLoading && !force) return this._browseLoading;

    const requestId = (this._browseRequestId = (this._browseRequestId || 0) + 1);
    this._loadedBrowseQuery = null;
    this.setData({
      loading: true,
      loadingMore: false,
      browseError: false,
      hasMore: false,
      resultCount: -1
    });

    const pending = this.fetchPage(1)
      .then((result) => {
        if (requestId !== this._browseRequestId) return;
        this._lastBrowseLoad = Date.now();
        this._loadedBrowseQuery = queryKey;
        const hasMore = result.page < result.totalPages;
        this.applyBrowseView(result.events, {
          categories: ["全部", ...result.categories],
          page: result.page,
          totalPages: result.totalPages,
          hasMore,
          loading: false
        });
      })
      .catch(() => {
        if (requestId !== this._browseRequestId) return;
        this.setData({
          loading: false,
          browseError: true
        });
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
    const queryKey = JSON.stringify(this.browseParams(1));
    if (queryKey !== this._loadedBrowseQuery) return;
    const requestId = this._browseRequestId;
    const nextPage = (this.data.page || 1) + 1;
    this.setData({ loadingMore: true });
    return this.fetchPage(nextPage)
      .then((result) => {
        if (requestId !== this._browseRequestId) return;
        if (queryKey !== JSON.stringify(this.browseParams(1))) {
          this.setData({ loadingMore: false });
          return;
        }
        const seen = {};
        (this.data.events || []).forEach((item) => {
          if (item && item.activityId) seen[item.activityId] = true;
        });
        const fresh = (result.events || []).filter((item) => item && item.activityId && !seen[item.activityId]);
        const merged = this.data.events.concat(fresh);
        const hasMore = result.page < result.totalPages;
        this.applyBrowseView(merged, {
          page: result.page,
          totalPages: result.totalPages,
          hasMore,
          loadingMore: false
        });
      })
      .catch(() => {
        if (requestId === this._browseRequestId) this.setData({ loadingMore: false });
      });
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
    this._lastBrowseLoad = 0;
    this.setData({
      selectedPhase: phase,
      events: [],
      displayEvents: [],
      resultCount: -1,
      resultHintText: ""
    });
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

  /** 未登录（缺手机号/微信会话）时跳转「我的」并自动弹出登录弹窗 */
  ensureLoggedInOrGoProfile() {
    const phone = session.normalizePhone(session.getPhone());
    if (authState.isLoggedIn() && /^1\d{10}$/.test(phone)) {
      return true;
    }
    try {
      wx.setStorageSync(FORCE_AUTH_SHEET_KEY, "1");
    } catch (e) {}
    wx.switchTab({ url: "/pages/profile/profile" });
    return false;
  },

  /**
   * 是否已进场：优先用服务端返回的 hasEntered（跨设备一致），
   * 本地缓存仅作兜底（服务端字段缺失时）。
   */
  hasEnteredActivity(activityId) {
    if (!activityId) return false;
    const item = (this.data.displayEvents || []).find(
      (a) => String(a.activityId) === String(activityId)
    );
    if (item && typeof item.hasEntered === "boolean") {
      return item.hasEntered;
    }
    return this.hasEnteredLocal(activityId);
  },

  hasEnteredLocal(activityId) {
    if (!activityId) return false;
    try {
      const map = wx.getStorageSync("activity_entered_map") || {};
      return !!map[activityId];
    } catch (e) {
      return false;
    }
  },

  markEnteredLocal(activityId) {
    if (!activityId) return;
    try {
      const map = wx.getStorageSync("activity_entered_map") || {};
      map[activityId] = Date.now();
      wx.setStorageSync("activity_entered_map", map);
    } catch (e) {}
  },

  openEntrySheet(e) {
    const id = e.currentTarget.dataset.id;
    const title = e.currentTarget.dataset.title || "";
    if (!id) return;
    this.setData({
      showEntrySheet: true,
      entryActivityId: id,
      entryActivityTitle: title
    });
  },

  closeEntrySheet() {
    this.setData({ showEntrySheet: false, entryActivityId: "", entryActivityTitle: "" });
  },

  onEntrySuccess(e) {
    const detail = (e && e.detail) || {};
    const id = detail.activityId || this.data.entryActivityId;
    this.markEnteredLocal(id);
    wx.showToast({ title: "已进入现场", icon: "success" });
    this.setData({ showEntrySheet: false, entryActivityId: "", entryActivityTitle: "" });
    if (!id) return;
    wx.navigateTo({
      url: `/pages/event-detail/event-detail?id=${encodeURIComponent(id)}&from=live&entered=1&tab=vote`
    });
  },

  openDetail(e) {
    const id = e.currentTarget.dataset.id;
    const title = e.currentTarget.dataset.title || "";
    const owner = e.currentTarget.dataset.owner === "1";
    if (!id) return;
    // 未登录：自动跳转登录（「我的」页自动弹出登录弹窗）
    if (!this.ensureLoggedInOrGoProfile()) return;
    if (this.data.selectedPhase === "ongoing" && !owner && !this.hasEnteredActivity(id)) {
      this.openEntrySheet({ currentTarget: { dataset: { id, title } } });
      return;
    }
    wx.navigateTo({
      url: `/pages/event-detail/event-detail?id=${encodeURIComponent(id)}&from=${this.data.selectedPhase === "history" ? "history" : "live"}`
    });
  }
});
