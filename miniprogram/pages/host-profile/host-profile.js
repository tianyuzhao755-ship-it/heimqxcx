const api = require("../../utils/api");
const theme = require("../../utils/theme");
const nav = require("../../utils/nav");
const session = require("../../utils/session");
const {
  mapActivityForList,
  formatDisplayPhone,
  copyPhoneToClipboard
} = require("../../utils/social-activity");
const mediaUrl = require("../../utils/media-url");

Page({
  data: {
    hostId: "",
    hostPhone: "",
    activityId: "",
    host: null,
    activities: [],
    canViewPhone: false,
    contactPhone: "",
    phoneRevealed: false,
    phoneDisplay: "",
    pageTitle: "个人主页",
    loading: true,
    loadError: "",
    navStyle: "",
    pageStyle: ""
  },

  onLoad(options) {
    nav.syncNavBar(this);
    const hostId = (options && options.id) || "";
    const hostPhone = (options && options.phone) || "";
    const activityId = (options && options.activityId) || "";
    this.setData({
      hostId,
      hostPhone,
      activityId,
      pageStyle: theme.toPageStyle(theme.getThemeColor())
    });
    if (!hostId && !hostPhone) {
      this.setData({ loading: false, loadError: "无效用户" });
      return;
    }
    this.loadHost();
  },

  onShow() {
    nav.syncNavBar(this);
    this.setData({ pageStyle: theme.toPageStyle(theme.getThemeColor()) });
  },

  mapContext() {
    return {
      memberId: session.getMemberId(),
      phone: session.getPhone()
    };
  },

  goBack() {
    wx.navigateBack({
      fail: () => wx.switchTab({ url: "/pages/events/events" })
    });
  },

  loadHost() {
    const { hostId, hostPhone, activityId } = this.data;
    if (!hostId && !hostPhone) return;
    this.setData({
      loading: true,
      loadError: "",
      phoneRevealed: false,
      phoneDisplay: ""
    });

    const request = (async () => {
      if (hostId) {
        try {
          return await api.getHostProfile(hostId, activityId);
        } catch (err) {
          if (hostPhone) return api.getHostProfileByPhone(hostPhone, activityId);
          throw err;
        }
      }
      return api.getHostProfileByPhone(hostPhone, activityId);
    })();

    return request
      .then((data) => {
        const ctx = this.mapContext();
        const host = data.host || {};
        const activities = (data.activities || []).map((item) =>
          mapActivityForList(item, ctx)
        );
        const pageTitle = host.isHost ? "主理人主页" : "个人主页";
        const accent = theme.getThemeColor();
        const avatarPromise = host.avatarUrl
          ? mediaUrl.resolveImageUrl(host.avatarUrl)
          : Promise.resolve(theme.getCoalBallImage(accent));
        return Promise.all([
          mediaUrl.resolveActivitiesForDisplay(activities),
          avatarPromise
        ]).then(([resolved, avatarResolved]) => {
          const contactPhone = String(data.contactPhone || "").replace(/\s/g, "");
          this.setData({
            host: {
              ...host,
              avatar: avatarResolved || theme.getCoalBallImage(accent),
              initial: String(host.name || "煤").charAt(0)
            },
            activities: resolved,
            canViewPhone: !!data.canViewPhone,
            contactPhone,
            phoneDisplay: contactPhone ? formatDisplayPhone(contactPhone) : "",
            pageTitle,
            loading: false
          });
        });
      })
      .catch((err) => {
        this.setData({
          loading: false,
          loadError: err.message || "加载失败"
        });
      });
  },

  openActivity(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({
      url: `/pages/event-detail/event-detail?id=${encodeURIComponent(id)}`
    });
  },

  revealContactPhone() {
    const { canViewPhone, contactPhone } = this.data;
    if (!canViewPhone) {
      wx.showToast({ title: "仅主理人可查看手机号", icon: "none" });
      return;
    }
    if (!contactPhone) {
      wx.showToast({ title: "暂无手机号", icon: "none" });
      return;
    }
    this.setData({
      phoneRevealed: true,
      phoneDisplay: formatDisplayPhone(contactPhone)
    });
  },

  copyContactPhone() {
    const { canViewPhone, contactPhone } = this.data;
    if (!canViewPhone) {
      wx.showToast({ title: "仅主理人可查看手机号", icon: "none" });
      return;
    }
    copyPhoneToClipboard(contactPhone);
  }
});
