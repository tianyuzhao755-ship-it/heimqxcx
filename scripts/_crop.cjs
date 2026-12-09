const sharp = require("sharp");
const src = process.argv[2];
const out = process.argv[3];
const left = Number(process.argv[4] || 0);
const top = Number(process.argv[5] || 0);
const w = Number(process.argv[6] || 400);
const h = Number(process.argv[7] || 400);
sharp(src)
  .extract({ left, top, width: w, height: h })
  .resize({ width: Math.min(w * 2, 1200) })
  .png()
  .toFile(out)
  .then(() => console.log("saved", out))
  .catch((e) => { console.error(e.message); process.exit(1); });
