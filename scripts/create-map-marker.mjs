import sharp from "sharp";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(__dirname, "../miniprogram/assets/map-marker.png");
const size = 48;
const svg = [
  `<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg">`,
  "<defs>",
  "<filter id=\"s\" x=\"-20%\" y=\"-20%\" width=\"140%\" height=\"140%\">",
  "<feDropShadow dx=\"0\" dy=\"2\" stdDeviation=\"2\" flood-color=\"#000\" flood-opacity=\"0.35\"/>",
  "</filter>",
  "</defs>",
  "<g filter=\"url(#s)\">",
  "<path d=\"M24 4C16.3 4 10 10.1 10 17.7c0 10.5 14 26.3 14 26.3S38 28.2 38 17.7C38 10.1 31.7 4 24 4z\" fill=\"#D9FF00\" stroke=\"#111111\" stroke-width=\"2\"/>",
  "<circle cx=\"24\" cy=\"18\" r=\"6\" fill=\"#111111\"/>",
  "</g>",
  "</svg>"
].join("");

await sharp(Buffer.from(svg)).png().toFile(out);
console.log("created", out);
