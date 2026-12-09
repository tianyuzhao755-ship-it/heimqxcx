/**
 * 腾讯混元 Provider
 */

const { OpenAICompatibleProvider } = require('./openai-compatible-provider');

class HunyuanProvider extends OpenAICompatibleProvider {
  get name() {
    return 'hunyuan';
  }
}

module.exports = { HunyuanProvider };
