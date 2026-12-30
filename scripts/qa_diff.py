#!/usr/bin/env python3
"""
Before/after QA run differ (pure Pillow C-ops, zero numpy).
Matches keyframes by exact relTick (not slot index), automatically pairs
compatible runs from <artifacts>/qa/history.json, and emits pixel-diff heatmaps.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFont

from artifacts_common import resolve_artifacts_root
from qa_pack import find_first_divergence_py, validate_trace_payload

HISTORY_PATH = resolve_artifacts_root() / "qa" / "history.json"

_HEAT_R_LUT = [16 if v <= 4 else min(255, 90 + v * 2) for v in range(256)]
_HEAT_G_LUT = [20 if v <= 4 else 32 for v in range(256)]
_HEAT_B_LUT = [30 if v <= 4 else min(255, 90 + v * 2) for v in range(256)]


def compute_pixel_diff(img_a: Image.Image, img_b: Image.Image) -> tuple[float, Image.Image]:
    a = img_a.convert("RGB")
    b = img_b.convert("RGB")
    if b.size != a.size:
        b = b.resize(a.size, Image.Resampling.NEAREST)
    diff_l = ImageChops.difference(a, b).convert("L")
    hist = diff_l.histogram()
    total = a.size[0] * a.size[1]
    unchanged = sum(hist[:5])
    pct = (max(0, total - unchanged) / total) * 100.0 if total > 0 else 0.0
    heat = Image.merge(
        "RGB",
        (
            diff_l.point(_HEAT_R_LUT),
            diff_l.point(_HEAT_G_LUT),
            diff_l.point(_HEAT_B_LUT),
        ),
    )
    return pct, heat


def render_diff_sheet(
    sc_id: str,
    rows_data: list[tuple[int, Image.Image, Image.Image, Image.Image, float]],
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
    draw.text((10, 9), f"DIFF {sc_id} - Before | After | Pixel Diff Heatmap", fill=(224, 236, 255), font=font)

    for r_idx, (rel_tick, im_a, im_b, heat, pct) in enumerate(rows_data):
        oy = header_h + pad + r_idx * (tile_h + bar_h + pad)
        labels = [f"t={rel_tick:04d} BEFORE", f"t={rel_tick:04d} AFTER", f"DIFF ({pct:.2f}%)"]
        imgs = [im_a, im_b, heat]
        for c_idx in range(3):
            ox = pad + c_idx * (tile_w + pad)
            draw.rectangle([ox, oy, ox + tile_w - 1, oy + bar_h - 1], fill=(22, 32, 54))
            draw.text((ox + 6, oy + 6), labels[c_idx], fill=(255, 160, 210) if c_idx == 2 else (210, 228, 255), font=font)
            resized = imgs[c_idx].convert("RGB").resize((tile_w, tile_h), Image.Resampling.NEAREST)
            sheet.paste(resized, (ox, oy + bar_h))
            draw.rectangle([ox, oy, ox + tile_w - 1, oy + bar_h + tile_h - 1], outline=(76, 98, 140))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path, format="PNG", optimize=True)
    return out_path


def resolve_run_dirs(args_dirs: list[str]) -> tuple[Path, Path]:
    if len(args_dirs) == 2:
        return Path(args_dirs[0]).expanduser().resolve(), Path(args_dirs[1]).expanduser().resolve()
    if len(args_dirs) == 0:
        if not HISTORY_PATH.is_file():
            raise FileNotFoundError(f"No history found at {HISTORY_PATH}. Run npm run qa:run twice or pass two dirs.")
        history = json.loads(HISTORY_PATH.read_text(encoding="utf-8"))
        valid = [
            entry
            for entry in history
            if Path(entry.get("outDir", "")).joinpath("summary.json").is_file()
        ]
        if len(valid) < 2:
            raise ValueError("Need at least 2 existing QA runs with summary.json in history.json.")
        latest = valid[-1]
        latest_set = set(latest.get("scenarios", []))
        # Walk backward to pick the most recent earlier run with overlapping scenarios!
        for candidate in reversed(valid[:-1]):
            if latest_set & set(candidate.get("scenarios", [])):
                return Path(candidate["outDir"]).resolve(), Path(latest["outDir"]).resolve()
        return Path(valid[-2]["outDir"]).resolve(), Path(latest["outDir"]).resolve()
    raise ValueError("Pass either 0 args (auto-pair compatible runs) or exactly 2 run directories.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Diff two ROLY X POLY QA runs.")
    parser.add_argument("dirs", nargs="*", help="Optional <runDirA> <runDirB>.")
    args = parser.parse_args()

    dir_a, dir_b = resolve_run_dirs(args.dirs)
    sum_a = json.loads((dir_a / "summary.json").read_text(encoding="utf-8"))
    sum_b = json.loads((dir_b / "summary.json").read_text(encoding="utf-8"))

    map_a = {s["id"]: s for s in sum_a["scenarios"]}
    map_b = {s["id"]: s for s in sum_b["scenarios"]}
    common = sorted(set(map_a.keys()) & set(map_b.keys()))
    only_a = sorted(set(map_a.keys()) - set(map_b.keys()))
    only_b = sorted(set(map_b.keys()) - set(map_a.keys()))

    diffs_dir = dir_b / "diffs"
    diffs_dir.mkdir(parents=True, exist_ok=True)

    md_lines = [
        "# QA Patch Diff Digest",
        f"- **Before:** `{dir_a}`" + (f" (tag=`{sum_a['tag']}`)" if sum_a.get("tag") else ""),
        f"- **After:**  `{dir_b}`" + (f" (tag=`{sum_b['tag']}`)" if sum_b.get("tag") else ""),
        "",
        "| Scenario | Verdict | dEnd (x,y) | dPeak | dp95 ms | Max Visual Diff | Matched Ticks | 1st Divergence | Added/Removed Events | Heatmap |",
        "| :--- | :--- | :--- | ---: | ---: | ---: | ---: | :--- | :--- | :--- |",
    ]

    div_details: list[str] = []
    inconclusive = False
    if not common:
        md_lines.append("| *(no overlapping scenarios)* | **INCONCLUSIVE** | — | — | — | — | 0 | — | — | — |")
        inconclusive = True

    for sc_id in common:
        sa = map_a[sc_id]
        sb = map_b[sc_id]
        pa_flag = sa.get("effectivePassed", sa["passed"])
        pb_flag = sb.get("effectivePassed", sb["passed"])
        verdict = f"{'PASS' if pa_flag else 'FAIL'} -> {'PASS' if pb_flag else 'FAIL'}"
        dx = sb["endState"]["x"] - sa["endState"]["x"]
        dy = sb["endState"]["y"] - sa["endState"]["y"]
        dpeak = sb["peakSpeed"] - sa["peakSpeed"]
        dp95 = sb["perf"]["frameMs"]["p95"] - sa["perf"]["frameMs"]["p95"]

        ev_a = set(sa["uniqueEvents"])
        ev_b = set(sb["uniqueEvents"])
        added = sorted(ev_b - ev_a)
        removed = sorted(ev_a - ev_b)
        ev_delta = []
        if added:
            ev_delta.append("+" + ",".join(added))
        if removed:
            ev_delta.append("-" + ",".join(removed))

        # Tick-anchored matching (by relTick, NOT drifting slot index!)
        kf_a = {k.get("relTick", k["tick"]): k for k in sa.get("keyframes", [])}
        kf_b = {k.get("relTick", k["tick"]): k for k in sb.get("keyframes", [])}
        shared_ticks = sorted(set(kf_a.keys()) & set(kf_b.keys()))

        scored_rows: list[tuple[float, int, Image.Image, Image.Image, Image.Image]] = []
        max_pct = 0.0
        missing_pngs = 0
        for rt in shared_ticks:
            pa = dir_a / kf_a[rt]["file"]
            pb = dir_b / kf_b[rt]["file"]
            if not pa.is_file() or not pb.is_file():
                missing_pngs += 1
                continue
            with Image.open(pa) as ia, Image.open(pb) as ib:
                ia_rgb = ia.convert("RGB")
                ib_rgb = ib.convert("RGB")
                pct, heat = compute_pixel_diff(ia_rgb, ib_rgb)
                if pct > max_pct:
                    max_pct = pct
                if pct > 0.1:
                    scored_rows.append((pct, rt, ia_rgb, ib_rgb, heat))

        diff_cell = f"`{max_pct:.2f}%`"
        if not shared_ticks or missing_pngs > 0:
            diff_cell = "**INCONCLUSIVE**"
            inconclusive = True

        heatmap_link = "—"
        if scored_rows:
            scored_rows.sort(key=lambda item: item[0], reverse=True)
            top = [(rt, ia, ib, heat, pct) for pct, rt, ia, ib, heat in scored_rows[:4]]
            top.sort(key=lambda item: item[0])
            diff_png = diffs_dir / f"diff_{sc_id}.png"
            render_diff_sheet(sc_id, top, diff_png)
            heatmap_link = f"[diff]({diff_png.name})"

        div_cell = "—"
        ta_rel = sa.get("traceFile")
        tb_rel = sb.get("traceFile")
        if not ta_rel or not tb_rel:
            div_cell = "**INCONCLUSIVE**"
            inconclusive = True
        else:
            ta_path = dir_a / ta_rel
            tb_path = dir_b / tb_rel
            if ta_path.is_file() and tb_path.is_file():
                try:
                    ta_obj = json.loads(ta_path.read_text(encoding="utf-8"))
                    tb_obj = json.loads(tb_path.read_text(encoding="utf-8"))
                except (OSError, json.JSONDecodeError):
                    div_cell = "**INCONCLUSIVE**"
                    inconclusive = True
                    ta_obj = None
                    tb_obj = None
                if isinstance(ta_obj, dict) and isinstance(tb_obj, dict):
                    ta_trace = ta_obj.get("trace")
                    tb_trace = tb_obj.get("trace")
                    exp_ticks_a = sa["totalTicks"] if isinstance(sa.get("totalTicks"), int) and not isinstance(sa.get("totalTicks"), bool) else None
                    exp_ticks_b = sb["totalTicks"] if isinstance(sb.get("totalTicks"), int) and not isinstance(sb.get("totalTicks"), bool) else None
                    err_a, _, _ = validate_trace_payload(ta_trace, exp_ticks_a)
                    err_b, _, _ = validate_trace_payload(tb_trace, exp_ticks_b)
                    if err_a is not None or err_b is not None:
                        div_cell = "**INCONCLUSIVE**"
                        inconclusive = True
                    else:
                        exp_ticks = max(int(exp_ticks_a or 0), int(exp_ticks_b or 0))
                        div = find_first_divergence_py(
                            ta_trace,
                            tb_trace,
                            ta_obj.get("events", []),
                            tb_obj.get("events", []),
                            expected_total_ticks=exp_ticks if exp_ticks > 0 else None,
                        )
                        if div is not None:
                            div_cell = f"`t={div['tick']}` ({','.join(div['fields'])})"
                            div_details.append(f"### First Divergence: `{sc_id}` at `t={div['tick']}` ({', '.join(div['fields'])})")
                            for w in div["window"]:
                                wa = w.get("a")
                                wb = w.get("b")
                                a_str = (
                                    f"({wa.get('x')},{wa.get('y')} v={wa.get('v')} {wa.get('anim')})"
                                    if isinstance(wa, dict)
                                    else "none"
                                )
                                b_str = (
                                    f"({wb.get('x')},{wb.get('y')} v={wb.get('v')} {wb.get('anim')})"
                                    if isinstance(wb, dict)
                                    else "none"
                                )
                                div_details.append(
                                    f"- `t={w.get('t')}`: before=`{a_str}` ev=`{w.get('eventsA')}` | after=`{b_str}` ev=`{w.get('eventsB')}`"
                                )
                        else:
                            div_cell = "`none (0)`"
                else:
                    div_cell = "**INCONCLUSIVE**"
                    inconclusive = True
            else:
                div_cell = "**INCONCLUSIVE**"
                inconclusive = True

        md_lines.append(
            f"| `{sc_id}` | **{verdict}** | `({dx:+.1f}, {dy:+.1f})` | `{dpeak:+.2f}` | `{dp95:+.2f}` | "
            f"{diff_cell} | {len(shared_ticks) - missing_pngs} | {div_cell} | {' '.join(ev_delta) or '—'} | {heatmap_link} |"
        )

    if div_details:
        md_lines.extend(["", *div_details])

    if only_a or only_b:
        md_lines.append("")
        if only_a:
            md_lines.append(f"- **Only in Before:** {', '.join(f'`{x}`' for x in only_a)}")
        if only_b:
            md_lines.append(f"- **Only in After:** {', '.join(f'`{x}`' for x in only_b)}")

    out_md = diffs_dir / "diff_digest.md"
    content = "\n".join(md_lines) + "\n"
    out_md.write_text(content, encoding="utf-8")
    print(content)
    print(f"Wrote diff digest: {out_md}")
    if inconclusive:
        sys.exit(2)


if __name__ == "__main__":
    main()
