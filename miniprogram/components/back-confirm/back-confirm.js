/**
 * 子页面返回确认：拦截右滑 / 安卓返回，弹 Modal；确认后 navigateBack。
 * 调用 pause() 可临时放开（如 wx.chooseMedia 选图，避免误弹退出确认）。
 */

Component({
  properties: {
    enabled: {
      type: Boolean,
      value: true
    },
    title: {
      type: String,
      value: "确认退出"
    },
    content: {
      type: String,
      value: "确定要退出吗？"
    },
    confirmText: {
      type: String,
      value: "退出"
    },
    cancelText: {
      type: String,
      value: "继续"
    },
    confirmColor: {
      type: String,
      value: "#E85D5D"
    }
  },

  data: {
    guardShow: true
  },

  lifetimes: {
    attached() {
      this._passThrough = false;
      this._paused = false;
      this._modalOpen = false;
      this.syncGuard(this.properties.enabled);
    }
  },

  pageLifetimes: {
    show() {
      this._modalOpen = false;
      // 选图等原生面板返回时，若仍处于 pause，保持放行，避免再次 beforeleave 弹窗
      if (this._paused) {
        this._passThrough = true;
        if (this.data.guardShow) this.setData({ guardShow: false });
        return;
      }
      this._passThrough = false;
      this.syncGuard(this.properties.enabled);
    },
    hide() {
      this._modalOpen = false;
      if (this.data.guardShow) {
        this.setData({ guardShow: false });
      }
    }
  },

  observers: {
    enabled(val) {
      if (this._paused) return;
      this.syncGuard(val);
    }
  },

  methods: {
    /** 打开系统相册/相机等前调用，避免误触发「退出填写」 */
    pause() {
      this._paused = true;
      this._passThrough = true;
      this._modalOpen = false;
      if (this.data.guardShow) this.setData({ guardShow: false });
    },

    /** 选图 complete / 失败后恢复拦截 */
    resume() {
      this._paused = false;
      this._passThrough = false;
      this.syncGuard(this.properties.enabled);
    },

    syncGuard(enabled) {
      if (this._paused) {
        this._passThrough = true;
        if (this.data.guardShow) this.setData({ guardShow: false });
        return;
      }
      if (enabled) {
        this._passThrough = false;
        if (!this.data.guardShow) this.setData({ guardShow: true });
      } else {
        this._passThrough = true;
        if (this.data.guardShow) this.setData({ guardShow: false });
      }
    },

    onBeforeLeave() {
      if (this._paused || this._passThrough || !this.properties.enabled) {
        // 暂停期间保持关闭，勿重新 show 容器
        if (this._paused || !this.properties.enabled) {
          if (this.data.guardShow) this.setData({ guardShow: false });
        } else {
          this._passThrough = false;
        }
        return;
      }

      // 保持拦截，弹确认框
      this.setData({ guardShow: true });
      this.openConfirm();
    },

    /** 页面顶部返回按钮等主动触发 */
    askConfirm() {
      if (!this.properties.enabled) {
        this.leaveNow();
        return;
      }
      this.openConfirm();
    },

    openConfirm() {
      if (this._modalOpen) return;
      this._modalOpen = true;
      wx.showModal({
        title: this.properties.title,
        content: this.properties.content,
        confirmText: this.properties.confirmText,
        cancelText: this.properties.cancelText,
        confirmColor: this.properties.confirmColor,
        success: (res) => {
          this._modalOpen = false;
          if (res.confirm) {
            this.leaveNow();
          } else {
            if (!this._paused) this.setData({ guardShow: true });
          }
        },
        fail: () => {
          this._modalOpen = false;
          if (!this._paused) this.setData({ guardShow: true });
        }
      });
    },

    /** 确认离开：关闭拦截并返回上一页 */
    leaveNow() {
      this._paused = false;
      this._passThrough = true;
      this.setData({ guardShow: false });
      setTimeout(() => {
        wx.navigateBack({
          fail: () => {
            this._passThrough = false;
            if (this.properties.enabled) this.setData({ guardShow: true });
          }
        });
      }, 16);
    }
  }
});
