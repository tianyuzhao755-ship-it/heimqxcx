const { clamp100, scale01 } = require('../lib/math');

function analyzeAppearance(raw, photoQuality, face) {
  const polish = scale01(photoQuality.score, 40, 92);
  const clean = scale01(face.skinQuality, 40, 90);
  const energy = scale01(raw.informativeRegions, 2, 6) * 0.5 + scale01(raw.lumaStd, 16, 48) * 0.5;
  const bgClean = scale01(photoQuality.sub.backgroundClean ?? 50, 35, 90);
  const composition = scale01(photoQuality.sub.composition ?? 50, 35, 90);

  let temperament = clamp100(face.facialHarmony * 0.35 + face.expression * 0.35 + polish * 30);
  let outfitImpression = clamp100(polish * 40 + bgClean * 35 + composition * 25);
  let photoPremium = clamp100(polish * 50 + photoQuality.sub.lighting * 0.22 + photoQuality.sub.contrast * 0.18 + bgClean * 22);

  if (raw.indoorClutter) {
    outfitImpression = clamp100(outfitImpression * 0.78);
    photoPremium = clamp100(photoPremium * 0.72);
    temperament = clamp100(temperament * 0.9);
  }
  if ((raw.faceAreaRatio || 0) < 0.22) {
    photoPremium = clamp100(photoPremium * 0.85);
  }
  if (raw.beautyFilterSuspect) {
    photoPremium = clamp100(photoPremium * 0.88);
  }

  const appearance = {
    temperament,
    outfitImpression,
    cleanliness: clamp100(clean * 0.6 + polish * 40),
    maturity: clamp100(face.faceProportion * 0.4 + polish * 35 + energy * 25),
    mentalState: clamp100(energy * 100),
    friendliness: clamp100(face.smile * 0.45 + face.expression * 0.35 + polish * 20),
    confidence: clamp100(face.facialSymmetry * 0.3 + photoQuality.sub.frontal * 0.35 + polish * 35),
    cameraPresence: clamp100(photoQuality.sub.frontal * 0.35 + photoQuality.sub.composition * 0.35 + face.expression * 0.3),
    photoPremium,
  };

  const styleScore = clamp100(
    appearance.outfitImpression * 0.35
    + appearance.photoPremium * 0.35
    + appearance.temperament * 0.3
  );

  const appearanceScore = clamp100(
    appearance.temperament * 0.22
    + appearance.friendliness * 0.18
    + appearance.confidence * 0.18
    + appearance.cameraPresence * 0.16
    + appearance.cleanliness * 0.13
    + appearance.mentalState * 0.13
  );

  return { appearance, appearanceScore, styleScore };
}

module.exports = { analyzeAppearance };
