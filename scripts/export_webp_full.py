#!/usr/bin/env python3
"""
Incremental high-resolution transparent WebP exporter for static hosting (e.g. Firebase Hosting).
Preserves RGBA alpha cutouts while reducing raw 200-DPI PNG payloads by ~5-7x.

Usage:
  python3 scripts/export_webp_full.py --media-dir <path> --out-dir <path> [--max-edge 1800] [--quality 90]
"""

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from PIL import Image, features

SUPPORTED_EXTS = {".png", ".jpg", ".jpeg", ".webp"}


def export_one(src: Path, dst: Path, max_edge: int, quality: int, use_webp: bool) -> str:
    if dst.exists() and dst.stat().st_mtime >= src.stat().st_mtime and dst.stat().st_size > 0:
        return "skipped"

    with Image.open(src) as img:
        if img.mode not in ("RGBA", "RGB"):
            img = img.convert("RGBA")
        w, h = img.size
        if max(w, h) > max_edge:
            img = img.copy()
            img.thumbnail((max_edge, max_edge), Image.Resampling.LANCZOS)
        tmp = dst.with_suffix(dst.suffix + ".tmp")
        if use_webp:
            img.save(tmp, format="WEBP", quality=quality, method=4)
        else:
            img.save(tmp, format="PNG", optimize=True)
        tmp.replace(dst)
    return "generated"


def main():
    parser = argparse.ArgumentParser(description="Export crisp full-resolution WebP copies for Firebase Hosting.")
    parser.add_argument("--media-dir", required=True, help="Source media directory")
    parser.add_argument("--out-dir", required=True, help="Target WebP output directory")
    parser.add_argument("--max-edge", type=int, default=1800, help="Maximum image edge in px")
    parser.add_argument("--quality", type=int, default=90, help="WebP quality (1-100)")
    parser.add_argument("--workers", type=int, default=6, help="Worker threads")
    args = parser.parse_args()

    media_dir = Path(args.media_dir)
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    use_webp = bool(features.check("webp"))
    ext = ".webp" if use_webp else ".png"

    sources = sorted(
        p for p in media_dir.iterdir()
        if p.is_file() and not p.name.startswith(".") and p.suffix.lower() in SUPPORTED_EXTS
    )

    generated = 0
    skipped = 0
    errors = 0

    with ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
        futs = {
            pool.submit(export_one, src, out_dir / f"{src.stem}{ext}", args.max_edge, args.quality, use_webp): src
            for src in sources
        }
        for fut in as_completed(futs):
            src = futs[fut]
            try:
                status = fut.result()
                if status == "generated":
                    generated += 1
                else:
                    skipped += 1
            except Exception as exc:
                errors += 1
                print(f"[warn] Failed WebP export for {src.name}: {exc}")

    print(
        f"Full-res WebP ready ({'WEBP' if use_webp else 'PNG'}): total={len(sources)}, generated={generated}, skipped={skipped}, errors={errors}"
    )


if __name__ == "__main__":
    main()
