const config = require("./config");
const tuesdayMatch = require("./tuesday-match");

const ORBIT_STATES = {
  result: {
    key: "result",
    title: "匹配成功!",
    sub: "请在24小时内回应",
    headerTitle: "",
    headerTime: "",
    headerDesc: "",
    statusText: "",
    showProgress: false,
    showCountdown: false,
    showHearts: false,
    dualBall: true,
    orbitShrink: false,
    orbitRotate: false,
    centerScale: 1,
    miniCount: 0,
    stars: false,
    primaryBtn: "去认识一下",
    primaryAction: "accept",
    secondaryBtn: "先不见啦",
    secondaryAction: "reject",
    waitingBtn: false,
    autoSwitch: false,
    enrollBtn: false
  },
  enroll: {
    key: "enroll",
    title: "周二匹配",
    sub: "每周三 9:00 – 下周一 22:00 报名",
    headerTitle: "周二匹配",
    headerTime: "每周三 9:00 – 下周一 22:00",
    headerDesc: "报名参与本期匹配，周二 9:00 公布结果",
    statusText: "正在聚集同频的连接…",
    showProgress: true,
    showCountdown: false,
    showHearts: false,
    dualBall: false,
    orbitShrink: false,
    orbitRotate: true,
    centerScale: 1,
    miniCount: 0,
    stars: true,
    primaryBtn: "立即报名",
    primaryAction: "enroll",
    secondaryBtn: "",
    secondaryAction: "",
    waitingBtn: false,
    autoSwitch: true,
    enrollBtn: true
  },
  compute: {
    key: "compute",
    title: "周二匹配",
    sub: "系统计算中 · 周二 9:00 公布",
    headerTitle: "周二匹配",
    headerTime: "每周一 22:00 – 周二 9:00",
    headerDesc: "系统正在为你计算匹配，请耐心等待",
    statusText: "正在为你寻找同频的人…",
    showProgress: true,
    showCountdown: false,
    showHearts: false,
    dualBall: false,
    orbitShrink: false,
    orbitRotate: true,
    centerScale: 1.06,
    miniCount: 0,
    stars: true,
    primaryBtn: "",
    primaryAction: "",
    secondaryBtn: "",
    secondaryAction: "",
    waitingBtn: true,
    autoSwitch: true,
    enrollBtn: false
  }
};

/** 三层椭圆轨道 + 行星节点（参考设计稿原子轨道） */
const ATOM_RINGS = [
  {
    id: "outer",
    tilt: 0,
    rx: 230,
    ry: 108,
    dashed: true,
    duration: 26,
    reverse: false,
    planets: [
      { size: "md", phase: 20 },
      { size: "sm", phase: 155 },
      { size: "sm", phase: 290 }
    ]
  },
  {
    id: "mid",
    tilt: 62,
    rx: 210,
    ry: 96,
    dashed: false,
    duration: 17,
    reverse: true,
    planets: [
      { size: "lg", phase: 310 },
      { size: "sm", phase: 85 }
    ]
  },
  {
    id: "inner",
    tilt: -58,
    rx: 188,
    ry: 88,
    dashed: false,
    duration: 21,
    reverse: false,
    planets: [
      { size: "sm", phase: 45 },
      { size: "md", phase: 220 }
    ]
  }
];

function buildAtomRings() {
  return ATOM_RINGS.map((ring) => {
    const ryRatio = ring.ry / ring.rx;
    return {
      ...ring,
      ryRatio: ryRatio.toFixed(3),
      inverseRyRatio: (1 / ryRatio).toFixed(3),
      ratioClass: `ratio-${ring.id}`,
      offset: -ring.rx,
      spinClass: ring.reverse ? "spin-rev" : "spin-fwd",
      lineClass: ring.dashed ? "dashed" : "solid",
      planets: ring.planets.map((p, i) => ({
        ...p,
        key: `${ring.id}-p${i}`
      }))
    };
  });
}

function buildMiniBalls(count, options = {}) {
  const n = Math.max(0, Math.min(12, count || 0));
  const step = n > 0 ? 360 / n : 0;
  const cloud = options.cloud !== false;
  const list = [];
  for (let i = 0; i < n; i++) {
    list.push({
      key: `orb-${i}`,
      index: i,
      angle: Math.round(step * i + (i % 2 ? 8 : 0)),
      delay: `${(i * 0.35).toFixed(2)}s`,
      size: i % 3 === 0 ? "md" : "sm",
      shape: ["blob-a", "blob-b", "blob-c", "blob-d", "blob-e", "blob-f"][i % 6],
      cloud: cloud
    });
  }
  return list;
}

function buildHearts() {
  return [0, 1, 2, 3, 4].map((i) => ({
    key: `heart-${i}`,
    left: 18 + i * 14,
    delay: `${(i * 0.7).toFixed(1)}s`
  }));
}

function resolveOrbitKey(data, pageState) {
  if (!data || !pageState) return "enroll";
  if (pageState.view === "blocked") return "enroll";
  if (pageState.view === "matched") {
    const step = pageState.feedback && pageState.feedback.step;
    if (step === "consent") return "result";
    if (step === "pairing" || step === "waiting_arrival" || step === "meeting" || step === "date" || step === "done") {
      return "enroll";
    }
    if (data.status === "matched" || resolveDisplayPhase(data) === "results") return "result";
  }
  if (config.TUESDAY_MATCH_TEST_MODE) {
    if (tuesdayMatch.resolveDisplayPhase(data) === "compute") return "compute";
    return "enroll";
  }
  const uiPhase = tuesdayMatch.resolveDisplayPhase(data);
  const enrollViews =
    pageState.view === "form" ||
    pageState.view === "waiting" ||
    pageState.view === "missed" ||
    pageState.view === "unmatched";
  if (uiPhase === "compute" && enrollViews) return "compute";
  if (uiPhase === "results" && enrollViews) return "enroll";
  if (pageState.view === "waiting" && uiPhase === "compute") return "compute";
  return "enroll";
}

function buildOrbitPatch(orbitKey, options = {}) {
  const cfg = ORBIT_STATES[orbitKey] || ORBIT_STATES.enroll;
  const autoEnroll = !!options.autoEnroll;
  const enrolled = !!options.enrolled;
  const phase = options.phase || "";
  const headerCopy = options.headerCopy || null;

  let sub = cfg.sub;
  let statusText = cfg.statusText;
  let headerTime = cfg.headerTime;
  let headerDesc = cfg.headerDesc;
  let primaryBtn = cfg.primaryBtn;
  let primaryAction = cfg.primaryAction;
  let enrollBtn = cfg.enrollBtn;
  let showProgress = cfg.showProgress;

  if (headerCopy) {
    if (headerCopy.headerTime) headerTime = headerCopy.headerTime;
    if (headerCopy.headerDesc) headerDesc = headerCopy.headerDesc;
    if (headerCopy.statusText != null) statusText = headerCopy.statusText;
  }

  if (orbitKey === "enroll" && phase === "results") {
    sub = "周二到周三 · 看看谁和你同频";
    headerTime = "周二 9:00 – 周三 9:00";
    headerDesc = "24 小时内回应 · 超时未处理会暂停匹配";
    statusText = enrolled ? "你的盲盒就快开启啦" : "同频的故事正在揭晓";
    showProgress = true;
  }

  if (options.view === "missed" || options.view === "unmatched") {
    headerDesc = headerCopy?.headerDesc || headerDesc;
    showProgress = true;
    primaryBtn = "";
    primaryAction = "";
    enrollBtn = false;
  }

  if (options.view === "waiting") {
    if (headerCopy?.headerDesc) headerDesc = headerCopy.headerDesc;
    if (headerCopy?.statusText) statusText = headerCopy.statusText;
    showProgress = phase === "compute" || phase === "results" || phase === "enroll";
  }

  if (orbitKey === "compute" || (orbitKey === "enroll" && phase === "compute")) {
    headerTime = headerCopy?.headerTime || "周一 22:00 – 周二 9:00";
    headerDesc = headerCopy?.headerDesc || "夜深了煤球还在帮你对对碰";
    statusText = enrolled ? "你在这轮名单里" : "煤球崽悄悄对对碰";
    showProgress = true;
  }

  if (orbitKey === "enroll" && enrolled) {
    primaryBtn = "";
    primaryAction = "";
    enrollBtn = false;
  }

  return {
    orbitKey: cfg.key,
    orbitTitle: cfg.title,
    orbitSub: sub,
    orbitHeaderTitle: cfg.headerTitle,
    orbitHeaderTime: headerTime,
    orbitHeaderDesc: headerDesc,
    orbitStatusText: statusText,
    orbitShowProgress: showProgress,
    orbitDualBall: cfg.dualBall,
    orbitShrink: cfg.orbitShrink,
    orbitRotate: cfg.orbitRotate,
    orbitCenterScale: cfg.centerScale,
    orbitShowCountdown: cfg.showCountdown,
    orbitShowHearts: cfg.showHearts,
    orbitShowStars: cfg.stars,
    orbitShowAuto: cfg.autoSwitch,
    orbitShowEnroll: enrollBtn,
    orbitWaiting: cfg.waitingBtn,
    orbitPrimaryBtn: primaryBtn,
    orbitPrimaryAction: primaryAction,
    orbitSecondaryBtn: cfg.secondaryBtn,
    orbitSecondaryAction: cfg.secondaryAction,
    orbitMiniCloud: false,
    orbitMiniBalls: buildMiniBalls(cfg.miniCount, { cloud: false }),
    orbitHearts: buildHearts(),
    orbitEnrollPulse: !!options.enrolling,
    orbitAutoGlow: autoEnroll && (orbitKey === "compute" || orbitKey === "enroll"),
    atomRings: buildAtomRings(),
    useAtomStage: orbitKey === "enroll" || orbitKey === "compute"
  };
}

module.exports = {
  ORBIT_STATES,
  ATOM_RINGS,
  buildAtomRings,
  buildMiniBalls,
  buildHearts,
  resolveOrbitKey,
  buildOrbitPatch
};
