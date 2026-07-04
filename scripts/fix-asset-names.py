"""Rename Chinese asset filenames to ASCII and restore avatar PNGs for device compatibility."""
import os
import shutil
from PIL import Image

ASSETS = os.path.normpath(
    os.path.join(os.path.dirname(__file__), "..", "miniprogram", "assets")
)

RENAMES = {
    "左.webp": "match-trio-left.webp",
    "右.webp": "match-trio-right.webp",
    "心.png": "match-trio-heart.png",
}


def main() -> None:
    for old, new in RENAMES.items():
        src = os.path.join(ASSETS, old)
        dst = os.path.join(ASSETS, new)
        if os.path.isfile(src):
            if os.path.isfile(dst):
                os.remove(dst)
            shutil.move(src, dst)
            print("renamed", old, "->", new)
        elif not os.path.isfile(dst):
            print("missing", old)

    for i in range(1, 8):
        webp = os.path.join(ASSETS, f"coal-avatar-0{i}.webp")
        png = os.path.join(ASSETS, f"coal-avatar-0{i}.png")
        if os.path.isfile(webp):
            im = Image.open(webp).convert("RGBA")
            im.save(png, "PNG", optimize=True, compress_level=9)
            print("png", os.path.basename(png), os.path.getsize(png))


if __name__ == "__main__":
    main()
