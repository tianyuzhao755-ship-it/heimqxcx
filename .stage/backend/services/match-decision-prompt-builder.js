/**
 * Match Decision AI — 后台红娘推荐理由 Prompt
 */

const recommendPrompt = require('../ai-prompt/match-decision-recommend-reason');

const OUTPUT_SCHEMA = recommendPrompt.OUTPUT_SCHEMA;

function buildUserPrompt(context) {
  return recommendPrompt.buildUserPrompt(context);
}

function buildMessages(context) {
  const maxTokens = Math.min(
    4200,
    Math.max(2200, parseInt(process.env.MATCH_DECISION_AI_MAX_TOKENS || '3200', 10) || 3200)
  );
  return {
    system: recommendPrompt.SYSTEM_PROMPT,
    user: buildUserPrompt(context),
    temperature: 0.38,
    maxTokens,
    version: recommendPrompt.PROMPT_VERSION,
  };
}

module.exports = {
  buildUserPrompt,
  buildMessages,
  OUTPUT_SCHEMA,
};
