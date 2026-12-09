/**
 * V2.2 反馈闭环：feedback → user_memory → learning → next-week explanation
 * 只读/写辅助，不参与 tuesday-match-engine 配对。
 */

const db = require('../db');
const insightBuilder = require('./v2.2/tuesday-ai-match-insight-builder');

const MEMORY_LIMIT = 12;
const PRIOR_WEEK_LIMIT = 6;

function cleanList(value, max = 8, maxLen = 100) {
  const arr = Array.isArray(value) ? value : (value ? [value] : []);
  return arr
    .map((x) => String(x || '').trim())
    .filter(Boolean)
    .map((x) => (x.length > maxLen ? `${x.slice(0, maxLen)}…` : x))
    .slice(0, max);
}

function labelPattern(code) {
  return insightBuilder.patternLabel(code) || String(code || '').replace(/_/g, ' ');
}

function compareWeekKeys(a, b) {
  return String(a || '').localeCompare(String(b || ''));
}

/**
 * 读取会员 AI outcome 记忆（user_memory）
 */
async function loadMemberAiOutcomeMemories(memberId, limit = MEMORY_LIMIT) {
  const id = String(memberId || '').trim();
  if (!id) return [];

  const rows = await db.listActiveUserMemory(id, limit);
  return rows
    .filter((m) => (m.memoryType || m.memory_type) === 'ai_outcome' || /ai_outcome/i.test(m.evidence || ''))
    .map((m) => ({
      content: m.content || '',
      evidence: m.evidence || '',
      confidence: m.confidence || '中',
      raw: m.rawJson || m.raw_json || {},
      createdAt: m.createdAt || m.created_at || null,
    }));
}

/**
 * 读取当前周之前的学习结果（ai_match_learning_results）
 */
async function loadPriorLearningForMember(memberId, currentWeekKey, limit = PRIOR_WEEK_LIMIT) {
  const id = String(memberId || '').trim();
  const wk = String(currentWeekKey || '').slice(0, 10);
  if (!id) return [];

  const feedbacks = await db.listTuesdayMatchFeedbacksForMember(id, limit * 2);
  const prior = [];

  for (const fb of feedbacks) {
    const weekKey = String(fb.weekKey || fb.week_key || '').slice(0, 10);
    if (!weekKey || (wk && compareWeekKeys(weekKey, wk) >= 0)) continue;

    const result = await db.findTuesdayMatchResultForMember(id, weekKey);
    if (!result) continue;

    const partnerId = result.member_a_id === id ? result.member_b_id : result.member_a_id;
    const learning = await db.getAiMatchLearningResultForPair(id, partnerId, weekKey);
    if (!learning) continue;

    const j = learning.jsonResult || learning.json_result || {};
    prior.push({
      weekKey,
      partnerId,
      success_label: j.success_label || learning.success_label || 'partial_success',
      summary: j.summary || learning.summary || '',
      failure_type: cleanList(j.failure_type || learning.failure_type),
      hidden_signals: cleanList(j.hidden_signals || learning.hidden_signals),
      success_pattern: cleanList(j.success_pattern || learning.success_pattern),
      learning_priority: j.learning_priority ?? learning.learning_priority ?? 0,
    });

    if (prior.length >= limit) break;
  }

  return prior.sort((a, b) => compareWeekKeys(b.weekKey, a.weekKey));
}

/**
 * 合并进 historicalFeedback，供 AI prompt / 预测模块读取
 */
function enrichHistoricalFeedback(historicalFeedback = {}, loopContext = {}) {
  const memories = loopContext.memories || [];
  const priorLearning = loopContext.priorLearning || [];

  const memorySnippets = memories.map((m) => m.content).filter(Boolean).slice(0, 6);
  const learningSummaries = priorLearning
    .map((l) => l.summary)
    .filter(Boolean)
    .slice(0, 4);

  const learningTags = priorLearning.flatMap((l) => [
    ...l.failure_type,
    ...l.hidden_signals,
    ...l.success_pattern,
  ]).map(labelPattern);

  const baseSummary = historicalFeedback.summary || {};

  return {
    ...historicalFeedback,
    summary: {
      ...baseSummary,
      aiOutcomeMemoryCount: memories.length,
      priorLearningCount: priorLearning.length,
      aiOutcomeSnippets: memorySnippets,
      priorLearningSummaries: learningSummaries,
      priorLearningTags: cleanList([...new Set(learningTags)], 10),
    },
    feedbackLoop: {
      memories: memories.slice(0, 6),
      priorLearning: priorLearning.slice(0, 4),
    },
  };
}

/**
 * 为当前周匹配生成「上周学习 → 本周解释」文案
 */
function buildNextWeekExplanation(loopContext = {}) {
  const memories = loopContext.memories || [];
  const priorLearning = loopContext.priorLearning || [];

  if (!memories.length && !priorLearning.length) {
    return {
      available: false,
      text: '',
      tags: [],
      sources: [],
    };
  }

  const parts = [];
  const tags = new Set();
  const sources = [];

  if (priorLearning.length) {
    sources.push('ai_match_learning_results');
    const latest = priorLearning[0];
    if (latest.summary) {
      parts.push(`上期学习：${latest.summary}`);
    }
    latest.failure_type.forEach((c) => tags.add(labelPattern(c)));
    latest.hidden_signals.forEach((c) => tags.add(labelPattern(c)));
    latest.success_pattern.forEach((c) => tags.add(labelPattern(c)));
    if (latest.success_label === 'true') {
      parts.push('上期见面反馈整体偏正向，本期建议保持真诚节奏');
    } else if (latest.success_label === 'false') {
      parts.push('上期见面反馈提示需更关注真实相处感受，本期建议放慢节奏、多倾听');
    }
  }

  if (memories.length) {
    sources.push('user_memory');
    const recent = memories[0];
    if (recent.content) {
      parts.push(`行为记忆：${String(recent.content).slice(0, 120)}`);
    }
    const label = recent.raw?.success_label;
    if (label && label !== 'insufficient_ai_data') {
      tags.add(`AI学习：${label.replace(/_/g, ' ')}`);
    }
  }

  const text = parts.filter(Boolean).join('。');
  return {
    available: !!text,
    text: text.slice(0, 320),
    tags: [...tags].slice(0, 8),
    sources: [...new Set(sources)],
  };
}

async function loadMemberFeedbackLoopContext(memberId, currentWeekKey) {
  const [memories, priorLearning] = await Promise.all([
    loadMemberAiOutcomeMemories(memberId),
    loadPriorLearningForMember(memberId, currentWeekKey),
  ]);

  const ctx = { memories, priorLearning };
  return {
    ...ctx,
    nextWeekExplanation: buildNextWeekExplanation(ctx),
  };
}

/**
 * 反馈/到场后异步闭环：memory → learning → intelligence
 */
function triggerFeedbackLoopAsync(input = {}) {
  const {
    memberId,
    partnerId,
    weekKey,
    feedback,
    resultRow,
    recalcTrigger = 'feedback',
    trackOutcome = true,
    recalcLearning = true,
    recalcIntelligence = true,
  } = input;

  setImmediate(async () => {
    try {
      if (trackOutcome && memberId && partnerId && weekKey) {
        const aiOutcomeTracker = require('./tuesday-ai-outcome-tracker');
        await aiOutcomeTracker.trackAIOutcome({
          memberId,
          partnerId,
          weekKey,
          feedback,
          resultRow,
        });
      }

      if (recalcLearning && resultRow) {
        const learningEngine = require('./v2.2/tuesday-ai-match-learning-engine');
        await learningEngine.runLearningForPair({
          weekKey,
          resultRow,
          recalcTrigger,
        });
      }

      if (recalcIntelligence && resultRow) {
        const intelligenceOrchestrator = require('../services/tuesday-ai-intelligence-orchestrator');
        await intelligenceOrchestrator.recalculatePairOnFeedback({
          weekKey,
          resultRow,
        });
      }
    } catch (err) {
      console.warn('[tuesday-ai-feedback-loop] async chain failed:', err.message);
    }
  });
}

module.exports = {
  loadMemberAiOutcomeMemories,
  loadPriorLearningForMember,
  enrichHistoricalFeedback,
  buildNextWeekExplanation,
  loadMemberFeedbackLoopContext,
  triggerFeedbackLoopAsync,
};
