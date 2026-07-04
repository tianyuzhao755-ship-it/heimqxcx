"""Re-export assets as JPG/PNG for mobile compatibility, under 2MB total."""
from __future__ import annotations

import os
from PIL import Image

ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), "..", "miniprogram", "assets"))
AVATAR_MAX = 512
TRIO_MAX = 480


def fit_max(im: Image.Image, max_side: int) -> Image.Image:
    w, h = im.size
    if max(w, h) <= max_side:
        return im
    s = max_side / max(w, h)
    return im.resize((max(1, round(w * s)), max(1, round(h * s))), Image.Resampling.LANCZOS)


def save_jpg_on_black(im: Image.Image, path: str, quality: int = 90) -> None:
    im = fit_max(im.convert("RGBA"), AVATAR_MAX if "coal-avatar" in path else TRIO_MAX)
    bg = Image.new("RGB", im.size, (0, 0, 0))
    bg.paste(im, mask=im.split()[3])
    bg.save(path, "JPEG", quality=quality, optimize=True, progressive=True)


def png_to_jpg(png_name: str, jpg_name: str | None = None, quality: int = 90) -> None:
    src = os.path.join(ROOT, png_name)
    if not os.path.isfile(src):
        return
    jpg_name = jpg_name or png_name.replace(".png", ".jpg")
    dst = os.path.join(ROOT, jpg_name)
    save_jpg_on_black(Image.open(src), dst, quality=quality)
    os.remove(src)
    print("jpg", jpg_name, round(os.path.getsize(dst) / 1024, 1), "KB")


def main() -> None:
    for i in range(1, 8):
        png_to_jpg(f"coal-avatar-0{i}.png", f"coal-avatar-0{i}.jpg", quality=90)

    png_to_jpg("match-trio-left.png", "match-trio-left.jpg", quality=91)
    png_to_jpg("match-trio-right.png", "match-trio-right.jpg", quality=91)

    # 清理残留 webp
    for name in list(os.listdir(ROOT)):
        if name.endswith(".webp"):
            os.remove(os.path.join(ROOT, name))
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


if __name__ == "__main__":
    main()
