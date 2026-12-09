/**
 * Tuesday Match V3 — AI Learning Evolution Engine
 * 模块化入口，仅作用于 V3 周二匹配
 */

const profileLayers = require('./profile-layers');
const confidenceEngine = require('./confidence-engine');
const gapDetector = require('./gap-detector');
const questionGenerator = require('./dynamic-question-generator');
const behaviorPattern = require('./behavior-pattern');
const observedPreference = require('./observed-preference');
const learningWeight = require('./learning-weight');
const orchestrator = require('./learning-evolution-orchestrator');
const dashboard = require('./learning-dashboard');

module.exports = {
  ...profileLayers,
  confidenceEngine,
  gapDetector,
  questionGenerator,
  behaviorPattern,
  observedPreference,
  learningWeight,
  orchestrator,
  dashboard,
};
