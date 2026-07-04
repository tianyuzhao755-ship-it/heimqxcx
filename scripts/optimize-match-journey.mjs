import fs from "fs";
import path from "path";
import sharp from "sharp";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

const src = process.argv[2] || path.join(
  process.env.USERPROFILE || "",
  ".cursor/projects/d-cursor-5/assets/c__Users_Administrator_AppData_Roaming_Cursor_User_workspaceStorage_empty-window_images_image-29071ebb-41bd-41e1-a525-57156595ae5a.png"
);
const dst = path.join(root, "miniprogram/assets/match-journey.png");

const meta = await sharp(src).metadata();
await sharp(src)
  .png({ compressionLevel: 9, effort: 10 })
  .toFile(dst);

const out = fs.statSync(dst);
console.log(JSON.stringify({
  src: path.basename(src),
  width: meta.width,
  height: meta.height,
  srcBytes: meta.size,
  outBytes: out.size,
  out: dst
}, null, 2));
