const api = require("../../utils/api");

Component({
  properties: {
    show: {
      type: Boolean,
      value: false
    },
    activityId: {
      type: String,
      value: ""
    },
    activityTitle: {
      type: String,
      value: ""
    }
  },

  data: {
    code: "",
    error: "",
    submitting: false
  },

  observers: {
    show(value) {
      if (value) {
        this.setData({ code: "", error: "" });
      }
    }
  },

  methods: {
    noop() {},

    close() {
      if (this.data.submitting) return;
      this.triggerEvent("close");
    },

    onMaskTap() {
      this.close();
    },

    onInput(e) {
      const raw = String((e.detail && e.detail.value) || "").replace(/\D/g, "").slice(0, 6);
      this.setData({ code: raw, error: "" });
      // 输满 6 位自动进入（等一拍，确保本次输入已落到 data）
      if (raw.length === 6) {
        this._autoSubmitTimer = setTimeout(() => {
          this._autoSubmitTimer = null;
          if (this.data.code.length === 6 && !this.data.submitting) {
            this.submit();
          }
        }, 150);
      } else if (this._autoSubmitTimer) {
        clearTimeout(this._autoSubmitTimer);
        this._autoSubmitTimer = null;
      }
    },

    submit() {
      const code = this.data.code;
      const activityId = this.data.activityId;
      if (this.data.submitting) return;
      if (!activityId) {
        this.setData({ error: "活动信息缺失，请返回重试" });
        return;
      }
      if (code.length !== 6) {
        this.setData({ error: "请输入 6 位现场码" });
        return;
      }
      this.setData({ submitting: true, error: "" });
      api
        .enterSocialActivity(activityId, code)
        .then((res) => {
          this.setData({ submitting: false });
          this.triggerEvent("entered", {
            activityId,
            code,
            vote: (res && res.vote) || null
          });
        })
        .catch((err) => {
          this.setData({
            submitting: false,
            error: (err && err.message) || "进入失败，请重试"
          });
        });
    }
  }
});
