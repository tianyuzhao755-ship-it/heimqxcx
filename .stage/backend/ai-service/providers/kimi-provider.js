/**
 * Kimi (Moonshot) Provider
 */

const { OpenAICompatibleProvider } = require('./openai-compatible-provider');

class KimiProvider extends OpenAICompatibleProvider {
  get name() {
    return 'kimi';
  }
}

module.exports = { KimiProvider };
