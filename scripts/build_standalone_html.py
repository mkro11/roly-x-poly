#!/usr/bin/env python3
"""
LEGACY / FROZEN — DO NOT EXPAND.

Bundles the frozen Canvas2D fork (src/standaloneEntry.ts) into a self-contained
single-file HTML artifact for ROLY X POLY Movement Gym via esbuild and losslessly
embeds the 29-color indexed PNG sprite sheet + JSON atlas inline.
"""
from __future__ import annotations

import base64
import io
import json
import shutil
import subprocess
import tempfile
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
PNG_IN = ROOT / "public" / "assets" / "roly_sheet.png"
JSON_IN = ROOT / "public" / "assets" / "roly_sheet.json"
OUT_HTML = ROOT / "dist" / "roly_x_poly_movement_gym.html"


def lossless_indexed_png_data_url(path: Path) -> tuple[str, int, int]:
    im = Image.open(path).convert("RGBA")
    w, h = im.size
    px = im.load()
    cols: dict[tuple[int, int, int], int] = {}
    pal = [0, 0, 0]  # index 0 = transparent
    idx_img = Image.new("P", (w, h), 0)
    ipx = idx_img.load()
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a == 0:
                ipx[x, y] = 0
            else:
                rgb = (r, g, b)
                if rgb not in cols:
                    if len(cols) >= 255:
                        raise RuntimeError("More than 255 opaque colors; lossless palette exceeded")
                    cols[rgb] = len(cols) + 1
                    pal.extend(rgb)
                ipx[x, y] = cols[rgb]
    pal.extend([0] * (768 - len(pal)))
    idx_img.putpalette(pal)
    buf = io.BytesIO()
    idx_img.save(buf, format="PNG", transparency=0, optimize=True)
    raw = buf.getvalue()
    b64 = base64.b64encode(raw).decode("ascii")
    return f"data:image/png;base64,{b64}", len(raw), len(cols)


def main() -> None:
    OUT_HTML.parent.mkdir(parents=True, exist_ok=True)
    npx_bin = shutil.which("npx") or "npx"
    with tempfile.TemporaryDirectory(prefix="roly_standalone_") as tmp_dir:
        tmp_js = Path(tmp_dir) / "roly_standalone.js"
        subprocess.run(
            [
                npx_bin,
                "esbuild",
                "src/standaloneEntry.ts",
                "--bundle",
                "--minify",
                "--format=iife",
                "--target=es2022",
                f"--outfile={tmp_js}",
            ],
            cwd=ROOT,
            check=True,
        )
        bundle_js = tmp_js.read_text(encoding="utf-8")

    # Escape any accidental </script> sequence inside minified JS
    bundle_js = bundle_js.replace("</script>", "<\\/script>")

    png_url, png_bytes, n_colors = lossless_indexed_png_data_url(PNG_IN)
    atlas_obj = json.loads(JSON_IN.read_text(encoding="utf-8"))
    payload_json = json.dumps({"pngDataUrl": png_url, "atlas": atlas_obj}, separators=(",", ":"))
    payload_json = payload_json.replace("</script>", "<\\/script>")

    html = f"""<!doctype html>
<!-- BUILD_STAMP -->
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>ROLY X POLY — Movement Gym</title>
    <link
      rel="icon"
      type="image/svg+xml"
      href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Ccircle cx='8' cy='8' r='7' fill='%232f5eb5' stroke='%2310172a' stroke-width='1.5'/%3E%3Ccircle cx='8' cy='8' r='5' fill='none' stroke='%23ffd666' stroke-width='1.5' stroke-dasharray='3 2'/%3E%3Ccircle cx='8' cy='8' r='2.5' fill='%236cf2ff'/%3E%3C/svg%3E"
    />
    <style>
      * {{
        box-sizing: border-box;
        margin: 0;
        padding: 0;
      }}
      html,
      body {{
        width: 100%;
        height: 100%;
        overflow: hidden;
        background: #070b14;
        display: flex;
        align-items: center;
        justify-content: center;
        user-select: none;
        -webkit-user-select: none;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      }}
      #game-root {{
        position: relative;
        width: 100vw;
        height: 100vh;
        display: flex;
        align-items: center;
        justify-content: center;
        background: #070b14;
      }}
      #game-root canvas {{
        image-rendering: pixelated;
        image-rendering: crisp-edges;
        display: block;
        outline: none;
        cursor: pointer;
      }}
      #focus-hint {{
        position: fixed;
        bottom: 12px;
        right: 14px;
        padding: 5px 10px;
        font-size: 12px;
        color: #c4ffff;
        background: rgba(11, 16, 33, 0.85);
        border: 1px solid #2f5eb5;
        border-radius: 4px;
        pointer-events: none;
        transition: opacity 0.15s ease;
        opacity: 0;
      }}
    </style>
  </head>
  <body>
    <div id="game-root"></div>
    <div id="focus-hint">Click game to play</div>
    <script>window.__ROLY_STANDALONE__={payload_json};</script>
    <script>{bundle_js}</script>
  </body>
</html>
"""
    OUT_HTML.write_text(html, encoding="utf-8")
    print(f"Wrote {OUT_HTML} ({OUT_HTML.stat().st_size} bytes) | Sprite PNG: {png_bytes} bytes ({n_colors} colors)")


if __name__ == "__main__":
    main()
