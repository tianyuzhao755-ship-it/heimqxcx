/** 沿 match-journey.png 虚线路径的曲线流光（坐标为相对原图 725×473 的比例） */
const PATHS = [
  {
    id: "main",
    type: "quadratic",
    p0: { x: 0.267, y: 0.408 },
    p1: { x: 0.336, y: 0.379 },
    p2: { x: 0.471, y: 0.419 },
    particles: 4,
    speed: 0.00012,
    glowSize: 14,
    trailAlpha: 0.26
  },
  {
    id: "return",
    type: "quadratic",
    p0: { x: 0.377, y: 0.698 },
    p1: { x: 0.465, y: 0.928 },
    p2: { x: 0.61, y: 0.787 },
    particles: 3,
    speed: 0.0001,
    glowSize: 12,
    trailAlpha: 0.2
  }
];

const PORTALS = [
  { x: 0.271, y: 0.41, size: 48 },
  { x: 0.807, y: 0.43, size: 48 }
];

/** 虚线滚动周期（毫秒），越大越慢 */
const DASH_CYCLE_MS = 95;

/** false = 不绘制 Canvas 虚线/流光，仅显示背景 journey 图 */
const JOURNEY_CANVAS_EFFECT_ENABLED = false;

function quadPoint(p0, p1, p2, t) {
  const u = 1 - t;
  return {
    x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
    y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y
  };
}

function cloneDefaultPaths() {
  return PATHS.map((path) => ({
    ...path,
    p0: { ...path.p0 },
    p1: { ...path.p1 },
    p2: { ...path.p2 }
  }));
}

function createController() {
  let canvas = null;
  let ctx = null;
  let width = 0;
  let height = 0;
  let animId = null;
  let startTime = 0;
  let active = false;
  let cycleProgress = 0.38;
  let activePaths = cloneDefaultPaths();

  function getPaths() {
    return activePaths;
  }

  function setPaths(paths) {
    if (!Array.isArray(paths) || !paths.length) return;
    activePaths = paths.map((path) => ({
      ...path,
      p0: { ...path.p0 },
      p1: { ...path.p1 },
      p2: { ...path.p2 }
    }));
  }

  function setProgress(p) {
    cycleProgress = Math.max(0, Math.min(1, Number(p) || 0));
  }

  function drawGlow(x, y, size, alpha) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, size);
    g.addColorStop(0, `rgba(255, 236, 120, ${alpha})`);
    g.addColorStop(0.4, `rgba(255, 210, 60, ${alpha * 0.4})`);
    g.addColorStop(1, "rgba(255, 215, 0, 0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, size, 0, Math.PI * 2);
    ctx.fill();
  }

  function strokePathPartial(path, dashOffset, alpha, endT) {
    ctx.save();
    ctx.strokeStyle = `rgba(255, 220, 80, ${alpha})`;
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.setLineDash([7, 9]);
    ctx.lineDashOffset = dashOffset;
    ctx.beginPath();
    const steps = Math.max(8, Math.floor(endT * 56));
    const pStart = quadPoint(path.p0, path.p1, path.p2, 0);
    ctx.moveTo(pStart.x * width, pStart.y * height);
    for (let i = 1; i <= steps; i++) {
      const t = (i / steps) * endT;
      const pt = quadPoint(path.p0, path.p1, path.p2, t);
      ctx.lineTo(pt.x * width, pt.y * height);
    }
    ctx.stroke();
    ctx.restore();
  }

  function strokePath(path, dashOffset, alpha) {
    strokePathPartial(path, dashOffset, alpha, 1);
  }

  function renderFrame(ts) {
    if (!active || !ctx) return;
    if (!startTime) startTime = ts;
    const elapsed = ts - startTime;
    const dashOffset = -(elapsed / DASH_CYCLE_MS) % 18;
    const prog = cycleProgress;
    const speedBoost = 0.55 + prog * 0.45;

    ctx.clearRect(0, 0, width, height);
    ctx.globalCompositeOperation = "screen";

    getPaths().forEach((path) => {
      strokePath(path, dashOffset, path.trailAlpha * 0.35);
      strokePathPartial(path, dashOffset, path.trailAlpha * (0.55 + prog * 0.35), prog);

      const particleCount = path.particles + Math.floor(prog * 2);
      for (let i = 0; i < particleCount; i++) {
        const phase = i / particleCount;
        let t = (elapsed * path.speed * speedBoost + phase) % prog;
        if (t < 0) t += prog;
        if (prog <= 0.01) continue;

        const pt = quadPoint(path.p0, path.p1, path.p2, t);

        const px = pt.x * width;
        const py = pt.y * height;
        const pulse = 0.65 + 0.35 * Math.sin(elapsed * 0.004 + i * 2.1);
        const size = path.glowSize * pulse * (0.9 + prog * 0.25);
        drawGlow(px, py, size, 0.62 * pulse);
        drawGlow(px, py, size * 0.38, 0.85 * pulse);
      }

      if (prog > 0.02) {
        const headPt = quadPoint(path.p0, path.p1, path.p2, prog);
        const pulse = 0.75 + 0.25 * Math.sin(elapsed * 0.006);
        drawGlow(headPt.x * width, headPt.y * height, 20 * pulse, 0.78 * pulse);
      }
    });

    PORTALS.forEach((portal, i) => {
      const portalProg = i === 0 ? Math.min(1, prog * 2.2) : Math.max(0, (prog - 0.35) * 1.8);
      const pulse = 0.6 + 0.4 * Math.sin(elapsed * 0.002 + i * 1.4);
      drawGlow(
        portal.x * width,
        portal.y * height,
        portal.size * pulse * (0.7 + portalProg * 0.5),
        (0.12 + portalProg * 0.22) * pulse
      );
    });

    ctx.globalCompositeOperation = "source-over";
    scheduleNextFrame();
  }

  let animUseTimeout = false;

  function scheduleNextFrame() {
    if (!active || !canvas) return;
    if (typeof canvas.requestAnimationFrame === "function") {
      try {
        animUseTimeout = false;
        animId = canvas.requestAnimationFrame(renderFrame);
        return;
      } catch (e) {
        /* fall through to setTimeout */
      }
    }
    animUseTimeout = true;
    animId = setTimeout(() => renderFrame(Date.now()), 16);
  }

  function cancelScheduledFrame() {
    if (animId == null) return;
    if (animUseTimeout) {
      clearTimeout(animId);
    } else if (canvas && typeof canvas.cancelAnimationFrame === "function") {
      try {
        canvas.cancelAnimationFrame(animId);
      } catch (e) {
        clearTimeout(animId);
      }
    } else {
      clearTimeout(animId);
    }
    animId = null;
  }

  function applyCanvasLayout(canvasNode, layoutW, layoutH) {
    canvas = canvasNode;
    ctx = canvas.getContext("2d");
    if (!ctx) return false;
    const { getWindowInfo } = require("./device");
    const dpr = getWindowInfo().pixelRatio || 2;
    width = layoutW;
    height = layoutH;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    active = true;
    startTime = 0;
    scheduleNextFrame();
    return true;
  }

  function start(selector, pageCtx, opts) {
    opts = opts || {};
    return new Promise((resolve) => {
      let settled = false;
      const finish = (ok) => {
        if (settled) return;
        settled = true;
        clearTimeout(execTimeout);
        resolve(!!ok);
      };

      const execTimeout = setTimeout(() => finish(false), 3500);

      if (active) {
        cancelScheduledFrame();
        active = false;
        canvas = null;
        ctx = null;
      }

      const hint = opts.layout;
      const hasHint = hint && hint.width > 1 && hint.height > 1;
      const query = wx.createSelectorQuery().in(pageCtx);

      if (hasHint) {
        query.select(".match-journey-frame").boundingClientRect();
        query.select(selector).fields({ node: true, size: true });
        query.exec((res) => {
          const containerRect = res && res[0];
          const canvasInfo = res && res[1];
          if (!canvasInfo || !canvasInfo.node) {
            finish(false);
            return;
          }
          const layoutW =
            (containerRect && containerRect.width > 1 ? containerRect.width : hint.width) || hint.width;
          const layoutH =
            (containerRect && containerRect.height > 1 ? containerRect.height : hint.height) || hint.height;
          finish(applyCanvasLayout(canvasInfo.node, layoutW, layoutH));
        });
        return;
      }

      query.select(".match-journey-frame").boundingClientRect();
      query.select(selector).fields({ node: true, size: true });
      query.exec((res) => {
        const containerRect = res && res[0];
        const canvasInfo = res && res[1];
        if (!canvasInfo || !canvasInfo.node) {
          finish(false);
          return;
        }

        const layoutW =
          (canvasInfo.width > 1 ? canvasInfo.width : containerRect && containerRect.width) || 0;
        const layoutH =
          (canvasInfo.height > 1 ? canvasInfo.height : containerRect && containerRect.height) || 0;
        if (layoutW < 1 || layoutH < 1) {
          finish(false);
          return;
        }

        finish(applyCanvasLayout(canvasInfo.node, layoutW, layoutH));
      });
    });
  }

  function stop() {
    active = false;
    cancelScheduledFrame();
    animId = null;
    canvas = null;
    ctx = null;
  }

  return { start, stop, setProgress, setPaths, getPaths };
}

module.exports = {
  PATHS,
  JOURNEY_CANVAS_EFFECT_ENABLED,
  cloneDefaultPaths,
  createController
};
