#!/usr/bin/env python3
"""
Lazy reference map cropper with optional viewport & elevation grid overlay.
Pure Pillow (zero numpy). Resolves references/ in worktree-safe order.
"""
from __future__ import annotations

import argparse
import json
import math
import re
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

from references_common import resolve_references_dir

Image.MAX_IMAGE_PIXELS = None


def parse_viewport(spec: str) -> tuple[int, int]:
    match = re.fullmatch(r"(\d+)[xX](\d+)", spec.strip())
    if not match:
        raise ValueError(f"Invalid --overlay-viewport '{spec}'. Expected WxH, e.g. 960x540.")
    vw, vh = int(match.group(1)), int(match.group(2))
    if vw <= 0 or vh <= 0:
        raise ValueError("Viewport dimensions must be positive integers.")
    return vw, vh


def resolve_image_path(image_arg: str, refs_dir: Path) -> tuple[Path, str]:
    raw = Path(image_arg).expanduser()
    if raw.is_file():
        resolved = raw.resolve()
        try:
            rel = resolved.relative_to(refs_dir).as_posix()
        except ValueError:
            rel = resolved.name
        return resolved, rel

    rel_candidate = refs_dir / image_arg
    if rel_candidate.is_file():
        return rel_candidate.resolve(), Path(image_arg).as_posix()

    index_path = refs_dir / "index.json"
    if index_path.is_file():
        index_data = json.loads(index_path.read_text(encoding="utf-8"))
        matches = [
            entry
            for entry in index_data.get("images", [])
            if entry.get("rel_path") == image_arg or entry.get("filename") == image_arg
        ]
        if len(matches) == 1:
            match_rel = matches[0]["rel_path"]
            return (refs_dir / match_rel).resolve(), match_rel
        if len(matches) > 1:
            choices = "\n".join(f"  - {m['rel_path']}" for m in matches[:10])
            raise ValueError(
                f"Ambiguous image '{image_arg}' matched {len(matches)} entries in index.json. "
                f"Pass full rel_path:\n{choices}"
            )

    raise FileNotFoundError(
        f"Could not find reference image '{image_arg}' under {refs_dir} or in index.json."
    )


def lookup_calibration_scale(refs_dir: Path, rel_path: str, filename: str) -> float:
    cal_path = refs_dir / "calibration.json"
    if not cal_path.is_file():
        return 1.0
    try:
        data = json.loads(cal_path.read_text(encoding="utf-8"))
        maps = data.get("maps", {})
        for key in (rel_path, filename):
            entry = maps.get(key)
            if isinstance(entry, dict) and isinstance(entry.get("px_per_unit"), (int, float)):
                val = float(entry["px_per_unit"])
                if val > 0:
                    return val
        default_val = data.get("default_px_per_unit")
        if isinstance(default_val, (int, float)) and float(default_val) > 0:
            return float(default_val)
    except Exception:
        return 1.0
    return 1.0


def apply_viewport_overlay(
    crop: Image.Image,
    origin_x: int,
    origin_y: int,
    vp_w: int,
    vp_h: int,
    scale: float,
) -> Image.Image:
    base = crop.convert("RGBA")
    overlay = Image.new("RGBA", base.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    font = ImageFont.load_default()

    cw, ch = base.size
    frame_w = max(1.0, vp_w / scale)
    frame_h = max(1.0, vp_h / scale)
    elev_step = max(1.0, frame_h / 4.0)

    # Quarter-height elevation grid lines (world-aligned)
    first_row = math.floor(origin_y / elev_step)
    last_row = math.ceil((origin_y + ch) / elev_step)
    for row in range(first_row, last_row + 1):
        ly = int(round(row * elev_step - origin_y))
        if 0 <= ly < ch:
            for x in range(0, cw, 12):
                draw.line([(x, ly), (min(x + 6, cw - 1), ly)], fill=(255, 220, 90, 120), width=1)

    # Camera frame grid boundaries (world-aligned)
    first_fx = math.floor(origin_x / frame_w)
    last_fx = math.ceil((origin_x + cw) / frame_w)
    first_fy = math.floor(origin_y / frame_h)
    last_fy = math.ceil((origin_y + ch) / frame_h)

    for fx in range(first_fx, last_fx + 1):
        lx = int(round(fx * frame_w - origin_x))
        if 0 <= lx < cw:
            draw.line([(lx, 0), (lx, ch - 1)], fill=(64, 232, 255, 210), width=2)
    for fy in range(first_fy, last_fy + 1):
        ly = int(round(fy * frame_h - origin_y))
        if 0 <= ly < ch:
            draw.line([(0, ly), (cw - 1, ly)], fill=(64, 232, 255, 210), width=2)

    # Highlight first full-ish camera frame corner label
    label = f"Viewport {vp_w}x{vp_h} @ scale={scale:g} -> {frame_w:.0f}x{frame_h:.0f} map px"
    bbox = draw.textbbox((0, 0), label, font=font)
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    pad = 6
    draw.rectangle([8, 8, 8 + tw + pad * 2, 8 + th + pad * 2], fill=(10, 16, 30, 215), outline=(64, 232, 255, 230))
    draw.text((8 + pad, 8 + pad), label, fill=(220, 248, 255, 255), font=font)

    return Image.alpha_composite(base, overlay)


def main() -> None:
    parser = argparse.ArgumentParser(description="Create lazy crops from indexed reference maps.")
    parser.add_argument("image", help="Image path, relative path under references/, or indexed filename.")
    parser.add_argument("--refs-dir", default=None, help="Optional override for references directory.")
    parser.add_argument("--out-dir", default=None, help="Output directory (default: <refs>/crops).")
    parser.add_argument("--prefix", default=None, help="Output filename prefix.")

    # Single crop arguments
    parser.add_argument("--x", type=int, default=None, help="Crop left X.")
    parser.add_argument("--y", type=int, default=None, help="Crop top Y.")
    parser.add_argument("--w", type=int, default=None, help="Crop width.")
    parser.add_argument("--h", type=int, default=None, help="Crop height.")

    # Grid crop arguments
    parser.add_argument("--grid", nargs=2, type=int, metavar=("COLS", "ROWS"), default=None, help="Split full image into COLS x ROWS tiles.")

    # Optional viewport overlay
    parser.add_argument("--overlay-viewport", default=None, help="Overlay camera frames, e.g. 960x540.")
    parser.add_argument("--scale", type=float, default=None, help="px_per_unit scale override (otherwise calibration.json or 1.0).")

    args = parser.parse_args()

    single_vals = (args.x, args.y, args.w, args.h)
    has_any_single = any(v is not None for v in single_vals)
    has_all_single = all(v is not None for v in single_vals)

    if args.grid is not None and has_any_single:
        print("Error: --grid cannot be combined with --x/--y/--w/--h.", file=sys.stderr)
        raise SystemExit(2)
    if args.grid is None and not has_all_single:
        print("Error: specify either --x --y --w --h OR --grid COLS ROWS.", file=sys.stderr)
        raise SystemExit(2)

    refs_dir = resolve_references_dir(args.refs_dir)
    img_path, rel_path = resolve_image_path(args.image, refs_dir)
    out_dir = Path(args.out_dir).expanduser().resolve() if args.out_dir else (refs_dir / "crops")
    out_dir.mkdir(parents=True, exist_ok=True)

    viewport = parse_viewport(args.overlay_viewport) if args.overlay_viewport else None
    scale = args.scale if args.scale is not None else lookup_calibration_scale(refs_dir, rel_path, img_path.name)
    if scale <= 0:
        print("Error: --scale must be > 0.", file=sys.stderr)
        raise SystemExit(2)

    prefix = args.prefix or img_path.stem
    saved: list[Path] = []

    with Image.open(img_path) as im:
        img_w, img_h = im.size
        if args.grid is not None:
            cols, rows = args.grid
            if cols <= 0 or rows <= 0:
                print("Error: --grid COLS ROWS must both be >= 1.", file=sys.stderr)
                raise SystemExit(2)
            for r in range(rows):
                for c in range(cols):
                    x0 = int(round(c * img_w / cols))
                    y0 = int(round(r * img_h / rows))
                    x1 = int(round((c + 1) * img_w / cols))
                    y1 = int(round((r + 1) * img_h / rows))
                    if x1 <= x0 or y1 <= y0:
                        continue
                    tile = im.crop((x0, y0, x1, y1))
                    if viewport is not None:
                        tile = apply_viewport_overlay(tile, x0, y0, viewport[0], viewport[1], scale)
                    out_file = out_dir / f"{prefix}_r{r}c{c}.png"
                    tile.save(out_file)
                    saved.append(out_file)
        else:
            assert args.x is not None and args.y is not None and args.w is not None and args.h is not None
            if args.w <= 0 or args.h <= 0:
                print("Error: --w and --h must be > 0.", file=sys.stderr)
                raise SystemExit(2)
            x0 = max(0, min(img_w - 1, args.x))
            y0 = max(0, min(img_h - 1, args.y))
            x1 = max(x0 + 1, min(img_w, args.x + args.w))
            y1 = max(y0 + 1, min(img_h, args.y + args.h))
            crop = im.crop((x0, y0, x1, y1))
            if viewport is not None:
                crop = apply_viewport_overlay(crop, x0, y0, viewport[0], viewport[1], scale)
            suffix = f"_x{x0}_y{y0}_{x1 - x0}x{y1 - y0}"
            if viewport is not None:
                suffix += f"_vp{viewport[0]}x{viewport[1]}_s{scale:g}"
            out_file = out_dir / f"{prefix}{suffix}.png"
            crop.save(out_file)
            saved.append(out_file)

    print(f"Source: {img_path} ({img_w}x{img_h})")
    for p in saved:
        print(f"Saved: {p}")


if __name__ == "__main__":
    main()
