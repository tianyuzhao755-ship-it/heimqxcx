import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import sharp from "sharp";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const assetsDir = path.join(__dirname, "../miniprogram/assets");
const TARGET_KB = 200;
const MAX_SIDE = 512;

const SOURCE_MAP = [
  { src: "coal-main.jpg", dest: "coal-avatar-00.jpg" },
  { src: "上传失败原因分析 (7).png", dest: "coal-avatar-01.png" },
  { src: "上传失败原因分析.png", dest: "coal-avatar-02.png" },
  { src: "上传失败原因分析 (4).png", dest: "coal-avatar-03.png" },
  { src: "上传失败原因分析 (3).png", dest: "coal-avatar-04.png" },
  { src: "上传失败原因分析 (1).png", dest: "coal-avatar-05.png" },
  { src: "上传失败原因分析 (2).png", dest: "coal-avatar-06.png" },
  { src: "上传失败原因分析 (15).png", dest: "coal-avatar-07.png" }
];

async function compressOne(srcName, destName) {
  const input = path.join(assetsDir, srcName);
  const output = path.join(assetsDir, destName);
  if (!fs.existsSync(input)) {
    throw new Error(`missing source: ${srcName}`);
  }

  const isJpg = destName.endsWith(".jpg");
  let quality = 82;
  let buffer;

  for (let attempt = 0; attempt < 8; attempt++) {
    const pipeline = sharp(input)
      .rotate()
      .resize(MAX_SIDE, MAX_SIDE, { fit: "inside", withoutEnlargement: true });

    if (isJpg) {
      buffer = await pipeline.jpeg({ quality, mozjpeg: true }).toBuffer();
    } else {
      buffer = await pipeline.png({ compressionLevel: 9, palette: true, quality }).toBuffer();
    }

    if (buffer.length <= TARGET_KB * 1024) break;
    quality -= 8;
  }

  fs.writeFileSync(output, buffer);
  const kb = Math.round(buffer.length / 1024);
  console.log(`${destName}: ${kb}KB (q~${quality})`);
  return kb;
}

async function main() {
  for (const item of SOURCE_MAP) {
    await compressOne(item.src, item.dest);
  }
  console.log("done");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
