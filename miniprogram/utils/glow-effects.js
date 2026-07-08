const STORAGE_KEY = "glowEffect";

/** 煤球外圈特效（长按切换，与等级无关） */
const GLOW_EFFECTS = [
  { id: "fluff", label: "毛茸围脖", desc: "蓬松细毛绕圈飘动，软乎乎" },
  { id: "spark", label: "蹦火星子", desc: "边缘随机蹦跳的小火星" },
  { id: "roll", label: "滚滚轨道", desc: "三颗迷你煤球沿轨滚圈" },
  { id: "cozy", label: "暖烘肚皮", desc: "暖光呼吸波纹，像揣手手" }
];

const LEGACY_IDS = {
  tight: "fluff",
  dual: "roll",
  arc: "spark",
  pulse: "cozy",
  "flame-soft": "cozy",
  "flame-flow": "roll",
  "flame-candle": "cozy",
  "flame-wild": "spark",
  radiance: "cozy",
  prism: "cozy",
  ember: "spark"
};

const DEFAULT_ID = "fluff";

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
