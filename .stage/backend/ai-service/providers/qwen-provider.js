/**
 * 通义千问 (Qwen) Provider — DashScope OpenAI-compatible 模式
 */

const { OpenAICompatibleProvider } = require('./openai-compatible-provider');

class QwenProvider extends OpenAICompatibleProvider {
  get name() {
    return 'qwen';
  }
}

module.exports = { QwenProvider };
