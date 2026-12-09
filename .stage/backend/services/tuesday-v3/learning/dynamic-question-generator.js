/**
 * Dynamic Question Generator — 根据 Gap Detector 输出动态生成补题（非固定题库）
 */

const crypto = require('crypto');
const {
  DIMENSION_LABELS,
  MAX_DYNAMIC_QUESTIONS,
} = require('./profile-layers');

const QUESTION_TEMPLATES = {
  communication: {
    text: '聊天时，你更偏好哪种沟通方式？',
    options: [
      { id: 'A', label: '频繁互动、随时分享', value: 'frequent' },
      { id: 'B', label: '适度联系、有质量即可', value: 'moderate' },
      { id: 'C', label: '慢热型、需要空间', value: 'slow_warm' },
    ],
  },
  values: {
    text: '在关系中，你最看重什么？',
    options: [
      { id: 'A', label: '三观一致、共同目标', value: 'aligned_values' },
      { id: 'B', label: '互相尊重、独立空间', value: 'respect_space' },
      { id: 'C', label: '情绪价值、被理解', value: 'emotional_value' },
    ],
  },
  marriage: {
    text: '对于婚姻，你目前的想法更接近？',
    options: [
      { id: 'A', label: '1-2年内考虑结婚', value: 'soon' },
      { id: 'B', label: '先恋爱再决定', value: 'natural' },
      { id: 'C', label: '暂不确定时间表', value: 'uncertain' },
    ],
  },
  emotion: {
    text: '遇到矛盾时，你通常如何表达情绪？',
    options: [
      { id: 'A', label: '直接沟通、说清楚', value: 'direct' },
      { id: 'B', label: '先冷静再谈', value: 'cool_first' },
      { id: 'C', label: '倾向回避、自己消化', value: 'avoid' },
    ],
  },
  family: {
    text: '对于未来家庭角色，你更倾向？',
    options: [
      { id: 'A', label: '传统分工、明确角色', value: 'traditional' },
      { id: 'B', label: '平等协作、灵活调整', value: 'collaborative' },
      { id: 'C', label: '各自独立、少干涉', value: 'independent' },
    ],
  },
  career: {
    text: '事业与恋爱，你目前的优先级是？',
    options: [
      { id: 'A', label: '事业优先、恋爱配合', value: 'career_first' },
      { id: 'B', label: '平衡发展', value: 'balanced' },
      { id: 'C', label: '恋爱优先、事业可调整', value: 'love_first' },
    ],
  },
  pace: {
    text: '你更喜欢哪种关系推进节奏？',
    options: [
      { id: 'A', label: '慢慢熟悉、循序渐进', value: 'slow' },
      { id: 'B', label: '正常发展、自然推进', value: 'natural' },
      { id: 'C', label: '快速确定、减少试探', value: 'fast' },
    ],
  },
  consumption: {
    text: '第一次派对，你更接受哪种消费方式？',
    options: [
      { id: 'A', label: 'AA 制', value: 'aa' },
      { id: 'B', label: '男生请、女生回请', value: 'male_pay' },
      { id: 'C', label: '轮流请客', value: 'alternate' },
      { id: 'D', label: '无所谓、看情况', value: 'flexible' },
    ],
  },
  appearance: {
    text: '你更容易被哪种气质类型吸引？',
    options: [
      { id: 'A', label: '阳光清爽 / 甜美可爱', value: 'bright_cute' },
      { id: 'B', label: '成熟稳重 / 知性干练', value: 'mature_smart' },
      { id: 'C', label: '运动活力 / 硬朗有型', value: 'sporty_bold' },
      { id: 'D', label: '暂无特别偏好', value: 'flexible' },
    ],
  },
};

function makeQuestionId(dimension) {
  const hash = crypto.createHash('md5').update(`${dimension}:${Date.now()}`).digest('hex').slice(0, 8);
  return `dq_${dimension}_${hash}`;
}

/**
 * @param {object} gapResult from gap-detector
 * @param {object} [opts]
 */
function generateQuestions(gapResult = {}, opts = {}) {
  const lowest = gapResult.lowestDimensions || gapResult.gaps?.slice(0, MAX_DYNAMIC_QUESTIONS) || [];
  const limit = Math.min(MAX_DYNAMIC_QUESTIONS, opts.limit ?? MAX_DYNAMIC_QUESTIONS);
  const questions = [];

  for (const gap of lowest) {
    if (questions.length >= limit) break;
    const dim = gap.dimension;
    const template = QUESTION_TEMPLATES[dim];
    if (!template) continue;

    questions.push({
      questionId: makeQuestionId(dim),
      dimension: dim,
      dimensionLabel: DIMENSION_LABELS[dim] || dim,
      confidence: gap.confidence,
      text: template.text,
      options: template.options.map((o) => ({ id: o.id, label: o.label })),
      _values: template.options.reduce((m, o) => { m[o.id] = o.value; return m; }, {}),
    });
  }

  return {
    questions: questions.map(({ _values, ...q }) => q),
    questionMeta: questions.map((q) => ({ questionId: q.questionId, dimension: q.dimension, values: q._values })),
    meta: {
      maxQuestions: MAX_DYNAMIC_QUESTIONS,
      purpose: 'profile_confidence_learning',
      engine: 'dynamic_question_generator_v1',
      gapSummary: gapResult.summary || '',
      note: 'AI 根据画像缺口动态生成，非固定题库',
    },
  };
}

function validateAnswers(questionsMeta, answers = []) {
  const list = Array.isArray(answers) ? answers : [];
  const metaMap = new Map((questionsMeta || []).map((m) => [m.questionId, m]));
  const normalized = [];
  const seenDims = new Set();

  for (const raw of list) {
    const questionId = String(raw?.questionId || raw?.question_id || '').trim();
    const optionId = String(raw?.optionId || raw?.option_id || raw?.answer || '').trim().toUpperCase();
    if (!questionId || !optionId) {
      return { error: '每道题需提供 questionId 与 optionId' };
    }

    const meta = metaMap.get(questionId);
    if (!meta) {
      const dim = String(raw?.dimension || '').trim();
      if (dim && QUESTION_TEMPLATES[dim]) {
        const tpl = QUESTION_TEMPLATES[dim];
        const opt = tpl.options.find((o) => o.id === optionId);
        if (!opt) return { error: `题目 ${questionId} 的选项无效` };
        if (seenDims.has(dim)) return { error: '同一维度不可重复作答' };
        seenDims.add(dim);
        normalized.push({
          questionId,
          dimension: dim,
          optionId,
          value: opt.value,
          label: opt.label,
          questionText: tpl.text,
        });
        continue;
      }
      return { error: `未知题目：${questionId}` };
    }

    const value = meta.values?.[optionId];
    if (!value) return { error: `题目 ${questionId} 的选项无效` };
    if (seenDims.has(meta.dimension)) return { error: '同一维度不可重复作答' };
    seenDims.add(meta.dimension);

    const tpl = QUESTION_TEMPLATES[meta.dimension];
    const opt = tpl?.options.find((o) => o.id === optionId);

    normalized.push({
      questionId,
      dimension: meta.dimension,
      optionId,
      value,
      label: opt?.label || optionId,
      questionText: tpl?.text || '',
    });
  }

  if (!normalized.length) return { error: '请至少回答 1 道补题' };
  if (normalized.length > MAX_DYNAMIC_QUESTIONS) {
    return { error: `最多回答 ${MAX_DYNAMIC_QUESTIONS} 道题` };
  }

  return { ok: true, answers: normalized };
}

function getTemplateForDimension(dimension) {
  return QUESTION_TEMPLATES[dimension] || null;
}

module.exports = {
  QUESTION_TEMPLATES,
  generateQuestions,
  validateAnswers,
  getTemplateForDimension,
};
