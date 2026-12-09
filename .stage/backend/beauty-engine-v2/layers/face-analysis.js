const { clamp100, scale01, weightedSum } = require('../lib/math');
const config = require('../config');

function symmetry01(symDiff) {
  const d = Number(symDiff) || 120;
  return 1 - scale01(d, 95, 210);
}

function analyzeFaceAttributes(raw, landmarks, sidecar) {
  const symDiff = raw.symmetryDiff ?? landmarks?.symmetryDiff ?? 130;
  const sym = symmetry01(symDiff);
  const zone = scale01(raw.faceAreaRatio, 0.10, 0.38);
  const skin = scale01(raw.upperSkin, 0.08, 0.24) * 0.5 + scale01(raw.skinSpread, 0.03, 0.12) * 0.5;
  const detail = scale01(raw.globalSharpness, 100, 450);
  const pqFactor = scale01(raw.faceProminence ?? zone, 0.15, 0.42);

  let embedding = null;
  if (sidecar?.embeddingBeauty != null && Number.isFinite(sidecar.embeddingBeauty)) {
    embedding = Math.max(0, Math.min(100, Number(sidecar.embeddingBeauty)));
  }

  let skinQuality = clamp100(skin * 75 + (1 - Math.min(1, raw.vividRatio * 1.1)) * 25);
  if (raw.beautyFilterSuspect) skinQuality = clamp100(skinQuality * 0.82);

  const expressionBase = detail * 30 + sym * 25 + pqFactor * 45;
  const hairBase = scale01(raw.edgeRatio, 0.04, 0.16) * 45 + detail * 35 + pqFactor * 20;

  const face = {
    facialHarmony: clamp100(sym * 36 + zone * 34 + skin * 30),
    facialSymmetry: clamp100(sym * 100),
    faceShape: clamp100(zone * 55 + sym * 45),
    jawline: clamp100(detail * 40 + sym * 35 + zone * 25),
    foreheadRatio: clamp100(scale01(raw.faceZoneSkin, 0.06, 0.2) * 100),
    eyeDistance: clamp100(sym * 50 + detail * 50),
    noseRatio: clamp100(sym * 45 + zone * 55),
    lipRatio: clamp100(sym * 40 + detail * 35 + zone * 25),
    chinRatio: clamp100(sym * 42 + zone * 38 + detail * 20),
    faceProportion: clamp100(zone * 48 + sym * 32 + (1 - Math.abs(raw.aspect - 0.82) / 0.5) * 20),
    skinQuality,
    skinUniformity: clamp100(scale01(raw.skinSpread, 0.03, 0.14) * 100),
    eyeBrightness: clamp100(scale01(raw.meanLuma, 95, 165) * 55 + detail * 45),
    hairQuality: clamp100(hairBase),
    expression: clamp100(expressionBase),
    smile: clamp100(detail * 28 + sym * 32 + zone * 40),
    ageConfidence: 72,
    genderConfidence: 70,
  };

  if (raw.indoorClutter) {
    face.expression = clamp100(face.expression * 0.88);
    face.facialHarmony = clamp100(face.facialHarmony * 0.92);
  }

  if (embedding != null) {
    const blend = config.loadConfig().faceEmbeddingBlend ?? 0.18;
    face.facialHarmony = clamp100(face.facialHarmony * (1 - blend) + embedding * blend);
    face._embeddingUsed = true;
    face._embeddingScore = embedding;
  }

  const facialScore = clamp100(weightedSum({
    facialHarmony: face.facialHarmony,
    facialSymmetry: face.facialSymmetry,
    faceProportion: face.faceProportion,
    skinQuality: face.skinQuality,
    expression: face.expression,
    smile: face.smile,
  }, {
    facialHarmony: 0.22,
    facialSymmetry: 0.18,
    faceProportion: 0.2,
    skinQuality: 0.15,
    expression: 0.13,
    smile: 0.12,
  }));

  return { face, facialScore };
}

module.exports = { analyzeFaceAttributes };
