const api = require("../../utils/api");
const theme = require("../../utils/theme");
const nav = require("../../utils/nav");
const session = require("../../utils/session");
const mediaPicker = require("../../utils/media-picker");
const mediaUrl = require("../../utils/media-url");

/** 评级档位（与后端 RATING_LEVELS 保持一致） */
const RATING_LEVELS = ["拉完了", "一般", "普通", "优质", "绝美", "夯"];
const MAX_REVIEW_IMAGES = 6;

/** 常见口味选项（点餐时可选） */
const TASTE_OPTIONS = ["不辣", "微辣", "中辣", "特辣", "少盐", "清淡", "偏甜", "加辣"];

/** 👍 好吃 / 👎 不好吃 → 对应的评级档位 */
const LIKE_RATING = "绝美";
const DISLIKE_RATING = "拉完了";

function formatDateTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

/** 只取日期部分（YYYY-MM-DD），用于「按日期查询」 */
function formatDateKey(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function formatPrice(price) {
  const n = Number(price);
  if (!Number.isFinite(n)) return "0";
  return String(Math.round(n * 100) / 100);
}

/** 已有点评的评级 → 👍/👎 标记：绝美=1 好吃，拉完了=-1 不好吃，其它=0 未标记 */
function resolveLikeFromRating(rating) {
  if (rating === LIKE_RATING) return 1;
  if (rating === DISLIKE_RATING) return -1;
  return 0;
}

Page({
  data: {
    activeTab: "menu",
    loading: false,
    refreshing: false,
    navStyle: "",
    pageStyle: "",
    uiTheme: theme.getUiTheme(),

    menus: [],
    dishMap: {},

    orderMenus: [],
    orderMenuId: "",
    orderDishes: [],
    cart: {},
    /** 每道菜的口味 / 备注：{ [dishId]: { taste, remark } } */
    cartMeta: {},
    cartCount: 0,
    cartTotal: "0",
    /** 整单备注 */
    orderRemark: "",

    orders: [],

    /** 历史订单查询：按日期 / 菜品名 */
    searchDate: "",
    searchDish: "",
    hasOrderSearch: false,

    ratingLevels: RATING_LEVELS,
    tasteOptions: TASTE_OPTIONS,
    maxReviewImages: MAX_REVIEW_IMAGES,
    /** 提交订单点评中 */
    feedbackSubmitting: false,
    reviewSubmitting: false,

    menuDialog: { visible: false, id: "", name: "", description: "" },
    dishDialog: {
      visible: false,
      id: "",
      menuId: "",
      name: "",
      price: "",
      description: "",
      imageUrl: "",
      imagePath: ""
    },
    /** 订单级点评弹框（写 / 编辑 / 查看共用） */
    reviewDialog: {
      visible: false,
      orderId: "",
      menuName: "",
      orderSummary: "",
      isExisting: false,
      rating: "普通",
      content: "",
      imagePaths: []
    },
    /** 删除订单确认弹框（长按订单触发） */
    deleteOrderDialog: {
      visible: false,
      orderId: "",
      summary: ""
    },
    tasteDialog: {
      visible: false,
      dishId: "",
      dishName: "",
      taste: "",
      remark: ""
    }
  },

  onLoad() {
    nav.syncNavBar(this);
    this.syncThemeStyles();
  },

  onShow() {
    nav.syncNavBar(this);
    this.syncThemeStyles();
    this.loadAll();
  },

  onPullDownRefresh() {
    this.loadAll().finally(() => wx.stopPullDownRefresh());
  },

  syncThemeStyles() {
    const color = theme.getThemeColor();
    this.setData({
      pageStyle: theme.toPageStyle(color),
      uiTheme: theme.getUiTheme()
    });
  },

  onRefresh() {
    this.setData({ refreshing: true });
    this.loadAll().finally(() => this.setData({ refreshing: false }));
  },

  goBack() {
    wx.navigateBack({
      fail: () => wx.switchTab({ url: "/pages/profile/profile" })
    });
  },

  noop() {},

  switchTab(e) {
    const tab = (e.currentTarget.dataset && e.currentTarget.dataset.tab) || "menu";
    this.setData({ activeTab: tab });
    if (tab === "order" && !this.data.orderMenuId) {
      this.pickDefaultOrderMenu();
    }
  },

  switchToMenu() {
    this.setData({ activeTab: "menu" });
  },

  switchToOrder() {
    this.setData({ activeTab: "order" });
    if (!this.data.orderMenuId) this.pickDefaultOrderMenu();
  },

  /* --------------------------------------------------------------- */
  /* 数据加载                                                        */
  /* --------------------------------------------------------------- */

  loadAll() {
    if (!session.getMemberId()) {
      this.setData({ loading: false, menus: [], orders: [] });
      wx.showModal({
        title: "需要会员登记",
        content: "请先完成会员资料登记后再使用家庭点餐",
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

    this.setData({ loading: true });
    const filters = this.data.hasOrderSearch
      ? { date: this.data.searchDate, dish: this.data.searchDish }
      : {};
    return Promise.all([
      api.listFamilyDiningMenus().catch(() => ({ menus: [] })),
      api.listFamilyDiningOrders(50, filters).catch(() => ({ orders: [] }))
    ])
      .then(([menuRes, orderRes]) => {
        const menus = (menuRes && menuRes.menus) || [];
        const orders = ((orderRes && orderRes.orders) || []).map((order) => ({
          ...order,
          orderedAtText: formatDateTime(order.orderedAt),
          orderedDateKey: formatDateKey(order.orderedAt),
          items: (order.items || []).map((item) => ({
            ...item,
            // 由已有点评反推「好吃 / 不好吃」：绝美=好吃，拉完了=不好吃，其它=未标记
            like: resolveLikeFromRating(item.review && item.review.rating)
          }))
        }));
        this.setData({ menus, orders, loading: false });
        return this.loadDishesForMenus(menus);
      })
      .then(() => this.syncOrderTab())
      .then(() => this.resolveImageUrls())
      .catch((err) => {
        this.setData({ loading: false });
        wx.showToast({ title: (err && err.message) || "加载失败", icon: "none" });
      });
  },

  /**
   * 后端返回的绝对地址可能是内网 IP / localhost，
   * 统一改写成小程序 API 基址（https://heimq.cn）以保证真机可展示。
   */
  resolveImageUrls() {
    const dishMap = this.data.dishMap || {};
    const tasks = [];
    const resolveDish = (dish) => {
      if (!dish || !dish.imageUrl) return;
      tasks.push(
        mediaUrl.resolveImageUrl(dish.imageUrl).then((resolved) => {
          dish.imageUrl = resolved || dish.imageUrl;
        })
      );
    };
    Object.keys(dishMap).forEach((menuId) => {
      (dishMap[menuId] || []).forEach(resolveDish);
    });
    // 点餐 tab 用的 orderDishes 是另一份数据，也要一起改写，
    // 否则真机上「点餐」页的菜品图片会指向内网 IP 而加载失败。
    (this.data.orderDishes || []).forEach(resolveDish);
    (this.data.orders || []).forEach((order) => {
      // 菜品缩略图（历史订单 / 订单反馈）
      (order.items || []).forEach((line) => {
        if (!line.imageUrl) return;
        tasks.push(
          mediaUrl.resolveImageUrl(line.imageUrl).then((resolved) => {
            line.imageUrl = resolved || line.imageUrl;
          })
        );
      });
      // 订单级点评的成品图
      const or = order.review;
      if (!or || !Array.isArray(or.imageUrls)) return;
      or.imageUrls = or.imageUrls.map(
        (url) => mediaUrl.canonicalizeApiMediaUrl(url) || url
      );
    });

    return Promise.all(tasks).then(() => {
      this.setData({
        dishMap: { ...dishMap },
        orderDishes: [...(this.data.orderDishes || [])],
        orders: [...this.data.orders]
      });
    });
  },

  loadDishesForMenus(menus) {
    if (!menus.length) {
      this.setData({ dishMap: {} });
      return Promise.resolve();
    }
    return Promise.all(
      menus.map((menu) =>
        api
          .listFamilyDiningDishes(menu.menuId)
          .then((res) => ({ menuId: menu.menuId, dishes: (res && res.dishes) || [] }))
          .catch(() => ({ menuId: menu.menuId, dishes: [] }))
      )
    ).then((rows) => {
      const dishMap = {};
      rows.forEach((row) => {
        dishMap[row.menuId] = row.dishes;
      });
      this.setData({ dishMap });
    });
  },

  syncOrderTab() {
    const orderMenus = this.data.menus;
    let orderMenuId = this.data.orderMenuId;
    if (!orderMenuId || !orderMenus.some((m) => m.menuId === orderMenuId)) {
      orderMenuId = orderMenus.length ? orderMenus[0].menuId : "";
    }
    this.setData({ orderMenus, orderMenuId });
    return this.loadOrderDishes(orderMenuId);
  },

  pickDefaultOrderMenu() {
    const menus = this.data.menus;
    if (!menus.length) {
      this.setData({ orderMenuId: "", orderDishes: [] });
      return Promise.resolve();
    }
    this.setData({ orderMenuId: menus[0].menuId });
    return this.loadOrderDishes(menus[0].menuId);
  },

  loadOrderDishes(menuId) {
    if (!menuId) {
      this.setData({ orderDishes: [] });
      return Promise.resolve();
    }
    return api
      .listFamilyDiningDishes(menuId)
      .then((res) => {
        const dishes = (res && res.dishes) || [];
        const cart = {};
        dishes.forEach((dish) => {
          cart[dish.dishId] = this.data.cart[dish.dishId] || 0;
        });
        // 口味 / 备注只保留当前菜单里还存在的菜
        const cartMeta = {};
        const oldMeta = this.data.cartMeta || {};
        dishes.forEach((dish) => {
          if (oldMeta[dish.dishId]) cartMeta[dish.dishId] = oldMeta[dish.dishId];
        });
        this.setData({ orderDishes: dishes, cart, cartMeta });
        this.syncCartSummary();
        // 切换菜单时也要把图片地址改写成小程序 API 基址（真机可展示）
        return this.resolveImageUrls();
      })
      .catch(() => {
        this.setData({ orderDishes: [] });
      });
  },

  selectOrderMenu(e) {
    const menuId = (e.currentTarget.dataset && e.currentTarget.dataset.id) || "";
    if (!menuId || menuId === this.data.orderMenuId) return;
    this.setData({ orderMenuId: menuId });
    this.loadOrderDishes(menuId);
  },

  /* --------------------------------------------------------------- */
  /* 购物车                                                          */
  /* --------------------------------------------------------------- */

  changeQuantity(e) {
    const { id, delta } = e.currentTarget.dataset || {};
    if (!id) return;
    const step = parseInt(delta, 10) || 0;
    const current = this.data.cart[id] || 0;
    const next = Math.max(0, Math.min(99, current + step));
    const cart = { ...this.data.cart, [id]: next };
    // 数量减到 0 时清掉这道菜的口味 / 备注，避免残留脏数据
    const cartMeta = { ...(this.data.cartMeta || {}) };
    if (next <= 0) {
      delete cartMeta[id];
    }
    this.setData({ cart, cartMeta }, () => this.syncCartSummary());
  },

  syncCartSummary() {
    const cart = this.data.cart || {};
    const dishes = this.data.orderDishes || [];
    let count = 0;
    let total = 0;
    dishes.forEach((dish) => {
      const qty = cart[dish.dishId] || 0;
      if (!qty) return;
      count += qty;
      total += qty * (Number(dish.price) || 0);
    });
    this.setData({ cartCount: count, cartTotal: formatPrice(total) });
  },

  /* ---------------- 口味 / 备注 ---------------- */

  openTasteDialog(e) {
    const dishId = (e.currentTarget.dataset && e.currentTarget.dataset.id) || "";
    if (!dishId) return;
    const dish = (this.data.orderDishes || []).find((d) => d.dishId === dishId);
    const meta = (this.data.cartMeta || {})[dishId] || {};
    this.setData({
      tasteDialog: {
        visible: true,
        dishId,
        dishName: (dish && dish.name) || "这道菜",
        taste: meta.taste || "",
        remark: meta.remark || ""
      }
    });
  },

  closeTasteDialog() {
    this.setData({
      tasteDialog: { visible: false, dishId: "", dishName: "", taste: "", remark: "" }
    });
  },

  pickTaste(e) {
    const taste = (e.currentTarget.dataset && e.currentTarget.dataset.taste) || "";
    if (!taste) return;
    // 再点一次同一口味 = 取消选择
    const next = this.data.tasteDialog.taste === taste ? "" : taste;
    this.setData({ "tasteDialog.taste": next });
  },

  onTasteRemarkInput(e) {
    this.setData({ "tasteDialog.remark": e.detail.value });
  },

  saveTaste() {
    const { dishId, taste, remark } = this.data.tasteDialog;
    if (!dishId) return;
    const cartMeta = { ...(this.data.cartMeta || {}) };
    const clean = {
      taste: String(taste || "").trim(),
      remark: String(remark || "").trim()
    };
    if (!clean.taste && !clean.remark) {
      delete cartMeta[dishId];
    } else {
      cartMeta[dishId] = clean;
    }
    this.setData({ cartMeta }, () => this.closeTasteDialog());
  },

  onOrderRemarkInput(e) {
    this.setData({ orderRemark: e.detail.value });
  },

  submitOrder() {
    const cart = this.data.cart || {};
    const cartMeta = this.data.cartMeta || {};
    const items = Object.keys(cart)
      .map((dishId) => {
        const meta = cartMeta[dishId] || {};
        return {
          dishId,
          quantity: cart[dishId],
          taste: String(meta.taste || "").trim(),
          remark: String(meta.remark || "").trim()
        };
      })
      .filter((item) => item.quantity > 0);
    if (!items.length) {
      wx.showToast({ title: "请先选择要点的菜", icon: "none" });
      return;
    }
    const remark = String(this.data.orderRemark || "").trim();
    wx.showModal({
      title: "确认下单",
      content: `共 ${items.reduce((sum, i) => sum + i.quantity, 0)} 件，合计 ¥${
        this.data.cartTotal
      }`,
      confirmText: "下单",
      success: (res) => {
        if (!res.confirm) return;
        api
          .createFamilyDiningOrder({ menuId: this.data.orderMenuId, items, remark })
          .then(() => {
            wx.showToast({ title: "下单成功", icon: "success" });
            this.setData({
              cart: {},
              cartMeta: {},
              cartCount: 0,
              cartTotal: "0",
              orderRemark: ""
            });
            return this.loadAll();
          })
          .then(() => this.setData({ activeTab: "history" }))
          .catch((err) => wx.showToast({ title: (err && err.message) || "下单失败", icon: "none" }));
      }
    });
  },

  startOrder(e) {
    const menuId = (e.currentTarget.dataset && e.currentTarget.dataset.id) || "";
    if (menuId) this.setData({ orderMenuId: menuId });
    this.setData({ activeTab: "order" });
    if (menuId) {
      this.loadOrderDishes(menuId);
    } else {
      this.pickDefaultOrderMenu();
    }
  },

  /* --------------------------------------------------------------- */
  /* 菜单 CRUD                                                       */
  /* --------------------------------------------------------------- */

  openMenuDialog(e) {
    const id = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || "";
    const menu = this.data.menus.find((m) => m.menuId === id);
    this.setData({
      menuDialog: {
        visible: true,
        id: id || "",
        name: (menu && menu.name) || "",
        description: (menu && menu.description) || ""
      }
    });
  },

  closeMenuDialog() {
    this.setData({ menuDialog: { visible: false, id: "", name: "", description: "" } });
  },

  onMenuNameInput(e) {
    this.setData({ "menuDialog.name": e.detail.value });
  },

  onMenuDescInput(e) {
    this.setData({ "menuDialog.description": e.detail.value });
  },

  saveMenu() {
    const { id, name, description } = this.data.menuDialog;
    const trimmed = String(name || "").trim();
    if (!trimmed) {
      wx.showToast({ title: "请填写菜单名称", icon: "none" });
      return;
    }
    const payload = { name: trimmed, description: String(description || "").trim() };
    const promise = id
      ? api.updateFamilyDiningMenu(id, payload)
      : api.createFamilyDiningMenu(payload);
    promise
      .then(() => {
        wx.showToast({ title: id ? "已保存" : "菜单已创建", icon: "success" });
        this.closeMenuDialog();
        return this.loadAll();
      })
      .catch((err) => wx.showToast({ title: (err && err.message) || "保存失败", icon: "none" }));
  },

  confirmDeleteMenu(e) {
    const id = (e.currentTarget.dataset && e.currentTarget.dataset.id) || "";
    if (!id) return;
    wx.showModal({
      title: "删除菜单",
      content: "删除后该菜单下的菜品也会一并删除，确定吗？",
      confirmColor: "#ff6b6b",
      success: (res) => {
        if (!res.confirm) return;
        api
          .deleteFamilyDiningMenu(id)
          .then(() => {
            wx.showToast({ title: "已删除", icon: "success" });
            return this.loadAll();
          })
          .catch((err) => wx.showToast({ title: (err && err.message) || "删除失败", icon: "none" }));
      }
    });
  },

  /* --------------------------------------------------------------- */
  /* 菜品 CRUD                                                       */
  /* --------------------------------------------------------------- */

  openDishDialog(e) {
    const dataset = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const menuId = dataset.menu || dataset.id || this.data.orderMenuId;
    const dishId = dataset.dish || "";
    if (!menuId) {
      wx.showToast({ title: "请先选择菜单", icon: "none" });
      return;
    }
    let dish = null;
    if (dishId) {
      const list = this.data.dishMap[menuId] || this.data.orderDishes || [];
      dish = list.find((d) => d.dishId === dishId) || null;
    }
    const existingImageUrl = (dish && dish.imageUrl) || "";
    this.setData({
      dishDialog: {
        visible: true,
        id: dishId || "",
        menuId,
        name: (dish && dish.name) || "",
        price: dish ? formatPrice(dish.price) : "",
        description: (dish && dish.description) || "",
        imageUrl: existingImageUrl,
        imagePath: ""
      }
    });
  },

  closeDishDialog() {
    this.setData({
      dishDialog: {
        visible: false,
        id: "",
        menuId: "",
        name: "",
        price: "",
        description: "",
        imageUrl: "",
        imagePath: ""
      }
    });
  },

  onDishNameInput(e) {
    this.setData({ "dishDialog.name": e.detail.value });
  },

  onDishPriceInput(e) {
    this.setData({ "dishDialog.price": e.detail.value });
  },

  onDishDescInput(e) {
    this.setData({ "dishDialog.description": e.detail.value });
  },

  pickDishImage() {
    mediaPicker
      .pickImages(1)
      .then((files) => {
        const path = files && files[0] && files[0].tempFilePath;
        if (!path) return;
        this.setData({ "dishDialog.imagePath": path, "dishDialog.imageUrl": path });
      })
      .catch((err) => {
        const msg = mediaPicker.formatMediaPickerError(err);
        if (msg) wx.showToast({ title: msg, icon: "none" });
      });
  },

  saveDish() {
    const { id, menuId, name, price, description, imagePath } = this.data.dishDialog;
    const trimmed = String(name || "").trim();
    if (!trimmed) {
      wx.showToast({ title: "请填写菜品名称", icon: "none" });
      return;
    }
    const payload = {
      name: trimmed,
      price: Number(price) || 0,
      description: String(description || "").trim()
    };
    const promise = id
      ? api.updateFamilyDiningDish(id, payload)
      : api.createFamilyDiningDish(menuId, payload, imagePath || "");
    promise
      .then(() => {
        wx.showToast({ title: id ? "已保存" : "菜品已添加", icon: "success" });
        this.closeDishDialog();
        return this.loadAll();
      })
      .catch((err) => wx.showToast({ title: (err && err.message) || "保存失败", icon: "none" }));
  },

  confirmDeleteDish(e) {
    const id = (e.currentTarget.dataset && e.currentTarget.dataset.id) || "";
    if (!id) return;
    wx.showModal({
      title: "删除菜品",
      content: "确定要删除这道菜吗？",
      confirmColor: "#ff6b6b",
      success: (res) => {
        if (!res.confirm) return;
        api
          .deleteFamilyDiningDish(id)
          .then(() => {
            wx.showToast({ title: "已删除", icon: "success" });
            return this.loadAll();
          })
          .catch((err) => wx.showToast({ title: (err && err.message) || "删除失败", icon: "none" }));
      }
    });
  },

  /* --------------------------------------------------------------- */
  /* 点评                                                            */
  /* --------------------------------------------------------------- */

  /**
   * 👍 / 👎：点一下即完成这道菜的好坏标注。
   * 再点同一个按钮 = 取消标注（把点评删掉）。
   */
  toggleLike(e) {
    const dataset = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const orderId = dataset.order || "";
    const dishId = dataset.dish || "";
    const like = parseInt(dataset.like, 10) || 0;
    if (!orderId || !dishId || !like) return;

    const order = this.data.orders.find((o) => o.orderId === orderId);
    if (!order) return;
    const line = (order.items || []).find((i) => i.dishId === dishId);
    if (!line) return;

    // 再次点击同一个 = 取消
    if (line.like === like) {
      this.setData(
        {
          "orders": this.data.orders.map((o) =>
            o.orderId === orderId
              ? {
                  ...o,
                  items: o.items.map((i) =>
                    i.dishId === dishId ? { ...i, like: 0 } : i
                  )
                }
              : o
          )
        },
        () => this.persistLike(orderId, dishId, 0)
      );
      return;
    }

    this.setData(
      {
        "orders": this.data.orders.map((o) =>
          o.orderId === orderId
            ? {
                ...o,
                items: o.items.map((i) =>
                  i.dishId === dishId ? { ...i, like } : i
                )
              }
            : o
        )
      },
      () => this.persistLike(orderId, dishId, like)
    );
  },

  /** 持久化好评/差评：0 = 删除点评，1 = 好吃，-1 = 不好吃 */
  persistLike(orderId, dishId, like) {
    const rating = like > 0 ? LIKE_RATING : DISLIKE_RATING;
    const request =
      like === 0
        ? api.deleteFamilyDiningReview(orderId, dishId)
        : api.submitFamilyDiningReview({ orderId, dishId, rating, content: "" });
    return request
      .then(() => {
        if (like === 0) wx.showToast({ title: "已取消", icon: "none" });
        else wx.showToast({ title: like > 0 ? "已标记好吃 👍" : "已标记不好吃 👎", icon: "none" });
        return this.loadAll();
      })
      .catch((err) => {
        wx.showToast({ title: (err && err.message) || "操作失败", icon: "none" });
        // 失败则回滚本地标记
        return this.loadAll();
      });
  },

  /**
   * 打开订单级点评弹框（写 / 编辑 / 查看历史点评共用这一个）。
   * 已有点评 → 带出原有评级、内容（isExisting=true，标题变「编辑订单点评」）。
   */
  openOrderReviewDialog(e) {
    const dataset = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const orderId = dataset.id || dataset.order || "";
    if (!orderId) return;
    const order = this.data.orders.find((o) => o.orderId === orderId);
    if (!order) return;
    const review = order.review || null;
    const summary = (order.items || [])
      .map((i) => `${i.dishName} ×${i.quantity}`)
      .join("、");
    this.setData({
      reviewDialog: {
        visible: true,
        orderId,
        menuName: order.menuName || "家庭点餐",
        orderSummary: summary,
        isExisting: !!review,
        rating: (review && review.rating) || "普通",
        content: (review && review.content) || "",
        imagePaths: []
      }
    });
  },

  closeReviewDialog() {
    this.setData({
      reviewDialog: {
        visible: false,
        orderId: "",
        menuName: "",
        orderSummary: "",
        isExisting: false,
        rating: "普通",
        content: "",
        imagePaths: []
      }
    });
  },

  pickRating(e) {
    const level = (e.currentTarget.dataset && e.currentTarget.dataset.level) || "";
    if (!level) return;
    this.setData({ "reviewDialog.rating": level });
  },

  onReviewContentInput(e) {
    this.setData({ "reviewDialog.content": e.detail.value });
  },

  pickReviewImages() {
    const remain = MAX_REVIEW_IMAGES - this.data.reviewDialog.imagePaths.length;
    if (remain <= 0) {
      wx.showToast({ title: `最多上传 ${MAX_REVIEW_IMAGES} 张`, icon: "none" });
      return;
    }
    mediaPicker
      .pickImages(remain)
      .then((files) => {
        const paths = (files || [])
          .map((f) => f.tempFilePath)
          .filter(Boolean)
          .slice(0, remain);
        if (!paths.length) return;
        this.setData({ "reviewDialog.imagePaths": this.data.reviewDialog.imagePaths.concat(paths) });
      })
      .catch((err) => {
        const msg = mediaPicker.formatMediaPickerError(err);
        if (msg) wx.showToast({ title: msg, icon: "none" });
      });
  },

  removeReviewImage(e) {
    const index = parseInt(e.currentTarget.dataset.index, 10);
    if (Number.isNaN(index)) return;
    const paths = this.data.reviewDialog.imagePaths.slice();
    paths.splice(index, 1);
    this.setData({ "reviewDialog.imagePaths": paths });
  },

  /** 预览订单点评的成品图 */
  previewOrderReviewImages(e) {
    const { order, index } = e.currentTarget.dataset || {};
    const orderRow = this.data.orders.find((o) => o.orderId === order);
    const urls = (orderRow && orderRow.review && orderRow.review.imageUrls) || [];
    if (!urls.length) return;
    const current = urls[parseInt(index, 10) || 0] || urls[0];
    wx.previewImage({ current, urls });
  },

  /** 提交订单级点评（整个订单一条点评） */
  submitReview() {
    const { orderId, rating, content, imagePaths } = this.data.reviewDialog;
    if (!orderId) return;
    if (this.data.reviewSubmitting) return;
    this.setData({ reviewSubmitting: true });
    wx.showLoading({ title: "提交中…" });
    api
      .submitFamilyDiningOrderReview(
        { orderId, rating, content: String(content || "").trim() },
        imagePaths
      )
      .then(() => {
        wx.hideLoading();
        this.setData({ reviewSubmitting: false });
        wx.showToast({ title: "点评已提交", icon: "success" });
        this.closeReviewDialog();
        return this.loadAll();
      })
      .catch((err) => {
        wx.hideLoading();
        this.setData({ reviewSubmitting: false });
        wx.showToast({ title: (err && err.message) || "提交失败", icon: "none" });
      });
  },

  /** 删除订单级点评 */
  confirmDeleteOrderReview(e) {
    const dataset = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const orderId = dataset.id || "";
    if (!orderId) return;
    wx.showModal({
      title: "删除点评",
      content: "确定要删除这单的点评吗？",
      confirmColor: "#ff6b6b",
      success: (res) => {
        if (!res.confirm) return;
        api
          .deleteFamilyDiningOrderReview(orderId)
          .then(() => {
            wx.showToast({ title: "已删除", icon: "success" });
            return this.loadAll();
          })
          .catch((err) => wx.showToast({ title: (err && err.message) || "删除失败", icon: "none" }));
      }
    });
  },

  /* ---------------- 历史订单查询 ---------------- */

  onSearchDateChange(e) {
    const value = (e && e.detail && e.detail.value) || "";
    this.setData({ searchDate: value });
  },

  onSearchDishInput(e) {
    this.setData({ searchDish: e.detail.value || "" });
  },

  /** 执行查询：按日期 / 菜品名 */
  applyOrderSearch() {
    const date = String(this.data.searchDate || "").trim();
    const dish = String(this.data.searchDish || "").trim();
    this.setData({
      hasOrderSearch: !!(date || dish),
      activeTab: "history"
    });
    this.loadAll();
  },

  clearOrderSearch() {
    this.setData({ searchDish: "" });
  },

  resetOrderSearch() {
    this.setData({ searchDate: "", searchDish: "", hasOrderSearch: false });
    this.loadAll();
  },

  /* ---------------- 删除订单（长按订单卡触发） ---------------- */

  /**
   * 长按订单卡 → 弹出自定义删除确认弹框（UI 比 wx.showModal 好看）。
   */
  confirmDeleteOrder(e) {
    const dataset = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const orderId = dataset.id || "";
    if (!orderId) return;
    const order = this.data.orders.find((o) => o.orderId === orderId);
    const dishNames = ((order && order.items) || []).map((i) => i.dishName).join("、");
    this.setData({
      deleteOrderDialog: {
        visible: true,
        orderId,
        summary: dishNames ? dishNames : "这单没有菜品"
      }
    });
  },

  closeDeleteOrderDialog() {
    this.setData({
      deleteOrderDialog: { visible: false, orderId: "", summary: "" }
    });
  },

  confirmDeleteOrderFromDialog() {
    const { orderId } = this.data.deleteOrderDialog;
    if (!orderId) return;
    this.closeDeleteOrderDialog();
    api
      .deleteFamilyDiningOrder(orderId)
      .then(() => {
        wx.showToast({ title: "已删除", icon: "success" });
        return this.loadAll();
      })
      .catch((err) => wx.showToast({ title: (err && err.message) || "删除失败", icon: "none" }));
  }
});
