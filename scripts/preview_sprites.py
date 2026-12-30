#!/usr/bin/env python3
"""
Sprite atlas QA inspector & 4x contact-sheet generator (pure Pillow, no numpy).
Dynamically reads frame dimensions and anchors from atlas JSON (never hardcoded).
Supports optional --upper-sheet + --pivot flags to preview 2-part 360° sweeps.
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_ATLAS = ROOT / "public" / "assets" / "roly_sheet.json"
DEFAULT_OUT_DIR = ROOT / "artifacts" / "sprites"


def is_magenta_leak(r: int, g: int, b: int) -> bool:
    return (
        r >= 165
        and b >= 165
        and abs(r - b) <= 65
        and min(r, b) - g > 60
        and g < 110
    )


def rect_gap_x(a: dict, b: dict) -> int:
    ax0, ax1 = a["x"], a["x"] + a["w"]
    bx0, bx1 = b["x"], b["x"] + b["w"]
    if ax1 <= bx0:
        return bx0 - ax1
    if bx1 <= ax0:
        return ax0 - bx1
    return -1  # overlap


def rect_gap_y(a: dict, b: dict) -> int:
    ay0, ay1 = a["y"], a["y"] + a["h"]
    by0, by1 = b["y"], b["y"] + b["h"]
    if ay1 <= by0:
        return by0 - ay1
    if by1 <= ay0:
        return ay0 - by1
    return -1  # overlap


def analyze_atlas(atlas_data: dict, sheet_img: Image.Image) -> dict:
    frames: dict = atlas_data.get("frames", {})
    names = list(frames.keys())
    rects = {name: frames[name]["frame"] for name in names}

    opaque_colors: set[tuple[int, int, int]] = set()
    semi_transparent_pixels = 0
    magenta_leaks = 0
    border_touch_frames: list[dict] = []
    anchors_x: list[float] = []
    anchors_y: list[float] = []
    missing_anchors: list[str] = []

    rgba = sheet_img.convert("RGBA")
    sw, sh = rgba.size

    for name in names:
        entry = frames[name]
        fr = entry["frame"]
        fx, fy, fw, fh = int(fr["x"]), int(fr["y"]), int(fr["w"]), int(fr["h"])
        cell = rgba.crop((fx, fy, fx + fw, fy + fh))
        px = cell.load()

        touches = {"top": False, "bottom": False, "left": False, "right": False}
        for y in range(fh):
            for x in range(fw):
                r, g, b, a = px[x, y]
                if a == 0:
                    continue
                if a < 255:
                    semi_transparent_pixels += 1
                else:
                    opaque_colors.add((r, g, b))
                if is_magenta_leak(r, g, b):
                    magenta_leaks += 1
                if y == 0:
                    touches["top"] = True
                if y == fh - 1:
                    touches["bottom"] = True
                if x == 0:
                    touches["left"] = True
                if x == fw - 1:
                    touches["right"] = True

        touched_edges = [edge for edge, hit in touches.items() if hit]
        if touched_edges:
            border_touch_frames.append({"frame": name, "edges": touched_edges})

        anchor = entry.get("anchor")
        if isinstance(anchor, dict) and "x" in anchor and "y" in anchor:
            anchors_x.append(float(anchor["x"]))
            anchors_y.append(float(anchor["y"]))
        else:
            missing_anchors.append(name)

    # Detect 0px inter-frame spacing (cell extrusion/padding check)
    zero_px_pairs = 0
    overlap_pairs = 0
    min_positive_gap: int | None = None
    for i in range(len(names)):
        a = rects[names[i]]
        for j in range(i + 1, len(names)):
            b = rects[names[j]]
            gx = rect_gap_x(a, b)
            gy = rect_gap_y(a, b)
            if gx < 0 and gy < 0:
                overlap_pairs += 1
            elif (gx == 0 and gy < 0) or (gy == 0 and gx < 0):
                zero_px_pairs += 1
            else:
                gap = max(gx, gy)
                if gap > 0 and (min_positive_gap is None or gap < min_positive_gap):
                    min_positive_gap = gap

    anchor_spread_x = round(max(anchors_x) - min(anchors_x), 4) if anchors_x else 0.0
    anchor_spread_y = round(max(anchors_y) - min(anchors_y), 4) if anchors_y else 0.0

    warnings: list[str] = []
    if zero_px_pairs > 0:
        warnings.append(
            f"0px cell-border padding/extrusion detected across {zero_px_pairs} adjacent frame pair(s) (risk of bleed on filter/zoom/rotate)."
        )
    if overlap_pairs > 0:
        warnings.append(f"Overlapping frame rects detected: {overlap_pairs} pair(s).")
    if border_touch_frames and (zero_px_pairs > 0 or (min_positive_gap is not None and min_positive_gap < 2)):
        warnings.append(
            f"{len(border_touch_frames)} frame(s) have opaque pixels touching the cell border with <2px padding."
        )
    if magenta_leaks > 0:
        warnings.append(f"Magenta/fringe leak check found {magenta_leaks} suspicious pixel(s).")
    if missing_anchors:
        warnings.append(f"{len(missing_anchors)} frame(s) missing anchor metadata.")
    if anchor_spread_x > 0.001 or anchor_spread_y > 0.001:
        warnings.append(
            f"Anchor variation across frames: dx={anchor_spread_x}, dy={anchor_spread_y}."
        )

    return {
        "sheet_size": {"w": sw, "h": sh},
        "frame_count": len(names),
        "unique_opaque_colors": len(opaque_colors),
        "semi_transparent_pixels": semi_transparent_pixels,
        "magenta_leak_pixels": magenta_leaks,
        "adjacent_zero_px_pairs": zero_px_pairs,
        "overlapping_frame_pairs": overlap_pairs,
        "min_inter_frame_gap_px": 0 if zero_px_pairs > 0 else (min_positive_gap or 0),
        "border_touch_frames": border_touch_frames,
        "anchor_check": {
            "missing_count": len(missing_anchors),
            "missing_frames": missing_anchors,
            "spread_x": anchor_spread_x,
            "spread_y": anchor_spread_y,
            "consistent": len(missing_anchors) == 0 and anchor_spread_x <= 0.001 and anchor_spread_y <= 0.001,
        },
        "warnings": warnings,
    }


def render_contact_sheet(
    atlas_data: dict,
    sheet_img: Image.Image,
    out_path: Path,
    zoom: int = 4,
    cols: int = 8,
) -> Path:
    frames: dict = atlas_data.get("frames", {})
    names = list(frames.keys())
    if not names:
        raise ValueError("Atlas contains no frames.")

    max_w = max(int(frames[n]["frame"]["w"]) for n in names)
    max_h = max(int(frames[n]["frame"]["h"]) for n in names)
    cols = max(1, min(cols, len(names)))
    rows = math.ceil(len(names) / cols)

    pad = 10
    label_h = 18
    cell_zw = max_w * zoom
    cell_zh = max_h * zoom

    canvas_w = cols * (cell_zw + pad) + pad
    canvas_h = rows * (cell_zh + label_h + pad) + pad
    cs = Image.new("RGBA", (canvas_w, canvas_h), (18, 22, 34, 255))
    draw = ImageDraw.Draw(cs)
    font = ImageFont.load_default()
    rgba = sheet_img.convert("RGBA")

    for idx, name in enumerate(names):
        entry = frames[name]
        fr = entry["frame"]
        fx, fy, fw, fh = int(fr["x"]), int(fr["y"]), int(fr["w"]), int(fr["h"])
        r = idx // cols
        c = idx % cols
        ox = pad + c * (cell_zw + pad)
        oy = pad + r * (cell_zh + label_h + pad)

        zw, zh = fw * zoom, fh * zoom
        for py in range(0, zh, 16):
            for px_c in range(0, zw, 16):
                col = (34, 42, 62, 255) if ((px_c // 16 + py // 16) % 2 == 0) else (44, 54, 78, 255)
                draw.rectangle([ox + px_c, oy + py, min(ox + px_c + 15, ox + zw - 1), min(oy + py + 15, oy + zh - 1)], fill=col)

        crop = rgba.crop((fx, fy, fx + fw, fy + fh))
        zoomed = crop.resize((zw, zh), Image.Resampling.NEAREST)
        cs.alpha_composite(zoomed, (ox, oy))

        anchor = entry.get("anchor")
        if isinstance(anchor, dict) and "x" in anchor and "y" in anchor:
            ax = ox + int(round(float(anchor["x"]) * fw * zoom))
            ay = oy + int(round(float(anchor["y"]) * fh * zoom))
            draw.line([(ox, ay), (ox + zw - 1, ay)], fill=(255, 80, 96, 180), width=1)
            draw.line([(ax, oy), (ax, oy + zh - 1)], fill=(80, 224, 255, 160), width=1)

        draw.rectangle([ox, oy, ox + zw - 1, oy + zh - 1], outline=(78, 96, 134, 255))
        bb = crop.getbbox()
        dims = f"{bb[2] - bb[0]}x{bb[3] - bb[1]}" if bb else "0x0"
        draw.text((ox + 2, oy + zh + 2), f"{name} ({dims})", fill=(224, 234, 255, 255), font=font)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    cs.save(out_path)
    return out_path


def parse_pivot(spec: str) -> tuple[float, float]:
    parts = spec.split(",")
    if len(parts) != 2:
        raise ValueError(f"Invalid --pivot '{spec}'. Expected X,Y (e.g. 32,26).")
    return float(parts[0].strip()), float(parts[1].strip())


def render_upper_sweep(
    base_frame_img: Image.Image,
    upper_img: Image.Image,
    pivot: tuple[float, float],
    out_path: Path,
    zoom: int = 4,
    angle_step: int = 45,
) -> Path:
    angles = list(range(0, 360, angle_step))
    cols = min(4, len(angles))
    rows = math.ceil(len(angles) / cols)

    bw, bh = base_frame_img.size
    uw, uh = upper_img.size
    box_w = max(bw, uw) + max(uw, uh)
    box_h = max(bh, uh) + max(uw, uh)
    cx = box_w // 2
    cy = box_h // 2

    pad = 10
    label_h = 18
    zw, zh = box_w * zoom, box_h * zoom
    canvas = Image.new("RGBA", (cols * (zw + pad) + pad, rows * (zh + label_h + pad) + pad), (18, 22, 34, 255))
    draw = ImageDraw.Draw(canvas)
    font = ImageFont.load_default()

    px_x, px_y = pivot
    for idx, deg in enumerate(angles):
        r = idx // cols
        c = idx % cols
        ox = pad + c * (zw + pad)
        oy = pad + r * (zh + label_h + pad)

        tile = Image.new("RGBA", (box_w, box_h), (28, 36, 54, 255))
        base_ox = int(round(cx - px_x))
        base_oy = int(round(cy - px_y))
        tile.alpha_composite(base_frame_img, (base_ox, base_oy))

        # Place upper layer centered on pivot and rotate around tile center
        u_canvas = Image.new("RGBA", (box_w, box_h), (0, 0, 0, 0))
        u_canvas.alpha_composite(upper_img, (int(round(cx - uw * 0.5)), int(round(cy - uh * 0.5))))
        rot = u_canvas.rotate(-deg, resample=Image.Resampling.NEAREST, center=(cx, cy))
        tile.alpha_composite(rot)

        zoomed = tile.resize((zw, zh), Image.Resampling.NEAREST)
        canvas.alpha_composite(zoomed, (ox, oy))
        draw.line([(ox + cx * zoom - 6, oy + cy * zoom), (ox + cx * zoom + 6, oy + cy * zoom)], fill=(255, 220, 90, 220))
        draw.line([(ox + cx * zoom, oy + cy * zoom - 6), (ox + cx * zoom, oy + cy * zoom + 6)], fill=(255, 220, 90, 220))
        draw.rectangle([ox, oy, ox + zw - 1, oy + zh - 1], outline=(78, 96, 134, 255))
        draw.text((ox + 4, oy + zh + 2), f"angle={deg} deg", fill=(224, 234, 255, 255), font=font)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(out_path)
    return out_path


def main() -> None:
    parser = argparse.ArgumentParser(description="Sprite atlas QA inspector and 4x contact sheet generator.")
    parser.add_argument("--atlas", default=str(DEFAULT_ATLAS), help="Path to atlas JSON file.")
    parser.add_argument("--out-dir", default=str(DEFAULT_OUT_DIR), help="Output directory for QA sheet & JSON.")
    parser.add_argument("--zoom", type=int, default=4, help="Nearest-neighbor zoom factor (default: 4).")
    parser.add_argument("--cols", type=int, default=8, help="Columns in contact sheet (default: 8).")
    parser.add_argument("--upper-sheet", default=None, help="Optional upper-body PNG (or atlas JSON) for 360° sweep preview.")
    parser.add_argument("--pivot", default=None, help="Pivot X,Y inside base frame for --upper-sheet preview.")
    parser.add_argument("--base-frame", default=None, help="Frame name from atlas to use as lower-body base.")
    parser.add_argument("--upper-frame", default=None, help="Frame name if --upper-sheet is an atlas JSON.")
    parser.add_argument("--angle-step", type=int, default=45, help="Degree step for 360° sweep (default: 45).")
    args = parser.parse_args()

    atlas_path = Path(args.atlas).expanduser().resolve()
    atlas_data = json.loads(atlas_path.read_text(encoding="utf-8"))
    image_name = atlas_data.get("meta", {}).get("image")
    if not image_name:
        raise ValueError(f"Atlas JSON missing meta.image: {atlas_path}")
    sheet_path = atlas_path.parent / image_name
    if not sheet_path.is_file():
        raise FileNotFoundError(f"Atlas image not found: {sheet_path}")

    out_dir = Path(args.out_dir).expanduser().resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    stem = atlas_path.stem

    with Image.open(sheet_path) as sheet_img:
        sheet_rgba = sheet_img.convert("RGBA")

    report = analyze_atlas(atlas_data, sheet_rgba)
    contact_path = render_contact_sheet(
        atlas_data,
        sheet_rgba,
        out_dir / f"{stem}_contact_{args.zoom}x.png",
        zoom=max(1, args.zoom),
        cols=max(1, args.cols),
    )
    report["contact_sheet_path"] = str(contact_path)

    if args.upper_sheet:
        if not args.pivot:
            raise ValueError("--pivot X,Y is required when using --upper-sheet.")
        pivot = parse_pivot(args.pivot)
        frames = atlas_data["frames"]
        base_name = args.base_frame or next(iter(frames.keys()))
        bf = frames[base_name]["frame"]
        base_crop = sheet_rgba.crop((bf["x"], bf["y"], bf["x"] + bf["w"], bf["y"] + bf["h"]))

        upper_path = Path(args.upper_sheet).expanduser().resolve()
        if upper_path.suffix.lower() == ".json":
            u_atlas = json.loads(upper_path.read_text(encoding="utf-8"))
            u_sheet_path = upper_path.parent / u_atlas["meta"]["image"]
            with Image.open(u_sheet_path) as u_sheet:
                u_frames = u_atlas["frames"]
                u_name = args.upper_frame or next(iter(u_frames.keys()))
                uf = u_frames[u_name]["frame"]
                upper_crop = u_sheet.convert("RGBA").crop((uf["x"], uf["y"], uf["x"] + uf["w"], uf["y"] + uf["h"]))
        else:
            with Image.open(upper_path) as u_img:
                upper_crop = u_img.convert("RGBA")

        sweep_path = render_upper_sweep(
            base_crop,
            upper_crop,
            pivot,
            out_dir / f"{stem}_upper_sweep_{args.zoom}x.png",
            zoom=max(1, args.zoom),
            angle_step=max(15, args.angle_step),
        )
        report["upper_sweep_path"] = str(sweep_path)

    report_path = out_dir / f"{stem}_qa_report.json"
    report_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

    print(f"Atlas QA: {atlas_path.name} ({report['sheet_size']['w']}x{report['sheet_size']['h']}, {report['frame_count']} frames)")
    print(f"  Opaque unique colors : {report['unique_opaque_colors']}")
    print(f"  Semi-transparent px  : {report['semi_transparent_pixels']}")
    print(f"  Magenta leak px      : {report['magenta_leak_pixels']}")
    print(f"  0px adjacent pairs   : {report['adjacent_zero_px_pairs']}")
    print(f"  Border-touch frames  : {len(report['border_touch_frames'])}")
    print(f"  Anchors consistent   : {report['anchor_check']['consistent']} (spread dx={report['anchor_check']['spread_x']}, dy={report['anchor_check']['spread_y']})")
    if report["warnings"]:
        print("  Warnings:")
        for w in report["warnings"]:
            print(f"    - {w}")
    print(f"Saved contact sheet: {contact_path}")
    print(f"Saved QA report    : {report_path}")


if __name__ == "__main__":
    main()
