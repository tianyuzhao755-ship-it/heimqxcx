/**
 * Micro-Question Injection Engine — 固定题库，1~3 题，不评分，只采集偏好
 */

const MICRO_QUESTION_BANK = [
  {
    dimension: 'communication',
    questionId: 'mq_comm_response_speed',
    text: '对方回复慢时，你更可能？',
    options: [
      { id: 'A', label: '继续等待', value: 'wait' },
      { id: 'B', label: '主动提醒', value: 'remind' },
      { id: 'C', label: '降低兴趣', value: 'cool_down' },
    ],
  },
  {
    dimension: 'emotional',
    questionId: 'mq_emotional_post_match',
    text: '上一次匹配后，你更接近哪种感受？',
    options: [
      { id: 'A', label: '期待继续', value: 'eager' },
      { id: 'B', label: '普通', value: 'neutral' },
      { id: 'C', label: '疲惫', value: 'fatigued' },
    ],
  },
  {
    dimension: 'attraction',
    questionId: 'mq_attraction_style',
    text: '你更容易被哪种人吸引？',
    options: [
      { id: 'A', label: '主动型', value: 'active' },
      { id: 'B', label: '稳定型', value: 'stable' },
      { id: 'C', label: '理性型', value: 'rational' },
    ],
  },
  {
    dimension: 'pace',
    questionId: 'mq_relationship_pace',
    text: '你理想中的关系推进速度：',
    options: [
      { id: 'A', label: '快速确认', value: 'fast' },
      { id: 'B', label: '自然发展', value: 'natural' },
      { id: 'C', label: '慢慢观察', value: 'slow' },
    ],
  },
];

const MAX_QUESTIONS = 3;

const DIMENSION_PRIORITY = ['communication', 'emotional', 'attraction', 'pace'];

const MISSING_TO_DIMENSION = {
  micro_communication: 'communication',
  micro_emotional: 'emotional',
  micro_attraction: 'attraction',
  micro_pace: 'pace',
  preference_stability: 'communication',
  behavior_data: 'emotional',
  recent_drift: 'emotional',
  basic_profile: 'attraction',
};

function pickDimensions(missingDimensions = [], answeredDimensions = []) {
  const answered = new Set(answeredDimensions || []);
  const ordered = [];

  for (const missing of missingDimensions) {
    const dim = MISSING_TO_DIMENSION[missing];
    if (dim && !answered.has(dim) && !ordered.includes(dim)) ordered.push(dim);
  }

  for (const dim of DIMENSION_PRIORITY) {
    if (!answered.has(dim) && !ordered.includes(dim)) ordered.push(dim);
  }

  return ordered.slice(0, MAX_QUESTIONS);
}

/**
 * @param {object} input
 * @param {string[]} [input.missingDimensions]
 * @param {string[]} [input.answeredDimensions]
 * @param {number} [input.limit]
 */
function generateMicroQuestions(input = {}) {
  const answeredDimensions = input.answeredDimensions
    || input.userProfile?.meta?.answeredDimensions
    || [];
  const dimensions = pickDimensions(input.missingDimensions || [], answeredDimensions);
  const limit = Math.min(MAX_QUESTIONS, input.limit ?? MAX_QUESTIONS);

  const questions = [];
  for (const dim of dimensions) {
    if (questions.length >= limit) break;
    const bank = MICRO_QUESTION_BANK.find((q) => q.dimension === dim);
    if (!bank) continue;
    questions.push({
      questionId: bank.questionId,
      dimension: bank.dimension,
      text: bank.text,
      options: bank.options.map((o) => ({ id: o.id, label: o.label })),
    });
  }

  return {
    questions,
    meta: {
      maxQuestions: MAX_QUESTIONS,
      purpose: 'learning_profile_only',
      note: '补题用于消除匹配前不确定性，不影响测评分与配对结果',
    },
  };
}

function findQuestionById(questionId) {
  return MICRO_QUESTION_BANK.find((q) => q.questionId === questionId) || null;
}

function validateMicroAnswers(answers = []) {
  const list = Array.isArray(answers) ? answers : [];
  const normalized = [];
  const seenDims = new Set();

  for (const raw of list) {
    const questionId = String(raw?.questionId || raw?.question_id || '').trim();
    const optionId = String(raw?.optionId || raw?.option_id || raw?.answer || '').trim().toUpperCase();
    if (!questionId || !optionId) {
      return { error: '每道题需提供 questionId 与 optionId（A/B/C）' };
    }
    const bank = findQuestionById(questionId);
    if (!bank) return { error: `未知题目：${questionId}` };
    const opt = bank.options.find((o) => o.id === optionId);
    if (!opt) return { error: `题目 ${questionId} 的选项无效` };
    if (seenDims.has(bank.dimension)) {
      return { error: '同一维度不可重复作答' };
    }
    seenDims.add(bank.dimension);
    normalized.push({
      questionId,
      dimension: bank.dimension,
      optionId,
      value: opt.value,
      label: opt.label,
    });
  }

  if (!normalized.length) {
    return { error: '请至少回答 1 道补题' };
  }
  if (normalized.length > MAX_QUESTIONS) {
    return { error: `最多回答 ${MAX_QUESTIONS} 道题` };
  }

  return { ok: true, answers: normalized };
}

module.exports = {
  MICRO_QUESTION_BANK,
  MAX_QUESTIONS,
  generateMicroQuestions,
  validateMicroAnswers,
  findQuestionById,
};
