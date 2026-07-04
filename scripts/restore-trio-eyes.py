from PIL import Image, ImageDraw
import os
from collections import deque

BASE = os.path.join(os.path.dirname(__file__), "..", "miniprogram", "assets")

LEFT_FILE = "左.png"
RIGHT_FILE = "右.png"


def remove_large_white_blobs(im, min_size=380):
    im = im.convert("RGBA")
    w, h = im.size
    px = im.load()
    seen = set()
    removed = 0
    for y in range(h):
        for x in range(w):
            if (x, y) in seen:
                continue
            r, g, b, a = px[x, y]
            if not (a > 200 and min(r, g, b) > 215):
                continue
            q = deque([(x, y)])
            comp = []
            local_seen = set()
            while q:
                cx, cy = q.popleft()
                if (cx, cy) in local_seen:
                    continue
                local_seen.add((cx, cy))
                seen.add((cx, cy))
                cr, cg, cb, ca = px[cx, cy]
                if ca > 200 and min(cr, cg, cb) > 215:
                    comp.append((cx, cy))
                    for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
                        if 0 <= nx < w and 0 <= ny < h and (nx, ny) not in local_seen:
                            q.append((nx, ny))
            if len(comp) >= min_size:
                for cx, cy in comp:
                    px[cx, cy] = (0, 0, 0, 0)
                    removed += 1
    return im, removed


def can_paint_eye(px, x, y):
    r, g, b, a = px[x, y]
    if a < 120:
        return True
    if a > 180 and max(r, g, b) < 58:
        return True
    return False


def fill_ellipse(im, cx, cy, rx, ry, fill, predicate):
    px = im.load()
    w, h = im.size
    for y in range(max(0, cy - ry - 1), min(h, cy + ry + 2)):
        for x in range(max(0, cx - rx - 1), min(w, cx + rx + 2)):
            if ((x - cx) / max(rx, 1)) ** 2 + ((y - cy) / max(ry, 1)) ** 2 <= 1:
                if predicate(px, x, y):
                    px[x, y] = fill


def paint_eyes(im, side):
    w, h = im.size
    if side == "left":
        specs = [
            (0.695, 0.305, 0.078, 0.090, 0.018, 0.004, 0.020),
            (0.765, 0.405, 0.074, 0.086, 0.018, 0.004, 0.019),
        ]
        pupil_shift = (10, 3)
    else:
        specs = [
            (0.305, 0.315, 0.052, 0.060, 0.012, 0.004, 0.014),
            (0.235, 0.405, 0.050, 0.058, 0.012, 0.004, 0.013),
        ]
        pupil_shift = (-10, 3)

    for cx_r, cy_r, rx_r, ry_r, _, _, pr_r in specs:
        cx = int(w * cx_r)
        cy = int(h * cy_r)
        rx = max(8, int(w * rx_r))
        ry = max(8, int(h * ry_r))
        fill_ellipse(im, cx, cy, rx, ry, (255, 255, 255, 255), can_paint_eye)
        pr = max(5, int(w * pr_r))
        pcx = cx + pupil_shift[0]
        pcy = cy + pupil_shift[1]
        fill_ellipse(im, pcx, pcy, pr, pr, (12, 12, 12, 255), lambda px, x, y: True)

    return im


def restore_ball(path, side):
    im = Image.open(path).convert("RGBA")
    im, removed = remove_large_white_blobs(im)
    im = paint_eyes(im, side)
    im.save(path, "PNG")
    px = im.load()
    w, h = im.size
    white = sum(1 for y in range(h) for x in range(w) if px[x, y][3] > 200 and min(px[x, y][:3]) > 200)
    print("fixed:", path, side, "removed_white", removed, "eye_white", white)


def fix_coal_avatar(path):
    im = Image.open(path).convert("RGBA")
    im, removed = remove_large_white_blobs(im, min_size=320)
    if removed:
        im.save(path, "PNG")
        print("cleaned avatar:", path, removed)


if __name__ == "__main__":
    restore_ball(os.path.join(BASE, LEFT_FILE), "left")
    restore_ball(os.path.join(BASE, RIGHT_FILE), "right")
    for name in os.listdir(BASE):
        if name.startswith("coal-avatar-") and name.endswith(".png"):
            fix_coal_avatar(os.path.join(BASE, name))
