"""Compress match-trio balls: PNG with alpha preserved, no black background."""
from __future__ import annotations

import os
from PIL import Image

ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), "..", "miniprogram", "assets"))
SOURCES = ("match-trio-left.jpg", "match-trio-right.jpg")
OUT_NAMES = ("match-trio-left.png", "match-trio-right.png")
MAX_SIDE = 512


def fit_max(im: Image.Image, max_side: int) -> Image.Image:
    w, h = im.size
    if max(w, h) <= max_side:
        return im
    s = max_side / max(w, h)
    return im.resize((max(1, round(w * s)), max(1, round(h * s))), Image.Resampling.LANCZOS)


def save_png_rgba(im: Image.Image, path: str) -> None:
    im.convert("RGBA").save(path, "PNG", optimize=True, compress_level=9)


def main() -> None:
    for src_name, out_name in zip(SOURCES, OUT_NAMES):
        src = os.path.join(ROOT, src_name)
        if not os.path.isfile(src):
            alt = os.path.join(ROOT, out_name)
            if os.path.isfile(alt):
                src = alt
                src_name = out_name
            else:
                print("skip missing", src_name)
                continue

        im = Image.open(src).convert("RGBA")
        print("in", src_name, im.size, os.path.getsize(src))
        out_im = fit_max(im, MAX_SIDE)
        out = os.path.join(ROOT, out_name)
        save_png_rgba(out_im, out)
        print("out", out_name, out_im.size, os.path.getsize(out))

        if src_name != out_name and os.path.isfile(src):
            os.remove(src)
            print("removed", src_name)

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
