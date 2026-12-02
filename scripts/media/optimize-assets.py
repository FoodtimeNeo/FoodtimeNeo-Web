#!/usr/bin/env python3
"""
统一静态图片压缩与 WebP 转换工具（与 src/utils/mediaPolicy.js 分档规范保持一致）。

用法：
    npm run media:optimize
    python scripts/media/optimize-assets.py [--dry-run]

规则：
- 仅处理 src/ 中实际引用且位于 src/assets/images/ 下的超限位图（跳过 campus-map/ 与 80KB 以下小图标）。
- 自动应用 EXIF 旋转方向（exif_transpose）并保留 PNG 透明通道。
- 按目录分档缩放并转为高质量 WebP，删除已被替代的旧原图并同步更新 src/ 中的引用路径。
"""
import argparse
import os
import re
import sys
from pathlib import Path

try:
    from PIL import Image, ImageOps
except ImportError:
    sys.stderr.write("缺少 Pillow 依赖，请先安装：pip install pillow\n")
    sys.exit(1)

PROJECT_ROOT = Path(__file__).resolve().parents[2]
SRC_DIR = PROJECT_ROOT / "src"
IMAGES_DIR = SRC_DIR / "assets" / "images"

# 与 src/utils/mediaPolicy.js 的 staticAssets.sourceTiers 保持一致
SOURCE_TIERS = {
    "dishs": (1080, 82),
    "canteen": (960, 82),
    "stalls": (1080, 82),
    "decoration": (600, 84),
    "decoration02": (800, 84),
}
DEFAULT_TIER = (1080, 82)
MIN_OPTIMIZE_BYTES = 80 * 1024
MAX_WEBP_BYTES = 256 * 1024
CODE_EXTENSIONS = (".js", ".vue", ".css", ".scss")
RASTER_EXTENSIONS = (".png", ".jpg", ".jpeg", ".webp")


def find_referenced_images() -> set[str]:
    """返回 src/ 中实际引用的相对 src/assets/images/ 路径集合（POSIX 风格）。"""
    found: set[str] = set()
    pattern = re.compile(r"(?:assets/|\.\./)images/([^\'\"\)\s]+)")
    for dirpath, _, filenames in os.walk(SRC_DIR):
        for name in filenames:
            if not name.endswith(CODE_EXTENSIONS):
                continue
            text = (Path(dirpath) / name).read_text(encoding="utf-8", errors="ignore")
            for match in pattern.findall(text):
                if match.lower().endswith(RASTER_EXTENSIONS):
                    found.add(match)
    return found


def tier_for(rel_under_images: str) -> tuple[int, int]:
    top = rel_under_images.split("/", 1)[0]
    return SOURCE_TIERS.get(top, DEFAULT_TIER)


def optimize(dry_run: bool = False) -> int:
    referenced = sorted(find_referenced_images())
    renames: dict[str, str] = {}
    total_before = 0
    total_after = 0
    changed = 0

    for rel in referenced:
        src_path = IMAGES_DIR / Path(rel)
        if not src_path.is_file():
            continue
        before = src_path.stat().st_size
        ext = src_path.suffix.lower()
        if ext == ".webp" and before <= MAX_WEBP_BYTES:
            continue
        if before < MIN_OPTIMIZE_BYTES:
            continue

        max_edge, quality = tier_for(rel)
        new_rel = str(Path(rel).with_suffix(".webp")).replace("\\", "/")
        dst_path = IMAGES_DIR / Path(new_rel)

        with Image.open(src_path) as im:
            im = ImageOps.exif_transpose(im)
            has_alpha = im.mode in ("RGBA", "LA") or (
                im.mode == "P" and "transparency" in im.info
            )
            im = im.convert("RGBA" if has_alpha else "RGB")
            if max(im.size) > max_edge:
                im.thumbnail((max_edge, max_edge), Image.Resampling.LANCZOS)
            if dry_run:
                print(f"[DRY-RUN] {rel} ({before/1024:.1f} KB) -> {new_rel} (max {max_edge}px q={quality})")
                continue
            tmp_path = dst_path.with_suffix(".webp.tmp")
            im.save(tmp_path, format="WEBP", quality=quality, method=6)

        after = tmp_path.stat().st_size
        if after < before or ext != ".webp":
            os.replace(tmp_path, dst_path)
            if ext != ".webp":
                src_path.unlink()
                renames[rel] = new_rel
            total_before += before
            total_after += after
            changed += 1
            pct = (1 - after / before) * 100
            print(f"{before/1024:8.1f} KB -> {after/1024:6.1f} KB (-{pct:5.1f}%)  images/{new_rel}")
        else:
            tmp_path.unlink()

    if dry_run:
        return 0

    updated_files: list[str] = []
    if renames:
        for dirpath, _, filenames in os.walk(SRC_DIR):
            for name in filenames:
                if not name.endswith(CODE_EXTENSIONS):
                    continue
                path = Path(dirpath) / name
                text = path.read_text(encoding="utf-8")
                original = text
                for old_rel, new_rel in renames.items():
                    text = text.replace(f"images/{old_rel}", f"images/{new_rel}")
                if text != original:
                    path.write_text(text, encoding="utf-8", newline="\n")
                    updated_files.append(str(path.relative_to(PROJECT_ROOT)))

    if changed:
        print(
            f"优化完成：{changed} 张图片，{total_before/1024/1024:.2f} MB -> {total_after/1024/1024:.2f} MB"
            f"（减少 {(1 - total_after/total_before)*100:.1f}%）"
        )
        if updated_files:
            print("已更新引用文件：", ", ".join(updated_files))
    else:
        print("所有引用中的静态图片均已符合压缩规范，无需处理。")
    return 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="FoodtimeNeo 静态图片 WebP 统一优化工具")
    parser.add_argument("--dry-run", action="store_true", help="仅预览待压缩图片，不写入磁盘")
    args = parser.parse_args()
    raise SystemExit(optimize(dry_run=args.dry_run))
