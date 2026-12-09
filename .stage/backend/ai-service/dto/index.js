/**
 * AI Service DTO — 请求/响应数据传输对象
 */

/**
 * @typedef {object} AIMessage
 * @property {'system'|'user'|'assistant'} role
 * @property {string} content
 */

/**
 * @typedef {object} AIBaseRequest
 * @property {string} [requestId] 请求追踪 ID
 * @property {string} [scene] 业务场景标识，如 match-analysis / profile-summary
 * @property {number} [temperature]
 * @property {number} [maxTokens]
 * @property {boolean} [jsonMode] 是否强制 JSON 输出
 * @property {object} [metadata] 扩展元数据，供未来 Memory / 画像使用
 */

/**
 * @typedef {AIBaseRequest & { prompt: string, system?: string }} AIGenerateRequest
 */

/**
 * @typedef {AIBaseRequest & {
 *   messages: AIMessage[],
 *   system?: string,
 * }} AIChatRequest
 */

/**
 * @typedef {AIBaseRequest & { input: string|string[] }} AIEmbeddingRequest
 */

/**
 * @typedef {AIBaseRequest & { prompt: string, size?: string, n?: number }} AIImageRequest
 */

/**
 * @typedef {object} AIChatData
 * @property {string} content 原始文本内容
 * @property {object|null} json 解析后的 JSON（jsonMode 时）
 * @property {AIMessage[]} messages 完整消息历史（含 assistant 回复）
 */

/**
 * @typedef {object} AIGenerateData
 * @property {string} content
 * @property {object|null} json
 */

function validateMessages(messages) {
  if (!Array.isArray(messages) || !messages.length) {
    throw new Error('messages 不能为空');
  }
  for (const m of messages) {
    if (!m || !m.role || !String(m.content || '').trim()) {
      throw new Error('messages 格式无效：每条需包含 role 与 content');
    }
  }
}

function buildChatMessages(request) {
  const messages = [];
  if (request.system) {
    messages.push({ role: 'system', content: String(request.system) });
  }
  if (Array.isArray(request.messages)) {
    for (const m of request.messages) {
      messages.push({ role: m.role, content: String(m.content) });
    }
  }
  const nonSystem = messages.filter((m) => m.role !== 'system');
  if (!nonSystem.length) {
    throw new Error('messages 不能为空');
  }
  for (const m of messages) {
    if (!m.role || !String(m.content).trim()) {
      throw new Error('messages 格式无效：每条需包含 role 与 content');
    }
  }
  return messages;
}

module.exports = {
  validateMessages,
  buildChatMessages,
};
