/**
 * 匹配推荐理由 — 智谱 BigModel 双模型 / AI Service 生成最终展示文案
 * 仅改写 matchAdvice.narrative，不改规则分与排序。
 *
 * 环境变量：
 *   MATCH_REASON_LLM_ENABLED=true|false（默认 true）
 *   MATCH_AI_PROVIDER=zhipu（默认，智谱双模型 glm-4.7-flash + glm-4-flash）
 *   MATCH_REASON_AI_PROVIDER（向后兼容）
 *   ZHIPU_API_KEY 或 AI_API_KEY
 */

const aiService = require('../ai-service');
const matchAiRuntime = require('../match-ai-runtime');
const { buildMemberBrief } = require('../partner-ai-judge');

const SYSTEM_PROMPT = `你是「嘿！煤球」红娘内部助手。根据双方会员资料与规则匹配结果，写一句给红娘看的推荐理由。

输出严格 JSON：{"reason":"..."}

硬性要求：
- 仅 1～2 句，总字数不超过 72 个汉字
- 必须说清：值不值得牵线、最大亮点、最大顾虑（若有）
- 禁止出现双方姓名、禁止写分数/百分比/规则/锁定、禁止推荐派对地点
- 禁止套话、废话、空泛鼓励（如「值得认真了解」「综合条件不错」单独成句）
- 口语化，像红娘工作备忘，不是写给会员看的公开信`;

const FORBIDDEN_RE = /规则匹配分|安排与.*的见面|从现有资料看|当前最大机会|（锁定）|咖啡|轻食|聚餐|值得认真了解[。，]?$/;

function isEnabled() {
  const raw = process.env.MATCH_REASON_LLM_ENABLED;
  if (raw === 'false' || raw === '0') return false;
  return matchAiRuntime.isMatchAiConfigured();
}

function getReasonProvider() {
  return matchAiRuntime.getMatchAiProvider();
}

function boundedString(s, max) {
  return String(s || '').trim().slice(0, max);
}

function buildPayload(seeker, candidate, scored, ruleReport) {
  const bd = scored?.breakdown || {};
  const dims = (ruleReport?.metricsSummary?.dimensions || [])
    .slice(0, 5)
    .map((d) => ({ label: d.label, score: d.score }));
  const risks = (ruleReport?.risks || [])
    .slice(0, 2)
    .map((r) => boundedString(r.title || r.description, 40));
  return {
    rule_score: scored?.score,
    hard_pass: bd.hardPass ?? scored?.hardPass,
    recommendation_level: ruleReport?.metricsSummary?.recommendationLevel || bd.recommendationLevel,
    top_dimensions: dims,
    risks,
    suggested_action: ruleReport?.matchAdvice?.action || ruleReport?.decisionLabel,
    rule_hint: boundedString(ruleReport?.matchAdvice?.narrative, 100),
    seeker: buildMemberBrief(seeker),
    candidate: buildMemberBrief(candidate),
    seeker_assessment: !!seeker?.assessment?.dimensions,
    candidate_assessment: !!candidate?.assessment?.dimensions,
  };
}

function validateReason(text, seeker, candidate) {
  const reason = String(text || '').trim();
  if (reason.length < 8 || reason.length > 80) return false;
  if (FORBIDDEN_RE.test(reason)) return false;
  const n1 = seeker?.profile?.name;
  const n2 = candidate?.profile?.name;
  if (n1 && reason.includes(n1)) return false;
  if (n2 && reason.includes(n2)) return false;
  if (/^\d+分/.test(reason)) return false;
  return true;
}

/**
 * @returns {Promise<{ reason: string, provider: string, model: string }|null>}
 */
async function generateMatchReason(seeker, candidate, scored, ruleReport) {
  if (!isEnabled()) return null;

  const payload = buildPayload(seeker, candidate, scored, ruleReport);
  const user = JSON.stringify(payload, null, 0);

  let result;
  try {
    result = await aiService.chatJson({
      scene: 'match-recommendation-reason',
      system: SYSTEM_PROMPT,
      user,
      temperature: 0.25,
      maxTokens: 180,
      metadata: { seekerId: seeker?.memberId, candidateId: candidate?.memberId },
    });
  } catch (err) {
    console.warn('[match-reason-llm] call failed:', err.message);
    return null;
  }

  if (!result?.ok) {
    console.warn('[match-reason-llm] not ok:', result?.error?.message || result?.code);
    return null;
  }

  const reason = result.data?.json?.reason
    || result.data?.json?.narrative
    || result.data?.json?.matchAdvice
    || '';

  if (!validateReason(reason, seeker, candidate)) {
    console.warn('[match-reason-llm] rejected output:', boundedString(reason, 60));
    return null;
  }

  return {
    reason: boundedString(reason, 80),
    provider: result.meta?.provider || getReasonProvider(),
    model: result.meta?.model || matchAiRuntime.buildZhipuMatchConfig().model,
  };
}

function applyReasonToReport(report, llmResult) {
  if (!report || !llmResult?.reason) return report;
  const reason = llmResult.reason;
  report.matchAdvice = {
    ...(report.matchAdvice || {}),
    narrative: reason,
    llmGenerated: true,
    llmProvider: llmResult.provider,
    llmModel: llmResult.model,
  };
  report.executiveSummary = {
    ...(report.executiveSummary || {}),
    body: reason,
    humanNarrative: reason,
    oneLiner: boundedString(reason, 72),
  };
  report.explainability = {
    ...(report.explainability || {}),
    reasonLayer: `llm-${llmResult.provider}`,
  };
  return report;
}

module.exports = {
  isEnabled,
  generateMatchReason,
  applyReasonToReport,
  buildPayload,
  validateReason,
};
