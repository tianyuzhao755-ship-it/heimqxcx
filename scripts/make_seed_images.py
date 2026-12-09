from pathlib import Path
from PIL import Image, ImageEnhance

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src" / "assets" / "images"
OUT = ROOT / "scripts" / "seed-assets"
OUT.mkdir(parents=True, exist_ok=True)

SOURCES = {
    "camp": SRC / "camp_night_1782631223835.jpg",
    "board": SRC / "board_games_1782631238969.jpg",
    "jazz": SRC / "jazz_night_1782631253380.jpg",
}


def save_jpg(img: Image.Image, path: Path, quality=84):
    img = img.convert("RGB")
    img.save(path, "JPEG", quality=quality, optimize=True, progressive=True)


def cover(img: Image.Image) -> Image.Image:
    return img.resize((1200, 900), Image.LANCZOS)


def square(img: Image.Image, box=None) -> Image.Image:
    w, h = img.size
    if box:
        img = img.crop(box)
        w, h = img.size
    side = min(w, h)
    left = (w - side) // 2
    top = (h - side) // 2
    return img.crop((left, top, left + side, top + side)).resize((1000, 1000), Image.LANCZOS)


for key, src in SOURCES.items():
    base = Image.open(src)
    save_jpg(cover(base), OUT / f"{key}-cover.jpg", 86)

    w, h = base.size
    # 三张不同构图的“现场照片”
    save_jpg(square(base), OUT / f"{key}-album-1.jpg", 84)
    save_jpg(square(base, (0, 0, int(w * 0.66), h)), OUT / f"{key}-album-2.jpg", 84)
    save_jpg(square(base, (int(w * 0.34), 0, w, h)), OUT / f"{key}-album-3.jpg", 84)

    # 第四张做暖色胶片感
    warm = ImageEnhance.Color(base).enhance(1.12)
    warm = ImageEnhance.Brightness(warm).enhance(1.04)
    save_jpg(square(warm, (int(w * 0.1), int(h * 0.08), int(w * 0.92), int(h * 0.92))),
             OUT / f"{key}-album-4.jpg", 82)

print("done", OUT)
for p in sorted(OUT.glob("*.jpg")):
    print(p.name, p.stat().st_size)
