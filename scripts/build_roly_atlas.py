#!/usr/bin/env python3
"""
Deterministic Pillow pixel-art sprite sheet builder for ROLY X POLY.
Converts the generated 2x3 raw magenta-keyed strips into a locked-palette,
crisp 1:1 Sonic Mania-grade PNG sprite sheet + PixiJS v8 JSON atlas, plus a
4x nearest-neighbor zoomed contact sheet for visual inspection.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import sys
from collections import deque
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_OUT_DIR = ROOT / "public" / "assets"
DEFAULT_SCRATCH_DIR = ROOT / "artifacts" / "sprites"

RAW_SHEET_FILENAMES = {
    "idle_walk": "roly_strip_idle_walk_1798611989283.jpg",
    "run_mach_old": "roly_strip_run_mach_1798611986594.jpg",
    "run_distinct": "roly_strip_run_distinct_1798612010664.jpg",
    "roll_action": "roly_strip_roll_action_1798611988891.jpg",
    "air_aux": "roly_strip_air_aux_1798611989904.jpg",
    "slide_wall": "roly_strip_slide_wall_1798655260283.jpg",
}

# Locked ROLY Master Palette (30 colors — crisp Sonic Mania style ramps)
PALETTE_HEX = [
    # Outlines & Deep Visor
    "#0B1020",  # deepest visor black-blue
    "#10172A",  # master 1px outline navy
    "#1C2640",  # dark undersuit slate
    "#2A3A5E",  # mid undersuit steel
    # Cobalt Carapace Ramp
    "#172B59",  # deep cobalt shadow
    "#22438A",  # dark cobalt
    "#2F5EB5",  # mid cobalt base
    "#4780DA",  # bright cobalt
    "#6BA6F2",  # specular sky-cobalt
    "#A6D4FF",  # crisp armor highlight
    # Bronze / Gold Trim Ramp
    "#573514",  # deep bronze shadow
    "#8A561E",  # dark bronze
    "#BF7D28",  # warm gold mid
    "#E8AC3E",  # bright gold
    "#FFD666",  # shiny gold highlight
    "#FFF2B2",  # gold glint
    # Warm Inner Shell / Underbelly Brown
    "#3E2920",  # dark chitin under-shell
    "#694534",  # mid chitin
    "#916348",  # light chitin
    # Cyan Energy / Eyes / Wings Ramp
    "#0A5C8A",  # deep energy cyan
    "#1494C8",  # mid energy cyan
    "#26C8F0",  # bright cyan
    "#6CF2FF",  # electric cyan glow
    "#C4FFFF",  # pale cyan core
    # Violet Antigrav Trim Ramp
    "#4F249E",  # deep violet
    "#7E40DB",  # mid violet
    "#B678FF",  # bright violet
    "#E3C2FF",  # pale violet glint
    # Pure crisp specular white
    "#FFFFFF",
]


def hex_to_rgb(h: str) -> tuple[int, int, int]:
    h = h.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


PALETTE = [hex_to_rgb(h) for h in PALETTE_HEX]
OUTLINE_RGB = hex_to_rgb("#10172A")


def color_dist_sq(c1: tuple[int, int, int], c2: tuple[int, int, int]) -> float:
    """Redmean weighted RGB distance squared for crisp perceptual palette mapping."""
    r1, g1, b1 = c1
    r2, g2, b2 = c2
    rmean = (r1 + r2) * 0.5
    dr = r1 - r2
    dg = g1 - g2
    db = b1 - b2
    return (2.0 + rmean / 256.0) * dr * dr + 4.0 * dg * dg + (2.0 + (255.0 - rmean) / 256.0) * db * db


def nearest_palette(rgb: tuple[int, int, int]) -> tuple[int, int, int]:
    best = PALETTE[0]
    best_d = 1e18
    for p in PALETTE:
        d = color_dist_sq(rgb, p)
        if d < best_d:
            best_d = d
            best = p
    return best


def is_magenta_bg(r: int, g: int, b: int) -> bool:
    """Detect solid #FF00FF magenta background including JPEG compression drift."""
    # Pure magenta has high R, high B, very low G
    magenta_strength = min(r, b) - g
    if magenta_strength > 75 and g < 130:
        return True
    # Also catch very close JPEG edge magenta
    if r > 180 and b > 180 and g < 105:
        return True
    # Tight chroma distance to (255, 0, 255)
    dr = 255 - r
    dg = g
    db = 255 - b
    if (dr * dr + dg * dg + db * db) < 125 * 125:
        return True
    return False


def remove_magenta_background(cell: Image.Image) -> Image.Image:
    """Flood-fill from cell edges to remove #FF00FF background + despill fringe."""
    img = cell.convert("RGBA")
    w, h = img.size
    px = img.load()

    visited = [[False] * w for _ in range(h)]
    q: deque[tuple[int, int]] = deque()

    # Seed from all border pixels that match magenta
    for x in range(w):
        for y in (0, h - 1):
            r, g, b, _ = px[x, y]
            if is_magenta_bg(r, g, b) and not visited[y][x]:
                visited[y][x] = True
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            r, g, b, _ = px[x, y]
            if is_magenta_bg(r, g, b) and not visited[y][x]:
                visited[y][x] = True
                q.append((x, y))

    # Also seed any interior magenta pockets enclosed by limbs/arms/legs!
    # Safe because ROLY has zero magenta in his palette (only blue, gold, brown, cyan, violet).
    for y in range(h):
        for x in range(w):
            r, g, b, _ = px[x, y]
            if min(r, b) - g > 95 and g < 95 and not visited[y][x]:
                visited[y][x] = True
                q.append((x, y))

    # Flood-fill
    while q:
        cx, cy = q.popleft()
        px[cx, cy] = (0, 0, 0, 0)
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < w and 0 <= ny < h and not visited[ny][nx]:
                r, g, b, _ = px[nx, ny]
                if is_magenta_bg(r, g, b):
                    visited[ny][nx] = True
                    q.append((nx, ny))

    # Edge despill + aggressive fringe cleanup (1-2px adjacent to transparency)
    for _pass in range(2):
        to_clear = []
        to_despill = []
        for y in range(h):
            for x in range(w):
                r, g, b, a = px[x, y]
                if a == 0:
                    continue
                adj_trans = False
                for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
                    if nx < 0 or nx >= w or ny < 0 or ny >= h or px[nx, ny][3] == 0:
                        adj_trans = True
                        break
                if adj_trans:
                    # Remove JPEG halo pixels that lean pinkish/magenta
                    if (r > g + 35 and b > g + 35) or (r > 130 and b > 130 and g < 95):
                        to_clear.append((x, y))
                    elif r > b * 0.85 and min(r, b) - g > 20 and b > 80:
                        # Suppress purple/magenta spill toward dark navy outline
                        nr = int(min(r, g * 1.15))
                        nb = int(min(b, g * 1.35 + 25))
                        to_despill.append((x, y, nr, g, nb))
        for x, y in to_clear:
            px[x, y] = (0, 0, 0, 0)
        for x, y, nr, ng, nb in to_despill:
            px[x, y] = (nr, ng, nb, 255)

    return img


def strip_alpha_specks(img: Image.Image, min_component: int = 8) -> Image.Image:
    """Remove tiny disconnected stray specks left after background removal."""
    w, h = img.size
    px = img.load()
    seen = [[False] * w for _ in range(h)]
    for y in range(h):
        for x in range(w):
            if seen[y][x] or px[x, y][3] == 0:
                continue
            comp = []
            q = deque([(x, y)])
            seen[y][x] = True
            while q:
                cx, cy = q.popleft()
                comp.append((cx, cy))
                for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
                    if 0 <= nx < w and 0 <= ny < h and not seen[ny][nx] and px[nx, ny][3] > 0:
                        seen[ny][nx] = True
                        q.append((nx, ny))
            if len(comp) < min_component:
                for cx, cy in comp:
                    px[cx, cy] = (0, 0, 0, 0)
    return img


def extract_cell(sheet: Image.Image, row: int, col: int, rows: int = 2, cols: int = 3) -> Image.Image:
    sw, sh = sheet.size
    cw = sw / cols
    ch = sh / rows
    x0 = int(round(col * cw))
    y0 = int(round(row * ch))
    x1 = int(round((col + 1) * cw))
    y1 = int(round((row + 1) * ch))
    # Slight trim to avoid any divider bleed
    pad = 4
    crop = sheet.crop((x0 + pad, y0 + pad, x1 - pad, y1 - pad))
    clean = remove_magenta_background(crop)
    clean = strip_alpha_specks(clean, min_component=60)
    bbox = clean.getbbox()
    if bbox is None:
        raise RuntimeError(f"Empty cell ({row},{col}) in sheet!")
    return clean.crop(bbox)


def quantize_and_crisp(img: Image.Image, alpha_thresh: int = 120) -> Image.Image:
    """Harden alpha to binary 0/255, remove orphan specks, and map to locked palette."""
    w, h = img.size
    px = img.load()
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    opx = out.load()

    cache: dict[tuple[int, int, int], tuple[int, int, int]] = {}
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a < alpha_thresh:
                continue
            # Un-premultiply/guard dark edge blending that leaks magenta
            if min(r, b) - g > 48 and g < 110:
                continue
            key = (r, g, b)
            if key not in cache:
                cache[key] = nearest_palette(key)
            nr, ng, nb = cache[key]
            opx[x, y] = (nr, ng, nb, 255)

    # Remove 1px orphan alpha specks at sprite resolution
    for y in range(h):
        for x in range(w):
            if opx[x, y][3] == 0:
                continue
            n_opaque = 0
            for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
                if 0 <= nx < w and 0 <= ny < h and opx[nx, ny][3] > 0:
                    n_opaque += 1
            if n_opaque == 0:
                opx[x, y] = (0, 0, 0, 0)

    # Clean 1px outer outline guard: ensure bright exterior edge pixels have a dark navy neighbor or crisp silhouette
    # (Skip adding outline to translucent cyan wing tips on glide frames by checking brightness vs color)
    out2 = out.copy()
    o2 = out2.load()
    for y in range(1, h - 1):
        for x in range(1, w - 1):
            if opx[x, y][3] != 0:
                continue
            # Count opaque 4-neighbors
            bright_nb = False
            dark_nb = False
            n_cnt = 0
            for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
                pr, pg, pb, pa = opx[nx, ny]
                if pa > 0:
                    n_cnt += 1
                    lum = 0.299 * pr + 0.587 * pg + 0.114 * pb
                    if lum > 70:
                        bright_nb = True
                    else:
                        dark_nb = True
            # Only fill true thin gaps where bright armor lost its dark 1px outline during downscale
            if bright_nb and not dark_nb and n_cnt >= 1:
                o2[x, y] = (*OUTLINE_RGB, 255)
    return out2


def place_in_cell(
    src_crop: Image.Image,
    scale: float,
    cell_w: int = 64,
    cell_h: int = 48,
    baseline_y: int = 46,
    center_x: int = 32,
    y_offset: int = 0,
    max_h: int | None = None,
    max_w: int | None = None,
    center_vert_y: int | None = None,
    enforce_outline: bool = True,
) -> Image.Image:
    sw, sh = src_crop.size
    tw = max(1, int(round(sw * scale)))
    th = max(1, int(round(sh * scale)))
    if max_h and th > max_h:
        f = max_h / th
        tw = max(1, int(round(tw * f)))
        th = max_h
    if max_w and tw > max_w:
        f = max_w / tw
        tw = max_w
        th = max(1, int(round(th * f)))

    # Box/Lanczos downsample with alpha premultiplication prevents dark halos
    pre = src_crop.convert("RGBa").resize((tw, th), Image.Resampling.LANCZOS).convert("RGBA")
    crisp = quantize_and_crisp(pre, alpha_thresh=115)
    if not enforce_outline:
        # Still keep clean crisp palette, just without extra outline bloat
        crisp = quantize_no_outline(pre, alpha_thresh=115)

    # Pad 1px if needed
    cell = Image.new("RGBA", (cell_w, cell_h), (0, 0, 0, 0))
    px_x = int(round(center_x - tw / 2))
    if center_vert_y is not None:
        px_y = int(round(center_vert_y - th / 2)) + y_offset
    else:
        px_y = baseline_y - th + y_offset

    # Clamp gently inside cell so outlines never clip
    px_x = max(0, min(cell_w - tw, px_x))
    px_y = max(0, min(cell_h - th, px_y))
    cell.alpha_composite(crisp, (px_x, px_y))
    return cell


def quantize_no_outline(img: Image.Image, alpha_thresh: int = 115) -> Image.Image:
    w, h = img.size
    px = img.load()
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    opx = out.load()
    cache: dict[tuple[int, int, int], tuple[int, int, int]] = {}
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a < alpha_thresh:
                continue
            if min(r, b) - g > 48 and g < 110:
                continue
            key = (r, g, b)
            if key not in cache:
                cache[key] = nearest_palette(key)
            opx[x, y] = (*cache[key], 255)
    return out


def make_rotated_wheel(base_wheel: Image.Image, angle_deg: float, size: int = 30) -> Image.Image:
    """Rotate the high-res circular roll wheel smoothly BEFORE downscaling to pixel grid."""
    # Pad squarely around center
    w, h = base_wheel.size
    side = max(w, h) + 20
    sq = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    sq.alpha_composite(base_wheel, ((side - w) // 2, (side - h) // 2))
    rot = sq.convert("RGBa").rotate(-angle_deg, resample=Image.Resampling.BICUBIC, expand=False).convert("RGBA")
    bbox = rot.getbbox()
    if bbox:
        rot = rot.crop(bbox)
    return rot


def add_kinetic_ring(cell: Image.Image, cx: int, cy: int, radius: float, color1, color2, phase: int = 0) -> Image.Image:
    """Add crisp continuous Sonic Mania-style pixel energy aura ring around curled wheel."""
    out = cell.copy()
    px = out.load()
    w, h = out.size
    pts: dict[tuple[int, int], tuple[int, int, int]] = {}
    for deg in range(0, 360):
        rad = math.radians(deg)
        # Subtle breathing radius for phase alternation
        r = radius + (0.6 if phase == 1 else 0.0)
        x = int(round(cx + math.cos(rad) * r))
        y = int(round(cy + math.sin(rad) * r))
        if 0 <= x < w and 0 <= y < h and px[x, y][3] == 0:
            arc = (deg + phase * 45) % 180
            if arc < 110:
                pts[(x, y)] = color1 if (arc < 80) else color2
    for (x, y), col in pts.items():
        px[x, y] = (*col, 255)
    return out


def add_spin_sparks(cell: Image.Image, cx: int, cy: int, phase: int) -> Image.Image:
    """Add crisp gold/cyan bottom-contact Spin-Rev charge sparks."""
    out = cell.copy()
    px = out.load()
    gold = hex_to_rgb("#FFD666")
    white = hex_to_rgb("#FFFFFF")
    cyan = hex_to_rgb("#6CF2FF")
    patterns = [
        [(-12, 44, gold), (-15, 42, white), (-10, 45, cyan), (-17, 45, gold), (14, 44, cyan)],
        [(-14, 45, white), (-11, 43, gold), (-18, 43, cyan), (-13, 46, gold), (12, 45, gold)],
    ]
    for dx, y, col in patterns[phase % 2]:
        x = cx + dx
        if 0 <= x < out.width and 0 <= y < out.height:
            px[x, y] = (*col, 255)
    return out


def shift_mach_shimmer(cell: Image.Image, phase: int) -> Image.Image:
    """Add subtle Sonic Mania cyan/gold blur glint alternation to the Mach figure-8 wheel."""
    out = cell.copy()
    px = out.load()
    c_hi = hex_to_rgb("#6CF2FF")
    c_mid = hex_to_rgb("#26C8F0")
    g_hi = hex_to_rgb("#FFD666")
    w, h = out.size
    for y in range(31, h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            if phase == 1:
                if (r, g, b) == c_mid and (x + y) % 3 == 0:
                    px[x, y] = (*c_hi, 255)
                elif (r, g, b) == g_hi and (x - y) % 4 == 0:
                    px[x, y] = (*hex_to_rgb("#FFF2B2"), 255)
    return out


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Build ROLY sprite sheet atlas from raw 2x3 magenta-keyed source strips."
    )
    parser.add_argument(
        "--raw-dir",
        default=os.environ.get("ROLY_RAW_ART_DIR"),
        help="Directory containing the raw .jpg source strips (or set ROLY_RAW_ART_DIR).",
    )
    parser.add_argument(
        "--out-dir",
        default=str(DEFAULT_OUT_DIR),
        help=f"Output directory for atlas PNG/JSON (default: {DEFAULT_OUT_DIR}).",
    )
    parser.add_argument(
        "--scratch-dir",
        default=str(DEFAULT_SCRATCH_DIR),
        help=f"Output directory for 4x contact sheet (default: {DEFAULT_SCRATCH_DIR}).",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    if not args.raw_dir:
        expected = "\n".join(f"  - {fn}" for fn in RAW_SHEET_FILENAMES.values())
        print(
            "Raw art source directory not provided.\n"
            "Pass --raw-dir <path> or set the ROLY_RAW_ART_DIR environment variable.\n"
            f"Expected raw .jpg source strips:\n{expected}",
            file=sys.stderr,
        )
        raise SystemExit(1)

    raw_dir = Path(args.raw_dir).expanduser().resolve()
    if not raw_dir.is_dir():
        print(
            f"Raw art source directory does not exist: {raw_dir}\n"
            "Pass --raw-dir <path> or set ROLY_RAW_ART_DIR to a valid directory.",
            file=sys.stderr,
        )
        raise SystemExit(1)

    raw_sheets = {k: raw_dir / fn for k, fn in RAW_SHEET_FILENAMES.items()}
    missing = [f"{k}: {p.name}" for k, p in raw_sheets.items() if not p.is_file()]
    if missing:
        missing_list = "\n".join(f"  - {item}" for item in missing)
        print(
            f"Missing raw .jpg source strip(s) in {raw_dir}:\n{missing_list}\n"
            "Provide all 6 source strips or update --raw-dir / ROLY_RAW_ART_DIR.",
            file=sys.stderr,
        )
        raise SystemExit(1)

    out_dir = Path(args.out_dir).expanduser().resolve()
    scratch_dir = Path(args.scratch_dir).expanduser().resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    scratch_dir.mkdir(parents=True, exist_ok=True)

    sheets = {k: Image.open(p) for k, p in raw_sheets.items()}

    # Extract raw cropped sprites
    idle_0_raw = extract_cell(sheets["idle_walk"], 0, 0)
    idle_1_raw = extract_cell(sheets["idle_walk"], 0, 1)
    walk_0_raw = extract_cell(sheets["idle_walk"], 0, 2)
    walk_1_raw = extract_cell(sheets["idle_walk"], 1, 0)
    walk_2_raw = extract_cell(sheets["idle_walk"], 1, 1)
    walk_3_raw = extract_cell(sheets["idle_walk"], 1, 2)

    run_0_raw = extract_cell(sheets["run_distinct"], 0, 0)
    run_1_raw = extract_cell(sheets["run_distinct"], 0, 1)
    run_2_raw = extract_cell(sheets["run_distinct"], 0, 2)
    run_3_raw = extract_cell(sheets["run_distinct"], 1, 0)
    run_4_raw = extract_cell(sheets["run_distinct"], 1, 1)
    run_5_raw = extract_cell(sheets["run_distinct"], 1, 2)

    mach_0_raw = extract_cell(sheets["run_mach_old"], 1, 1)
    mach_1_raw = extract_cell(sheets["run_mach_old"], 1, 2)

    skid_0_raw = extract_cell(sheets["roll_action"], 0, 0)
    crouch_0_raw = extract_cell(sheets["roll_action"], 0, 1)
    roll_base_raw = extract_cell(sheets["roll_action"], 0, 2)

    jump_rise_raw = extract_cell(sheets["air_aux"], 0, 0)
    jump_fall_raw = extract_cell(sheets["air_aux"], 0, 1)
    grapple_raw = extract_cell(sheets["air_aux"], 0, 2)
    glide_swoop_raw = extract_cell(sheets["air_aux"], 1, 0)
    glide_dive_raw = extract_cell(sheets["air_aux"], 1, 1)
    antigrav_raw = extract_cell(sheets["air_aux"], 1, 2)
    wall_slide_raw = extract_cell(sheets["slide_wall"], 0, 0, rows=1, cols=2)
    slide_raw = extract_cell(sheets["slide_wall"], 0, 1, rows=1, cols=2)

    # Consistent hero scale anchored to idle_0 standing height = 40px inside 64x48 cell
    HERO_HEIGHT = 40.0
    scale = HERO_HEIGHT / idle_0_raw.height
    print(f"idle_0 raw={idle_0_raw.size}, hero scale={scale:.5f} -> standing height={HERO_HEIGHT:.0f}px")

    # Roll wheel target diameter = 30px, centered at (32, 31) so bottom kisses y=46!
    ROLL_DIAM = 30.0
    roll_scale = ROLL_DIAM / max(roll_base_raw.width, roll_base_raw.height)

    # Build 8 mathematically crisp wheel rotation phases (45° steps across 360°)
    roll_frames = {}
    for i in range(8):
        angle = i * 45.0
        rot_raw = make_rotated_wheel(roll_base_raw, angle)
        # Re-normalize strictly to 30x30 circle centered at (32, 31)
        roll_frames[f"roll_{i}"] = place_in_cell(
            rot_raw,
            roll_scale,
            cell_w=64,
            cell_h=48,
            center_x=32,
            center_vert_y=31,
            max_h=30,
            max_w=30,
            enforce_outline=False,
        )

    # Slight crouch/bob offsets for lively grounded animations
    frames: dict[str, Image.Image] = {
        "idle_0": place_in_cell(idle_0_raw, scale, baseline_y=46, center_x=32),
        "idle_1": place_in_cell(idle_1_raw, scale, baseline_y=46, center_x=32),
        "walk_0": place_in_cell(walk_0_raw, scale, baseline_y=46, center_x=32),
        "walk_1": place_in_cell(walk_1_raw, scale, baseline_y=45, center_x=32),
        "walk_2": place_in_cell(walk_2_raw, scale, baseline_y=46, center_x=32),
        "walk_3": place_in_cell(walk_3_raw, scale, baseline_y=45, center_x=32),
        "run_0": place_in_cell(run_0_raw, scale, baseline_y=46, center_x=32),
        "run_1": place_in_cell(run_1_raw, scale, baseline_y=46, center_x=32),
        "run_2": place_in_cell(run_2_raw, scale, baseline_y=44, center_x=32),
        "run_3": place_in_cell(run_3_raw, scale, baseline_y=46, center_x=32),
        "run_4": place_in_cell(run_4_raw, scale, baseline_y=46, center_x=32),
        "run_5": place_in_cell(run_5_raw, scale, baseline_y=44, center_x=32),
        "mach_0": place_in_cell(mach_0_raw, scale * 0.96, baseline_y=46, center_x=32),
        "mach_1": shift_mach_shimmer(
            place_in_cell(mach_1_raw, scale * 0.96, baseline_y=46, center_x=32), phase=1
        ),
        "skid_0": place_in_cell(skid_0_raw, scale, baseline_y=46, center_x=32),
        "crouch_0": place_in_cell(crouch_0_raw, scale * 0.96, baseline_y=46, center_x=32),
        "jump_rise": place_in_cell(jump_rise_raw, scale, center_x=32, center_vert_y=27),
        "jump_fall": place_in_cell(jump_fall_raw, scale, center_x=32, center_vert_y=27),
        "grapple_shoot": place_in_cell(grapple_raw, scale * 0.98, center_x=34, center_vert_y=26, max_w=60),
        "glide_swoop": place_in_cell(glide_swoop_raw, scale * 1.06, center_x=32, center_vert_y=26, max_w=62, max_h=46, enforce_outline=False),
        "glide_dive": place_in_cell(glide_dive_raw, scale * 1.06, center_x=32, center_vert_y=26, max_w=62, max_h=46, enforce_outline=False),
        "antigrav_skate": place_in_cell(antigrav_raw, scale, baseline_y=46, center_x=32),
        # Wall slide braced against LEFT wall looking RIGHT; scale matches standing ~40px height
        "wall_slide_0": place_in_cell(wall_slide_raw, HERO_HEIGHT / wall_slide_raw.height * 0.98, center_x=31, center_vert_y=26, max_w=46, max_h=42),
        # Low ground power-slide facing RIGHT, feet locked to baseline y=46
        "slide_0": place_in_cell(slide_raw, scale * 0.62, baseline_y=46, center_x=32, max_w=54, max_h=34),
    }
    frames.update(roll_frames)

    # Derived Spin-Rev frames (rotate FIRST, then squash horizontally to identical 34x28 revving wheel!)
    spin_base_0 = roll_base_raw.resize((int(roll_base_raw.width * 1.12), int(roll_base_raw.height * 0.92)), Image.Resampling.BICUBIC)
    spin_rot_1 = make_rotated_wheel(roll_base_raw, 90.0)
    spin_base_1 = spin_rot_1.resize((int(spin_rot_1.width * 1.12), int(spin_rot_1.height * 0.92)), Image.Resampling.BICUBIC)
    frames["spin_rev_0"] = add_spin_sparks(
        place_in_cell(spin_base_0, roll_scale, baseline_y=46, center_x=32, max_w=34, max_h=28, enforce_outline=False),
        32, 32, 0
    )
    frames["spin_rev_1"] = add_spin_sparks(
        place_in_cell(spin_base_1, roll_scale, baseline_y=46, center_x=32, max_w=34, max_h=28, enforce_outline=False),
        32, 32, 1
    )

    # Derived Drop-Curl frames (bright cyan kinetic ring around curled wheel!)
    cyan_bright = hex_to_rgb("#6CF2FF")
    cyan_pale = hex_to_rgb("#C4FFFF")
    frames["drop_curl_0"] = add_kinetic_ring(roll_frames["roll_0"], 32, 31, 16.0, cyan_bright, cyan_pale, phase=0)
    frames["drop_curl_1"] = add_kinetic_ring(roll_frames["roll_2"], 32, 31, 16.0, cyan_pale, cyan_bright, phase=1)

    # Ordered atlas layout (8 columns x 5 rows = 40 slots; we have 36 frames!)
    frame_order = [
        "idle_0", "idle_1", "walk_0", "walk_1", "walk_2", "walk_3", "skid_0", "crouch_0",
        "run_0", "run_1", "run_2", "run_3", "run_4", "run_5", "mach_0", "mach_1",
        "roll_0", "roll_1", "roll_2", "roll_3", "roll_4", "roll_5", "roll_6", "roll_7",
        "spin_rev_0", "spin_rev_1", "drop_curl_0", "drop_curl_1", "jump_rise", "jump_fall", "grapple_shoot", "antigrav_skate",
        "glide_swoop", "glide_dive", "wall_slide_0", "slide_0",
    ]

    CELL_W, CELL_H = 64, 48
    EXTRUDE = 2
    STRIDE_W = CELL_W + EXTRUDE * 2
    STRIDE_H = CELL_H + EXTRUDE * 2
    COLS = 8
    ROWS = math.ceil(len(frame_order) / COLS)

    atlas = Image.new("RGBA", (COLS * STRIDE_W, ROWS * STRIDE_H), (0, 0, 0, 0))
    json_frames = {}

    for idx, name in enumerate(frame_order):
        r = idx // COLS
        c = idx % COLS
        fx = c * STRIDE_W + EXTRUDE
        fy = r * STRIDE_H + EXTRUDE
        cell = frames[name]
        atlas.alpha_composite(cell, (fx, fy))
        # Extrude edges and corners outward by EXTRUDE px to prevent bleed on zoom/rotate
        top_edge = cell.crop((0, 0, CELL_W, 1))
        bot_edge = cell.crop((0, CELL_H - 1, CELL_W, CELL_H))
        left_edge = cell.crop((0, 0, 1, CELL_H))
        right_edge = cell.crop((CELL_W - 1, 0, CELL_W, CELL_H))
        for k in range(1, EXTRUDE + 1):
            atlas.paste(top_edge, (fx, fy - k))
            atlas.paste(bot_edge, (fx, fy + CELL_H - 1 + k))
            atlas.paste(left_edge, (fx - k, fy))
            atlas.paste(right_edge, (fx + CELL_W - 1 + k, fy))
        tl = cell.getpixel((0, 0))
        tr = cell.getpixel((CELL_W - 1, 0))
        bl = cell.getpixel((0, CELL_H - 1))
        br = cell.getpixel((CELL_W - 1, CELL_H - 1))
        for dy in range(1, EXTRUDE + 1):
            for dx in range(1, EXTRUDE + 1):
                atlas.putpixel((fx - dx, fy - dy), tl)
                atlas.putpixel((fx + CELL_W - 1 + dx, fy - dy), tr)
                atlas.putpixel((fx - dx, fy + CELL_H - 1 + dy), bl)
                atlas.putpixel((fx + CELL_W - 1 + dx, fy + CELL_H - 1 + dy), br)
        json_frames[name] = {
            "frame": {"x": fx, "y": fy, "w": CELL_W, "h": CELL_H},
            "rotated": False,
            "trimmed": False,
            "spriteSourceSize": {"x": 0, "y": 0, "w": CELL_W, "h": CELL_H},
            "sourceSize": {"w": CELL_W, "h": CELL_H},
            # Normalized anchor locked to foot-center (32, 46) for grounded frames
            "anchor": {"x": 32 / CELL_W, "y": 46 / CELL_H},
        }

    # Animations mapping for PixiJS Spritesheet
    animations = {
        "idle": ["idle_0", "idle_0", "idle_0", "idle_0", "idle_1"],
        "walk": ["walk_0", "walk_1", "walk_2", "walk_3"],
        "run": ["run_0", "run_1", "run_2", "run_3", "run_4", "run_5"],
        "mach": ["mach_0", "mach_1"],
        "skid": ["skid_0"],
        "crouch": ["crouch_0"],
        "roll": [f"roll_{i}" for i in range(8)],
        "spin_rev": ["spin_rev_0", "spin_rev_1"],
        "drop_curl": ["drop_curl_0", "drop_curl_1"],
        "jump_rise": ["jump_rise"],
        "jump_fall": ["jump_fall"],
        "grapple": ["grapple_shoot"],
        "glide_swoop": ["glide_swoop"],
        "glide_dive": ["glide_dive"],
        "antigrav": ["antigrav_skate"],
        "wall_slide": ["wall_slide_0"],
        "slide": ["slide_0"],
    }

    atlas_json = {
        "frames": json_frames,
        "animations": animations,
        "meta": {
            "app": "roly-x-poly build_roly_atlas.py",
            "version": "1.0",
            "image": "roly_sheet.png",
            "format": "RGBA8888",
            "size": {"w": atlas.width, "h": atlas.height},
            "scale": "1",
            "cellSize": {"w": CELL_W, "h": CELL_H},
            "extrudePx": EXTRUDE,
            "footBaselineY": 46,
            "centerX": 32,
            "rollCenterY": 31,
            "paletteCount": len(PALETTE),
        },
    }

    sheet_path = out_dir / "roly_sheet.png"
    json_path = out_dir / "roly_sheet.json"
    atlas.save(sheet_path)
    json_path.write_text(json.dumps(atlas_json, indent=2))

    # Build 4x nearest-neighbor audit contact sheet with guides + labels
    ZOOM = 4
    PAD = 8
    LABEL_H = 18
    ZW, ZH = CELL_W * ZOOM, CELL_H * ZOOM
    cs_w = COLS * (ZW + PAD) + PAD
    cs_h = ROWS * (ZH + LABEL_H + PAD) + PAD
    cs = Image.new("RGBA", (cs_w, cs_h), (18, 22, 34, 255))
    draw = ImageDraw.Draw(cs)
    font = ImageFont.load_default()

    # Check magenta leakage + color count + bbox stats
    magenta_leaks = 0
    used_colors = set()
    for y in range(atlas.height):
        for x in range(atlas.width):
            r, g, b, a = atlas.getpixel((x, y))
            if a > 0:
                used_colors.add((r, g, b))
                if min(r, b) - g > 60 and g < 110:
                    magenta_leaks += 1

    for idx, name in enumerate(frame_order):
        r = idx // COLS
        c = idx % COLS
        ox = PAD + c * (ZW + PAD)
        oy = PAD + r * (ZH + LABEL_H + PAD)

        # Subtle checkerboard bg inside cell so alpha edges are 100% obvious
        for py in range(0, ZH, 16):
            for px_c in range(0, ZW, 16):
                col = (34, 42, 62, 255) if ((px_c // 16 + py // 16) % 2 == 0) else (44, 54, 78, 255)
                draw.rectangle([ox + px_c, oy + py, ox + px_c + 15, oy + py + 15], fill=col)

        # Red foot baseline guide (y=46), faint cyan top-of-head guide (y=6), vertical center (x=32)
        draw.line([ox, oy + 46 * ZOOM, ox + ZW - 1, oy + 46 * ZOOM], fill=(255, 70, 90, 200), width=1)
        draw.line([ox, oy + 6 * ZOOM, ox + ZW - 1, oy + 6 * ZOOM], fill=(80, 220, 255, 140), width=1)
        draw.line([ox + 32 * ZOOM, oy, ox + 32 * ZOOM, oy + ZH - 1], fill=(255, 255, 255, 60), width=1)

        zoomed = frames[name].resize((ZW, ZH), Image.Resampling.NEAREST)
        cs.alpha_composite(zoomed, (ox, oy))

        draw.rectangle([ox, oy, ox + ZW - 1, oy + ZH - 1], outline=(70, 88, 124, 255))
        bb = frames[name].getbbox()
        dims = f"{bb[2]-bb[0]}x{bb[3]-bb[1]}" if bb else "0x0"
        draw.text((ox + 2, oy + ZH + 2), f"{name} ({dims})", fill=(220, 232, 255, 255), font=font)

    cs_path = scratch_dir / "roly_contact_sheet_4x.png"
    cs.save(cs_path)

    print(f"Saved {sheet_path} ({atlas.size}), {json_path}")
    print(f"Saved {cs_path} ({cs.size})")
    print(f"Frames: {len(frame_order)} | Palette colors used: {len(used_colors)} | Magenta leaks: {magenta_leaks}")


if __name__ == "__main__":
    main()
