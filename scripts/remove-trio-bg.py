from PIL import Image
import os
from collections import deque

BASE = os.path.join(os.path.dirname(__file__), "..", "miniprogram", "assets")


def color_dist(c1, c2):
    return sum(abs(int(a) - int(b)) for a, b in zip(c1[:3], c2[:3]))


def is_light_bg(r, g, b, tolerance=42):
    if min(r, g, b) >= 178 and max(r, g, b) <= 255:
        return True
    if abs(r - g) <= 8 and abs(g - b) <= 8 and min(r, g, b) >= 160:
        return True
    return False


def flood_light_edges(im, tolerance=42):
    im = im.convert("RGBA")
    w, h = im.size
    px = im.load()
    visited = set()
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if (x, y) not in visited:
                r, g, b, a = px[x, y]
                if a > 0 and is_light_bg(r, g, b, tolerance):
                    q.append((x, y))
                    visited.add((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if (x, y) not in visited:
                r, g, b, a = px[x, y]
                if a > 0 and is_light_bg(r, g, b, tolerance):
                    q.append((x, y))
                    visited.add((x, y))
    while q:
        x, y = q.popleft()
        r, g, b, a = px[x, y]
        px[x, y] = (r, g, b, 0)
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < w and 0 <= ny < h and (nx, ny) not in visited:
                nr, ng, nb, na = px[nx, ny]
                if na > 0 and is_light_bg(nr, ng, nb, tolerance):
                    visited.add((nx, ny))
                    q.append((nx, ny))
    return im, len(visited)


def scrub_light_islands(im, min_channel=175):
    im = im.convert("RGBA")
    px = im.load()
    w, h = im.size
    count = 0
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            if min(r, g, b) >= min_channel and abs(r - g) <= 10 and abs(g - b) <= 10:
                px[x, y] = (r, g, b, 0)
                count += 1
    return im, count


def scrub_bottom_light(im, ratio=0.22, min_channel=150):
    im = im.convert("RGBA")
    px = im.load()
    w, h = im.size
    y0 = int(h * (1 - ratio))
    count = 0
    for y in range(y0, h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            if min(r, g, b) >= min_channel:
                px[x, y] = (r, g, b, 0)
                count += 1
    return im, count


def trim_alpha(im, pad=2):
    im = im.convert("RGBA")
    bbox = im.getbbox()
    if not bbox:
        return im
    x0, y0, x1, y1 = bbox
    x0 = max(0, x0 - pad)
    y0 = max(0, y0 - pad)
    x1 = min(im.size[0], x1 + pad)
    y1 = min(im.size[1], y1 + pad)
    return im.crop((x0, y0, x1, y1))


def remove_black(path, threshold=60):
    im = Image.open(path).convert("RGBA")
    px = im.load()
    w, h = im.size
    count = 0
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if r <= threshold and g <= threshold and b <= threshold:
                px[x, y] = (r, g, b, 0)
                count += 1
    im.save(path, "PNG")
    print("black removed:", path, count, "pixels")


def trim_coal_bottom(im, min_dark=35, pad=10):
    im = im.convert("RGBA")
    w, h = im.size
    px = im.load()
    last_y = 0
    for y in range(h):
        dark = 0
        for x in range(w):
            r, g, b, a = px[x, y]
            if a > 20 and max(r, g, b) < 115:
                dark += 1
        if dark >= min_dark:
            last_y = y
    cut = min(h, last_y + pad)
    cropped = im.crop((0, 0, w, cut))
    px2 = cropped.load()
    cw, ch = cropped.size
    fringe_start = max(0, ch - int(ch * 0.18))
    for y in range(fringe_start, ch):
        for x in range(cw):
            r, g, b, a = px2[x, y]
            if a == 0:
                continue
            if min(r, g, b) >= 95 and max(r, g, b) <= 219:
                px2[x, y] = (r, g, b, 0)
    return trim_alpha(cropped, pad=2)


def clean_ball(path):
    im = Image.open(path).convert("RGBA")
    im, n1 = flood_light_edges(im, tolerance=44)
    im, n3 = scrub_bottom_light(im, ratio=0.3, min_channel=165)
    im = trim_coal_bottom(im, min_dark=35, pad=8)
    im.save(path, "PNG")
    print("cleaned:", path, "edge", n1, "bottom", n3, "size", im.size)


if __name__ == "__main__":
    clean_ball(os.path.join(BASE, "左.png"))
    clean_ball(os.path.join(BASE, "右.png"))
    remove_black(os.path.join(BASE, "心.png"), threshold=60)
