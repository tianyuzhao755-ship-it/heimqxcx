/**
 * JSON 解析工具 — 从 LLM 文本响应中提取 JSON 对象
 */

const { AIServiceError } = require('./errors');

/**
 * @param {string} content
 * @returns {object}
 */
function parseJsonContent(content) {
  const raw = String(content || '').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch (_) {
    const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced) {
      try {
        return JSON.parse(fenced[1].trim());
      } catch (e) {
        // fall through
      }
    }
    const brace = raw.match(/\{[\s\S]*\}/);
    if (brace) {
      try {
        return JSON.parse(brace[0]);
      } catch (e) {
        throw new AIServiceError('PARSE_ERROR', '无法从 AI 响应中解析 JSON', {
          preview: raw.slice(0, 200),
        });
      }
    }
    throw new AIServiceError('PARSE_ERROR', 'AI 响应不包含有效 JSON', {
      preview: raw.slice(0, 200),
    });
  }
}

/**
 * @param {object} usage OpenAI-compatible usage 对象
 * @returns {{ promptTokens: number, completionTokens: number, totalTokens: number }}
 */
function normalizeUsage(usage) {
  if (!usage || typeof usage !== 'object') {
    return { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
  }
  const promptTokens = Number(usage.prompt_tokens ?? usage.promptTokens ?? 0) || 0;
  const completionTokens = Number(usage.completion_tokens ?? usage.completionTokens ?? 0) || 0;
  const totalTokens = Number(usage.total_tokens ?? usage.totalTokens ?? (promptTokens + completionTokens)) || 0;
  return { promptTokens, completionTokens, totalTokens };
}

module.exports = {
  parseJsonContent,
  normalizeUsage,
};
