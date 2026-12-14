const theme = require("../../utils/theme");
const coalMood = require("../../utils/quiz-coal-mood");

/** 自定义动图（可选）：传浅色版路径，深色主题按 -dark 后缀自动切换 */
const DEFAULT_IMAGE = "";
const DARK_SUFFIX = "-dark.gif";
/** 淡出时长（ms），与 wxss 的 transition 保持一致 */
const FADE_OUT_MS = 220;

/**
 * 页面加载遮罩：页面主题 / 数据未就绪时盖在页面最上层。
 * 视觉：煤球 IP 动图 + 文案，深色主题自动换深色版动图与底色。
 * image 传浅色版路径即可，深色主题下会自动换成同名的 -dark.gif。
 * 隐藏时先淡出再卸载，避免遮罩硬切造成闪屏。
 */
Component({
  properties: {
    show: { type: Boolean, value: false },
    text: { type: String, value: "加载中" },
    /** 自定义动图（浅色版）；不传则显示 CSS 煤球（透明底，自动贴合皮肤） */
    image: { type: String, value: "" }
  },

  data: {
    uiClass: "",
    themeStyle: "",
    switchSpriteStyle: coalMood.spriteStyle({ expr: "switch" }),
    resolvedImage: DEFAULT_IMAGE,
    /** 省略号数量 */
    dots: [0, 1, 2],
    /** 遮罩是否在树里（淡出期间仍保留） */
    mounted: false,
    fadeClass: ""
  },

  lifetimes: {
    attached() {
      this.syncTheme();
      this._unsubscribeTheme = theme.subscribe(() => this.syncTheme());
      if (this.data.show) this.applyShow(true);
    },
    detached() {
      this.clearFadeTimer();
      if (this._unsubscribeTheme) {
        this._unsubscribeTheme();
        this._unsubscribeTheme = null;
      }
    }
  },

  observers: {
    show(value) {
      this.applyShow(!!value);
    },
    image() {
      this.syncTheme();
    }
  },

  methods: {
    clearFadeTimer() {
      if (this._fadeTimer) {
        clearTimeout(this._fadeTimer);
        this._fadeTimer = null;
      }
    },

    applyShow(visible) {
      this.clearFadeTimer();
      if (visible) {
        this.syncTheme();
        // 直接以不透明状态挂载：遮罩出现必须立刻盖住页面，不能淡入（淡入期间会露出页面 = 闪屏）
        this.setData({ mounted: true, fadeClass: "" });
        return;
      }
      if (!this.data.mounted) return;
      this.setData({ fadeClass: "pl-out" });
      this._fadeTimer = setTimeout(() => {
        this._fadeTimer = null;
        this.setData({ mounted: false, fadeClass: "" });
      }, FADE_OUT_MS);
    },

    syncTheme() {
      const skin = theme.getUiTheme();
      const uiClass = `theme-${skin}`;
      const themeStyle = theme.toPageStyle(theme.getThemeColor(), skin);
      const base = this.data.image || DEFAULT_IMAGE;
      // 深色主题用 -dark 后缀的同名动图（assets 里成对提供）
      const image =
        skin === theme.SKIN_DARK && !base.includes(DARK_SUFFIX)
          ? base.replace(/\.gif$/, DARK_SUFFIX)
          : base;
      const patch = {};
      if (this.data.uiClass !== uiClass) patch.uiClass = uiClass;
      if (this.data.themeStyle !== themeStyle) patch.themeStyle = themeStyle;
      if (this.data.resolvedImage !== image) patch.resolvedImage = image;
      if (Object.keys(patch).length) this.setData(patch);
    },
    noop() {}
  }
});
