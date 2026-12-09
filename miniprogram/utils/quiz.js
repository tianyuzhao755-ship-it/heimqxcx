/** 将后台测评结果映射为小程序结果页展示字段 */
function toArray(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  if (typeof value === "object") return Object.values(value);
  return [];
}

function isAssessmentCompleted(assessment) {
  if (!assessment || typeof assessment !== "object") return false;
  if (assessment.completedAt || assessment.answeredAt) return true;
  if (assessment.meiqiuType && (assessment.meiqiuType.name || assessment.meiqiuType.code)) return true;
  const client = assessment.clientView || {};
  if (client.completedAt || (client.meiqiuType && client.meiqiuType.name)) return true;
  return false;
}

function mapAssessmentResult(assessment) {
  if (!assessment) {
    return {
      title: "同频煤球",
      code: "",
      emoji: "🖤",
      traits: "",
      description: "",
      matchHint: "",
      tagline: "",
      completedAt: "",
      highlights: [],
      meiqiuFortune: null
    };
  }

  const a = assessment.analysis || {};
  const report = assessment.report || {};
  const synthesis = report.profileSynthesis || a.profileSynthesis || {};
  const meiqiuType = assessment.meiqiuType || synthesis.meiqiuType || {};
  const highlights = toArray(report.highlights || a.highlights)
    .map((h) => (typeof h === "string" ? h : h.label))
    .filter(Boolean);
  const axisTraits = toArray(meiqiuType.axes)
    .map((x) => (x && (x.label || x.letter)) || "")
    .filter(Boolean);

  let traits = "";
  if (highlights.length) {
    traits = highlights.slice(0, 3).join(" · ");
  } else if (axisTraits.length) {
    traits = axisTraits.slice(0, 4).join(" · ");
  }

  const code = meiqiuType.code || "";
  if (traits && code && traits.replace(/\s/g, "") === code.replace(/\s/g, "")) {
    traits = "";
  }

  const description =
    meiqiuType.essence ||
    synthesis.seenYou ||
    report.personalityBrief ||
    a.summary ||
    meiqiuType.tagline ||
    "";

  const matchHint =
    meiqiuType.pairHint ||
    synthesis.meiqiuInsight ||
    a.matchAdvice ||
    (report.compatibilityHints && report.compatibilityHints[0]) ||
    "";

  return {
    title: meiqiuType.name || "同频煤球",
    code: meiqiuType.code || "",
    emoji: meiqiuType.emoji || "🖤",
    traits,
    description,
    matchHint,
    tagline: meiqiuType.tagline || meiqiuType.motto || "",
    completedAt: assessment.completedAt || "",
    highlights: report.highlights || a.highlights || [],
    meiqiuFortune: synthesis.meiqiuFortune || null
  };
}

module.exports = {
  isAssessmentCompleted,
  mapAssessmentResult
};
