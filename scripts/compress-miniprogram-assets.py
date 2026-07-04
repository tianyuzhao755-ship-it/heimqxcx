"""Compress miniprogram assets to fit main package under 2MB."""
from __future__ import annotations

import os
from PIL import Image

ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), "..", "miniprogram", "assets"))


def fit_max(im: Image.Image, max_side: int) -> Image.Image:
    w, h = im.size
    if max(w, h) <= max_side:
        return im
    scale = max_side / max(w, h)
    return im.resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.Resampling.LANCZOS)


def clean_journey_black(im: Image.Image) -> Image.Image:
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


def main() -> None:
    for name in list(os.listdir(ROOT)):
        if name.startswith("上传失败原因分析"):
            os.remove(os.path.join(ROOT, name))
            print("deleted", name)

    journey = os.path.join(ROOT, "match-journey.png")
    if os.path.isfile(journey):
        im = clean_journey_black(Image.open(journey))
        im = fit_max(im, 1290)
        im.save(journey, "PNG", optimize=True, compress_level=9)

    total = sum(
        os.path.getsize(os.path.join(ROOT, f))
        for f in os.listdir(ROOT)
        if os.path.isfile(os.path.join(ROOT, f))
    )
    print("assets KB", round(total / 1024, 1))


if __name__ == "__main__":
    main()
