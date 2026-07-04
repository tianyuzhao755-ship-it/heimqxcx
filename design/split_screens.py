"""Split composite UI showcase into individual screen PNGs for Figma."""
from __future__ import annotations

import statistics
from pathlib import Path

from PIL import Image

SOURCE = Path(
    r"C:\Users\Administrator\.cursor\projects\d-cursor-5\assets"
    r"\c__Users_Administrator_AppData_Roaming_Cursor_User_workspaceStorage_empty-window_images"
    r"_ChatGPT_Image_2026_6_29__09_22_59-31db0dc2-636d-4f8f-a90f-7e6415ce8430.png"
)
DESIGN_DIR = Path(__file__).resolve().parent
OUT_DIR = DESIGN_DIR / "screens"
MOBILE_DIR = DESIGN_DIR / "screens-mobile"

SCREEN_NAMES = [
    "01-首页",
    "02-周二匹配页",
    "03-匹配进行中页",
    "04-匹配成功页",
    "05-发现活动页",
    "06-活动详情页",
    "07-发布活动页",
    "08-个人主页页",
    "09-人格测试问题页",
    "10-人格测试结果页",
]

MOBILE_WIDTH = 375
MOBILE_HEIGHT = 812


def is_gap(value: float, std: float) -> bool:
    return std < 5 and (value > 55 or value < 15)


def gap_groups(length: int, axis: str, img: Image.Image) -> list[tuple[int, int]]:
    pixels = img.load()
    width, height = img.size
    indices: list[int] = []

    if axis == "x":
        for x in range(width):
            values = [(pixels[x, y][0] + pixels[x, y][1] + pixels[x, y][2]) / 3 for y in range(height)]
            mean, std = statistics.mean(values), statistics.pstdev(values)
            if is_gap(mean, std):
                indices.append(x)
    else:
        for y in range(height):
            values = [(pixels[x, y][0] + pixels[x, y][1] + pixels[x, y][2]) / 3 for x in range(width)]
            mean, std = statistics.mean(values), statistics.pstdev(values)
            if is_gap(mean, std):
                indices.append(y)

    if not indices:
        return []

    groups: list[tuple[int, int]] = []
    start = indices[0]
    prev = indices[0]
    for index in indices[1:]:
        if index - prev > 1:
            groups.append((start, prev + 1))
            start = index
        prev = index
    groups.append((start, prev + 1))
    return groups


def content_segments(gaps: list[tuple[int, int]], total: int, min_size: int) -> list[tuple[int, int]]:
    segments: list[tuple[int, int]] = []
    prev = 0
    for gap_start, gap_end in gaps:
        if gap_start - prev >= min_size:
            segments.append((prev, gap_start))
        prev = gap_end
    if total - prev >= min_size:
        segments.append((prev, total))
    return segments


def trim_uniform_border(img: Image.Image, margin_threshold: int = 235) -> Image.Image:
    pixels = img.load()
    width, height = img.size
    min_x, min_y = width, height
    max_x, max_y = 0, 0

    for y in range(height):
        for x in range(width):
            r, g, b = pixels[x, y]
            if (r + g + b) / 3 < margin_threshold:
                min_x = min(min_x, x)
                min_y = min(min_y, y)
                max_x = max(max_x, x)
                max_y = max(max_y, y)

    if max_x <= min_x or max_y <= min_y:
        return img
    return img.crop((min_x, min_y, max_x + 1, max_y + 1))


def fit_mobile(img: Image.Image) -> Image.Image:
    width, height = img.size
    scale = min(MOBILE_WIDTH / width, MOBILE_HEIGHT / height)
    resized = img.resize((round(width * scale), round(height * scale)), Image.Resampling.LANCZOS)
    canvas = Image.new("RGB", (MOBILE_WIDTH, MOBILE_HEIGHT), (0, 0, 0))
    offset_x = (MOBILE_WIDTH - resized.size[0]) // 2
    offset_y = (MOBILE_HEIGHT - resized.size[1]) // 2
    canvas.paste(resized, (offset_x, offset_y))
    return canvas


def main() -> None:
    img = Image.open(SOURCE).convert("RGB")
    width, height = img.size

    x_segments = content_segments(gap_groups(width, "x", img), width, min_size=120)
    y_segments = content_segments(gap_groups(height, "y", img), height, min_size=200)

    if len(x_segments) != 5 or len(y_segments) != 2:
        raise RuntimeError(f"Unexpected grid: {len(x_segments)}x{len(y_segments)} -> {x_segments}, {y_segments}")

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    MOBILE_DIR.mkdir(parents=True, exist_ok=True)

    index = 0
    for row_idx, (y0, y1) in enumerate(y_segments):
        for col_idx, (x0, x1) in enumerate(x_segments):
            crop = trim_uniform_border(img.crop((x0, y0, x1, y1)))
            name = SCREEN_NAMES[index]
            crop.save(OUT_DIR / f"{name}.png", optimize=True)
            fit_mobile(crop).save(MOBILE_DIR / f"{name}.png", optimize=True)
            print(f"{index + 1:02d} [{row_idx + 1},{col_idx + 1}] raw={crop.size} -> {name}.png")
            index += 1

    print(f"\nSaved {index} screens")


if __name__ == "__main__":
    main()
