/**
 * DeepSeek Provider
 */

const { OpenAICompatibleProvider } = require('./openai-compatible-provider');

class DeepSeekProvider extends OpenAICompatibleProvider {
  get name() {
    return 'deepseek';
  }
}

module.exports = { DeepSeekProvider };
