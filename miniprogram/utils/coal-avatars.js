const theme = require("./theme");

/**
 * 煤球头像与主题色一一对应（按图片主色匹配）
 * 0 黑煤球+黄圈 → 荧光黄
 * 1 橙色煤球 → 蜜桃汽水
 * 2 蓝色煤球 → 极光青
 * 3 紫色煤球 → 薰衣草
 * 4 黄色煤球 → 琥珀暖焰
 * 5 红色煤球 → 赤诚烬火
 * 6 绿色煤球 → 荧光极客绿
 * 7 粉色煤球 → 玫瑰余温
 */
const COAL_BALLS = [
  {
    image: "/assets/coal-avatar-00.jpg",
    color: "#D9FF00",
    label: "荧光极客",
    burnId: "lime",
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
    color: "#00F5D4",
    label: "极光星海",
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
    color: "#A3E635",
    label: "草绿煤球",
    burnId: "lime",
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

function getBurnMeta(color) {
  const accent = theme.normalizeColor(color);
  const ball = COAL_BALLS.find((item) => theme.normalizeColor(item.color) === accent);
  if (ball) {
    return { id: ball.burnId, anim: ball.anim };
  }
  return { id: "lime", anim: "flicker" };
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
  return COAL_BALLS.map((item) => ({
    color: item.color,
    label: item.label,
    image: item.image,
    burnId: item.burnId,
    burnAnim: item.anim
  }));
}

function presetCount() {
  return COAL_BALLS.length;
}

function presetByColor(color) {
  const accent = theme.normalizeColor(color);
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
  getCoalBallPresets,
  getBurnMeta,
  frameBurnStyle,
  avatarFrameStyle,
  presetCount,
  presetByColor
};
