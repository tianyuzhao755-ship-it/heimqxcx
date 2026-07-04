"""Replace match-journey.png with new art: lossless PNG, retina width, pure-black edges."""
from __future__ import annotations

import os
import shutil
from PIL import Image

SRC = r"C:\Users\Administrator\.cursor\projects\d-cursor-5\assets\c__Users_Administrator_AppData_Roaming_Cursor_User_workspaceStorage_empty-window_images_image-7b03b14e-f979-4c58-8ea9-1b590862ccaa.png"
ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), "..", "miniprogram", "assets"))
OUT = os.path.join(ROOT, "match-journey.png")
BACKUP = os.path.join(ROOT, "match-journey.old.png")

# 超过此宽度才缩小；不放大，保留原图清晰度
MAX_W = 1290

LABEL_FILES = (
    "match-journey-label-top.png",
    "match-journey-label-left.png",
    "match-journey-label-right.png",
)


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
            elif r < 20 and g < 20 and b < 20 and max(r, g, b) - min(r, g, b) < 5:
                px[x, y] = (0, 0, 0, 255)
    return im


def fit_width(im: Image.Image, max_w: int) -> Image.Image:
    w, h = im.size
    if w <= max_w:
        return im
    scale = max_w / w
    return im.resize((max_w, max(1, round(h * scale))), Image.Resampling.LANCZOS)


def main() -> None:
    im = Image.open(SRC)
    print("source", im.size, im.mode)

    if os.path.isfile(OUT) and not os.path.isfile(BACKUP):
        shutil.copy2(OUT, BACKUP)

    out = clean_black(fit_width(im, MAX_W))
    out.save(OUT, "PNG", optimize=True, compress_level=9)
    print("saved", OUT, out.size, "bytes", os.path.getsize(OUT))

    for name in LABEL_FILES:
        path = os.path.join(ROOT, name)
        if os.path.isfile(path):
            os.remove(path)
            print("removed", name)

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
    print("aspect", round(out.size[0] / out.size[1], 6))


if __name__ == "__main__":
    main()
