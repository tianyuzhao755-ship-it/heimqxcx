const privacyAuth = require("../utils/privacy-auth");

module.exports = Behavior({
  data: {
    showPrivacyPopup: false
  },

  onLoad() {
    privacyAuth.attachPage(this);
  }
});
