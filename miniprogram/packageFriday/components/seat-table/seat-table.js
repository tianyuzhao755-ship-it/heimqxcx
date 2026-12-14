/**
 * 单桌：左座位 · 桌子 · 右座位
 * seat: buildSeatPicker 产出的座位模型（含 leftSeated / rightSeated / occupiedByMe / mySide）
 * mySide: 我实际落座的一侧（left / right），该侧一律显示为绿色
 *
 * 座位两边都可以坐：谁先坐哪边都行，不按性别固定左右。
 * 座位配色：本人绿色、女性粉色、男性蓝色、性别未知的中性色、空闲浅灰。
 */
Component({
  options: { addGlobalClass: true },
  properties: {
    seat: { type: Object, value: {} },
    mySide: { type: String, value: "" },
    focused: { type: Boolean, value: false }
  },
  data: {
    leftState: "empty",
    rightState: "empty"
  },
  observers: {
    "seat, mySide": function () {
      this.computeStates();
    }
  },
  lifetimes: {
    attached() {
      this.computeStates();
    }
  },
  methods: {
    /** 某一侧的显示状态：本人绿色 > 女性粉色 > 男性蓝色 > 性别未知中性。 */
    sideState(seated, mine, gender) {
      if (!seated) return "empty";
      if (mine) return "mine";
      if (gender === "女") return "female";
      if (gender === "男") return "male";
      return "taken";
    },
    computeStates() {
      const seat = this.data.seat || {};
      const mine = !!seat.occupiedByMe;
      // 以服务端返回的我所在侧为准，其次用页面记住的侧别
      const mySide = seat.mySide || this.data.mySide;
      this.setData({
        leftState: this.sideState(
          !!seat.leftSeated,
          mine && mySide === "left",
          seat.leftGender
        ),
        rightState: this.sideState(
          !!seat.rightSeated,
          mine && mySide === "right",
          seat.rightGender
        )
      });
    },
    onSideSelect(e) {
      const kind = e.currentTarget.dataset.kind;
      this.triggerEvent("seatselect", {
        seatNo: this.data.seat.seatNo,
        kind
      });
    },
    onTableSelect() {
      this.triggerEvent("tableselect", { seatNo: this.data.seat.seatNo });
    }
  }
});
