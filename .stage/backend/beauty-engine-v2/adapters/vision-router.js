const visionLocal = require('./vision-local');
const visionSidecar = require('./vision-sidecar');
const config = require('../config');

async function extractVisionFeatures(buffer, mimeType) {
  const local = await visionLocal.extract(buffer, mimeType);
  let sidecar = null;
  if (config.getVisionSidecarUrl()) {
    sidecar = await visionSidecar.fetchJsonFeatures(buffer, mimeType);
  }
  return { local, sidecar };
}

module.exports = { extractVisionFeatures };
