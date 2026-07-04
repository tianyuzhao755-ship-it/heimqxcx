"""Sharpen journey handwritten labels: extract yellow text layers + clean base."""
from __future__ import annotations

import os
from PIL import Image, ImageFilter, ImageEnhance

ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), "..", "miniprogram", "assets"))
SRC = os.path.join(ROOT, "match-journey.png")

# 1290×891 设计稿上的文字区域（含少量边距）
TEXT_REGIONS = {
    "match-journey-label-top.png": (298, 69, 1146, 381),
    "match-journey-label-left.png": (174, 609, 579, 724),
    "match-journey-label-right.png": (575, 544, 1188, 841),
}

LABEL_UPSCALE = 2
SHARPEN = ImageFilter.UnsharpMask(radius=1.0, percent=180, threshold=1)


def is_yellow_text(r: int, g: int, b: int, a: int) -> bool:
    return a >= 160 and r > 145 and g > 105 and b < 145 and r > b + 15


def extract_label_layer(im: Image.Image, box: tuple[int, int, int, int]) -> Image.Image:
    x0, y0, x1, y1 = box
    pad = 6
    w, h = im.size
    crop = im.crop(
        (
            max(0, x0 - pad),
            max(0, y0 - pad),
            min(w, x1 + pad),
            min(h, y1 + pad),
        )
    ).convert("RGBA")
    px = crop.load()
    cw, ch = crop.size
    for y in range(ch):
        for x in range(cw):
            r, g, b, a = px[x, y]
            if is_yellow_text(r, g, b, a):
                px[x, y] = (r, g, b, 255)
            else:
                px[x, y] = (0, 0, 0, 0)
    return crop


def sharpen_label(layer: Image.Image) -> Image.Image:
    w, h = layer.size
    up = layer.resize((w * LABEL_UPSCALE, h * LABEL_UPSCALE), Image.Resampling.LANCZOS)
    up = up.filter(SHARPEN)
    up = up.filter(ImageFilter.UnsharpMask(radius=0.5, percent=120, threshold=2))
    up = ImageEnhance.Contrast(up).enhance(1.05)
    px = up.load()
    uw, uh = up.size
    for y in range(uh):
        for x in range(uw):
            r, g, b, a = px[x, y]
            if a < 96:
                px[x, y] = (0, 0, 0, 0)
            else:
                px[x, y] = (r, g, b, 255)
    return up


def clean_base_text(im: Image.Image) -> Image.Image:
    out = im.copy().convert("RGBA")
    px = out.load()
    w, h = out.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if is_yellow_text(r, g, b, a):
                px[x, y] = (0, 0, 0, 255)
    return out


def enhance_base(im: Image.Image) -> Image.Image:
    im = im.filter(ImageFilter.UnsharpMask(radius=0.8, percent=115, threshold=4))
    return im


def norm_box(box: tuple[int, int, int, int], w: int, h: int) -> dict[str, str]:
    x0, y0, x1, y1 = box
    pad = 6
    x0 = max(0, x0 - pad)
    y0 = max(0, y0 - pad)
    x1 = min(w, x1 + pad)
    y1 = min(h, y1 + pad)
    return {
        "left": f"{x0 / w * 100:.4f}%",
        "top": f"{y0 / h * 100:.4f}%",
        "width": f"{(x1 - x0) / w * 100:.4f}%",
        "height": f"{(y1 - y0) / h * 100:.4f}%",
    }


def main() -> None:
    im = Image.open(SRC).convert("RGBA")
    w, h = im.size

    base = enhance_base(clean_base_text(im))
    base.save(SRC, "PNG", optimize=True, compress_level=9)
    print("base", SRC, os.path.getsize(SRC))

    layout = {}
    for filename, box in TEXT_REGIONS.items():
        layer = extract_label_layer(im, box)
        sharp = sharpen_label(layer)
        out = os.path.join(ROOT, filename)
        sharp.save(out, "PNG", optimize=True, compress_level=9)
        layout[filename] = norm_box(box, w, h)
        print("label", filename, sharp.size, os.path.getsize(out))

    # 输出布局供 CSS 参考
    for name, rect in layout.items():
        print(name, rect)


if __name__ == "__main__":
    main()
