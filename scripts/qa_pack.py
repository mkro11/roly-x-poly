#!/usr/bin/env python3
"""
Token-aware footage packer & golden-baseline manager for ROLY X POLY QA runs.
Pure Pillow (zero numpy), optional ffmpeg.

Outputs:
  - <id>_strip.png          (1 labeled keyframe filmstrip per scenario)
  - keyframes/<id>/kf_*.png (native-res keyframes for qa_diff.py)
  - <id>_timeline.jsonl     (compact machine-readable exact-tick event/keyframe log)
  - <id>.mp4                (optional H.264 nearest-neighbor clip via ffmpeg)
  - digest.md               (authoritative Agent First-Read Report)
  - report.html             (human-friendly local dark-mode gallery)
  - summary.json            (structured run summary for qa_diff.py)
"""
from __future__ import annotations

import argparse
import hashlib
import html
import json
import math
import re
import shutil
import subprocess
import sys
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFont, ImageStat

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_BASELINE_DIR = ROOT / "qa" / "baselines"
GOLDEN_SIZE = (424, 240)
SAFE_ID_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,126}[A-Za-z0-9_-])?$")
AMBIENT_MOTION_EVENTS = {"wall_slide", "slide", "skid", "spin_rev_charge"}

# Pure-Pillow C-level LUTs for fast diff heatmaps (zero nested Python loops, zero numpy)
_HEAT_R_LUT = [16 if v <= 4 else min(255, 90 + v * 2) for v in range(256)]
_HEAT_G_LUT = [20 if v <= 4 else 32 for v in range(256)]
_HEAT_B_LUT = [30 if v <= 4 else min(255, 90 + v * 2) for v in range(256)]


def validate_safe_id(sc_id: str) -> str:
    if (
        not isinstance(sc_id, str)
        or sc_id != sc_id.strip()
        or not SAFE_ID_RE.match(sc_id)
        or ".." in sc_id
    ):
        raise ValueError(f"Unsafe scenario id rejected: {sc_id!r}")
    return sc_id


def ensure_contained(target: Path, root: Path) -> Path:
    resolved_root = root.resolve()
    resolved_target = target.resolve()
    if not resolved_target.is_relative_to(resolved_root):
        raise ValueError(f"Path escape rejected: {resolved_target} is outside {resolved_root}")
    return resolved_target


def ensure_strict_child(target: Path, root: Path, direct_child: bool = False) -> Path:
    resolved_root = root.resolve()
    raw_root = root.expanduser().absolute()
    raw_target = target.expanduser().absolute()
    if raw_target.is_symlink():
        raise ValueError(f"Symlink target rejected: {raw_target}")
    # Check every path component strictly below root for symlinks (without flagging OS symlinks above root like /var)
    if raw_target.is_relative_to(raw_root):
        cur = raw_target
        while cur != raw_root:
            if cur.is_symlink():
                raise ValueError(f"Symlink path component rejected: {cur}")
            if cur.parent == cur:
                break
            cur = cur.parent
    resolved_target = ensure_contained(target, resolved_root)
    if resolved_target == resolved_root:
        raise ValueError(f"Strict child required, refusing root directory: {resolved_target}")
    if direct_child and (
        resolved_target.parent != resolved_root or resolved_target != (resolved_root / raw_target.name)
    ):
        raise ValueError(f"Direct child required under {resolved_root}: {resolved_target}")
    return resolved_target


def mean_visual_delta(img_a: Image.Image, img_b: Image.Image) -> float:
    diff = ImageChops.difference(img_a, img_b)
    stat = ImageStat.Stat(diff)
    return sum(stat.mean) / len(stat.mean)


def compute_dhash64(img: Image.Image) -> str:
    gray = img.convert("L").resize((9, 8), Image.Resampling.BILINEAR)
    px = list(gray.get_flattened_data() if hasattr(gray, "get_flattened_data") else gray.getdata())
    bits = 0
    for row in range(8):
        base = row * 9
        for col in range(8):
            bits = (bits << 1) | (1 if px[base + col] > px[base + col + 1] else 0)
    return f"{bits:016x}"


def compute_file_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def compute_pixel_diff_pct(img_a: Image.Image, img_b: Image.Image) -> tuple[float, Image.Image]:
    """Fast pure-Pillow C-level diff percentage + magenta heatmap (zero numpy)."""
    a = img_a.convert("RGB")
    b = img_b.convert("RGB")
    if b.size != a.size:
        b = b.resize(a.size, Image.Resampling.NEAREST)
    diff_rgb = ImageChops.difference(a, b)
    diff_l = diff_rgb.convert("L")
    hist = diff_l.histogram()
    total = a.size[0] * a.size[1]
    unchanged = sum(hist[:5])  # L <= 4 ~= RGB sum <= 12
    changed = max(0, total - unchanged)
    pct = (changed / total) * 100.0 if total > 0 else 0.0
    heat = Image.merge(
        "RGB",
        (
            diff_l.point(_HEAT_R_LUT),
            diff_l.point(_HEAT_G_LUT),
            diff_l.point(_HEAT_B_LUT),
        ),
    )
    return pct, heat


def render_baseline_diff_sheet(
    sc_id: str,
    rows_data: list[tuple[int, int, Image.Image, Image.Image, Image.Image, float]],
    out_path: Path,
) -> Path:
    tile_w, tile_h = 280, 158
    pad = 8
    bar_h = 22
    header_h = 30
    cols = 3
    w = cols * (tile_w + pad) + pad
    h = header_h + len(rows_data) * (tile_h + bar_h + pad) + pad
    sheet = Image.new("RGB", (w, h), (12, 17, 29))
    draw = ImageDraw.Draw(sheet)
    font = ImageFont.load_default()
    draw.rectangle([0, 0, w, header_h], fill=(20, 28, 48))
    draw.text((10, 9), f"BASELINE DIFF {sc_id} - Golden | Current | Diff", fill=(224, 236, 255), font=font)

    for r_idx, (slot, rel_tick, im_a, im_b, heat, pct) in enumerate(rows_data):
        oy = header_h + pad + r_idx * (tile_h + bar_h + pad)
        labels = [
            f"#{slot:02d} t={rel_tick:04d} GOLDEN",
            f"#{slot:02d} t={rel_tick:04d} CURRENT",
            f"DIFF ({pct:.2f}%)",
        ]
        imgs = [im_a, im_b, heat]
        for c_idx in range(3):
            ox = pad + c_idx * (tile_w + pad)
            draw.rectangle([ox, oy, ox + tile_w - 1, oy + bar_h - 1], fill=(22, 32, 54))
            draw.text(
                (ox + 6, oy + 6),
                labels[c_idx],
                fill=(255, 160, 210) if c_idx == 2 else (210, 228, 255),
                font=font,
            )
            resized = imgs[c_idx].convert("RGB").resize((tile_w, tile_h), Image.Resampling.NEAREST)
            sheet.paste(resized, (ox, oy + bar_h))
            draw.rectangle([ox, oy, ox + tile_w - 1, oy + bar_h + tile_h - 1], outline=(76, 98, 140))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path, format="PNG", optimize=True)
    return out_path


def select_keyframes(
    samples: list[dict],
    frame_dir: Path,
    max_keyframes: int,
    must_emit_events: list[str] | None = None,
) -> list[int]:
    n = len(samples)
    if n == 0:
        return []
    if n <= max_keyframes:
        return list(range(n))

    required_events = set(must_emit_events or [])
    mandatory: set[int] = {0, n - 1}
    peak_idx = max(range(n), key=lambda i: float(samples[i].get("speed", 0)))
    mandatory.add(peak_idx)

    # Always prioritize first occurrence of every required assertion event!
    seen_req: set[str] = set()
    for i, sample in enumerate(samples):
        for ev in (sample.get("events") or []):
            et = ev.get("type", "")
            if et in required_events and et not in seen_req and len(mandatory) < max_keyframes:
                mandatory.add(i)
                seen_req.add(et)

    event_idxs: list[int] = []
    anim_idxs: list[int] = []
    for i in range(1, n - 1):
        evs = samples[i].get("events") or []
        if evs:
            event_idxs.append(i)
        elif samples[i].get("animState") != samples[i - 1].get("animState"):
            anim_idxs.append(i)

    thumbs: dict[int, Image.Image] = {}

    def get_thumb(idx: int) -> Image.Image:
        if idx not in thumbs:
            p = frame_dir / samples[idx]["file"]
            with Image.open(p) as im:
                thumbs[idx] = im.convert("RGB").resize((64, 36), Image.Resampling.NEAREST)
        return thumbs[idx]

    selected: set[int] = set(mandatory)

    def try_add(idx: int, min_delta: float = 2.0, allow_adjacent: bool = False) -> bool:
        if len(selected) >= max_keyframes or idx in selected:
            return False
        if not allow_adjacent:
            for s_idx in selected:
                if abs(s_idx - idx) <= 1:
                    return False
        earlier = [s for s in selected if s < idx]
        if earlier:
            nearest_prev = max(earlier)
            if mean_visual_delta(get_thumb(nearest_prev), get_thumb(idx)) < min_delta:
                return False
        selected.add(idx)
        return True

    for idx in event_idxs:
        if len(selected) >= max_keyframes:
            break
        try_add(idx, min_delta=0.8, allow_adjacent=True)
    for idx in anim_idxs:
        if len(selected) >= max_keyframes:
            break
        try_add(idx, min_delta=2.5)

    if len(selected) < max_keyframes:
        step = (n - 1) / max(1, max_keyframes - 1)
        for k in range(max_keyframes):
            if len(selected) >= max_keyframes:
                break
            idx = int(round(k * step))
            if idx not in selected:
                selected.add(idx)

    return sorted(selected)[:max_keyframes]


def speed_tier_color(spd: float) -> tuple[int, int, int]:
    if spd >= 16.0:
        return (255, 255, 255)
    if spd >= 9.5:
        return (108, 242, 255)
    if spd >= 5.6:
        return (255, 214, 102)
    return (71, 128, 218)


def _is_finite_num(value: object) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(float(value))


def _is_nonneg_int(value: object) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and value >= 0


def validate_trace_payload(
    trace: object,
    expected_total_ticks: int | None = None,
) -> tuple[str | None, int | None, list[str]]:
    """Validate structural integrity of a trace array BEFORE indexing."""
    if not isinstance(trace, list) or len(trace) == 0:
        return "empty_trace", 0, ["empty_trace"]
    seen_ticks: set[int] = set()
    for pt in trace:
        if not isinstance(pt, dict):
            return "invalid_point", 0, ["invalid_point"]
        t_raw = pt.get("t")
        if not _is_nonneg_int(t_raw):
            bad_t = int(t_raw) if _is_finite_num(t_raw) else 0
            return "invalid_tick", bad_t, ["invalid_tick"]
        t_int = int(t_raw)
        if t_int in seen_ticks:
            return "duplicate_tick", t_int, ["duplicate_tick"]
        bad_fields: list[str] = []
        for key in ("x", "y", "vx", "vy", "v"):
            if not _is_finite_num(pt.get(key)):
                bad_fields.append(key)
        if not isinstance(pt.get("g"), bool):
            bad_fields.append("grounded")
        if not isinstance(pt.get("anim"), str):
            bad_fields.append("anim")
        if bad_fields:
            return "invalid_fields", t_int, bad_fields
        seen_ticks.add(t_int)
    if expected_total_ticks is not None:
        max_expected = max(0, int(expected_total_ticks))
        for t in range(0, max_expected + 1):
            if t not in seen_ticks:
                return "missing_tick", t, ["missing_tick"]
    return None, None, []


def find_first_divergence_py(
    trace_a: list[dict],
    trace_b: list[dict],
    events_a: list[dict],
    events_b: list[dict],
    pos_tol: float = 0.05,
    spd_tol: float = 0.02,
    expected_total_ticks: int | None = None,
) -> dict | None:
    err_a, tick_a, fields_a = validate_trace_payload(trace_a, expected_total_ticks)
    if err_a is not None:
        return {"tick": tick_a if tick_a is not None else 0, "fields": fields_a, "window": []}
    err_b, tick_b, fields_b = validate_trace_payload(trace_b, expected_total_ticks)
    if err_b is not None:
        return {"tick": tick_b if tick_b is not None else 0, "fields": fields_b, "window": []}

    map_a = {int(pt["t"]): pt for pt in trace_a}
    map_b = {int(pt["t"]): pt for pt in trace_b}
    ev_a: dict[int, list[str]] = {}
    ev_b: dict[int, list[str]] = {}
    for ev in events_a:
        ev_a.setdefault(int(ev["tick"]), []).append(str(ev["type"]))
    for ev in events_b:
        ev_b.setdefault(int(ev["tick"]), []).append(str(ev["type"]))

    tick_set = set(map_a.keys()) | set(map_b.keys()) | set(ev_a.keys()) | set(ev_b.keys())
    if expected_total_ticks is not None:
        tick_set |= set(range(0, max(0, int(expected_total_ticks)) + 1))
    all_ticks = sorted(tick_set)
    for t in all_ticks:
        a = map_a.get(t)
        b = map_b.get(t)
        ea = sorted(ev_a.get(t, []))
        eb = sorted(ev_b.get(t, []))
        fields: list[str] = []
        if a is None or b is None:
            fields.append("missing_tick")
        else:
            for key, tol in (("x", pos_tol), ("y", pos_tol), ("vx", spd_tol), ("vy", spd_tol), ("v", spd_tol)):
                av = a.get(key)
                bv = b.get(key)
                if not _is_finite_num(av) or not _is_finite_num(bv) or abs(float(av) - float(bv)) > tol:
                    fields.append(key)
            if not isinstance(a.get("g"), bool) or not isinstance(b.get("g"), bool) or a.get("g") != b.get("g"):
                fields.append("grounded")
            if not isinstance(a.get("anim"), str) or not isinstance(b.get("anim"), str) or a.get("anim") != b.get("anim"):
                fields.append("anim")
        if ea != eb:
            fields.append("events")
        if fields:
            window = []
            for wt in (t - 1, t, t + 1):
                if wt < 0:
                    continue
                window.append(
                    {
                        "t": wt,
                        "a": map_a.get(wt),
                        "b": map_b.get(wt),
                        "eventsA": ev_a.get(wt, []),
                        "eventsB": ev_b.get(wt, []),
                    }
                )
            return {"tick": t, "fields": fields, "window": window}
    return None


def render_motion_card(scenario: dict, out_path: Path) -> Path:
    """Render a compact 960x420 spatial trajectory + 4-tier speed curve card."""
    W, H = 960, 420
    header_h = 30
    map_x0, map_y0, map_w, map_h = 20, header_h + 10, 920, 260
    spk_x0, spk_y0, spk_w, spk_h = 56, map_y0 + map_h + 20, 884, 72

    img = Image.new("RGB", (W, H), (10, 15, 28))
    draw = ImageDraw.Draw(img)
    font = ImageFont.load_default()

    effective_passed = bool(scenario.get("effectivePassed", scenario["passed"]))
    accent = (56, 232, 156) if effective_passed else (255, 92, 118)
    trace: list[dict] = scenario.get("trace") or []
    events: list[dict] = scenario.get("events") or []

    draw.rectangle([0, 0, W, header_h], fill=(18, 26, 46))
    verdict = "PASS" if effective_passed else "FAIL"
    hdr = (
        f"[{verdict}] MOTION {scenario['id']} - {scenario['title']} | "
        f"ticks={scenario.get('totalTicks', 0)} | peak={scenario['peakSpeed']:.2f} | "
        f"end=({scenario['endState']['x']},{scenario['endState']['y']})"
    )
    draw.text((10, 9), hdr[:130], fill=accent if not effective_passed else (222, 236, 255), font=font)

    # Trajectory plot box
    draw.rectangle([map_x0, map_y0, map_x0 + map_w, map_y0 + map_h], fill=(14, 21, 38), outline=(44, 66, 108))

    if trace:
        xs = [float(p["x"]) for p in trace]
        ys = [float(p["y"]) for p in trace]
        min_x, max_x = min(xs), max(xs)
        min_y, max_y = min(ys), max(ys)
        span_x = max(160.0, max_x - min_x)
        span_y = max(100.0, max_y - min_y)
        pad_x = span_x * 0.1
        pad_y = span_y * 0.18
        lo_x, hi_x = min_x - pad_x, max_x + pad_x
        lo_y, hi_y = min_y - pad_y, max_y + pad_y

        def to_map(wx: float, wy: float) -> tuple[int, int]:
            sx = map_x0 + int(round(((wx - lo_x) / (hi_x - lo_x)) * map_w))
            sy = map_y0 + int(round(((wy - lo_y) / (hi_y - lo_y)) * map_h))
            return (
                max(map_x0 + 2, min(map_x0 + map_w - 2, sx)),
                max(map_y0 + 2, min(map_y0 + map_h - 2, sy)),
            )

        # Subtle grid + bounds labels
        for i in range(1, 4):
            gx = map_x0 + int(map_w * i / 4)
            gy = map_y0 + int(map_h * i / 4)
            draw.line([(gx, map_y0), (gx, map_y0 + map_h)], fill=(26, 38, 64), width=1)
            draw.line([(map_x0, gy), (map_x0 + map_w, gy)], fill=(26, 38, 64), width=1)
        bounds_lbl = f"x:[{min_x:.0f}..{max_x:.0f}] y:[{min_y:.0f}..{max_y:.0f}]"
        draw.text((map_x0 + 6, map_y0 + 4), bounds_lbl, fill=(128, 156, 200), font=font)
        bounds_bb = draw.textbbox((map_x0 + 6, map_y0 + 4), bounds_lbl, font=font)

        # Full 60Hz trajectory polyline color-coded by 4-tier speed
        for i in range(1, len(trace)):
            p0 = trace[i - 1]
            p1 = trace[i]
            col = speed_tier_color(float(p1["v"]))
            draw.line([to_map(float(p0["x"]), float(p0["y"])), to_map(float(p1["x"]), float(p1["y"]))], fill=col, width=3)

        # Reserve Start/End badges & bounds label so event pills never obscure them
        sx, sy = to_map(float(trace[0]["x"]), float(trace[0]["y"]))
        ex, ey = to_map(float(trace[-1]["x"]), float(trace[-1]["y"]))
        used_boxes: list[tuple[int, int, int, int]] = [
            (bounds_bb[0] - 2, bounds_bb[1] - 2, bounds_bb[2] + 4, bounds_bb[3] + 2),
            (sx - 8, sy - 8, sx + 8, sy + 8),
            (ex - 8, ey - 8, ex + 8, ey + 8),
        ]

        # Deduplicate periodic ambient events BEFORE capping, keeping the first occurrence of required assertion events
        must_emit = set(scenario.get("mustEmitEvents") or [])
        deduped_events: list[dict] = []
        seen_ev_keys: set[tuple[int, str]] = set()
        seen_first_must: set[str] = set()
        last_ambient_tick: dict[str, int] = {}
        for ev in events:
            et = str(ev.get("type", ""))
            tk = int(ev.get("tick", 0))
            ek = (tk, et)
            if ek in seen_ev_keys:
                continue
            seen_ev_keys.add(ek)
            is_first_must = et in must_emit and et not in seen_first_must
            if is_first_must:
                seen_first_must.add(et)
                if et in AMBIENT_MOTION_EVENTS:
                    last_ambient_tick[et] = tk
            elif et in AMBIENT_MOTION_EVENTS:
                prev_tk = last_ambient_tick.get(et)
                if prev_tk is not None and (tk - prev_tk) < 15:
                    continue
                last_ambient_tick[et] = tk
            deduped_events.append(ev)

        seen_must: set[str] = set()
        tier_must: list[dict] = []
        tier_key: list[dict] = []
        tier_amb: list[dict] = []
        for ev in deduped_events:
            et = str(ev.get("type", ""))
            if et in must_emit and et not in seen_must:
                seen_must.add(et)
                tier_must.append(ev)
            elif et in AMBIENT_MOTION_EVENTS:
                tier_amb.append(ev)
            else:
                tier_key.append(ev)

        ordered_candidates = tier_must + tier_key + tier_amb
        max_pins = 14
        chosen = sorted(ordered_candidates[:max_pins], key=lambda e: int(e.get("tick", 0)))
        omitted_count = max(0, len(ordered_candidates) - len(chosen))
        unplaced_count = 0

        # Pass 1: draw all pin dots underneath label boxes so dots never cover text
        for ev in chosen:
            px, py = to_map(float(ev["x"]), float(ev["y"]))
            draw.ellipse([px - 4, py - 4, px + 4, py + 4], fill=(255, 214, 102), outline=(10, 15, 28))

        # Pass 2: place de-overlapped labels using exact textbbox dimensions
        for ev in chosen:
            px, py = to_map(float(ev["x"]), float(ev["y"]))
            lbl = f"t{ev['tick']} {ev['type']}"
            bb = draw.textbbox((0, 0), lbl, font=font)
            tw = max(12, bb[2] - bb[0])
            th = max(8, bb[3] - bb[1])
            placed = False
            for side in (1, -1):
                for dy in (-16, 10, -30, 24, -44, 38):
                    raw_lx = px + 7 if side == 1 else px - tw - 9
                    lx = max(map_x0 + 4, min(map_x0 + map_w - tw - 6, raw_lx))
                    ly = max(map_y0 + 18, min(map_y0 + map_h - th - 6, py + dy))
                    box = (lx - 2, ly - 2, lx + tw + 3, ly + th + 2)
                    if not any(
                        not (box[2] < u[0] or box[0] > u[2] or box[3] < u[1] or box[1] > u[3])
                        for u in used_boxes
                    ):
                        used_boxes.append(box)
                        draw.rectangle(box, fill=(10, 16, 30), outline=(88, 120, 176))
                        draw.text((lx, ly - bb[1]), lbl, fill=(238, 246, 255), font=font)
                        placed = True
                        break
                if placed:
                    break
            if not placed:
                unplaced_count += 1

        hidden_total = omitted_count + unplaced_count
        if hidden_total > 0:
            more_lbl = f"+{hidden_total} more events"
            mbb = draw.textbbox((0, 0), more_lbl, font=font)
            mtw = mbb[2] - mbb[0]
            draw.text((map_x0 + map_w - mtw - 8, map_y0 + 4), more_lbl, fill=(255, 214, 102), font=font)

        # Start & End badges
        draw.ellipse([sx - 6, sy - 6, sx + 6, sy + 6], fill=(56, 232, 156), outline=(10, 15, 28))
        draw.text((sx - 3, sy - 5), "S", fill=(10, 15, 28), font=font)
        draw.ellipse([ex - 6, ey - 6, ex + 6, ey + 6], fill=accent, outline=(10, 15, 28))
        draw.text((ex - 3, ey - 5), "E", fill=(10, 15, 28), font=font)

    # Speed sparkline
    draw.rectangle([spk_x0, spk_y0, spk_x0 + spk_w, spk_y0 + spk_h], fill=(14, 21, 38), outline=(44, 66, 108))
    max_spd = max(12.0, float(scenario.get("peakSpeed", 0)) * 1.15)
    for thresh, col, lbl in ((5.6, (255, 214, 102), "5.6"), (9.5, (108, 242, 255), "9.5")):
        if thresh < max_spd:
            ty = spk_y0 + spk_h - int(round((thresh / max_spd) * spk_h))
            for x in range(spk_x0, spk_x0 + spk_w, 10):
                draw.line([(x, ty), (min(x + 5, spk_x0 + spk_w), ty)], fill=col, width=1)
            draw.text((20, ty - 5), lbl, fill=col, font=font)

    if len(trace) >= 2:
        t_max = max(1, int(trace[-1]["t"]))
        for i in range(1, len(trace)):
            p0 = trace[i - 1]
            p1 = trace[i]
            x0 = spk_x0 + int(round((int(p0["t"]) / t_max) * spk_w))
            x1 = spk_x0 + int(round((int(p1["t"]) / t_max) * spk_w))
            y0 = spk_y0 + spk_h - int(round((min(max_spd, float(p0["v"])) / max_spd) * spk_h))
            y1 = spk_y0 + spk_h - int(round((min(max_spd, float(p1["v"])) / max_spd) * spk_h))
            draw.line([(x0, y0), (x1, y1)], fill=speed_tier_color(float(p1["v"])), width=2)

    draw.text((20, spk_y0 + spk_h - 10), "0", fill=(128, 156, 200), font=font)
    draw.text((spk_x0, H - 14), "Tier: Blue=Base(<5.6)  Gold=Mach(5.6-9.5)  Cyan=Hyper(9.5-16)  White=Ceiling(16+)  |  S=Start E=End", fill=(148, 174, 214), font=font)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path, format="PNG", optimize=True)
    return out_path


def render_filmstrip(
    scenario: dict,
    key_indices: list[int],
    out_path: Path,
) -> Path:
    samples = scenario["samples"]
    frame_dir = Path(scenario["frameDir"])
    effective_passed = bool(scenario.get("effectivePassed", scenario["passed"]))
    border_col = (56, 232, 156, 255) if effective_passed else (255, 92, 118, 255)

    cols = 4
    rows = max(1, math.ceil(len(key_indices) / cols))
    tile_w, tile_h = 320, 180
    bar_h = 24
    pad = 8
    header_h = 34

    canvas_w = cols * (tile_w + pad) + pad
    canvas_h = header_h + rows * (tile_h + bar_h + pad) + pad
    sheet = Image.new("RGBA", (canvas_w, canvas_h), (12, 17, 29, 255))
    draw = ImageDraw.Draw(sheet)
    font = ImageFont.load_default()

    verdict = "PASS" if effective_passed else "FAIL"
    p = scenario["perf"]
    title_text = (
        f"[{verdict}] {scenario['id']} - {scenario['title']} | "
        f"{p.get('rendererWidth', '?')}x{p.get('rendererHeight', '?')} | "
        f"end=({scenario['endState']['x']},{scenario['endState']['y']}) | "
        f"peak={scenario['peakSpeed']:.2f} | {len(samples)}->{len(key_indices)} kf"
    )
    draw.rectangle([0, 0, canvas_w, header_h], fill=(18, 26, 46, 255))
    draw.text((10, 11), title_text, fill=border_col if not effective_passed else (222, 236, 255, 255), font=font)

    for slot, s_idx in enumerate(key_indices):
        r = slot // cols
        c = slot % cols
        ox = pad + c * (tile_w + pad)
        oy = header_h + pad + r * (tile_h + bar_h + pad)
        sample = samples[s_idx]

        draw.rectangle([ox, oy, ox + tile_w - 1, oy + bar_h - 1], fill=(20, 30, 52, 255))
        evs = [e.get("type", "") for e in (sample.get("events") or [])]
        unique_evs = list(dict.fromkeys(evs))
        ev_label = f" [{unique_evs[0]}]" if unique_evs else ""
        if len(unique_evs) > 1:
            ev_label = f" [{unique_evs[0]}+{len(unique_evs) - 1}]"
        label = (
            f"#{slot:02d} t={sample['relTick']:04d} {sample['x']:.0f},{sample['y']:.0f} "
            f"v={sample['speed']:.1f} {sample['animState']}{ev_label}"
        )
        draw.text((ox + 5, oy + 7), label, fill=(214, 232, 255, 255), font=font)

        img_path = frame_dir / sample["file"]
        with Image.open(img_path) as im:
            tile = im.convert("RGBA").resize((tile_w, tile_h), Image.Resampling.NEAREST)
        sheet.alpha_composite(tile, (ox, oy + bar_h))

        tile_border = (
            (255, 92, 118, 255)
            if (not effective_passed and s_idx == key_indices[-1])
            else border_col
            if evs
            else (64, 88, 134, 255)
        )
        draw.rectangle([ox, oy, ox + tile_w - 1, oy + bar_h + tile_h - 1], outline=tile_border, width=1)

    sheet.convert("RGB").save(out_path, format="PNG", optimize=True)
    return out_path


def encode_mp4(frame_dir: Path, out_mp4: Path, fps: float) -> bool:
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        return False
    cmd = [
        ffmpeg,
        "-y",
        "-framerate",
        f"{fps:g}",
        "-i",
        str(frame_dir / "frame_%04d.png"),
        "-vf",
        "scale=848:480:flags=neighbor",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-crf",
        "24",
        "-movflags",
        "+faststart",
        str(out_mp4),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, check=False)
    return res.returncode == 0 and out_mp4.is_file()


def update_baselines(
    out_dir: Path,
    baseline_dir: Path,
    packed_scenarios: list[dict],
) -> tuple[bool, list[str]]:
    manifest_path = ensure_contained(baseline_dir / "baselines.json", baseline_dir)
    baseline_dir.mkdir(parents=True, exist_ok=True)
    frames_root = ensure_contained(baseline_dir / "frames", baseline_dir)
    frames_root.mkdir(parents=True, exist_ok=True)
    traces_root = ensure_contained(baseline_dir / "traces", baseline_dir)
    traces_root.mkdir(parents=True, exist_ok=True)

    if manifest_path.is_file():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    else:
        manifest = {"schemaVersion": 3, "scenarios": {}}
    manifest["schemaVersion"] = 3

    messages: list[str] = []
    ok = True
    for sc in packed_scenarios:
        sc_id = validate_safe_id(sc["id"])
        if not sc["passed"]:
            messages.append(f"REFUSED baseline update for failing scenario: {sc_id}")
            ok = False
            continue
        if sc_id.startswith("soak_"):
            messages.append(f"SKIPPED soak scenario for golden baseline: {sc_id}")
            continue

        sc_frames_dir = ensure_strict_child(frames_root / sc_id, frames_root, direct_child=True)
        stage_dir = ensure_strict_child(frames_root / f".staging_{sc_id}", frames_root, direct_child=True)
        if stage_dir.is_dir():
            shutil.rmtree(stage_dir)
        stage_dir.mkdir(parents=True, exist_ok=True)

        kf_entries = []
        for kf in sc["keyframes"]:
            src = ensure_contained(out_dir / kf["file"], out_dir)
            dst_name = f"kf_{kf['slot']:02d}_t{kf['relTick']:04d}.png"
            dst_stage = ensure_contained(stage_dir / dst_name, stage_dir)
            with Image.open(src) as im:
                golden_im = im.convert("RGB").resize(GOLDEN_SIZE, Image.Resampling.NEAREST)
                golden_im.save(dst_stage, format="PNG", optimize=True)
                dhash = compute_dhash64(golden_im)
            kf_entries.append(
                {
                    "slot": kf["slot"],
                    "tick": kf["tick"],
                    "relTick": kf["relTick"],
                    "file": f"frames/{sc_id}/{dst_name}",
                    "sha256": compute_file_sha256(dst_stage),
                    "dhash": dhash,
                }
            )

        if sc_frames_dir.is_dir():
            shutil.rmtree(sc_frames_dir)
        stage_dir.rename(sc_frames_dir)

        trace_rel = f"traces/{sc_id}.json"
        if sc.get("traceFile"):
            src_trace = ensure_contained(out_dir / sc["traceFile"], out_dir)
            dst_trace = ensure_contained(baseline_dir / trace_rel, baseline_dir)
            shutil.copy2(src_trace, dst_trace)

        manifest["scenarios"][sc_id] = {
            "id": sc_id,
            "seed": sc["seed"],
            "totalTicks": sc["totalTicks"],
            "stride": sc["stride"],
            "traceFile": trace_rel,
            "endState": {
                "x": sc["endState"]["x"],
                "y": sc["endState"]["y"],
                "speed": sc["endState"]["speed"],
                "animState": sc["endState"]["animState"],
            },
            "peakSpeed": sc["peakSpeed"],
            "uniqueEvents": sc["uniqueEvents"],
            "keyframes": kf_entries,
            "tolerances": {
                "posPx": 1.0,
                "endSpeed": 0.15,
                "peakSpeed": 0.15,
                "maxVisualDiffPct": 0.25,
            },
        }
        messages.append(f"UPDATED baseline {sc_id} ({len(kf_entries)} keyframes @ {GOLDEN_SIZE[0]}x{GOLDEN_SIZE[1]})")

    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return ok, messages


def check_baselines(
    out_dir: Path,
    baseline_dir: Path,
    packed_scenarios: list[dict],
) -> tuple[bool, list[str]]:
    manifest_path = ensure_contained(baseline_dir / "baselines.json", baseline_dir)
    if not manifest_path.is_file():
        msg = f"Missing golden baselines at {manifest_path}. Run npm run qa:golden:update first."
        for sc in packed_scenarios:
            sc["baselineStatus"] = "MISSING"
            sc["baselineMaxDiffPct"] = None
            sc["baselineFailures"] = [msg]
            sc["effectivePassed"] = False
        return False, [msg]

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    if int(manifest.get("schemaVersion", 0)) < 3:
        msg = f"Baseline manifest schemaVersion {manifest.get('schemaVersion')} < 3; re-lock with npm run qa:golden:update."
        for sc in packed_scenarios:
            sc["baselineStatus"] = "FAIL"
            sc["baselineMaxDiffPct"] = None
            sc["baselineFailures"] = [msg]
            sc["effectivePassed"] = False
        return False, [msg]

    base_map = manifest.get("scenarios", {})
    all_ok = True
    lines: list[str] = ["Baseline Check Summary:"]
    diff_dir = ensure_strict_child(out_dir / "baseline_diffs", out_dir, direct_child=True)

    for sc in packed_scenarios:
        sc_id = validate_safe_id(sc["id"])
        if sc_id not in base_map:
            sc["baselineStatus"] = "MISSING"
            sc["baselineMaxDiffPct"] = None
            sc["baselineFailures"] = [f"No locked baseline for {sc_id}"]
            sc["effectivePassed"] = False
            all_ok = False
            lines.append(f"  MISSING {sc_id}")
            continue

        base = base_map[sc_id]
        tol = base.get("tolerances", {})
        pos_tol = float(tol.get("posPx", 1.0))
        end_spd_tol = float(tol.get("endSpeed", 0.15))
        spd_tol = float(tol.get("peakSpeed", 0.15))
        vis_tol = float(tol.get("maxVisualDiffPct", 0.25))

        fails: list[str] = []
        if sc["seed"] != base.get("seed"):
            fails.append(f"seed {sc['seed']} vs golden {base.get('seed')}")
        if sc["totalTicks"] != base.get("totalTicks"):
            fails.append(f"totalTicks {sc['totalTicks']} vs golden {base.get('totalTicks')}")
        if sc["stride"] != base.get("stride"):
            fails.append(f"stride {sc['stride']} vs golden {base.get('stride')}")
        if abs(sc["endState"]["x"] - base["endState"]["x"]) > pos_tol:
            fails.append(f"end.x {sc['endState']['x']} vs golden {base['endState']['x']} (tol {pos_tol})")
        if abs(sc["endState"]["y"] - base["endState"]["y"]) > pos_tol:
            fails.append(f"end.y {sc['endState']['y']} vs golden {base['endState']['y']} (tol {pos_tol})")
        if abs(sc["endState"]["speed"] - base["endState"]["speed"]) > end_spd_tol:
            fails.append(
                f"end.speed {sc['endState']['speed']:.2f} vs golden {base['endState']['speed']:.2f} (tol {end_spd_tol})"
            )
        if abs(sc["peakSpeed"] - base["peakSpeed"]) > spd_tol:
            fails.append(f"peakSpeed {sc['peakSpeed']:.2f} vs golden {base['peakSpeed']:.2f} (tol {spd_tol})")
        if sc["endState"]["animState"] != base["endState"]["animState"]:
            fails.append(
                f"endAnimState {sc['endState']['animState']} vs golden {base['endState']['animState']}"
            )
        if sc["uniqueEvents"] != base["uniqueEvents"]:
            fails.append(f"events {sc['uniqueEvents']} vs golden {base['uniqueEvents']}")

        # Tick-anchored matching (by relTick, NOT drifting slot index!)
        cur_by_tick = {k["relTick"]: k for k in sc["keyframes"]}
        max_diff_pct = 0.0
        scored_rows: list[tuple[float, int, int, Image.Image, Image.Image, Image.Image]] = []

        for bkf in base["keyframes"]:
            slot = bkf["slot"]
            rel_tick = bkf.get("relTick", bkf.get("tick"))
            if rel_tick not in cur_by_tick:
                fails.append(f"missing keyframe for relTick={rel_tick}")
                continue
            golden_path = ensure_contained(baseline_dir / bkf["file"], baseline_dir)
            cur_path = ensure_contained(out_dir / cur_by_tick[rel_tick]["file"], out_dir)
            if not golden_path.is_file() or not cur_path.is_file():
                fails.append(f"missing keyframe PNG for relTick={rel_tick}")
                continue
            with Image.open(golden_path) as gim, Image.open(cur_path) as cim:
                g_rgb = gim.convert("RGB")
                c_rgb = cim.convert("RGB").resize(g_rgb.size, Image.Resampling.NEAREST)
                pct, heat = compute_pixel_diff_pct(g_rgb, c_rgb)
                if pct > max_diff_pct:
                    max_diff_pct = pct
                if pct > vis_tol:
                    scored_rows.append((pct, slot, rel_tick, g_rgb, c_rgb, heat))

        if max_diff_pct > vis_tol:
            fails.append(f"maxVisualDiff={max_diff_pct:.2f}% > {vis_tol:.2f}%")
            scored_rows.sort(key=lambda r: r[0], reverse=True)
            top = [(slot, rt, ga, ca, heat, pct) for pct, slot, rt, ga, ca, heat in scored_rows[:4]]
            top.sort(key=lambda r: r[1])
            diff_path = ensure_contained(diff_dir / f"diff_{sc_id}.png", diff_dir)
            render_baseline_diff_sheet(sc_id, top, diff_path)
            sc["baselineDiffFile"] = f"baseline_diffs/{diff_path.name}"

        # Tick-by-tick First-Divergence check against locked baseline trace (required in schema v3)
        base_trace_rel = base.get("traceFile")
        if not base_trace_rel or not sc.get("traceFile"):
            fails.append("missing traceFile reference for tick-by-tick comparison")
        else:
            bt_path = ensure_contained(baseline_dir / base_trace_rel, baseline_dir)
            ct_path = ensure_contained(out_dir / sc["traceFile"], out_dir)
            if not bt_path.is_file() or not ct_path.is_file():
                fails.append(f"missing trace file for tick-by-tick comparison ({base_trace_rel})")
            else:
                bt = json.loads(bt_path.read_text(encoding="utf-8"))
                ct = json.loads(ct_path.read_text(encoding="utf-8"))
                div = find_first_divergence_py(
                    bt.get("trace", []),
                    ct.get("trace", []),
                    bt.get("events", []),
                    ct.get("events", []),
                    expected_total_ticks=int(sc.get("totalTicks", 0)),
                )
                if div is not None:
                    sc["firstDivergence"] = div
                    fails.append(f"1stDiv t={div['tick']} ({','.join(div['fields'])})")

        passed = len(fails) == 0
        sc["baselineStatus"] = "PASS" if passed else "FAIL"
        sc["baselineMaxDiffPct"] = round(max_diff_pct, 4)
        sc["baselineFailures"] = fails
        sc["effectivePassed"] = bool(sc["passed"] and passed)
        if not passed:
            all_ok = False
        lines.append(
            f"  {'PASS' if passed else 'FAIL'} {sc_id} | maxDiff={max_diff_pct:.2f}%"
            + (f" | {'; '.join(fails)}" if fails else "")
        )

    return all_ok, lines


def write_digest(
    out_dir: Path,
    raw: dict,
    packed_scenarios: list[dict],
    baseline_checked: bool,
    aggregate_passed: bool,
) -> Path:
    passed = sum(1 for s in packed_scenarios if s["effectivePassed"])
    total = len(packed_scenarios)
    startup_errors = raw.get("startupErrors") or []
    has_soak = any(s["id"].startswith("soak_") for s in packed_scenarios)

    lines = [
        f"# QA Run Digest - {'PASS' if aggregate_passed else 'FAIL'} ({passed}/{total})",
        f"- **Generated:** `{raw['generatedAt']}`" + (f" | **Tag:** `{raw['tag']}`" if raw.get("tag") else ""),
        f"- **Storage:** `{raw.get('artifactsRoot', str(out_dir))}`",
        f"- **Capture:** stride `{raw['stride']}` ticks (`{raw['fps']} fps`) | max keyframes `{raw['maxKeyframes']}`",
        f"- **Errors:** startup=`{len(startup_errors)}`, console=`{len(raw['consoleErrors'])}`, page=`{len(raw['pageErrors'])}`",
    ]
    if startup_errors:
        lines.append("- **Startup Failures:** " + "; ".join(startup_errors[:3]))
    if has_soak:
        soak_info = []
        for s in packed_scenarios:
            if s["id"].startswith("soak_"):
                p = s["perf"]
                soak_info.append(
                    f"`{s['id']}` samples=`{p.get('simSamples', p.get('samples', 0))}/{p.get('renderSamples', p.get('samples', 0))}/{p.get('frameSamples', p.get('samples', 0))}`"
                )
        lines.append(
            "- **Hardware GPU Target:** `16.67ms` frame budget @ `960x540` (SwiftShader renderMs reported separately from simMs; "
            + ", ".join(soak_info)
            + ")"
        )

    base_col_hdr = " Baseline |" if baseline_checked else ""
    base_col_sep = " :--- |" if baseline_checked else ""
    lines.extend(
        [
            "",
            f"| Scenario | Status |{base_col_hdr} Render | End (x,y) | Peak Spd | sim/ren/frm p95 (ms) | Heap ΔMB | Events | Motion | Strip | Video |",
            f"| :--- | :--- |{base_col_sep} :--- | :--- | ---: | :--- | ---: | :--- | :--- | :--- | :--- |",
        ]
    )
    for s in packed_scenarios:
        status = "PASS" if s["effectivePassed"] else "FAIL"
        evs = ", ".join(s["uniqueEvents"][:5]) + ("…" if len(s["uniqueEvents"]) > 5 else "")
        vid = f"[mp4]({s['mp4File']})" if s.get("mp4File") else "—"
        mot = f"[motion]({s['motionFile']})" if s.get("motionFile") else "—"
        p = s["perf"]
        res = f"`{p.get('rendererWidth', '?')}x{p.get('rendererHeight', '?')}`"
        perf_str = f"`{p['simMs']['p95']:.2f}/{p['renderMs']['p95']:.2f}/{p['frameMs']['p95']:.2f}`"
        hd = s.get("heap", {}).get("deltaMB")
        hd_str = f"`{hd:+.2f}`" if hd is not None else "N/A"
        if baseline_checked:
            bstat = s.get("baselineStatus", "—")
            bd = s.get("baselineMaxDiffPct")
            bdiff_link = f" [diff]({s['baselineDiffFile']})" if s.get("baselineDiffFile") else ""
            bcell = f" **{bstat}** ({bd:.2f}%){bdiff_link} |" if bd is not None else f" **{bstat}** |"
        else:
            bcell = ""
        lines.append(
            f"| `{s['id']}` | **{status}** |{bcell} {res} | `({s['endState']['x']}, {s['endState']['y']})` | "
            f"`{s['peakSpeed']:.2f}` | {perf_str} | {hd_str} | {evs or '—'} | {mot} | "
            f"[strip]({s['stripFile']}) | {vid} |"
        )
        if s["failures"]:
            lines.append(f"  - Failures (`{s['id']}`): " + "; ".join(s["failures"]))
        if s.get("baselineFailures"):
            lines.append(f"  - Baseline (`{s['id']}`): " + "; ".join(s["baselineFailures"]))

    lines.extend(
        [
            "",
            "## Agent Review Order (Token-Optimal)",
            "1. Read this `digest.md` first.",
            "2. Open `<id>_motion.png` (single-image full trajectory + speed curve + pins) or relevant `*_strip.png` / `baseline_diffs/diff_*.png`.",
            "3. Open `*_timeline.jsonl` or `*.mp4` only if motion timing is ambiguous.",
        ]
    )
    digest_path = ensure_contained(out_dir / "digest.md", out_dir)
    digest_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return digest_path


def write_gallery_html(
    out_dir: Path,
    raw: dict,
    packed_scenarios: list[dict],
    aggregate_passed: bool,
) -> Path:
    passed = sum(1 for s in packed_scenarios if s["effectivePassed"])
    total = len(packed_scenarios)
    cards = []
    for s in packed_scenarios:
        eff = bool(s["effectivePassed"])
        badge_cls = "pass" if eff else "fail"
        badge_txt = "PASS" if eff else "FAIL"
        b_badge = ""
        if s.get("baselineStatus"):
            bcls = "pass" if s["baselineStatus"] == "PASS" else "fail"
            bd = s.get("baselineMaxDiffPct")
            b_txt = f"BASE:{s['baselineStatus']}" + (f" {bd:.2f}%" if bd is not None else "")
            b_badge = f' <span class="badge {bcls}">{html.escape(b_txt)}</span>'
        fail_html = ""
        combined_fails = list(s["failures"]) + list(s.get("baselineFailures") or [])
        if combined_fails:
            items = "".join(f"<li>{html.escape(f)}</li>" for f in combined_fails)
            fail_html = f'<ul class="fails">{items}</ul>'
        diff_html = (
            f'<div class="diff-link"><a href="{html.escape(s["baselineDiffFile"])}">Open Baseline Pixel Diff Heatmap</a></div>'
            if s.get("baselineDiffFile")
            else ""
        )
        video_html = (
            f'<video controls loop muted playsinline src="{html.escape(s["mp4File"])}"></video>'
            if s.get("mp4File")
            else '<div class="muted">No video encoded (ffmpeg missing or --no-video)</div>'
        )
        events_txt = ", ".join(s["uniqueEvents"]) or "(none)"
        p = s["perf"]
        motion_html = (
            f'<div class="strip-wrap" style="margin-bottom:8px;"><img src="{html.escape(s["motionFile"])}" alt="{html.escape(s["id"])} motion card" /></div>'
            if s.get("motionFile")
            else ""
        )
        cards.append(
            f"""
            <section class="card {badge_cls}">
              <div class="card-head">
                <h2><span class="badge {badge_cls}">{badge_txt}</span>{b_badge} {html.escape(s['id'])} - {html.escape(s['title'])}</h2>
                <span class="meta">{p.get('rendererWidth', '?')}x{p.get('rendererHeight', '?')} · end=({s['endState']['x']}, {s['endState']['y']}) · peak={s['peakSpeed']:.2f} · sim/ren/frm p95={p['simMs']['p95']:.2f}/{p['renderMs']['p95']:.2f}/{p['frameMs']['p95']:.2f}ms</span>
              </div>
              <p class="desc">{html.escape(s.get('description', ''))}</p>
              {fail_html}
              {diff_html}
              {motion_html}
              <div class="strip-wrap"><img src="{html.escape(s['stripFile'])}" alt="{html.escape(s['id'])} filmstrip" /></div>
              <div class="media-row">{video_html}</div>
              <div class="events"><strong>Events:</strong> {html.escape(events_txt)} · <a href="{html.escape(s['timelineFile'])}">timeline.jsonl</a></div>
            </section>
            """
        )

    verdict_word = "PASS" if aggregate_passed else "FAIL"
    doc = f"""<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>ROLY X POLY - QA Report {verdict_word} ({passed}/{total})</title>
    <style>
      body {{ margin: 0; padding: 24px; background: #0a0f1c; color: #dde8fb; font-family: system-ui, -apple-system, sans-serif; }}
      header {{ margin-bottom: 20px; border-bottom: 1px solid #24355a; padding-bottom: 12px; }}
      h1 {{ margin: 0 0 6px; font-size: 22px; }}
      .sub {{ color: #8ea6cf; font-family: monospace; font-size: 13px; }}
      .card {{ background: #10182b; border: 1px solid #273a63; border-radius: 10px; padding: 16px; margin-bottom: 20px; }}
      .card.fail {{ border-color: #ff5c76; }}
      .card-head {{ display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 8px; }}
      h2 {{ margin: 0; font-size: 16px; }}
      .badge {{ font-size: 11px; padding: 2px 7px; border-radius: 4px; font-family: monospace; margin-right: 4px; }}
      .badge.pass {{ background: #164f3c; color: #5ef2b3; }}
      .badge.fail {{ background: #5a1c2a; color: #ff8ca0; }}
      .meta, .muted, .desc {{ color: #8ea6cf; font-size: 12px; }}
      .fails {{ color: #ff8ca0; font-family: monospace; font-size: 12px; }}
      .diff-link {{ margin: 6px 0; font-family: monospace; font-size: 12px; }}
      .strip-wrap img {{ width: 100%; height: auto; border-radius: 6px; image-rendering: pixelated; border: 1px solid #223355; }}
      .media-row video {{ margin-top: 10px; width: 100%; max-width: 848px; border-radius: 6px; border: 1px solid #223355; background: #000; }}
      .events {{ margin-top: 10px; font-family: monospace; font-size: 12px; color: #a7d8d0; }}
      a {{ color: #6cf2ff; }}
    </style>
  </head>
  <body>
    <header>
      <h1>ROLY X POLY - QA Run Report: {verdict_word} ({passed}/{total})</h1>
      <div class="sub">{html.escape(raw['generatedAt'])} · stride={raw['stride']} ticks ({raw['fps']} fps) · consoleErrors={len(raw['consoleErrors'])} · pageErrors={len(raw['pageErrors'])}</div>
    </header>
    {''.join(cards)}
  </body>
</html>
"""
    out_path = ensure_contained(out_dir / "report.html", out_dir)
    out_path.write_text(doc, encoding="utf-8")
    return out_path


def main() -> None:
    parser = argparse.ArgumentParser(description="Pack raw QA frames into token-optimal strips, timeline, digest, and gallery.")
    parser.add_argument("raw_run", help="Path to raw_run.json")
    parser.add_argument("--max-keyframes", type=int, default=12)
    parser.add_argument("--video", action="store_true", help="Encode MP4 clips via ffmpeg if available.")
    parser.add_argument("--keep-raw", action="store_true", help="Keep raw _frames/ PNG directory and raw_run.json.")
    parser.add_argument("--update-baseline", action="store_true", help="Save passing scenarios as golden baselines.")
    parser.add_argument("--check-baseline", action="store_true", help="Compare scenarios against golden baselines.")
    parser.add_argument("--baseline-dir", default=str(DEFAULT_BASELINE_DIR), help="Golden baselines directory.")
    args = parser.parse_args()

    raw_path = Path(args.raw_run).expanduser().resolve()
    raw = json.loads(raw_path.read_text(encoding="utf-8"))
    out_dir = raw_path.parent
    baseline_dir = Path(args.baseline_dir).expanduser().resolve()
    fps = float(raw.get("fps", 10.0))

    packed_scenarios: list[dict] = []
    strip_jobs: list[tuple[dict, list[int], Path]] = []

    for sc in raw["scenarios"]:
        sc_id = validate_safe_id(sc["id"])
        samples = sc["samples"]
        frame_dir = ensure_contained(Path(sc["frameDir"]), out_dir)

        key_indices = select_keyframes(
            samples,
            frame_dir,
            max(2, args.max_keyframes),
            must_emit_events=sc.get("mustEmitEvents"),
        )
        strip_file = f"{sc_id}_strip.png"
        strip_jobs.append((sc, key_indices, ensure_contained(out_dir / strip_file, out_dir)))

        kf_dir = ensure_strict_child(out_dir / "keyframes" / sc_id, out_dir)
        kf_dir.mkdir(parents=True, exist_ok=True)
        keyframe_records: list[dict] = []
        for slot, s_idx in enumerate(key_indices):
            sample = samples[s_idx]
            kf_name = f"kf_{slot:02d}_t{sample['relTick']:04d}.png"
            dst_kf = ensure_contained(kf_dir / kf_name, kf_dir)
            shutil.copy2(frame_dir / sample["file"], dst_kf)
            keyframe_records.append(
                {
                    "slot": slot,
                    "sampleIndex": s_idx,
                    "tick": sample["tick"],
                    "relTick": sample["relTick"],
                    "file": f"keyframes/{sc_id}/{kf_name}",
                    "x": sample["x"],
                    "y": sample["y"],
                    "speed": sample["speed"],
                    "animState": sample["animState"],
                    "events": [e.get("type") for e in (sample.get("events") or [])],
                }
            )

        # Preserve EXACT per-event ticks in timeline.jsonl (never collapsed onto stride boundaries!)
        timeline_file = f"{sc_id}_timeline.jsonl"
        kf_set = set(key_indices)
        tl_lines = []
        for idx, sample in enumerate(samples):
            evs = sample.get("events") or []
            if idx in kf_set or evs:
                tl_lines.append(
                    json.dumps(
                        {
                            "t": sample["tick"],
                            "rt": sample["relTick"],
                            "kf": idx in kf_set,
                            "x": sample["x"],
                            "y": sample["y"],
                            "v": sample["speed"],
                            "anim": sample["animState"],
                            "ev": [
                                {"type": e.get("type"), "t": e.get("tick")}
                                for e in evs
                            ],
                        },
                        separators=(",", ":"),
                    )
                )
        ensure_contained(out_dir / timeline_file, out_dir).write_text("\n".join(tl_lines) + "\n", encoding="utf-8")

        mp4_file = None
        if args.video:
            candidate_mp4 = ensure_contained(out_dir / f"{sc_id}.mp4", out_dir)
            if encode_mp4(frame_dir, candidate_mp4, fps):
                mp4_file = candidate_mp4.name

        trace_file = f"traces/{sc_id}.json"
        trace_path = ensure_contained(out_dir / trace_file, out_dir)
        trace_path.parent.mkdir(parents=True, exist_ok=True)
        trace_payload = {
            "id": sc_id,
            "trace": sc.get("trace") or [],
            "events": sc.get("events") or [],
        }
        trace_path.write_text(json.dumps(trace_payload, separators=(",", ":")) + "\n", encoding="utf-8")

        motion_file = f"{sc_id}_motion.png"

        packed_scenarios.append(
            {
                "id": sc_id,
                "title": sc["title"],
                "description": sc.get("description", ""),
                "seed": sc.get("seed", 1337),
                "totalTicks": sc.get("totalTicks", 0),
                "stride": sc.get("stride", raw["stride"]),
                "passed": sc["passed"],
                "effectivePassed": sc["passed"],
                "failures": sc["failures"],
                "peakSpeed": sc["peakSpeed"],
                "endState": sc["endState"],
                "perf": sc["perf"],
                "heap": sc.get("heap", {}),
                "uniqueEvents": sc["uniqueEvents"],
                "stripFile": strip_file,
                "motionFile": motion_file,
                "traceFile": trace_file,
                "timelineFile": timeline_file,
                "mp4File": mp4_file,
                "keyframes": keyframe_records,
            }
        )

    startup_ok = len(raw.get("startupErrors") or []) == 0
    baseline_ok = True
    if args.update_baseline:
        if not startup_ok:
            print("REFUSED baseline update: startupErrors detected in run.")
            baseline_ok = False
        else:
            ok, msgs = update_baselines(out_dir, baseline_dir, packed_scenarios)
            for m in msgs:
                print(m)
            if not ok:
                baseline_ok = False

    if args.check_baseline:
        ok, lines = check_baselines(out_dir, baseline_dir, packed_scenarios)
        for ln in lines:
            print(ln)
        if not ok:
            baseline_ok = False

    # Render filmstrips & Motion Cards AFTER check_baselines so [PASS]/[FAIL] matches authoritative verdict!
    for idx, (sc, key_indices, strip_out) in enumerate(strip_jobs):
        sc["effectivePassed"] = packed_scenarios[idx]["effectivePassed"]
        render_filmstrip(sc, key_indices, strip_out)
        render_motion_card(sc, ensure_contained(out_dir / packed_scenarios[idx]["motionFile"], out_dir))

    aggregate_passed = startup_ok and all(s["effectivePassed"] for s in packed_scenarios) and baseline_ok

    write_digest(out_dir, raw, packed_scenarios, baseline_checked=bool(args.check_baseline), aggregate_passed=aggregate_passed)
    write_gallery_html(out_dir, raw, packed_scenarios, aggregate_passed=aggregate_passed)

    summary = {
        "generatedAt": raw["generatedAt"],
        "tag": raw.get("tag"),
        "artifactsRoot": raw.get("artifactsRoot"),
        "stride": raw["stride"],
        "fps": fps,
        "startupErrors": len(raw.get("startupErrors") or []),
        "consoleErrors": len(raw["consoleErrors"]),
        "pageErrors": len(raw["pageErrors"]),
        "baselineChecked": bool(args.check_baseline),
        "baselinePassed": baseline_ok if args.check_baseline else None,
        "aggregatePassed": aggregate_passed,
        "scenarios": packed_scenarios,
    }
    ensure_contained(out_dir / "summary.json", out_dir).write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")

    if not args.keep_raw:
        frames_root = ensure_strict_child(out_dir / "_frames", out_dir, direct_child=True)
        if frames_root.is_dir():
            shutil.rmtree(frames_root)
        if raw_path.is_file():
            raw_path.unlink()

    if not aggregate_passed:
        sys.exit(1)


if __name__ == "__main__":
    main()
