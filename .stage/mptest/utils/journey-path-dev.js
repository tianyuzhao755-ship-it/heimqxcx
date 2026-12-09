const STORAGE_KEY = "coal_journey_path_draft";
const POINT_IDS = ["p0", "p1", "p2"];

function clonePaths(paths) {
  return (paths || []).map((path) => ({
    ...path,
    p0: { ...path.p0 },
    p1: { ...path.p1 },
    p2: { ...path.p2 }
  }));
}

function clamp01(value) {
  return Math.max(0, Math.min(1, Number(value) || 0));
}

function round3(value) {
  return Math.round(clamp01(value) * 1000) / 1000;
}

function buildHandles(paths) {
  const handles = [];
  (paths || []).forEach((path) => {
    POINT_IDS.forEach((pointId) => {
      const pt = path[pointId];
      if (!pt) return;
      handles.push({
        key: `${path.id}-${pointId}`,
        pathId: path.id,
        pointId,
        label: `${path.id}.${pointId}`,
        x: pt.x,
        y: pt.y,
        leftPct: pt.x * 100,
        topPct: pt.y * 100
      });
    });
  });
  return handles;
}

function updatePathPoint(paths, pathId, pointId, x, y) {
  const next = clonePaths(paths);
  const path = next.find((row) => row.id === pathId);
  if (!path || !path[pointId]) return next;
  path[pointId] = { x: round3(x), y: round3(y) };
  return next;
}

function formatPathsExport(paths) {
  const lines = (paths || []).map((path) => {
    return `  {
    id: "${path.id}",
    type: "quadratic",
    p0: { x: ${path.p0.x}, y: ${path.p0.y} },
    p1: { x: ${path.p1.x}, y: ${path.p1.y} },
    p2: { x: ${path.p2.x}, y: ${path.p2.y} },
    particles: ${path.particles},
    speed: ${path.speed},
    glowSize: ${path.glowSize},
    trailAlpha: ${path.trailAlpha}
  }`;
  });
  return `const PATHS = [\n${lines.join(",\n")}\n];`;
}

function loadDraft(defaultPaths) {
  if (typeof wx === "undefined") return clonePaths(defaultPaths);
  try {
    const raw = wx.getStorageSync(STORAGE_KEY);
    if (Array.isArray(raw) && raw.length) return clonePaths(raw);
  } catch (e) {}
  return clonePaths(defaultPaths);
}

function saveDraft(paths) {
  if (typeof wx === "undefined") return;
  try {
    wx.setStorageSync(STORAGE_KEY, clonePaths(paths));
  } catch (e) {}
}

function resetDraft() {
  if (typeof wx === "undefined") return;
  try {
    wx.removeStorageSync(STORAGE_KEY);
  } catch (e) {}
}

module.exports = {
  STORAGE_KEY,
  clonePaths,
  buildHandles,
  updatePathPoint,
  formatPathsExport,
  loadDraft,
  saveDraft,
  resetDraft
};
