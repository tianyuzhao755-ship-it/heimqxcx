const privacyAuth = require("../../utils/privacy-auth");
const theme = require("../../utils/theme");

Component({
  properties: {
    show: {
      type: Boolean,
      value: false
    }
  },

  data: {
    themeStyle: theme.toPageStyle(theme.getThemeColor())
  },

  lifetimes: {
    attached() {
      // 跟随全局主题，切主题后弹窗不再残留旧配色
      this.syncTheme();
      this._unsubscribeTheme = theme.subscribe(() => this.syncTheme());
    },
    detached() {
      if (this._unsubscribeTheme) {
        this._unsubscribeTheme();
        this._unsubscribeTheme = null;
      }
    }
  },

  methods: {
    syncTheme() {
      const style = theme.toPageStyle(theme.getThemeColor());
      if (this.data.themeStyle !== style) this.setData({ themeStyle: style });
    },

    noop() {},

    onAgree() {
      privacyAuth.onAgreePrivacy();
      this.triggerEvent("agreed");
    },

    onDisagree() {
      privacyAuth.onDisagreePrivacy();
      this.triggerEvent("disagreed");
    }
  }
});
