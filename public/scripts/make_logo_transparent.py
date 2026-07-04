#!/usr/bin/env python3
"""Chroma-key #FFC107 yellow background to transparency for meiqiu logo."""
from pathlib import Path

from PIL import Image

SRC = Path(
    r"C:\Users\Administrator\.cursor\projects\d-cursor-4\assets"
    r"\c__Users_Administrator_AppData_Roaming_Cursor_User_workspaceStorage_empty-window_images_______________2_-e6c09bd7-42a4-4f86-a3f1-2cdce4436cc7.png"
)
OUT_DIR = Path(__file__).resolve().parent.parent / "assets"
TARGET_Y = (255, 193, 7)  # #FFC107
TOLERANCE = 48


def is_checkerboard_bg(r: int, g: int, b: int) -> bool:
    """Remove white / light-gray checkerboard matte."""
    if r > 248 and g > 248 and b > 248:
        return True
    if abs(r - g) <= 8 and abs(g - b) <= 8 and 235 <= r <= 252:
        return True
    return False


def chroma_key(img: Image.Image) -> Image.Image:
    rgba = img.convert("RGBA")
    data = rgba.getdata()
    out = []
    for r, g, b, a in data:
        dr = abs(r - TARGET_Y[0])
        dg = abs(g - TARGET_Y[1])
        db = abs(b - TARGET_Y[2])
        is_yellow = (
            dr <= TOLERANCE
            and dg <= TOLERANCE
            and db <= TOLERANCE
            and r > 180
            and g > 140
            and b < 160
        )
        if is_yellow or is_checkerboard_bg(r, g, b):
            out.append((r, g, b, 0))
        else:
            out.append((r, g, b, 255))
    rgba.putdata(out)
    return rgba


def main() -> None:
    if not SRC.is_file():
        raise SystemExit(f"Source not found: {SRC}")
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    img = Image.open(SRC)
    transparent = chroma_key(img)
    logo_path = OUT_DIR / "logo-customer.png"
    transparent.save(logo_path, "PNG", optimize=True)
    print(f"Wrote {logo_path} ({logo_path.stat().st_size} bytes)")
    # Stats: count transparent pixels
    alpha = transparent.split()[3]
    total = alpha.size[0] * alpha.size[1]
    transparent_px = sum(1 for p in alpha.getdata() if p < 32)
    print(f"Transparent pixels: {transparent_px}/{total} ({100*transparent_px/total:.1f}%)")


if __name__ == "__main__":
    main()
