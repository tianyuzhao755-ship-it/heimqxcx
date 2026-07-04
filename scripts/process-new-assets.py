"""Process newly uploaded assets: map coal balls, compress without visible quality loss, remove junk uploads."""
from __future__ import annotations

import os
import shutil
from PIL import Image

ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), "..", "miniprogram", "assets"))

# 新上传的煤球原图 → 标准资源名
COAL_UPLOAD_MAP = {
    "上传失败原因分析 (24).png": ("coal-avatar-00", "jpg"),
    "上传失败原因分析 (7).png": ("coal-avatar-01", "jpg"),
    "上传失败原因分析.png": ("coal-avatar-02", "jpg"),
    "上传失败原因分析 (4).png": ("coal-avatar-03", "jpg"),
    "上传失败原因分析 (3).png": ("coal-avatar-04", "jpg"),
    "上传失败原因分析 (1).png": ("coal-avatar-05", "jpg"),
    "上传失败原因分析 (2).png": ("coal-avatar-06", "jpg"),
    "上传失败原因分析 (14).png": ("coal-avatar-07", "jpg"),
}

AVATAR_MAX = 512
COAL_MAIN_MAX = 480
JOURNEY_MAX = 1290
TRIO_MAX = 640


def fit_max(im: Image.Image, max_side: int) -> Image.Image:
    w, h = im.size
    if max(w, h) <= max_side:
        return im
    scale = max_side / max(w, h)
    return im.resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.Resampling.LANCZOS)


def clean_black(im: Image.Image) -> Image.Image:
    im = im.convert("RGBA")
    px = im.load()
    w, h = im.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a < 8:
                px[x, y] = (0, 0, 0, 0)
            elif r < 12 and g < 12 and b < 12:
                px[x, y] = (0, 0, 0, 255)
    return im


def save_webp(im: Image.Image, path: str, quality: int = 92) -> None:
    im.save(path, "WEBP", quality=quality, method=6, lossless=False)


def save_jpg_rgb(im: Image.Image, path: str, quality: int = 88) -> None:
    rgb = Image.new("RGB", im.size, (0, 0, 0))
    if im.mode == "RGBA":
        rgb.paste(im, mask=im.split()[3])
    else:
        rgb = im.convert("RGB")
    rgb.save(path, "JPEG", quality=quality, optimize=True, progressive=True)


def save_png(im: Image.Image, path: str) -> None:
    im.save(path, "PNG", optimize=True, compress_level=9)


def export_coal_ball(src: str, base: str, fmt: str) -> None:
    im = clean_black(Image.open(src))
    out = os.path.join(ROOT, base + ".jpg")
    save_jpg_on_black(im, out, quality=90)
    print("coal", base, "->", os.path.getsize(out), "bytes")


def optimize_journey() -> None:
    path = os.path.join(ROOT, "match-journey.png")
    if not os.path.isfile(path):
        return
    im = clean_black(Image.open(path))
    im = fit_max(im, JOURNEY_MAX)
    save_png(im, path)
    print("journey ->", os.path.getsize(path), "bytes")


def optimize_trio(name: str) -> None:
    path = os.path.join(ROOT, name)
    if not os.path.isfile(path):
        return
    im = clean_black(Image.open(path))
    if "heart" in name:
        save_png(fit_max(im, TRIO_MAX), path)
        print("trio", name, "->", os.path.getsize(path), "bytes")
        return
    jpg_path = path.replace(".png", ".jpg")
    save_jpg_on_black(im, jpg_path, quality=91, max_side=TRIO_MAX)
    if path != jpg_path and os.path.isfile(path):
        os.remove(path)
    print("trio", os.path.basename(jpg_path), "->", os.path.getsize(jpg_path), "bytes")


def create_coal_main() -> None:
    src = os.path.join(ROOT, "coal-avatar-00.jpg")
    if not os.path.isfile(src):
        return
    im = fit_max(Image.open(src).convert("RGB"), COAL_MAIN_MAX)
    out = os.path.join(ROOT, "coal-main.jpg")
    im.save(out, "JPEG", quality=86, optimize=True, progressive=True)
    print("coal-main ->", os.path.getsize(out), "bytes")


def remove_junk_uploads() -> None:
    for name in list(os.listdir(ROOT)):
        if not name.lower().endswith((".png", ".jpg", ".jpeg", ".webp")):
            continue
        if name.startswith("上传失败原因分析"):
            os.remove(os.path.join(ROOT, name))
            print("deleted junk", name)
        # 清理旧格式冗余
        if name.startswith("coal-avatar-") and name.endswith(".png"):
            os.remove(os.path.join(ROOT, name))
            print("removed legacy", name)
        if name.endswith(".webp"):
            os.remove(os.path.join(ROOT, name))
            print("removed webp", name)


def report_size() -> None:
    assets = sum(
        os.path.getsize(os.path.join(ROOT, f))
        for f in os.listdir(ROOT)
        if os.path.isfile(os.path.join(ROOT, f))
    )
    mini = os.path.normpath(os.path.join(ROOT, ".."))
    total = sum(
        os.path.getsize(os.path.join(dp, f))
        for dp, _, fs in os.walk(mini)
        for f in fs
    )
    print("assets KB", round(assets / 1024, 1))
    print("miniprogram KB", round(total / 1024, 1), "(", round(total / 1024 / 1024, 2), "MB )")


def main() -> None:
    for upload_name, (base, fmt) in COAL_UPLOAD_MAP.items():
        src = os.path.join(ROOT, upload_name)
        if os.path.isfile(src):
            export_coal_ball(src, base, fmt)

    optimize_journey()
    for trio in ("match-trio-left.png", "match-trio-right.png", "match-trio-heart.png"):
        optimize_trio(trio)

    marker = os.path.join(ROOT, "map-marker.png")
    if os.path.isfile(marker):
        save_png(fit_max(Image.open(marker).convert("RGBA"), 64), marker)

    create_coal_main()
    remove_junk_uploads()
    report_size()


if __name__ == "__main__":
    main()
