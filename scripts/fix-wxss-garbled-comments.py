"""
修复 matching.wxss 里被编码破坏的中文注释（历史上被写成了 `???`）。

只动注释行，不碰任何样式规则。
用法: python scripts/fix-wxss-garbled-comments.py
"""
import io
import os

PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "miniprogram", "packageFriday", "pages", "matching", "matching.wxss",
)

# 用「注释所在行 → 紧随其后的选择器」来定位，避免行号漂移
FIXES = {
    ".matching-page.enroll-mode .match-enroll-wrap {":
        "  /* 报名页：允许 100vh + overflow:hidden（结果页才锁定高度，避免报名表单被裁） */",
    ".match-unseat-wrap {":
        "/* 未配对 / 无人可约的兜底页 */",
    ".match-trio-stage {":
        "/* 报名页三个煤球轨道动画（trio） */",
    ".match-enroll-wrap {":
        "/* 报名页外层容器 */",
    ".match-journey-stage {":
        "/* 报名页三层椭圆轨道舞台 */",
    ".matching-page.theme-yellow .match-journey-stage,":
        "  /* 轨道底图：提亮 + 轻微增饱和，弱化素材本身的灰度 */",
    ".match-cycle-block {":
        "/* 本期配对信息（座位号） */",
    ".match-enrolled-seat {":
        "/* 已报名时的座位号卡片 */",
    ".match-coal-blob {":
        "/* 轨道上的煤球光斑 */",
    ".match-bottom-dock {":
        "/* 底部固定操作条 / 悬浮按钮 */",
    ".match-auto-card {":
        "/* 自动报名提示卡 */",
    ".match-action-btn.is-muted {":
        "  /* 按钮置灰时不可点：tap 无响应，toast 也别弹；pointer-events:none */",
    ".match-unseat-seat {":
        "/* 未配对兜底页的座位号卡片 */",
}


def main():
    with io.open(PATH, "r", encoding="utf-8") as f:
        lines = f.read().split("\n")

    changed = 0
    for i, line in enumerate(lines):
        if "???" not in line:
            continue
        # 往后找下一条规则选择器
        target = None
        for j in range(i + 1, min(len(lines), i + 15)):
            s = lines[j].strip()
            if s.startswith(".") or s.startswith("@") or s.startswith(":"):
                target = s
                break
        if target in FIXES:
            lines[i] = FIXES[target]
            changed += 1
        else:
            print("WARN no mapping for line %d (next rule: %s)" % (i + 1, target))

    with io.open(PATH, "w", encoding="utf-8", newline="") as f:
        f.write("\n".join(lines))

    print("fixed lines:", changed)

    with io.open(PATH, "r", encoding="utf-8") as f:
        rest = [n for n, l in enumerate(f.read().split("\n"), 1) if "???" in l]
    print("remaining garbled lines:", rest)


if __name__ == "__main__":
    main()
