"""Convert WebP assets to PNG/JPG for WeChat mobile compatibility."""
from __future__ import annotations

import os
from PIL import Image

ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), "..", "miniprogram", "assets"))


def save_png(im: Image.Image, path: str) -> None:
    im.save(path, "PNG", optimize=True, compress_level=9)


def save_jpg_on_black(im: Image.Image, path: str, quality: int = 90) -> None:
    im = im.convert("RGBA")
    bg = Image.new("RGB", im.size, (0, 0, 0))
    bg.paste(im, mask=im.split()[3])
    bg.save(path, "JPEG", quality=quality, optimize=True, progressive=True)


def convert_webp_to_png(webp_name: str, png_name: str | None = None) -> None:
    src = os.path.join(ROOT, webp_name)
    if not os.path.isfile(src):
        return
    png_name = png_name or webp_name.replace(".webp", ".png")
    dst = os.path.join(ROOT, png_name)
    im = Image.open(src)
    save_png(im.convert("RGBA"), dst)
    os.remove(src)
    print("png", png_name, round(os.path.getsize(dst) / 1024, 1), "KB")


def main() -> None:
    for i in range(1, 8):
        convert_webp_to_png(f"coal-avatar-0{i}.webp", f"coal-avatar-0{i}.png")

    convert_webp_to_png("match-trio-left.webp", "match-trio-left.png")
    convert_webp_to_png("match-trio-right.webp", "match-trio-right.png")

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
    print("miniprogram MB", round(total / 1024 / 1024, 2))


if __name__ == "__main__":
    main()
