/**
 * 嘿煤球小程序周二匹配 API 兼容层（只改后端响应，不改小程序 UI）
 *
 * 适配 miniprogram/utils/tuesday-match.js 与 pages/matching 现有字段约定。
 */

function resolveMemberCustomColor(member) {
  const profile = member?.profile || {};
  const values = member?.values || {};
  const meta = member?.meta || {};
  return String(
    profile.customColor
    || profile.themeColor
    || values.customColor
    || meta.themeColor
    || '',
  ).trim().toUpperCase();
}

function splitHighlightsToFitPoints(highlights) {
  const text = String(highlights || '').trim();
  if (!text) return [];
  const body = text.replace(/^[^：:]*[：:]/, '').trim();
  const parts = body
    .split(/\s*[·,，、|]\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length) return parts.slice(0, 6);
  if (body.length <= 80) return [body];
  return [];
}

function mapAiLayerToRevealFields(result) {
  if (!result?.reveal) return result;
  const ai = result.ai_consumer_layer;
  if (!ai || typeof ai !== 'object') return result;

  const reveal = { ...result.reveal };
  const match = result.match ? { ...result.match } : null;

  if (!Array.isArray(reveal.fitPoints) || !reveal.fitPoints.length) {
    const fromAi = Array.isArray(ai.key_match_points)
      ? ai.key_match_points.map(String).filter(Boolean).slice(0, 6)
      : [];
    reveal.fitPoints = fromAi.length ? fromAi : splitHighlightsToFitPoints(reveal.highlights);
  }

  if (!reveal.recommendReason && ai.match_reason_summary) {
    reveal.recommendReason = String(ai.match_reason_summary).trim();
  }

  const next = { ...result, reveal };
  if (match) {
    if (!match.customColor && reveal.partnerCustomColor) {
      match.customColor = reveal.partnerCustomColor;
    }
    if (!Array.isArray(match.fitPoints) || !match.fitPoints.length) {
      match.fitPoints = reveal.fitPoints;
    }
    next.match = match;
  }
  return next;
}

/**
 * 统一 enrich GET/POST 周二匹配会员侧响应
 */
function enrichTuesdayApiResponse(result) {
  if (!result || typeof result !== 'object' || result.error) return result;
  let next = mapAiLayerToRevealFields(result);
  const match = next.match ? { ...next.match } : null;
  const reveal = next.reveal ? { ...next.reveal } : null;
  if (match) {
    // 个人合拍理由优先于 AI 解读层的双人亮点
    if (Array.isArray(match.aiFitReasons) && match.aiFitReasons.length) {
      match.reasons = match.aiFitReasons;
      match.recommendReason = match.aiFitReasons.join('\n');
      if (reveal) {
        reveal.reasons = match.aiFitReasons;
        reveal.recommendReason = match.recommendReason;
        reveal.fitPoints = match.aiFitReasons.slice(0, 6);
      }
      match.fitPoints = match.aiFitReasons.slice(0, 6);
    }
    if (!match.meetNo && match.pairRank != null) {
      match.meetNo = `#${String(match.pairRank).padStart(2, '0')}`;
    }
    if (reveal && !reveal.meetNo && match.meetNo) {
      reveal.meetNo = match.meetNo;
    }
    next = { ...next, match, reveal: reveal || next.reveal };
  }
  return next;
}

/**
 * 小程序无完善微题 UI：未提交 microAnswers 时一律跳过不确定性微题门禁。
 * 仅当显式带了 microAnswers 时才走补题校验。
 */
function buildEnrollOptionsFromBody(body = {}) {
  const hasMicroAnswers = body.microAnswers != null
    && (Array.isArray(body.microAnswers) ? body.microAnswers.length > 0 : true);

  // 有答案 → 不跳过；无答案 → 跳过（忽略客户端 skipMicroQuestions:false，避免误挡报名）
  const skipMicroQuestions = !hasMicroAnswers;

  return {
    autoEnroll: body.autoEnroll,
    weeklyMood: body.weeklyMood,
    microAnswers: body.microAnswers,
    skipMicroQuestions,
  };
}

module.exports = {
  resolveMemberCustomColor,
  enrichTuesdayApiResponse,
  buildEnrollOptionsFromBody,
  splitHighlightsToFitPoints,
};
