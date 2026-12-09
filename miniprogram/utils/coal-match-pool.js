/**
 * 煤球小屋 — 匹配体感意图 + 将接口脱敏数据组装成 AI 可读块
 */

const MATCH_POOL_INTENT_RE =
  /(有多少|多少个|几个|数量|合适|适合我|匹配|合拍|符合我|按我的|择偶|条件|对象|遇见).{0,28}(女|男|人|对象|会员|候选|朋友)?|(库里|库内|会员里|平台上|这里).{0,12}(有没有|有多少|合适|适合)|有没有合适|能匹配到|适合我的|渴望遇见|能不能遇到/;

function looksLikeMatchPoolQuestion(text) {
  const t = String(text || "").trim();
  if (!t || t.length < 2) return false;
  return MATCH_POOL_INTENT_RE.test(t);
}

/** 接口失败时的安全兜底：禁止编造人数 */
function buildSafeEmptyPrompt() {
  return (
    "【遇见体感参考·数据暂未就绪】\n" +
    "本轮不要报任何具体人数，不要编造「最少约有多少」。\n" +
    "温柔共鸣用户想遇见合拍的人；肯定这里值得慢慢找；引导再聊一点择偶偏好。\n" +
    "禁止：地域词、库内/后台/数据库、点名、承诺必能配对。"
  );
}

/**
 * 校验小程序拿到的脱敏包是否完整，并得到应注入的 promptBlock
 * @returns {{ ok: boolean, promptBlock: string, publicSpeak: object|null, reason: string }}
 */
function resolveMatchPoolForAi(res) {
  if (!res || !res.ok) {
    return {
      ok: false,
      promptBlock: buildSafeEmptyPrompt(),
      publicSpeak: null,
      reason: (res && res.error) || "NOT_OK"
    };
  }
  const promptBlock = String(res.promptBlock || "").trim();
  const speak = res.publicSpeak || {};
  const atLeast = Number(speak.atLeast);
  const closer = Number(speak.closer);
  const hasSpeak = Number.isFinite(atLeast);
  if (!promptBlock) {
    // 无 prompt 时用 speechHints / publicSpeak 本地拼一段，保证 AI 仍能读到数字
    if (hasSpeak && atLeast > 0) {
      const label = res.targetLabel || "人";
      const rebuilt =
        "【遇见体感参考·本地补全】\n" +
        "对外说法：按你现在的条件，类似平台里最少大约有 " +
        atLeast +
        " 位更适合你的" +
        label +
        (Number.isFinite(closer) && closer > 0 ? "；更对得上大约 " + closer + " 位。" : "。") +
        "\n要有「这里有人值得遇见」的期待感；禁止地域/库内/点名/承诺必成。";
      return { ok: true, promptBlock: rebuilt, publicSpeak: speak, reason: "REBUILT" };
    }
    return {
      ok: false,
      promptBlock: buildSafeEmptyPrompt(),
      publicSpeak: null,
      reason: "MISSING_PROMPT"
    };
  }
  // 再追加一行数字核对，防止模型漏读长 prompt
  let reinforce = "";
  if (hasSpeak) {
    reinforce =
      "\n【数字核对·必读】最少约=" +
      atLeast +
      (Number.isFinite(closer) ? "；更对得上约=" + closer : "") +
      "。回答必须体现该最少约数（为0则不报数）。";
  }
  return {
    ok: true,
    promptBlock: promptBlock + reinforce,
    publicSpeak: speak,
    reason: "OK"
  };
}

module.exports = {
  looksLikeMatchPoolQuestion,
  buildSafeEmptyPrompt,
  resolveMatchPoolForAi
};
