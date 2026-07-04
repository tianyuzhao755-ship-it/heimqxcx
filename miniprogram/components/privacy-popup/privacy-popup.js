const privacyAuth = require("../../utils/privacy-auth");

Component({
  properties: {
    show: {
      type: Boolean,
      value: false
    }
  },

  methods: {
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
