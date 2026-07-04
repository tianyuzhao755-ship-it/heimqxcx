"""Compress match-trio ball images: high-quality JPG, mobile-safe, under 2MB budget."""
from __future__ import annotations

import os
from PIL import Image

ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), "..", "miniprogram", "assets"))
FILES = ("match-trio-left.jpg", "match-trio-right.jpg")
MAX_SIDE = 512
JPEG_QUALITY = 92


def fit_max(im: Image.Image, max_side: int) -> Image.Image:
    w, h = im.size
    if max(w, h) <= max_side:
        return im
    s = max_side / max(w, h)
    return im.resize((max(1, round(w * s)), max(1, round(h * s))), Image.Resampling.LANCZOS)


def save_jpg_on_black(im: Image.Image, path: str) -> None:
    im = im.convert("RGBA")
    bg = Image.new("RGB", im.size, (0, 0, 0))
    bg.paste(im, mask=im.split()[3])
    bg.save(path, "JPEG", quality=JPEG_QUALITY, optimize=True, progressive=True)


def main() -> None:
    for name in FILES:
        path = os.path.join(ROOT, name)
        if not os.path.isfile(path):
            print("skip missing", name)
            continue
        im = Image.open(path)
        print("in", name, im.size, im.mode, os.path.getsize(path))
        out = fit_max(im, MAX_SIDE)
        save_jpg_on_black(out, path)
        print("out", name, out.size, os.path.getsize(path), "bytes")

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
