const STORAGE_KEY = "glowEffect";

const GLOW_EFFECTS = [
  { id: "tight", label: "贴焰", desc: "霓虹贴边燃烧" },
  { id: "dual", label: "星轨", desc: "三环反向旋转 + 扫描" },
  { id: "arc", label: "电弧", desc: "闪电弧段环绕跳跃" },
  { id: "pulse", label: "心跳", desc: "双重脉冲向外扩散" },
  { id: "flame-soft", label: "绒焰", desc: "柔软粒子缓缓升腾" },
  { id: "flame-flow", label: "流火", desc: "火焰粒子沿环轻柔流转" },
  { id: "flame-candle", label: "烛火", desc: "贴近边缘的细腻烛焰" },
  { id: "flame-wild", label: "野火", desc: "蓬松跃动的野性火粒" }
];

const LEGACY_IDS = {
  radiance: "flame-soft",
  prism: "flame-soft",
  ember: "flame-soft",
  spark: "arc"
};

const DEFAULT_ID = "tight";

function normalizeEffectId(id) {
  if (id && GLOW_EFFECTS.some((item) => item.id === id)) {
    return id;
  }
  if (id && LEGACY_IDS[id]) {
    return LEGACY_IDS[id];
  }
  return DEFAULT_ID;
}

function getGlowEffectId() {
  try {
    const saved = wx.getStorageSync(STORAGE_KEY);
    return normalizeEffectId(saved);
  } catch (e) {}
  return DEFAULT_ID;
}

function setGlowEffectId(id) {
  const nextId = normalizeEffectId(id);
  try {
    wx.setStorageSync(STORAGE_KEY, nextId);
  } catch (e) {}
  return nextId;
}

function buildGlowEffectList(selectedId) {
  const active = normalizeEffectId(selectedId || getGlowEffectId());
  return GLOW_EFFECTS.map((item) => ({
    ...item,
    selected: item.id === active
  }));
}

function glowEffectClass(id) {
  const effectId = normalizeEffectId(id || getGlowEffectId());
  return `glow-${effectId}`;
}

module.exports = {
  GLOW_EFFECTS,
  DEFAULT_ID,
  getGlowEffectId,
  setGlowEffectId,
  buildGlowEffectList,
  glowEffectClass
};
