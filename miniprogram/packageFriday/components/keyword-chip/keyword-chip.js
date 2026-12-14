/**
 * 桌面社交关键词胶囊
 * 点击选中，再次点击取消；选中后展开对应话题内容。
 */
Component({
  options: { addGlobalClass: true },
  properties: {
    word: { type: String, value: "" },
    topic: { type: String, value: "" },
    active: { type: Boolean, value: false },
    index: { type: Number, value: 0 }
  },
  methods: {
    onTap() {
      this.triggerEvent("toggle", { word: this.data.word, index: this.data.index });
    }
  }
});
