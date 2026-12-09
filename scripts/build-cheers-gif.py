"""
把「碰杯.gif」（纸白底 + 黑色墨线插画）处理成**透明底高清晰度**版本，
使它能直接叠在小程序米黄背景（#FFF6E8）上而不出现矩形白边，并且足够锐利。

背景：2026-12-08 用户反馈「碰杯动画清晰度太模糊了，修复清晰度，修复乱码」。
原因有两个：
  1. 原图 508×337 的画布里，插画内容只占 459×165（上下各有大量空白），
     真正画到页面上的墨线只有几百像素高，再被缩放 → 细节糊掉。
  2. 旧脚本把 alpha 直接按 `255 - 亮度` 写死成 0/255 两档，
     等于把抗锯齿边缘全部压成硬边（1-bit），墨线边缘出现锯齿与「乱码」感。

处理方式：
  1. **裁掉空白**：按内容 bbox 裁剪，每一帧都按同一 bbox 裁，动画不会抖。
  2. **保留抗锯齿**：alpha 用一条平滑曲线映射亮度，
     保留中间灰阶（不再压成 0/255），墨线边缘平滑。
  3. **统一墨色**：墨色跟随小程序 --page-text（#3D2A1F 暖褐），
     在米黄底上是同色系，不显脏。
  4. **2 倍超采样**：先按 2× 渲染再缩小，得到更干净的边缘。

用法: python scripts/build-cheers-gif.py
"""
import os
from PIL import Image

SRC = r"D:\办公\嘿煤球材料\ui\碰杯.gif"
DST = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "miniprogram", "packageFriday", "assets", "cheers-toast.gif",
)

INK = (61, 42, 31)      # #3D2A1F —— 与小程序 --page-text 同色
INK_WARM = (92, 40, 34)  # 深墨带一点暖红，接近 accent

# 亮度阈值：低于该亮度视为纯墨，高于该亮度视为纸底
PAPER_LUM = 232
INK_LUM = 30
# 2 倍超采样（相对原始像素），再缩回原尺寸 → 边缘更干净
SUPERSAMPLE = 2


def luminance(r, g, b):
    return (r * 299 + g * 587 + b * 114) // 1000


def content_bbox(frames, w, h, thresh=200):
    """墨色像素的包围盒（所有帧取并集，避免动画裁剪抖动）"""
    minx, miny, maxx, maxy = w, h, -1, -1
    for rgb in frames:
        px = rgb.load()
        for y in range(h):
            for x in range(w):
                r, g, b = px[x, y]
                if luminance(r, g, b) < thresh:
                    if x < minx:
                        minx = x
                    if x > maxx:
                        maxx = x
                    if y < miny:
                        miny = y
                    if y > maxy:
                        maxy = y
    if maxx < 0:
        return 0, 0, w, h
    return minx, miny, maxx + 1, maxy + 1


def build():
    im = Image.open(SRC)
    frames_rgb = []
    durations = []
    for i in range(im.n_frames):
        im.seek(i)
        durations.append(im.info.get("duration", 180) or 180)
        frames_rgb.append(im.convert("RGB").copy())

    w, h = frames_rgb[0].size
    box = content_bbox(frames_rgb, w, h)
    print("source canvas: %dx%d, content bbox: %s" % (w, h, box))

    cw = box[2] - box[0]
    ch = box[3] - box[1]

    out_frames = []
    for rgb in frames_rgb:
        cropped = rgb.crop(box)

        # 超采样：放大再缩小，得到更干净的抗锯齿边缘
        big = cropped.resize(
            (cw * SUPERSAMPLE, ch * SUPERSAMPLE), Image.LANCZOS
        )
        bw, bh = big.size
        src_px = big.load()

        out = Image.new("RGBA", (bw, bh), (0, 0, 0, 0))
        dst_px = out.load()

        span = float(PAPER_LUM - INK_LUM)
        for y in range(bh):
            for x in range(bw):
                r, g, b = src_px[x, y]
                lum = luminance(r, g, b)
                if lum >= PAPER_LUM:
                    # 纸底 → 完全透明
                    continue
                # 平滑的 alpha 曲线：保留中间灰阶（抗锯齿），不再压成硬边
                t = (PAPER_LUM - lum) / span
                if t < 0:
                    t = 0.0
                elif t > 1:
                    t = 1.0
                # gamma 提升，让细笔画不至于被削得太淡
                t = t ** 0.85
                a = int(round(t * 255))
                if a <= 3:
                    continue
                # 墨色：小程序暖褐墨，浓墨偏暖红
                k = t * 0.55
                col = (
                    int(INK[0] + (INK_WARM[0] - INK[0]) * k),
                    int(INK[1] + (INK_WARM[1] - INK[1]) * k),
                    int(INK[2] + (INK_WARM[2] - INK[2]) * k),
                )
                dst_px[x, y] = (col[0], col[1], col[2], a)

        out_frames.append(out)

    # 缩回原始内容尺寸（已超采样 2×，此处缩小 = 更锐的边缘）
    out_frames = [
        f.resize((cw, ch), Image.LANCZOS) for f in out_frames
    ]

    out_frames[0].save(
        DST,
        save_all=True,
        append_images=out_frames[1:],
        duration=durations,
        loop=0,
        transparency=0,
        disposal=2,
        optimize=True,
    )
    size = os.path.getsize(DST)
    print("saved:", DST)
    print("frames: %d  size: %.1f KB  canvas: %dx%d" % (len(out_frames), size / 1024, cw, ch))


if __name__ == "__main__":
    build()
