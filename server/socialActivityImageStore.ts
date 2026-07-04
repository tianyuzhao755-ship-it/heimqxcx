import fs from "fs";
import path from "path";

const UPLOAD_ROOT = path.join(process.cwd(), "public", "uploads", "social-activities");
const MAX_IMAGES = 9;
const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);

export function activityUploadDir(activityId: string): string {
  return path.join(UPLOAD_ROOT, String(activityId || "").trim());
}

export function publicImageUrl(activityId: string, fileName: string): string {
  const id = encodeURIComponent(String(activityId || "").trim());
  const file = encodeURIComponent(String(fileName || "").trim());
  return `/uploads/social-activities/${id}/${file}`;
}

export function extFromMime(mime: string): string {
  const m = String(mime || "").toLowerCase();
  if (m.includes("png")) return "png";
  if (m.includes("webp")) return "webp";
  return "jpg";
}

export function buildFileName(imageIndex: number, mime: string): string {
  return `${imageIndex}.${extFromMime(mime)}`;
}

export function validateImageFile(
  file: { mimetype?: string; size?: number; buffer?: Buffer } | null | undefined
) {
  if (!file || !file.size) return { error: "未收到图片文件" };
  if (file.size > MAX_BYTES) return { error: "单张图片不能超过 5MB" };
  let mime = String(file.mimetype || "").toLowerCase().split(";")[0].trim();
  if (!ALLOWED_MIME.has(mime) && file.buffer?.length) {
    const buf = file.buffer;
    if (buf[0] === 0xff && buf[1] === 0xd8) mime = "image/jpeg";
    else if (buf[0] === 0x89 && buf[1] === 0x50) mime = "image/png";
    else if (buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
      mime = "image/webp";
    }
  }
  if (!ALLOWED_MIME.has(mime)) {
    return { error: "仅支持 JPG / PNG / WebP 图片" };
  }
  return { ok: true as const, mime };
}

export async function saveActivityImageFile(
  activityId: string,
  imageIndex: number,
  buffer: Buffer,
  mime: string
): Promise<string> {
  const dir = activityUploadDir(activityId);
  await fs.promises.mkdir(dir, { recursive: true });
  const fileName = buildFileName(imageIndex, mime);
  const target = path.join(dir, fileName);
  await fs.promises.writeFile(target, buffer);
  return fileName;
}

export async function deleteActivityImageFile(activityId: string, fileName: string): Promise<void> {
  const file = path.join(activityUploadDir(activityId), String(fileName || "").trim());
  try {
    await fs.promises.unlink(file);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code !== "ENOENT") throw err;
  }
}

export async function ensureUploadRoot(): Promise<void> {
  await fs.promises.mkdir(UPLOAD_ROOT, { recursive: true });
}

export const socialActivityImageLimits = {
  maxImages: MAX_IMAGES,
  maxBytes: MAX_BYTES,
};

const ALBUM_MAX = 30;

export function albumPublicUrl(activityId: string, fileName: string): string {
  const id = encodeURIComponent(String(activityId || "").trim());
  const file = encodeURIComponent(String(fileName || "").trim());
  return `/uploads/social-activities/${id}/album/${file}`;
}

export function albumUploadDir(activityId: string): string {
  return path.join(activityUploadDir(activityId), "album");
}

export function buildAlbumFileName(mime: string): string {
  const stamp = Date.now();
  const rand = Math.random().toString(36).slice(2, 8);
  return `${stamp}-${rand}.${extFromMime(mime)}`;
}

export async function saveAlbumImageFile(
  activityId: string,
  buffer: Buffer,
  mime: string
): Promise<string> {
  const dir = albumUploadDir(activityId);
  await fs.promises.mkdir(dir, { recursive: true });
  const fileName = buildAlbumFileName(mime);
  const target = path.join(dir, fileName);
  await fs.promises.writeFile(target, buffer);
  return fileName;
}

export async function deleteAlbumImageFile(activityId: string, fileName: string): Promise<void> {
  const file = path.join(albumUploadDir(activityId), String(fileName || "").trim());
  try {
    await fs.promises.unlink(file);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code !== "ENOENT") throw err;
  }
}

export const socialActivityAlbumLimits = {
  maxPhotos: ALBUM_MAX,
  maxBytes: MAX_BYTES,
};
