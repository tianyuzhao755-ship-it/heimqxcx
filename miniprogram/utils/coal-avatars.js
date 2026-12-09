const theme = require("./theme");

/**
 * 煤球头像与主题色一一对应（按图片主色匹配）
 * 0 黑煤球 → 黄主题暖褐 / 黑主题柔荧青柠（柔和荧光，不刺眼）
 * 1 橙色煤球 → 蜜桃汽水
 * 2 蓝色煤球 → 雾青星海（柔和，不刺眼）
 * 3 紫色煤球 → 薰衣草
 * 4 黄色煤球 → 琥珀暖焰
 * 5 红色煤球 → 赤诚烬火
 * 6 绿色煤球 → 青柠新芽
 * 7 粉色煤球 → 玫瑰余温
 */
const COAL_BALLS = [
  {
    image: "/assets/coal-avatar-00.jpg",
    color: "#8B5E3C",
    label: "暖褐煤光",
    burnId: "brown",
    anim: "flicker"
  },
  {
    image: "/assets/coal-avatar-01.jpg",
    color: "#FF7E67",
    label: "蜜桃汽水",
    burnId: "coral",
    anim: "flicker"
  },
  {
    image: "/assets/coal-avatar-02.jpg",
    color: "#5CB8AE",
    label: "雾青星海",
    burnId: "cyan",
    anim: "pulse"
  },
  {
    image: "/assets/coal-avatar-03.jpg",
    color: "#C77DFF",
    label: "薰衣草迷雾",
    burnId: "violet",
    anim: "smolder"
  },
  {
    image: "/assets/coal-avatar-04.jpg",
    color: "#FF9F43",
    label: "琥珀暖焰",
    burnId: "amber",
    anim: "flicker"
  },
  {
    image: "/assets/coal-avatar-05.jpg",
    color: "#F43F5E",
    label: "赤诚烬火",
    burnId: "crimson",
    anim: "flicker"
  },
  {
    image: "/assets/coal-avatar-06.jpg",
    color: "#7DD3A0",
    label: "青柠新芽",
    burnId: "mint",
    anim: "flicker"
  },
  {
    image: "/assets/coal-avatar-07.jpg",
    color: "#FF6B9D",
    label: "玫瑰余温",
    burnId: "rose",
    anim: "smolder"
  }
];

const BLACK_COAL_ACCENTS = [
  "#141414",
  "#000000",
  "#111111",
  "#1C1914",
  "#5C1818",
  "#D9FF00",
  "#C9BE14",
  "#8B5E3C",
  "#A67C52",
  "#6B4423",
  "#C4A574",
  "#B8956C",
  "#E8B86D",
  "#B8D84A",
  "#C2DB58",
  "#FF9A6A"
];

/** 黑煤球在当前皮肤下的唯一强调色：黄=暖褐 / 黑=柔荧青柠 */
function resolveBlackCoalAccent(skin) {
  const s = skin || theme.getUiTheme();
  return s === "dark" ? "#B8D84A" : "#8B5E3C";
}

function isBlackCoalAccent(color) {
  const accent = theme.normalizeColor(color);
  return BLACK_COAL_ACCENTS.indexOf(accent) >= 0;
}

function getBurnMeta(color) {
  const accent = theme.normalizeColor(color);
  const ball = COAL_BALLS.find((item) => theme.normalizeColor(item.color) === accent);
  if (ball) {
    return { id: ball.burnId, anim: ball.anim };
  }
  if (isBlackCoalAccent(accent)) {
    // 柔荧 / 旧荧光绿走 lime；暖褐 / 古铜走褐色
    if (
      accent === "#D9FF00" ||
      accent === "#B8D84A" ||
      accent === "#C2DB58" ||
      accent === "#C9BE14"
    ) {
      return { id: "lime", anim: "flicker" };
    }
    return { id: "brown", anim: "flicker" };
  }
  return { id: "brown", anim: "flicker" };
}

function frameBurnStyle(color) {
  const accent = theme.normalizeColor(color);
  return [
    `--burn-accent:${accent}`,
    `--burn-hot:${theme.hexToRgba(accent, 0.88)}`,
    `--burn-glow:${theme.hexToRgba(accent, 0.62)}`,
    `--burn-soft:${theme.hexToRgba(accent, 0.32)}`,
    `--burn-core:${theme.hexToRgba(accent, 0.72)}`
  ].join(";");
}

function getCoalBallPresets() {
  const skin = theme.getUiTheme();
  return COAL_BALLS.map((item, index) => {
    // 黑煤球强调色：黄主题暖褐 / 黑主题柔荧青柠（唯一对应，切皮肤与轮盘选中一致）
    let color = item.color;
    let label = item.label;
    if (index === 0) {
      color = resolveBlackCoalAccent(skin);
      label = skin === "dark" ? "柔荧青柠" : "暖褐煤光";
    }
    return {
      color,
      label,
      image: item.image,
      burnId: item.burnId,
      burnAnim: item.anim
    };
  });
}

function presetCount() {
  return COAL_BALLS.length;
}

function presetByColor(color) {
  const accent = theme.normalizeColor(color);
  if (isBlackCoalAccent(accent)) {
    return COAL_BALLS[0];
  }
  // 旧极光青 → 雾青
  if (accent === "#00F5D4") {
    return COAL_BALLS[2];
  }
  return (
    COAL_BALLS.find((item) => theme.normalizeColor(item.color) === accent) ||
    COAL_BALLS[0]
  );
}

function avatarFrameStyle(color) {
  const accent = theme.normalizeColor(color);
  return `inset 0 0 0 3rpx ${theme.hexToRgba(accent, 0.42)}`;
}

module.exports = {
  COAL_BALLS,
  BLACK_COAL_ACCENTS,
  resolveBlackCoalAccent,
  isBlackCoalAccent,
  getCoalBallPresets,
  getBurnMeta,
  frameBurnStyle,
  avatarFrameStyle,
  presetCount,
  presetByColor
};
