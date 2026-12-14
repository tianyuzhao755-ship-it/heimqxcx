/**
 * 座位图标（独立 UI 元素）
 * kind: "left" | "right" | "table"
 * state: "empty" | "selected" | "mine" | "male" | "female" | "taken"
 *
 * 座位颜色：女性粉色、男性蓝色、本人绿色、空位中性灰。
 * 已落座的三种状态各有一份同形状的 SVG，只换描边颜色，保证整个座位图标都变色。
 */
const BASE = {
  left: "/packageFriday/assets/icon-seat-left.svg",
  right: "/packageFriday/assets/icon-seat-right.svg",
  table: "/packageFriday/assets/icon-seat-table.svg"
};

const COLORED = {
  left: {
    male: "/packageFriday/assets/icon-seat-left-male.svg",
    female: "/packageFriday/assets/icon-seat-left-female.svg",
    mine: "/packageFriday/assets/icon-seat-left-mine.svg"
  },
  right: {
    male: "/packageFriday/assets/icon-seat-right-male.svg",
    female: "/packageFriday/assets/icon-seat-right-female.svg",
    mine: "/packageFriday/assets/icon-seat-right-mine.svg"
  }
};

function resolveSrc(kind, state) {
  const colored = COLORED[kind];
  if (colored && colored[state]) return colored[state];
  return BASE[kind] || BASE.left;
}

Component({
  options: { addGlobalClass: true },
  properties: {
    kind: { type: String, value: "left" },
    state: { type: String, value: "empty" },
    label: { type: String, value: "" },
    seatNo: { type: Number, value: 0 }
  },
  data: {
    src: BASE.left
  },
  observers: {
    "kind, state": function (kind, state) {
      this.setData({ src: resolveSrc(kind, state) });
    }
  },
  lifetimes: {
    attached() {
      this.setData({ src: resolveSrc(this.data.kind, this.data.state) });
    }
  },
  methods: {
    onTap() {
      this.triggerEvent("select", { seatNo: this.data.seatNo, kind: this.data.kind });
    }
  }
});
