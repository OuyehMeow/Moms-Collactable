#!/usr/bin/env python3
"""
Precision top-down museum cutout utility for coins, square-hole cash coins, and postage stamps.
Produces tightly cropped transparent RGBA PNGs with zero dark border halos.

Usage:
  python3 scripts/cutout_specimen.py --input raw.png --output out.png --mode coin
  python3 scripts/cutout_specimen.py --input raw.png --output out.png --mode cash-coin
  python3 scripts/cutout_specimen.py --input raw.png --output out.png --mode stamp
"""

import argparse
from collections import deque
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter


def luminance(r: int, g: int, b: int) -> float:
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def saturation(r: int, g: int, b: int) -> int:
    return max(r, g, b) - min(r, g, b)


def find_foreground_bbox(img_rgb: Image.Image, threshold: int = 22):
    w, h = img_rgb.size
    px = img_rgb.load()
    min_x, min_y = w, h
    max_x, max_y = -1, -1

    for y in range(h):
        for x in range(w):
            r, g, b = px[x, y]
            if r > threshold or g > threshold or b > threshold:
                if x < min_x:
                    min_x = x
                if x > max_x:
                    max_x = x
                if y < min_y:
                    min_y = y
                if y > max_y:
                    max_y = y

    if max_x < min_x or max_y < min_y:
        return (0, 0, w, h)
    return (min_x, min_y, max_x + 1, max_y + 1)


def flood_clear_dark_exterior(img_rgb: Image.Image, lum_thresh: float = 28.0, sat_thresh: int = 26):
    """Flood-fill from all 4 image edges to remove dark neutral background without touching interior dark ink."""
    w, h = img_rgb.size
    px = img_rgb.load()
    visited = bytearray(w * h)
    bg = bytearray(w * h)
    q = deque()

    def is_bg(x: int, y: int) -> bool:
        r, g, b = px[x, y]
        lum = luminance(r, g, b)
        if lum < lum_thresh and saturation(r, g, b) < sat_thresh:
            return True
        if lum < 16.0:
            return True
        return False

    for x in range(w):
        for y in (0, h - 1):
            idx = y * w + x
            if not visited[idx] and is_bg(x, y):
                visited[idx] = 1
                bg[idx] = 1
                q.append((x, y))
    for y in range(1, h - 1):
        for x in (0, w - 1):
            idx = y * w + x
            if not visited[idx] and is_bg(x, y):
                visited[idx] = 1
                bg[idx] = 1
                q.append((x, y))

    while q:
        cx, cy = q.popleft()
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < w and 0 <= ny < h:
                idx = ny * w + nx
                if not visited[idx]:
                    visited[idx] = 1
                    if is_bg(nx, ny):
                        bg[idx] = 1
                        q.append((nx, ny))

    mask = Image.new("L", (w, h), 255)
    mpx = mask.load()
    for y in range(h):
        row = y * w
        for x in range(w):
            if bg[row + x]:
                mpx[x, y] = 0
    return mask


def cutout_coin(img: Image.Image, cash_hole: bool = False) -> Image.Image:
    rgb = img.convert("RGB")
    bbox = find_foreground_bbox(rgb, threshold=24)
    min_x, min_y, max_x, max_y = bbox

    bw = max_x - min_x
    bh = max_y - min_y
    cx = (min_x + max_x) / 2.0
    cy = (min_y + max_y) / 2.0
    # Slight inset (~1.8%) removes dark studio edge halo
    radius = (min(bw, bh) / 2.0) * 0.982

    scale = 4
    w, h = rgb.size
    mask_hi = Image.new("L", (w * scale, h * scale), 0)
    draw = ImageDraw.Draw(mask_hi)
    draw.ellipse(
        [
            (cx - radius) * scale,
            (cy - radius) * scale,
            (cx + radius) * scale,
            (cy + radius) * scale,
        ],
        fill=255,
    )
    mask = mask_hi.resize((w, h), Image.Resampling.LANCZOS)
    mask = mask.filter(ImageFilter.GaussianBlur(radius=0.8))

    if cash_hole:
        # Detect dark center square hole within central 36% box
        px = rgb.load()
        mpx = mask.load()
        search_r = int(radius * 0.38)
        sx0 = max(0, int(cx - search_r))
        sx1 = min(w, int(cx + search_r))
        sy0 = max(0, int(cy - search_r))
        sy1 = min(h, int(cy + search_r))

        # Flood from exact center (or darkest pixel near center)
        seed_x, seed_y = int(cx), int(cy)
        best_lum = 999.0
        for yy in range(max(sy0, int(cy) - 18), min(sy1, int(cy) + 18)):
            for xx in range(max(sx0, int(cx) - 18), min(sx1, int(cx) + 18)):
                r, g, b = px[xx, yy]
                lum = luminance(r, g, b)
                if lum < best_lum:
                    best_lum = lum
                    seed_x, seed_y = xx, yy

        if best_lum < 42.0:
            hole_thresh = max(32.0, min(65.0, best_lum + 26.0))
            visited = set()
            hole_pixels = []
            q = deque([(seed_x, seed_y)])
            visited.add((seed_x, seed_y))

            while q:
                hx, hy = q.popleft()
                hole_pixels.append((hx, hy))
                for nx, ny in ((hx - 1, hy), (hx + 1, hy), (hx, hy - 1), (hx, hy + 1)):
                    if sx0 <= nx < sx1 and sy0 <= ny < sy1 and (nx, ny) not in visited:
                        visited.add((nx, ny))
                        r, g, b = px[nx, ny]
                        if luminance(r, g, b) < hole_thresh and saturation(r, g, b) < 38:
                            q.append((nx, ny))

            # Clear hole region if plausible size (between 2% and 28% of coin area)
            coin_area = 3.14159 * radius * radius
            if 0.015 * coin_area <= len(hole_pixels) <= 0.30 * coin_area:
                xs = [p[0] for p in hole_pixels]
                ys = [p[1] for p in hole_pixels]
                # Use crisp slightly-inset inner square bounding box if strongly square-like
                # blended with flood mask for clean rounded corners
                hx0, hx1 = min(xs), max(xs)
                hy0, hy1 = min(ys), max(ys)
                fill_ratio = len(hole_pixels) / max(1, (hx1 - hx0 + 1) * (hy1 - hy0 + 1))
                if fill_ratio > 0.72:
                    hole_hi = Image.new("L", (w * scale, h * scale), 255)
                    hdraw = ImageDraw.Draw(hole_hi)
                    hdraw.rectangle(
                        [
                            (hx0 + 1) * scale,
                            (hy0 + 1) * scale,
                            (hx1 - 1) * scale,
                            (hy1 - 1) * scale,
                        ],
                        fill=0,
                    )
                    hole_mask = hole_hi.resize((w, h), Image.Resampling.LANCZOS)
                    hmpx = hole_mask.load()
                    for y in range(sy0, sy1):
                        for x in range(sx0, sx1):
                            if hmpx[x, y] < mpx[x, y]:
                                mpx[x, y] = hmpx[x, y]
                else:
                    for hx, hy in hole_pixels:
                        mpx[hx, hy] = 0

    rgba = img.convert("RGBA")
    rgba.putalpha(mask)

    # Tight square crop around the circle
    pad = 2
    crop_x0 = max(0, int(cx - radius) - pad)
    crop_y0 = max(0, int(cy - radius) - pad)
    crop_x1 = min(w, int(cx + radius) + pad + 1)
    crop_y1 = min(h, int(cy + radius) + pad + 1)
    cropped = rgba.crop((crop_x0, crop_y0, crop_x1, crop_y1))
    # Force exact square canvas
    side = max(cropped.size)
    square = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    square.paste(cropped, ((side - cropped.size[0]) // 2, (side - cropped.size[1]) // 2))
    return square


def cutout_stamp(img: Image.Image) -> Image.Image:
    rgb = img.convert("RGB")
    mask = flood_clear_dark_exterior(rgb, lum_thresh=30.0, sat_thresh=28)
    # Remove any isolated 1-pixel speckles from dark border anti-aliasing
    mask = mask.filter(ImageFilter.GaussianBlur(radius=0.55))

    rgba = img.convert("RGBA")
    rgba.putalpha(mask)

    # Find tight alpha bounding box (> 18 alpha)
    alpha_band = mask.point(lambda p: 255 if p > 18 else 0)
    bbox = alpha_band.getbbox()
    if bbox:
        pad = 2
        x0 = max(0, bbox[0] - pad)
        y0 = max(0, bbox[1] - pad)
        x1 = min(rgba.width, bbox[2] + pad)
        y1 = min(rgba.height, bbox[3] + pad)
        rgba = rgba.crop((x0, y0, x1, y1))
    return rgba


def main():
    parser = argparse.ArgumentParser(description="Cut out collectible specimens on dark backgrounds.")
    parser.add_argument("--input", required=True, help="Source image path")
    parser.add_argument("--output", required=True, help="Output transparent PNG path")
    parser.add_argument(
        "--mode",
        choices=["coin", "cash-coin", "stamp"],
        required=True,
        help="Cutout geometry mode",
    )
    parser.add_argument("--max-size", type=int, default=768, help="Max output dimension in pixels")
    args = parser.parse_args()

    src = Path(args.input)
    dst = Path(args.output)
    dst.parent.mkdir(parents=True, exist_ok=True)

    with Image.open(src) as img:
        if args.mode == "coin":
            result = cutout_coin(img, cash_hole=False)
        elif args.mode == "cash-coin":
            result = cutout_coin(img, cash_hole=True)
        else:
            result = cutout_stamp(img)

    if max(result.size) > args.max_size:
        result.thumbnail((args.max_size, args.max_size), Image.Resampling.LANCZOS)

    result.save(dst, format="PNG", optimize=True)
    print(f"Saved {args.mode} cutout -> {dst} ({result.size[0]}x{result.size[1]})")


if __name__ == "__main__":
    main()
